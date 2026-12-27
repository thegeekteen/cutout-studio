import numpy as np
import pytest
from PIL import Image

from app import imaging as im

BASE = {"outline": True, "outline_mm": 5.0, "color": "#ffffff", "fill_holes": True, "size_in": 4.0, "paper": "letter"}


def art(draw, w=600, h=900):
    a = np.zeros((h, w, 4), np.uint8)
    draw(a)
    return Image.fromarray(a)


def solid(a):
    a[:] = (200, 30, 30, 255)


@pytest.mark.parametrize("outline", [True, False])
@pytest.mark.parametrize("size_in", [2.0, 6.5])
def test_finished_png_measures_exactly_what_was_asked(outline, size_in):
    s = BASE | {"outline": outline, "size_in": size_in}
    pic = art(solid)
    size = im.finished_size(*pic.size, s)
    out, n = im.render(pic, size, s, 300)
    assert max(size) == pytest.approx(size_in)
    assert max(out.size) == round(size_in * 300)
    assert n == 1
    # nothing cut off, nothing left over: every side is touched
    box = out.getchannel("A").point(lambda v: 255 * (v > 127)).getbbox()
    assert box[0] <= 2 and box[1] <= 2 and box[2] >= out.width - 2 and box[3] >= out.height - 2


def test_outline_is_as_thick_as_asked():
    s = BASE | {"outline_mm": 5.0}
    out, _ = im.render(art(solid), im.finished_size(600, 900, s), s, 300)
    row = np.asarray(out)[out.height // 2]
    white = np.flatnonzero(row[:, 1] < 100)[0]  # first red pixel
    assert white == pytest.approx(5 / 25.4 * 300, abs=2)


@pytest.mark.parametrize("w,h", [(600, 900), (900, 600), (500, 500), (100, 2000)])
@pytest.mark.parametrize("paper", ["letter", "a4"])
@pytest.mark.parametrize("mm", [0.5, 10])
def test_fit_to_page_is_the_largest_that_fits(w, h, paper, mm):
    s = BASE | {"size_in": None, "paper": paper, "outline_mm": mm}
    a, b = im.finished_size(w, h, s)
    assert im.fits(a, b, paper)
    assert not im.fits(a * 1.01, b * 1.01, paper)


def test_too_big_is_reported():
    assert not im.fits(7.6, 7.6, "letter")
    assert im.fits(9.9, 7.4, "letter")  # turned on its side


def ring(a):
    a[100:500, 100:500] = (0, 0, 200, 255)
    a[200:400, 200:400] = 0


def test_gap_filled_or_cut_out():
    pic = art(ring, 600, 600).crop((100, 100, 500, 500))
    middle = {}
    for fill in (True, False):
        s = BASE | {"fill_holes": fill, "outline_mm": 2.0}
        out, n = im.render(pic, im.finished_size(400, 400, s), s, 300)
        middle[fill] = out.getpixel((out.width // 2, out.height // 2))
        assert n == 1
    assert middle[True] == (255, 255, 255, 255)
    assert middle[False][3] == 0


def two(a):
    a[:, :100] = a[:, 160:260] = (0, 100, 0, 255)


def test_pieces_join_when_the_outline_reaches():
    pic = art(two, 260, 400)
    count = lambda **s: im.render(pic, im.finished_size(260, 400, BASE | s), BASE | s, 200)[1]
    assert count(outline=False) == 2
    assert count(outline_mm=0.5) == 2
    assert count(outline_mm=10) == 1


def scene():
    """Red block on a pale checkerboard, with a thin dark tail and a soft grey shadow."""
    y, x = np.mgrid[:800, :800]
    rgb = np.where((((y // 20) + (x // 20)) % 2)[..., None], 255, 238).astype(np.uint8).repeat(3, 2)
    rgb[700:740, 200:600] = 215          # shadow
    rgb[200:600, 300:500] = (200, 40, 40)
    rgb[400:412, 100:300] = 20           # tail
    mask = np.zeros((800, 800), np.float32)
    mask[200:600, 300:500] = 1
    return rgb, mask


def test_colour_finds_the_tail_but_not_shadow_or_checkerboard():
    rgb, a = scene()
    c = im.by_colour(rgb, a)
    assert c.plain
    assert c.smart[405, 200] > 0.9
    assert c.smart[720, 400] == 0
    assert c.smart[50:150, 50:750].max() == 0
    boxes = im.missing_parts(a, c)
    assert len(boxes) == 1
    x0, y0, x1, y1 = boxes[0]
    assert x0 <= 100 and x1 >= 285 and y0 <= 400 and y1 >= 412


def test_brush():
    rgb, a = scene()
    smart = im.by_colour(rgb, a).smart
    base = im.with_clean_colours(rgb, a)
    line = {"points": [[50, 203], [140, 203]], "radius": 20}  # editor is half size
    run = lambda *s: im.apply_strokes(rgb, base, smart, list(s), 2.0)[..., 3]
    assert run()[405, 200] == 0
    got = run({"mode": "restore", "smart": True, **line})
    assert got[405, 200] == 255 and got[380, 200] == 0          # tail back, background not
    got = run({"mode": "restore", "smart": False, **line})
    assert got[405, 200] == 255 and got[380, 200] == 255        # plain brush takes everything
    got = run({"mode": "restore", "smart": True, **line}, {"mode": "erase", **line})
    assert got[405, 200] == 0                                   # later strokes win
    got = run({"mode": "restore", "smart": True, "box": [45, 190, 155, 215]})
    assert got[405, 200] == 255 and got[385, 200] == 0
    assert (run({"mode": "erase", "points": [[-50, -50]], "radius": 5}) == base[..., 3]).all()


def test_specks_go():
    a = np.zeros((500, 500), np.float32)
    a[100:400, 100:400] = 1
    a[10:20, 10:20] = 1
    out = im.drop_specks(a)
    assert out[15, 15] == 0 and out[200, 200] == 1
    assert (im.drop_specks(np.zeros((9, 9), np.float32)) == 0).all()
