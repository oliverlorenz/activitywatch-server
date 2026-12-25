#!/usr/bin/env bash
# Creates a server repository (REST API + MCP) for one library from oliverlorenz/.lib-server-template in one
# command, using your own `gh` login: creates the repo from the template,
# clones it, bootstraps it, pushes, and applies the repository settings.
#
# Usage: scripts/create-server.sh <lib-name> [repo-name] [--public]
# Example: scripts/create-server.sh lib-nextcloud   -> repository nextcloud-server
# Private by default.
#
# Requires: gh (logged in), git, npm

set -euo pipefail

TEMPLATE_REPO="oliverlorenz/.lib-server-template"
CLONE_ATTEMPTS="${CREATE_SERVER_CLONE_ATTEMPTS:-10}"
CLONE_DELAY="${CREATE_SERVER_CLONE_DELAY:-3}"
PUSH_ATTEMPTS=3

usage() {
  echo "Usage: $0 <lib-name> [repo-name] [--public]" >&2
}

die() {
  echo "Error: $*" >&2
  exit 1
}

warn_step() {
  local step="$1"
  shift
  if ! "$@"; then
    echo "WARNING: step failed: ${step} — finish it manually (the repository itself was created)." >&2
  fi
}

LIB_NAME=""
NAME=""
VISIBILITY="--private"

for arg in "$@"; do
  case "$arg" in
    -h|--help)
      usage
      exit 0
      ;;
    --public)
      VISIBILITY="--public"
      ;;
    -*)
      usage
      die "unknown flag: ${arg}"
      ;;
    *)
      if [[ -z "$LIB_NAME" ]]; then
        LIB_NAME="$arg"
      else
        [[ -z "$NAME" ]] || { usage; die "unexpected extra argument: ${arg}"; }
        NAME="$arg"
      fi
      ;;
  esac
done

if [[ -z "$LIB_NAME" ]]; then
  usage
  die "missing library name"
fi

[[ "$LIB_NAME" =~ ^lib-[a-z0-9-]+$ ]] || die "library name must look like lib-<name>"
NAME="${NAME:-${LIB_NAME#lib-}-server}"

if [[ ! "$NAME" =~ ^[a-z0-9._-]+$ ]]; then
  die "invalid name '${NAME}': only [a-z0-9._-] is allowed"
fi

if [[ "$NAME" =~ ^\.+$ || "$NAME" == ".lib-server-template" ]]; then
  die "invalid name '${NAME}'"
fi

command -v gh >/dev/null 2>&1 || die "gh is not installed"
command -v git >/dev/null 2>&1 || die "git is not installed"
gh auth status >/dev/null 2>&1 || die "gh is not logged in (run: gh auth login)"

[[ ! -e "$NAME" ]] || die "directory '${NAME}' already exists"

OWNER="$(gh api user --jq .login)"
[[ -n "$OWNER" ]] || die "could not determine the logged-in GitHub user"
REPO="${OWNER}/${NAME}"

echo "Creating ${REPO} (${VISIBILITY#--}) from ${TEMPLATE_REPO}"
gh repo create "$REPO" --template "$TEMPLATE_REPO" "$VISIBILITY"

# GitHub fills a templated repository asynchronously, so the first clones can be empty.
cloned=false
for ((attempt = 1; attempt <= CLONE_ATTEMPTS; attempt++)); do
  if gh repo clone "$REPO" "$NAME" && [[ -f "${NAME}/package.json" ]]; then
    cloned=true
    break
  fi
  echo "Template content not available yet (attempt ${attempt}/${CLONE_ATTEMPTS}), retrying in ${CLONE_DELAY}s"
  rm -rf -- "$NAME"
  sleep "$CLONE_DELAY"
done

if [[ "$cloned" != true ]]; then
  die "${REPO} was created but its content never arrived; clone it and run scripts/init-from-template.sh ${LIB_NAME} manually"
fi

cd "$NAME"
./scripts/init-from-template.sh "$LIB_NAME"

# Dependabot may already have merged PRs into the new repository.
pushed=false
for ((attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++)); do
  if git pull --rebase && git push; then
    pushed=true
    break
  fi
  git rebase --abort >/dev/null 2>&1 || true
done

if [[ "$pushed" != true ]]; then
  die "could not rebase and push; resolve it in $(pwd), push, then run scripts/setup-ruleset.sh"
fi

warn_step "branch ruleset and merge settings" ./scripts/setup-ruleset.sh "$REPO"

if [[ "$VISIBILITY" == "--public" ]]; then
  warn_step "secret scanning and push protection" \
    gh api -X PATCH "repos/${REPO}" \
      -f 'security_and_analysis[secret_scanning][status]=enabled' \
      -f 'security_and_analysis[secret_scanning_push_protection][status]=enabled' \
      --silent
  warn_step "private vulnerability reporting" \
    gh api -X PUT "repos/${REPO}/private-vulnerability-reporting" --silent
fi

echo "Done: https://github.com/${REPO} (cloned to $(pwd))"
echo "For a private library also:"
echo " - package settings of ${LIB_NAME} -> Manage Actions access -> add ${NAME} (read)"
echo " - gh secret set DEPENDABOT_NPM_TOKEN --app dependabot --repo ${REPO}"
