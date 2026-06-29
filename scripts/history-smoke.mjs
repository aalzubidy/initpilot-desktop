// History store smoke — split index + per-run logs, headless.
// Proves: add() writes a small index row + a heavy per-run log file, list()
// returns newest-first, get() merges meta + lazily-read output, and MAX_RUNS
// eviction unlinks the oldest log files. Run: node scripts/history-smoke.mjs
import { mkdtemp, readFile, access, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HistoryStore } from '../src/main/store/historyStore.mjs'

let failures = 0
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!cond) failures++
}
const exists = async (p) => {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

const mkRun = (n, status = 'success') => ({
  meta: {
    id: `run-${n}`,
    app: `app${n}`,
    server: 'vps',
    status,
    exitCode: status === 'success' ? 0 : 1,
    error: status === 'failed' ? 'x'.repeat(500) : undefined,
    startedAt: 1000 + n,
    finishedAt: 2000 + n,
    durationMs: 1000
  },
  full: {
    id: `run-${n}`,
    app: `app${n}`,
    server: 'vps',
    mode: 'apply',
    stdout: `stdout for run ${n}\n`.repeat(3),
    stderr: `stderr ${n}`,
    result: { ok: status === 'success' },
    params: { app: `app${n}`, server: 'vps', mode: 'apply' }
  }
})

async function main() {
  const dataDir = await mkdtemp(join(tmpdir(), 'initpilot-hist-'))
  const store = new HistoryStore(dataDir)
  await store.load()
  ok(store.list().length === 0, 'fresh history is empty')

  await store.add(mkRun(1))
  await store.add(mkRun(2, 'failed'))

  const list = store.list()
  ok(list.length === 2, 'two runs recorded')
  ok(list[0].id === 'run-2', 'list is newest-first (unshift)')
  ok(list[0].stdout === undefined, 'index row carries NO heavy stdout (stays small)')
  ok(list[0].error.length === 300, 'error truncated to 300 chars in index')

  const idx = JSON.parse(await readFile(join(dataDir, 'deploy-history.json'), 'utf8'))
  ok(!JSON.stringify(idx).includes('stdout for run'), 'index file does not contain script output')
  ok(await exists(join(dataDir, 'deploy-logs', 'run-1.json')), 'per-run log file written')

  const full = await store.get('run-1')
  ok(full.app === 'app1' && full.status === 'success', 'get() merges index meta')
  ok(full.stdout.includes('stdout for run 1'), 'get() lazily loads captured output')
  ok((await store.get('nope')) === null, 'get() of unknown id returns null')

  // eviction: push past MAX_RUNS (200) — oldest log files must be unlinked.
  for (let n = 3; n <= 205; n++) await store.add(mkRun(n))
  ok(store.list().length === 200, 'index capped at MAX_RUNS (200)')
  ok(!(await exists(join(dataDir, 'deploy-logs', 'run-1.json'))), 'evicted run-1 log file removed')
  ok(await exists(join(dataDir, 'deploy-logs', 'run-205.json')), 'newest run log file kept')

  await store.clear()
  ok(store.list().length === 0, 'clear() empties the index')
  ok((await readdir(join(dataDir, 'deploy-logs'))).length === 0, 'clear() removes all log files')

  console.log(failures === 0 ? '\n\x1b[32mHISTORY SMOKE: ALL PASS\x1b[0m' : `\n\x1b[31mHISTORY SMOKE: ${failures} FAILURE(S)\x1b[0m`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('history smoke crashed:', e)
  process.exit(2)
})
