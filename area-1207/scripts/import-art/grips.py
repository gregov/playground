"""Where the raised hand is in each picture of assets/sheets/units/operative-ready.webp, for src/render/grips.ts.

The ready sheet is the bare sheet (operative.webp) with one arm raised, so what differs between the two is the arm.
The hand is the tip of that arm: the middle of the changed pixels farthest from the shoulder. Each is given in game
pixels, across from where the figure's feet are and up from its soles. Run it, and check the circles it draws on
grips-check.png against the pictures: a figure facing away has no raised arm to find (facing 7 is set by hand).

    python3 -I scripts/import-art/grips.py [outdir]
"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw

ROWS, COLS, PIXELS = 4, 8, 8.7  # the sheets' layout; sheet pixels to a game pixel (npm run art says)
KEY = np.array([255, 0, 255])
out_dir = sys.argv[1] if len(sys.argv) > 1 else '.'

def load(path):
    return np.asarray(Image.open(path).convert('RGB')).astype(int)

bare, ready_im = load('assets/sheets/units/operative.webp'), Image.open('assets/sheets/units/operative-ready.webp').convert('RGB')
ready = np.asarray(ready_im).astype(int)
solid = lambda a: np.abs(a - KEY).sum(axis=2) > 150
sa, sb = solid(bare), solid(ready)

def bands(v, gap=6, least=20):
    idx = np.where(v)[0]
    out, s, p = [], idx[0], idx[0]
    for i in idx[1:]:
        if i - p > gap: out.append((s, p)); s = i
        p = i
    out.append((s, p))
    return [(a, b) for a, b in out if b - a >= least]

rows = bands((sa | sb).sum(axis=1) > 3)
assert len(rows) == ROWS, rows
width = sa.shape[1] / COLS
changed = sb & (~sa | (np.abs(bare - ready).sum(axis=2) > 60))
table, check = [], ready_im.copy()
draw = ImageDraw.Draw(check)
for r, (y0, y1) in enumerate(rows):
    line = []
    for f in range(COLS):
        x0, x1 = int(f * width), int((f + 1) * width)
        ys, xs = np.where(sb[y0:y1 + 1, x0:x1])
        bottom, top = ys.max(), ys.min()
        feet = xs[ys >= bottom - 26].mean()
        cy, cx = np.where(changed[y0:y1 + 1, x0:x1])
        shoulder = (feet, bottom - 0.62 * (bottom - top))
        far = np.hypot(cx - shoulder[0], cy - shoulder[1])
        pick = far >= np.percentile(far, 88)
        hx, hy = cx[pick].mean(), cy[pick].mean()
        line.append([round(2 * (hx - feet) / PIXELS) / 2, round(2 * (bottom - hy) / PIXELS) / 2])
        draw.ellipse((x0 + hx - 9, y0 + hy - 9, x0 + hx + 9, y0 + hy + 9), outline=(0, 255, 0), width=4)
    table.append(line)
json.dump(table, open(f'{out_dir}/grips.json', 'w'))
check.resize((check.width // 2, check.height // 2)).save(f'{out_dir}/grips-check.png')
print(json.dumps(table))
