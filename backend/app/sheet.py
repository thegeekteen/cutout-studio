"""Puts several stickers on one page, fitted into each other by their real shape."""
from concurrent.futures import Executor
from dataclasses import dataclass, field

import cv2
import numpy as np
from PIL import Image

from . import imaging as im
from .studio import Picture

GRID = 24      # squares per inch while looking for free places
CORNER = 0.7   # inches kept free in every corner for the sensor marks
MOST = 400     # stickers


@dataclass
class Placed:
    picture: Picture
    settings: dict
    x: float  # inches from the top left of the printable area
    y: float
    w: float
    h: float
    turns: int  # quarter turns


@dataclass
class Page:
    placed: list[Placed] = field(default_factory=list)

    @property
    def box(self):
        p = self.placed
        return min(q.x for q in p), min(q.y for q in p), max(q.x + q.w for q in p), max(q.y + q.h for q in p)

    @property
    def size(self):
        x0, y0, x1, y1 = self.box
        return x1 - x0, y1 - y0


@dataclass
class _Shape:
    picture: Picture
    settings: dict
    size: tuple[float, float]
    masks: list[np.ndarray]   # the four turns
    grown: list[np.ndarray]   # the same, with the gap around it
    margin: int


def _shape(p: Picture, settings: dict, gap_mm: float) -> _Shape:
    with p.lock, Image.open(p.file("art_small.png")) as art:
        f = im.finish(art, p.facts["content"], settings)
        out, _ = im.render(art, f.drawn, settings, 4 * GRID * f.zoom)
    a = (np.asarray(out.getchannel("A")) > 20).astype(np.uint8)
    h, w = (-(-v // 4) for v in a.shape)
    full = np.zeros((h * 4, w * 4), np.uint8)
    full[:a.shape[0], :a.shape[1]] = a
    mask = full.reshape(h, 4, w, 4).max((1, 3))  # a square counts as used if any of it is
    # one square extra: both stickers sit up to half a square off when printed
    m = int(np.ceil(gap_mm * im.MM * GRID)) + 1
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * m + 1, 2 * m + 1))
    grown = cv2.dilate(cv2.copyMakeBorder(mask, m, m, m, m, cv2.BORDER_CONSTANT, value=0), disc)
    turned = lambda a: [np.ascontiguousarray(np.rot90(a, k)).astype(np.float32) for k in range(4)]
    return _Shape(p, settings, f.size, turned(mask), turned(grown), m)


def _empty(paper: str, corners: bool) -> np.ndarray:
    w, h = (int((v - im.FIT_MARGIN) * GRID) for v in im.PAPERS[paper])
    used = np.zeros((h, w), np.float32)
    if corners:
        c = round(CORNER * GRID)
        used[:c, :c] = used[:c, -c:] = used[-c:, :c] = used[-c:, -c:] = 1
    return used


def _place(used: np.ndarray, s: _Shape) -> Placed | None:
    """The free spot nearest the top of the page, trying all four turns. Marks it as used."""
    best = None
    H, W = used.shape
    for k, m in enumerate(s.masks):
        h, w = m.shape
        if h > H or w > W:
            continue
        free = cv2.matchTemplate(used, m, cv2.TM_CCORR) < 0.5  # how much would overlap, everywhere at once
        ys, xs = np.nonzero(free)
        if len(ys):
            i = np.argmin((ys + h) * 10000 + ys * 10 + xs)
            score = (ys[i] + h, xs[i])
            if best is None or score < best[0]:
                best = (score, k, int(xs[i]), int(ys[i]))
    if best is None:
        return None
    _, k, x, y = best
    g, m = s.grown[k], s.margin
    y0, x0 = max(y - m, 0), max(x - m, 0)
    y1, x1 = min(y - m + g.shape[0], H), min(x - m + g.shape[1], W)
    part = g[y0 - (y - m):y1 - (y - m), x0 - (x - m):x1 - (x - m)]
    used[y0:y1, x0:x1] = np.maximum(used[y0:y1, x0:x1], part)
    w, h = s.size if k % 2 == 0 else s.size[::-1]
    return Placed(s.picture, s.settings, x / GRID, y / GRID, w, h, k)


def _pack(shapes: list[_Shape], paper: str, corners: bool, most_pages: int = 99):
    pages, fields, skipped = [], [], []
    full: set[tuple[int, int]] = set()  # (shape, page) that had no room: no need to look again
    never: set[int] = set()
    for s in sorted(shapes, key=lambda s: -s.masks[0].sum()):
        if id(s) in never:
            skipped.append(s.picture)
            continue
        for i in range(most_pages):
            if i == len(pages):
                pages.append(Page())
                fields.append(_empty(paper, corners))
            if (id(s), i) in full:
                continue
            placed = _place(fields[i], s)
            if placed:
                pages[i].placed.append(placed)
                break
            full.add((id(s), i))
            if not pages[i].placed:  # not even on an empty page
                pages.pop()
                fields.pop()
                skipped.append(s.picture)
                never.add(id(s))
                break
        else:
            skipped.append(s.picture)
    return pages, skipped


def arrange(items: list[tuple[Picture, int]], mode: str, size_in: float, gap_mm: float, paper: str, corners: bool,
            pool: Executor):
    """-> pages, pictures that did not fit, the size used (None when every sticker has its own)."""
    def shapes(size: float | None):
        def one(item):
            p, copies = item
            settings = {**p.settings, "paper": paper} | ({} if size is None else {"size_in": size})
            return [_shape(p, settings, gap_mm)] * copies
        return [s for group in pool.map(one, items) for s in group]

    if mode != "fit":
        size = size_in if mode == "size" else None
        return *_pack(shapes(size), paper, corners), size
    low, high, best = 1.0, max(im.PAPERS[paper]), None
    for _ in range(7):  # the largest size at which everything still goes on one page
        size = (low + high) / 2
        pages, skipped = _pack(shapes(size), paper, corners, most_pages=1)
        if skipped:
            high = size
        else:
            low, best = size, (pages, [], round(size, 2))
    return best or (*_pack(shapes(1.0), paper, corners), 1.0)


def draw(page: Page, dpi: float, pool: Executor) -> Image.Image:
    x0, y0, _, _ = page.box
    w, h = page.size
    sheet = Image.new("RGBA", (round(w * dpi), round(h * dpi)))
    keys = {(p.picture.id, p.turns): p for p in page.placed}

    def one(p: Placed):
        out = p.picture.drawing(p.settings, dpi)
        return out.rotate(90 * p.turns, expand=True) if p.turns else out

    drawn = dict(zip(keys, pool.map(one, keys.values())))
    for p in page.placed:
        out = drawn[p.picture.id, p.turns]
        at = (min(round((p.x - x0) * dpi), max(sheet.width - out.width, 0)), min(round((p.y - y0) * dpi), max(sheet.height - out.height, 0)))
        sheet.alpha_composite(out, at)
    return sheet
