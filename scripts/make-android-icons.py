#!/usr/bin/env python3
"""Generate Android launcher mipmaps for the Dhibayyuu APK from public/icon-512.png.

Outputs (into android/res/):
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png       (legacy icon, 48..192px)
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_round.png (same art, launcher masks it)
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_fg.png    (adaptive foreground, 108dp canvas,
                                                                   art scaled to 62% so it sits inside
                                                                   the 66dp safe zone)
"""
from PIL import Image
import os

SRC = "/home/z/my-project/public/icon-512.png"
RES = "/home/z/my-project/android/res"

DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}

src = Image.open(SRC).convert("RGBA")

for d, scale in DENSITIES.items():
    out_dir = os.path.join(RES, "mipmap-" + d)
    os.makedirs(out_dir, exist_ok=True)

    # Legacy launcher icon: 48dp baseline
    legacy = src.resize((int(48 * scale), int(48 * scale)), Image.LANCZOS)
    legacy.save(os.path.join(out_dir, "ic_launcher.png"))
    legacy.save(os.path.join(out_dir, "ic_launcher_round.png"))

    # Adaptive foreground: 108dp canvas, art at 62% keeps it inside the safe zone
    canvas = int(108 * scale)
    art = int(canvas * 0.62)
    fg = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    icon = src.resize((art, art), Image.LANCZOS)
    off = (canvas - art) // 2
    fg.paste(icon, (off, off))
    fg.save(os.path.join(out_dir, "ic_launcher_fg.png"))

    print(f"{d}: legacy {legacy.size[0]}px, fg {canvas}px canvas / {art}px art")

print("mipmaps written to", RES)
