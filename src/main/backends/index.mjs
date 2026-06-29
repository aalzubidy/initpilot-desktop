// Backend selector — OS detection picks the execution backend.
// macOS/Linux -> local-bash (simple path). Windows -> wsl (added in M2).
import { LocalBashBackend } from './LocalBashBackend.mjs'

let cached = null

export function getBackend() {
  if (cached) return cached
  if (process.platform === 'win32') {
    // M2: return new WslBackend()
    throw new Error('Windows (WSL) backend not yet implemented (M2)')
  }
  cached = new LocalBashBackend()
  return cached
}
