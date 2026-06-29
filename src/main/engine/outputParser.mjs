// outputParser — turn raw engine stdout/exit into a structured result.
// Never throws on bad output: returns a { parseError, raw } shape the UI can show.

const RESULT_RE = /\b(DEPLOY_RESULT|PROVISION_RESULT|RESULT)\s+(success|failed)\b/

/**
 * @param {string} stdout
 * @returns {{ ok: true, data: any } | { ok: false, parseError: string, raw: string }}
 */
export function parseJson(stdout) {
  const text = (stdout || '').trim()
  if (!text) return { ok: false, parseError: 'empty stdout', raw: stdout || '' }
  try {
    return { ok: true, data: JSON.parse(text) }
  } catch (e) {
    // Some ops may interleave a stray line; try the largest {...} / [...] span.
    const span = extractJsonSpan(text)
    if (span) {
      try {
        return { ok: true, data: JSON.parse(span) }
      } catch {
        /* fall through */
      }
    }
    return { ok: false, parseError: String(e && e.message ? e.message : e), raw: stdout || '' }
  }
}

/**
 * @param {string} stdout
 * @param {number} exitCode
 * @returns {{ status: 'success'|'failed', resultLine: string|null, exitCode: number }}
 */
export function parseResult(stdout, exitCode) {
  const m = RESULT_RE.exec(stdout || '')
  const lineStatus = m ? m[2] : null
  // success requires BOTH the RESULT line saying success AND a clean exit.
  const status = lineStatus === 'success' && exitCode === 0 ? 'success' : 'failed'
  return { status, resultLine: m ? m[0] : null, exitCode }
}

function extractJsonSpan(text) {
  const firstObj = text.indexOf('{')
  const firstArr = text.indexOf('[')
  let start = -1
  if (firstObj === -1) start = firstArr
  else if (firstArr === -1) start = firstObj
  else start = Math.min(firstObj, firstArr)
  if (start === -1) return null
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  const end = text.lastIndexOf(close)
  if (end <= start) return null
  return text.slice(start, end + 1)
}
