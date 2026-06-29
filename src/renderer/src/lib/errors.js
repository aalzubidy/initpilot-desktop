// Turn raw IPC / engine errors into something a person can read.
//
// Electron wraps thrown main-process errors as
//   "Error invoking remote method 'vault:unlock': Error: invalid master password"
// which is noise to the user. We strip the wrapper, then map a few known
// messages to friendly copy; anything else falls through cleaned-up.

const MAP = [
  [/invalid master password/i, 'Incorrect master password — please try again.'],
  [/vault is locked/i, 'Your vault is locked. Unlock it and try again.'],
  [/passwords do not match/i, 'Passwords do not match.'],
  [/unknown op/i, 'That action is not available.']
]

export function friendlyError(e) {
  let msg = String(e?.message ?? e ?? '').trim()
  // Peel the IPC wrapper and any leading "Error:" prefixes.
  msg = msg.replace(/^Error invoking remote method '[^']*':\s*/i, '')
  msg = msg.replace(/^(Error:\s*)+/i, '').trim()
  for (const [re, friendly] of MAP) {
    if (re.test(msg)) return friendly
  }
  return msg || 'Something went wrong. Please try again.'
}
