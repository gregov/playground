#!/usr/bin/env python3
"""Contact sheet of art/*.webp on a dark ground, to check the cut-outs: python3 -I tools/contact.py OUT.png [NAMES...]"""
import glob, os, sys
from PIL import Image
names = sys.argv[2:] or sorted(os.path.basename(p)[:-5] for p in glob.glob('art/*.webp'))
ims = [Image.open(f'art/{n}.webp') for n in names]
h = 180
ims = [im.resize((max(1, round(im.width * h / im.height)), h)) for im in ims]
W = sum(im.width + 10 for im in ims) + 10
sheet = Image.new('RGBA', (W, h + 20), (20, 40, 52, 255))
x = 10
for im in ims:
    sheet.alpha_composite(im, (x, 10)); x += im.width + 10
sheet.save(sys.argv[1])
