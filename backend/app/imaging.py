"""Everything done to a picture after the two models: cutout, brush strokes, outline, sizes.

Arrays are HxW or HxWx4. "Master" is the enlarged picture (3000 px on the long side); all
lasting results are kept at that size and scaled to the finished size only when rendering.
"""
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image

DPI = 300
MM = 1 / 25.4
PAPERS = {"letter": (7.44, 9.94), "a4": (7.2, 10.62)}  # largest Print Then Cut area, inches
MAX_IN = 23.0
FIT_MARGIN = 0.02  # "fit to page" stays this far inside, so rounding in Design Space cannot tip it over


# ---------- cutout ----------

def crisp(mask: np.ndarray) -> np.ndarray:
    """A soft edge gives the Cricut a ragged cut, so squeeze the model's edge."""
    return np.clip((mask.astype(np.float32) - 0.25) / 0.5, 0, 1)


def drop_specks(a: np.ndarray, floor: int = 400, share: float = 0.002) -> np.ndarray:
    n, lab, stats, _ = cv2.connectedComponentsWithStats((a > 0.1).astype(np.uint8), connectivity=4)
    if n < 2:
        return a
    area = stats[:, cv2.CC_STAT_AREA]
    keep = area >= max(floor, area[1:].max() * share)
    keep[0] = False
    return np.where(keep[lab], a, 0).astype(np.float32)


def fill_small_holes(solid: np.ndarray, below: float) -> np.ndarray:
    """Fill enclosed gaps smaller than `below` pixels. The open background is never filled."""
    n, lab, stats, _ = cv2.connectedComponentsWithStats((~solid).astype(np.uint8), connectivity=4)
    h, w = solid.shape
    x, y, bw, bh, area = stats.T
    small = (area < below) & (x > 0) & (y > 0) & (x + bw < w) & (y + bh < h)
    small[0] = False  # label 0 is the solid part
    return solid | small[lab]


def with_clean_colours(rgb: np.ndarray, a: np.ndarray) -> np.ndarray:
    """RGBA with the old background colour taken out of the see-through edge pixels."""
    from pymatting import estimate_foreground_ml

    fg = estimate_foreground_ml(rgb.astype(np.float32) / 255, a.astype(np.float32))
    out = np.dstack([(v.clip(0, 1) * 255).round().astype(np.uint8) for v in (fg, a)])
    out[out[..., 3] == 0] = 0
    return out


# ---------- telling background from subject by colour ----------

@dataclass
class Colours:
    smart: np.ndarray  # 0..1: how surely this pixel is NOT background, going by colour alone
    plain: bool        # the background is plain enough for `smart` to mean something


def by_colour(rgb: np.ndarray, a: np.ndarray) -> Colours:
    """Compare every pixel with the background colours found along the picture's border.

    Two background colours are allowed, and every mix of them, because of checkerboards. A
    moderately darker, colourless pixel counts as background too: that is a floor shadow.
    """
    h, w = a.shape
    lab = cv2.cvtColor(rgb.astype(np.float32) / 255, cv2.COLOR_RGB2Lab)
    m = max(round(max(h, w) * 0.02), 2)
    edge = np.zeros((h, w), bool)
    edge[:m] = edge[-m:] = True
    edge[:, :m] = edge[:, -m:] = True
    sample = lab[edge & (a < 0.02)]
    if len(sample) < 500:
        sample = lab[a < 0.02]
    if len(sample) < 500:
        return Colours(np.ones((h, w), np.float32), False)
    sample = sample[:: max(len(sample) // 20000, 1)].astype(np.float32)
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 0.5)
    cv2.setRNGSeed(1)
    _, who, (c0, c1) = cv2.kmeans(sample, 2, None, crit, 3, cv2.KMEANS_PP_CENTERS)
    if min(np.mean(who == 0), np.mean(who == 1)) < 0.05:  # a few stray pixels are not a second colour
        c0 = c1 = np.median(sample, axis=0)

    def score(px):
        line = c1 - c0
        t = np.clip(((px - c0) @ line) / max(float(line @ line), 1e-6), 0, 1)
        d = px - (c0 + t[..., None] * line)
        colour = np.hypot(d[..., 1], d[..., 2])
        darker, lighter = np.maximum(-d[..., 0] - 22, 0), np.maximum(d[..., 0] - 2, 0)
        return colour + 0.4 * darker + 1.5 * lighter

    plain = float(np.percentile(score(sample), 90)) < 6
    smart = np.clip((score(lab) - 6) / 10, 0, 1).astype(np.float32)
    smart = drop_specks(smart, floor=250, share=0)
    holes = fill_small_holes(smart > 0.5, 1500)  # pale highlights inside hair
    return Colours(np.where(holes, np.maximum(smart, holes), smart).astype(np.float32), plain)


def missing_parts(a: np.ndarray, c: Colours) -> list[list[int]]:
    """Boxes [x0, y0, x1, y1] around areas that do not look like background but were left out.

    Only areas touching the cutout count: a tail or a coil of hair is attached to somebody, while
    glare on a wall, a watermark or a thing in the background is not.
    """
    if not c.plain:
        return []
    h, w = a.shape
    near = cv2.dilate((a > 0.1).astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
    left_out = ((c.smart > 0.6) & ~near).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(left_out, connectivity=8)
    beside = cv2.dilate(near.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    attached = np.bincount(lab[beside], minlength=n) > 0
    least = max(700, float((a > 0.5).sum()) * 0.0003)
    pad = 24
    found = [
        (s[4], [max(int(s[0]) - pad, 0), max(int(s[1]) - pad, 0), min(int(s[0] + s[2]) + pad, w), min(int(s[1] + s[3]) + pad, h)])
        for s, on in zip(stats[1:], attached[1:]) if on and s[4] >= least
    ]
    return [box for _, box in sorted(found, key=lambda f: -f[0])[:6]]


# ---------- brush ----------

def _stroke_mask(shape, stroke: dict, k: float) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    if stroke.get("box"):
        x0, y0, x1, y1 = (round(v * k) for v in stroke["box"])
        cv2.rectangle(m, (x0, y0), (x1 - 1, y1 - 1), 255, -1)
        return m
    if stroke.get("area"):
        cv2.fillPoly(m, [np.round(np.float64(stroke["points"]) * k).astype(np.int32)], 255, cv2.LINE_AA)
        return m
    r = max(round(stroke["radius"] * k), 1)
    pts = [(round(x * k), round(y * k)) for x, y in stroke["points"]]
    for p in pts:
        cv2.circle(m, p, r, 255, -1, cv2.LINE_AA)
    for p, q in zip(pts, pts[1:]):
        cv2.line(m, p, q, 255, 2 * r + 1, cv2.LINE_AA)
    return m


def apply_strokes(rgb, base_rgba, smart, strokes: list[dict], k: float) -> np.ndarray:
    """Replay the brush on the untouched cutout. `k` turns editor pixels into master pixels."""
    if not strokes:
        return base_rgba
    a = base_rgba[..., 3].astype(np.float32) / 255
    touched = np.zeros(a.shape, bool)
    for s in strokes:
        m8 = _stroke_mask(a.shape, s, k)
        m = m8.astype(np.float32) / 255
        if s["mode"] == "erase":
            a *= 1 - m
        else:
            a = np.maximum(a, m * smart if s.get("smart") else m)
        touched |= m8 > 0
    ys, xs = np.flatnonzero(touched.any(1)), np.flatnonzero(touched.any(0))
    if not len(ys):
        return base_rgba
    # only the painted area needs its edge colours worked out again
    pad = 40
    y0, y1, x0, x1 = max(ys[0] - pad, 0), ys[-1] + pad, max(xs[0] - pad, 0), xs[-1] + pad
    fresh = with_clean_colours(rgb[y0:y1, x0:x1], a[y0:y1, x0:x1])
    out = base_rgba.copy()
    out[y0:y1, x0:x1] = np.where(touched[y0:y1, x0:x1, None], fresh, out[y0:y1, x0:x1])
    return out


def content_box(alpha: np.ndarray) -> tuple[int, int, int, int] | None:
    """x0, y0, x1, y1 of everything visible."""
    solid = alpha > 25
    ys, xs = np.flatnonzero(solid.any(1)), np.flatnonzero(solid.any(0))
    return (int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1) if len(ys) else None


# ---------- finished size ----------

def fits(w: float, h: float, paper: str) -> bool:
    pw, ph = PAPERS[paper]
    e = 0.005
    return (w <= pw + e and h <= ph + e) or (h <= pw + e and w <= ph + e)


@dataclass
class Finish:
    size: tuple[float, float]   # finished inches, outline included
    drawn: tuple[float, float]  # the size to draw it at before `zoom`
    zoom: float                 # makes up for what a smoothed outline loses at the tips


def finish(art: Image.Image, content: list[int], s: dict) -> Finish:
    drawn = finished_size(*content, s)
    if not s["outline"] or not s["smooth"]:
        return Finish(drawn, drawn, 1.0)
    dpi = 500 / max(drawn)
    small, _ = render(art, drawn, s, dpi)
    w, h = small.width / dpi, small.height / dpi
    if s["size_in"] is None:
        pw, ph = (v - FIT_MARGIN for v in PAPERS[s["paper"]])
        zoom = max(min(pw / w, ph / h), min(ph / w, pw / h))
    else:
        zoom = s["size_in"] / max(w, h)
    return Finish((w * zoom, h * zoom), drawn, zoom)


def finished_size(w: int, h: int, s: dict) -> tuple[float, float]:
    """Inches, outline included, of a cutout measuring w x h pixels, with an unsmoothed outline."""
    o = 2 * s["outline_mm"] * MM if s["outline"] else 0.0
    if s["size_in"] is None:
        pw, ph = (v - FIT_MARGIN - o for v in PAPERS[s["paper"]])
        k = max(min(pw / w, ph / h), min(ph / w, pw / h))
    else:
        k = max(s["size_in"] - o, 0.25) / max(w, h)
    return w * k + o, h * k + o


# ---------- rendering ----------

def render(art: Image.Image, size: tuple[float, float], s: dict, dpi: float) -> tuple[Image.Image, int]:
    """The finished sticker and how many pieces it cuts into. `art` is cropped to its content."""
    r = s["outline_mm"] * MM * dpi if s["outline"] else 0.0
    tw, th = max(round(size[0] * dpi), 1), max(round(size[1] * dpi), 1)
    aw, ah = max(round(size[0] * dpi - 2 * r), 1), max(round(size[1] * dpi - 2 * r), 1)
    art = art.resize((aw, ah), Image.LANCZOS)
    if not s["outline"]:
        return art, pieces(np.asarray(art.getchannel("A")) > 127)

    rounding = max(r / 2, 0.75 * MM * dpi)  # extra, so the blade meets no tight notches
    pad = int(np.ceil(r + rounding)) + 6
    full = Image.new("RGBA", (tw + 2 * pad, th + 2 * pad))
    full.paste(art, (pad + (tw - aw) // 2, pad + (th - ah) // 2))
    solid = np.asarray(full.getchannel("A")) > 127
    dist = lambda on: cv2.distanceTransform(on.astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    shape = dist(dist(~solid) <= r + rounding) > rounding
    # even when gaps are cut out, ones under 6 mm2 are too small for the blade
    shape = fill_small_holes(shape, np.inf if s["fill_holes"] else 6 * (MM * dpi) ** 2)
    if s["smooth"]:
        # rounds off bumps from stray hairs, but always keeps some outline around the picture itself
        soft = cv2.GaussianBlur(shape.astype(np.float32), (0, 0), s["smooth"] / 100 * 1.4 * r + 0.1)
        shape = (soft > 0.5) | (dist(~solid) <= 0.4 * r)
        if s["fill_holes"]:
            shape = fill_small_holes(shape, np.inf)
    sigma = max(0.34 * MM * dpi, 0.6)
    soft = cv2.GaussianBlur(shape.astype(np.float32), (0, 0), sigma)
    edge = np.clip((soft - 0.5) * 2.5 * sigma + 0.5, 0, 1)
    colour = tuple(int(s["color"][i:i + 2], 16) for i in (1, 3, 5))
    back = Image.new("RGBA", full.size, colour)
    back.putalpha(Image.fromarray((edge * 255).round().astype(np.uint8)))
    out = Image.alpha_composite(back, full)
    box = (pad, pad, pad + tw, pad + th)
    if s["smooth"]:
        ys, xs = np.flatnonzero((edge > 0.5).any(1)), np.flatnonzero((edge > 0.5).any(0))
        if len(ys):
            box = (int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1)
    return out.crop(box), pieces(edge > 0.5)


def pieces(solid: np.ndarray) -> int:
    n, _, stats, _ = cv2.connectedComponentsWithStats(solid.astype(np.uint8), connectivity=8)
    return int((stats[1:, cv2.CC_STAT_AREA] >= 4).sum())


# ---------- cut line ----------

def cut_line(alpha: np.ndarray, dpi: float) -> str:
    """An SVG of the line around everything solid, in real inches.

    Its outer edge is the picture's own edge, so in Design Space it lines up when centred on it.
    """
    h, w = alpha.shape
    solid = cv2.copyMakeBorder((alpha > 127).astype(np.uint8), 2, 2, 2, 2, cv2.BORDER_CONSTANT, value=0)
    solid = cv2.resize(solid, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
    found, _ = cv2.findContours(solid, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    lines = []
    for c in found:
        if len(c) < 24 or cv2.contourArea(c) < (0.04 * 2 * dpi) ** 2:  # under 1 mm: nothing a blade can do
            continue
        pts = _soften(c[:, 0].astype(np.float32), 5)
        pts = cv2.approxPolyDP(pts.reshape(-1, 1, 2), 0.5, True)[:, 0]
        pts = (pts + 0.5) / 2 - 2
        lines.append("M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + "Z")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w / dpi:.4f}in" height="{h / dpi:.4f}in" viewBox="0 0 {w} {h}">'
        f'<path d="{"".join(lines)}" fill="none" stroke="#ff0000" stroke-width="1" fill-rule="evenodd"/></svg>\n'
    )


def _soften(pts: np.ndarray, sigma: float) -> np.ndarray:
    """Takes the pixel steps out of a closed line."""
    n = int(sigma * 3)
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    k /= k.sum()
    around = np.concatenate([pts[-n:], pts, pts[:n]])
    return np.stack([np.convolve(around[:, i], k, "valid") for i in (0, 1)], 1).astype(np.float32)
