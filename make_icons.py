# -*- coding: utf-8 -*-
"""生成 PWA 桌面图标（深青底 + 白色“考”字）"""
import os
from PIL import Image, ImageDraw, ImageFont

base = os.path.dirname(os.path.abspath(__file__))
out_dir = os.path.join(base, 'pwa')
os.makedirs(out_dir, exist_ok=True)

TEAL = (15, 110, 110)
WHITE = (255, 255, 255)
FONT = r'C:\Windows\Fonts\simhei.ttf'


def rounded_icon(size, glyph_ratio=0.58, radius_ratio=0.22):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(size * radius_ratio)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=TEAL)
    font = ImageFont.truetype(FONT, int(size * glyph_ratio))
    bbox = d.textbbox((0, 0), '考', font=font)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1]), '考', font=font, fill=WHITE)
    return img


def square_icon(size, glyph_ratio=0.46):
    img = Image.new('RGBA', (size, size), TEAL)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, int(size * glyph_ratio))
    bbox = d.textbbox((0, 0), '考', font=font)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1]), '考', font=font, fill=WHITE)
    return img


targets = [
    ('icon-192.png', 192, 'rounded'),
    ('icon-512.png', 512, 'rounded'),
    ('icon-192-maskable.png', 192, 'square'),
    ('icon-512-maskable.png', 512, 'square'),
    ('apple-touch-icon.png', 180, 'square'),
]
for name, size, kind in targets:
    if kind == 'rounded':
        img = rounded_icon(size)
    else:
        img = square_icon(size)
    p = os.path.join(out_dir, name)
    img.convert('RGB').save(p, 'PNG')
    print('生成', name, os.path.getsize(p), '字节')
