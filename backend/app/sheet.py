"""Sticker sheets: saved documents of which sticker sits where, how large and how turned.

Positions are inches from the top left of the printable area to the middle of the sticker, angles
are clockwise degrees. A sticker keeps the outline and brush work of its picture, so a later change
to the picture shows on every sheet.
"""
import json
import logging
import math
import threading
import time
import uuid
import zlib
from collections import OrderedDict
from concurrent.futures import Executor
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from . import imaging as im
from .studio import Picture, Refused, Studio, clean_name, save_json

log = logging.getLogger("cutout")

GRID = 24      # squares per inch while looking for free places
FINE = 96      # squares per inch for sizes and for "do these touch"; a multiple of GRID
CORNER = 0.7   # inches kept free in every corner for the sensor marks
MOST = 400     # stickers on one sheet


@dataclass
class Stencil:
    """A sticker's shape at one size, not turned."""
    size: tuple[float, float]
    solid: np.ndarray  # at FINE, 0 or 1


class Stencils:
    """Making one takes a moment, and moving a sticker needs all of them: keep the recent ones."""

    def __init__(self):
        self.kept: OrderedDict = OrderedDict()
        self.lock = threading.Lock()

    def get(self, p: Picture, size_in: float) -> Stencil:
        key = (p.id, p.revision, round(size_in, 3))
        with self.lock:
            if key in self.kept:
                self.kept.move_to_end(key)
                return self.kept[key]
        out, size = drawn(p, size_in, FINE)
        made = Stencil(size, (np.asarray(out.getchannel("A")) > 100).astype(np.uint8))
        with self.lock:
            self.kept[key] = made
            while len(self.kept) > 1500:
                self.kept.popitem(last=False)
        return made


def drawn(p: Picture, size_in: float, dpi: float) -> tuple[Image.Image, tuple[float, float]]:
    return p.drawing({**p.settings, "size_in": size_in}, dpi, small=dpi <= 220)


def turned(solid: np.ndarray, angle: float) -> np.ndarray:
    if angle % 90 == 0:
        return np.ascontiguousarray(np.rot90(solid, -int(angle // 90) % 4))
    return np.asarray(Image.fromarray(solid * 255).rotate(-angle, Image.BILINEAR, expand=True)) // 128


# ---------- finding free places ----------

@dataclass
class _Shape:
    masks: list[np.ndarray]   # the four quarter turns, at GRID
    grown: list[np.ndarray]   # the same, with the gap around it
    margin: int
    size: tuple[float, float]


def _coarse(solid: np.ndarray) -> np.ndarray:
    n = FINE // GRID
    h, w = (-(-v // n) for v in solid.shape)
    full = np.zeros((h * n, w * n), np.uint8)
    full[:solid.shape[0], :solid.shape[1]] = solid
    return full.reshape(h, n, w, n).max((1, 3))  # a square counts as used if any of it is


def _grow(mask: np.ndarray, m: int) -> np.ndarray:
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * m + 1, 2 * m + 1))
    return cv2.dilate(cv2.copyMakeBorder(mask, m, m, m, m, cv2.BORDER_CONSTANT, value=0), disc)


def _margin(gap_mm: float) -> int:
    # one square extra: both stickers sit up to half a square off when printed
    return int(np.ceil(gap_mm * im.MM * GRID)) + 1


def _shape(s: Stencil, gap_mm: float) -> _Shape:
    mask, m = _coarse(s.solid), _margin(gap_mm)
    four = lambda a: [np.ascontiguousarray(np.rot90(a, k)).astype(np.float32) for k in range(4)]
    return _Shape(four(mask), four(_grow(mask, m)), m, s.size)


def _empty(paper: str, corners: bool) -> np.ndarray:
    w, h = (int((v - im.FIT_MARGIN) * GRID) for v in im.PAPERS[paper])
    used = np.zeros((h, w), np.float32)
    if corners:
        c = round(CORNER * GRID)
        used[:c, :c] = used[:c, -c:] = used[-c:, :c] = used[-c:, -c:] = 1
    return used


def _mark(used: np.ndarray, part: np.ndarray, x: int, y: int):
    H, W = used.shape
    y0, x0, y1, x1 = max(y, 0), max(x, 0), min(y + part.shape[0], H), min(x + part.shape[1], W)
    if y1 > y0 and x1 > x0:
        used[y0:y1, x0:x1] = np.maximum(used[y0:y1, x0:x1], part[y0 - y:y1 - y, x0 - x:x1 - x])


def _place(used: np.ndarray, s: _Shape) -> tuple[float, float, float] | None:
    """x, y, angle of the free spot nearest the top of the page. Marks it as used."""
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
    _mark(used, s.grown[k], x - s.margin, y - s.margin)
    w, h = s.size if k % 2 == 0 else s.size[::-1]
    return x / GRID + w / 2, y / GRID + h / 2, (360 - 90 * k) % 360


def pack(shapes: list[_Shape], pages: list[np.ndarray], blank, most_pages: int = 99):
    """-> for every shape (page, x, y, angle), or None when it does not fit on any page."""
    spots: list = [None] * len(shapes)
    full: set[tuple[int, int]] = set()  # (shape, page) that had no room: no need to look again
    for n in sorted(range(len(shapes)), key=lambda n: -shapes[n].masks[0].sum()):
        s = shapes[n]
        for i in range(most_pages):
            if (id(s), i) in full:
                continue
            new = i == len(pages)
            field = blank() if new else pages[i]
            spot = _place(field, s)
            if spot:
                if new:
                    pages.append(field)
                spots[n] = (i, *spot)
                break
            full.add((id(s), i))
            if new:
                full |= {(id(s), j) for j in range(i, most_pages)}
                break
    return spots


# ---------- saved sheets ----------

class Sheets:
    def __init__(self, root: Path, studio: Studio):
        self.root, self.studio = root / "sheets", studio
        self.root.mkdir(parents=True, exist_ok=True)
        self.stencils = Stencils()
        self.lock = threading.RLock()
        self.all: dict[str, dict] = {}
        for f in self.root.glob("*.json"):
            try:
                s = json.loads(f.read_text())
                self.all[s["id"]] = s
            except (OSError, ValueError, KeyError):
                log.warning("skipping unreadable sheet %s", f)

    @property
    def pool(self) -> Executor:
        return self.studio.pool

    def picture(self, s: dict, pid: str) -> Picture | None:
        """Only from the sheet's own project: a sticker that is moved away leaves the sheet."""
        p = self.studio.pictures.get(pid)
        return p if p and p.project == s["project"] and p.status == "ready" and p.facts.get("content") else None

    def adopt(self, s: dict, project: str):
        with self.lock:
            s["project"] = project
            self._save(s)

    def _save(self, s: dict):
        s["revision"] += 1
        if s["id"] in self.all:  # not when it was deleted meanwhile
            save_json(self.root / f"{s['id']}.json", s)

    def live(self, s: dict) -> list[dict]:
        """The stickers whose picture is still there."""
        return [i for i in s["items"] if self.picture(s, i["picture"])]

    def create(self, ids: list[str], paper: str, project: str) -> dict:
        number = 1 + max((int(s["name"][6:]) for s in list(self.all.values()) if s["project"] == project and s["name"][:6] == "Sheet " and s["name"][6:].isdigit()), default=0)
        s = {"id": uuid.uuid4().hex[:12], "project": project, "name": f"Sheet {number}", "added": time.time(), "paper": paper,
             "gap_mm": 3.0, "corners": True, "pages": 1, "items": [], "revision": 0}
        with self.lock:
            self.add(s, ids, 3.0, save=False)
            self.all[s["id"]] = s
            self._save(s)
        return s

    def update(self, s: dict, change: dict):
        with self.lock:
            if "name" in change:
                change["name"] = clean_name(change["name"])
            s.update(change)
            s["pages"] = max([s["pages"], *(i["page"] for i in s["items"])])
            self._save(s)

    def copy(self, s: dict, project: str, ids: dict[str, str]):
        """For a copied project. `ids`: which picture became which."""
        with self.lock:
            new = json.loads(json.dumps(s))
            new |= {"id": uuid.uuid4().hex[:12], "project": project,
                    "items": [{**i, "picture": ids[i["picture"]]} for i in new["items"] if i["picture"] in ids]}
            self.all[new["id"]] = new
            self._save(new)

    def remove(self, s: dict):
        with self.lock:
            self.all.pop(s["id"], None)
            (self.root / f"{s['id']}.json").unlink(missing_ok=True)

    def add(self, s: dict, ids: list[str], size_in: float, save: bool = True):
        """Puts new stickers in free places; nothing that is there already moves."""
        with self.lock:
            fresh = [i for i in ids if self.picture(s, i)]
            if not fresh:
                raise Refused("Choose at least one finished sticker.")
            if len(s["items"]) + len(fresh) > MOST:
                raise Refused(f"A sheet holds up to {MOST} stickers.")
            blank = lambda: _empty(s["paper"], s["corners"])
            pages = [blank() for _ in range(s["pages"])]
            m = _margin(s["gap_mm"])
            for i, st in self._stencils(self.live(s)):
                solid = turned(st.solid, i["angle"])
                x, y = i["x"] - solid.shape[1] / FINE / 2, i["y"] - solid.shape[0] / FINE / 2
                # its squares do not line up with the page's: one more square of room
                _mark(pages[i["page"] - 1], _grow(_coarse(solid), m + 1).astype(np.float32), math.floor(x * GRID) - m - 1, math.floor(y * GRID) - m - 1)
            shapes = dict(zip(set(fresh), self.pool.map(lambda i: self._shape_of(i, size_in, s["gap_mm"]), set(fresh))))
            spots = pack([shapes[i] for i in fresh], pages, blank)
            for pid, spot in zip(fresh, spots):
                page, x, y, angle = spot or (0, im.PAPERS[s["paper"]][0] / 2, im.PAPERS[s["paper"]][1] / 2, 0)
                s["items"].append(self._item(pid, page + 1, x, y, size_in, angle))
            s["pages"] = max(len(pages), 1)
            if save:
                self._save(s)

    @staticmethod
    def _item(pid, page, x, y, size_in, angle) -> dict:
        return {"id": uuid.uuid4().hex[:10], "picture": pid, "page": page, "x": round(x, 4), "y": round(y, 4),
                "size_in": size_in, "angle": angle}

    def _shape_of(self, pid: str, size_in: float, gap_mm: float) -> _Shape:
        return _shape(self.stencils.get(self.studio.pictures[pid], size_in), gap_mm)

    def _stencils(self, items: list[dict]):
        """(item, stencil) pairs. Leaves out a picture that is removed at this very moment."""
        def one(i):
            try:
                return i, self.stencils.get(self.studio.pictures[i["picture"]], i["size_in"])
            except (KeyError, OSError, Refused):
                return None
        return [r for r in self.pool.map(one, items) if r]

    def arrange(self, s: dict, mode: str, size_in: float):
        """Lays everything out anew. keep: at their sizes. size: all this size. fit: as large as one page allows."""
        with self.lock:
            items = self.live(s)
            if not items:
                raise Refused("There is nothing on this sheet yet.")
            blank = lambda: _empty(s["paper"], s["corners"])

            def attempt(size, most_pages=99):
                want = {(i["picture"], size or i["size_in"]) for i in items}
                shapes = dict(zip(want, self.pool.map(lambda w: self._shape_of(*w, s["gap_mm"]), want)))
                pages: list = []
                return pack([shapes[i["picture"], size or i["size_in"]] for i in items], pages, blank, most_pages), size

            if mode == "fit":
                low, high, best = 0.75, max(im.PAPERS[s["paper"]]), None
                for _ in range(7):
                    size = round((low + high) / 2, 2)
                    tried = attempt(size, 1)
                    if None in tried[0]:
                        high = size
                    else:
                        low, best = size, tried
                spots, size = best or attempt(1.0)
            else:
                spots, size = attempt(size_in if mode == "size" else None)
            if None in spots:
                names = sorted({p.name for i, spot in zip(items, spots) if spot is None and (p := self.picture(s, i["picture"]))})
                raise Refused(f"Too big for the page: {', '.join(names[:5])}. Make it smaller first.")
            s["items"] = [
                {**i, "page": page + 1, "x": round(x, 4), "y": round(y, 4), "angle": angle, "size_in": size or i["size_in"]}
                for i, (page, x, y, angle) in zip(items, spots)]
            s["pages"] = max(i["page"] for i in s["items"])
            self._save(s)

    # ---------- looking at it ----------

    def brief(self, s: dict) -> dict:
        items = self.live(s)
        # a new number for every change, also in the pictures or which of them are here: the browser
        # keeps a preview by it
        there = [(p.id, p.revision) for i in items if (p := self.studio.pictures.get(i["picture"]))]
        stamp = zlib.crc32(json.dumps([s["revision"], there]).encode())
        return {"id": s["id"], "project": s["project"], "name": s["name"], "pages": s["pages"], "count": len(items), "revision": stamp,
                "pictures": sorted({i["picture"] for i in items})}

    def full(self, s: dict) -> dict:
        """With real sizes, and what would go wrong when printing and cutting."""
        with self.lock:
            s = json.loads(json.dumps(s))
        placed = self._stencils(self.live(s))
        W, H = (round(v * FINE) for v in im.PAPERS[s["paper"]])
        out, pages = [], []
        for page in range(1, s["pages"] + 1):
            here = [(i, st) for i, st in placed if i["page"] == page]
            taken = np.zeros((H, W), np.uint16)
            spots, touching = [], set()
            for n, (i, st) in enumerate(here, 1):
                solid = turned(st.solid, i["angle"])
                h, w = solid.shape
                x, y = round(i["x"] * FINE - w / 2), round(i["y"] * FINE - h / 2)
                ys, xs = np.flatnonzero(solid.any(1)), np.flatnonzero(solid.any(0))
                box = (x + xs[0], y + ys[0], x + xs[-1] + 1, y + ys[-1] + 1)
                spots.append(box)
                x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, W), min(y + h, H)
                corner = False
                if x1 > x0 and y1 > y0:
                    mine = solid[y0 - y:y1 - y, x0 - x:x1 - x] > 0
                    # half a millimetre apart still counts as touching: it would cut as one
                    near = cv2.dilate(mine.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
                    others = set(np.unique(taken[y0:y1, x0:x1][near]).tolist()) - {0}
                    if others:
                        touching |= {n, *others}
                    taken[y0:y1, x0:x1][mine] = n
                    if s["corners"]:
                        c = round(CORNER * FINE) - 2
                        yy, xx = np.nonzero(mine)
                        yy, xx = yy + y0, xx + x0
                        corner = bool((((yy < c) | (yy >= H - c)) & ((xx < c) | (xx >= W - c))).any())
                out.append({**i, "w": round(st.size[0], 4), "h": round(st.size[1], 4), "touches": False, "corner": corner,
                            "outside": bool(box[0] < -1 or box[1] < -1 or box[2] > W + 1 or box[3] > H + 1)})
            for n in touching:
                out[len(out) - len(here) + n - 1]["touches"] = True
            if spots:
                b = np.array(spots)
                x0, y0, x1, y1 = max(b[:, 0].min(), 0), max(b[:, 1].min(), 0), min(b[:, 2].max(), W), min(b[:, 3].max(), H)
                pages.append({"width_in": round(max(x1 - x0, 0) / FINE, 2), "height_in": round(max(y1 - y0, 0) / FINE, 2)})
            else:
                pages.append({"width_in": 0, "height_in": 0})
        return {**self.brief(s), **{k: s[k] for k in ("paper", "gap_mm", "corners")}, "items": out, "page_sizes": pages}

    def draw(self, s: dict, page: int, dpi: float, whole: bool = False) -> Image.Image:
        """One page, cropped to what is on it unless `whole`."""
        W, H = (round(v * dpi) for v in im.PAPERS[s["paper"]])
        items = [i for i in self.live(s) if i["page"] == page]
        want = {(i["picture"], i["size_in"]) for i in items}
        make = lambda w: drawn(self.studio.pictures[w[0]], w[1], dpi)[0]
        # a few at a time: at 300 dpi each one is large
        made = dict(zip(want, self.pool.map(make, want)))
        sheet = Image.new("RGBA", (W, H))
        for i in items:
            one = made[i["picture"], i["size_in"]]
            if i["angle"]:
                # Pillow keeps see-through edges clean only when the colours are premultiplied
                one = one.convert("RGBa").rotate(-i["angle"], Image.BICUBIC, expand=True).convert("RGBA")
            x, y = round(i["x"] * dpi - one.width / 2), round(i["y"] * dpi - one.height / 2)
            cut = (max(-x, 0), max(-y, 0), min(one.width, W - x), min(one.height, H - y))
            if cut[2] > cut[0] and cut[3] > cut[1]:
                sheet.alpha_composite(one, (max(x, 0), max(y, 0)), cut)
        box = None if whole else im.content_box(np.asarray(sheet.getchannel("A")))
        return sheet.crop(box) if box else sheet
