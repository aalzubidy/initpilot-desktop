#!/usr/bin/env bash
# lib/github-api.sh — GitHub REST API operations via curl
# All GitHub API calls live here; no inline curl in playbooks or bin/*.
set -euo pipefail

SCRIPT_NAME="$(basename "$0")"

usage() {
  cat >&2 <<EOF
Usage:
  $SCRIPT_NAME verify-token  <token>
  $SCRIPT_NAME check-repo    <token> <owner/repo>
  $SCRIPT_NAME push-files    <token> <owner/repo> <branch> <base_branch> <file1:remote_path1> [<file2:remote_path2> ...]
  $SCRIPT_NAME open-pr       <token> <owner/repo> <head_branch> <base_branch> <title> <body>

verify-token:  Check if the token is valid; prints the GitHub username on success.
check-repo:    Check if the repo is accessible with the given token (exit 0=ok, 1=not found/no access).
push-files:    Push one or more local files to a new branch and return the branch name.
               file args are "local_path:remote_repo_path" pairs.
               Creates the branch from <base_branch> if it doesn't exist, then upserts each file.
open-pr:       Open a pull request from <head_branch> into <base_branch>; prints the PR URL.
EOF
  exit 1
}

die() { echo "$SCRIPT_NAME: error: $*" >&2; exit 1; }

require_curl() { command -v curl >/dev/null 2>&1 || die "curl is required but not installed"; }
require_jq()   { command -v jq   >/dev/null 2>&1 || die "jq is required but not installed";   }

gh_api() {
  # gh_api GET|POST|PUT|PATCH <url> [json_body]
  local method="$1" url="$2" body="${3:-}"
  local args=(-s -S -w '\n%{http_code}' -X "$method"
              -H "Authorization: token ${GH_TOKEN}"
              -H "Accept: application/vnd.github+json"
              -H "X-GitHub-Api-Version: 2022-11-28"
              "$url")
  if [[ -n "$body" ]]; then
    args+=(-H "Content-Type: application/json" -d "$body")
  fi
  curl "${args[@]}"
}

split_response() {
  # Split curl output (body\nHTTP_CODE) into GH_BODY and GH_STATUS
  local raw="$1"
  GH_STATUS="${raw##*$'\n'}"
  GH_BODY="${raw%$'\n'*}"
}

cmd_verify_token() {
  [[ $# -ge 1 ]] || usage
  GH_TOKEN="$1"
  require_curl; require_jq

  local raw
  raw=$(gh_api GET "https://api.github.com/user")
  split_response "$raw"

  if [[ "$GH_STATUS" == "200" ]]; then
    local login
    login=$(printf '%s' "$GH_BODY" | jq -r '.login')
    echo "Token valid — authenticated as: ${login}"
    return 0
  else
    echo "$SCRIPT_NAME: Token is invalid or expired (HTTP ${GH_STATUS})" >&2
    return 1
  fi
}

cmd_check_repo() {
  [[ $# -ge 2 ]] || usage
  GH_TOKEN="$1"
  local repo="$2"
  require_curl

  local raw
  raw=$(gh_api GET "https://api.github.com/repos/${repo}")
  split_response "$raw"

  if [[ "$GH_STATUS" == "200" ]]; then
    echo "Repo accessible: ${repo}"
    return 0
  elif [[ "$GH_STATUS" == "404" ]]; then
    echo "$SCRIPT_NAME: Repo not found or not accessible: ${repo} (HTTP 404)" >&2
    return 1
  else
    echo "$SCRIPT_NAME: Unexpected response for repo ${repo}: HTTP ${GH_STATUS}" >&2
    return 1
  fi
}

cmd_push_files() {
  [[ $# -ge 5 ]] || usage
  GH_TOKEN="$1"
  local repo="$2" branch="$3" base_branch="$4"
  shift 4
  local file_pairs=("$@")  # remaining args are "local_path:remote_path" pairs
  require_curl; require_jq

  # Create (or verify) the branch from base_branch
  local raw sha
  raw=$(gh_api GET "https://api.github.com/repos/${repo}/git/refs/heads/${base_branch}")
  split_response "$raw"
  [[ "$GH_STATUS" == "200" ]] || die "Could not get base branch '${base_branch}' SHA (HTTP ${GH_STATUS})"
  sha=$(printf '%s' "$GH_BODY" | jq -r '.object.sha')

  # Check if our target branch already exists
  raw=$(gh_api GET "https://api.github.com/repos/${repo}/git/refs/heads/${branch}")
  split_response "$raw"
  if [[ "$GH_STATUS" == "404" ]]; then
    # Create the branch
    local create_body
    create_body=$(jq -n --arg ref "refs/heads/${branch}" --arg sha "$sha" \
      '{"ref":$ref,"sha":$sha}')
    raw=$(gh_api POST "https://api.github.com/repos/${repo}/git/refs" "$create_body")
    split_response "$raw"
    [[ "$GH_STATUS" == "201" ]] || die "Failed to create branch '${branch}' (HTTP ${GH_STATUS}): ${GH_BODY}"
    echo "Created branch: ${branch}" >&2
  else
    echo "Branch already exists: ${branch}" >&2
  fi

  # Push each file
  for pair in "${file_pairs[@]}"; do
    local local_path remote_path
    local_path="${pair%%:*}"
    remote_path="${pair#*:}"
    [[ -f "$local_path" ]] || die "File not found: $local_path"

    local content
    content=$(base64 -w0 < "$local_path")
    local commit_msg="Add ${remote_path} via InitPilot"

    # Check if the file already exists (need SHA for update)
    raw=$(gh_api GET "https://api.github.com/repos/${repo}/contents/${remote_path}?ref=${branch}")
    split_response "$raw"

    local body
    if [[ "$GH_STATUS" == "200" ]]; then
      local file_sha
      file_sha=$(printf '%s' "$GH_BODY" | jq -r '.sha')
      body=$(jq -n --arg msg "$commit_msg" --arg content "$content" \
                   --arg branch "$branch" --arg sha "$file_sha" \
        '{"message":$msg,"content":$content,"branch":$branch,"sha":$sha}')
    else
      body=$(jq -n --arg msg "$commit_msg" --arg content "$content" --arg branch "$branch" \
        '{"message":$msg,"content":$content,"branch":$branch}')
    fi

    raw=$(gh_api PUT "https://api.github.com/repos/${repo}/contents/${remote_path}" "$body")
    split_response "$raw"
    [[ "$GH_STATUS" == "200" || "$GH_STATUS" == "201" ]] \
      || die "Failed to push ${remote_path} (HTTP ${GH_STATUS}): ${GH_BODY}"
    echo "Pushed: ${remote_path}" >&2
  done

  echo "Branch ready: ${branch}"
}

cmd_open_pr() {
  [[ $# -ge 6 ]] || usage
  GH_TOKEN="$1"
  local repo="$2" head="$3" base="$4" title="$5" body_text="$6"
  require_curl; require_jq

  # Check if PR already exists
  local raw
  raw=$(gh_api GET "https://api.github.com/repos/${repo}/pulls?head=${head}&base=${base}&state=open")
  split_response "$raw"
  if [[ "$GH_STATUS" == "200" ]]; then
    local count
    count=$(printf '%s' "$GH_BODY" | jq 'length')
    if [[ "$count" -gt 0 ]]; then
      local pr_url
      pr_url=$(printf '%s' "$GH_BODY" | jq -r '.[0].html_url')
      echo "PR already exists: ${pr_url}"
      return 0
    fi
  fi

  local pr_body
  pr_body=$(jq -n --arg title "$title" --arg head "$head" \
                  --arg base "$base" --arg body "$body_text" \
    '{"title":$title,"head":$head,"base":$base,"body":$body}')

  raw=$(gh_api POST "https://api.github.com/repos/${repo}/pulls" "$pr_body")
  split_response "$raw"
  [[ "$GH_STATUS" == "201" ]] || die "Failed to open PR (HTTP ${GH_STATUS}): ${GH_BODY}"

  local pr_url
  pr_url=$(printf '%s' "$GH_BODY" | jq -r '.html_url')
  echo "PR opened: ${pr_url}"
}

[[ $# -ge 1 ]] || usage

subcmd="$1"; shift
case "$subcmd" in
  verify-token)  cmd_verify_token  "$@" ;;
  check-repo)    cmd_check_repo    "$@" ;;
  push-files)    cmd_push_files    "$@" ;;
  open-pr)       cmd_open_pr       "$@" ;;
  *)             usage ;;
esac
