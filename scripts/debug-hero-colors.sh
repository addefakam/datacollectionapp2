#!/bin/bash
# Debug: dump raw computed color strings of the Analytics hero elements
set -u
cd /home/z/my-project
pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
sleep 1
npm run dev > /tmp/dev.log 2>&1 &
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] || { echo "SERVER FAILED"; exit 1; }

AB="agent-browser"
E() { $AB eval "$1"; }
$AB close 2>/dev/null || true
$AB set viewport 1440 1400
$AB open http://localhost:3000
sleep 4
$AB find first "#username" fill "admin"
$AB find first "#password" fill "admin123"
$AB find first "button[type=submit]" click
sleep 6
E "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === 'Not now'); if (b) b.click(); return 1; })()" > /dev/null
E "(() => {
  const nav = document.querySelector('nav[aria-label=\"Management navigation\"]') || document.querySelector('aside');
  const b = Array.from(nav.querySelectorAll('button')).find(x => x.textContent.trim() === 'Administration');
  if (b.getAttribute('data-state') !== 'open') {
    const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new MouseEvent('mousedown', o));
    b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 })); b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
  }
  return 1;
})()" > /dev/null
sleep 1.5
E "(() => {
  const nav = document.querySelector('nav[aria-label=\"Management navigation\"]') || document.querySelector('aside');
  const b = Array.from(nav.querySelectorAll('button')).find(x => x.textContent.trim() === 'Analytics');
  const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
  b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new MouseEvent('mousedown', o));
  b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 })); b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
  b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
  return 1;
})()" > /dev/null
sleep 5
E "(() => {
  const hero = document.querySelector('main .surface-hero');
  if (!hero) return 'NO HERO';
  const pills = hero.querySelectorAll('span[class*=rounded-full]');
  const out = {
    eyebrow: getComputedStyle(hero.querySelector('p')).color,
    title: getComputedStyle(hero.querySelector('h2')).color,
    desc: getComputedStyle(hero.querySelectorAll('p')[1]).color,
    pill1: getComputedStyle(pills[0]).color,
    pill1bg: getComputedStyle(pills[0]).backgroundColor,
    pill3: getComputedStyle(pills[2]).color,
    pill4: getComputedStyle(pills[3]).color,
  };
  return JSON.stringify(out);
})()"
$AB close 2>/dev/null || true
pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
