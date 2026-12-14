#!/usr/bin/env bash
# النشر الفعلي — خطوة واحدة، بعد موافقة صريحة بس.
# الترتيب: قواعد → فهارس (إضافة) → انتظار READY → Worker المواقيت → Worker الغرفة (مقفول) → فحص.
# كل الأسرار بتتقرأ من ملفات محلية أو متغيرات بيئة، مفيش أي سر مكتوب هنا.
#
#   GOOGLE_APPLICATION_CREDENTIALS=~/salahi-admin.json \
#   CLOUDFLARE_API_TOKEN=... \
#   MONITOR_EMAIL=... MONITOR_SA_JSON=/path/salahi-sa.json \
#   bash tools/real/deploy.sh
#
# لازم يكون معاك: توكن Cloudflare بصلاحية Workers، ودخول Firebase CLI (أو مفتاح إداري) للقواعد والفهارس.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

PROJECT="${PROJECT:-salahi-hayati-321e7}"
ACCOUNT="${CF_ACCOUNT_ID:-88feaf42ce094d21121bb41bdaf87fc5}"
FEED_SUBDOMAIN="${FEED_SUBDOMAIN:-hany44hany4444}"
WRANGLER="npx --yes wrangler@4"
fails=0
step() { echo; echo "── $1"; }
die() { echo "توقفت: $1"; exit 1; }

[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || die "CLOUDFLARE_API_TOKEN مش متظبط"
[ -n "${MONITOR_SA_JSON:-}" ] && [ -f "${MONITOR_SA_JSON}" ] || die "MONITOR_SA_JSON لازم يشاور على ملف حساب الخدمة"
export CLOUDFLARE_ACCOUNT_ID="$ACCOUNT"

step "١) حالة المشروع قبل أي كتابة"
TOKEN="${GOOGLE_OAUTH_TOKEN:-}"
if [ -z "$TOKEN" ] && [ -f "$HOME/.config/configstore/firebase-tools.json" ]; then
  TOKEN=$(python3 -c "import json,os;print(json.load(open(os.path.expanduser('~/.config/configstore/firebase-tools.json')))['tokens']['access_token'])" 2>/dev/null || true)
fi
if [ -n "$TOKEN" ]; then
  node tools/real/setup.mjs check --token "$TOKEN" --project "$PROJECT" --monitor-email "${MONITOR_EMAIL:-}" || fails=$((fails+1))
else
  echo "   (اتخطى: مفيش توكن إداري — القواعد والفهارس هتتنفذ بمفتاح الخدمة لو صلاحياته بتسمح)"
fi

step "٢) القواعد + الفهارس + حساب المراقب"
if [ -n "$TOKEN" ]; then
  node tools/real/setup.mjs apply --token "$TOKEN" --project "$PROJECT" \
    ${MONITOR_EMAIL:+--monitor-email "$MONITOR_EMAIL"} \
    --password-out /tmp/monitor-pass.txt || fails=$((fails+1))
else
  node tools/real/setup.mjs apply --key "$MONITOR_SA_JSON" --project "$PROJECT" \
    ${MONITOR_EMAIL:+--monitor-email "$MONITOR_EMAIL"} \
    --password-out /tmp/monitor-pass.txt || fails=$((fails+1))
fi
[ "$fails" -eq 0 ] || die "التجهيز فشل — مفيش نشر"

step "٣) Worker مواقيت الصلاة"
( cd workers/prayer-feed && $WRANGLER deploy ) || die "نشر خدمة المواقيت فشل"
FEED_URL="https://salahi-prayer-feed.${FEED_SUBDOMAIN}.workers.dev/esa-prayer-times.json"

step "٤) Worker غرفة المراقب — بينشر مقفول"
( cd workers/monitor-room && $WRANGLER deploy ) || die "نشر غرفة المراقب فشل"
if [ -n "${MONITOR_CURSOR_KEY:-}" ]; then
  ( cd workers/monitor-room && printf '%s' "$MONITOR_CURSOR_KEY" | $WRANGLER secret put MONITOR_CURSOR_KEY ) || fails=$((fails+1))
else
  ( cd workers/monitor-room && openssl rand -hex 32 | $WRANGLER secret put MONITOR_CURSOR_KEY ) || fails=$((fails+1))
fi
( cd workers/monitor-room && $WRANGLER secret put FIRESTORE_SA_JSON < "$MONITOR_SA_JSON" ) || fails=$((fails+1))

step "٥) فحص ما بعد النشر"
node tools/real/preflight.mjs --feed-url "$FEED_URL" --room-endpoint "https://salahi-monitor-room.${FEED_SUBDOMAIN}.workers.dev" || fails=$((fails+1))

echo
if [ "$fails" -gt 0 ]; then echo "فيه $fails خطوة فشلت — راجع فوق"; exit 1; fi
cat <<'EOF'
تم النشر والغرفة لسه مقفولة (ENABLE_MONITOR_ROOM=false).

الخطوة الأخيرة يدويًا بعد التأكد:
  ١. printf '%s' "<رابط خدمة المواقيت>" > feed-url.txt
  ٢. printf '%s' "https://salahi-monitor-room.<subdomain>.workers.dev" > monitor-endpoint.txt
  ٣. python3 build_shared.py && python3 build_www.py
  ٤. في workers/monitor-room/wrangler.toml: ENABLE_MONITOR_ROOM="true" و FREE_PLAN_VERIFIED="true" ثم wrangler deploy
EOF
