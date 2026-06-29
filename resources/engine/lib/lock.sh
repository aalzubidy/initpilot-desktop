#!/usr/bin/env bash
# lib/lock.sh — global single-operation mutex for mutating bin/ ops.
#
# SOURCED (not exec'd): the flock fd must live in the calling bin/ process so the
# kernel auto-releases it when that process exits — normal exit, crash, Ctrl-C, or
# kill all release it instantly, with NO stale lockfile to clean up. A separate
# subprocess could not hold the lock (flock would release when it returned).
#
# Only MUTATING bin/ ops acquire this lock (setup, deploy --apply, the mutating
# manage subcommands, github --apply). Read-only ops (health, discover, state, any
# --plan) do NOT source this, so they are never blocked by a running mutation.
#
# Usage (from a bin/ script, after arg parsing, before any SSH/mutation):
#   source "${LIB}/lock.sh"
#   initpilot_acquire_lock

initpilot_acquire_lock() {
  local lock_dir="${XDG_RUNTIME_DIR:-/tmp}/initpilot-ssh"
  local lock_file="${lock_dir}/initpilot.lock"
  mkdir -p "$lock_dir" 2>/dev/null || true

  # Graceful degradation: flock ships with util-linux on every supported Linux
  # agent. If it is somehow absent, warn and proceed rather than hard-failing.
  if ! command -v flock >/dev/null 2>&1; then
    echo "warning: flock not found — concurrency lock disabled" >&2
    return 0
  fi

  # fd 9 stays open for the lifetime of the calling process; the kernel releases
  # the lock when that process exits (no manual cleanup, no stale-lock wedge).
  exec 9>"$lock_file"
  if ! flock -w 3 9; then
    echo "error: another InitPilot operation is already running." >&2
    echo "Only one mutating operation may run at a time (shared Caddyfile/systemd state)." >&2
    echo "If it is stuck, kill that process — the lock releases automatically when it" >&2
    echo "exits (nothing to clean up). Lockfile: ${lock_file}" >&2
    exit 1
  fi
}
