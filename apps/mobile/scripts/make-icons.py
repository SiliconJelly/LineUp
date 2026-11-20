"""
Draws LineUp's app icons and splash images from the same geometry as
src/components/brand.tsx (MARK in LineUpMark). Run from the project root:

    python3 scripts/make-icons.py

Needs Pillow. Writes into assets/images/.
"""
import math
from PIL import Image, ImageDraw, ImageFilter

BLACK = (11, 13, 12)
CHALK = (244, 246, 239)
VOLT = (198, 244, 50)
VOLT_TOP = (226, 255, 107)
VOLT_DEEP = (168, 224, 31)
SS = 4  # supersampling for smooth edges

# Keep in step with MARK in src/components/brand.tsx.
BOX = (4, 2, 108, 90)
STEM = [(37.5, 6), (61.5, 6), (32, 88), (8, 88)]
FOOT = [(15.9, 66), (85.9, 66), (78, 88), (8, 88)]
RING = (99, 79, 7.5, 3.6)
HEX = 3.4


def mark(height, rgb=None):
    """The L and its ball, `height` px tall on a transparent canvas. Volt gradient unless `rgb` is given."""
    x0, y0, w, h = BOX
    k = height * SS / h
    W, H = int(w * k), int(h * k)
    shape = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(shape)
    to_px = lambda x, y: ((x - x0) * k, (y - y0) * k)
    d.polygon([to_px(*p) for p in STEM], fill=255)
    d.polygon([to_px(*p) for p in FOOT], fill=255)
    cx, cy, r, sw = RING
    (px, py), rr, half = to_px(cx, cy), r * k, sw * k / 2
    d.ellipse([px - rr - half, py - rr - half, px + rr + half, py + rr + half], fill=255)
    d.ellipse([px - rr + half, py - rr + half, px + rr - half, py + rr - half], fill=0)
    d.polygon([(px + HEX * k * math.cos(math.radians(30 + i * 60)), py + HEX * k * math.sin(math.radians(30 + i * 60))) for i in range(6)], fill=255)
    if rgb:
        paint = Image.new('RGBA', (W, H), rgb + (255,))
    else:
        paint = Image.new('RGBA', (W, H))
        px_ = paint.load()
        for y in range(H):
            t = y / (H - 1)
            row = tuple(int(VOLT_TOP[i] * (1 - t) + VOLT_DEEP[i] * t) for i in range(3)) + (255,)
            for x in range(W):
                px_[x, y] = row
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    out.paste(paint, (0, 0), shape)
    return out.resize((W // SS, H // SS), Image.LANCZOS)


def night(size, glow=True):
    """Black with a soft volt glow from below, like the brand's app icon."""
    img = Image.new('RGBA', (size, size), BLACK + (255,))
    if glow:
        g = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        r = size * 0.5
        ImageDraw.Draw(g).ellipse([size * 0.5 - r, size * 0.78 - r * 0.6, size * 0.5 + r, size * 0.78 + r * 0.6], fill=VOLT + (40,))
        g = g.filter(ImageFilter.GaussianBlur(size * 0.14))
        img = Image.alpha_composite(img, g)
    return img


def centred(base, m, nudge=0.0):
    out = base.copy()
    out.paste(m, ((base.width - m.width) // 2 + int(base.width * nudge), (base.height - m.height) // 2), m)
    return out


def feature_graphic(path):
    """Google Play's 1024 by 500 feature graphic: the mark, the name and the tagline on black."""
    from PIL import ImageFont
    W, H = 1024, 500
    img = Image.new('RGBA', (W, H), BLACK + (255,))
    g = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(g).ellipse([-120, 180, 520, 760], fill=VOLT + (52,))
    ImageDraw.Draw(g).ellipse([620, -260, 1240, 260], fill=(29, 78, 216, 70))
    img = Image.alpha_composite(img, g.filter(ImageFilter.GaussianBlur(90)))
    m = mark(250)
    img.paste(m, (110, (H - m.height) // 2), m)
    fonts = 'node_modules/@expo-google-fonts/'
    name = ImageFont.truetype(fonts + 'anek-bangla/600SemiBold/AnekBangla_600SemiBold.ttf', 132)
    tag = ImageFont.truetype(fonts + 'big-shoulders-display/BigShouldersDisplay_800ExtraBold.ttf', 58)
    d = ImageDraw.Draw(img)
    d.text((440, 128), 'LineUp', font=name, fill=CHALK + (255,))
    d.text((446, 300), 'Sip. Scan. Go.', font=tag, fill=VOLT + (255,))
    img.convert('RGB').save(path)


if __name__ == '__main__':
    out = 'assets/images/'
    # iOS and the store listing: no transparency allowed.
    centred(night(1024), mark(430)).convert('RGB').save(out + 'icon.png')
    # Android adaptive icon: the mark inside the 66% safe zone, background separate.
    centred(Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)), mark(330)).save(out + 'android-icon-foreground.png')
    night(1024).convert('RGB').save(out + 'android-icon-background.png')
    centred(Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)), mark(330, (255, 255, 255))).save(out + 'android-icon-monochrome.png')
    # Splash: the mark alone. app.json sizes it to match the launch animation.
    centred(Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)), mark(760)).save(out + 'splash-icon.png')
    # Light-mode splash: the black mark on chalk, like the white app icon.
    centred(Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)), mark(760, BLACK)).save(out + 'splash-icon-light.png')
    centred(Image.new('RGBA', (48, 48), BLACK + (255,)), mark(22)).save(out + 'favicon.png')
    # Store listing art.
    import os
    os.makedirs('assets/store', exist_ok=True)
    feature_graphic('assets/store/feature-graphic.png')
    print('Icons written to', out, 'and assets/store/')
