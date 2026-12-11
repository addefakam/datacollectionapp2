#!/bin/bash
# E2E verify: the "Initiatives" wrapper tab is REMOVED from the sidebar.
# Small Enterprise and Bussa Goonofa / Charity now render as plain top-level
# groups (same style as Industry/Hotel/...), so their Survey/Manage/Records
# pages stay reachable without the extra accordion level.
# Flow: desktop login → assert no "Initiatives" trigger + both groups present
# → expand Small Enterprise → open its Survey → expand Bussa Goonofa →
# Administration intact → mobile drawer (390x844) same assertions + no
# horizontal overflow → cleanup.
set -u
cd /home/z/my-project

OUT=download/sidebar-no-initiatives
mkdir -p "$OUT"

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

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
DATABASE_URL="$SNAP" npm run dev > /tmp/dev-sidebar-init.log 2>&1 &
DEV_PID=$!
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-sidebar-init.log; kill $DEV_PID 2>/dev/null; exit 1; }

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
dismiss_pwa() {
  E "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === 'Not now'); if (b) b.click(); return b ? 'dismissed' : 'no-banner'; })()" > /dev/null
}
nav_click() {
  E "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]') || document.querySelector('[data-slot=\"sheet-content\"] nav') || document.body;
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
nav_state() { # JSON {initiatives, smallEnterprise, bussa, administration} from the visible nav
  J "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]') || document.body;
    const btns = Array.from(nav.querySelectorAll('button')).map(b => b.textContent.trim());
    return JSON.stringify({
      initiatives: btns.includes('Initiatives'),
      smallEnterprise: btns.includes('Small Enterprise'),
      bussa: btns.includes('Bussa Goonofa / Charity'),
      administration: btns.includes('Administration'),
      dataCollection: btns.includes('Industry') && btns.includes('Hotel') && btns.includes('Health') && btns.includes('Education') && btns.includes('Agriculture')
    });
  })()"
}
assert_state() { # $1 json, $2 label
  python3 -c "
import json,sys
s = json.loads('''$1''')
assert not s['initiatives'], 'Initiatives trigger still present'
assert s['smallEnterprise'], 'Small Enterprise missing'
assert s['bussa'], 'Bussa Goonofa / Charity missing'
assert s['administration'], 'Administration missing'
assert s['dataCollection'], 'Data Collection groups missing'
" 2>/dev/null && ok "$2" || bad "$2 (state: $1)"
}

echo "== LOGIN (desktop 1440x1400) =="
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

echo "== DESKTOP SIDEBAR ASSERTIONS =="
STATE=$(nav_state)
assert_state "$STATE" "Sidebar has NO Initiatives tab; SE + Bussa + admin + data groups all present"
$AB screenshot "$OUT/01-desktop-sidebar-no-initiatives.png" > /dev/null 2>&1

echo "== SMALL ENTERPRISE EXPANDS AS TOP-LEVEL GROUP =="
nav_click "Small Enterprise"
assert "(() => { const nav = document.querySelector('nav[aria-label=\"Management navigation\"]'); const trig = Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === 'Small Enterprise'); return trig && trig.getAttribute('data-state') === 'open' ? 'ok' : 'no'; })()" "Small Enterprise accordion opens"
assert "(() => { const nav = document.querySelector('nav[aria-label=\"Management navigation\"]'); const trig = Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === 'Small Enterprise'); const item = trig.closest('[data-slot=\"accordion-item\"]') || trig.parentElement.parentElement; const labels = Array.from(item.querySelectorAll('button')).map(b => b.textContent.trim()); const need = ['Survey','Manage','Records','Set Targets','Performance Dashboard']; return need.every(t => labels.includes(t)) ? 'ok' : JSON.stringify(labels); })()" "Small Enterprise shows Survey/Manage/Records/Set Targets/Performance Dashboard"
$AB screenshot "$OUT/02-small-enterprise-expanded.png" > /dev/null 2>&1

nav_click "Survey"
sleep 2
assert "(() => { const el = Array.from(document.querySelectorAll('main *, [class*=survey] *')).find(x => x.textContent && x.textContent.toLowerCase().includes('small enterprise') && x.tagName !== 'SCRIPT'); return el ? 'ok' : 'no'; })()" "MSE Survey page opens from the flat sidebar group"
$AB screenshot "$OUT/03-mse-survey-open.png" > /dev/null 2>&1

echo "== BUSSA GOONOFA EXPANDS AS TOP-LEVEL GROUP =="
nav_click "Bussa Goonofa / Charity"
assert "(() => { const nav = document.querySelector('nav[aria-label=\"Management navigation\"]'); const trig = Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === 'Bussa Goonofa / Charity'); return trig && trig.getAttribute('data-state') === 'open' ? 'ok' : 'no'; })()" "Bussa Goonofa accordion opens"
assert "(() => { const nav = document.querySelector('nav[aria-label=\"Management navigation\"]'); const trig = Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === 'Bussa Goonofa / Charity'); const item = trig.closest('[data-slot=\"accordion-item\"]') || trig.parentElement.parentElement; const labels = Array.from(item.querySelectorAll('button')).map(b => b.textContent.trim()); const need = ['Set Goal & Distribute','Record Achievement','Manage','Office Goal Report']; return need.every(t => labels.includes(t)) ? 'ok' : JSON.stringify(labels); })()" "Bussa Goonofa shows all four tabs"
$AB screenshot "$OUT/04-bussa-expanded.png" > /dev/null 2>&1

echo "== ADMINISTRATION GROUP INTACT =="
nav_click "Administration"
assert "(() => { const nav = document.querySelector('nav[aria-label=\"Management navigation\"]'); const trig = Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === 'Administration'); return trig && trig.getAttribute('data-state') === 'open' ? 'ok' : 'no'; })()" "Administration accordion opens"
assert "(() => { const nav = document.querySelector('nav[aria-label=\"Management navigation\"]'); const trig = Array.from(nav.querySelectorAll('button')).find(b => b.textContent.trim() === 'Administration'); const item = trig.closest('[data-slot=\"accordion-item\"]') || trig.parentElement.parentElement; const labels = Array.from(item.querySelectorAll('button')).map(b => b.textContent.trim()); const need = ['Analytics','Meetings','Settings','Users']; return need.every(t => labels.includes(t)) ? 'ok' : JSON.stringify(labels); })()" "Administration shows Analytics/Meetings/Settings/Users"

echo "== MOBILE DRAWER (390x844) =="
$AB set viewport 390 844
sleep 1
$AB open http://localhost:3000
sleep 5
dismiss_pwa
E "(() => { const b = document.querySelector('button[aria-label=\"Open navigation menu\"]'); if (!b) return 'no-button'; const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }; b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new MouseEvent('mousedown', o)); b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 })); b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 })); b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 })); return 'clicked'; })()" > /dev/null
sleep 2
MSTATE=$(nav_state)
assert_state "$MSTATE" "Mobile drawer: no Initiatives tab, all groups present"
assert "(() => { const d = document.documentElement; return d.scrollWidth > d.clientWidth + 1 ? 'overflow' : 'ok'; })()" "Mobile drawer: no horizontal overflow"
$AB screenshot "$OUT/05-mobile-drawer.png" > /dev/null 2>&1

echo "== CLEANUP =="
$AB close 2>/dev/null || true
kill $DEV_PID 2>/dev/null
wait $DEV_PID 2>/dev/null

echo ""
echo "== RESULT: $pass passed, $fail failed =="
[ "$fail" = "0" ] && echo "ALL CHECKS PASSED" || echo "SOME CHECKS FAILED"
exit $fail
