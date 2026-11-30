#!/usr/bin/env bash
# Browser E2E for two features:
#  A) EA (Environmental Audit) on Industry — API persistence + Records UI
#     (table badge, view dialog row, edit dialog select with approval date)
#  B) Admin-created users with granular sidebar tab permissions:
#     Administration → Users → create user with Custom tabs (Industry →
#     Survey + Records only) → that user's sidebar shows exactly those tabs.
# Single-script flow: boot server → login → act → assert → screenshots → cleanup.
set -u
cd "$(dirname "$0")/.."

export LD_LIBRARY_PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export DATABASE_URL="$(bash scripts/e2e-pg-up.sh | tail -1 | cut -d= -f2-)"
PORT=3321
BASE="http://localhost:$PORT"
SHOTS=/tmp/ea-perm-shots
rm -rf "$SHOTS" && mkdir -p "$SHOTS"

pkill -f "node .next/standalone/server.js" 2>/dev/null || true
sleep 1

rm -rf .next/standalone/.next/static .next/standalone/public 2>/dev/null
cp -r .next/static .next/standalone/.next/static
cp -r public .next/standalone/public

NODE_ENV=production PORT=$PORT NEXTAUTH_URL="$BASE" NEXTAUTH_SECRET=e2e-secret \
  node .next/standalone/server.js > /tmp/ea-perm-server.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; agent-browser close 2>/dev/null || true' EXIT

for i in $(seq 1 30); do
  curl -sf "$BASE/api/health" > /dev/null 2>&1 && break
  sleep 1
done
curl -sf "$BASE/api/health" > /dev/null || { echo "FAIL: server never became healthy"; exit 1; }
echo "server healthy"

jclean() { sed -e 's/^"//' -e 's/"$//' -e 's/\\"/"/g'; }
pass=0; fail=0
ok()   { echo "PASS: $1"; pass=$((pass+1)); }
bad()  { echo "FAIL: $1"; fail=$((fail+1)); }

pointer_seq() {
  agent-browser eval "(() => {
    const el = $1;
    if (!el) return 'no-element';
    const opts = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
    return 'seq-done';
  })()" | jclean
}

login_as() {
  local logged=0
  for i in $(seq 1 15); do
    if agent-browser find placeholder "Enter your username" fill "$1" 2>/dev/null; then logged=1; break; fi
    sleep 2
  done
  [ "$logged" = "1" ] || { echo "FAIL: login form never rendered ($1)"; exit 1; }
  agent-browser find placeholder "Enter your password" fill "$2"
  agent-browser find role button click --name "Sign In"
  sleep 3
  agent-browser wait --load networkidle
  agent-browser find role button click --name "Not now" 2>/dev/null || true
}

nav_buttons() {
  agent-browser eval "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]');
    if (!nav) return '[]';
    return JSON.stringify(Array.from(nav.querySelectorAll('button')).map(b => b.textContent.trim()));
  })()" | jclean
}

expand_group() {
  pointer_seq "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]');
    if (!nav) return null;
    return Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === '$1') || null;
  })()" > /dev/null
  sleep 1
}

set_input() {
  agent-browser eval "(() => {
    const el = document.getElementById('$1');
    if (!el) return 'no-element';
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    d.set.call(el, '$2');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return 'ok';
  })()" | jclean
}

agent-browser set viewport 1440 1400
agent-browser open "$BASE/"
agent-browser wait --load networkidle
login_as "admin" "admin123"
echo "logged in as admin"

# ============ A) EA — Environmental Audit: API persistence ============
CREATE=$(agent-browser eval "fetch('/api/industries', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    establishmentName: 'EA AUDIT TEST FACTORY',
    sector: 'Food Processing',
    subCity: 'Bishoftu Central',
    area: 'Bishoftu 01',
    specificAddress: 'E2E Test Road',
    licenseNumber: 'EA-TEST-001',
    ownershipType: 'Private Limited Company',
    hasEia: true, eiaApprovalDate: '2026-10-01',
    hasEmp: true, empApprovalDate: '2026-10-20',
    hasEa: true, eaApprovalDate: '2026-11-15',
    employeeCount: 10,
    contactName: 'Test Contact',
    contactPhone: '0912345678',
    surveyorName: 'admin'
  })
}).then(r => r.text()).then(t => t.slice(0, 700))" | jclean)
echo "create: $CREATE"
echo "$CREATE" | rg -q '"hasEa":true'   && ok "POST /api/industries persists hasEa=true"       || bad "hasEa not persisted ($CREATE)"
echo "$CREATE" | rg -q '"eaApprovalDate":"2026-11-15' && ok "POST persists eaApprovalDate" || bad "eaApprovalDate missing ($CREATE)"

CHECK=$(agent-browser eval "fetch('/api/industries?search=EA%20AUDIT%20TEST').then(r => r.json()).then(j => {
  const x = (j.data || [])[0] || {};
  return JSON.stringify({ hasEa: x.hasEa, date: x.eaApprovalDate, hasEia: x.hasEia, hasEmp: x.hasEmp });
})" | jclean)
echo "get: $CHECK"
echo "$CHECK" | rg -q '"hasEa":true'                 && ok "GET /api/industries returns hasEa=true"    || bad "GET hasEa wrong ($CHECK)"
echo "$CHECK" | rg -q '"date":"2026-11-15'           && ok "GET returns eaApprovalDate"                || bad "GET eaApprovalDate wrong ($CHECK)"
echo "$CHECK" | rg -q '"hasEia":true.*"hasEmp":true|"hasEmp":true.*"hasEia":true' && ok "EIA/EMP untouched by EA change" || bad "EIA/EMP broken ($CHECK)"

# ============ A2) EA visible in Records UI (table + view dialog + edit dialog) ============
expand_group "Industry"
agent-browser eval "Array.from(document.querySelectorAll('nav button')).find(b => b.textContent.trim() === 'Records')?.click(); 'ok'" > /dev/null
sleep 2
agent-browser wait --load networkidle
agent-browser find placeholder "Search name, address, license, contact..." fill "EA AUDIT TEST" > /dev/null 2>&1 || \
  agent-browser eval "(() => { const i = document.querySelector('input[placeholder^=\"Search name\"]'); if (!i) return 'no-input'; const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(i, 'EA AUDIT TEST'); i.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()" > /dev/null
sleep 3
agent-browser wait --load networkidle

BADGE=$(agent-browser eval "(() => {
  const cell = Array.from(document.querySelectorAll('tbody td')).find(td => td.textContent.includes('EA ✓'));
  return JSON.stringify({ eaBadge: !!cell, yes: cell ? cell.textContent.includes('EA ✓') : false, date: cell ? cell.textContent.includes('EA 15/11/2026') : false });
})()" | jclean)
echo "table: $BADGE"
echo "$BADGE" | rg -q '"eaBadge":true'  && ok "Records table shows EA badge"          || bad "EA badge missing in table ($BADGE)"
echo "$BADGE" | rg -q '"yes":true'      && ok "EA badge shows Yes check"               || bad "EA badge not Yes ($BADGE)"
echo "$BADGE" | rg -q '"date":true'     && ok "EA approval date under the badge"       || bad "EA date missing in table ($BADGE)"

pointer_seq "document.querySelector('button[title=\"View\"]')"
sleep 1
VIEW=$(agent-browser eval "(() => {
  const dlg = document.querySelector('[role=\"dialog\"]');
  const t = dlg ? dlg.textContent : '';
  return JSON.stringify({ open: !!dlg, row: t.includes('EA — Environmental Audit'), yes: t.includes('Yes / Eyee'), date: t.includes('15/11/2026') });
})()" | jclean)
echo "view: $VIEW"
echo "$VIEW" | rg -q '"open":true'  && ok "View dialog opens"                          || bad "View dialog did not open ($VIEW)"
echo "$VIEW" | rg -q '"row":true'   && ok "View dialog shows 'EA — Environmental Audit' row" || bad "EA row missing in view ($VIEW)"
echo "$VIEW" | rg -q '"yes":true'   && ok "EA row answers Yes / Eyee"                  || bad "EA row not Yes ($VIEW)"
echo "$VIEW" | rg -q '"date":true'  && ok "EA approval date shown in view"             || bad "EA date missing in view ($VIEW)"
agent-browser screenshot "$SHOTS/ea-view-dialog.png" > /dev/null 2>&1 || true

agent-browser eval "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 'ok'" > /dev/null
sleep 1
pointer_seq "document.querySelector('button[title=\"Edit\"]')"
sleep 1
EDIT=$(agent-browser eval "(() => {
  const dlg = document.querySelector('[role=\"dialog\"]');
  const sel = dlg ? dlg.querySelector('select, [role=\"combobox\"]') : null;
  const eaDate = document.getElementById('edit-ea-date');
  const eaLabel = dlg ? dlg.textContent.includes('EA — Environmental Audit') : false;
  return JSON.stringify({ open: !!dlg, label: eaLabel, dateInput: !!eaDate, dateValue: eaDate ? eaDate.value : '' });
})()" | jclean)
echo "edit: $EDIT"
echo "$EDIT" | rg -q '"open":true'        && ok "Edit dialog opens"                     || bad "Edit dialog did not open ($EDIT)"
echo "$EDIT" | rg -q '"label":true'       && ok "Edit dialog shows EA question"         || bad "EA label missing in edit ($EDIT)"
echo "$EDIT" | rg -q '"dateInput":true'   && ok "EA date input rendered (hasEa=Yes)"    || bad "EA date input missing ($EDIT)"
echo "$EDIT" | rg -q '"dateValue":"2026-11-15"' && ok "EA date input holds saved value" || bad "EA date value wrong ($EDIT)"
agent-browser screenshot "$SHOTS/ea-edit-dialog.png" > /dev/null 2>&1 || true
agent-browser eval "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 'ok'" > /dev/null
sleep 1

# ============ B) Administration → Users: granular tab permissions ============
expand_group "Administration"
agent-browser eval "Array.from(document.querySelectorAll('nav button')).find(b => b.textContent.trim() === 'Users')?.click(); 'ok'" > /dev/null
sleep 2
agent-browser wait --load networkidle

set_input "newName" "EA Perm Tester"    > /dev/null
set_input "newUsername" "eaperm01"      > /dev/null
set_input "newPassword" "testpass123"   > /dev/null

agent-browser eval "(() => {
  const radios = document.querySelectorAll('input[name=\"new-tab-mode\"]');
  if (radios.length < 2) return 'no-radios';
  radios[1].click();
  return 'custom-on';
})()" | jclean
sleep 1

PICK=$(agent-browser eval "(() => {
  const labels = Array.from(document.querySelectorAll('label')).filter(l => l.textContent.trim().startsWith('Industry'));
  const g = labels[labels.length - 1];
  if (!g) return 'no-industry-group';
  const box = g.closest('div');
  if (!box) return 'no-box';
  const inputs = box.querySelectorAll('input[type=\"checkbox\"]');
  if (inputs.length < 4) return 'too-few:' + inputs.length;
  inputs[1].click(); // Survey
  inputs[3].click(); // Records
  return JSON.stringify({
    total: inputs.length,
    checked: Array.from(inputs).filter(i => i.checked).length
  });
})()" | jclean)
echo "pick: $PICK"
echo "$PICK" | rg -q '"checked":2' && ok "Permission tree: Survey + Records checked under Industry" || bad "checkbox pick failed ($PICK)"

pointer_seq "Array.from(document.querySelectorAll('button[type=\"submit\"]')).find(b => b.textContent.includes('Walitti Qabaa Daataa'))"
sleep 2
agent-browser wait --load networkidle

CREATED=$(agent-browser eval "(() => {
  const t = document.body.textContent;
  return JSON.stringify({ creds: t.includes('eaperm01'), granted: t.includes('2 tabs granted') });
})()" | jclean)
echo "created: $CREATED"
echo "$CREATED" | rg -q '"creds":true'    && ok "User eaperm01 created via Administration → Users" || bad "creation failed ($CREATED)"
echo "$CREATED" | rg -q '"granted":true'  && ok "User row shows '2 tabs granted'"                  || bad "grant summary missing ($CREATED)"
agent-browser screenshot "$SHOTS/admin-user-created.png" > /dev/null 2>&1 || true

DBCHECK=$(agent-browser eval "fetch('/api/users').then(r => r.json()).then(us => {
  const u = us.find(x => x.username === 'eaperm01') || {};
  return JSON.stringify({ allowedTabs: u.allowedTabs || '' });
})" | jclean)
echo "db: $DBCHECK"
echo "$DBCHECK" | rg -q 'survey.{1,10}indData' && ok "API stores allowedTabs=[survey,indData]" || bad "allowedTabs wrong ($DBCHECK)"
agent-browser screenshot "$SHOTS/admin-perm-picker.png" > /dev/null 2>&1 || true

# ============ B2) Restricted user sees exactly the granted tabs ============
agent-browser eval "signOut({ callbackUrl: '/' }); 'ok'" > /dev/null 2>/dev/null || \
  agent-browser eval "Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Logout')?.click(); 'ok'" > /dev/null
sleep 3
agent-browser wait --load networkidle
login_as "eaperm01" "testpass123"
echo "logged in as eaperm01"

BTNS=$(nav_buttons)
echo "restricted sidebar: $BTNS"
echo "$BTNS" | rg -q '\["Industry"\]'                 && ok "Restricted user sees ONLY the Industry group"  || bad "group list wrong ($BTNS)"
echo "$BTNS" | rg -qv 'Hotel|Health|Education|Agriculture|Administration|Initiatives|Small Enterprise' && ok "No ungranted groups rendered" || bad "ungranted groups visible ($BTNS)"

expand_group "Industry"
BTNS2=$(nav_buttons)
echo "restricted industry: $BTNS2"
echo "$BTNS2" | rg -q '\["Industry","Survey","Records"\]' && ok "Industry expands to exactly Survey + Records" || bad "Industry tabs wrong ($BTNS2)"
echo "$BTNS2" | rg -qv 'Manage|Stats|Attendance'          && ok "Manage/Stats/Attendance hidden for this user" || bad "admin tabs leaked ($BTNS2)"

ME=$(agent-browser eval "window.__me = null; fetch('/api/users/me').then(r => r.json()).then(d => { window.__me = JSON.stringify({ role: d.role, tabs: d.allowedTabs }); }); 'pending'" | jclean)
sleep 2
ME=$(agent-browser eval "window.__me" | jclean)
echo "me: $ME"
echo "$ME" | rg -q 'survey.{1,10}indData' && ok "/api/users/me returns the grant" || bad "me.tabs wrong ($ME)"

LAND=$(agent-browser eval "(() => {
  const t = document.body.textContent;
  return JSON.stringify({ surveyForm: !!document.getElementById('establishmentName'), heading: t.includes('Odeeffannoo Indastrii') });
})()" | jclean)
echo "landing: $LAND"
echo "$LAND" | rg -q '"surveyForm":true' && ok "Lands on the granted Industry Survey tab" || bad "landing wrong ($LAND)"

agent-browser eval "Array.from(document.querySelectorAll('nav button')).find(b => b.textContent.trim() === 'Records')?.click(); 'ok'" > /dev/null
sleep 2
REC=$(agent-browser eval "(() => JSON.stringify({ records: document.body.textContent.includes('Industry Records') }))()" | jclean)
echo "records: $REC"
echo "$REC" | rg -q '"records":true' && ok "Granted Records tab opens with Industry Records" || bad "Records tab failed ($REC)"
agent-browser screenshot "$SHOTS/restricted-user-sidebar.png" > /dev/null 2>&1 || true

# ============ Cleanup ============
bun -e "
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const u = await p.user.deleteMany({ where: { username: 'eaperm01' } });
  const i = await p.industry.deleteMany({ where: { establishmentName: { startsWith: 'EA AUDIT TEST' } } });
  console.log('cleanup: deleted', u.count, 'user(s),', i.count, 'industry record(s)');
  await p.\$disconnect();
})().catch(e => { console.error('cleanup failed:', e.message); process.exit(1); });
"

echo ""
echo "=========================================="
echo "RESULT: $pass passed, $fail failed"
echo "=========================================="
[ "$fail" = "0" ] && echo "ALL PASS" || echo "SOME FAILED"
exit "$fail"
