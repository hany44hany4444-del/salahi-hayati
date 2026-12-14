#!/usr/bin/env bash
# كل الفحوص المحلية في أمر واحد. يشتغل من الريبو الكامل أو من الحزمة المستخرجة.
# الدخانات اللي محتاجة Miniflare بتتخطى برسالة لو MINIFLARE_MODULE مش متظبط.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
export TZ="${TZ:-Africa/Cairo}"
fails=0
run() { echo "== $1"; shift; if "$@" > /tmp/smoke.out 2>&1; then tail -1 /tmp/smoke.out; else echo "FAILED"; tail -5 /tmp/smoke.out; fails=$((fails+1)); fi }

if ls tests/*.test.js >/dev/null 2>&1; then
  echo "== app suites"
  for t in tests/*.test.js; do node "$t" > /tmp/smoke-app.out 2>&1 || { echo "FAILED $t"; tail -5 /tmp/smoke-app.out; fails=$((fails+1)); }; done
  echo "   app suites done"
else
  echo "== app suites skipped (tests/ not in this package)"
fi

run "prayer feed unit" node workers/prayer-feed/test.mjs
run "real setup unit" node tools/real/test-setup.mjs
run "preflight unit" node tools/real/test-preflight.mjs

if command -v python3 >/dev/null 2>&1 && [ -f tools/test_esa_feed.py ]; then
  run "python ESA adapter" env PYTHONDONTWRITEBYTECODE=1 python3 tools/test_esa_feed.py
  run "python prayer bot" env PYTHONDONTWRITEBYTECODE=1 python3 tools/test_prayer_bot.py
else
  echo "== python adapter tests skipped"
fi

if [ -n "${MINIFLARE_MODULE:-}" ] && [ -f "${MINIFLARE_MODULE}" ]; then
  run "workerd: prayer feed (live official site)" node workers/prayer-feed/check-workerd.mjs
  [ -f tools/check_monitor_workerd.mjs ] && run "workerd: monitor disabled guard" node tools/check_monitor_workerd.mjs
  run "workerd: firestore rest" node workers/monitor-room/check-rest-workerd.mjs
  run "workerd: monitor room read path" node workers/monitor-room/check-room-workerd.mjs
else
  echo "== workerd smokes skipped: set MINIFLARE_MODULE to a local Miniflare entry file"
fi

if [ "$fails" -gt 0 ]; then echo "SMOKE FAILED: $fails"; exit 1; fi
echo "ALL GREEN"
