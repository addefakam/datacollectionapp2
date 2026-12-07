"""WCAG contrast check for the Analytics hero banner fix."""
import math

def oklch_to_srgb(L, C, H):
    """Oklch -> linear sRGB -> gamma sRGB."""
    hr = math.radians(H)
    a, b = C * math.cos(hr), C * math.sin(hr)
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l, m, s = l_**3, m_**3, s_**3
    r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    def gamma(c):
        c = max(0.0, min(1.0, c))
        return c / 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055
    return tuple(round(gamma(c) * 255) for c in (r, g, bl))

def hex2rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def rel_lum(rgb):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (lin(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def contrast(fg, bg):
    l1, l2 = rel_lum(fg), rel_lum(bg)
    lo, hi = min(l1, l2), max(l1, l2)
    return (hi + 0.05) / (lo + 0.05)

def blend(fg_rgb, alpha, bg_rgb):
    return tuple(round(alpha * f + (1 - alpha) * b) for f, b in zip(fg_rgb, bg_rgb))

# Hero background candidates
grad_start = oklch_to_srgb(0.52, 0.125, 170)   # .bg-brand-gradient start (lighter end = worst case)
grad_end   = oklch_to_srgb(0.46, 0.1, 197)     # .bg-brand-gradient end
print('bg-brand-gradient start rgb:', grad_start, '#%02x%02x%02x' % grad_start)
print('bg-brand-gradient end   rgb:', grad_end,   '#%02x%02x%02x' % grad_end)

# Deeper candidate: emerald-800 -> teal-950 style custom hero
deep_start = oklch_to_srgb(0.42, 0.09, 175)
deep_end   = oklch_to_srgb(0.34, 0.07, 195)
print('deep start rgb:', deep_start, '#%02x%02x%02x' % deep_start)
print('deep end   rgb:', deep_end,   '#%02x%02x%02x' % deep_end)

white = (255, 255, 255)
teal_50   = hex2rgb('#f0fdfa')
teal_100  = hex2rgb('#ccf1ea' if False else '#d0f1ea')  # tailwind teal-100 ~ #ccfbf1
teal_100  = hex2rgb('#ccfbf1')
teal_200  = hex2rgb('#99f6e4')

cases = [
    ('white', white),
    ('teal-50', teal_50),
    ('teal-100', teal_100),
    ('teal-100 @ .85 on bg', blend(teal_100, 0.85, grad_start)),
    ('teal-100 @ .70 on bg', blend(teal_100, 0.70, grad_start)),
    ('teal-200 @ .95 on bg', blend(teal_200, 0.95, grad_start)),
]

bgs = [('brand-grad light end', grad_start), ('brand-grad dark end', grad_end),
       ('deep light end', deep_start), ('deep dark end', deep_end)]

print('\n=== contrast ratios (fg vs bg) ===')
for bgname, bg in bgs:
    print(f'-- {bgname} {"#%02x%02x%02x" % bg}')
    for name, fg in cases:
        print(f'   {name:24s} {contrast(fg, bg):5.2f}:1')
