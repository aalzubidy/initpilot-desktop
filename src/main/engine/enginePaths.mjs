// enginePaths — locate the vendored bash engine in dev, packaged, and headless (smoke) runs.
// Deliberately does NOT import 'electron' so this module also runs under plain Node.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

let cachedEngineDir = null

/**
 * Build the ordered list of candidate engine roots. Crucially this is
 * depth-INDEPENDENT: it walks up from this module's directory checking for
 * `resources/engine/bin` at every level, so it works whether the module runs
 * from source (`desktop/src/main/engine`, depth 3) or from the electron-vite
 * bundle (`desktop/out/main`, depth 2) — no hardcoded `../../../`.
 * @returns {string[]}
 */
function engineCandidates() {
  const out = []
  const override = process.env.INITPILOT_ENGINE_DIR
  if (override) out.push(resolve(override))

  if (process.resourcesPath) out.push(join(process.resourcesPath, 'engine'))

  // walk up from HERE (and from cwd, which is desktop/ under electron-vite dev)
  for (const start of [HERE, process.cwd()]) {
    let dir = start
    for (let i = 0; i < 8; i++) {
      out.push(join(dir, 'resources', 'engine'))
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  }
  return out
}

/**
 * Resolve the engine root (containing bin/ lib/ scripts/). Tries, in order:
 *   1. INITPILOT_ENGINE_DIR env override
 *   2. packaged: process.resourcesPath/engine (electron-builder extraResources)
 *   3. nearest ancestor of this module (or cwd) holding resources/engine/bin
 * Returns the first candidate whose `bin/` exists; otherwise the first candidate
 * so any error message names a concrete path. Result is cached.
 * @returns {string} absolute path to the engine root
 */
export function getEngineDir() {
  if (cachedEngineDir) return cachedEngineDir
  const candidates = engineCandidates()
  const found = candidates.find((c) => existsSync(join(c, 'bin')))
  cachedEngineDir = found || candidates[0] || resolve(HERE, 'resources', 'engine')
  return cachedEngineDir
}

/**
 * Absolute path to a public bin/ op (e.g. 'deploy', 'dns'). Throws a clear,
 * actionable error if the resolved binary is missing — otherwise the engine
 * would spawn against a nonexistent path and exit 127 with empty stdout.
 */
export function getBinPath(op) {
  const dir = getEngineDir()
  const binPath = join(dir, 'bin', op)
  if (!existsSync(binPath)) {
    throw new Error(`engine binary not found: ${binPath} (engine dir: ${dir})`)
  }
  return binPath
}

/** Pinned engine version string written at vendor time (or 'unknown'). */
export function getEngineVersion() {
  try {
    return readFileSync(join(getEngineDir(), 'ENGINE_VERSION'), 'utf8').trim()
  } catch {
    return 'unknown'
  }
}
