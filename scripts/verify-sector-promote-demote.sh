#!/bin/bash
# E2E verify: system admin can move sectors BETWEEN LEVELS — promote a
# sub-sector to a main sector (sub → main) and demote a main sector into a
# sub-sector of a chosen parent (main → sub), with the demoted sector's own
# sub-sectors moving along as siblings. Administration → Settings → Sectors.
# Flow: UI promote (confirm dialog) → UI demote back → demote with move-along
# children → persistence reload → API negative tests (duplicate-name promote
# 409, conflicting demote 409, self-demote 400, bogus parent 404, bogus sub
# 404) → mobile viewport → cleanup.
set -u
cd /home/z/my-project

OUT=download/sector-promote-demote
mkdir -p "$OUT"

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

SUB_NAME="E2E LVL SUB"
MAIN_NAME="E2E LVL MAIN"
KID_A="E2E LVL KID A"
KID_B="E2E LVL KID B"
CONFLICT="E2E LVL CONFLICT"

# --- DB prep: sqlite snapshot; remove leftovers from previous runs ---
python3 -c "
import sqlite3
con = sqlite3.connect('db/custom.db')
con.execute(\"DELETE FROM IndustrySubCategory WHERE name IN ('$SUB_NAME', '$KID_A', '$KID_B', '$CONFLICT')\")
con.execute(\"DELETE FROM IndustryCategory WHERE name IN ('$MAIN_NAME', '$CONFLICT')\")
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
DATABASE_URL="$SNAP" npm run dev > /tmp/dev-sector-lvl.log 2>&1 &
DEV_PID=$!
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-sector-lvl.log; kill $DEV_PID 2>/dev/null; exit 1; }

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
click_move() { # click a titled button inside the sector row whose <p> matches the name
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
click_sub_button() { # click a titled button inside the sub row containing the name
  E "(() => {
    const rows = Array.from(document.querySelectorAll('div.rounded-md.border')).filter(r => r.textContent.includes('$2'));
    const row = rows[0];
    const btn = row && row.querySelector(\"button[title='$1']\");
    if (!btn) return 'no-element';
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return 'clicked';
  })()" > /dev/null
  sleep 1.5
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
subs_of() { # JSON array of sub names under a sector, via the app API
  J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c = d.categories.find(x => x.name === '$1'); return JSON.stringify((c.subCategories||[]).map(s => s.name)); })" | sed 's/^"//; s/"$//; s/\\"/"/g'
}
refresh_ui() { # full reload + navigate back so the provider refetches after API-side setup
  $AB open http://localhost:3000
  sleep 5
  dismiss_pwa
  nav_click "Administration"
  nav_click "Settings"
  sleep 1.5
  $AB find role tab click --name "Sectors"
  sleep 2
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
python3 -c "import json,sys; n=json.loads('''$SANITY'''); sys.exit(0 if n >= 2 else 1)" || { echo "ABORT: need >= 2 sectors for level moves"; $AB close 2>/dev/null; exit 1; }

echo "== NAV: Administration → Settings → Sectors tab =="
nav_click "Administration"
nav_click "Settings"
R=$(wait_eval "document.body.textContent.includes('Sub-Cities') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Settings page opens" || bad "Settings page opens ($R)"
$AB find role tab click --name "Sectors"
sleep 2
assert "document.body.textContent.includes('Goossota Indastrii') ? 'ok' : 'no'" "Sectors tab shows the Industry Sectors card"
assert "document.querySelector(\"button[title='Make sub-sector']\") && document.body.textContent.includes('Make main sector (sub → main)') ? 'ok' : 'no'" "Level-change buttons and updated description present"

SECTOR1_NAME=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories[0].name)" | sed 's/^"//; s/"$//')
SECTOR2_NAME=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories[1].name)" | sed 's/^"//; s/"$//')
SECTOR1_ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories[0].id)" | sed 's/^"//; s/"$//')
SECTOR2_ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories[1].id)" | sed 's/^"//; s/"$//')
echo "  sector1='$SECTOR1_NAME' sector2='$SECTOR2_NAME'"

echo "== SETUP: sub '$SUB_NAME' under sector 1 (API) =="
R=$(J "fetch('/api/industry-subcategories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$SUB_NAME', categoryId: '$SECTOR1_ID' }) }).then(r => r.status === 201 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Test sub-sector created via API" || bad "Test sub-sector create ($R)"
# API-side creates bypass React state — reload the page so the Sectors UI
# actually lists the new sub before clicking its buttons.
refresh_ui

echo "== PROMOTE: sub → main via UI =="
click_move "Manage sub-sectors" "$SECTOR1_NAME"
R=$(wait_eval "document.querySelector(\"input[placeholder*='New sub-sector']\") ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Sector 1 panel expands" || bad "Sector 1 panel expands ($R)"
click_sub_button "Make main sector" "$SUB_NAME"
R=$(wait_eval "Array.from(document.querySelectorAll('button')).some(b => b.textContent.trim() === 'Make main sector') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Promote confirm dialog opens" || bad "Promote confirm dialog ($R)"
$AB screenshot "$OUT/01-promote-confirm.png" && echo "  shot 01"
click_visible "Make main sector"
R=$(wait_eval "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const isMain = d.categories.some(c => c.name === '$SUB_NAME'); const old = d.categories.find(x => x.name === '$SECTOR1_NAME'); const stillSub = old && (old.subCategories||[]).some(s => s.name === '$SUB_NAME'); return isMain && !stillSub ? 'ok' : 'main:' + isMain + ' sub:' + stillSub; })")
if [ "$R" = "ok" ]; then ok "Promote: SUB is now a main sector, gone from old parent"; else bad "Promote ($R)"; fi
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories[d.categories.length-1].name === '$SUB_NAME' ? 'ok' : 'no')")
[ "$R" = "ok" ] && ok "Promoted sector appended at the end of the main list" || bad "Promoted position ($R)"
$AB screenshot "$OUT/02-promoted-in-main.png" && echo "  shot 02"

echo "== DEMOTE: main → sub back under sector 1 via UI =="
click_move "Make sub-sector" "$SUB_NAME"
R=$(wait_eval "document.querySelector('#demote-parent') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Demote dialog with parent picker opens" || bad "Demote dialog ($R)"
$AB screenshot "$OUT/03-demote-dialog.png" && echo "  shot 03"
pick_option "#demote-parent" "$SECTOR1_NAME"
click_visible "Move / Gargarame"
R=$(wait_eval "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const isMain = d.categories.some(c => c.name === '$SUB_NAME'); const p = d.categories.find(x => x.name === '$SECTOR1_NAME'); const has = p && (p.subCategories||[]).some(s => s.name === '$SUB_NAME'); return !isMain && has ? 'ok' : 'main:' + isMain + ' sub:' + has; })")
if [ "$R" = "ok" ]; then ok "Demote: SUB is a sub-sector of sector 1 again, off the main list"; else bad "Demote back ($R)"; fi

echo "== DEMOTE WITH MOVE-ALONG: sector with 2 subs under sector 2 =="
R=$(J "fetch('/api/industry-categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$MAIN_NAME' }) }).then(r => r.status === 201 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Test main sector created via API" || bad "Test main sector create ($R)"
MAIN_ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories.find(x => x.name === '$MAIN_NAME').id)" | sed 's/^"//; s/"$//')
for K in "$KID_A" "$KID_B"; do
  E "fetch('/api/industry-subcategories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$K', categoryId: '$MAIN_ID' }) }).then(r => r.status)" > /dev/null
done
SUBS_BEFORE=$(subs_of "$MAIN_NAME")
echo "  kids before: $SUBS_BEFORE"
refresh_ui

click_move "Make sub-sector" "$MAIN_NAME"
R=$(wait_eval "document.querySelector('#demote-parent') ? 'ok' : 'no'")
[ "$R" = "ok" ] || bad "Demote dialog for MAIN ($R)"
assert "document.body.textContent.includes('Its 2 sub-sector(s) will move under it as well') ? 'ok' : 'no'" "Dialog warns that 2 sub-sectors move along"
pick_option "#demote-parent" "$SECTOR2_NAME"
click_visible "Move / Gargarame"
R=$(wait_eval "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const isMain = d.categories.some(c => c.name === '$MAIN_NAME'); const p = d.categories.find(x => x.name === '$SECTOR2_NAME'); const names = p ? (p.subCategories||[]).map(s => s.name) : []; const iM = names.indexOf('$MAIN_NAME'); const iA = names.indexOf('$KID_A'); const iB = names.indexOf('$KID_B'); return !isMain && iM > -1 && iA > iM && iB > iA ? 'ok' : JSON.stringify({isMain, names}); })")
if [ "$R" = "ok" ]; then ok "Demote move-along: MAIN + its 2 subs now under sector 2 in order"; else bad "Demote move-along ($R)"; fi
click_move "Manage sub-sectors" "$SECTOR2_NAME"
sleep 1.5
$AB screenshot "$OUT/04-move-along-result.png" && echo "  shot 04"

echo "== PERSISTENCE: reload → level changes survive =="
$AB open http://localhost:3000
sleep 6
dismiss_pwa
nav_click "Administration"
nav_click "Settings"
$AB find role tab click --name "Sectors"
sleep 2
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const p = d.categories.find(x => x.name === '$SECTOR2_NAME'); const names = p ? (p.subCategories||[]).map(s => s.name) : []; return names.includes('$MAIN_NAME') && names.includes('$KID_A') && names.includes('$KID_B') ? 'ok' : 'no'; })")
[ "$R" = "ok" ] && ok "Move-along hierarchy persisted after full reload" || bad "Hierarchy lost after reload ($R)"
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => d.categories.some(c => c.name === '$MAIN_NAME') ? 'no' : 'ok')")
[ "$R" = "ok" ] && ok "Demoted sector stays off the main list after reload" || bad "Demoted sector reappeared ($R)"

echo "== API NEGATIVE TESTS =="
# promote a sub whose name already exists as a main sector → 409
DUP_SUB_ID=$(J "fetch('/api/industry-subcategories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$SECTOR1_NAME', categoryId: '$SECTOR2_ID' }) }).then(r => r.json()).then(d => d.subCategory ? d.subCategory.id : 'err')" | sed 's/^"//; s/"$//')
R=$(J "fetch('/api/industry-subcategories/$DUP_SUB_ID', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ promote: true }) }).then(r => r.status === 409 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Promote with duplicate main-level name rejected (409)" || bad "duplicate promote accepted ($R)"
# demote into a parent that already has a sub with the same name → 409
CONFLICT_ID=$(J "fetch('/api/industry-categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$CONFLICT' }) }).then(r => r.json()).then(d => d.category ? d.category.id : 'err')" | sed 's/^"//; s/"$//')
CONFLICT_SUB_ID=$(J "fetch('/api/industry-subcategories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '$CONFLICT', categoryId: '$SECTOR2_ID' }) }).then(r => r.json()).then(d => d.subCategory ? d.subCategory.id : 'err')" | sed 's/^"//; s/"$//')
R=$(J "fetch('/api/industry-categories/$CONFLICT_ID', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ demoteToCategoryId: '$SECTOR2_ID' }) }).then(r => r.status === 409 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Demote onto conflicting sub name rejected (409)" || bad "conflicting demote accepted ($R)"
R=$(J "fetch('/api/industry-categories/$SECTOR1_ID', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ demoteToCategoryId: '$SECTOR1_ID' }) }).then(r => r.status === 400 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Self-demote rejected (400)" || bad "self demote accepted ($R)"
R=$(J "fetch('/api/industry-categories/$SECTOR1_ID', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ demoteToCategoryId: 'bogus-id' }) }).then(r => r.status === 404 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Demote with bogus parent rejected (404)" || bad "bogus parent accepted ($R)"
R=$(J "fetch('/api/industry-subcategories/bogus-id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ promote: true }) }).then(r => r.status === 404 ? 'ok' : 'status-' + r.status)")
[ "$R" = "ok" ] && ok "Promote with bogus sub id rejected (404)" || bad "bogus sub accepted ($R)"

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
assert "(() => { const b = document.querySelector(\"button[title='Make sub-sector']\"); return b && b.offsetParent && document.documentElement.scrollWidth <= window.innerWidth + 2 ? 'ok' : 'no'; })()" "Level buttons usable on mobile, no horizontal overflow"
$AB screenshot "$OUT/05-mobile-sectors.png" && echo "  shot 05"

echo "== CLEANUP =="
# Sweep test entities wherever they ended up (moves change parents; if a UI
# step failed, entities may still sit in their original place).
for K in "$KID_A" "$KID_B" "$SUB_NAME" "$MAIN_NAME" "$CONFLICT"; do
  for TRY in 1 2 3; do
    ID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { for (const c of d.categories) { const s = (c.subCategories||[]).find(y => y.name === '$K'); if (s) return s.id; } return 'gone'; })" | sed 's/^"//; s/"$//')
    [ "$ID" = "gone" ] && break
    [ -n "$ID" ] && E "fetch('/api/industry-subcategories/$ID', { method: 'DELETE' }).then(r => 'del-' + r.status)" > /dev/null
    sleep 0.5
  done
done
for M in "$MAIN_NAME" "$CONFLICT"; do
  MID=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c = d.categories.find(x => x.name === '$M'); return c ? c.id : 'gone'; })" | sed 's/^"//; s/"$//')
  [ -n "$MID" ] && [ "$MID" != "gone" ] && E "fetch('/api/industry-categories/$MID', { method: 'DELETE' }).then(r => 'del-' + r.status)" > /dev/null
done
[ -n "$DUP_SUB_ID" ] && [ "$DUP_SUB_ID" != "err" ] && E "fetch('/api/industry-subcategories/$DUP_SUB_ID', { method: 'DELETE' }).then(r => 'del-' + r.status)" > /dev/null
R=$(J "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const badNames = ['$MAIN_NAME','$CONFLICT','$SUB_NAME','$KID_A','$KID_B']; const mains = d.categories.map(c => c.name); const subs = d.categories.flatMap(c => (c.subCategories||[]).map(s => s.name)); const bad = mains.filter(n => badNames.includes(n)).concat(subs.filter(n => badNames.includes(n))); const s2 = d.categories.find(x => x.name === '$SECTOR2_NAME'); const dup = s2 && (s2.subCategories||[]).some(s => s.name === '$SECTOR1_NAME') ? ['duplicate-sub'] : []; return bad.length === 0 && dup.length === 0 ? 'ok' : JSON.stringify(bad.concat(dup)); })")
[ "$R" = "ok" ] && ok "E2E entities cleaned up" || bad "cleanup incomplete ($R)"
# normalize sortOrders back to 0..n-1 exactly as before the test
python3 -c "
import sqlite3
con = sqlite3.connect('db/custom.db')
for table in ('IndustryCategory', 'IndustrySubCategory'):
    rows = con.execute(f'SELECT id FROM {table} ORDER BY sortOrder ASC, name ASC').fetchall()
    for i, (rid,) in enumerate(rows):
        con.execute(f'UPDATE {table} SET sortOrder=? WHERE id=?', (i, rid))
con.commit(); con.close()
print('sortOrders normalized')"

$AB close 2>/dev/null || true
kill $DEV_PID 2>/dev/null || true
echo "== SUMMARY: $pass passed, $fail failed =="
[ "$fail" = "0" ]
