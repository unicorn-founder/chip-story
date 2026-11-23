# Composes the App Store listing screenshots in the Poker Creator look: a
# letter-spaced overline and a two-line headline (Schibsted Grotesk, one run in
# the violet accent) over an iPhone-framed capture, on the app's dark canvas
# with violet glows. Captures are iPhone 17 Pro Max simulator screenshots
# (1320x2868) taken with the status bar hidden; a 9:41 status bar and the
# Dynamic Island are drawn on.
#
#   python3 -I compose.py <listing.json> <raw_dir> <out_root> <fonts_dir>
#
# Writes <out_root>/listing-6.9in (1320x2868), listing-6.5in (1284x2778) and
# listing-6.3in (1206x2622).
# listing.json: [{"shot": "01-x.png", "out": "01-x.png", "overline": "AI HAND REELS",
#                 "lines": [[["Film the hand.", false]], [["AI makes the reel.", true]]]}]
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

CANVAS = (12, 12, 22)        # design.ts dark canvas
TEXT = (243, 243, 250)
ACCENT = (160, 140, 255)     # accentInk, dark
VIOLET = (106, 75, 240)      # accent
GLOW = (124, 92, 255)
BEZEL = (24, 24, 34)
SIZES = {'listing-6.9in': (1320, 2868), 'listing-6.5in': (1284, 2778), 'listing-6.3in': (1206, 2622)}
SRC_W = 1320                 # capture width; status bar geometry below is in its pixels


def fonts(d, s):
    return (ImageFont.truetype(f'{d}/SchibstedGrotesk_700Bold.ttf', round(118 * s)),
            ImageFont.truetype(f'{d}/GeistMono_500Medium.ttf', round(34 * s)))


def glow(size, center, radius, rgb, alpha):
    layer = Image.new('RGBA', size, rgb + (0,))
    cx, cy = center
    rx, ry = radius
    ImageDraw.Draw(layer).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=rgb + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(max(rx, ry) * 0.5))


def rounded_mask(size, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255)
    return m


def spaced_width(d, text, font, spacing):
    return sum(d.textlength(c, font=font) for c in text) + spacing * (len(text) - 1)


def draw_spaced(d, xy, text, font, fill, spacing):
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=font, fill=fill)
        x += d.textlength(ch, font=font) + spacing


def status_bar(shot):
    """9:41, full signal, Wi-Fi and battery in black (the captures are light mode),
    and the Dynamic Island, on a 1320-wide capture."""
    d = ImageDraw.Draw(shot, 'RGBA')
    sf = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', 52)
    try:
        sf.set_variation_by_name('Semibold')
    except Exception:
        pass
    ink = (0, 0, 0, 255)
    d.text((250, 97), '9:41', font=sf, fill=ink, anchor='mm')
    # Signal: four bars, bottom-aligned.
    x, base = 968, 113
    for i, h in enumerate((13, 19, 26, 33)):
        d.rounded_rectangle([x + i * 14, base - h, x + i * 14 + 9, base], 3, fill=ink)
    # Wi-Fi: two arcs and a wedge from the bottom point.
    cx, cy = 1068, 115
    for r in (36, 24):
        d.arc([cx - r, cy - r, cx + r, cy + r], 225, 315, fill=ink, width=7)
    d.pieslice([cx - 12, cy - 12, cx + 12, cy + 12], 225, 315, fill=ink)
    # Battery: outline, full fill, cap.
    bx, by = 1112, 79
    d.rounded_rectangle([bx, by, bx + 80, by + 38], 12, outline=(0, 0, 0, 110), width=3)
    d.rounded_rectangle([bx + 6, by + 6, bx + 74, by + 32], 7, fill=ink)
    d.rounded_rectangle([bx + 84, by + 13, bx + 89, by + 25], 2, fill=(0, 0, 0, 120))
    # Dynamic Island.
    d.rounded_rectangle([472, 42, 848, 152], 55, fill=(0, 0, 0, 255))
    return shot


def compose(item, raw_dir, W, H, font_dir):
    s = W / SRC_W
    head, mono = fonts(font_dir, s)
    img = Image.new('RGBA', (W, H), CANVAS + (255,))
    img.alpha_composite(glow((W, H), (round(W * 0.18), round(180 * s)), (round(620 * s), round(420 * s)), VIOLET, 120))
    img.alpha_composite(glow((W, H), (W // 2, round(H * 0.62)), (round(640 * s), round(900 * s)), GLOW, 70))
    d = ImageDraw.Draw(img)

    over = item['overline'].upper()
    sp = round(7 * s)
    draw_spaced(d, ((W - spaced_width(d, over, mono, sp)) / 2, round(150 * s)), over, mono, ACCENT, sp)

    # Headline: centred lines of plain and accent runs, shrunk to fit the margins.
    max_w = W - round(140 * s)
    size = head.size
    while True:
        f = head.font_variant(size=size)
        widest = max(sum(d.textlength(t, font=f) for t, _ in line) for line in item['lines'])
        if widest <= max_w or size < 60:
            break
        size -= 2
    y = round(212 * s)
    lh = round(size * 1.12)
    for line in item['lines']:
        x = (W - sum(d.textlength(t, font=f) for t, _ in line)) / 2
        for t, accent in line:
            d.text((x, y), t, font=f, fill=ACCENT if accent else TEXT)
            x += d.textlength(t, font=f)
        y += lh

    # Device: the capture in a rounded bezel with a soft shadow, filling the rest.
    shot = status_bar(Image.open(os.path.join(raw_dir, item['shot'])).convert('RGBA'))
    bez = round(20 * s)
    top = y + round(110 * s)
    dh = H - round(48 * s) - top
    sh = dh - 2 * bez
    sw = round(sh * shot.width / shot.height)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    dw = sw + 2 * bez
    dx = (W - dw) // 2
    r_screen = round(sw * 186 / SRC_W)
    r_out = r_screen + bez
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([dx, top + round(36 * s), dx + dw, top + dh + round(36 * s)], r_out, fill=(0, 0, 0, 200))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(round(46 * s))))
    frame = Image.new('RGBA', (dw, dh), BEZEL + (255,))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle([0, 0, dw - 1, dh - 1], r_out, outline=(255, 255, 255, 46), width=max(2, round(3 * s)))
    frame.paste(shot, (bez, bez), rounded_mask((sw, sh), r_screen))
    img.paste(frame, (dx, top), rounded_mask((dw, dh), r_out))
    return img.convert('RGB'), (dx, top, dw, dh, size)


if __name__ == '__main__':
    cfg = json.load(open(sys.argv[1]))
    raw_dir, out_root, font_dir = sys.argv[2], sys.argv[3], sys.argv[4]
    for folder, (W, H) in SIZES.items():
        out = os.path.join(out_root, folder)
        os.makedirs(out, exist_ok=True)
        for item in cfg:
            img, (dx, top, dw, dh, size) = compose(item, raw_dir, W, H, font_dir)
            img.save(os.path.join(out, item['out']), 'PNG')
            print(folder, item['out'], f'{W}x{H}', 'headline', size, 'device', dw, 'x', dh, 'at', top)
