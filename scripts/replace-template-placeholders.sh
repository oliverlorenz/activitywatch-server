#!/usr/bin/env bash
# Replaces leftover <REPO_NAME> placeholders from the oliverlorenz/.lib-server-template
# template with the real repo name and strips everything that only belongs to
# the template: marked blocks (`template-bootstrap:remove-*`), the `bootstrap`
# npm script and the template-only files listed below.
#
# Used by scripts/init-from-template.sh, scripts/create-lib.sh and the
# template smoke test workflow. Deleting the template-only files (this script
# included) is the last file operation.

set -euo pipefail

REPO_NAME="${1:?Usage: $0 <repo-name> <lib-name>}"
LIB_NAME="${2:?Usage: $0 <repo-name> <lib-name>}"
# lib-nextcloud -> nextcloud: scope prefix, header prefix and server name.
SERVICE_NAME="${LIB_NAME#lib-}"

if [[ "$REPO_NAME" == ".lib-server-template" ]]; then
  echo "Refusing to run against the template repo itself." >&2
  exit 1
fi

cd "$(git rev-parse --show-toplevel)"

PLACEHOLDER_FILES=(
  package.json
  README.md
  CLAUDE.md
  .devcontainer/devcontainer.json
  .env.example
  compose.yaml
)

MARKED_FILES=(
  .github/workflows/release.yml
  CLAUDE.md
  README.md
)

TEMPLATE_ONLY_FILES=(
  .github/workflows/template-smoke-test.yml
  scripts/replace-template-placeholders.sh
  scripts/init-from-template.sh
  scripts/create-server.sh
  scripts/sync-template-issue.sh
)

for file in "${PLACEHOLDER_FILES[@]}"; do
  if [[ -f "$file" ]]; then
    sed -i "s/<REPO_NAME>/${REPO_NAME}/g; s/<LIB_NAME>/${LIB_NAME}/g" "$file"
  fi
done

squeeze_file="$(mktemp)"
trap 'rm -f "$squeeze_file"' EXIT

for file in "${MARKED_FILES[@]}"; do
  if [[ -f "$file" ]]; then
    sed -i '/template-bootstrap:remove-start/,/template-bootstrap:remove-end/d' "$file"
    sed -i '/template-bootstrap:remove-line/d' "$file"
    cat -s "$file" | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}' > "$squeeze_file"
    cat "$squeeze_file" > "$file"
  fi
done

sed -i '/"bootstrap": "scripts\/init-from-template.sh",/d' package.json

sed -i '/^# Lines marked "server-only"/d; s/^#server-only#//' .github/dependabot.yml

sed -i "s/^const SERVICE_NAME = 'example';$/const SERVICE_NAME = '${SERVICE_NAME}';/" src/service/index.ts

npm install

rm -f "${TEMPLATE_ONLY_FILES[@]}"
