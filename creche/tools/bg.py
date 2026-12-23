#!/usr/bin/env python3
"""Background picture to art/NAME.webp at 1280x720 (the game's 960x540 at 4:3 finer): python3 -I tools/bg.py SRC NAME"""
import sys
from PIL import Image, ImageOps
im = ImageOps.fit(Image.open(sys.argv[1]).convert('RGB'), (1280, 720), Image.LANCZOS)
im.save(f'art/{sys.argv[2]}.webp', 'WEBP', quality=82, method=6)
