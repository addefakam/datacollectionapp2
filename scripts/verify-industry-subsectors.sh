#!/bin/bash
# E2E verify: Sub-Industry Sectors / Sub-Goossota Indastrii
# Flow: admin creates sub-sector under a sector (Settings → Sectors) →
# collector survey shows dependent Sub-Sector select (required) → record
# persists → Records table shows it → API integrity rejections → CSV export
# column → cleanup.
cd /home/z/my-project

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

SUB_NAME="E2E SUB-ALPHA"
REC_NAME="E2E SUBSECTOR MILL"
mkdir -p /home/z/my-project/download/industry-subsectors

# --- DB prep: pick the first managed sector; remove leftovers ---
SECTOR_NAME=$(python3 -c "
import sqlite3
con = sqlite3.connect('db/custom.db')
r = con.execute('SELECT name FROM IndustryCategory ORDER BY sortOrder ASC, name ASC LIMIT 1').fetchone()
print(r[0] if r else '')
con.close()")
[ -n "$SECTOR_NAME" ] || { echo "FAIL: no IndustryCategory seeded"; exit 1; }
python3 -c "
import sqlite3
con = sqlite3.connect('db/custom.db')
con.execute(\"DELETE FROM IndustrySubCategory WHERE name='$SUB_NAME'\")
con.execute(\"DELETE FROM Industry WHERE establishmentName='$REC_NAME'\")
con.commit(); con.close()
print('db cleaned')"
echo "sector under test: $SECTOR_NAME"

echo "== START DEV SERVER =="
npm run dev > /tmp/dev-subsector.log 2>&1 &
DEV_PID=$!
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-subsector.log; kill $DEV_PID 2>/dev/null; exit 1; }

AB="agent-browser"
pass=0; fail=0
ok()  { echo "PASS: $1"; pass=$((pass+1)); }
bad() { echo "FAIL: $1"; fail=$((fail+1)); }
E() { $AB eval "$1"; }
dismiss_pwa() {
  E "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === 'Not now'); if (b) b.click(); return b ? 'dismissed' : 'no-banner'; })()" > /dev/null
}
nav_click() { # expand a sidebar accordion group by exact text — idempotent (no toggle-close)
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

nav_tab() { # click a tab inside a named accordion group: expand group (idempotent) then click the tab
  nav_click "$1"
  for attempt in 1 2 3; do
    R=$(E "(() => {
      const nav = document.querySelector('nav[aria-label=\"Management navigation\"]');
      if (!nav) return 'no-nav';
      const b = Array.from(nav.querySelectorAll('button')).find(x => x.textContent.trim() === '$2' && (x.closest('[data-slot=accordion-item]')||{}).textContent?.includes('$1'));
      if (!b) return 'tab-missing';
      const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
      b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new MouseEvent('mousedown', o));
      b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 })); b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
      b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
      return 'clicked';
    })()" 2>/dev/null | tail -1)
    [ "$R" = '"clicked"' ] && break
    sleep 1
    nav_click "$1"
  done
  echo "  nav_tab($1 -> $2): $R"
  sleep 1.5
}
click_row_button() { # click a titled button inside the sector row (sub-sector chevron)
  E "(() => {
    const p = Array.from(document.querySelectorAll('p')).find(x => x.textContent.trim() === '$SECTOR_NAME');
    const row = p && p.closest('div.rounded-lg.border');
    const btn = row && row.querySelector(\"button[title='$1']\");
    if (!btn) return 'no-element';
    btn.click();
    return 'clicked';
  })()" > /dev/null
  sleep 1.5
}
assert() { # assert body text / predicate
  local result
  result=$(E "$1" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
  if [ "$result" = "ok" ]; then ok "$2"; else bad "$2 (got: ${result:-EMPTY})"; fi
}
wait_eval() { # poll an eval until it returns "ok" (max ~7s); prints final value
  local result=""
  for i in $(seq 1 14); do
    result=$(E "$1" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
    [ "$result" = "ok" ] && break
    sleep 0.5
  done
  echo "$result"
}
pick_option() { # open a Radix select by trigger id and pick an option by exact text (self-healing)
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
    R=$(E "(() => { const o = Array.from(document.querySelectorAll('[role=option]')).find(x => x.textContent.trim() === '$2'); if (!o) return 'WAIT'; o.click(); return 'picked'; })()" 2>/dev/null | tail -1)
    [ "$R" = '"picked"' ] && break
    sleep 0.5
  done
  echo "  pick($1 -> $2): $R"
  sleep 0.8
}

click_next() { # click a visible button by text fragment, scrolled to center (clear of toasts)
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
}
set_input() { # fill an input by id with the native setter (React-safe)
  E "(() => { const el = document.querySelector('$1'); if (!el) return 'no-element'; const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, '$2'); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()" > /dev/null
  sleep 0.4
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
dismiss_pwa   # banner may cover the sign-in button
$AB find role button click --name "Sign In"
sleep 6
dismiss_pwa
assert "document.querySelector('nav[aria-label=\"Management navigation\"]') ? 'ok' : 'no'" "Login lands on the manage hub"

echo "== NAV: Administration → Settings → Sectors tab =="
nav_click "Administration"
nav_click "Settings"
R=$(wait_eval "document.body.textContent.includes('Sub-Cities') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Settings page opens" || bad "Settings page opens ($R)"
$AB find role tab click --name "Sectors"
sleep 2
assert "document.body.textContent.includes('Goossota Indastrii') ? 'ok' : 'no'" "Sectors tab shows the Industry Sectors card"

echo "== EXPAND SECTOR: $SECTOR_NAME =="
click_row_button "Manage sub-sectors"
R=$(wait_eval "document.querySelector(\"input[placeholder*='New sub-sector']\") ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Sub-sector panel expands with add input" || bad "Sub-sector panel expands ($R)"

echo "== ADD SUB-SECTOR: $SUB_NAME =="
E "(() => { const input = document.querySelector(\"input[placeholder*='New sub-sector']\"); if (!input) return 'no-element'; const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(input, '$SUB_NAME'); input.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()" > /dev/null
sleep 0.4
E "(() => { const input = document.querySelector(\"input[placeholder*='New sub-sector']\"); const panel = input && input.closest('div.border-t'); const btn = panel && Array.from(panel.querySelectorAll('button')).find(b => b.textContent.trim() === 'Add'); if (!btn) return 'no-element'; btn.click(); return 'ok'; })()" > /dev/null
sleep 3
assert "document.body.textContent.includes('$SUB_NAME') ? 'ok' : 'no'" "Sub-sector created and listed"
$AB screenshot /home/z/my-project/download/industry-subsectors/01-admin-subsector.png
SUB_ID=$(E "fetch('/api/industry-categories').then(r=>r.json()).then(d => { const c = d.categories.find(x => x.name === '$SECTOR_NAME'); const s = c && (c.subCategories||[]).find(y => y.name === '$SUB_NAME'); return s ? s.id : 'NOT-FOUND'; })" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
[ "$SUB_ID" != "NOT-FOUND" ] && [ -n "$SUB_ID" ] && ok "GET /api/industry-categories returns subCategories (id=$SUB_ID)" || bad "categories API missing subCategories (got: $SUB_ID)"

echo "== PERSISTENCE: reload → expand → still there =="
$AB open http://localhost:3000
sleep 6
dismiss_pwa
nav_click "Administration"
nav_click "Settings"
$AB find role tab click --name "Sectors"
sleep 2
click_row_button "Manage sub-sectors"
R=$(wait_eval "document.body.textContent.includes('$SUB_NAME') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Sub-sector persists after reload" || bad "Sub-sector persists after reload ($R)"

echo "== SURVEY: dependent Sub-Sector select =="
nav_tab "Industry" "Survey"
R=$(wait_eval "document.querySelector('#establishmentName') ? 'ok' : 'no'")
[ "$R" = "ok" ] && echo "  survey form ready" || bad "survey form never rendered ($R)"
$AB find first "#establishmentName" fill "$REC_NAME"
pick_option "#sector" "$SECTOR_NAME"
R=$(wait_eval "document.querySelector('#subSector') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Sub-Sector select appears after picking sector" || bad "Sub-Sector select appears ($R)"
assert "(() => { const l = Array.from(document.querySelectorAll('label')).find(x => x.textContent.includes('Sub-Sector')); return l && l.textContent.includes('*') ? 'ok' : 'no'; })()" "Sub-Sector marked required"
$AB screenshot /home/z/my-project/download/industry-subsectors/02-survey-subselect.png

echo "== FILL LOCATION (sub-city + woreda) =="
pick_option "#subCity" "Dukam"
R=$(wait_eval "(() => { return Array.from(document.querySelectorAll('[role=option]')).length === 0 ? 'ok' : 'open'; })()")
pick_option "#area" "Odaa Nabee"
sleep 0.5

set_input "#specificAddress" "E2E Street 5"

echo "== VALIDATION: Next without sub-sector → blocked =="
click_next "Next / Itti fufi"
sleep 1
assert "document.body.textContent.includes('Required: Sub-Sector / Goossa Xiqqaa') ? 'ok' : 'no'" "Step 1 blocked without sub-sector"

echo "== PICK SUB-SECTOR → step 2 =="
pick_option "#subSector" "$SUB_NAME"
click_next "Next / Itti fufi"
R=$(wait_eval "document.querySelector('#employeeCount') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Step 2 reached with sub-sector chosen" || bad "Step 2 reached ($R)"

echo "== FILL REST → SUBMIT =="
$AB find first "#employeeCount" fill "10"
E "(() => {
  const l = document.querySelector('label[for=ownershipType]');
  const btn = l && l.closest('div').querySelector('button');
  if (!btn) return 'no-trigger';
  btn.scrollIntoView({ block: 'center' });
  const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
  btn.dispatchEvent(new PointerEvent('pointerdown', o));
  btn.dispatchEvent(new MouseEvent('mousedown', o));
  btn.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
  btn.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
  btn.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
  return 'opened';
})()" > /dev/null
sleep 1
E "(() => { const o = document.querySelector('[role=option]'); if (!o) return 'none'; o.click(); return 'picked'; })()" > /dev/null
sleep 0.8
click_next "Next / Itti fufi"
R=$(wait_eval "document.querySelector('#contactName') ? 'ok' : 'no'")
[ "$R" = "ok" ] && echo "  step 3 ready" || bad "step 3 never rendered ($R)"
$AB find first "#contactName" fill "E2E Contact"
$AB find first "#contactPhone" fill "0911223344"
click_next "Next / Itti fufi"
R=$(wait_eval "document.querySelector(\"label[for='confirm-yes']\") ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Review step reached (step 4)" || bad "Review step reached ($R)"
assert "document.body.textContent.includes('$SUB_NAME') ? 'ok' : 'no'" "Review shows sub-sector"
$AB find first "label[for='confirm-yes']" click
sleep 0.5
click_next "Submit Survey"
sleep 4
assert "document.body.textContent.includes('Survey Submitted') ? 'ok' : 'no'" "Survey submitted"

echo "== API INTEGRITY: wrong parent + missing required =="
NEG1=$(E "fetch('/api/industries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ establishmentName: 'NEG TEST', sector: '$SECTOR_NAME', subSector: 'BOGUS-SUB', subCity: 'Dukam', area: 'Odaa Nabee', specificAddress: 'x', ownershipType: 'Private', employeeCount: 2, contactName: 'n', contactPhone: '0911223344', surveyorName: 'e2e' }) }).then(r => r.status === 400 ? 'ok' : 'status-' + r.status)" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
[ "$NEG1" = "ok" ] && ok "POST with foreign sub-sector rejected (400)" || bad "bogus sub-sector accepted ($NEG1)"
NEG2=$(E "fetch('/api/industries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ establishmentName: 'NEG TEST 2', sector: '$SECTOR_NAME', subCity: 'Dukam', area: 'Odaa Nabee', specificAddress: 'x', ownershipType: 'Private', employeeCount: 2, contactName: 'n', contactPhone: '0911223344', surveyorName: 'e2e' }) }).then(r => r.status === 400 ? 'ok' : 'status-' + r.status)" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
[ "$NEG2" = "ok" ] && ok "POST missing required sub-sector rejected (400)" || bad "missing sub-sector accepted ($NEG2)"

echo "== RECORDS: column + badge =="
nav_tab "Industry" "Records"
R=$(wait_eval "document.body.textContent.includes('Industry Records') ? 'ok' : 'no'")
[ "$R" = "ok" ] && echo "  records page open" || bad "records page never opened ($R)"
E "(() => { const i = Array.from(document.querySelectorAll('input')).find(x => x.placeholder && x.placeholder.includes('Search')); if (!i) return 'no-element'; const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(i, '$REC_NAME'); i.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()" > /dev/null
sleep 3
assert "document.body.textContent.includes('$SUB_NAME') ? 'ok' : 'no'" "Records row shows sub-sector badge"
assert "(() => Array.from(document.querySelectorAll('th')).some(th => th.textContent.trim() === 'Sub-Sector') ? 'ok' : 'no')()" "Records table has Sub-Sector column"
$AB screenshot /home/z/my-project/download/industry-subsectors/03-records-subsector.png

CSV=$(E "fetch('/api/industries/export?search=$(echo $REC_NAME | sed 's/ /%20/g')').then(r => r.text()).then(t => t.split('\n')[0].includes('Sub-Sector') ? 'ok' : 'no')" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
[ "$CSV" = "ok" ] && ok "CSV export includes Sub-Sector column" || bad "CSV export missing Sub-Sector ($CSV)"

echo "== CLEANUP =="
DELREC=$(E "fetch('/api/industries?search=$(echo $REC_NAME | sed 's/ /%20/g')').then(r=>r.json()).then(d => { const rec = d.data && d.data.find(x => x.establishmentName === '$REC_NAME'); if (!rec) return 'no-record'; return fetch('/api/industries/' + rec.id, { method: 'DELETE' }).then(r => 'deleted-' + r.status); })" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
echo "record: $DELREC"
DELSUB=$(E "fetch('/api/industry-subcategories/$SUB_ID', { method: 'DELETE' }).then(r => r.status)" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
echo "sub-sector: $DELSUB"
[ "$DELSUB" = "200" ] && ok "Sub-sector deleted via API" || bad "Sub-sector delete failed ($DELSUB)"

$AB close 2>/dev/null || true
echo "== SUMMARY: $pass passed, $fail failed =="
[ "$fail" = "0" ]
