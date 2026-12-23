#!/usr/bin/env python3
"""Cut a Gemini sprite sheet (figures on flat magenta) into one transparent WebP per figure.

usage: python3 -I tools/cut.py SHEET NAMES OUTDIR [MAXH]

NAMES is a comma-separated list, read row by row, left to right. The sheet is split by full-magenta bands:
first into rows, then each row into columns. If the count of figures differs from the count of names,
nothing is written and the figures found are listed. A name of "-" skips that figure.
Background pictures (no magenta) are not cut: use bg.py for those.
"""
import os
import sys

import numpy as np
from PIL import Image


def keyed(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = np.minimum(r, b) - g
    clear = ((m > 90) & (r > 120) & (b > 120)) | (m > 130)
    # take the magenta out of the fringe next to the background
    near = np.zeros_like(clear)
    near[1:] |= clear[:-1]; near[:-1] |= clear[1:]; near[:, 1:] |= clear[:, :-1]; near[:, :-1] |= clear[:, 1:]
    fringe = near & ~clear & (m > 30)
    out = np.dstack([a, np.full(r.shape, 255, np.int16)])
    out[..., 0] = np.where(fringe, np.maximum(g, r - m), r)
    out[..., 2] = np.where(fringe, np.maximum(g, b - m), b)
    # glows (halo, lantern) that took on the magenta: turn them gold
    pink = ~clear & ~fringe & ((m > 45) | ((m > 15) & (r > 180)))
    out[..., 1] = np.where(pink, (r + g) // 2, out[..., 1])
    out[..., 2] = np.where(pink, np.minimum(b, g), out[..., 2])
    out[..., 3] = np.where(clear, 0, np.where(fringe, 200, 255))
    out[clear, :3] = 0
    return out.astype(np.uint8), ~clear


def bands(profile, gap):
    """Runs of True in profile, merged across gaps shorter than gap."""
    runs, start, last = [], None, None
    for i, v in enumerate(profile):
        if v:
            if start is None:
                start = i
            elif i - last > gap:
                runs.append((start, last + 1)); start = i
            last = i
    if start is not None:
        runs.append((start, last + 1))
    return runs


def main():
    sheet, names, outdir = sys.argv[1], sys.argv[2].split(','), sys.argv[3]
    maxh = int(sys.argv[4]) if len(sys.argv) > 4 else 360
    img, solid = keyed(sheet)
    h, w = solid.shape
    found = []
    for y0, y1 in bands(solid.sum(1) > 2, max(4, h // 100)):
        if y1 - y0 < h // 20:
            continue
        band = solid[y0:y1]
        for x0, x1 in bands(band.sum(0) > 1, max(4, w // 120)):
            if x1 - x0 < w // 40:
                continue
            cell = band[:, x0:x1]
            ys = np.where(cell.any(1))[0]
            found.append((x0, y0 + ys[0], x1, y0 + ys[-1] + 1))
    if len(found) != len(names):
        sys.exit(f'cut: {sheet}: found {len(found)} figures, expected {len(names)}: {found}')
    os.makedirs(outdir, exist_ok=True)
    for name, (x0, y0, x1, y1) in zip(names, found):
        if name == '-':
            continue
        im = Image.fromarray(img[y0:y1, x0:x1], 'RGBA')
        if im.height > maxh:
            im = im.resize((round(im.width * maxh / im.height), maxh), Image.LANCZOS)
        im.save(os.path.join(outdir, name + '.webp'), 'WEBP', quality=86, method=6)
        print(f'{name}: {im.width}x{im.height}')


if __name__ == '__main__':
    main()
