#!/usr/bin/env python3
"""La Pastorale: turns the Gemini pictures in art-src/ into the game's art/*.webp.

usage: python3 -I pastorale/tools/import_art.py   (from the playground folder)

Backgrounds (bg-*.jpeg) are scaled to 1600x900. Sprite sheets (sheet-*.jpeg) are drawn on magenta: each figure is
found as a connected shape on the magenta, keyed out and saved under the name
SHEETS gives it, left to right and top to bottom. A sheet whose figures cannot be counted stops the import.
"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, 'art-src')
ART = os.path.join(ROOT, 'art')

SHEETS = {
    'sheet-persos1': ['ange', 'berger', 'meunier', 'poissonniere', 'tambourinaire'],
    'sheet-persos2': ['pistachie', 'bartomieu', 'margarido', 'ravi'],
    'sheet-creche': ['joseph', 'marie', 'jesus', 'boeuf', 'ane'],
    'sheet-objets': ['mouton', 'mouton-saut', 'sac', 'poisson', 'rouget', 'charrette',
                     'tonneau', 'buisson', 'foin', 'lanterne', 'lanterne-allumee', 'etoile'],
}
SPRITE_MAX = 360     # longest side of a sprite, in pixels
MIN_SIZE = 40        # smaller pieces are specks, not figures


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
        pad = 2
        sl = (slice(max(0, y0 - pad), y1 + pad), slice(max(0, x0 - pad), x1 + pad))
        piece = img[sl].copy()
        piece[..., 3] *= (own[sl] == label) | (own[sl] == 0)   # nothing of a neighbour that reaches in
        im = Image.fromarray(piece.astype(np.uint8), 'RGBA')
        im.thumbnail((SPRITE_MAX, SPRITE_MAX), Image.LANCZOS)
        im.save(os.path.join(ART, sprite + '.webp'), quality=88)
        print('  %-18s %dx%d' % (sprite, im.width, im.height))


def main():
    os.makedirs(ART, exist_ok=True)
    for f in sorted(os.listdir(SRC)):
        base, ext = os.path.splitext(f)
        if ext != '.jpeg':
            continue
        if base.startswith('bg-'):
            im = Image.open(os.path.join(SRC, f)).convert('RGB').resize((1600, 900), Image.LANCZOS)
            im.save(os.path.join(ART, base + '.webp'), quality=80)
            print(base)
        elif base in SHEETS:
            print(base)
            cut(base, SHEETS[base])


if __name__ == '__main__':
    main()
