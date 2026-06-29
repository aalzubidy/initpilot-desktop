#!/usr/bin/env bash
# InitPilot deploy.sh — static deploy script uploaded to /opt/initpilot/scripts/deploy.sh
# Invocation: deploy.sh <app> [--force]
# Sources /opt/initpilot/apps/<app>/deploy.conf for all config.
# The VPS never needs jq — all config is pre-flattened by gen.sh.
set -euo pipefail

# --- Colors ---
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()     { echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] $*${NC}"; }
error()   { echo -e "${RED}[ERROR] $*${NC}" >&2; echo "DEPLOY_RESULT failed"; exit 1; }
warning() { echo -e "${YELLOW}[WARNING] $*${NC}"; }
info()    { echo -e "${BLUE}[INFO] $*${NC}"; }

# run_sudo: use the piped sudo password when provided (password-auth boxes),
# otherwise fall back to plain sudo (key-auth boxes with NOPASSWD or root).
run_sudo() {
  if [[ -n "${INITPILOT_SUDO_PW:-}" ]]; then
    echo "$INITPILOT_SUDO_PW" | sudo -S -p '' "$@"
  else
    sudo "$@"
  fi
}

# --- Args ---
[[ $# -ge 1 ]] || { echo "Usage: deploy.sh <app> [--force]" >&2; exit 1; }
APP="$1"; shift
FORCE_DEPLOY=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --force) FORCE_DEPLOY=true ;;
    *) ;;
  esac
  shift
done

# --- Source config ---
CONF="/opt/initpilot/apps/${APP}/deploy.conf"
[[ -f "$CONF" ]] || error "Config not found: $CONF — run InitPilot deploy first"
# shellcheck source=/dev/null
source "$CONF"

# Defaults
APP_TYPE="${APP_TYPE:-backend}"
BRANCH="${BRANCH:-main}"
INSTALL_CMD="${INSTALL_CMD:-npm ci}"
BUILD_DIR="${BUILD_DIR:-dist}"
REPO_APP_DIR="${REPO_APP_DIR:-}"
LOG_DIR="${LOG_DIR:-/var/log/${APP}}"
DISK_ALERT="${DISK_ALERT:-90}"
EXTRA_FILES="${EXTRA_FILES:-}"
POST_DEPLOY="${POST_DEPLOY:-}"

# Display scheme: bare IPv4 (optionally :port) → http (no TLS); real domain → https.
_DISP_HOSTPORT="${DOMAIN%%/*}"
_DISP_HOST="${_DISP_HOSTPORT%%:*}"
if [[ "$_DISP_HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  URL_SCHEME="http"
else
  URL_SCHEME="https"
fi

log "Starting deployment for ${APP}..."
info "Type: ${APP_TYPE}"
info "Domain: ${DOMAIN}"
info "Branch: ${BRANCH}"

# --- Check app directory ---
# APP_DIR is the repo root (the clone target, where .git lives — git ops run here).
# WORK_DIR is the app's directory inside the repo (REPO_APP_DIR); install/build
# and the service run there. Empty REPO_APP_DIR => WORK_DIR == APP_DIR.
APP_DIR="/var/www/${APP}"
[[ -d "$APP_DIR" ]] || error "App directory not found: $APP_DIR — run InitPilot deploy (first-time clone) first"

WORK_DIR="$APP_DIR"
if [[ -n "$REPO_APP_DIR" ]]; then
  _seg="${REPO_APP_DIR#/}"      # strip leading slash to avoid '//'
  WORK_DIR="${APP_DIR}/${_seg%/}"  # strip any trailing slash
fi

cd "$APP_DIR"

# --- Setup runtime ---
if [[ -n "${NODE_VERSION:-}" ]]; then
  info "Setting up Node.js ${NODE_VERSION} via nvm..."
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"

  # Relax errexit/nounset for the whole nvm interaction. nvm's nvm.sh is NOT
  # safe under 'set -u' (it dereferences unbound variables while loading) and
  # returns non-zero, which under 'set -e' would silently kill this script
  # mid-deploy before npm ci / systemctl restart ever run. We restore the
  # script's strict options immediately after this block. Explicit '|| error'
  # guards below still work with -e off because they branch on exit status.
  set +eu

  # Install nvm if it isn't already present (runs as the login user — nvm is
  # per-user and lives in ~/.nvm; the service reads it at runtime via 'bash -lc').
  if [[ ! -s "${NVM_DIR}/nvm.sh" ]]; then
    info "nvm not found — installing nvm (pinned v0.40.3)..."
    NVM_INSTALL_URL="https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh"
    if command -v curl >/dev/null 2>&1; then
      curl -o- "$NVM_INSTALL_URL" | bash
    elif command -v wget >/dev/null 2>&1; then
      wget -qO- "$NVM_INSTALL_URL" | bash
    else
      set -eu; error "Neither curl nor wget is available to install nvm — install one and re-run"
    fi
    [[ -s "${NVM_DIR}/nvm.sh" ]] \
      || { set -eu; error "nvm install failed — ${NVM_DIR}/nvm.sh not found after install"; }
  fi

  # Load nvm into this shell
  \. "${NVM_DIR}/nvm.sh"
  command -v nvm >/dev/null 2>&1 \
    || { set -eu; error "nvm is not available after install (NVM_DIR=${NVM_DIR})"; }

  # Install the requested major version and make it the default so login shells
  # (the systemd ExecStart uses 'bash -lc') activate it automatically. Idempotent.
  nvm install "${NODE_VERSION}" \
    || { set -eu; error "nvm install ${NODE_VERSION} failed"; }
  nvm alias default "${NODE_VERSION}" >/dev/null 2>&1 || true
  nvm use "${NODE_VERSION}" >/dev/null 2>&1 || nvm use default >/dev/null 2>&1 || true

  command -v npm >/dev/null 2>&1 \
    || { set -eu; error "npm not found after nvm setup — Node ${NODE_VERSION} install may have failed"; }
  info "Using Node $(node -v 2>/dev/null) / npm $(npm -v 2>/dev/null)"

  # Verify the EXACT path the systemd service will use to launch: a *login*
  # shell ('bash -lc'), which loads nvm from ~/.bashrc via the default alias.
  # If a login shell can't find node, the service would fail to start later with
  # no obvious cause — surface it loudly here instead.
  if ! _login_node="$(bash -lc 'command -v node' 2>/dev/null)" || [[ -z "$_login_node" ]]; then
    set -eu
    error "node is not on PATH in a login shell ('bash -lc') — the service launches via 'bash -lc' and would fail to start. Ensure the nvm loader is in ~/.bashrc and that ~/.bash_profile sources ~/.bashrc."
  fi
  info "Login-shell node: $(bash -lc 'node -v' 2>/dev/null) ($_login_node)"

  # Restore strict mode for the rest of the deploy.
  set -eu
fi

if [[ -n "${PYTHON_VERSION:-}" ]]; then
  info "Setting up Python ${PYTHON_VERSION}..."
  export PATH="/usr/bin:/usr/local/bin:${PATH}"
  command -v "python${PYTHON_VERSION}" >/dev/null 2>&1 \
    || error "python${PYTHON_VERSION} not found — ensure it is installed on the VPS"
fi

# --- Update code (no clone — first-time clone done by InitPilot deploy) ---
log "Updating code from origin/${BRANCH}..."
if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  ASKPASS="$(mktemp)"
  chmod 700 "$ASKPASS"
  printf '#!/bin/bash\necho %s\n' "${GITHUB_TOKEN}" > "$ASKPASS"
  GIT_ASKPASS="$ASKPASS" git fetch origin
  rm -f "$ASKPASS"
else
  git fetch origin
fi
git reset --hard "origin/${BRANCH}"
log "Code updated: $(git rev-parse --short HEAD)"

# The app may live in a subdirectory of the repo (REPO_APP_DIR).
[[ -d "$WORK_DIR" ]] || error "App subdirectory not found: $WORK_DIR — check 'repo_app_dir' for ${APP}"
[[ "$WORK_DIR" != "$APP_DIR" ]] && info "App directory within repo: ${WORK_DIR}"

# --- Branch on app type ---
case "$APP_TYPE" in

  backend)
    log "Deploying backend..."

    cd "$WORK_DIR"
    log "Installing dependencies: ${INSTALL_CMD}"
    eval "$INSTALL_CMD"

    # Use THIS app directory's node_modules/.bin (the one npm install just
    # populated) so locally-installed CLIs (tsc, esbuild, etc.) resolve for the
    # build command. npm only injects node_modules/.bin into PATH for `npm run`
    # scripts, not for a bare command, so a build_cmd like `tsc` would otherwise
    # be "command not found" even though we're cd'd into the app dir.
    export PATH="${WORK_DIR}/node_modules/.bin:${PATH}"

    if [[ -n "${BUILD_CMD:-}" ]]; then
      log "Running build: ${BUILD_CMD}"
      eval "$BUILD_CMD"
    fi

    # Extra files
    if [[ -n "$EXTRA_FILES" ]]; then
      for pair in $EXTRA_FILES; do
        src="${pair%%:*}"
        dst="${pair##*:}"
        # Resolve a relative source against the repo root (APP_DIR), not the
        # current working directory, so paths like "backend/config/x.json"
        # work regardless of REPO_APP_DIR.
        [[ "$src" = /* ]] || src="${APP_DIR}/${src}"
        log "Copying extra file: ${src} -> ${dst}"
        # Ensure the destination's parent dir exists (e.g. /etc/<app>/) so cp
        # doesn't fail with "No such file or directory" on a fresh location.
        run_sudo mkdir -p "$(dirname "$dst")"
        run_sudo cp "$src" "$dst"
      done
    fi

    log "Restarting service: ${APP}"
    # Don't let set -e swallow a failed restart silently — capture it so we can
    # dump the journal and fail loudly with a visible cause.
    if ! run_sudo systemctl restart "${APP}"; then
      warning "systemctl restart ${APP} returned non-zero — recent journal:"
      run_sudo journalctl -u "${APP}" -n 30 --no-pager || true
      error "Service ${APP} failed to restart"
    fi
    # Verify it actually came up (a unit can 'restart' OK then crash immediately).
    sleep 2
    if ! run_sudo systemctl is-active --quiet "${APP}"; then
      warning "Service ${APP} is not active after restart — recent journal:"
      run_sudo journalctl -u "${APP}" -n 30 --no-pager || true
      error "Service ${APP} failed to start"
    fi
    log "Backend service restarted"
    ;;

  frontend)
    log "Deploying frontend..."

    cd "$WORK_DIR"
    log "Installing dependencies: ${INSTALL_CMD}"
    eval "$INSTALL_CMD"

    # Use THIS app directory's node_modules/.bin (the one npm install just
    # populated) so locally-installed CLIs (vite, tsc, esbuild, etc.) resolve for
    # the build command. npm only injects node_modules/.bin into PATH for
    # `npm run` scripts, not for a bare command, so a build_cmd like `vite build`
    # would otherwise be "command not found" even though we're cd'd into the app
    # dir and node_modules is right here.
    export PATH="${WORK_DIR}/node_modules/.bin:${PATH}"

    if [[ -n "${BUILD_CMD:-}" ]]; then
      log "Running build: ${BUILD_CMD}"
      eval "$BUILD_CMD"
    else
      log "Running default build: npm run build"
      npm run build
    fi

    # Copy built files — try BUILD_DIR, then dist, then build
    local_build_dir=""
    for candidate in "${BUILD_DIR}" dist build; do
      [[ -d "$candidate" ]] && local_build_dir="$candidate" && break
    done

    if [[ -n "$local_build_dir" ]]; then
      log "Copying built files from ${local_build_dir}/ to /var/www/${APP}/"
      run_sudo cp -r "${local_build_dir}/." "/var/www/${APP}/"
    else
      error "No build output directory found (tried: ${BUILD_DIR}, dist, build)"
    fi

    # Extra files
    if [[ -n "$EXTRA_FILES" ]]; then
      for pair in $EXTRA_FILES; do
        src="${pair%%:*}"
        dst="${pair##*:}"
        # Resolve a relative source against the repo root (APP_DIR), not the
        # current working directory, so paths like "backend/config/x.json"
        # work regardless of REPO_APP_DIR.
        [[ "$src" = /* ]] || src="${APP_DIR}/${src}"
        log "Copying extra file: ${src} -> ${dst}"
        # Ensure the destination's parent dir exists (e.g. /etc/<app>/) so cp
        # doesn't fail with "No such file or directory" on a fresh location.
        run_sudo mkdir -p "$(dirname "$dst")"
        run_sudo cp "$src" "$dst"
      done
    fi

    log "Reloading Caddy..."
    run_sudo systemctl reload caddy
    log "Frontend deployed"
    ;;

  static)
    log "Deploying static site..."

    # The repo is cloned directly to /var/www/${APP} (done once by the deploy playbook).
    # git reset --hard above already updated the files — nothing to copy.
    # Caddy reads files from the filesystem on each request; just reload config.

    # Extra files
    if [[ -n "$EXTRA_FILES" ]]; then
      for pair in $EXTRA_FILES; do
        src="${pair%%:*}"
        dst="${pair##*:}"
        # Resolve a relative source against the repo root (APP_DIR), not the
        # current working directory, so paths like "backend/config/x.json"
        # work regardless of REPO_APP_DIR.
        [[ "$src" = /* ]] || src="${APP_DIR}/${src}"
        log "Copying extra file: ${src} -> ${dst}"
        # Ensure the destination's parent dir exists (e.g. /etc/<app>/) so cp
        # doesn't fail with "No such file or directory" on a fresh location.
        run_sudo mkdir -p "$(dirname "$dst")"
        run_sudo cp "$src" "$dst"
      done
    fi

    log "Reloading Caddy..."
    run_sudo systemctl reload caddy
    log "Static site deployed"
    ;;

  *)
    error "Unknown APP_TYPE: ${APP_TYPE} (must be backend, frontend, or static)"
    ;;
esac

# --- Post-deploy hook ---
if [[ -n "$POST_DEPLOY" ]]; then
  if [[ "$POST_DEPLOY" == ./* && -f "$POST_DEPLOY" ]]; then
    log "Running post-deploy script: ${POST_DEPLOY}"
    chmod +x "$POST_DEPLOY"
    if "./${POST_DEPLOY}"; then
      log "Post-deploy script completed"
    else
      error "Post-deploy script failed: ${POST_DEPLOY}"
    fi
  else
    log "Running post-deploy command: ${POST_DEPLOY}"
    eval "$POST_DEPLOY"
  fi
fi

# --- Summary ---
echo ""
info "=== DEPLOYMENT SUMMARY ==="
echo "Timestamp : $(date)"
echo "Git commit: $(git rev-parse HEAD)"
echo "App       : ${APP}"
echo "Type      : ${APP_TYPE}"
echo "URL       : ${URL_SCHEME}://${DOMAIN}"
[[ -n "${PORT:-}" ]] && echo "Port      : ${PORT}"
echo ""

log "Deployment completed successfully!"
echo "DEPLOY_RESULT success"
