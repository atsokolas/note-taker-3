#!/bin/bash
# The checks a change has to pass before an agent calls it done: the same
# scope CI picks, and the UI built the way Vercel builds it.
set -euo pipefail
cd "$(dirname "$0")/.."

scope=$(node scripts/ci_test_scope.js "$(git merge-base origin/main HEAD)" HEAD)
echo "$scope"
selected() { node -e "process.exit(JSON.parse(process.argv[1])[process.argv[2]] ? 0 : 1)" "$scope" "$1"; }

if selected server; then
  node scripts/boot_check.js
  npm run --silent test:server
fi
if selected ui; then
  (cd note-taker-ui && CI=true npm run --silent build)
fi
