#!/usr/bin/env bash
# lib/config.sh — standalone config file reader
# Usage: config.sh <subcommand> [args...]
set -euo pipefail

SCRIPT_NAME="$(basename "$0")"

usage() {
  cat >&2 <<EOF
Usage:
  $SCRIPT_NAME get <file> <key> <field>      Print a single field value
  $SCRIPT_NAME list <file>                   List top-level keys
  $SCRIPT_NAME validate <file>               Validate JSON and required fields
  $SCRIPT_NAME exists <file> <key>           Exit 0 if key exists, 1 if not
EOF
  exit 1
}

die() { echo "$SCRIPT_NAME: error: $*" >&2; exit 1; }

require_file() {
  local file="$1"
  [[ -f "$file" ]] || die "File not found: $file"
  jq empty "$file" 2>/dev/null || die "Invalid JSON: $file"
}

require_jq() {
  command -v jq >/dev/null 2>&1 || die "jq is required but not installed"
}

cmd_get() {
  [[ $# -ge 3 ]] || { echo "$SCRIPT_NAME get: requires <file> <key> <field>" >&2; exit 1; }
  local file="$1" key="$2" field="$3"
  require_jq
  require_file "$file"
  local value
  value=$(jq -r --arg k "$key" --arg f "$field" '.[$k][$f] // empty' "$file") || die "jq failed"
  if [[ -z "$value" ]]; then
    echo "$SCRIPT_NAME: key '$key' or field '$field' not found in $file" >&2
    exit 1
  fi
  printf '%s\n' "$value"
}

cmd_list() {
  [[ $# -ge 1 ]] || { echo "$SCRIPT_NAME list: requires <file>" >&2; exit 1; }
  local file="$1"
  require_jq
  require_file "$file"
  jq -r 'keys[]' "$file"
}

cmd_validate() {
  [[ $# -ge 1 ]] || { echo "$SCRIPT_NAME validate: requires <file>" >&2; exit 1; }
  local file="$1"
  require_jq
  require_file "$file"

  local file_type
  if jq -e 'to_entries[0].value | has("host")' "$file" >/dev/null 2>&1; then
    file_type="servers"
  elif jq -e 'to_entries[0].value | has("type")' "$file" >/dev/null 2>&1; then
    file_type="deployments"
  else
    file_type="unknown"
  fi

  local errors=0

  if [[ "$file_type" == "servers" ]]; then
    echo "Validating as servers config..."
    while IFS= read -r key; do
      for field in host user; do
        local val
        val=$(jq -r --arg k "$key" --arg f "$field" '.[$k][$f] // empty' "$file")
        if [[ -z "$val" ]]; then
          echo "  MISSING: $key.$field" >&2
          ((errors++))
        fi
      done
    done < <(jq -r 'keys[]' "$file")
  elif [[ "$file_type" == "deployments" ]]; then
    echo "Validating as deployments config..."
    while IFS= read -r key; do
      for field in type repo branch domain; do
        local val
        val=$(jq -r --arg k "$key" --arg f "$field" '.[$k][$f] // empty' "$file")
        if [[ -z "$val" ]]; then
          echo "  MISSING: $key.$field" >&2
          ((errors++))
        fi
      done
    done < <(jq -r 'keys[]' "$file")
  else
    echo "Unknown file type — only checking JSON validity"
  fi

  if [[ $errors -eq 0 ]]; then
    echo "OK: $file is valid"
    return 0
  else
    echo "FAIL: $errors validation error(s) in $file" >&2
    return 1
  fi
}

cmd_exists() {
  [[ $# -ge 2 ]] || { echo "$SCRIPT_NAME exists: requires <file> <key>" >&2; exit 1; }
  local file="$1" key="$2"
  require_jq
  require_file "$file"
  jq -e --arg k "$key" 'has($k)' "$file" >/dev/null 2>&1
}

[[ $# -ge 1 ]] || usage

subcmd="$1"; shift
case "$subcmd" in
  get)      cmd_get      "$@" ;;
  list)     cmd_list     "$@" ;;
  validate) cmd_validate "$@" ;;
  exists)   cmd_exists   "$@" ;;
  *)        usage ;;
esac
