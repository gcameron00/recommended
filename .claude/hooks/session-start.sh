#!/bin/bash
# SessionStart hook: if this repo still has the template's placeholder names,
# tell Claude to offer the rename before anything else. Silent once renamed.
# Anything printed here is added to Claude's context for the session.
set -euo pipefail

cd "${CLAUDE_PROJECT_DIR:-.}"

placeholder_wrangler=false
placeholder_package=false
grep -qE '^name = "CHANGE-ME"' wrangler.toml 2>/dev/null && placeholder_wrangler=true
grep -qE '"name": *"change-me"' package.json 2>/dev/null && placeholder_package=true

if [ "$placeholder_wrangler" = false ] && [ "$placeholder_package" = false ]; then
  exit 0
fi

# Repo name from the git remote (works for github.com and proxy URLs),
# falling back to the directory name.
remote=$(git remote get-url origin 2>/dev/null || true)
repo=$(basename "${remote:-$PWD}" .git)

# The template itself keeps its placeholders.
if [ "$repo" = "template-worker" ]; then
  exit 0
fi

# Cloudflare Worker names: lowercase letters, digits and dashes, max 63.
suggested=$(printf '%s' "$repo" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9-]+/-/g; s/-+/-/g; s/^-//; s/-$//' | cut -c1-63)
today=$(date -u +%Y-%m-%d)

files=""
[ "$placeholder_wrangler" = true ] && files="wrangler.toml (name = \"CHANGE-ME\")"
if [ "$placeholder_package" = true ]; then
  [ -n "$files" ] && files="$files and "
  files="${files}package.json (\"name\": \"change-me\")"
fi

cat <<MSG
TEMPLATE SETUP NEEDED: this repo was created from template-worker and still has
placeholder names in ${files}.
Before doing anything else this session, tell the user and offer to:
- set name in wrangler.toml and package.json to "${suggested}" (from the repo
  name; it must equal the Worker name in the Cloudflare dashboard, which
  defaults to the repo name; let the user choose another if they prefer)
- set compatibility_date in wrangler.toml to ${today}
Make the edits only after the user agrees, then commit and push them. Until the
name matches, Workers Builds fails with a Worker name error (README step 2).
MSG
