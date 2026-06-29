// Pure functions that turn a raw op result into a display descriptor:
//   { severity, title, note?, facts?: [{label,value,mono?}], chips?: [{label,color?}],
//     links?: [{label,href}], empty?: bool }
//
// Every formatter degrades to a generic key/value view for unexpected shapes, and
// ResultView always offers a "View raw" toggle — so nothing is ever un-renderable.

const isPrimitive = (v) =>
  v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'

export function humanize(key) {
  return String(key)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim()
}

// Top-level descriptor builder dispatched from result.op.
export function formatResult(result) {
  if (!result) return null

  if (result.status !== 'success') {
    return {
      severity: 'error',
      title: 'Operation failed',
      note: result.error || result.parseError || 'The operation did not complete successfully.',
      exitCode: result.exitCode
    }
  }

  // apply-mode ops (deploy/setup) parse to a RESULT line rather than JSON data.
  if (result.data === undefined && result.result) {
    return {
      severity: 'success',
      title: 'Applied successfully',
      facts: primitiveFacts(result.result),
      exitCode: result.exitCode
    }
  }

  const d = result.data
  let desc
  switch (result.op) {
    case 'dns':
      desc = fmtDns(d)
      break
    case 'discover':
      desc = fmtDiscover(d)
      break
    case 'github':
      desc = fmtGithub(d)
      break
    case 'health':
      desc = fmtHealth(d)
      break
    default:
      desc = generic(d)
  }
  return { exitCode: result.exitCode, ...desc }
}

function fmtDns(d) {
  if (!d || typeof d !== 'object') return generic(d)
  if (d.dns_required === false) {
    return {
      severity: 'info',
      title: 'No DNS record needed',
      note: d.reason || 'This app is served without a domain that requires a DNS record.'
    }
  }
  const r = d.record || {}
  return {
    severity: 'success',
    title: 'DNS record required',
    note: d.host_field_help,
    facts: [
      { label: 'Type', value: r.type, mono: true },
      { label: 'Host', value: r.host, mono: true },
      { label: 'Value', value: r.value, mono: true },
      { label: 'TTL', value: r.ttl != null ? String(r.ttl) : undefined }
    ].filter((f) => f.value != null)
  }
}

function fmtDiscover(d) {
  const apps = Array.isArray(d) ? d : Array.isArray(d?.apps) ? d.apps : null
  if (!apps) return generic(d)
  const names = apps.map((a) =>
    typeof a === 'string' ? a : a.name || a.app || a.id || JSON.stringify(a)
  )
  return {
    severity: 'success',
    title: `${apps.length} app${apps.length === 1 ? '' : 's'} discovered`,
    chips: names.map((n) => ({ label: n })),
    empty: apps.length === 0,
    note: apps.length === 0 ? 'No apps were found on this server.' : undefined
  }
}

function fmtGithub(d) {
  if (d && (d.pr_url || d.pull_request_url)) {
    const href = d.pr_url || d.pull_request_url
    return {
      severity: 'success',
      title: 'Pull request opened',
      note: 'Review and merge the PR to activate the GitHub Actions workflow.',
      links: [{ label: 'Open pull request', href }],
      facts: primitiveFacts(d, ['pr_url', 'pull_request_url'])
    }
  }
  return { ...generic(d), title: 'Workflow preview' }
}

function fmtHealth(d) {
  if (!d || typeof d !== 'object') return generic(d)
  // Health is a bag of checks; treat an overall status/ok field as the headline.
  const overall = d.status || d.overall || (d.ok === true ? 'healthy' : d.ok === false ? 'unhealthy' : null)
  const g = generic(d)
  return {
    ...g,
    title: overall ? `Health: ${humanize(String(overall))}` : 'Health check',
    severity: d.ok === false || /fail|down|unhealthy|error/i.test(String(overall || '')) ? 'warning' : 'success'
  }
}

// Generic: primitives become facts, booleans become colored chips, nested
// objects/arrays are left for the raw view. Always safe.
function generic(d) {
  if (d == null) return { severity: 'success', title: 'Done', note: 'No data returned.' }
  if (isPrimitive(d)) return { severity: 'success', title: 'Result', note: String(d) }
  if (Array.isArray(d)) {
    return {
      severity: 'success',
      title: `${d.length} item${d.length === 1 ? '' : 's'}`,
      chips: d.filter(isPrimitive).map((v) => ({ label: String(v) })),
      empty: d.length === 0
    }
  }
  const facts = []
  const chips = []
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === 'boolean') chips.push({ label: humanize(k), color: v ? 'success' : 'default' })
    else if (isPrimitive(v)) facts.push({ label: humanize(k), value: String(v) })
  }
  return { severity: 'success', title: 'Result', facts, chips }
}

function primitiveFacts(obj, exclude = []) {
  if (!obj || typeof obj !== 'object') return []
  return Object.entries(obj)
    .filter(([k, v]) => isPrimitive(v) && !exclude.includes(k))
    .map(([k, v]) => ({ label: humanize(k), value: String(v) }))
}

// --- deployment URL helpers (used by the Dashboard HTTP ping) ---

// Resolve a deployment `domain` field into a probeable URL. Bare IP:port or any
// host carrying an explicit port is treated as plain HTTP; real domains as HTTPS.
export function domainToUrl(domain) {
  if (!domain) return null
  const d = String(domain).trim()
  if (/^https?:\/\//i.test(d)) return d
  const hasPort = /:\d+$/.test(d)
  return `${hasPort ? 'http' : 'https'}://${d}`
}
