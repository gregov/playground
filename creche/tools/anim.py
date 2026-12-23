#!/usr/bin/env python3
"""Walk and flap frames from the still pictures: art/NAME_1.webp .. NAME_3.webp (frame 0 is NAME.webp).

usage: python3 -I tools/anim.py [OUTDIR]     (OUTDIR: art; a PNG copy for the native port is made with --png DIR)

Each frame bends part of the picture smoothly (a displacement along x, or along y for the wings):
  legs  four legs: the front and back legs (either side of the emptiest column of the leg band) swing a
        quarter turn apart, so the cycle trots
  sway  two feet under a robe: the hem swings from side to side
  wings the columns left and right of the body tilt up and down
"""
import math
import os
import sys

import numpy as np
from PIL import Image

# name: (kind, top of the moving part as a share of the height, swing as a share of the width)
ANIM = {
    'donkey': ('legs', .62, .06), 'donkey_marie': ('legs', .72, .05), 'sheep': ('legs', .70, .05),
    'lamb': ('legs', .68, .05), 'camel': ('legs', .62, .06),
    'mage1_back': ('legs', .74, .05), 'mage2_back': ('legs', .74, .05), 'mage3_back': ('legs', .74, .05),
    'joseph': ('sway', .70, .035), 'joseph_lantern': ('sway', .70, .035), 'shepherd': ('sway', .70, .03),
    'villager_man': ('sway', .66, .04), 'villager_woman': ('sway', .70, .035), 'child': ('sway', .68, .04),
    'old_man': ('sway', .70, .03),
    'angel': ('wings', .30, .10),
}


def warp_x(a, dx):
    """each pixel taken from dx[y, x] pixels to its left (floats), with linear interpolation"""
    h, w, _ = a.shape
    src = np.arange(w)[None, :] - dx
    i0 = np.floor(src).astype(int)
    f = (src - i0)[..., None]
    def take(i):
        ok = ((i >= 0) & (i < w))[..., None]
        return np.where(ok, np.take_along_axis(a, np.clip(i, 0, w - 1)[..., None].repeat(4, 2), 1), 0)
    return take(i0) * (1 - f) + take(i0 + 1) * f


def smooth(v):
    v = np.clip(v, 0, 1)
    return v * v * (3 - 2 * v)


def frame(pm, kind, top, amp, k):
    """frame k (1..3) of a premultiplied float picture"""
    h, w, _ = pm.shape
    t = np.clip((np.arange(h) - h * top) / (h * (1 - top)), 0, 1)[:, None]
    if kind == 'legs':
        ph = math.pi / 4 + k * math.pi / 2
        y0 = int(h * top)
        band = pm[y0:, :, 3].sum(axis=0)
        cols = np.nonzero(band > 0)[0]
        lo, hi = cols[0] + (cols[-1] - cols[0]) * .3, cols[0] + (cols[-1] - cols[0]) * .7
        mid = lo + np.argmin(band[int(lo):int(hi)])
        front = smooth((np.arange(w) - mid) / (w * .12) + .5)[None, :]
        return warp_x(pm, t * w * amp * (front * math.sin(ph) + (1 - front) * math.cos(ph)))
    if kind == 'sway':
        return warp_x(pm, t ** 1.5 * w * amp * math.sin(k * math.pi / 2))
    # wings: the columns past the body tilt, the far tips most, fading out towards the hem
    s = math.sin(k * math.pi / 2)
    r = w * top / 2
    d = np.clip((np.abs(np.arange(w) - w / 2) - r) / (w / 2 - r), 0, 1)[None, :]
    up = 1 - smooth((np.arange(h) - h * .5) / (h * .3))[:, None]
    rot = np.transpose(pm, (1, 0, 2))
    return np.transpose(warp_x(rot, (-d * up * h * amp * s).T), (1, 0, 2))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('-') else 'art'
    png = sys.argv[sys.argv.index('--png') + 1] if '--png' in sys.argv else None
    for name, (kind, top, amp) in ANIM.items():
        a = np.asarray(Image.open(f'art/{name}.webp').convert('RGBA')).astype(np.float64) / 255
        pm = a.copy()
        pm[..., :3] *= pm[..., 3:]
        for k in (1, 2, 3):
            f = frame(pm, kind, top, amp, k)
            al = f[..., 3:]
            rgb = np.where(al > 0, f[..., :3] / np.maximum(al, 1e-6), 0)
            im = Image.fromarray((np.dstack([rgb, al]) * 255 + .5).clip(0, 255).astype(np.uint8), 'RGBA')
            im.save(os.path.join(out, f'{name}_{k}.webp'), quality=88, method=6)
            if png:
                im.save(os.path.join(png, f'{name}_{k}.png'), optimize=True)
    print(f'{len(ANIM) * 3} frames')


if __name__ == '__main__':
    main()
