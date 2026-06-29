#!/usr/bin/env bash
# lib/systemd.sh — manage systemd services on a remote VPS
# Delegates SSH calls to lib/ssh.sh
set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
LIB_DIR="$(cd "$(dirname "$0")" && pwd)"
SSH_HELPER="${LIB_DIR}/ssh.sh"

usage() {
  cat >&2 <<EOF
Usage:
  $SCRIPT_NAME install  <host> <port> <user> <auth> <key_or_pw> <service_name> <unit_file|->
  $SCRIPT_NAME remove   <host> <port> <user> <auth> <key_or_pw> <service_name>
  $SCRIPT_NAME status   <host> <port> <user> <auth> <key_or_pw> <service_name>
  $SCRIPT_NAME restart  <host> <port> <user> <auth> <key_or_pw> <service_name>
  $SCRIPT_NAME stop     <host> <port> <user> <auth> <key_or_pw> <service_name>
  $SCRIPT_NAME start    <host> <port> <user> <auth> <key_or_pw> <service_name>
  $SCRIPT_NAME disable  <host> <port> <user> <auth> <key_or_pw> <service_name>
  $SCRIPT_NAME enable   <host> <port> <user> <auth> <key_or_pw> <service_name>
EOF
  exit 1
}

die() { echo "$SCRIPT_NAME: error: $*" >&2; exit 1; }

[[ -x "$SSH_HELPER" ]] || die "ssh.sh not found or not executable at: $SSH_HELPER"

ssh_exec()      { "$SSH_HELPER" exec      "$@"; }
ssh_sudo_exec() { "$SSH_HELPER" sudo-exec "$@"; }
ssh_upload()    { "$SSH_HELPER" upload    "$@"; }

# --- Subcommands ---

cmd_install() {
  [[ $# -ge 7 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6" unit_file="$7"

  local remote_unit="/etc/systemd/system/${svc}.service"
  local _tmp_unit=""

  if [[ "$unit_file" == "-" ]]; then
    _tmp_unit="$(mktemp /tmp/${svc}.service.XXXXXX)"
    cat > "$_tmp_unit"
    unit_file="$_tmp_unit"
  else
    [[ -f "$unit_file" ]] || die "Unit file not found: $unit_file"
  fi

  ssh_upload "$host" "$port" "$user" "$auth" "$key_or_pw" "$unit_file" "$remote_unit"
  [[ -n "$_tmp_unit" ]] && rm -f "$_tmp_unit"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" "chmod 644 ${remote_unit}"
  # Restore the SELinux label. cmd_upload stages the unit in /tmp then `mv`s it,
  # and `mv` preserves the source label (user_tmp_t), so on enforcing SELinux
  # hosts (e.g. Rocky/RHEL) the systemd manager is denied read and `enable`
  # reports "Unit does not exist". restorecon relabels it to systemd_unit_file_t.
  # Best-effort: on non-SELinux hosts restorecon is absent and this is a no-op.
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" "restorecon ${remote_unit} 2>/dev/null || true"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" "systemctl daemon-reload"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" "systemctl enable ${svc}"
  echo "Installed and enabled: ${svc}"
}

cmd_remove() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"
  local remote_unit="/etc/systemd/system/${svc}.service"

  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl stop ${svc} 2>/dev/null || true"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl disable ${svc} 2>/dev/null || true"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "rm -f ${remote_unit}"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl daemon-reload"
  echo "Removed: ${svc}"
}

cmd_status() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"
  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl status ${svc} --no-pager -l"
}

cmd_restart() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"

  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl restart ${svc}"

  local state
  state=$(ssh_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl is-active ${svc} 2>/dev/null || echo inactive")
  if [[ "$state" == "active" ]]; then
    echo "Service ${svc} is active"
    return 0
  else
    echo "$SCRIPT_NAME: Service ${svc} is not active after restart (state: ${state})" >&2
    return 1
  fi
}

cmd_stop() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"

  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl stop ${svc}"

  local state
  state=$(ssh_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl is-active ${svc} 2>/dev/null || echo inactive")
  if [[ "$state" != "active" ]]; then
    echo "Service ${svc} stopped (state: ${state})"
    echo "Note: service will still auto-start on boot. Use 'disable' to prevent that."
    return 0
  else
    echo "$SCRIPT_NAME: Service ${svc} is still active after stop" >&2
    return 1
  fi
}

cmd_start() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"

  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl start ${svc}"

  local state
  state=$(ssh_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl is-active ${svc} 2>/dev/null || echo inactive")
  if [[ "$state" == "active" ]]; then
    echo "Service ${svc} is active"
    return 0
  else
    echo "$SCRIPT_NAME: Service ${svc} is not active after start (state: ${state})" >&2
    return 1
  fi
}

cmd_disable() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"

  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl disable ${svc} 2>/dev/null || true"

  echo "Disabled: ${svc} (will not auto-start on boot)"
  echo "Note: any currently running instance is still running. Use 'stop' to stop it."
}

cmd_enable() {
  [[ $# -ge 6 ]] || usage
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" svc="$6"

  ssh_sudo_exec "$host" "$port" "$user" "$auth" "$key_or_pw" \
    "systemctl enable ${svc}"

  echo "Enabled: ${svc} (will auto-start on boot)"
}

[[ $# -ge 1 ]] || usage

subcmd="$1"; shift
case "$subcmd" in
  install)  cmd_install  "$@" ;;
  remove)   cmd_remove   "$@" ;;
  status)   cmd_status   "$@" ;;
  restart)  cmd_restart  "$@" ;;
  stop)     cmd_stop     "$@" ;;
  start)    cmd_start    "$@" ;;
  disable)  cmd_disable  "$@" ;;
  enable)   cmd_enable   "$@" ;;
  *)        usage ;;
esac
