"""Compose illustrated skill plates using Pillow, catalog.json and prepared edition art.

python tools/build_plates.py <private-directory-of-id.webp> <Korean-TrueType-font>
Only the finished annotated diagrams belong in the site, not the transparent originals.
"""
import argparse
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / 'characters'
SIZE = (760, 420)
ACCENTS = {'달': '#aabff2', '태양': '#e5bd84', '별': '#8ecfc2', '질서': '#a4d5ee', '혼돈': '#d5afd9'}


def fit_label(draw, text, width, fonts):
    for size in range(23, 11, -1):
        font = fonts[size]
        if draw.textlength(text, font=font) <= width:
            return font
    raise ValueError(f'Skill label does not fit: {text}')


def make_plate(u, illustrations, fonts, dest):
    uid = u['id']
    accent = ACCENTS[u['element']]
    bg = Image.new('RGBA', SIZE, '#102538')
    d = ImageDraw.Draw(bg)
    d.rectangle((12, 12, 747, 407), outline='#435d70')
    d.rectangle((21, 21, 373, 398), fill='#19354a')
    for x in range(31, 373, 20):
        for y in range(34, 394, 20):
            d.point((x, y), fill='#496278')
    for r in (82, 131, 168):
        d.arc((194-r, 210-r, 194+r, 210+r), 210, 343, fill='#35566d', width=1)
        d.arc((194-r, 210-r, 194+r, 210+r), 29, 161, fill='#35566d', width=1)
    with Image.open(illustrations / f'{uid}.webp') as src:
        art = src.convert('RGBA')
    art.thumbnail((344, 329), Image.Resampling.LANCZOS)
    bg.alpha_composite(art, (197 - art.width // 2, 207 - art.height // 2))
    d.text((31, 25), f'FIG.  {uid}', font=fonts[13], fill=accent)
    d.line((32, 375, 65, 375), fill=accent, width=2)
    d.text((74, 364), f'{u["element"]}  /  {u["role"]}', font=fonts[15], fill='#e5edf0')
    d.text((393, 28), '전투 스킬 색인', font=fonts[20], fill='#f3f6f4')
    d.text((725, 35), '01 — 04', font=fonts[12], anchor='ra', fill=accent)
    for ix, skill in enumerate(u['skills']):
        y = 66 + 80 * ix
        d.line((393, y, 725, y), fill='#476070')
        d.rectangle((394, y+13, 449, y+68), fill='#1e3749', outline='#537084')
        with Image.open(ROOT / 'art' / 'skills' / f'{skill["icon"]}.webp') as src:
            icon = src.convert('RGBA').resize((52, 52), Image.Resampling.LANCZOS)
        bg.alpha_composite(icon, (396, y+15))
        d.text((463, y+11), f'{ix+1:02}   /   {skill["kind"]}', font=fonts[14], fill=accent)
        font = fit_label(d, skill['name'], 261, fonts)
        d.text((463, y+34), skill['name'], font=font, fill='#f4f6f5')
    d.line((393, 386, 725, 386), fill='#476070')
    bg.convert('RGB').save(dest / f'{uid}.webp', 'WEBP', quality=87, method=5)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('illustrations', type=Path)
    ap.add_argument('font', type=Path)
    args = ap.parse_args()
    fonts = {i: ImageFont.truetype(str(args.font), i) for i in range(12, 24)}
    units = json.loads((ROOT / 'catalog.json').read_bytes())['units']
    dest = ROOT / 'art' / 'plates'
    dest.mkdir(parents=True, exist_ok=True)
    for unit in units:
        make_plate(unit, args.illustrations, fonts, dest)
    print(f'Composed {len(units)} illustrated skill plates at {SIZE[0]}x{SIZE[1]}')


if __name__ == '__main__':
    main()
