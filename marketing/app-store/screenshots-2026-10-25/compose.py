# Composes App Store listing screenshots: brand headline over a device-framed
# phone screenshot, on the app's night-felt canvas. 1290x2796 (6.7"/6.9" slot).
#
#   python3 -I compose.py <config.json> <shots_dir> <out_dir>
#
# config: [{"shot": "x.png", "out": "01-x.png", "overline": "AI CHIP COUNT",
#           "lines": [[["Count your stack", false]], [["in ", false], ["one photo.", true]]]}]
import json, sys, os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = sys.argv[4] if len(sys.argv) > 4 else '.'
W, H = 1290, 2796
CANVAS = (11, 14, 12)
TEXT = (242, 241, 234)
LIME = (212, 232, 21)
AMBER = (232, 164, 74)
BEZEL = (26, 33, 28)

serif = ImageFont.truetype(f'{FONTS}/InstrumentSerif_400Regular.ttf', 132)
serif_i = ImageFont.truetype(f'{FONTS}/InstrumentSerif_400Regular_Italic.ttf', 132)
mono = ImageFont.truetype(f'{FONTS}/GeistMono_500Medium.ttf', 34)


def glow(size, center, radius, rgb, alpha):
    layer = Image.new('RGBA', size, rgb + (0,))
    d = ImageDraw.Draw(layer)
    cx, cy = center
    rx, ry = radius
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=rgb + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(max(rx, ry) * 0.45))


def rounded_mask(size, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255)
    return m


def draw_spaced(d, xy, text, font, fill, spacing):
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=font, fill=fill)
        x += d.textlength(ch, font=font) + spacing


def status_bar(shot):
    """Draws a clean 9:41 / full-signal / full-battery status bar on a 1170-wide
    iPhone 13 Pro capture taken with the app's status bar hidden."""
    d = ImageDraw.Draw(shot, 'RGBA')
    sf = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', 51)
    try:
        sf.set_variation_by_name('Semibold')
    except Exception:
        pass
    white = (255, 255, 255, 255)
    tw = d.textlength('9:41', font=sf)
    d.text((191 - tw / 2, 96), '9:41', font=sf, fill=white, anchor='ls')
    # Signal: four bars, bottom-aligned.
    x, base = 858, 94
    for i, h in enumerate((12, 18, 24, 31)):
        d.rounded_rectangle([x + i * 13.5, base - h, x + i * 13.5 + 9, base], 2.5, fill=white)
    # Wi-Fi: three arcs and a dot, centred at the bottom point.
    cx, cy = 941, 95
    for r, w in ((32, 6), (21, 6), (10, 0)):
        if w:
            d.arc([cx - r, cy - r, cx + r, cy + r], 225, 315, fill=white, width=w)
        else:
            d.pieslice([cx - r, cy - r, cx + r, cy + r], 225, 315, fill=white)
    # Battery: outline at 35%, full fill, cap.
    bx, by = 975, 61
    d.rounded_rectangle([bx, by, bx + 76, by + 36], 11, outline=(255, 255, 255, 95), width=3)
    d.rounded_rectangle([bx + 6, by + 6, bx + 70, by + 30], 6, fill=white)
    d.rounded_rectangle([bx + 79, by + 12, bx + 84, by + 24], 2, fill=(255, 255, 255, 110))
    return shot


def compose(item, shots, out_dir):
    img = Image.new('RGBA', (W, H), CANVAS + (255,))
    img.alpha_composite(glow((W, H), (260, 120), (700, 520), AMBER, 70))
    img.alpha_composite(glow((W, H), (W // 2, 1650), (620, 900), LIME, 26))
    d = ImageDraw.Draw(img)

    # Overline, letter-spaced mono caps.
    over = item['overline'].upper()
    spacing = 5
    ow = sum(d.textlength(c, font=mono) + spacing for c in over) - spacing
    draw_spaced(d, ((W - ow) / 2, 150), over, mono, LIME, spacing)

    # Headline, centred lines of roman + italic runs.
    y = 214
    for line in item['lines']:
        runs = [(t, serif_i if it else serif, LIME if it else TEXT) for t, it in line]
        lw = sum(d.textlength(t, font=f) for t, f, _ in runs)
        x = (W - lw) / 2
        for t, f, c in runs:
            d.text((x, y), t, font=f, fill=c)
            x += d.textlength(t, font=f)
        y += 138

    # Device: screenshot in a rounded bezel with a soft shadow.
    shot = Image.open(os.path.join(shots, item['shot'])).convert('RGB')
    if item.get('statusbar', True):
        shot = status_bar(shot)
    sw = 900
    sh = round(shot.height * sw / shot.width)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    bez = 20
    dw, dh = sw + bez * 2, sh + bez * 2
    dx = (W - dw) // 2
    dy = max(y + 46, H - dh - 60)
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([dx, dy + 30, dx + dw, dy + dh + 30], 150, fill=(0, 0, 0, 190))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(40)))
    frame = Image.new('RGBA', (dw, dh), BEZEL + (255,))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle([0, 0, dw - 1, dh - 1], 150, outline=(255, 255, 255, 40), width=3)
    frame.paste(shot, (bez, bez), rounded_mask((sw, sh), 128))
    img.paste(frame, (dx, dy), rounded_mask((dw, dh), 150))

    img.convert('RGB').save(os.path.join(out_dir, item['out']), 'PNG')
    return dy, dh


if __name__ == '__main__':
    cfg = json.load(open(sys.argv[1]))
    os.makedirs(sys.argv[3], exist_ok=True)
    for item in cfg:
        dy, dh = compose(item, sys.argv[2], sys.argv[3])
        print(item['out'], 'device top', dy, 'bottom', dy + dh)
