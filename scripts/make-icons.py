"""
Draws Turfy's app icons and splash image from the same ball geometry as
src/components/brand.tsx (BallMark). Run from the project root:

    python3 scripts/make-icons.py

Needs Pillow. Writes into assets/images/.
"""
import math
from PIL import Image, ImageDraw, ImageFilter

NIGHT = (10, 13, 28)
NIGHT_TOP = (52, 36, 140)
CHALK = (245, 246, 255)
FLOOD = (190, 175, 255)
CENTRE_R, OUTER_D, OUTER_R = 0.30, 0.86, 0.30
SS = 4  # supersampling for smooth edges


def pentagon(cx, cy, r, start):
    return [(cx + r * math.cos(math.radians(start + i * 72)), cy + r * math.sin(math.radians(start + i * 72))) for i in range(5)]


def ball(size, ball_rgba=CHALK + (255,), panel_rgba=NIGHT + (255,), knockout=False):
    """A ball of diameter `size` on a transparent square. With knockout, panels are cut out instead of painted."""
    S = size * SS
    R = S / 2 * 0.98
    c = S / 2
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    disc = Image.new('L', (S, S), 0)
    ImageDraw.Draw(disc).ellipse([c - R, c - R, c + R, c + R], fill=255)
    panels = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(panels)
    to_px = lambda x, y: (c + x * R, c + y * R)
    for k in range(5):
        a = -90 + k * 72
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        d.line([to_px((CENTRE_R - 0.06) * ca, (CENTRE_R - 0.06) * sa), to_px((OUTER_D - OUTER_R + 0.06) * ca, (OUTER_D - OUTER_R + 0.06) * sa)], fill=255, width=int(0.06 * R))
        d.polygon([to_px(x, y) for x, y in pentagon(OUTER_D * ca, OUTER_D * sa, OUTER_R, a + 180)], fill=255)
    d.polygon([to_px(x, y) for x, y in pentagon(0, 0, CENTRE_R, -90)], fill=255)
    panels = Image.composite(panels, Image.new('L', (S, S), 0), disc)
    img.paste(Image.new('RGBA', (S, S), ball_rgba), (0, 0), disc)
    if knockout:
        img.putalpha(Image.composite(Image.new('L', (S, S), 0), img.getchannel('A'), panels))
    else:
        img.paste(Image.new('RGBA', (S, S), panel_rgba), (0, 0), panels)
    return img.resize((size, size), Image.LANCZOS)


def night(size, glow=True):
    """Indigo night: a vertical gradient from violet with a soft light from the top corner."""
    img = Image.new('RGB', (size, size), NIGHT)
    px = img.load()
    for y in range(size):
        t = y / (size - 1)
        row = tuple(int(NIGHT_TOP[i] * (1 - t) + NIGHT[i] * t) for i in range(3))
        for x in range(size):
            px[x, y] = row
    if glow:
        g = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        r = size * 0.55
        ImageDraw.Draw(g).ellipse([size * 0.62 - r, -r * 0.9, size * 0.62 + r, r * 0.9], fill=FLOOD + (46,))
        g = g.filter(ImageFilter.GaussianBlur(size * 0.12))
        img = Image.alpha_composite(img.convert('RGBA'), g).convert('RGB')
    return img


def centred(base, mark):
    out = base.copy()
    out.paste(mark, ((base.width - mark.width) // 2, (base.height - mark.height) // 2), mark)
    return out


if __name__ == '__main__':
    out = 'assets/images/'
    # iOS and the store listing: no transparency allowed.
    centred(night(1024), ball(560)).convert('RGB').save(out + 'icon.png')
    # Android adaptive icon: the ball inside the 66% safe zone, background separate.
    centred(Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)), ball(500)).save(out + 'android-icon-foreground.png')
    night(1024).save(out + 'android-icon-background.png')
    centred(Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)), ball(500, (255, 255, 255, 255), knockout=True)).save(out + 'android-icon-monochrome.png')
    # Splash: the ball alone. app.json sizes it to match the launch animation.
    ball(1024).save(out + 'splash-icon.png')
    # Light-mode splash: the same ball in ink on chalk paper, matching the in-app light theme.
    ball(1024, NIGHT + (255,), CHALK + (255,)).save(out + 'splash-icon-light.png')
    centred(Image.new('RGBA', (48, 48), NIGHT + (255,)), ball(40)).save(out + 'favicon.png')
    print('Icons written to', out)
