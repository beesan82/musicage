#!/usr/bin/env python3
"""Generate the MUSICAGE app icon (design B: turntable on a light ground)
and the launch screen's wordmark.

Both are drawn programmatically at build time (see the "Generate the app
icon" step in codemagic.yaml and .github/workflows/ios-testflight.yml) because
binary assets cannot be carried through the GitHub connector snapshot flow.
The splash is drawn here, not in a script of its own, so that the same step
makes it: app.json names it, and `expo prebuild` needs the file.

The icon's design was chosen by the owner on 2026-11-05 from six rendered
candidates: a vinyl record with a red label and a tonearm on a warm cream
ground, echoing the product concept of a lyric object placed beside a record.

Requires Pillow. Outputs (neither is committed):
- assets/icon.png, 1024x1024, RGB (no alpha).
- assets/splash.png, 1290x1290, RGBA. The ground is transparent: its colour is
  `splash.backgroundColor` in app.json, the stage's own (DEFAULT_PALETTE).
"""
import math
import os

from PIL import Image, ImageDraw, ImageFont

S = 2  # supersampling factor
W = 1024 * S
ASSETS = os.path.join(os.path.dirname(__file__), "..", "assets")
OUT = os.path.join(ASSETS, "icon.png")

SPLASH_OUT = os.path.join(ASSETS, "splash.png")
SPLASH_FONT = os.path.join(ASSETS, "fonts", "ZenKakuGothicNew-Bold.ttf")
# As wide as the widest iPhone in px; square, so it is fitted by its width.
SPLASH_W = 1290
SPLASH_WORD = "MUSICAGE"
# The stage's wordmark (src/app/MusicageApp.tsx): DEFAULT_PALETTE.ink at 0.85,
# 13pt with 5pt of letter-spacing.
SPLASH_INK = (242, 239, 230, 217)
SPLASH_FONT_PX = 72
SPLASH_TRACKING_PX = SPLASH_FONT_PX * 5 / 13


def draw_icon() -> None:
    img = Image.new("RGB", (W, W), (238, 232, 218))
    d = ImageDraw.Draw(img, "RGBA")

    # Platter shadow
    d.ellipse([96 * S, 150 * S, 856 * S, 910 * S], fill=(0, 0, 0, 46))

    # Record disc and grooves
    cx, cy, R = 476 * S, 530 * S, 372 * S
    d.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(18, 17, 16, 255))
    r = 150 * S
    while r < R - 8 * S:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(70, 66, 60, 255), width=2 * S)
        r += 13 * S

    # Label and spindle
    lr = 128 * S
    d.ellipse([cx - lr, cy - lr, cx + lr, cy + lr], fill=(176, 44, 36, 255))
    d.ellipse([cx - 15 * S, cy - 15 * S, cx + 15 * S, cy + 15 * S], fill=(238, 232, 218, 255))

    # Tonearm: pivot at top right, arm down to the record, red headshell
    px, py = 838 * S, 196 * S
    d.ellipse([px - 58 * S, py - 58 * S, px + 58 * S, py + 58 * S], fill=(40, 38, 35, 255))
    d.ellipse([px - 58 * S, py - 58 * S, px + 58 * S, py + 58 * S], outline=(120, 112, 100, 255), width=3 * S)
    tipx, tipy = 636 * S, 452 * S
    d.line([px, py, tipx, tipy], fill=(40, 38, 35, 255), width=17 * S)
    ang = math.atan2(tipy - py, tipx - px)
    hx, hy = tipx + 64 * S * math.cos(ang), tipy + 64 * S * math.sin(ang)
    d.line([tipx, tipy, hx, hy], fill=(176, 44, 36, 255), width=30 * S)

    img = img.resize((1024, 1024), Image.LANCZOS)
    save(img, OUT)


def draw_splash() -> None:
    # The ink's own colour everywhere, at alpha 0: no dark fringe when scaled.
    img = Image.new("RGBA", (SPLASH_W, SPLASH_W), SPLASH_INK[:3] + (0,))
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(SPLASH_FONT, SPLASH_FONT_PX)

    # Letter by letter: Pillow has no letter-spacing. None after the last one.
    advances = [font.getlength(ch) for ch in SPLASH_WORD]
    width = sum(advances) + SPLASH_TRACKING_PX * (len(SPLASH_WORD) - 1)
    _, top, _, bottom = font.getbbox(SPLASH_WORD, anchor="ls")
    x = (SPLASH_W - width) / 2
    baseline = SPLASH_W / 2 - (top + bottom) / 2
    for ch, advance in zip(SPLASH_WORD, advances):
        d.text((x, baseline), ch, font=font, fill=SPLASH_INK, anchor="ls")
        x += advance + SPLASH_TRACKING_PX

    save(img, SPLASH_OUT)


def save(img: Image.Image, path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    print(f"wrote {path} ({img.size[0]}x{img.size[1]}, mode {img.mode})")


def main() -> None:
    draw_icon()
    draw_splash()


if __name__ == "__main__":
    main()
