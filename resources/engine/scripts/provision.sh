#!/usr/bin/env bash
# InitPilot provision.sh — uploaded to /opt/initpilot/scripts/provision.sh
# Run once per server to install Caddy, configure the firewall, and create
# InitPilot directory structure. Safe to re-run (idempotent).
#
# Invocation: provision.sh [--plan]
#   --plan  Report current state without making changes (for dry-run preview)
#
# Exit 0 on success (or plan), exit 1 on failure.
# Final output line (for caller parsing):
#   PROVISION_RESULT success|plan|failed
set -uo pipefail

# --- Colors ---
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()     { echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] $*${NC}"; }
error()   { echo -e "${RED}[ERROR] $*${NC}" >&2; echo "PROVISION_RESULT failed"; exit 1; }
warning() { echo -e "${YELLOW}[WARNING] $*${NC}"; }
info()    { echo -e "${BLUE}[INFO] $*${NC}"; }

PLAN_ONLY=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --plan) PLAN_ONLY=true ;;
    *) error "Unknown argument: $1" ;;
  esac
  shift
done

# --- Detect OS family ---
if [[ ! -f /etc/os-release ]]; then
  error "Cannot detect OS: /etc/os-release not found"
fi

# shellcheck source=/dev/null
source /etc/os-release

OS_ID="${ID:-unknown}"
OS_VERSION="${VERSION_ID:-0}"
OS_FAMILY="unsupported"

case "$OS_ID" in
  ubuntu|debian|linuxmint|pop)
    OS_FAMILY="debian" ;;
  rocky|rhel|almalinux|ol|fedora)
    OS_FAMILY="rhel8" ;;
  centos)
    if [[ "${OS_VERSION%%.*}" -ge 8 ]]; then
      OS_FAMILY="rhel8"
    else
      OS_FAMILY="centos7"
    fi
    ;;
esac

info "Detected OS: ${OS_ID} ${OS_VERSION} (family: ${OS_FAMILY})"

if [[ "$OS_FAMILY" == "unsupported" ]]; then
  error "Caddy auto-install is not supported on ${OS_ID}. Install Caddy manually per https://caddyserver.com/docs/install then re-run provision."
fi

# --- Check current state ---
CADDY_INSTALLED=false
CADDYFILE_EXISTS=false
CADDYFILE_NONEMPTY=false
CADDY_ACTIVE=false
DIRS_EXIST=false
FIREWALL_TYPE="none"
GIT_INSTALLED=false

command -v caddy >/dev/null 2>&1 && CADDY_INSTALLED=true
command -v git  >/dev/null 2>&1 && GIT_INSTALLED=true
[[ -f /etc/caddy/Caddyfile ]] && CADDYFILE_EXISTS=true
[[ -s /etc/caddy/Caddyfile ]] && CADDYFILE_NONEMPTY=true
systemctl is-active --quiet caddy 2>/dev/null && CADDY_ACTIVE=true
[[ -d /opt/initpilot/scripts && -d /opt/initpilot/apps && -d /opt/initpilot/.state ]] && DIRS_EXIST=true

if command -v ufw >/dev/null 2>&1; then
  FIREWALL_TYPE="ufw"
elif command -v firewall-cmd >/dev/null 2>&1; then
  FIREWALL_TYPE="firewalld"
fi

if $PLAN_ONLY; then
  echo ""
  echo "=== PROVISION PLAN for ${HOSTNAME:-this server} ==="
  echo "OS               : ${OS_ID} ${OS_VERSION} (${OS_FAMILY})"
  echo "Caddy installed  : ${CADDY_INSTALLED}"
  echo "Caddy active     : ${CADDY_ACTIVE}"
  echo "Caddyfile exists : ${CADDYFILE_EXISTS}"
  echo "InitPilot dirs   : ${DIRS_EXIST}"
  echo "Firewall         : ${FIREWALL_TYPE}"
  echo "git installed    : ${GIT_INSTALLED}"
  echo ""
  if $CADDY_INSTALLED; then
    echo "Actions: Caddy already installed — will skip install step"
  else
    echo "Actions: Will install Caddy via ${OS_FAMILY} package manager"
  fi
  if $CADDYFILE_NONEMPTY; then
    echo "         Caddyfile already has content — will not overwrite"
  else
    echo "         Will write base Caddyfile"
  fi
  if $DIRS_EXIST; then
    echo "         InitPilot directories already exist — will skip"
  else
    echo "         Will create /opt/initpilot/{scripts,apps,.state}"
  fi
  echo ""
  echo "PROVISION_RESULT plan"
  exit 0
fi

# --- Install Caddy ---
if $CADDY_INSTALLED; then
  log "Caddy already installed: $(caddy version)"
else
  log "Installing Caddy (${OS_FAMILY})..."

  case "$OS_FAMILY" in
    debian)
      apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
        | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
        | tee /etc/apt/sources.list.d/caddy-stable.list
      apt-get update && apt-get install -y caddy
      ;;
    rhel8)
      dnf install -y 'dnf-command(copr)'
      dnf copr enable -y @caddy/caddy
      dnf install -y caddy
      ;;
    centos7)
      yum install -y yum-plugin-copr
      yum copr enable -y @caddy/caddy
      yum install -y caddy
      ;;
  esac

  command -v caddy >/dev/null 2>&1 || error "Caddy installation failed — 'caddy' not in PATH after install"
  log "Caddy installed: $(caddy version)"
fi

# --- Install git ---
if command -v git >/dev/null 2>&1; then
  log "git already installed: $(git --version)"
else
  log "Installing git..."
  case "$OS_FAMILY" in
    debian)   apt-get install -y git ;;
    rhel8)    dnf install -y git ;;
    centos7)  yum install -y git ;;
  esac
  command -v git >/dev/null 2>&1 || error "git installation failed"
  log "git installed: $(git --version)"
fi

# --- Ensure curl (used by deploy.sh to bootstrap nvm for Node apps) ---
if command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1; then
  log "curl/wget already available"
else
  log "Installing curl..."
  case "$OS_FAMILY" in
    debian)   apt-get install -y curl ;;
    rhel8)    dnf install -y curl ;;
    centos7)  yum install -y curl ;;
  esac
  command -v curl >/dev/null 2>&1 || warning "curl installation failed — Node apps may fail to bootstrap nvm"
fi

# --- Ensure tar + xz (nvm downloads Node as a .tar.xz archive and needs BOTH
#     'tar' and 'xz' to extract it; minimal cloud images often ship neither) ---
_need_pkgs=()
command -v tar >/dev/null 2>&1 || _need_pkgs+=("tar")
if ! command -v xz >/dev/null 2>&1; then
  case "$OS_FAMILY" in
    debian) _need_pkgs+=("xz-utils") ;;   # xz binary lives in xz-utils on debian
    *)      _need_pkgs+=("xz") ;;
  esac
fi
if [[ ${#_need_pkgs[@]} -gt 0 ]]; then
  log "Installing archive tools for nvm/Node: ${_need_pkgs[*]}"
  case "$OS_FAMILY" in
    debian)   apt-get install -y "${_need_pkgs[@]}" ;;
    rhel8)    dnf install -y "${_need_pkgs[@]}" ;;
    centos7)  yum install -y "${_need_pkgs[@]}" ;;
  esac
  command -v tar >/dev/null 2>&1 || warning "tar still missing — Node (nvm) installs will fail"
  command -v xz  >/dev/null 2>&1 || warning "xz still missing — Node (nvm) installs will fail"
else
  log "tar/xz already available"
fi

# --- Write base Caddyfile if missing or empty ---
if ! $CADDYFILE_NONEMPTY; then
  log "Writing base Caddyfile..."
  mkdir -p /etc/caddy
  printf ':80 {\n    respond "InitPilot managed server"\n}\n' > /etc/caddy/Caddyfile
  chmod 644 /etc/caddy/Caddyfile
  log "Base Caddyfile written"
else
  log "Caddyfile already has content — skipping base write"
fi

# --- Enable and start Caddy ---
log "Enabling and starting Caddy..."
systemctl enable caddy
systemctl start caddy || systemctl restart caddy

sleep 2
if ! systemctl is-active --quiet caddy; then
  warning "Caddy may not be active after start. Check: journalctl -u caddy --no-pager -n 20"
fi
log "Caddy service status: $(systemctl is-active caddy 2>/dev/null || echo unknown)"

# --- Configure firewall ---
case "$FIREWALL_TYPE" in
  ufw)
    log "Configuring ufw..."
    ufw allow ssh
    ufw allow 80/tcp
    ufw allow 443/tcp
    ufw --force enable
    ;;
  firewalld)
    log "Configuring firewalld..."
    firewall-cmd --permanent --add-service=ssh --add-service=http --add-service=https
    firewall-cmd --reload
    ;;
  none)
    warning "No firewall manager detected (ufw/firewalld). Configure firewall rules manually."
    ;;
esac

# --- Create InitPilot directories ---
if ! $DIRS_EXIST; then
  log "Creating InitPilot directories..."
  mkdir -p /opt/initpilot/scripts /opt/initpilot/apps /opt/initpilot/.state
  chmod 755 /opt/initpilot /opt/initpilot/scripts /opt/initpilot/apps
  chmod 700 /opt/initpilot/.state
  log "Directories created"
else
  log "InitPilot directories already exist"
fi

# --- Summary ---
echo ""
info "=== PROVISION SUMMARY ==="
echo "OS       : ${OS_ID} ${OS_VERSION} (${OS_FAMILY})"
echo "Caddy    : $(caddy version 2>/dev/null || echo 'not installed')"
echo "Caddy svc: $(systemctl is-active caddy 2>/dev/null || echo unknown)"
echo "git      : $(git --version 2>/dev/null || echo 'not installed')"
echo "Firewall : ${FIREWALL_TYPE}"
echo "Dirs     : /opt/initpilot/{scripts,apps,.state}"
echo ""
log "Server provisioning complete!"
echo "PROVISION_RESULT success"
