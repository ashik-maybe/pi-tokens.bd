#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node_modules/.bin/tsc --noEmit
# Adapter invariant: no real model ids hardcoded in src/ (catalog is live).
if grep -RniE "glm-5\.3|deepseek-v4|claude-haiku|mimo-v2|kimi-k3|gpt-6-luna|muse-ember" src/; then
	echo "hardcoded model id found in src/ — the catalog must come from /v1/models" >&2
	exit 1
fi
rm -rf dist-test
trap 'rm -rf dist-test' EXIT
node_modules/.bin/tsc --outDir dist-test
node --test tests/*.test.mjs
PI=$(command -v pi || echo "$HOME/.local/share/mise/installs/pi/latest/pi/pi")
"$PI" --offline -e "$(pwd)/src/index.ts" --list-models >/dev/null 2>&1
