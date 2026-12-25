#!/usr/bin/env bash
# Run once in a repository generated from oliverlorenz/.lib-server-template:
# replaces the placeholders, removes template-only files, adds the library and
# commits the result. scripts/create-server.sh does all of this in one command.
#
# Usage: scripts/init-from-template.sh <lib-name>   (e.g. lib-nextcloud)

set -euo pipefail

LIB_NAME="${1:?Usage: $0 <lib-name>}"

cd "$(git rev-parse --show-toplevel)"

REPO_NAME="$(basename -s .git "$(git remote get-url origin)")"

./scripts/replace-template-placeholders.sh "$REPO_NAME" "$LIB_NAME"

# Needs a token with read:packages in ~/.npmrc for private libraries.
if ! npm install "@oliverlorenz/${LIB_NAME}"; then
  echo "WARNING: could not install @oliverlorenz/${LIB_NAME}; add it manually." >&2
fi

git add -A
git commit -m "chore: bootstrap repo from .lib-server-template

Sets up ${REPO_NAME} for @oliverlorenz/${LIB_NAME} and removes template-only
scaffolding."

echo "Done. Next: push, run scripts/setup-ruleset.sh, then implement src/service/ (see CLAUDE.md)."
