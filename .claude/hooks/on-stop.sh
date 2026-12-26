#!/bin/bash
# Cloud sessions finish only once scripts/check.sh passes on what they
# committed, with three tries before letting a stuck session say so and stop.
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 2

head=$(git rev-parse HEAD)
# Nothing new since the last pass, or nothing on this branch beyond main: no
# checks. Without a merge base to compare against, run them all.
[ "$(cat /tmp/check.passed 2>/dev/null)" = "$head" ] && exit 0
base=$(git merge-base origin/main HEAD 2>/dev/null) && git diff --quiet "$base" HEAD && exit 0

if bash scripts/check.sh > /tmp/check.log 2>&1 < /dev/null; then
  echo "$head" > /tmp/check.passed; rm -f /tmp/check.tries; exit 0
fi

echo try >> /tmp/check.tries
if [ "$(wc -l < /tmp/check.tries)" -gt 3 ]; then
  rm -f /tmp/check.tries
  echo '{"systemMessage": "scripts/check.sh is still failing after three tries"}'
  exit 0
fi

echo "scripts/check.sh failed:" >&2
tail -n 80 /tmp/check.log | tail -c 8000 >&2
echo "If a check is wrong or you can't reach something, don't work around it. Say what's blocking you." >&2
exit 2
