#!/bin/bash
# E2E verify: the admin Analytics interface can download ALL the analysis —
# Administration → Analytics → "Download Excel" → GET /api/analytics/export
# returns one multi-sheet .xlsx workbook mirroring the dashboard.
# Flow: unauthenticated request rejected (401) → login (curl cookie jar) →
# UI shows the Download Excel button → UI click produces the success toast →
# workbook downloaded via the authenticated session → parsed with exceljs and
# cross-checked against the live /api/analytics/overview numbers → mobile
# viewport. Read-only feature: no data cleanup needed.
set -u
cd /home/z/my-project

OUT=download/analytics-export
mkdir -p "$OUT"
XLSX=/tmp/analytics_export.xlsx
JAR=/tmp/analytics_cookies.txt

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

echo "== SWITCH PRISMA TO SQLITE SNAPSHOT =="
SNAP="file:/home/z/my-project/db/custom.db"
sed -i 's/provider = "postgresql"/provider = "sqlite"/' prisma/schema.prisma
DATABASE_URL="$SNAP" npx prisma db push --skip-generate 2>&1 | tail -1
DATABASE_URL="$SNAP" npx prisma generate 2>&1 | tail -1

restore_schema() {
  git checkout -- prisma/schema.prisma
  npx prisma generate 2>&1 | tail -1
  echo "prisma provider restored to postgresql"
}
trap restore_schema EXIT

echo "== START DEV SERVER (sqlite snapshot) =="
DATABASE_URL="$SNAP" npm run dev > /tmp/dev-analytics-export.log 2>&1 &
DEV_PID=$!
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-analytics-export.log; kill $DEV_PID 2>/dev/null; exit 1; }

AB="agent-browser"
pass=0; fail=0
ok()  { echo "PASS: $1"; pass=$((pass+1)); }
bad() { echo "FAIL: $1"; fail=$((fail+1)); }
E() { $AB eval "$1"; }
J() { E "$1" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//'; }
assert() {
  local result
  result=$(J "$1")
  if [ "$result" = "ok" ]; then ok "$2"; else bad "$2 (got: ${result:-EMPTY})"; fi
}
wait_eval() {
  local result=""
  for i in $(seq 1 14); do
    result=$(J "$1")
    [ "$result" = "ok" ] && break
    sleep 0.5
  done
  echo "$result"
}
dismiss_pwa() {
  E "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === 'Not now'); if (b) b.click(); return b ? 'dismissed' : 'no-banner'; })()" > /dev/null
}
nav_click() {
  E "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]');
    if (!nav) return 'no-nav';
    const b = Array.from(nav.querySelectorAll('button')).find(x => x.textContent.trim() === '$1');
    if (!b) return 'no-button';
    if (b.getAttribute('data-state') === 'open' || b.getAttribute('aria-expanded') === 'true') return 'already-open';
    const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    b.dispatchEvent(new PointerEvent('pointerdown', o));
    b.dispatchEvent(new MouseEvent('mousedown', o));
    b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
    return 'clicked';
  })()" > /dev/null
  sleep 1.5
}
click_visible() {
  E "(() => {
    const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.includes('$1') && x.offsetParent);
    if (!b) return 'no-button';
    b.scrollIntoView({ block: 'center' });
    const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    b.dispatchEvent(new PointerEvent('pointerdown', o));
    b.dispatchEvent(new MouseEvent('mousedown', o));
    b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
    return 'clicked';
  })()" > /dev/null
  sleep 1.2
}

echo "== AUTH NEGATIVE: export without a session =="
R=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/analytics/export)
[ "$R" = "401" ] && ok "Unauthenticated export request rejected (401)" || bad "unauthenticated export ($R)"

echo "== LOGIN (curl cookie jar for the file download) =="
rm -f "$JAR" "$XLSX"
CSRF=$(curl -s -c "$JAR" http://localhost:3000/api/auth/csrf | python3 -c "import sys,json;print(json.load(sys.stdin)['csrfToken'])")
LOGIN_CODE=$(curl -s -b "$JAR" -c "$JAR" -L -o /dev/null -w "%{http_code}" -X POST http://localhost:3000/api/auth/callback/credentials \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "csrfToken=$CSRF" \
  --data-urlencode "username=admin" \
  --data-urlencode "password=admin123" \
  --data-urlencode "json=true")
echo "  login POST status: $LOGIN_CODE"
curl -s -b "$JAR" -o /tmp/analytics_overview.json http://localhost:3000/api/analytics/overview
python3 -c "
import json
d = json.load(open('/tmp/analytics_overview.json'))
assert 'totalRecords' in d, 'overview failed: ' + json.dumps(d)[:200]
print('overview ok, totalRecords =', d['totalRecords'])" || { echo "ABORT: overview API failed"; $AB close 2>/dev/null; exit 1; }

echo "== BROWSER LOGIN (for the UI path) =="
$AB close 2>/dev/null || true
$AB set viewport 1440 1400
$AB open http://localhost:3000
for i in $(seq 1 15); do
  $AB find placeholder "Enter your username" fill "admin" 2>/dev/null && break
  sleep 2
done
$AB find placeholder "Enter your password" fill "admin123"
dismiss_pwa
$AB find role button click --name "Sign In"
sleep 6
dismiss_pwa
assert "document.querySelector('nav[aria-label=\"Management navigation\"]') ? 'ok' : 'no'" "Login lands on the manage hub"

echo "== NAV: Administration → Analytics =="
nav_click "Administration"
nav_click "Analytics"
R=$(wait_eval "document.body.textContent.includes('Data Insights') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Analytics dashboard opens" || bad "Analytics dashboard opens ($R)"
assert "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.includes('Download Excel') && x.offsetParent); return b ? 'ok' : 'no'; })()" "Download Excel button visible in the hero"
$AB screenshot "$OUT/01-analytics-hero-download.png" && echo "  shot 01"

echo "== UI CLICK: download produces success toast =="
click_visible "Download Excel"
R=$(wait_eval "document.body.textContent.includes('Export Successful') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Download click shows 'Export Successful' toast" || bad "success toast after click ($R)"

echo "== FILE DOWNLOAD + CONTENT VERIFICATION =="
META=$(curl -s -b "$JAR" -o "$XLSX" -w "%{http_code} %{content_type} %{size_download}" http://localhost:3000/api/analytics/export)
HTTP=$(echo "$META" | cut -d' ' -f1); CTYPE=$(echo "$META" | cut -d' ' -f2); SIZE=$(echo "$META" | cut -d' ' -f3)
echo "  http=$HTTP type=$CTYPE size=$SIZE"
[ "$HTTP" = "200" ] && ok "Authenticated export returns 200" || bad "export status ($HTTP)"
echo "$CTYPE" | rg -q "spreadsheetml.sheet" && ok "Content-Type is xlsx" || bad "content-type ($CTYPE)"
[ "$SIZE" -gt 4000 ] 2>/dev/null && ok "Workbook has real content ($SIZE bytes)" || bad "workbook too small ($SIZE bytes)"
python3 -c "
b = open('$XLSX','rb').read(4)
raise SystemExit(0 if b[:2] == b'PK' else 1)" && ok "File is a real ZIP-based .xlsx (PK magic)" || bad "not an xlsx/zip file"

EXPECT=$(python3 -c "
import json
d = json.load(open('/tmp/analytics_overview.json'))
print(json.dumps({
  'totalRecords': d['totalRecords'],
  'male': d['people']['male'],
  'female': d['people']['female'],
  'peopleTotal': d['people']['total'],
  'beds': d['totals']['beds'],
  'subCityCount': len(d['subCityCoverage']),
  'industrySectorCount': len(d['industrySectors']),
}))")
echo "  expectations: $EXPECT"
R=$(node scripts/check-analytics-workbook.js "$XLSX" "$EXPECT")
[ "$R" = "OK" ] && ok "Workbook parses: 11 sheets + numbers match the dashboard API" || bad "workbook verification ($R)"

echo "== MOBILE VIEWPORT =="
$AB set viewport 390 844
$AB open http://localhost:3000
sleep 6
dismiss_pwa
nav_click "Administration"
nav_click "Analytics"
sleep 2
assert "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.includes('Download Excel') && x.offsetParent); return b && document.documentElement.scrollWidth <= window.innerWidth + 2 ? 'ok' : 'no'; })()" "Download button usable on mobile, no horizontal overflow"
$AB screenshot "$OUT/02-mobile-analytics.png" && echo "  shot 02"

cp "$XLSX" "$OUT/dhibayyuu_analytics_sample.xlsx" && echo "  sample workbook copied to $OUT/"

$AB close 2>/dev/null || true
kill $DEV_PID 2>/dev/null || true
echo "== SUMMARY: $pass passed, $fail failed =="
[ "$fail" = "0" ]
