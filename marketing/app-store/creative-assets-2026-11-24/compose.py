# App Store creative assets for iOS 27's product page header and search results,
# in the Poker Creator look of the 2026-11-23 screenshots: dark canvas, violet
# glows, Schibsted Grotesk. A short line of text and a fan of three real reel
# frames (the hook, the flop with equity, a table replay) sit inside Apple's
# art safe area; blurred reel frames and glows fill the rest of the canvas.
#
#   python3 -I compose.py <reel_frames_dir> <out_dir> <fonts_dir> [--guides]
#
# reel_frames_dir holds hook.png, flop.png, replay.png and endcard.png: 9:16
# crops of the reel preview from the raw captures in
# ../screenshots-2026-11-23/raw-iphone17promax (see README.md).
#
# Specs (App Store Connect Help, "Creative assets specifications"):
#   header          21:9, 3840x1646 PNG, art safe area 1646x661 at (1097, 493)
#   search results  3:2, 1920x1280 to 3840x2560, art safe area (at 3840x2560)
#                   2168x1030 at (836, 765)
#   no alpha channel or transparency in either.
import os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

CANVAS = (12, 12, 22)
TEXT = (243, 243, 250)
ACCENT = (160, 140, 255)
VIOLET = (106, 75, 240)
GLOW = (124, 92, 255)

ASSETS = {
    'header': dict(size=(3840, 1646), safe=(1097, 493, 1646, 661), hero=0.92,
                   overline='AI hand reels', lines=[('Every hand,', False), ('ready to post.', True)]),
    'search-results': dict(size=(3840, 2560), safe=(836, 765, 2168, 1030), hero=0.78,
                           overline='AI hand reels', lines=[('Film the hand.', False), ('AI makes the reel.', True)]),
}


def glow(size, center, radius, rgb, alpha):
    layer = Image.new('RGBA', size, rgb + (0,))
    cx, cy = center
    rx, ry = radius
    ImageDraw.Draw(layer).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=rgb + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(max(rx, ry) * 0.5))


def card(frame, height, angle=0.0, blur=0, opacity=1.0, rim=True):
    """A reel frame as a rounded card, rotated, with its own drop shadow. Returns
    (image, centre offset) where the image is RGBA and centred on its middle."""
    w = round(height * 9 / 16)
    im = frame.convert('RGB').resize((w, height), Image.LANCZOS).convert('RGBA')
    r = round(w * 0.075)
    mask = Image.new('L', (w, height), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, height - 1], r, fill=255)
    im.putalpha(mask)
    if rim:
        ImageDraw.Draw(im).rounded_rectangle([0, 0, w - 1, height - 1], r, outline=(255, 255, 255, 60), width=max(2, height // 260))
    pad = round(height * 0.12)
    tile = Image.new('RGBA', (w + 2 * pad, height + 2 * pad), (0, 0, 0, 0))
    shadow = Image.new('L', tile.size, 0)
    ImageDraw.Draw(shadow).rounded_rectangle([pad, pad + height * 0.03, pad + w, pad + height * 1.03], r, fill=200)
    shadow = shadow.filter(ImageFilter.GaussianBlur(height * 0.045))
    tile.paste((0, 0, 0, 255), (0, 0), shadow)
    tile.alpha_composite(im, (pad, pad))
    if angle:
        tile = tile.rotate(angle, resample=Image.BICUBIC, expand=True)
    if blur:
        tile = tile.filter(ImageFilter.GaussianBlur(blur))
    if opacity < 1:
        a = tile.getchannel('A').point(lambda v: round(v * opacity))
        tile.putalpha(a)
    return tile


def place(canvas, tile, cx, cy):
    canvas.alpha_composite(tile, (round(cx - tile.width / 2), round(cy - tile.height / 2)))


def fit_font(path, lines, max_w, start):
    size = start
    probe = ImageDraw.Draw(Image.new('RGB', (10, 10)))
    while size > 20:
        f = ImageFont.truetype(path, size)
        if max(probe.textlength(t, font=f) for t, _ in lines) <= max_w:
            return f
        size -= 2
    return ImageFont.truetype(path, size)


def compose(name, spec, frames, fonts, guides=False):
    W, H = spec['size']
    sx, sy, sw, sh = spec['safe']
    img = Image.new('RGBA', (W, H), CANVAS + (255,))

    # Background: glows, then big blurred reel frames out in the auxiliary area.
    img.alpha_composite(glow((W, H), (sx + sw * 0.72, sy + sh * 0.5), (sw * 0.55, sh * 0.95), GLOW, 95))
    img.alpha_composite(glow((W, H), (round(W * 0.12), round(H * 0.18)), (round(W * 0.22), round(H * 0.35)), VIOLET, 90))
    img.alpha_composite(glow((W, H), (round(W * 0.9), round(H * 0.85)), (round(W * 0.2), round(H * 0.3)), VIOLET, 70))
    back_h = round(H * 0.95)
    place(img, card(frames['endcard'], back_h, angle=8, blur=round(H * 0.03), opacity=0.2, rim=False), sx - back_h * 0.42, H * 0.52)
    place(img, card(frames['replay'], back_h, angle=-7, blur=round(H * 0.03), opacity=0.2, rim=False), sx + sw + back_h * 0.42, H * 0.48)
    # A soft vignette pulls the eye back to the middle.
    vig = Image.new('L', (W, H), 0)
    ImageDraw.Draw(vig).ellipse([-W * 0.15, -H * 0.35, W * 1.15, H * 1.35], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(min(W, H) * 0.18))
    dark = Image.new('RGBA', (W, H), CANVAS + (255,))
    dark.putalpha(vig.point(lambda v: round((255 - v) * 0.75)))
    img.alpha_composite(dark)

    # Key art inside the safe area: the fan of reels on the right, text on the left.
    pad = round(sh * 0.04)
    hero_h = round((sh - 2 * pad) * spec['hero'])
    side_h = round(hero_h * 0.84)
    spread = 0.40
    fan_cx = sx + sw - pad - hero_h * spread - side_h * 9 / 32 - side_h * 0.06
    fan_cy = sy + sh / 2
    place(img, card(frames['hook'], side_h, angle=7), fan_cx - hero_h * spread, fan_cy + hero_h * 0.02)
    place(img, card(frames['replay'], side_h, angle=-7), fan_cx + hero_h * spread, fan_cy + hero_h * 0.02)
    place(img, card(frames['flop'], hero_h), fan_cx, fan_cy)
    fan_left = fan_cx - hero_h * spread - side_h * 9 / 32 - side_h * 0.06

    d = ImageDraw.Draw(img)
    text_x = sx + pad
    col_w = fan_left - text_x - sw * 0.03
    head = fit_font(f'{fonts}/SchibstedGrotesk_700Bold.ttf', spec['lines'], col_w, round(sh * 0.2))
    mono = ImageFont.truetype(f'{fonts}/GeistMono_500Medium.ttf', max(18, round(head.size * 0.3)))
    lh = round(head.size * 1.08)
    over_gap = round(head.size * 0.42)
    block_h = mono.size + over_gap + lh * len(spec['lines'])
    y = sy + (sh - block_h) / 2
    x = text_x
    for ch in spec['overline'].upper():
        d.text((x, y), ch, font=mono, fill=ACCENT)
        x += d.textlength(ch, font=mono) + round(mono.size * 0.22)
    y += mono.size + over_gap
    for t, accent in spec['lines']:
        d.text((text_x, y), t, font=head, fill=ACCENT if accent else TEXT)
        y += lh

    out = img.convert('RGB')
    if guides:
        g = ImageDraw.Draw(out)
        g.rectangle([sx, sy, sx + sw - 1, sy + sh - 1], outline=(255, 80, 80), width=max(3, W // 600))
    return out, head.size


if __name__ == '__main__':
    frames_dir, out_dir, fonts = sys.argv[1:4]
    guides = '--guides' in sys.argv
    frames = {k: Image.open(os.path.join(frames_dir, f'{k}.png')) for k in ('hook', 'flop', 'replay', 'endcard')}
    os.makedirs(out_dir, exist_ok=True)
    for name, spec in ASSETS.items():
        W, H = spec['size']
        img, size = compose(name, spec, frames, fonts, guides)
        path = os.path.join(out_dir, f'{name}-{W}x{H}{"-guides" if guides else ""}.png')
        img.save(path, 'PNG')
        print(path, img.size, img.mode, 'headline', size)
