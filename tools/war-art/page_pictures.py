# Galactic War fork (GPL-3.0-or-later): the pictures on the public page: our own ships only, on a drawn sky. Run it as
#   python -I page_pictures.py <folder with the ships' pictures on a clear background> <folder for the results>
import os, random, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

src, out = sys.argv[1:3]


def sky(w, h, seed, glows):
    im = Image.new('RGB', (w, h), (7, 10, 19))
    for x, y, r, c in glows:
        g = Image.new('L', (w // 4, h // 4), 0)
        ImageDraw.Draw(g).ellipse([(x - r) // 4, (y - r) // 4, (x + r) // 4, (y + r) // 4], fill=150)
        g = g.filter(ImageFilter.GaussianBlur(r / 9)).resize((w, h), Image.BICUBIC)
        im.paste(Image.new('RGB', (w, h), c), (0, 0), g)
    d, dice = ImageDraw.Draw(im), random.Random(seed)
    for _ in range(w * h // 1700):
        x, y, b = dice.randrange(w), dice.randrange(h), int(40 + 190 * dice.random() ** 4)
        d.point((x, y), (b, b, min(255, b + 18)))
        if b > 190:
            d.point([(x + 1, y), (x, y + 1), (x + 1, y + 1)], (b, b, 255))
    return im


def ship(name, width, light=1.0):
    im = Image.open(f'{src}/{name}.png').convert('RGBA')
    im = im.crop(im.getbbox())
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    r, g, b, a = im.split()
    r, g, b = (x.point(lambda v: min(255, int(v * light))) for x in (r, g, b))
    return Image.merge('RGBA', (r, g, b, a))


def font(size, bold=True):
    return ImageFont.truetype('C:/Windows/Fonts/' + ('segoeuib.ttf' if bold else 'segoeui.ttf'), size)


def spaced(d, x, y, text, f, fill, gap):
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill)
        x += d.textlength(ch, font=f) + gap


if os.path.exists(f'{src}/cons_b.png'):  # (ships that are not in the folder are left as they are)
    b = sky(1600, 560, 4, [(1180, 230, 420, (24, 42, 78)), (260, 520, 330, (44, 26, 40))])
    for n, w, l, x, y in [('cons_b', 560, 1.5, 560, 20), ('veng_c', 610, 1.7, 960, 25), ('exp_a', 900, 1.0, 640, 235)]:
        s = ship(n, w, l)
        b.paste(s, (x, y), s)
    d = ImageDraw.Draw(b)
    spaced(d, 70, 150, 'GALACTIC', font(76), (240, 244, 252), 6)
    spaced(d, 70, 236, 'CAMPAIGNS', font(76), (240, 244, 252), 6)
    d.rectangle([74, 342, 134, 345], fill=(214, 172, 62))
    d.text((72, 362), 'A galactic war that goes on around you', font=font(27, False), fill=(186, 200, 224))
    b.save(f'{out}/banner.jpg', quality=90, optimize=True)

for n, src_name, l, w, seed in [
    ('vengeance', 'veng_c', 1.7, 620, 11),
    ('expanse', 'exp_c', 1.0, 640, 12),
    ('consortium', 'cons_c', 1.5, 600, 13),
    ('carrier', 'carr_a', 0.95, 640, 14),
    ('dissident', 'diss_a', 1.0, 620, 15),
    ('intransigent', 'intr_a', 1.0, 620, 16),
]:
    if not os.path.exists(f'{src}/{src_name}.png'):
        continue
    c = sky(760, 430, seed, [(380, 215, 230, (22, 36, 66))])
    s = ship(src_name, w, l)
    if s.height > 390:
        s = s.resize((round(s.width * 390 / s.height), 390), Image.LANCZOS)
    c.paste(s, ((760 - s.width) // 2, (430 - s.height) // 2), s)
    c.save(f'{out}/{n}.jpg', quality=88, optimize=True)
