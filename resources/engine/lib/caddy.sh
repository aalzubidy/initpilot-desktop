#!/usr/bin/env bash
# lib/caddy.sh — manage Caddy on a remote VPS
# Delegates SSH calls to lib/ssh.sh
set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
LIB_DIR="$(cd "$(dirname "$0")" && pwd)"
SSH_HELPER="${LIB_DIR}/ssh.sh"

usage() {
  cat >&2 <<EOF
Usage:
  $SCRIPT_NAME is-installed   <host> <port> <user> <auth> <key_or_pw>
  $SCRIPT_NAME get-block      <host> <port> <user> <auth> <key_or_pw> <app>
  $SCRIPT_NAME upsert-block   <host> <port> <user> <auth> <key_or_pw> <app> <block_file|->
  $SCRIPT_NAME remove-block   <host> <port> <user> <auth> <key_or_pw> <app>
  $SCRIPT_NAME validate       <host> <port> <user> <auth> <key_or_pw>
  $SCRIPT_NAME reload         <host> <port> <user> <auth> <key_or_pw>
EOF
  exit 1
}

die() { echo "$SCRIPT_NAME: error: $*" >&2; exit 1; }

[[ -x "$SSH_HELPER" ]] || die "ssh.sh not found or not executable at: $SSH_HELPER"

ssh_exec()      { "$SSH_HELPER" exec      "$@"; }
ssh_sudo_exec() { "$SSH_HELPER" sudo-exec "$@"; }
ssh_upload()    { "$SSH_HELPER" upload    "$@"; }

CONN=()
parse_conn() {
  CONN=("$1" "$2" "$3" "$4" "$5")
}

# Validate a Caddyfile on the remote AS THE USER CADDY RUNS AS.
# `caddy validate` fully provisions the config (it opens log files, storage,
# etc.), so validating as root would (a) create root-owned log files the caddy
# service user then can't write, and (b) miss permission errors the real service
# will hit. Running it as the service user mirrors runtime exactly and keeps any
# files it creates owned correctly. Requires parse_conn to have been called.
# Returns the validate exit code; caddy's own output goes to the terminal.
caddy_validate_remote() {
  local cfg="$1"
  local cuser
  cuser=$(ssh_sudo_exec "${CONN[@]}" "systemctl show -p User --value caddy 2>/dev/null" | tr -d '\r\n')
  [[ -n "$cuser" ]] || cuser="caddy"
  if [[ "$cuser" == "root" ]]; then
    ssh_sudo_exec "${CONN[@]}" "caddy validate --adapter caddyfile --config ${cfg}"
  else
    # ssh_sudo_exec prepends 'sudo', so this runs: sudo -u <cuser> -H caddy validate ...
    ssh_sudo_exec "${CONN[@]}" "-u ${cuser} -H caddy validate --adapter caddyfile --config ${cfg}"
  fi
}

# --- Subcommands ---

cmd_is_installed() {
  [[ $# -ge 5 ]] || usage
  parse_conn "$@"
  ssh_exec "${CONN[@]}" "command -v caddy" >/dev/null 2>&1 && {
    echo "caddy is installed"
    return 0
  } || {
    echo "caddy is NOT installed" >&2
    return 1
  }
}

cmd_get_block() {
  [[ $# -ge 6 ]] || usage
  parse_conn "$1" "$2" "$3" "$4" "$5"
  local app="$6"
  ssh_sudo_exec "${CONN[@]}" \
    "awk '/^# ${app} - InitPilot Configuration/{found=1} found{print} found && /^}/{found=0}' /etc/caddy/Caddyfile"
}

cmd_upsert_block() {
  [[ $# -ge 7 ]] || usage
  parse_conn "$1" "$2" "$3" "$4" "$5"
  local app="$6" block_file="$7"
  local domain="${8:-}"   # optional; if it contains '/', path-based routing mode

  local tmp_caddyfile
  tmp_caddyfile="$(mktemp /tmp/Caddyfile.XXXXXX)"
  local tmp_block
  tmp_block="$(mktemp /tmp/caddy-block.XXXXXX)"
  local remote_caddyfile="/tmp/Caddyfile-initpilot-edit"

  if [[ "$block_file" == "-" ]]; then
    cat > "$tmp_block"
  else
    [[ -f "$block_file" ]] || die "Block file not found: $block_file"
    cp "$block_file" "$tmp_block"
  fi

  # Download current Caddyfile
  if ! ssh_sudo_exec "${CONN[@]}" "cat /etc/caddy/Caddyfile" >"$tmp_caddyfile" 2>/dev/null; then
    printf '' >"$tmp_caddyfile"
  fi

  if [[ "$domain" == */* ]]; then
    # Path-based mode: insert route snippet inside the shared "site_addr { }" host block.
    # gen.sh emits the snippet bounded by "# BEGIN app" / "# END app" markers.
    local domain_host="${domain%%/*}"
    local host_only="${domain_host%%:*}"
    local site_addr
    if [[ "$host_only" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      site_addr="http://${domain_host}"
    else
      site_addr="${domain_host}"
    fi

    python3 - "$tmp_caddyfile" "$app" "$site_addr" "$tmp_block" <<'PYEOF'
import sys
caddyfile_path = sys.argv[1]
app            = sys.argv[2]
site_addr      = sys.argv[3]  # e.g. "http://192.168.122.10" or "myapp.com"
route_file     = sys.argv[4]

with open(route_file) as f:
    route = f.read()

with open(caddyfile_path) as f:
    content = f.read()

# Step 1a: Remove legacy site block ("# app - InitPilot Configuration" + brace-counted block).
# This handles upgrades from the old deprecated path-in-address format.
old_marker = '# ' + app + ' - InitPilot Configuration'
lines = content.split('\n')
out = []
skip = False
depth = 0
entered = False
for line in lines:
    if not skip and line.strip().startswith(old_marker):
        skip = True
        depth = 0
        entered = False
    if skip:
        depth += line.count('{') - line.count('}')
        if depth > 0:
            entered = True
        if entered and depth <= 0:
            skip = False
        continue
    out.append(line)
content = '\n'.join(out).rstrip() + '\n'

# Step 1b: Remove new-format route (BEGIN…END markers).
begin_marker = '# BEGIN ' + app
end_marker   = '# END '   + app
idx_begin = content.find(begin_marker)
if idx_begin != -1:
    idx_end = content.find(end_marker, idx_begin)
    if idx_end != -1:
        idx_end += len(end_marker)
        if idx_end < len(content) and content[idx_end] == '\n':
            idx_end += 1
        content = content[:idx_begin] + content[idx_end:]

# Step 2: Find or create the host block
host_line = site_addr + ' {'
lines = content.split('\n')
host_idx = next((i for i, l in enumerate(lines) if l.strip() == host_line), None)

route_lines = route.splitlines()

if host_idx is None:
    # Create new host block at end of file with catch-all inside
    new_block = ['', host_line] + route_lines + \
        ['    handle {', '        respond "InitPilot managed server"', '    }', '}', '']
    content = content.rstrip('\n') + '\n' + '\n'.join(new_block)
else:
    # Insert route right after the opening brace line
    lines = lines[:host_idx + 1] + route_lines + lines[host_idx + 1:]
    content = '\n'.join(lines)

with open(caddyfile_path, 'w') as f:
    f.write(content)
PYEOF

  else
    # Hostname/port mode: emit a standalone site block. Remove any prior block for
    # this app in EITHER format before appending the new one:
    #   - legacy "# app - InitPilot Configuration" brace-counted site block
    #   - "# BEGIN app" / "# END app" route snippet left over from path-based mode
    #     (it may be nested inside a shared "http://IP { }" host block — only the
    #     snippet is removed; the shared block is left intact for any other apps).
    python3 - "$tmp_caddyfile" "$app" <<'PYEOF'
import sys
path = sys.argv[1]
app  = sys.argv[2]

with open(path) as f:
    content = f.read()

# Remove legacy "# app - InitPilot Configuration" brace-counted block.
marker = '# ' + app + ' - InitPilot Configuration'
lines = content.split('\n')
out = []
skip = False
depth = 0
entered = False
for line in lines:
    if not skip and line.strip().startswith(marker):
        skip = True
        depth = 0
        entered = False
    if skip:
        depth += line.count('{') - line.count('}')
        if depth > 0:
            entered = True
        if entered and depth <= 0:
            skip = False
        continue
    out.append(line)
content = '\n'.join(out).rstrip() + '\n'

# Remove "# BEGIN app" ... "# END app" route snippet (path-based leftover).
begin_marker = '# BEGIN ' + app
end_marker   = '# END '   + app
idx_begin = content.find(begin_marker)
if idx_begin != -1:
    idx_end = content.find(end_marker, idx_begin)
    if idx_end != -1:
        idx_end += len(end_marker)
        if idx_end < len(content) and content[idx_end] == '\n':
            idx_end += 1
        content = content[:idx_begin] + content[idx_end:]

with open(path, 'w') as f:
    f.write(content)
PYEOF

    # Append new block
    { echo ""; cat "$tmp_block"; echo ""; } >>"$tmp_caddyfile"
  fi

  ssh_upload "${CONN[@]}" "$tmp_caddyfile" "$remote_caddyfile"
  # Make the staged file readable by the caddy service user (validate runs as it).
  ssh_sudo_exec "${CONN[@]}" "chmod 0644 ${remote_caddyfile}" >/dev/null 2>&1 || true

  # Validate the STAGED file BEFORE replacing the live config. If it is invalid,
  # the live /etc/caddy/Caddyfile is left untouched so Caddy keeps serving the
  # last-good config (the previous order overwrote first, then validated, which
  # could leave a broken file in place). Validation runs as the caddy user.
  if ! caddy_validate_remote "${remote_caddyfile}"; then
    echo "$SCRIPT_NAME: Caddy validation FAILED on staged config — live config left unchanged" >&2
    ssh_sudo_exec "${CONN[@]}" "rm -f ${remote_caddyfile}" >/dev/null 2>&1 || true
    rm -f "$tmp_caddyfile" "$tmp_block"
    return 1
  fi
  echo "Caddy config is valid"

  # mv from /tmp preserves the source's SELinux label (user_tmp_t), which the
  # confined caddy service cannot read ("permission denied" on start). restorecon
  # relabels it back to the policy default (httpd_config_t). Best-effort: no-op on
  # non-SELinux systems.
  ssh_sudo_exec "${CONN[@]}" "mv ${remote_caddyfile} /etc/caddy/Caddyfile && chmod 644 /etc/caddy/Caddyfile && (restorecon /etc/caddy/Caddyfile 2>/dev/null || true)"
  rm -f "$tmp_caddyfile" "$tmp_block"
  cmd_reload "$1" "$2" "$3" "$4" "$5"
}

cmd_remove_block() {
  [[ $# -ge 6 ]] || usage
  parse_conn "$1" "$2" "$3" "$4" "$5"
  local app="$6"

  local tmp_caddyfile
  tmp_caddyfile="$(mktemp /tmp/Caddyfile.XXXXXX)"
  local remote_caddyfile="/tmp/Caddyfile-initpilot-edit"

  ssh_sudo_exec "${CONN[@]}" "cat /etc/caddy/Caddyfile" >"$tmp_caddyfile"

  # Remove this app's block in EITHER format (legacy site block or BEGIN/END route).
  python3 - "$tmp_caddyfile" "$app" <<'PYEOF'
import sys
path = sys.argv[1]
app  = sys.argv[2]

with open(path) as f:
    content = f.read()

# Remove legacy "# app - InitPilot Configuration" brace-counted block.
marker = '# ' + app + ' - InitPilot Configuration'
lines = content.split('\n')
out = []
skip = False
depth = 0
entered = False
for line in lines:
    if not skip and line.strip().startswith(marker):
        skip = True
        depth = 0
        entered = False
    if skip:
        depth += line.count('{') - line.count('}')
        if depth > 0:
            entered = True
        if entered and depth <= 0:
            skip = False
        continue
    out.append(line)
content = '\n'.join(out).rstrip() + '\n'

# Remove "# BEGIN app" ... "# END app" route snippet.
begin_marker = '# BEGIN ' + app
end_marker   = '# END '   + app
idx_begin = content.find(begin_marker)
if idx_begin != -1:
    idx_end = content.find(end_marker, idx_begin)
    if idx_end != -1:
        idx_end += len(end_marker)
        if idx_end < len(content) and content[idx_end] == '\n':
            idx_end += 1
        content = content[:idx_begin] + content[idx_end:]

with open(path, 'w') as f:
    f.write(content)
PYEOF

  ssh_upload "${CONN[@]}" "$tmp_caddyfile" "$remote_caddyfile"
  ssh_sudo_exec "${CONN[@]}" "chmod 0644 ${remote_caddyfile}" >/dev/null 2>&1 || true

  # Validate before replacing the live config (see cmd_upsert_block).
  if ! caddy_validate_remote "${remote_caddyfile}"; then
    echo "$SCRIPT_NAME: Caddy validation FAILED on staged config — live config left unchanged" >&2
    ssh_sudo_exec "${CONN[@]}" "rm -f ${remote_caddyfile}" >/dev/null 2>&1 || true
    rm -f "$tmp_caddyfile"
    return 1
  fi

  # mv from /tmp preserves the source's SELinux label (user_tmp_t), which the
  # confined caddy service cannot read ("permission denied" on start). restorecon
  # relabels it back to the policy default (httpd_config_t). Best-effort: no-op on
  # non-SELinux systems.
  ssh_sudo_exec "${CONN[@]}" "mv ${remote_caddyfile} /etc/caddy/Caddyfile && chmod 644 /etc/caddy/Caddyfile && (restorecon /etc/caddy/Caddyfile 2>/dev/null || true)"
  rm -f "$tmp_caddyfile"

  cmd_reload "$1" "$2" "$3" "$4" "$5"
  echo "Removed Caddy block for: $app"
}

cmd_validate() {
  [[ $# -ge 5 ]] || usage
  parse_conn "$@"
  if caddy_validate_remote "/etc/caddy/Caddyfile"; then
    echo "Caddy config is valid"
    return 0
  else
    echo "$SCRIPT_NAME: Caddy config validation FAILED" >&2
    return 1
  fi
}

cmd_reload() {
  [[ $# -ge 5 ]] || usage
  parse_conn "$@"
  if ssh_sudo_exec "${CONN[@]}" "systemctl reload caddy" 2>/dev/null; then
    echo "Caddy reloaded"
  else
    echo "Reload failed, attempting restart..." >&2
    ssh_sudo_exec "${CONN[@]}" "systemctl restart caddy"
    echo "Caddy restarted"
  fi
}

[[ $# -ge 1 ]] || usage

subcmd="$1"; shift
case "$subcmd" in
  is-installed)  cmd_is_installed  "$@" ;;
  get-block)     cmd_get_block     "$@" ;;
  upsert-block)  cmd_upsert_block  "$@" ;;
  remove-block)  cmd_remove_block  "$@" ;;
  validate)      cmd_validate      "$@" ;;
  reload)        cmd_reload        "$@" ;;
  *)             usage ;;
esac
