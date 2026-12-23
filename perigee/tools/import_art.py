#!/usr/bin/env python3
"""Perigee: turns the Gemini pictures in art-src/ into the game's art/*.webp.

usage: python3 -I perigee/tools/import_art.py   (from the playground folder)

Backgrounds (BACKGROUNDS) are scaled to 1600x900. Globes (globe-*.jpeg) are cropped to the planet's disc and saved
square. Sprite sheets (SHEETS) are drawn on magenta: each figure is found as a connected shape, keyed out and saved
under the name SHEETS gives it, left to right and top to bottom. A sheet whose figures cannot be counted stops the
import. Parts are drawn upright; the game stretches each to its part's size.
"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, 'art-src')
ART = os.path.join(ROOT, 'art')

BACKGROUNDS = ['title', 'center', 'hallbg', 'bgspace']
SHEETS = {
    'sheet-cmd': ['part-probe', 'part-capsule', 'part-capsule3', 'part-cone', 'part-payload', 'part-derelict'],
    'sheet-tanks': ['part-tank1', 'part-tank2', 'part-tank4', 'part-tankM2', 'part-tankM4', 'part-mono', 'part-oretank', 'part-cargo'],
    'sheet-engines': ['part-cricket', 'part-wren', 'part-kick', 'part-hammer', 'part-falconet', 'part-kite', 'part-talon', 'part-lantern'],
    'sheet-power': ['part-panel', 'part-array', 'part-array-open', 'part-rtg', 'part-fuelcell', 'part-antenna', 'part-dish', 'part-dish-open'],
    'sheet-recovery': ['part-chute', 'part-radchute', 'part-shield', 'part-legs', 'part-legs-open', 'part-port', 'part-claw', 'part-rcs'],
    'sheet-science': ['part-thermo', 'part-baro', 'part-seismo', 'part-scoop', 'part-gravi', 'part-drill', 'part-drill-open', 'part-isru'],
    'sheet-modules': ['part-lab', 'part-hab', 'pad', 'hall'],
    'sheet-struct': ['part-dec', 'part-dec2', 'part-raddec', 'part-adapter', 'part-fins', 'part-truss', 'part-wheel', 'part-battery'],
}
SPRITE_MAX = 512     # longest side of a sprite, in pixels
MIN_SIZE = 30        # smaller pieces are specks, not figures


def keyed(path):
    """The sheet as RGBA floats, magenta made transparent and unmixed from the figures' edges."""
    rgb = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    m = np.minimum(r, b) - g                      # how magenta a pixel is
    a = np.clip((170.0 - m) / 80.0, 0.0, 1.0)
    magenta = np.array([255.0, 0.0, 255.0])
    safe = np.maximum(a, 0.15)[..., None]
    fg = (rgb - (1.0 - safe) * magenta) / safe    # undo the blend with the background
    # near the background, glows came out pink: take the magenta back out of them
    near = a < 1.0
    for _ in range(12):
        near = near | np.roll(near, 1, 0) | np.roll(near, -1, 0) | np.roll(near, 1, 1) | np.roll(near, -1, 1)
    spill = np.clip(np.minimum(fg[..., 0], fg[..., 2]) - fg[..., 1], 0, None) * near
    fg[..., 0] -= spill
    fg[..., 2] -= spill
    return np.dstack([np.clip(fg, 0, 255), a * 255.0])


def blobs(solid, step=3):
    """The connected figures in a mask, found on a coarser grid: their boxes (y0, y1, x0, x1, label) in rows
    from the top, then left to right, specks smaller than MIN_SIZE dropped; and a full-size map of which label
    each pixel belongs to (0 for the background)."""
    h, w = solid.shape
    small = solid[:h - h % step, :w - w % step].reshape(h // step, step, w // step, step).any(axis=(1, 3))
    sh, sw = small.shape
    seen = np.zeros(small.shape, dtype=np.int32)    # which figure each cell belongs to, from 1
    boxes = []
    for y in range(sh):
        for x in range(sw):
            if not small[y, x] or seen[y, x]:
                continue
            stack = [(y, x)]
            label = len(boxes) + 1
            seen[y, x] = label
            y0 = y1 = y
            x0 = x1 = x
            while stack:
                cy, cx = stack.pop()
                y0, y1, x0, x1 = min(y0, cy), max(y1, cy), min(x0, cx), max(x1, cx)
                for ny in (cy - 1, cy, cy + 1):
                    for nx in (cx - 1, cx, cx + 1):
                        if 0 <= ny < sh and 0 <= nx < sw and small[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = label
                            stack.append((ny, nx))
            boxes.append((y0 * step, (y1 + 1) * step, x0 * step, (x1 + 1) * step, label))
    boxes = [b for b in boxes if max(b[1] - b[0], b[3] - b[2]) >= MIN_SIZE]
    boxes.sort(key=lambda b: (b[0] + b[1]) / 2)
    rows = []
    for b in boxes:
        mid = (b[0] + b[1]) / 2
        if rows and abs(mid - rows[-1][0]) < h * 0.2:
            rows[-1][1].append(b)
        else:
            rows.append([mid, [b]])
    order = [b for _, row in rows for b in sorted(row, key=lambda b: b[2])]
    own = np.kron(seen, np.ones((step, step), dtype=np.int32))       # back to full size
    own = np.pad(own, ((0, h - own.shape[0]), (0, w - own.shape[1])), mode='edge')
    return order, own


def cut(name, names):
    img = keyed(os.path.join(SRC, name + '.jpeg'))
    solid = img[..., 3] > 128
    found, own = blobs(solid)
    if len(found) != len(names):
        sys.exit('import_art: %s has %d figures, %d expected: regenerate it' % (name, len(found), len(names)))
    for (y0, y1, x0, x1, label), sprite in zip(found, names):
        if sprite is None:
            continue
        sl = (slice(y0, y1), slice(x0, x1))
        piece = img[sl].copy()
        piece[..., 3] *= (own[sl] == label) | (own[sl] == 0)   # nothing of a neighbour that reaches in
        # trim to what is really there
        ys, xs = np.nonzero(piece[..., 3] > 40)
        piece = piece[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        im = Image.fromarray(piece.astype(np.uint8), 'RGBA')
        im.thumbnail((SPRITE_MAX, SPRITE_MAX), Image.LANCZOS)
        im.save(os.path.join(ART, sprite + '.webp'), quality=90)
        print('  %-22s %dx%d' % (sprite, im.width, im.height))


def globe(name):
    """The planet's disc, found as the bright part on the black, cropped square and made round."""
    rgb = np.asarray(Image.open(os.path.join(SRC, name + '.jpeg')).convert('RGB')).astype(np.float32)
    lit = rgb.max(axis=2) > 28
    ys, xs = np.nonzero(lit)
    cy, cx = (ys.min() + ys.max()) / 2, (xs.min() + xs.max()) / 2
    r = max(ys.max() - ys.min(), xs.max() - xs.min()) / 2
    box = (int(cx - r), int(cy - r), int(cx + r), int(cy + r))
    im = Image.open(os.path.join(SRC, name + '.jpeg')).convert('RGBA').crop(box).resize((1024, 1024), Image.LANCZOS)
    yy, xx = np.mgrid[0:1024, 0:1024]
    # a soft edge, so the disc stays smooth however large the game draws it
    mask = (np.clip(510.0 - np.hypot(yy - 511.5, xx - 511.5), 0, 1) * 255).astype(np.uint8)
    im.putalpha(Image.fromarray(mask))
    im.save(os.path.join(ART, name + '.webp'), quality=85)
    print('  %s' % name)


def icons():
    """favicon.png and apple-touch-icon.png: the capsule on a dark round."""
    capsule = os.path.join(ART, 'part-capsule.webp')
    if not os.path.exists(capsule):
        return
    for name, size in (('favicon.png', 64), ('apple-touch-icon.png', 180)):
        icon = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        disc = Image.new('L', (size, size), 0)
        yy, xx = np.mgrid[0:size, 0:size]
        disc = Image.fromarray(((np.hypot(yy - size / 2 + 0.5, xx - size / 2 + 0.5) < size / 2) * 255).astype(np.uint8))
        icon.paste((12, 20, 38, 255), (0, 0, size, size), disc)
        c = Image.open(capsule).convert('RGBA')
        c.thumbnail((int(size * 0.62), int(size * 0.62)), Image.LANCZOS)
        icon.alpha_composite(c, ((size - c.width) // 2, (size - c.height) // 2))
        icon.save(os.path.join(ROOT, name))


def main():
    os.makedirs(ART, exist_ok=True)
    for f in sorted(os.listdir(SRC)):
        base, ext = os.path.splitext(f)
        if ext != '.jpeg':
            continue
        if base in BACKGROUNDS:
            im = Image.open(os.path.join(SRC, f)).convert('RGB').resize((1600, 900), Image.LANCZOS)
            im.save(os.path.join(ART, base + '.webp'), quality=82)
            print(base)
            if base == 'title':
                # the front page's card, and the page's icons
                im.resize((1280, 720), Image.LANCZOS).save(os.path.join(ROOT, 'cover.webp'), quality=82)
                icons()
        elif base.startswith('globe-'):
            globe(base)
        elif base in SHEETS:
            print(base)
            cut(base, SHEETS[base])


if __name__ == '__main__':
    main()
