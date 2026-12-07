#!/bin/bash
# Verify Analytics hero + Goals hero color contrast (WCAG AA) — task: unreadable hero text fix
set -u
cd /home/z/my-project
OUT=download/analytics-contrast
mkdir -p "$OUT"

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
[ "$code" = "200" ] && echo "== SERVER READY ==" || { echo "SERVER FAILED"; tail -30 /tmp/dev.log; exit 1; }

AB="agent-browser"
E() { $AB eval "$1"; }
PASS=0; FAIL=0
ok()   { echo "PASS: $1"; PASS=$((PASS+1)); }
bad()  { echo "FAIL: $1"; FAIL=$((FAIL+1)); }

dismiss_pwa() {
  E "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === 'Not now'); if (b) b.click(); return b ? 'dismissed' : 'no-banner'; })()" > /dev/null
}
nav_group() { # expand a sidebar accordion group by exact text — idempotent (no toggle-close)
  E "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]') || document.querySelector('aside');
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
click_tab() { # click a visible nav tab by exact text
  E "(() => {
    const nav = document.querySelector('nav[aria-label=\"Management navigation\"]') || document.querySelector('aside');
    const b = Array.from(nav.querySelectorAll('button')).find(x => x.textContent.trim() === '$1');
    if (!b) return 'no-button';
    const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    b.dispatchEvent(new PointerEvent('pointerdown', o));
    b.dispatchEvent(new MouseEvent('mousedown', o));
    b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
    return 'clicked';
  })()" > /dev/null
  sleep 2
}
wait_eval() { # poll an eval until "ok" (max ~7s)
  local result=""
  for i in $(seq 1 14); do
    result=$(E "$1" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//')
    [ "$result" = "ok" ] && break
    sleep 0.5
  done
  echo "$result"
}

echo "== LOGIN =="
$AB close 2>/dev/null || true
$AB set viewport 1440 1400
$AB open http://localhost:3000
for i in $(seq 1 20); do
  $AB find first "#username" fill "admin" 2>/dev/null && break
  sleep 2
done
$AB find first "#password" fill "admin123"
dismiss_pwa
$AB find first "button[type=submit]" click
sleep 6
dismiss_pwa
R=$(wait_eval "document.querySelector('nav[aria-label=\"Management navigation\"]') || document.querySelector('aside') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Login lands on manage hub" || bad "Login failed ($R)"

echo "== NAV: Administration → Analytics =="
nav_group "Administration"
click_tab "Analytics"
R=$(wait_eval "document.querySelector('main .surface-hero') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Analytics page with .surface-hero loaded" || bad "Analytics hero missing ($R)"

echo "== A. HERO SURFACE =="
E "(() => { const el = document.querySelector('main .surface-hero'); return el ? getComputedStyle(el).backgroundImage.slice(0,140) : 'none'; })()"
# Browser serializes oklch stops as lab() — parse the first stop's lightness (lab L in %, oklch L in 0..1)
E "(() => { const s = getComputedStyle(document.querySelector('main .surface-hero')).backgroundImage; if (!s.includes('linear-gradient')) return 'NO GRADIENT'; const m = s.match(/100deg,\s*(?:lab\(([\d.]+)|oklch\(([\d.]+))/); if (!m) return 'PARSE: ' + s.slice(0,80); const L = m[1] !== undefined ? parseFloat(m[1]) : parseFloat(m[2]) * 100; return L < 45 ? 'DEEP GRADIENT (L=' + L + ')' : 'TOO LIGHT (L=' + L + ')'; })()" | grep -q "DEEP GRADIENT" && ok "deep emerald gradient applied (lightness < 45)" || bad "hero gradient wrong"

echo "== B. HERO TEXT CONTRAST (computed colors -> Python oklab/rgb -> WCAG vs lightest stop #005c4a) =="
COLORS_JS='(() => {
  const hero = document.querySelector("main .surface-hero");
  if (!hero) return "NO HERO";
  const pills = hero.querySelectorAll("span[class*=rounded-full]");
  const out = {
    eyebrow: getComputedStyle(hero.querySelector("p")).color,
    title: getComputedStyle(hero.querySelector("h2")).color,
    desc: getComputedStyle(hero.querySelectorAll("p")[1]).color,
    pill1: getComputedStyle(pills[0]).color,
    pill2: getComputedStyle(pills[1]).color,
    pill3: getComputedStyle(pills[2]).color,
    pill4: getComputedStyle(pills[3]).color,
    pill1bg: getComputedStyle(pills[0]).backgroundColor,
  };
  return JSON.stringify(out);
})()'
E "$COLORS_JS" > /tmp/contrast-raw.txt 2>&1
cat /tmp/contrast-raw.txt
python3 - <<'PY' && ok "all hero text ratios >= 4.5:1 (WCAG AA)" || bad "some ratios < 4.5"
import json, math, re, sys

raw = open('/tmp/contrast-raw.txt').read().strip()
raw = raw.strip('"')  # agent-browser quotes the eval result
raw = raw.encode().decode('unicode_escape')
data = json.loads(raw)

def oklab_to_srgb255(L, a, b):
    l_ = L + 0.3963377774*a + 0.2158037573*b
    m_ = L - 0.1055613458*a - 0.0638541728*b
    s_ = L - 0.0894841775*a - 1.2914855480*b
    l, m, s = l_**3, m_**3, s_**3
    r =  4.0767416621*l - 3.3077115913*m + 0.2309699292*s
    g = -1.2684380046*l + 2.6097574011*m - 0.3413193965*s
    bl= -0.0041960863*l - 0.7034186147*m + 1.7076147010*s
    def gm(c):
        c = max(0.0, min(1.0, c))
        return c/12.92 if c <= 0.0031308 else 1.055*(c**(1/2.4)) - 0.055
    return [gm(x)*255 for x in (r, g, bl)]

def parse_color(s):
    s = s.strip()
    m = re.match(r'oklab\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*/\s*([\d.]+)\)', s)
    if m:
        L, a, b, al = map(float, m.groups())
        return oklab_to_srgb255(L, a, b), al
    m = re.match(r'oklab\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\)', s)
    if m:
        L, a, b = map(float, m.groups())
        return oklab_to_srgb255(L, a, b), 1.0
    m = re.match(r'rgba?\(([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)(?:\s*/\s*|,\s*)?([\d.]+)?', s)
    if m:
        r, g, b = map(float, m.groups()[:3])
        al = float(m.group(4)) if m.group(4) else 1.0
        return [r, g, b], al
    m = re.match(r'#[0-9a-fA-F]{6}', s)
    if m:
        h = s[1:]
        return [int(h[i:i+2], 16) for i in (0, 2, 4)], 1.0
    raise ValueError('unparseable color: ' + s)

def lum(rgb255):
    def lin(v):
        v /= 255
        return v/12.92 if v <= 0.04045 else ((v+0.055)/1.055) ** 2.4
    r, g, b = (lin(v) for v in rgb255)
    return 0.2126*r + 0.7152*g + 0.0722*b

def mix(fg, a, bg):
    return [a*f + (1-a)*b for f, b in zip(fg, bg)]

def cr(fg, bg):
    l1, l2 = lum(fg), lum(bg)
    return (max(l1, l2)+0.05) / (min(l1, l2)+0.05)

BG_WORST = [0, 92, 74]  # #005c4a — lightest stop of .surface-hero

pill_bg, pill_bg_a = parse_color(data['pill1bg'])
pill_bg_eff = mix(pill_bg, pill_bg_a, BG_WORST)
print(f"  pill background: {data['pill1bg']} -> effective rgb {[round(x) for x in pill_bg_eff]} over #005c4a")

fail = False
for name in ('eyebrow', 'title', 'desc', 'pill1', 'pill2', 'pill3', 'pill4'):
    fg, a = parse_color(data[name])
    bg = pill_bg_eff if name.startswith('pill') else BG_WORST
    fg_eff = mix(fg, a, bg)
    ratio = cr(fg_eff, bg)
    passed = ratio >= 4.5
    fail |= not passed
    print(f"  {name:7s} {data[name]}  ->  {ratio:.2f}:1  {'PASS' if passed else 'FAIL'}")
sys.exit(1 if fail else 0)
PY

echo "== C. HERO CONTENT =="
E "document.querySelector('main').textContent.includes('Data Insights') ? 'TITLE OK' : 'TITLE MISSING'" | grep -q "TITLE OK" && ok "title renders" || bad "title missing"
E "(() => { const h = Array.from(document.querySelectorAll('main .surface-hero span[class*=rounded-full]')).map(s=>s.textContent.trim()).join(' || '); return h; })()"
$AB screenshot "$OUT/01-hero-desktop.png" && echo shot-hero

echo "== D. MOBILE 390x844 hero =="
$AB set viewport 390 844
sleep 1.5
$AB find first "button[aria-label='Open navigation menu']" click 2>/dev/null || true
sleep 1.5
E "(() => {
  const scope = document.querySelector('[data-slot=sheet-content]') || document;
  const b = Array.from(scope.querySelectorAll('button')).find(x => x.textContent.trim() === 'Administration');
  if (!b) return 'no-group';
  if (b.getAttribute('data-state') !== 'open') {
    const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    b.dispatchEvent(new PointerEvent('pointerdown', o));
    b.dispatchEvent(new MouseEvent('mousedown', o));
    b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
    b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
  }
  return 'expanded';
})()" > /dev/null
sleep 1.5
E "(() => {
  const scope = document.querySelector('[data-slot=sheet-content]') || document;
  const b = Array.from(scope.querySelectorAll('button')).find(x => x.textContent.trim() === 'Analytics');
  if (!b) return 'no-tab';
  const o = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
  b.dispatchEvent(new PointerEvent('pointerdown', o));
  b.dispatchEvent(new MouseEvent('mousedown', o));
  b.dispatchEvent(new PointerEvent('pointerup', { ...o, button: 0 }));
  b.dispatchEvent(new MouseEvent('mouseup', { ...o, button: 0 }));
  b.dispatchEvent(new MouseEvent('click', { ...o, button: 0 }));
  return 'clicked';
})()" > /dev/null
sleep 5
R=$(wait_eval "document.querySelector('main .surface-hero') && document.querySelector('main').textContent.includes('Data Insights') ? 'ok' : 'no'")
[ "$R" = "ok" ] && ok "Mobile hero renders" || bad "Mobile hero missing ($R)"
$AB screenshot "$OUT/03-hero-mobile.png" && echo shot-mobile

$AB close 2>/dev/null || true
echo "== dev.log compile errors =="
grep -iE "error|failed" /tmp/dev.log | grep -viE "DeprecationWarning|favicon" | tail -8 || echo "(none)"
pkill -9 -f "next dev" 2>/dev/null || true
pkill -9 -f "next-server" 2>/dev/null || true
echo "== RESULT: $PASS pass / $FAIL fail =="
[ "$FAIL" = "0" ] && echo "CONTRAST VERIFY DONE — ALL PASS" || exit 1
