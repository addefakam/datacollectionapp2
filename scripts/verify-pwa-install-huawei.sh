#!/bin/bash
# E2E verify: PWA install on Huawei HarmonyOS
# User bug: "install app is came but not installed on huawei harmonyOS"
# Fix: device-aware InstallPrompt — manual add-to-home-screen guide for
# Huawei/HarmonyOS/iOS/Firefox + fallback dialog when prompt() fails,
# hardened manifest (id, display_override), appleWebApp meta, SW cache v3.
cd /home/z/my-project

pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1

mkdir -p /home/z/my-project/download/pwa-install

echo "== START DEV SERVER =="
npm run dev > /tmp/dev-pwa-install.log 2>&1 &
DEV_PID=$!
code=000
for i in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -25 /tmp/dev-pwa-install.log; kill $DEV_PID 2>/dev/null; exit 1; }

echo "== MANIFEST RAW CHECK =="
curl -s http://localhost:3000/manifest.json | python3 -c "import json,sys; m=json.load(sys.stdin); print('  id:', m.get('id')); print('  display_override:', m.get('display_override')); print('  icons:', len(m.get('icons', [])))"

echo "== PLAYWRIGHT PWA INSTALL CHECKS =="
node scripts/pwa-install-check.mjs
RESULT=$?

echo "== CLEANUP =="
pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
kill $DEV_PID 2>/dev/null || true
ls -la /home/z/my-project/download/pwa-install/
exit $RESULT
