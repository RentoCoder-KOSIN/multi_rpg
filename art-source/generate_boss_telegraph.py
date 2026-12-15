"""Generate the authored four-frame boss warning sigil sprite sheet.

Requires Pillow. Output: client/assets/effects/boss-telegraph.png
Frames are 128x128 RGBA and laid out in one horizontal row.
"""
from math import cos, pi, sin
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "client/assets/effects/boss-telegraph.png"
CELL = 128
SCALE = 3
GOLD = (255, 211, 126, 245)
HOT = (238, 62, 67, 245)
PALE = (255, 244, 214, 230)


def point(cx, cy, radius, angle):
    return (round(cx + cos(angle) * radius), round(cy + sin(angle) * radius))


def draw_frame(frame_index):
    size = CELL * SCALE
    cx = cy = size // 2
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    unit = SCALE
    base_rotation = frame_index * pi / 16

    # Broken outer rings leave clear gaps, keeping the telegraph legible over maps.
    for start in range(0, 360, 45):
        d.arc((cx - 54 * unit, cy - 54 * unit, cx + 54 * unit, cy + 54 * unit),
              start + frame_index * 4, start + 33 + frame_index * 4,
              fill=HOT, width=2 * unit)
        d.arc((cx - 47 * unit, cy - 47 * unit, cx + 47 * unit, cy + 47 * unit),
              start + 5, start + 28, fill=GOLD, width=unit)

    # Twelve paired radial marks communicate the full strike footprint.
    for i in range(12):
        a = 2 * pi * i / 12 + base_rotation
        d.line([point(cx, cy, 56 * unit, a), point(cx, cy, (62 if i % 3 == 0 else 59) * unit, a)],
               fill=PALE if i % 3 == 0 else GOLD, width=(2 if i % 3 == 0 else 1) * unit)

    # Eight angular runes form a distinct, rotating boss-specific seal.
    for i in range(8):
        a = 2 * pi * i / 8 - pi / 2 + base_rotation
        center = point(cx, cy, 38 * unit, a)
        tangent = a + pi / 2
        glyph = [
            point(*center, 4 * unit, a),
            point(*center, 2 * unit, tangent),
            point(*center, 5 * unit, a + pi),
            point(*center, 2 * unit, tangent + pi),
            point(*center, 4 * unit, a),
        ]
        d.line(glyph, fill=HOT if i % 2 == 0 else GOLD, width=2 * unit, joint="curve")
        d.line([point(*center, 1 * unit, tangent), point(*center, 3 * unit, tangent)], fill=PALE, width=unit)

    # Central diamond and crossed blades make the destination center unmistakable.
    diamond = [point(cx, cy, 20 * unit, -pi / 2 + base_rotation),
               point(cx, cy, 20 * unit, base_rotation),
               point(cx, cy, 20 * unit, pi / 2 + base_rotation),
               point(cx, cy, 20 * unit, pi + base_rotation)]
    d.line(diamond + [diamond[0]], fill=GOLD, width=2 * unit, joint="curve")
    for offset in (0, pi / 2):
        a = base_rotation + offset
        d.line([point(cx, cy, 7 * unit, a), point(cx, cy, 17 * unit, a)], fill=PALE, width=2 * unit)
    d.ellipse((cx - 3 * unit, cy - 3 * unit, cx + 3 * unit, cy + 3 * unit), fill=HOT)

    return im.resize((CELL, CELL), Image.Resampling.LANCZOS)


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGBA", (CELL * 4, CELL), (0, 0, 0, 0))
    for index in range(4):
        sheet.alpha_composite(draw_frame(index), (CELL * index, 0))
    sheet.save(OUT, optimize=True)
    print(f"Wrote {OUT} ({sheet.width}x{sheet.height}, 4 RGBA frames)")


if __name__ == "__main__":
    main()
