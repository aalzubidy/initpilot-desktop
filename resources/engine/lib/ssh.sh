#!/usr/bin/env bash
# lib/ssh.sh — SSH/SCP executor with ControlMaster multiplexing
# Usage: ssh.sh [--dry-run] <subcommand> [args...]
#
# open / close establish and tear down the master connection.
# All other subcommands reuse the master socket automatically.
# bin/* scripts call open once, run all operations, close on EXIT.
set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
# Socket directory — per-user, not world-accessible
SOCK_DIR="${XDG_RUNTIME_DIR:-/tmp}/initpilot-ssh"

usage() {
  cat >&2 <<EOF
Usage:
  $SCRIPT_NAME [--dry-run] open        <host> <port> <user> <auth> <key_or_pw>
  $SCRIPT_NAME [--dry-run] close       <host> <port> <user> <auth> <key_or_pw>
  $SCRIPT_NAME [--dry-run] exec        <host> <port> <user> <auth> <key_or_pw> <command>
  $SCRIPT_NAME [--dry-run] test        <host> <port> <user> <auth> <key_or_pw>
  $SCRIPT_NAME [--dry-run] upload      <host> <port> <user> <auth> <key_or_pw> <local_path> <remote_path>
  $SCRIPT_NAME [--dry-run] pipe        <host> <port> <user> <auth> <key_or_pw> <remote_path>
  $SCRIPT_NAME [--dry-run] sudo-exec   <host> <port> <user> <auth> <key_or_pw> <command>
  $SCRIPT_NAME [--dry-run] bash-script <host> <port> <user> <auth> <key_or_pw>

auth: key | password
key_or_pw: path to SSH key (auth=key) or password (auth=password)

open:        establishes a multiplexed master connection (one handshake per script)
close:       tears down the master connection
pipe:        reads from stdin, writes to remote_path (no local temp file needed)
bash-script: reads a bash script from stdin and executes it remotely via 'bash -s'
EOF
  exit 1
}

die() { echo "$SCRIPT_NAME: error: $*" >&2; exit 1; }

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
  shift
fi

# --- Input validation ---
validate_safe() {
  local label="$1" value="$2"
  local _unsafe='[;&|`$]'
  if [[ "$value" =~ $_unsafe ]]; then
    die "Unsafe characters in $label: $value"
  fi
}

# --- Compute socket path for a given connection ---
sock_path() {
  local host="$1" port="$2" user="$3"
  # Sanitize for use in filename
  local safe_host="${host//[^a-zA-Z0-9._-]/_}"
  printf '%s/%s_%s_%s.sock' "$SOCK_DIR" "$user" "$safe_host" "$port"
}

# --- SSH option builder ---
# Builds SSH_BASE / SCP_BASE arrays including ControlMaster options.
# With ControlMaster=auto, the first call transparently becomes the master;
# all subsequent calls from the same process tree reuse the socket.
build_ssh_cmd() {
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"
  validate_safe "host" "$host"
  validate_safe "user" "$user"

  local sock
  sock="$(sock_path "$host" "$port" "$user")"

  SSH_OPTS=(
    -o StrictHostKeyChecking=accept-new
    -o ConnectTimeout=10
    -o ServerAliveInterval=30
    -o ControlMaster=auto
    -o "ControlPath=${sock}"
    -o ControlPersist=60s
  )

  if [[ "$auth" == "key" ]]; then
    SSH_OPTS+=(-o BatchMode=yes -i "$key_or_pw")
    SSH_BASE=(ssh "${SSH_OPTS[@]}" -p "$port" "${user}@${host}")
    SCP_BASE=(scp "${SSH_OPTS[@]}" -P "$port")
    USE_SSHPASS=false
  elif [[ "$auth" == "password" ]]; then
    [[ -n "$key_or_pw" ]] || die "no SSH password configured for this server (auth=password)"
    command -v sshpass >/dev/null 2>&1 || die "sshpass is required for password auth"
    SSH_BASE=(sshpass -e ssh "${SSH_OPTS[@]}" -p "$port" "${user}@${host}")
    SCP_BASE=(sshpass -e scp "${SSH_OPTS[@]}" -P "$port")
    USE_SSHPASS=true
    export SSHPASS="$key_or_pw"
  else
    die "auth must be 'key' or 'password', got: $auth"
  fi
}

run_or_dry() {
  if $DRY_RUN; then
    echo "[DRY-RUN] $*"
  else
    "$@"
  fi
}

# --- Subcommands ---

cmd_open() {
  [[ $# -ge 5 ]] || { echo "$SCRIPT_NAME open: requires host port user auth key_or_pw" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"

  local sock
  sock="$(sock_path "$host" "$port" "$user")"

  if $DRY_RUN; then
    echo "[DRY-RUN] Open SSH master: ${user}@${host}:${port} (socket: ${sock})"
    return 0
  fi

  # Already open
  if [[ -S "$sock" ]]; then
    echo "SSH master already connected: ${user}@${host}:${port}" >&2
    return 0
  fi

  mkdir -p "$SOCK_DIR"
  chmod 700 "$SOCK_DIR"

  # Build master-specific opts (ControlMaster=yes for the master process itself)
  local master_opts=(
    -o StrictHostKeyChecking=accept-new
    -o ConnectTimeout=10
    -o ServerAliveInterval=30
    -o ControlMaster=yes
    -o "ControlPath=${sock}"
    -o ControlPersist=60s
  )

  if [[ "$auth" == "key" ]]; then
    master_opts+=(-o BatchMode=yes -i "$key_or_pw")
    ssh "${master_opts[@]}" -p "$port" -f -N "${user}@${host}"
  elif [[ "$auth" == "password" ]]; then
    [[ -n "$key_or_pw" ]] || die "no SSH password configured for this server (auth=password)"
    command -v sshpass >/dev/null 2>&1 || die "sshpass is required for password auth"
    export SSHPASS="$key_or_pw"
    sshpass -e ssh "${master_opts[@]}" -p "$port" -f -N "${user}@${host}"
  else
    die "auth must be 'key' or 'password', got: $auth"
  fi

  # Wait up to 5 s for socket to appear
  local n=0
  while [[ ! -S "$sock" && $n -lt 50 ]]; do
    sleep 0.1
    ((n++))
  done
  [[ -S "$sock" ]] || die "Master socket did not appear after 5s: ${sock}"
  echo "SSH master connected: ${user}@${host}:${port}" >&2
}

cmd_close() {
  [[ $# -ge 5 ]] || { echo "$SCRIPT_NAME close: requires host port user auth key_or_pw" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"

  local sock
  sock="$(sock_path "$host" "$port" "$user")"

  if $DRY_RUN; then
    echo "[DRY-RUN] Close SSH master: ${user}@${host}:${port}"
    return 0
  fi

  [[ -S "$sock" ]] || return 0  # already closed

  # Signal master to exit (plain ssh -O, no sshpass needed — socket handles auth)
  ssh -o "ControlPath=${sock}" -O exit "${user}@${host}" 2>/dev/null || true
  echo "SSH master closed: ${user}@${host}:${port}" >&2
}

cmd_exec() {
  [[ $# -ge 6 ]] || { echo "$SCRIPT_NAME exec: requires host port user auth key_or_pw command" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"
  shift 5
  local command="$*"
  build_ssh_cmd "$host" "$port" "$user" "$auth" "$key_or_pw"
  run_or_dry "${SSH_BASE[@]}" "$command"
}

cmd_test() {
  [[ $# -ge 5 ]] || { echo "$SCRIPT_NAME test: requires host port user auth key_or_pw" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"
  build_ssh_cmd "$host" "$port" "$user" "$auth" "$key_or_pw"
  if $DRY_RUN; then
    echo "[DRY-RUN] ${SSH_BASE[*]} 'echo ok'"
    return 0
  fi
  if "${SSH_BASE[@]}" 'echo ok' >/dev/null 2>&1; then
    echo "SSH connection to ${user}@${host}:${port} successful"
    return 0
  else
    echo "$SCRIPT_NAME: SSH connection to ${user}@${host}:${port} failed" >&2
    return 1
  fi
}

cmd_upload() {
  [[ $# -ge 7 ]] || { echo "$SCRIPT_NAME upload: requires host port user auth key_or_pw local_path remote_path" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" local_path="$6" remote_path="$7"
  [[ -e "$local_path" ]] || die "Local path not found: $local_path"
  build_ssh_cmd "$host" "$port" "$user" "$auth" "$key_or_pw"

  local filename
  filename="$(basename "$local_path")"
  local tmp_path="/tmp/initpilot-upload-${filename}"

  if $DRY_RUN; then
    echo "[DRY-RUN] scp $local_path ${user}@${host}:${tmp_path}"
    echo "[DRY-RUN] ssh ${user}@${host} sudo mv ${tmp_path} ${remote_path}"
    return 0
  fi

  "${SCP_BASE[@]}" "$local_path" "${user}@${host}:${tmp_path}"

  if [[ "$remote_path" == /etc/* || "$remote_path" == /opt/* || "$remote_path" == /usr/* || "$remote_path" == /var/www/* ]]; then
    if [[ "$auth" == "password" ]]; then
      "${SSH_BASE[@]}" "echo ${key_or_pw} | sudo -S -p '' mv ${tmp_path} ${remote_path}"
    else
      "${SSH_BASE[@]}" "sudo mv ${tmp_path} ${remote_path}"
    fi
  else
    "${SSH_BASE[@]}" "mv ${tmp_path} ${remote_path}"
  fi
  echo "Uploaded ${local_path} -> ${user}@${host}:${remote_path}" >&2
}

cmd_pipe() {
  [[ $# -ge 6 ]] || { echo "$SCRIPT_NAME pipe: requires host port user auth key_or_pw remote_path" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5" remote_path="$6"
  build_ssh_cmd "$host" "$port" "$user" "$auth" "$key_or_pw"

  local filename tmp_path
  filename="$(basename "$remote_path")"
  tmp_path="/tmp/initpilot-pipe-${filename}"

  if $DRY_RUN; then
    echo "[DRY-RUN] pipe stdin -> ${user}@${host}:${remote_path}"
    return 0
  fi

  if [[ "$remote_path" == /etc/* || "$remote_path" == /opt/* || "$remote_path" == /usr/* || "$remote_path" == /var/www/* ]]; then
    if [[ "$auth" == "password" ]]; then
      "${SSH_BASE[@]}" "cat > ${tmp_path} && echo ${key_or_pw} | sudo -S -p '' mv ${tmp_path} ${remote_path}"
    else
      "${SSH_BASE[@]}" "cat > ${tmp_path} && sudo mv ${tmp_path} ${remote_path}"
    fi
  else
    "${SSH_BASE[@]}" "cat > ${remote_path}"
  fi
  echo "Piped stdin -> ${user}@${host}:${remote_path}" >&2
}

cmd_sudo_exec() {
  [[ $# -ge 6 ]] || { echo "$SCRIPT_NAME sudo-exec: requires host port user auth key_or_pw command" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"
  shift 5
  local command="$*"
  build_ssh_cmd "$host" "$port" "$user" "$auth" "$key_or_pw"
  if [[ "$auth" == "password" ]]; then
    run_or_dry "${SSH_BASE[@]}" "echo ${key_or_pw} | sudo -S -p '' $command"
  else
    run_or_dry "${SSH_BASE[@]}" "sudo $command"
  fi
}

cmd_bash_script() {
  # Execute a bash script from stdin on the remote host (avoids tmp files for complex remote logic)
  [[ $# -ge 5 ]] || { echo "$SCRIPT_NAME bash-script: requires host port user auth key_or_pw" >&2; exit 1; }
  local host="$1" port="$2" user="$3" auth="$4" key_or_pw="$5"
  build_ssh_cmd "$host" "$port" "$user" "$auth" "$key_or_pw"
  if $DRY_RUN; then
    echo "[DRY-RUN] bash -s on ${user}@${host}:${port} < stdin"
    return 0
  fi
  "${SSH_BASE[@]}" "bash -s"
}

[[ $# -ge 1 ]] || usage

subcmd="$1"; shift
case "$subcmd" in
  open)         cmd_open        "$@" ;;
  close)        cmd_close       "$@" ;;
  exec)         cmd_exec        "$@" ;;
  test)         cmd_test        "$@" ;;
  upload)       cmd_upload      "$@" ;;
  pipe)         cmd_pipe        "$@" ;;
  sudo-exec)    cmd_sudo_exec   "$@" ;;
  bash-script)  cmd_bash_script "$@" ;;
  *)            usage ;;
esac
