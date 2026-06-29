#!/usr/bin/env bash
# lib/gen.sh — generate deployment artifacts locally (no template engine)
# All output goes to stdout. The VPS never needs jq.
set -euo pipefail

SCRIPT_NAME="$(basename "$0")"

usage() {
  cat >&2 <<EOF
Usage:
  $SCRIPT_NAME deploy-conf     <deployments.json> <app>
  $SCRIPT_NAME app-env         <deployments.json> <app>
  $SCRIPT_NAME caddy-block     <deployments.json> <app>
  $SCRIPT_NAME systemd-unit    <deployments.json> <app> <vps_user>
  $SCRIPT_NAME workflow        <deployments.json> <servers.json> <app> <server>
  $SCRIPT_NAME deployment-doc  <deployments.json> <servers.json> <app> <server>
EOF
  exit 1
}

die() { echo "$SCRIPT_NAME: error: $*" >&2; exit 1; }

require_jq()   { command -v jq >/dev/null 2>&1 || die "jq is required but not installed"; }
require_file() { [[ -f "$1" ]] || die "File not found: $1"; }

jq_field() {
  # jq_field <file> <app> <field> [default]
  local file="$1" app="$2" field="$3" default="${4:-}"
  local val
  val=$(jq -r --arg a "$app" --arg f "$field" '.[$a][$f] // empty' "$file")
  if [[ -z "$val" && -n "$default" ]]; then
    echo "$default"
  else
    echo "$val"
  fi
}

jq_array_lines() {
  local file="$1" app="$2" field="$3"
  jq -r --arg a "$app" --arg f "$field" '.[$a][$f]? // [] | .[]' "$file"
}

# --- deploy-conf ---
cmd_deploy_conf() {
  [[ $# -ge 2 ]] || usage
  local file="$1" app="$2"
  require_jq; require_file "$file"
  jq -e --arg a "$app" 'has($a)' "$file" >/dev/null || die "App '$app' not found in $file"

  local type branch domain port runtime node_version python_version
  local build_cmd start_cmd install_cmd log_dir health_endpoint
  local build_dir repo_app_dir memory_limit disk_alert post_deploy

  type=$(jq_field "$file" "$app" "type" "backend")
  branch=$(jq_field "$file" "$app" "branch" "main")
  domain=$(jq_field "$file" "$app" "domain")
  port=$(jq_field "$file" "$app" "port" "")
  runtime=$(jq_field "$file" "$app" "runtime" "")
  node_version=$(jq_field "$file" "$app" "node_version" "")
  python_version=$(jq_field "$file" "$app" "python_version" "")
  build_cmd=$(jq_field "$file" "$app" "build_cmd" "")
  start_cmd=$(jq_field "$file" "$app" "start_cmd" "")
  install_cmd=$(jq_field "$file" "$app" "install_cmd" "npm ci")
  log_dir=$(jq_field "$file" "$app" "log_dir" "/var/log/${app}")
  health_endpoint=$(jq_field "$file" "$app" "health_endpoint" "/health")
  build_dir=$(jq_field "$file" "$app" "build_dir" "dist")
  repo_app_dir=$(jq_field "$file" "$app" "repo_app_dir" "")
  memory_limit=$(jq_field "$file" "$app" "memory_limit" "")
  disk_alert=$(jq_field "$file" "$app" "disk_alert" "90")
  post_deploy=$(jq_field "$file" "$app" "post_deploy" "")

  local extra_files_flat=""
  while IFS= read -r src && IFS= read -r dst; do
    [[ -z "$src" ]] && break
    if [[ -n "$extra_files_flat" ]]; then
      extra_files_flat+=" "
    fi
    extra_files_flat+="${src}:${dst}"
  done < <(jq -r --arg a "$app" '.[$a].extra_files? // [] | .[] | (.source, (.destination // .dest // ""))' "$file")

  cat <<EOF
# InitPilot deploy config for: ${app}
# Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)
# Source this file; do NOT give it to systemd (use app.env for that)

APP_NAME="${app}"
APP_TYPE="${type}"
BRANCH="${branch}"
DOMAIN="${domain}"
EOF

  [[ -n "$port" ]]           && echo "PORT=\"${port}\""
  [[ -n "$runtime" ]]        && echo "RUNTIME=\"${runtime}\""
  [[ -n "$node_version" ]]   && echo "NODE_VERSION=\"${node_version}\""
  [[ -n "$python_version" ]] && echo "PYTHON_VERSION=\"${python_version}\""
  [[ -n "$build_cmd" ]]      && echo "BUILD_CMD=\"${build_cmd}\""
  [[ -n "$start_cmd" ]]      && echo "START_CMD=\"${start_cmd}\""

  cat <<EOF
INSTALL_CMD="${install_cmd}"
LOG_DIR="${log_dir}"
HEALTH_ENDPOINT="${health_endpoint}"
BUILD_DIR="${build_dir}"
DISK_ALERT="${disk_alert}"
EOF

  # repo_app_dir: subdirectory within the cloned repo that is the app root
  # (working dir for install/build/start). Empty = repo root.
  [[ -n "$repo_app_dir" ]]     && echo "REPO_APP_DIR=\"${repo_app_dir}\""
  [[ -n "$memory_limit" ]]     && echo "MEMORY_LIMIT=\"${memory_limit}\""
  [[ -n "$post_deploy" ]]      && echo "POST_DEPLOY=\"${post_deploy}\""
  [[ -n "$extra_files_flat" ]] && echo "EXTRA_FILES=\"${extra_files_flat}\""

  local github_token
  github_token=$(jq_field "$file" "$app" "github_token" "")
  [[ -n "$github_token" ]] && echo "GITHUB_TOKEN=\"${github_token}\""
  true
}

# --- app-env ---
cmd_app_env() {
  [[ $# -ge 2 ]] || usage
  local file="$1" app="$2"
  require_jq; require_file "$file"
  jq -e --arg a "$app" 'has($a)' "$file" >/dev/null || die "App '$app' not found in $file"

  echo "# Runtime environment variables for: ${app}"
  echo "# Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "# Consumed ONLY by systemd via EnvironmentFile="
  echo "# chmod 600 this file — it may contain secrets"
  echo ""
  jq_array_lines "$file" "$app" "env_vars"
}

# --- caddy-block ---
cmd_caddy_block() {
  [[ $# -ge 2 ]] || usage
  local file="$1" app="$2"
  require_jq; require_file "$file"
  jq -e --arg a "$app" 'has($a)' "$file" >/dev/null || die "App '$app' not found in $file"

  local type domain port log_dir repo_app_dir
  type=$(jq_field "$file" "$app" "type" "backend")
  domain=$(jq_field "$file" "$app" "domain")
  port=$(jq_field "$file" "$app" "port" "3000")
  log_dir=$(jq_field "$file" "$app" "log_dir" "/var/log/${app}")
  repo_app_dir=$(jq_field "$file" "$app" "repo_app_dir" "")

  # Caddy serve root for static sites = the app's directory inside the repo.
  # (frontend copies its build output to /var/www/${app}, so it always roots at
  # the web root regardless of repo_app_dir; backend uses reverse_proxy.)
  local root_path="/var/www/${app}"
  if [[ "$type" == "static" && -n "$repo_app_dir" ]]; then
    # strip a leading slash on the segment to avoid '//', and any trailing slash
    local _seg="${repo_app_dir#/}"
    root_path="/var/www/${app}/${_seg%/}"
  fi

  # Split domain into host[:port] and optional path prefix.
  # Accepted forms: host | host:port | host/path | host:port/path
  local host_port domain_path=""
  if [[ "$domain" == */* ]]; then
    host_port="${domain%%/*}"
    domain_path="/${domain#*/}"
  else
    host_port="$domain"
  fi

  # Use http:// only when the host is a bare IPv4 address (optionally with a
  # :port) — this disables Caddy auto-HTTPS so the site is served over plain HTTP
  # (no publicly-trusted TLS is possible for IP addresses; this is the testing
  # path). Real domain names get no prefix so Caddy manages TLS automatically.
  # Any :port is preserved in the site address so each site is its own listener.
  local host_only="${host_port%%:*}"
  local site_addr
  if [[ "$host_only" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    site_addr="http://${host_port}"
  else
    site_addr="${host_port}"
  fi

  if [[ -n "$domain_path" ]]; then
    # Path-based routing: emit a route snippet with BEGIN/END markers.
    # caddy.sh upsert-block (path-based mode) inserts this inside "site_addr { }".
    echo "# BEGIN ${app}"
    # NOTE: no per-path `log` directive here. Caddy's `log` first argument is a
    # logger NAME, not a request matcher — `log <path>/*` does NOT scope logging
    # and just writes every request on the shared site to that file. Path-based
    # mode is deprecated; use a hostname or port per site (hostname-only branch
    # below) to get a proper per-site `log { ... }` block.
    if [[ "$type" == "backend" ]]; then
      cat <<EOF
    handle ${domain_path} {
        redir ${domain_path}/ 308
    }
    handle_path ${domain_path}/* {
        reverse_proxy localhost:${port}
        encode gzip
    }
EOF
    elif [[ "$type" == "frontend" ]]; then
      cat <<EOF
    handle ${domain_path} {
        redir ${domain_path}/ 308
    }
    handle_path ${domain_path}/* {
        root * ${root_path}
        file_server
        encode gzip
        try_files {path} /index.html
    }
EOF
    elif [[ "$type" == "static" ]]; then
      cat <<EOF
    handle ${domain_path} {
        redir ${domain_path}/ 308
    }
    handle_path ${domain_path}/* {
        root * ${root_path}
        file_server
        encode gzip
    }
EOF
    else
      die "Unknown app type: $type (must be backend, frontend, or static)"
    fi
    echo "# END ${app}"
  else
    # Hostname-only: emit a full site block.
    # For real domains, site_addr has no http:// so Caddy handles TLS.
    echo "# ${app} - InitPilot Configuration"
    if [[ "$type" == "backend" ]]; then
      cat <<EOF
${site_addr} {
    reverse_proxy localhost:${port}
    encode gzip
}
EOF
    elif [[ "$type" == "frontend" ]]; then
      cat <<EOF
${site_addr} {
    root * ${root_path}
    file_server
    encode gzip
    try_files {path} /index.html
}
EOF
    elif [[ "$type" == "static" ]]; then
      cat <<EOF
${site_addr} {
    root * ${root_path}
    file_server
    encode gzip
}
EOF
    else
      die "Unknown app type: $type (must be backend, frontend, or static)"
    fi
  fi
}

# --- systemd-unit ---
cmd_systemd_unit() {
  [[ $# -ge 3 ]] || usage
  local file="$1" app="$2" vps_user="$3"
  require_jq; require_file "$file"
  jq -e --arg a "$app" 'has($a)' "$file" >/dev/null || die "App '$app' not found in $file"

  local type start_cmd log_dir memory_limit repo_app_dir
  type=$(jq_field "$file" "$app" "type" "backend")
  start_cmd=$(jq_field "$file" "$app" "start_cmd" "npm start")
  log_dir=$(jq_field "$file" "$app" "log_dir" "/var/log/${app}")
  memory_limit=$(jq_field "$file" "$app" "memory_limit" "")
  repo_app_dir=$(jq_field "$file" "$app" "repo_app_dir" "")

  # Working directory = the app's directory inside the cloned repo.
  local work_dir="/var/www/${app}"
  if [[ -n "$repo_app_dir" ]]; then
    local _seg="${repo_app_dir#/}"
    work_dir="/var/www/${app}/${_seg%/}"
  fi

  # ExecStart runs the start command through a login shell ('bash -lc') so nvm +
  # the default Node activate. We also prepend the app's own node_modules/.bin so
  # a start_cmd that uses a locally-installed CLI (nest, pm2, etc.) resolves —
  # mirroring what deploy.sh does for build_cmd. '$$PATH' is escaped on purpose:
  # systemd turns '$$' into a literal '$', so the unit file carries '$PATH' for
  # the login shell to expand at runtime (a bare '$PATH' would be expanded by
  # systemd itself, against its own — likely empty — environment). 'exec' replaces
  # the shell with the app process so it stays the service's main PID.
  local exec_start="/bin/bash -lc 'export PATH=\"${work_dir}/node_modules/.bin:\$\$PATH\"; exec ${start_cmd}'"

  cat <<EOF
[Unit]
Description=${app} Service (${type})
After=network.target

[Service]
Type=simple
User=${vps_user}
Group=${vps_user}
WorkingDirectory=${work_dir}
EnvironmentFile=/opt/initpilot/apps/${app}/app.env
ExecStart=${exec_start}
Restart=always
RestartSec=5
StandardOutput=append:${log_dir}/app.log
StandardError=append:${log_dir}/error.log

# Security hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
# NOTE: no ProtectHome — the service runs Node from nvm under the login user's
# home (ExecStart uses 'bash -lc' so a login shell loads nvm), so /home must stay
# readable. ProtectHome=true would also contradict the /home entry in
# ReadWritePaths below and make systemd fail to start the service.
ReadWritePaths=/var/www/${app} ${log_dir} /home/${vps_user}

# Resource limits
LimitNOFILE=65536
EOF

  [[ -n "$memory_limit" ]] && echo "MemoryMax=${memory_limit}"

  echo ""
  echo "[Install]"
  echo "WantedBy=multi-user.target"
}

# --- workflow ---
cmd_workflow() {
  [[ $# -ge 4 ]] || usage
  local dep_file="$1" srv_file="$2" app="$3" server="$4"
  require_jq
  require_file "$dep_file"
  require_file "$srv_file"

  local branch domain auth_method repo_app_dir
  branch=$(jq_field "$dep_file" "$app" "branch" "main")
  domain=$(jq_field "$dep_file" "$app" "domain")
  auth_method=$(jq_field "$srv_file" "$server" "auth" "key")
  repo_app_dir=$(jq_field "$dep_file" "$app" "repo_app_dir" "")

  # Build the trigger using GitHub Actions' NATIVE on.push.paths filter.
  # (We deliberately do NOT use dorny/paths-filter: it matches each pattern
  # individually with "any-match" semantics, so '!' list items don't exclude —
  # they fire on every non-matching file. GitHub-native path filtering, by
  # contrast, is order-sensitive: the last pattern that matches a file wins, so
  # a positive followed by '!ignore' correctly excludes.)
  #
  # Positives FIRST, then '!' negations. For a monorepo app (repo_app_dir set)
  # the positive base is scoped to that subdir so sibling apps in the same repo
  # don't all redeploy; otherwise it matches the whole repo ('**').
  local positives=() negatives=()
  if [[ -n "$repo_app_dir" ]]; then
    repo_app_dir="${repo_app_dir%/}"   # strip any trailing slash
    positives+=("${repo_app_dir}/**")
  else
    positives+=("**")
  fi
  # Optional extra trigger paths (e.g. shared dirs/files in a monorepo).
  while IFS= read -r extra; do
    [[ -n "$extra" ]] && positives+=("$extra")
  done < <(jq_array_lines "$dep_file" "$app" "ci_extra_paths")
  # ignore_patterns become '!' negations, applied AFTER the positives.
  while IFS= read -r pattern; do
    [[ -n "$pattern" ]] && negatives+=("!${pattern}")
  done < <(jq_array_lines "$dep_file" "$app" "ignore_patterns")

  # Emit a paths: block only when it would actually narrow the trigger. A lone
  # '**' with no extras and no ignores means "every push" — omit the block then.
  local push_section
  if [[ "${#positives[@]}" -gt 1 || "${#negatives[@]}" -gt 0 || "${positives[0]}" != "**" ]]; then
    local paths_block=""
    local p
    for p in "${positives[@]}" "${negatives[@]}"; do
      paths_block+="      - '${p}'"$'\n'
    done
    paths_block="${paths_block%$'\n'}"
    push_section="  push:"$'\n'"    branches: [${branch}]"$'\n'"    paths:"$'\n'"${paths_block}"
  else
    push_section="  push:"$'\n'"    branches: [${branch}]"
  fi

  local ssh_setup_step deploy_step health_step cleanup_step
  if [[ "$auth_method" == "key" ]]; then
    ssh_setup_step='      - name: Setup SSH key
        run: |
          mkdir -p ~/.ssh
          echo "${{ secrets.SERVER_SSH_KEY }}" | tr -d '"'"'\r'"'"' > ~/.ssh/id_ed25519
          chmod 600 ~/.ssh/id_ed25519
          ssh-keyscan -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} -H ${{ secrets.SERVER_HOST }} >> ~/.ssh/known_hosts

      - name: Test SSH connection
        run: |
          ssh -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=accept-new \
            -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} \
            ${{ secrets.SERVER_USER }}@${{ secrets.SERVER_HOST }} '"'"'echo "SSH ok"'"'"''

    deploy_step='      - name: Deploy
        run: |
          ssh -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=accept-new \
            -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} \
            ${{ secrets.SERVER_USER }}@${{ secrets.SERVER_HOST }} \
            "/opt/initpilot/scripts/deploy.sh '"${app}"'"'

    health_step='      - name: Health check
        if: success()
        run: |
          ssh -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=accept-new \
            -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} \
            ${{ secrets.SERVER_USER }}@${{ secrets.SERVER_HOST }} \
            "/opt/initpilot/scripts/health-check.sh '"${app}"'"'

    cleanup_step='      - name: Cleanup SSH key
        if: always()
        run: rm -f ~/.ssh/id_ed25519'
  else
    ssh_setup_step='      - name: Install sshpass
        run: sudo apt-get update && sudo apt-get install -y sshpass

      - name: Setup SSH
        run: |
          mkdir -p ~/.ssh
          ssh-keyscan -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} -H ${{ secrets.SERVER_HOST }} >> ~/.ssh/known_hosts

      - name: Test SSH connection
        run: |
          sshpass -p "${{ secrets.SERVER_PASSWORD }}" \
            ssh -o StrictHostKeyChecking=accept-new \
            -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} \
            ${{ secrets.SERVER_USER }}@${{ secrets.SERVER_HOST }} '"'"'echo "SSH ok"'"'"''

    deploy_step='      - name: Deploy
        run: |
          sshpass -p "${{ secrets.SERVER_PASSWORD }}" \
            ssh -o StrictHostKeyChecking=accept-new \
            -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} \
            ${{ secrets.SERVER_USER }}@${{ secrets.SERVER_HOST }} \
            "INITPILOT_SUDO_PW='"'"'${{ secrets.SERVER_PASSWORD }}'"'"' /opt/initpilot/scripts/deploy.sh '"${app}"'"'

    health_step='      - name: Health check
        if: success()
        run: |
          sshpass -p "${{ secrets.SERVER_PASSWORD }}" \
            ssh -o StrictHostKeyChecking=accept-new \
            -p ${{ secrets.SERVER_PORT || '"'"'22'"'"' }} \
            ${{ secrets.SERVER_USER }}@${{ secrets.SERVER_HOST }} \
            "INITPILOT_SUDO_PW='"'"'${{ secrets.SERVER_PASSWORD }}'"'"' /opt/initpilot/scripts/health-check.sh '"${app}"'"'
    cleanup_step=''
  fi

  cat <<EOF
name: Deploy ${app} to server

on:
${push_section}
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest

    steps:
${ssh_setup_step}

${deploy_step}

${health_step}
EOF

  [[ -n "$cleanup_step" ]] && echo "$cleanup_step"
  echo ""
  cat <<EOF
      - name: Notify success
        if: success()
        run: |
          echo "Deployment completed successfully"
          echo "Application: https://${domain}"

      - name: Notify failure
        if: failure()
        run: echo "Deployment failed — check logs above"
EOF
}

# --- deployment-doc ---
cmd_deployment_doc() {
  [[ $# -ge 4 ]] || usage
  local dep_file="$1" srv_file="$2" app="$3" server="$4"
  require_jq
  require_file "$dep_file"
  require_file "$srv_file"

  local type domain branch repo server_name server_host auth_method
  type=$(jq_field "$dep_file" "$app" "type" "backend")
  domain=$(jq_field "$dep_file" "$app" "domain")
  branch=$(jq_field "$dep_file" "$app" "branch" "main")
  repo=$(jq_field "$dep_file" "$app" "repo")
  server_name=$(jq_field "$srv_file" "$server" "name" "$server")
  server_host=$(jq_field "$srv_file" "$server" "host")
  auth_method=$(jq_field "$srv_file" "$server" "auth" "key")

  local secrets_list="SERVER_HOST, SERVER_USER, SERVER_PORT"
  if [[ "$auth_method" == "key" ]]; then
    secrets_list+=", SERVER_SSH_KEY"
  else
    secrets_list+=", SERVER_PASSWORD"
  fi

  cat <<EOF
# Deployment: ${app}

Managed by [InitPilot](https://github.com/yourorg/init-pilot).

## Overview

| Field       | Value              |
|-------------|--------------------|
| App         | ${app}             |
| Type        | ${type}            |
| Domain      | https://${domain}  |
| Branch      | ${branch}          |
| Repository  | ${repo}            |
| Server      | ${server_name} (${server_host}) |

## Deployments

Pushes to \`${branch}\` automatically trigger the GitHub Actions workflow at
\`.github/workflows/deploy-${app}.yml\`.

Manual deploys: go to **Actions → Deploy ${app} to server → Run workflow**.

## Required GitHub Secrets

Set these in **Settings → Secrets and variables → Actions**:

\`\`\`
${secrets_list}
\`\`\`

## Manual Deploy (SSH)

\`\`\`bash
ssh user@${server_host}
/opt/initpilot/scripts/deploy.sh ${app}
\`\`\`

## Health Check

\`\`\`bash
ssh user@${server_host}
/opt/initpilot/scripts/health-check.sh ${app}
\`\`\`

## Logs

\`\`\`bash
# Application logs
sudo journalctl -u ${app} --no-pager -n 50

# Caddy logs (Caddy logs to journald, not a per-app file)
sudo journalctl -u caddy --no-pager -n 50
\`\`\`

## Config files on VPS

- \`/opt/initpilot/apps/${app}/deploy.conf\` — deploy configuration (sourced by scripts)
- \`/opt/initpilot/apps/${app}/app.env\` — runtime environment variables (chmod 600)
- \`/etc/caddy/Caddyfile\` — Caddy block managed by InitPilot
EOF

  if [[ "$type" == "backend" ]]; then
    echo "- \`/etc/systemd/system/${app}.service\` — systemd service unit"
  fi
}

[[ $# -ge 1 ]] || usage

subcmd="$1"; shift
case "$subcmd" in
  deploy-conf)    cmd_deploy_conf    "$@" ;;
  app-env)        cmd_app_env        "$@" ;;
  caddy-block)    cmd_caddy_block    "$@" ;;
  systemd-unit)   cmd_systemd_unit   "$@" ;;
  workflow)       cmd_workflow       "$@" ;;
  deployment-doc) cmd_deployment_doc "$@" ;;
  *)              usage ;;
esac
