// LocalBashBackend — macOS / Linux. Spawns the vendored bash engine directly.
// No path translation, no staging. The only real prerequisite is bash >= 4
// (macOS ships 3.2; the engine uses `mapfile`) — surfaced by preflight().
import { spawn as cpSpawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile, chmod, rm, mkdtemp, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BACKEND_IDS } from './ExecutionBackend.mjs'

const execFileP = promisify(execFile)

const REQUIRED = ['bash', 'jq', 'ssh', 'scp', 'curl', 'openssl', 'dig']

export class LocalBashBackend {
  id = BACKEND_IDS.LOCAL_BASH

  /** Pick a usable bash explicitly rather than trusting PATH ordering. */
  #bash = process.env.INITPILOT_BASH || 'bash'

  async preflight() {
    const issues = []
    const info = { id: this.id, bash: null }

    for (const bin of REQUIRED) {
      const found = await hasBinary(this.#bash, bin)
      if (!found) {
        if (bin === 'dig' || bin === 'curl') issues.push(`optional dependency missing: ${bin}`)
        else issues.push(`required dependency missing: ${bin}`)
      }
    }

    // bash version (engine needs >= 4 for `mapfile`)
    try {
      const { stdout } = await execFileP(this.#bash, ['-c', 'echo "${BASH_VERSINFO[0]}"'])
      const major = parseInt(stdout.trim(), 10)
      info.bash = stdout.trim()
      if (!Number.isFinite(major) || major < 4) {
        issues.push(
          `bash ${stdout.trim() || '?'} is too old; the engine needs bash >= 4 ` +
            `(on macOS: \`brew install bash\`, then set INITPILOT_BASH)`
        )
      }
    } catch {
      issues.push('bash not found or not runnable')
    }

    const hard = issues.filter((i) => i.startsWith('required') || i.startsWith('bash'))
    return { ok: hard.length === 0, issues, info }
  }

  /** Identity on a native POSIX env. */
  async toExecPath(hostPath) {
    return hostPath
  }

  /**
   * Write content (or stage an existing file) to a temp path with restrictive mode.
   * Returns the exec-env path plus a cleanup() that shreds it.
   */
  async provideFile({ content, name, mode = 0o600 }) {
    const dir = join(tmpdir(), 'initpilot')
    const target = join(dir, name)
    await writeFile(target, content ?? '', { mode })
    await chmod(target, mode)
    return {
      execPath: target,
      cleanup: async () => {
        await rm(target, { force: true })
      }
    }
  }

  /**
   * Create a per-op sandbox directory (0700) for the materialized configs.
   * The engine reads servers.json/deployments.json from this cwd.
   * @returns {Promise<{ cwd: string, writeFile: (name:string, content:string, mode?:number)=>Promise<string>, cleanup: ()=>Promise<void> }>}
   */
  async createSandbox() {
    const dir = await mkdtemp(join(tmpdir(), 'initpilot-run-'))
    await chmod(dir, 0o700)
    const written = []
    return {
      cwd: dir,
      writeFile: async (name, content, mode = 0o600) => {
        const p = join(dir, name)
        await writeFile(p, content, { mode })
        await chmod(p, mode)
        written.push(p)
        return p
      },
      cleanup: async () => {
        // shred secret-bearing files (best effort) before removing the dir
        for (const p of written) await shred(p)
        await rm(dir, { recursive: true, force: true })
      }
    }
  }

  /**
   * Spawn an engine op. Returns the ChildProcess (utf8 streams) — the runner
   * attaches stdout/stderr/exit listeners.
   */
  spawn({ engineBinPath, args, cwd, env }) {
    const child = cpSpawn(this.#bash, [engineBinPath, ...args], {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    return child
  }
}

/** Overwrite a file's bytes with zeros, then remove it (best-effort secure delete). */
async function shred(p) {
  try {
    const { size } = await stat(p)
    if (size > 0) await writeFile(p, Buffer.alloc(size, 0))
  } catch {
    /* ignore */
  }
  await rm(p, { force: true })
}

/** True if `bin` is resolvable in a login-ish bash (uses the shell builtin `command -v`). */
async function hasBinary(bash, bin) {
  try {
    await execFileP(bash, ['-c', `command -v ${bin}`])
    return true
  } catch {
    return false
  }
}
