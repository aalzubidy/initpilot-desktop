// opSpec — the single source of truth for the engine's CLI contract.
// Every op maps to: how to build argv, whether it mutates shared VPS state
// (so the runner serializes it through the mutation queue / the engine's flock),
// and how to parse its output. Keep this in lockstep with the vendored engine
// (resources/engine/ENGINE_VERSION) — it is the one chokepoint for engine drift.
//
// Params shape passed to argv()/mutating():
//   { app, server, mode: 'plan'|'apply', subcmd, extra: string[] }
//
// parse modes:
//   'json'           stdout is one JSON document
//   'result'         scan stdout for a RESULT line + use exit code
//   'json-or-result' plan -> json, apply -> result

const MANAGE_MUTATING = ['restart', 'stop', 'start', 'disable', 'enable', 'delete']

/** @type {Record<string, {
 *   argv: (p: any) => string[],
 *   mutating: (p: any) => boolean,
 *   parse: 'json' | 'result' | 'json-or-result' | ((p:any) => 'json'|'result'),
 *   resultLine?: string,
 * }>} */
export const OP_SPEC = {
  setup: {
    // default is APPLY; only --plan is read-only
    argv: (p) => [p.server, ...(p.mode === 'plan' ? ['--plan'] : [])],
    mutating: (p) => p.mode !== 'plan',
    parse: (p) => (p.mode === 'plan' ? 'json' : 'result'),
    resultLine: 'PROVISION_RESULT'
  },

  deploy: {
    // default is PLAN; apply must be explicit
    argv: (p) => [p.app, p.server, p.mode === 'apply' ? '--apply' : '--plan'],
    mutating: (p) => p.mode === 'apply',
    parse: 'json-or-result',
    resultLine: 'DEPLOY_RESULT'
  },

  health: {
    argv: (p) => [p.app, p.server],
    mutating: () => false,
    parse: 'json'
  },

  discover: {
    argv: (p) => [p.server],
    mutating: () => false,
    parse: 'json'
  },

  state: {
    argv: (p) => [p.server, ...(p.app ? [p.app] : [])],
    mutating: () => false,
    parse: 'json'
  },

  dns: {
    argv: (p) => [p.app, p.server],
    mutating: () => false,
    parse: 'json'
  },

  github: {
    argv: (p) => [p.app, p.server, p.mode === 'apply' ? '--apply' : '--plan'],
    mutating: (p) => p.mode === 'apply',
    parse: 'json'
  },

  manage: {
    argv: (p) => [p.app, p.server, p.subcmd, ...(p.extra || [])],
    mutating: (p) =>
      MANAGE_MUTATING.includes(p.subcmd) ||
      (p.subcmd === 'rollback' && (p.extra || []).includes('--apply')),
    // Every manage subcommand emits a JSON document on stdout (status/logs, and the
    // mutating ones too — restart/stop/start/enable/disable/delete/rollback all
    // `jq -n …`). The RESULT line is on stderr, embedded in the JSON `health` field.
    parse: 'json'
  }
}

/** Resolve a possibly-functional spec field against params. */
export function resolveParse(spec, params) {
  return typeof spec.parse === 'function' ? spec.parse(params) : spec.parse
}

export function isMutating(op, params) {
  const spec = OP_SPEC[op]
  if (!spec) throw new Error(`unknown op: ${op}`)
  return spec.mutating(params)
}
