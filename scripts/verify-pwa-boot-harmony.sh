#!/bin/bash
# E2E verify: installed-PWA boot recovery on HarmonyOS
# Scenario: installed app opens to only the splash icon and never renders.
# Fixes under test: manifest display_override removal, sw.js v4 (timeout race
# + cache fallback + navigationPreload), standalone boot watchdog overlay.
cd /home/z/my-project

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

echo "== START DEV SERVER =="
npm run dev > /tmp/dev-boot.log 2>&1 &
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-boot.log; exit 1; }

echo "== RAW FILE CHECKS =="
FAILS=0
if grep -q "dhibayyuu-v4" public/sw.js; then echo "PASS: sw.js cache name v4"; else echo "FAIL: sw.js cache name"; FAILS=$((FAILS+1)); fi
if grep -q "fetchWithTimeout" public/sw.js && grep -q "AbortController" public/sw.js; then echo "PASS: sw.js timeout race with abort"; else echo "FAIL: sw.js timeout race missing"; FAILS=$((FAILS+1)); fi
if grep -q "navigationPreload" public/sw.js; then echo "PASS: sw.js navigation preload"; else echo "FAIL: navigationPreload missing"; FAILS=$((FAILS+1)); fi
if ! grep -q "display_override" public/manifest.json; then echo "PASS: manifest display_override removed"; else echo "FAIL: display_override still present"; FAILS=$((FAILS+1)); fi
if grep -q "pwa-boot-watchdog" src/app/layout.tsx; then echo "PASS: boot watchdog inline in layout"; else echo "FAIL: watchdog missing"; FAILS=$((FAILS+1)); fi
if grep -q "__APP_BOOTED__" src/components/ServiceWorkerRegistrar.tsx; then echo "PASS: hydration boot marker set"; else echo "FAIL: boot marker missing"; FAILS=$((FAILS+1)); fi
[ "$FAILS" = "0" ] || { echo "RAW CHECKS FAILED"; exit 1; }

echo "== PLAYWRIGHT BOOT SCENARIOS =="
node scripts/pwa-boot-check.mjs
BOOT=$?
echo "== PWA INSTALL REGRESSION (pwa-install-check) =="
node scripts/pwa-install-check.mjs
INST=$?

echo "== dev.log compile errors =="
grep -iE "error|failed" /tmp/dev-boot.log | grep -viE "DeprecationWarning|favicon|prisma|auth" | tail -8 || echo "(none)"
pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true

echo "== EXIT: boot=$BOOT install=$INST =="
[ "$BOOT" = "0" ] && [ "$INST" = "0" ] && echo "PWA BOOT VERIFY DONE — ALL PASS" || exit 1
