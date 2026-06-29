// ExecutionBackend — the seam between the runner and the platform.
// Two v1 implementations: LocalBashBackend (macOS/Linux) and WslBackend (Windows).
// A future `node` backend could replace the bash engine behind this same interface.
//
// Interface (all async unless noted):
//   id: 'local-bash' | 'wsl'
//   preflight(): Promise<{ ok, issues: string[], info: object }>
//   toExecPath(hostPath: string): Promise<string>      // host path -> path valid INSIDE the env
//   provideFile({ content?, hostPath?, name, mode? }): Promise<{ execPath, cleanup }>
//   spawn({ engineBinPath, args, cwd, env }): SpawnHandle
//
// SpawnHandle:
//   stdout, stderr   (Readable streams, utf8)
//   kill(signal?)
//   on('exit', (code, signal) => void)
//   on('error', (err) => void)

/** @typedef {{ ok: boolean, issues: string[], info: Record<string, any> }} PreflightReport */

// This module is documentation + a light factory home; concrete classes live alongside.
export const BACKEND_IDS = Object.freeze({ LOCAL_BASH: 'local-bash', WSL: 'wsl' })
