#!/usr/bin/env bash
# InitPilot health-check.sh — static script uploaded to /opt/initpilot/scripts/health-check.sh
# Invocation: health-check.sh <app>
# Sources /opt/initpilot/apps/<app>/deploy.conf for all config.
# Last output line is always: RESULT pass=N warn=N fail=N
# Exit 0 if fail=0, exit 1 if any failures.
set -uo pipefail

# --- Colors ---
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()     { echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] $*${NC}"; }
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
[[ $# -ge 1 ]] || { echo "Usage: health-check.sh <app>" >&2; echo "RESULT pass=0 warn=0 fail=1"; exit 1; }
APP="$1"

# --- Source config ---
CONF="/opt/initpilot/apps/${APP}/deploy.conf"
if [[ ! -f "$CONF" ]]; then
  echo -e "${RED}[ERROR] Config not found: $CONF${NC}" >&2
  echo "RESULT pass=0 warn=0 fail=1"
  exit 1
fi
# shellcheck source=/dev/null
source "$CONF"

APP_TYPE="${APP_TYPE:-backend}"
DOMAIN="${DOMAIN:-}"
PORT="${PORT:-}"
LOG_DIR="${LOG_DIR:-/var/log/${APP}}"
HEALTH_ENDPOINT="${HEALTH_ENDPOINT:-/health}"
DISK_ALERT="${DISK_ALERT:-90}"
REPO_APP_DIR="${REPO_APP_DIR:-}"
HEALTH_TIMEOUT=10
# Max seconds to wait for a freshly-(re)started backend to bind its port and
# start serving before declaring it unhealthy (covers DB init / warm-up).
STARTUP_WAIT="${STARTUP_WAIT:-45}"

# Static sites are served straight from their directory inside the repo
# (/var/www/<app>/<repo_app_dir>). Frontend sites copy their build output to the
# web root, so they always serve from /var/www/<app>.
STATIC_ROOT="/var/www/${APP}"
if [[ -n "$REPO_APP_DIR" ]]; then
  _seg="${REPO_APP_DIR#/}"
  STATIC_ROOT="/var/www/${APP}/${_seg%/}"
fi

# --- Result tracking ---
PASS=0
WARN=0
FAIL=0

result_pass() { echo -e "${GREEN}[PASS] $*${NC}"; ((PASS++)); }
result_warn() { echo -e "${YELLOW}[WARN] $*${NC}"; ((WARN++)); }
result_fail() { echo -e "${RED}[FAIL] $*${NC}"; ((FAIL++)); }

info "Starting health check for ${APP} (type: ${APP_TYPE})..."
echo ""

# -------------------------------------------------------
# COMMON CHECKS (all app types)
# -------------------------------------------------------

# Caddy active
if run_sudo systemctl is-active --quiet caddy 2>/dev/null; then
  result_pass "Caddy is running"
else
  result_fail "Caddy is NOT running"
fi

# Caddy config valid
if run_sudo caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
  result_pass "Caddy config is valid"
else
  result_fail "Caddy config is INVALID"
fi

# SSL certificate validity (skip for IP addresses and path-prefixed domains)
if [[ -n "$DOMAIN" ]]; then
  if [[ "$DOMAIN" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+ ]] || [[ "$DOMAIN" == */* ]]; then
    result_warn "SSL check skipped — domain is IP-based or path-prefixed (no TLS): ${DOMAIN}"
  else
    ssl_output=$(echo | openssl s_client -servername "$DOMAIN" -connect "${DOMAIN}:443" 2>/dev/null \
      | openssl x509 -noout -enddate 2>/dev/null || true)
    if [[ -n "$ssl_output" ]]; then
      expiry=$(echo "$ssl_output" | sed 's/notAfter=//')
      expiry_epoch=$(date -d "$expiry" +%s 2>/dev/null || date -j -f "%b %d %T %Y %Z" "$expiry" +%s 2>/dev/null || echo 0)
      now_epoch=$(date +%s)
      days_left=$(( (expiry_epoch - now_epoch) / 86400 ))
      if [[ $days_left -gt 14 ]]; then
        result_pass "SSL certificate valid — expires in ${days_left} days ($expiry)"
      elif [[ $days_left -gt 0 ]]; then
        result_warn "SSL certificate expires soon — ${days_left} days remaining ($expiry)"
      else
        result_fail "SSL certificate has expired ($expiry)"
      fi
    else
      result_warn "Could not retrieve SSL certificate for ${DOMAIN}"
    fi
  fi
fi

# Disk usage
disk_usage=$(df "/var/www/${APP}" 2>/dev/null | tail -1 | awk '{print $5}' | tr -d '%' || echo "0")
if [[ "$disk_usage" -lt "$DISK_ALERT" ]]; then
  result_pass "Disk usage: ${disk_usage}% (threshold: ${DISK_ALERT}%)"
elif [[ "$disk_usage" -lt 95 ]]; then
  result_warn "Disk usage high: ${disk_usage}% (threshold: ${DISK_ALERT}%)"
else
  result_fail "Disk usage critical: ${disk_usage}%"
fi

# -------------------------------------------------------
# TYPE-SPECIFIC CHECKS
# -------------------------------------------------------

case "$APP_TYPE" in

  backend)
    # Service active
    if run_sudo systemctl is-active --quiet "${APP}" 2>/dev/null; then
      result_pass "Service ${APP} is active"
    else
      result_fail "Service ${APP} is NOT active"
    fi

    # Recent errors in journal (last 5 min)
    recent_errors=$(run_sudo journalctl -u "${APP}" --since "5 minutes ago" --no-pager 2>/dev/null \
      | grep -ci "error" || true)
    if [[ "$recent_errors" -eq 0 ]]; then
      result_pass "No errors in service logs (last 5 min)"
    else
      result_warn "${recent_errors} error(s) found in recent logs (journalctl -u ${APP})"
    fi

    # Port listening — wait for it to come up. A just-restarted backend can take
    # time to boot (DB schema init, migrations, warm-up) before it binds the
    # port, so poll up to STARTUP_WAIT seconds instead of checking once and
    # failing a healthy-but-still-starting app.
    if [[ -n "$PORT" ]]; then
      port_up=false
      _waited=0
      while true; do
        if ss -tlnp 2>/dev/null | grep -q ":${PORT} "; then
          port_up=true
          break
        fi
        [[ "$_waited" -ge "$STARTUP_WAIT" ]] && break
        sleep 2
        _waited=$((_waited + 2))
      done
      if $port_up; then
        if [[ "$_waited" -gt 0 ]]; then
          result_pass "Port ${PORT} is listening (after ${_waited}s)"
        else
          result_pass "Port ${PORT} is listening"
        fi
      else
        result_fail "Port ${PORT} is NOT listening (waited ${STARTUP_WAIT}s)"
      fi
    fi

    # HTTP health endpoint — retry alongside startup so a slow first response
    # (app bound the port but isn't serving yet) doesn't read as a failure.
    if [[ -n "$HEALTH_ENDPOINT" && -n "$PORT" ]]; then
      endpoint_url="http://localhost:${PORT}${HEALTH_ENDPOINT}"
      http_code="000"
      _waited=0
      while true; do
        http_code=$(curl -s -o /dev/null -w "%{http_code}" \
          --max-time "$HEALTH_TIMEOUT" "$endpoint_url" 2>/dev/null || echo "000")
        [[ "$http_code" == "200" ]] && break
        [[ "$_waited" -ge "$STARTUP_WAIT" ]] && break
        sleep 2
        _waited=$((_waited + 2))
      done
      if [[ "$http_code" == "200" ]]; then
        result_pass "Health endpoint ${endpoint_url} returned 200 OK"
      elif [[ "$http_code" == "000" ]]; then
        result_fail "Could not connect to health endpoint ${endpoint_url}"
      else
        result_fail "Health endpoint returned HTTP ${http_code}"
      fi
    fi
    ;;

  frontend)
    # index.html exists
    if [[ -f "/var/www/${APP}/index.html" ]]; then
      result_pass "index.html found at /var/www/${APP}/index.html"
    else
      result_fail "index.html NOT found at /var/www/${APP}/index.html"
    fi

    # Check for JS/CSS assets referenced in index.html
    if [[ -f "/var/www/${APP}/index.html" ]]; then
      asset_count=$(grep -cE '\.(js|css)' "/var/www/${APP}/index.html" || true)
      if [[ "$asset_count" -gt 0 ]]; then
        result_pass "Found ${asset_count} asset reference(s) in index.html"
      else
        result_warn "No JS/CSS references found in index.html"
      fi
    fi

    # Domain reachable — try HTTPS first, fall back to HTTP (IP-based or no-TLS domains)
    if [[ -n "$DOMAIN" ]]; then
      http_code=$(curl -sI --max-time "$HEALTH_TIMEOUT" "https://${DOMAIN}" 2>/dev/null \
        | head -1 | awk '{print $2}' || echo "000")
      if [[ "$http_code" =~ ^[23] ]]; then
        result_pass "Domain https://${DOMAIN} is reachable (HTTP ${http_code})"
      else
        http_code=$(curl -sI --max-time "$HEALTH_TIMEOUT" "http://${DOMAIN}" 2>/dev/null \
          | head -1 | awk '{print $2}' || echo "000")
        if [[ "$http_code" =~ ^[23] ]]; then
          result_pass "Domain http://${DOMAIN} is reachable (HTTP ${http_code})"
        else
          result_warn "Domain ${DOMAIN} not reachable via HTTP or HTTPS (last code: ${http_code})"
        fi
      fi
    fi
    ;;

  static)
    # HTML file count (in the served directory — may be a repo subdirectory)
    html_count=$(find "$STATIC_ROOT" -type f -name "*.html" 2>/dev/null | wc -l || echo 0)
    if [[ "$html_count" -gt 0 ]]; then
      result_pass "Found ${html_count} HTML file(s) in ${STATIC_ROOT}"
    else
      result_fail "No HTML files found in ${STATIC_ROOT}"
    fi

    # Domain reachable — try HTTPS first, fall back to HTTP (IP-based or no-TLS domains)
    if [[ -n "$DOMAIN" ]]; then
      http_code=$(curl -sI --max-time "$HEALTH_TIMEOUT" "https://${DOMAIN}" 2>/dev/null \
        | head -1 | awk '{print $2}' || echo "000")
      if [[ "$http_code" =~ ^[23] ]]; then
        result_pass "Domain https://${DOMAIN} is reachable (HTTP ${http_code})"
      else
        http_code=$(curl -sI --max-time "$HEALTH_TIMEOUT" "http://${DOMAIN}" 2>/dev/null \
          | head -1 | awk '{print $2}' || echo "000")
        if [[ "$http_code" =~ ^[23] ]]; then
          result_pass "Domain http://${DOMAIN} is reachable (HTTP ${http_code})"
        else
          result_warn "Domain ${DOMAIN} not reachable via HTTP or HTTPS (last code: ${http_code})"
        fi
      fi
    fi
    ;;

  *)
    result_warn "Unknown APP_TYPE '${APP_TYPE}' — skipping type-specific checks"
    ;;
esac

# -------------------------------------------------------
# SUMMARY
# -------------------------------------------------------
echo ""
info "=== HEALTH CHECK SUMMARY ==="
echo "App      : ${APP}"
echo "Type     : ${APP_TYPE}"
echo "Domain   : ${DOMAIN}"
echo "Timestamp: $(date)"
echo ""
echo "Pass: ${PASS}  Warn: ${WARN}  Fail: ${FAIL}"
echo ""

# Machine-parseable last line (required by playbooks)
echo "RESULT pass=${PASS} warn=${WARN} fail=${FAIL}"

[[ "$FAIL" -eq 0 ]] && exit 0 || exit 1
