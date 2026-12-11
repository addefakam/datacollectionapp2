#!/bin/bash
# E2E verify: system admin can adjust sector place (reorder) and hierarchy
# (move sub-sector under a different sector) — Administration → Settings → Sectors.
# Flow: reorder sector down/up (restores) → create two sub-sectors → reorder
# them → move one under a different sector → persistence reload → API negative
# tests (bad direction, bogus parent, duplicate-name conflict) → cleanup.
set -u
cd /home/z/my-project

OUT=download/sector-order-hierarchy
mkdir -p "$OUT"

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

SUB_ALPHA="E2E ORDER ALPHA"
SUB_BETA="E2E ORDER BETA"

# --- DB prep: sqlite snapshot; remove leftovers from previous runs ---
python3 -c "
import sqlite3
con = sqlite3.connect('db/custom.db')
con.execute(\"DELETE FROM IndustrySubCategory WHERE name IN ('$SUB_ALPHA', '$SUB_BETA')\")
con.commit(); con.close()
print('db cleaned')"

echo "== SWITCH PRISMA TO SQLITE SNAPSHOT =="
# NOTE: file: URLs are resolved relative to the generated client dir, so an
# ABSOLUTE path is required — a relative one silently creates an empty DB at
# node_modules/.prisma/client/db/custom.db and login then fails with 401.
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
DATABASE_URL="$SNAP" npm run dev > /tmp/dev-sector-order.log 2>&1 &
DEV_PID=$!
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-sector-order.log; kill $DEV_PID 2>/dev/null; exit 1; }

AB="agent-browser"
pass=0; fail=0
ok()  { echo "PASS: $1"; pass=$((pass+1)); }
bad() { echo "FAIL: $1"; fail=$((fail+1)); }
E() { $AB eval "$1"; }
J() { # eval that returns raw JSON-ish tail (strip quotes)
  E "$1" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//'
}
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
api_order() { # ordered sector names via the app API
  J "fetch('/api/industry-categories').then(r=>r.json()).then(d => JSON.stringify(d.categories.map(c => c.name)))" | sed 's/^"//; s/"$//; s/\\"/"/g'
}
click_move() { # click a titled button inside the row whose <p> matches the name
  E "(() => {
    const p = Array.from(document.querySelectorAll('p')).find(x => x.textContent.trim() === '$2');
    const row = p && p.closest('div.rounded-lg.border');
    const btn = row && row.querySelector(\"button[title='$1']\");
    if (!btn) return 'no-element';
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return 'clicked';
  })()" > /dev/null
  sleep 1.8
}
pick_option() {
  E "(() => {
    const trig = document.querySelector('$1');
    if (!trig) return 'no-trigger';
    trig.scrollIntoView({ block: 'center' });
    const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    trig.dispatchEvent(new PointerEvent('pointerdown', o));
    trig.dispatchEvent(new MouseEvent('mousedown', o));
    trig.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
    trig.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
    trig.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
    return 'opened';
  })()" > /dev/null
  R='WAIT'
  for i in 1 2 3 4 5 6; do
    R=$(J "(() => { const o = Array.from(document.querySelectorAll('[role=option]')).find(x => x.textContent.trim() === '$2'); if (!o) return 'WAIT'; o.click(); return 'picked'; })()")
    [ "$R" = "picked" ] && break
    sleep 0.5
  done
  echo "  pick($1 -> $2): $R"
  sleep 0.8
}
click_visible() { # click a visible button containing text fragment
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

echo "== LOGIN =="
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

SANITY=$(J "fetch('/api/industry-categories').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => JSON.stringify(d.categories.length))")
echo "  categories via API: $SANITY"
python3 -c "import json,sys; n=json.loads('''$SANITY'''); sys.exit(0 if n >= 2 else 1)" || { echo "ABORT: login/API failed — cannot reach sector list"; $AB close 2>/dev/null; exit 1; }

echo "== NAV: Administration → Settings → Sectors tab =="
nav_click "Administration"
nav_click "Settings"
R=$(wait_eval "document.body.textContent.includes('Sub-Cities') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Settings page opens" || bad "Settings page opens ($R)"
$AB find role tab click --name "Sectors"
sleep 2
assert "document.body.textContent.includes('Goossota Indastrii') ? 'ok' : 'no'" "Sectors tab shows the Industry Sectors card"
assert "document.querySelectorAll(\"button[title='Move up']\").length >= 14 ? 'ok' : 'no'" "Every sector row has Move up/down buttons"

echo "== SECTOR REORDER: move first down, then back up =="
ORDER1=$(api_order)
FIRST_NAME=$(echo "$ORDER1" | python3 -c "import sys,json; print(json.loads(sys.stdin.read())[0])")
SECOND_NAME=$(echo "$ORDER1" | python3 -c "import sys,json; print(json.loads(sys.stdin.read())[1])")
echo "  before: [$FIRST_NAME, $SECOND_NAME, ...]"

click_move "Move down" "$FIRST_NAME"
R=$(wait_eval "document.body.textContent.includes('Settings') ? 'ok' : 'no'")
sleep 1.5
ORDER2=$(api_order)
NOW_FIRST=$(echo "$ORDER2" | python3 -c "import sys,json; print(json.loads(sys.stdin.read())[0])")
NOW_SECOND=$(echo "$ORDER2" | python3 -c "import sys,json; print(json.loads(sys.stdin.read())[1])")
if [ "$NOW_FIRST" = "$SECOND_NAME" ] && [ "$NOW_SECOND" = "$FIRST_NAME" ]; then
  ok "Move down swaps first two sectors (API order)"
else
  bad "Move down swaps first two sectors (got [$NOW_FIRST, $NOW_SECOND])"
fi
assert "(() => { const ps = Array.from(document.querySelectorAll('p')).filter(x => x.closest('div.rounded-lg.border') && x.closest('div.rounded-lg.border').querySelector(\"button[title='Move down']\")); return ps.length && ps[0].textContent.trim() === '$SECOND_NAME' ? 'ok' : 'no'; })()" "UI list reflects the new order"
$AB screenshot "$OUT/01-sector-moved-down.png" && echo "  shot 01"

# Restore: FIRST_NAME is the row that moved down — move IT back up
# (SECOND_NAME now sits at index 0 where the up button is disabled).
click_move "Move up" "$FIRST_NAME"
sleep 2
ORDER3=$(api_order)
BACK_FIRST=$(echo "$ORDER3" | python3 -c "import sys,json; print(json.loads(sys.stdin.read())[0])")
BACK_SECOND=$(echo "$ORDER3" | python3 -c "import sys,json; print(json.loads(sys.stdin.read())[1])")
if [ "$BACK_FIRST" = "$FIRST_NAME" ] && [ "$BACK_SECOND" = "$SECOND_NAME" ]; then
  ok "Move up restores the original order"
else
  bad "Move up restores order (got [$BACK_FIRST, $BACK_SECOND])"
fi

echo "== SUB-SECTOR SETUP: two subs under sector 2 =="
click_move "Manage sub-sectors" "$SECOND_NAME"
R=$(wait_eval "document.querySelector(\"input[placeholder*='New sub-sector']\") ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Sub-sector panel expands" || bad "Sub-sector panel expands ($R)"

for NAME in "$SUB_ALPHA" "$SUB_BETA"; do
  E "(() => { const input = document.querySelector(\"input[placeholder*='New sub-sector']\"); if (!input) return 'no-element'; const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(input, '$NAME'); input.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()" > /dev/null
  sleep 0.4
  E "(() => { const input = document.querySelector(\"input[placeholder*='New sub-sector']\"); const panel = input && input.closest('div.border-t'); const btn = panel && Array.from(panel.querySelectorAll('button')).find(b => b.textContent.trim() === 'Add'); if (!btn) return 'no-element'; btn.click(); return 'ok'; })()" > /dev/null
  sleep 3
done
assert "document.body.textContent.includes('$SUB_ALPHA') && document.body.textContent.includes('$SUB_BETA') ? 'ok' : 'no'" "Both sub-sectors created and listed"

SUB_ORDER1=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c = d.categories.find(x => x.name === '$SECOND_NAME'); return JSON.stringify((c.subCategories||[]).map(s => s.name)); })" | sed 's/^"//; s/"$//; s/\\"/"/g')
A_POS=$(echo "$SUB_ORDER1" | python3 -c "import sys,json; print(json.loads(sys.stdin.read()).index('$SUB_ALPHA'))" 2>/dev/null)
B_POS=$(echo "$SUB_ORDER1" | python3 -c "import sys,json; print(json.loads(sys.stdin.read()).index('$SUB_BETA'))" 2>/dev/null)
[ "$A_POS" -lt "$B_POS" ] 2>/dev/null && ok "Subs listed ALPHA before BETA" || bad "Sub order wrong ($SUB_ORDER1)"

echo "== SUB REORDER: move BETA up =="
E "(() => {
  const rows = Array.from(document.querySelectorAll('div.rounded-md.border')).filter(r => r.textContent.includes('$SUB_BETA'));
  const row = rows[0];
  const btn = row && row.querySelector(\"button[title='Move up']\");
  if (!btn) return 'no-element';
  btn.scrollIntoView({ block: 'center' });
  btn.click();
  return 'clicked';
})()" > /dev/null
sleep 2.5
SUB_ORDER2=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c = d.categories.find(x => x.name === '$SECOND_NAME'); return JSON.stringify((c.subCategories||[]).map(s => s.name)); })" | sed 's/^"//; s/"$//; s/\\"/"/g')
B_POS2=$(echo "$SUB_ORDER2" | python3 -c "import sys,json; print(json.loads(sys.stdin.read()).index('$SUB_BETA'))" 2>/dev/null)
A_POS2=$(echo "$SUB_ORDER2" | python3 -c "import sys,json; print(json.loads(sys.stdin.read()).index('$SUB_ALPHA'))" 2>/dev/null)
[ "$B_POS2" -lt "$A_POS2" ] 2>/dev/null && ok "Move up reorders BETA before ALPHA" || bad "Sub reorder failed ($SUB_ORDER2)"
$AB screenshot "$OUT/02-sub-reordered.png" && echo "  shot 02"

echo "== HIERARCHY: move BETA under sector 1 via Edit dialog =="
FIRST_ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c = d.categories.find(x => x.name === '$FIRST_NAME'); return c.id; })" | sed 's/^"//; s/"$//')
E "(() => {
  const rows = Array.from(document.querySelectorAll('div.rounded-md.border')).filter(r => r.textContent.includes('$SUB_BETA'));
  const row = rows[0];
  const btn = row && row.querySelector(\"button[title='Edit']\");
  if (!btn) return 'no-element';
  btn.scrollIntoView({ block: 'center' });
  btn.click();
  return 'clicked';
})()" > /dev/null
sleep 1.5
R=$(wait_eval "document.querySelector('#edit-sub-parent') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Edit dialog shows Parent sector select" || bad "Parent select in dialog ($R)"
$AB screenshot "$OUT/03-move-parent-dialog.png" && echo "  shot 03"
pick_option "#edit-sub-parent" "$FIRST_NAME"
click_visible "Save / Olmaa"
sleep 2.5
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c1 = d.categories.find(x => x.name === '$FIRST_NAME'); const c2 = d.categories.find(x => x.name === '$SECOND_NAME'); const in1 = (c1.subCategories||[]).some(s => s.name === '$SUB_BETA'); const in2 = (c2.subCategories||[]).some(s => s.name === '$SUB_BETA'); return in1 && !in2 ? 'ok' : 'in1:' + in1 + ' in2:' + in2; })")
if [ "$R" = "ok" ]; then ok "BETA moved under sector 1 (API hierarchy)"; else bad "BETA move failed ($R)"; fi

assert "(() => {
  const ps = Array.from(document.querySelectorAll('p')).filter(x => x.textContent.trim() === '$SECOND_NAME');
  const row = ps[0] && ps[0].closest('div.rounded-lg.border');
  return row && !row.textContent.includes('$SUB_BETA') ? 'ok' : 'no';
})()" "Old sector no longer lists BETA"

echo "== PERSISTENCE: reload → hierarchy survives =="
$AB open http://localhost:3000
sleep 6
dismiss_pwa
nav_click "Administration"
nav_click "Settings"
$AB find role tab click --name "Sectors"
sleep 2
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c1 = d.categories.find(x => x.name === '$FIRST_NAME'); return (c1.subCategories||[]).some(s => s.name === '$SUB_BETA') ? 'ok' : 'no'; })")
[ "$R" = "ok" ] && ok "Hierarchy persisted after full reload" || bad "Hierarchy lost after reload ($R)"
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => JSON.stringify(d.categories.map(c=>c.name).slice(0,2)))" | sed 's/^"//; s/"$//; s/\\"/"/g')
[ "$R" = "[\"$FIRST_NAME\",\"$SECOND_NAME\"]" ] && ok "Sector order persisted (sortOrder renumbered 0..n)" || bad "Sector order not persisted ($R)"

echo "== API NEGATIVE TESTS =="
BETA_ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c1 = d.categories.find(x => x.name === '$FIRST_NAME'); const s = (c1.subCategories||[]).find(y => y.name === '$SUB_BETA'); return s.id; })" | sed 's/^"//; s/"$//')
ALPHA_ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c2 = d.categories.find(x => x.name === '$SECOND_NAME'); const s = (c2.subCategories||[]).find(y => y.name === '$SUB_ALPHA'); return s.id; })" | sed 's/^"//; s/"$//')
R=$(J "fetch('/api/industry-categories/$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories[0].id)" | sed 's/^"//; s/"$//')', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direction: 'sideways' }) }).then(r => r.status === 400 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "PATCH sector with bad direction rejected (400)" || bad "bad direction accepted ($R)"
R=$(J "fetch('/api/industry-subcategories/$BETA_ID', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ categoryId: 'bogus-id' }) }).then(r => r.status === 404 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "PATCH sub with bogus parent rejected (404)" || bad "bogus parent accepted ($R)"
# duplicate-name conflict: add BETA under sector 2 again, then moving the
# sector-1 BETA there must be rejected
DUP=$(J "fetch('/api/industry-subcategories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$SUB_BETA', categoryId: '$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories.find(x => x.name === '$SECOND_NAME').id)" | sed 's/^"//; s/"$//')' }) }).then(r => r.json()).then(d => d.subCategory ? d.subCategory.id : 'err')" | sed 's/^"//; s/"$//')
R=$(J "fetch('/api/industry-subcategories/$BETA_ID', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ categoryId: '$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories.find(x => x.name === '$SECOND_NAME').id)" | sed 's/^"//; s/"$//')' }) }).then(r => r.status === 409 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Duplicate-name move rejected (409)" || bad "duplicate move accepted ($R)"

echo "== MOBILE VIEWPORT =="
$AB set viewport 390 844
$AB open http://localhost:3000
sleep 6
dismiss_pwa
nav_click "Administration"
nav_click "Settings"
sleep 1.5
$AB find role tab click --name "Sectors"
sleep 2
assert "(() => { const b = document.querySelector(\"button[title='Move down']\"); return b && b.offsetParent && document.documentElement.scrollWidth <= window.innerWidth + 2 ? 'ok' : 'no'; })()" "Move buttons usable on mobile, no horizontal overflow"
$AB screenshot "$OUT/04-mobile-sectors.png" && echo "  shot 04"

echo "== CLEANUP =="
for ID in "$BETA_ID" "$ALPHA_ID" "$DUP"; do
  [ -n "$ID" ] && [ "$ID" != "err" ] && E "fetch('/api/industry-subcategories/$ID', { method: 'DELETE' }).then(r => 'del-' + r.status)" > /dev/null
done
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const all = d.categories.flatMap(c => c.subCategories||[]).map(s => s.name); return all.includes('$SUB_BETA') || all.includes('$SUB_ALPHA') ? 'leftover' : 'ok'; })")
[ "$R" = "ok" ] && ok "E2E sub-sectors cleaned up" || bad "cleanup incomplete ($R)"
# normalize sector sortOrders back to 0..n-1 exactly as before the test
python3 -c "
import sqlite3
con = sqlite3.connect('db/custom.db')
rows = con.execute('SELECT id FROM IndustryCategory ORDER BY sortOrder ASC, name ASC').fetchall()
for i, (cid,) in enumerate(rows):
    con.execute('UPDATE IndustryCategory SET sortOrder=? WHERE id=?', (i, cid))
con.commit(); con.close()
print('sector sortOrders normalized')"

$AB close 2>/dev/null || true
kill $DEV_PID 2>/dev/null || true
echo "== SUMMARY: $pass passed, $fail failed =="
[ "$fail" = "0" ]
