"""Writes what the first, Python version makes of a few drawn pictures: the page's own code is compared with it.

    docker run --rm -v "$PWD:/repo" -e PYTHONPATH=/repo/backend cutout-studio:test python /repo/tools/golden.py
"""
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from app import imaging as im
from app import sheet as sh

OUT = Path(__file__).parent.parent / "frontend/tests/golden"
BASE = {"outline": True, "outline_mm": 5.0, "color": "#ffffff", "smooth": 50, "fill_holes": True, "size_in": 4.0, "paper": "letter"}
STYLES = {
    "usual": {"size_in": None},
    "rough": {"smooth": 0},
    "round": {"smooth": 100, "outline_mm": 8.0, "color": "#ff8800"},
    "gaps": {"fill_holes": False, "outline_mm": 2.0, "smooth": 20},
    "bare": {"outline": False},
    "thin": {"outline_mm": 0.5, "size_in": 2.0},
}
STROKES = [
    {"mode": "restore", "smart": True, "radius": 14, "points": [[60, 300], [120, 310], [190, 300]]},
    {"mode": "erase", "smart": False, "radius": 9, "points": [[260, 180]]},
    {"mode": "erase", "smart": False, "area": True, "radius": 1, "points": [[330, 330], [420, 340], [400, 430], [350, 400]]},
    {"mode": "restore", "smart": False, "radius": 1, "points": [], "box": [40, 40, 90, 70]},
]


def figure(kind: str):
    """A picture on some background, and the soft mask a model could have made of it."""
    big, n = 4, 900
    rgb = np.full((n * big, n * big, 3), 255, np.uint8)
    y, x = np.mgrid[:n * big, :n * big]
    if kind == "checker":
        rgb[((y // 80 + x // 80) % 2) == 1] = 238
    if kind == "busy":
        rgb[..., 0], rgb[..., 1], rgb[..., 2] = 90 + x // 30, 160 - y // 40, 120 + ((x // 200 + y // 300) % 3) * 40
    mask = np.zeros((n * big, n * big), np.uint8)
    at = lambda *v: tuple(int(i * big) for i in v)
    def draw(shape, *a, seen=True, colour=(0, 0, 0)):
        shape(rgb, *a, colour, -1)
        if seen:
            shape(mask, *a, 255, -1)
    cv2.ellipse(rgb, at(500, 790), at(260, 30), 0, 0, 360, (214, 214, 214), -1)                      # a shadow
    draw(cv2.ellipse, at(500, 520), at(230, 260), 0, 0, 360, colour=(200, 60, 60))
    draw(cv2.circle, at(500, 250), 130 * big, colour=(240, 190, 150))
    draw(cv2.rectangle, at(200, 590), at(300, 610), seen=False, colour=(40, 30, 30))                 # a tail the model misses
    draw(cv2.circle, at(200, 600), 34 * big, seen=False, colour=(40, 30, 30))
    draw(cv2.ellipse, at(500, 520), at(120, 90), 20, 0, 360, colour=(60, 90, 200))
    for i in range(5):                                                                               # stray hairs
        draw(cv2.rectangle, at(420 + i * 38, 80 + i * 5), at(423 + i * 38, 150), colour=(90, 60, 40))
    hole = np.zeros_like(mask)                                                                        # an enclosed gap
    cv2.ellipse(hole, at(500, 690), at(60, 28), 0, 0, 360, 255, -1)
    rgb[hole > 0] = (255, 255, 255) if kind != "busy" else (120, 130, 140)
    mask[hole > 0] = 0
    mask[at(30)[0]:at(36)[0], at(30)[0]:at(36)[0]] = 255                                              # a speck
    small = lambda a: cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA)
    return small(rgb), cv2.GaussianBlur(small(mask), (0, 0), 1.6)


def save(name: str, a):
    (a if isinstance(a, Image.Image) else Image.fromarray(a)).save(OUT / f"{name}.png", optimize=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    facts = {"strokes": STROKES, "base": BASE, "styles": STYLES, "pictures": {}}
    for kind in ("plain", "checker", "busy"):
        rgb, mask = figure(kind)
        a = im.drop_specks(im.crisp(mask / 255))
        c = im.by_colour(rgb, a)
        base, smart = im.with_clean_colours(rgb, a), im.with_clean_colours(rgb, c.smart)
        save(f"{kind}.rgb", rgb), save(f"{kind}.mask", mask), save(f"{kind}.base", base), save(f"{kind}.smart", smart)
        painted = im.apply_strokes(rgb, base, smart[..., 3].astype(np.float32) / 255, STROKES, 2.0)
        save(f"{kind}.painted", painted)
        x0, y0, x1, y1 = im.content_box(base[..., 3])
        art = Image.fromarray(base[y0:y1, x0:x1])
        f = facts["pictures"][kind] = {"plain": c.plain, "missing": im.missing_parts(a, c), "content": [x0, y0, x1, y1], "styles": {}}
        if kind == "checker":
            continue
        for style, change in STYLES.items():
            s = BASE | change
            made = im.finish(art, [x1 - x0, y1 - y0], s)
            out, n = im.render(art, made.drawn, s, 120 * made.zoom)
            line = im.cut_line(np.asarray(out.getchannel("A")), 120)
            f["styles"][style] = {"size": made.size, "zoom": made.zoom, "pieces": n, "lines": line.count("M"), "points": line.count("L")}
            save(f"{kind}.{style}", out)
        if kind == "plain":
            for name, size, how in (("lanczos-up", (1300, 1111), Image.LANCZOS), ("lanczos-down", (331, 217), Image.LANCZOS), ("bicubic", (500, 700), Image.BICUBIC)):
                save(name, Image.fromarray(base).resize(size, how))
            stencil = lambda size: (lambda r: sh.Stencil(r[1].size, (np.asarray(r[0].getchannel("A")) > 100).astype(np.uint8)))(
                (lambda g: (im.render(art, g.drawn, BASE | {"size_in": size}, sh.FINE * g.zoom)[0], g))(im.finish(art, [x1 - x0, y1 - y0], BASE | {"size_in": size})))
            shapes = {v: sh._shape(stencil(v), 3.0) for v in (2.0, 3.0)}
            pages = []
            order = [2.0] * 7 + [3.0] * 3
            facts["packed"] = {"order": order, "spots": sh.pack([shapes[v] for v in order], pages, lambda: sh._empty("letter", True)), "pages": len(pages)}
    (OUT / "facts.json").write_text(json.dumps(facts, indent=1, default=float))


main()
