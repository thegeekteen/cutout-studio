import io
import json
import threading
import time
import zipfile

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import studio as st
from app.main import create_app


class FakeEngine:
    """Stands in for the two models: enlarges plainly, and calls everything red the subject."""
    device, ready, message = "cpu", True, None
    fail = False

    def __init__(self):
        self.jobs = []
        self.gate = threading.Event()
        self.gate.set()

    def fetch_models(self): ...
    def stop(self): ...

    def run(self, op, src, dst, progress=None, cancelled=None, size=None):
        self.jobs.append(op)
        self.gate.wait(20)
        if cancelled():
            raise RuntimeError("cancelled")
        if self.fail:
            raise RuntimeError("boom")
        im = Image.open(src).convert("RGB")
        if op == "upscale":
            im.resize(size).save(dst)
        else:
            a = np.asarray(im).astype(int)
            Image.fromarray(((a[..., 0] - a[..., 1] > 80) * 255).astype(np.uint8)).save(dst)


def picture(kind="JPEG", mode="RGB", size=(300, 400)):
    im = Image.new("RGB", size, "white")
    im.paste((200, 20, 20), (80, 80, 220, 320))
    im.paste((10, 10, 10), (20, 200, 80, 206))  # a tail the "model" misses
    b = io.BytesIO()
    im.convert(mode).save(b, kind)
    return b.getvalue()


@pytest.fixture(autouse=True)
def small(monkeypatch):
    monkeypatch.setattr(st, "MASTER", 800)
    monkeypatch.setattr(st, "BIG_ENOUGH", 700)
    monkeypatch.setattr(st, "EDITOR", 800)


@pytest.fixture
def engine():
    return FakeEngine()


@pytest.fixture
def web(tmp_path, engine):
    with TestClient(create_app(tmp_path, engine), base_url="http://localhost:8700") as c:
        c.project = project(c)
        yield c


def project(web, name="Party"):
    return web.post("/api/projects", json={"name": name}).json()["id"]


def pictures(web, of=None):
    r = web.get(f"/api/pictures?project={of or web.project}")
    assert r.status_code == 200, r.text
    return r.json()


def sheets(web, of=None):
    return web.get(f"/api/sheets?project={of or web.project}").json()["sheets"]


def new_sheet(web, ids, of=None):
    r = web.post("/api/sheets", json={"project": of or web.project, "ids": ids})
    assert r.status_code == 200, r.text
    return r.json()


def unzipped(web, url):
    r = web.get(url)
    assert r.status_code == 200, r.text
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert z.testzip() is None
    return z


def add(web, *files, kind="sticker", to=None):
    r = web.post(f"/api/pictures?project={to or web.project}&kind={kind}", files=[("files", f) for f in files])
    assert r.status_code == 200
    return r.json()


def wait(web, pid, status="ready"):
    for _ in range(400):
        p = web.get(f"/api/pictures/{pid}").json()
        if p["status"] == status:
            return p
        time.sleep(0.05)
    raise AssertionError(p)


def opened(r):
    assert r.status_code == 200, r.text
    return Image.open(io.BytesIO(r.content))


def test_from_picture_to_download(web):
    got = add(web, ("Mickey.jpg", picture()), ("notes.jpg", b"hello"), ("x.gif", picture("GIF")))
    assert [r["name"] for r in got["rejected"]] == ["notes.jpg", "x.gif"]
    p = wait(web, got["pictures"][0]["id"])
    assert (p["name"], p["pieces"], p["fits_page"], p["error"]) == ("Mickey", 1, True, None)
    assert len(p["missing"]) == 1

    r = web.get(f"/api/pictures/{p['id']}/download")
    im = opened(r)
    assert 'filename="Mickey.png"' in r.headers["content-disposition"]
    assert im.mode == "RGBA" and round(im.info["dpi"][0]) == 300
    assert im.size == pytest.approx((p["width_in"] * 300, p["height_in"] * 300), abs=3)

    r = web.patch(f"/api/pictures/{p['id']}", json={"settings": {"size_in": 3}})
    assert r.json()["height_in"] == pytest.approx(3, abs=0.01) and r.json()["revision"] > p["revision"]
    assert max(opened(web.get(f"/api/pictures/{p['id']}/download")).size) == pytest.approx(900, abs=3)
    assert max(opened(web.get(f"/api/pictures/{p['id']}/preview.png")).size) == pytest.approx(1000, abs=3)


def test_brush_survives_a_restart_and_can_be_undone(web, tmp_path, engine):
    p = wait(web, add(web, ("a.png", picture("PNG")))["pictures"][0]["id"])
    url = f"/api/pictures/{p['id']}"
    before = p["width_in"] / p["height_in"]
    box = {"mode": "restore", "smart": True, "box": p["missing"][0]}
    after = web.put(f"{url}/strokes", json={"strokes": [box]}).json()
    assert after["width_in"] / after["height_in"] > before * 1.1 and after["strokes_count"] == 1
    with TestClient(create_app(tmp_path, engine), base_url="http://localhost:8700") as again:
        assert again.get(url).json()["width_in"] == after["width_in"]
        assert len(again.get(f"{url}/strokes").json()["strokes"]) == 1
    assert web.patch(url, json={"nothing_missing": True}).json()["missing"] == []
    undone = web.put(f"{url}/strokes", json={"strokes": []}).json()
    assert undone["width_in"] == p["width_in"]


def test_erasing_everything_is_not_a_crash(web):
    p = wait(web, add(web, ("a.png", picture("PNG")))["pictures"][0]["id"])
    url = f"/api/pictures/{p['id']}"
    r = web.put(f"{url}/strokes", json={"strokes": [{"mode": "erase", "box": [0, 0, 5000, 5000]}]})
    assert r.status_code == 200 and r.json()["width_in"] is None and r.json()["pieces"] == 0
    assert web.get(f"{url}/preview.png").status_code == 200
    assert web.get(f"{url}/download").status_code == 409


def test_settings_for_several_and_zip(web):
    ids = [p["id"] for p in add(web, ("hero.jpg", picture()), ("hero.jpg", picture()), ("Ünï.jpg", picture()))["pictures"]]
    for i in ids:
        wait(web, i)
    web.patch(f"/api/pictures/{ids[1]}", json={"settings": {"outline_mm": 2}})
    s = pictures(web)["defaults"]["sticker"] | {"size_in": 2, "color": "#ff0000"}
    some = lambda ids, change: web.patch("/api/settings", json={"project": web.project, "kind": "sticker", "ids": ids, "settings": change})
    got = some(ids, {"size_in": 2, "color": "#ff0000"}).json()
    assert [p["settings"]["outline_mm"] for p in got["pictures"]] == [5, 2, 5]  # its own thickness stays
    assert some(ids, {"color": "red"}).status_code == 422
    assert {p["settings"]["color"] for p in got["pictures"]} == {"#ff0000"} and got["defaults"]["sticker"] == s
    got = some(ids[2:], {"smooth": 0}).json()     # the others are left alone
    assert [p["settings"]["smooth"] for p in got["pictures"]] == [50, 50, 0]
    some(ids[2:], {"smooth": 50})
    r = web.get(f"/api/download.zip?project={web.project}")
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert z.testzip() is None
    assert sorted(z.namelist()) == ["hero (2).png", "hero.png", "Ünï.png"]
    assert max(Image.open(z.open("hero.png")).size) == pytest.approx(600, abs=3)
    new = add(web, ("later.jpg", picture()))["pictures"][0]
    assert new["settings"] == s


def test_transparent_and_large_pictures_skip_the_models(web, engine):
    im = Image.new("RGBA", (750, 500), (0, 0, 0, 0))
    im.paste((0, 90, 200, 255), (100, 100, 600, 400))
    b = io.BytesIO()
    im.save(b, "PNG")
    p = wait(web, add(web, ("logo.png", b.getvalue()))["pictures"][0]["id"])
    assert engine.jobs == [] and p["missing"] == [] and p["pieces"] == 1
    web.patch(f"/api/pictures/{p['id']}", json={"settings": {"outline": False, "size_in": 5}})
    out = opened(web.get(f"/api/pictures/{p['id']}/download"))
    assert out.size == pytest.approx((1500, 900), abs=8)
    assert out.getpixel((750, 450)) == pytest.approx((0, 90, 200, 255), abs=2)


def test_odd_files(web):
    got = add(web, ("cmyk.jpg", picture("JPEG", "CMYK")), ("grey.webp", picture("WEBP")), ("palette.png", picture("PNG", "P")))
    assert got["rejected"] == []
    assert wait(web, got["pictures"][0]["id"])["pieces"] == 1


def test_failure_and_retry(web, engine):
    engine.fail = True
    p = wait(web, add(web, ("a.jpg", picture()))["pictures"][0]["id"], "failed")
    assert "boom" in p["error"]
    assert web.get(f"/api/pictures/{p['id']}/preview.png").status_code == 409
    engine.fail = False
    web.post(f"/api/pictures/{p['id']}/retry")
    wait(web, p["id"])


def test_rename_delete_and_bad_input(web):
    a, b = add(web, ("a.jpg", picture()), ("b.jpg", picture()))["pictures"]
    url = f"/api/pictures/{a['id']}"
    assert web.patch(url, json={"name": "b"}).json()["name"] == "b (2)"
    web.patch(url, json={"name": "../x"})
    assert "/" not in web.get(url).json()["name"]
    assert web.patch(url, json={"settings": {"outline_mm": 99}}).status_code == 422
    assert web.patch(url, json={"settings": {"color": "red"}}).status_code == 422
    assert web.patch(url, json={"settings": {"nope": 1}}).status_code == 422
    wait(web, a["id"])
    assert web.put(f"{url}/strokes", json={"strokes": [{"mode": "erase"}]}).status_code == 422
    assert web.delete(url).status_code == 204
    assert web.get(url).status_code == 404


def test_other_websites_are_refused(web):
    assert web.get("/api/projects", headers={"host": "evil.example"}).status_code == 403
    assert web.delete(f"/api/projects/{web.project}", headers={"origin": "https://evil.example"}).status_code == 403
    assert web.get("/api/projects", headers={"origin": "http://localhost:8700"}).status_code == 200


def test_remove_many_and_cancel(web, engine, tmp_path):
    engine.gate.clear()                       # the first picture hangs in the model
    ids = [p["id"] for p in add(web, *[(f"{i}.jpg", picture()) for i in range(5)])["pictures"]]
    wait(web, ids[0], "processing")
    t = time.time()
    assert web.post("/api/pictures/remove", json={"ids": ids[:3] + ["unknown"]}).status_code == 204
    assert time.time() - t < 0.5              # does not wait for the step that is running
    assert [p["id"] for p in pictures(web)["pictures"]] == ids[3:]
    engine.gate.set()
    wait(web, ids[3])
    wait(web, ids[4])
    for _ in range(50):
        left = {f.name for f in (tmp_path / "pictures").iterdir()}
        if left == set(ids[3:]):
            break
        time.sleep(0.1)
    assert left == set(ids[3:])               # nothing stays behind on the disk


def solid_parts(im, dpi=300):
    import cv2
    a = (np.asarray(im.getchannel("A")) > 127).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(a, connectivity=8)
    return n - 1, lab


@pytest.fixture
def three(web):
    ids = [p["id"] for p in add(web, ("a.jpg", picture()), ("b.jpg", picture(size=(400, 300))), ("c.jpg", picture()))["pictures"]]
    for i in ids:
        wait(web, i)
    return ids


def pages_of(web, sheet):
    r = web.get(f"/api/sheets/{sheet['id']}/download?svg=true")
    z = zipfile.ZipFile(io.BytesIO(r.content))
    return {n: z.read(n) for n in sorted(z.namelist())}


@pytest.mark.parametrize("gap,mode", [(3, {"mode": "size", "size_in": 2.5}), (0, {"mode": "size", "size_in": 4}), (5, {"mode": "fit"})])
def test_arranged_stickers_never_overlap(web, three, gap, mode):
    import cv2
    s = new_sheet(web, three * 4)
    web.patch(f"/api/sheets/{s['id']}", json={"gap_mm": gap})
    s = web.post(f"/api/sheets/{s['id']}/arrange", json=mode).json()
    assert len(s["items"]) == 12 and not any(i["touches"] or i["corner"] or i["outside"] for i in s["items"])
    if mode["mode"] == "fit":
        assert s["pages"] == 1 and s["items"][0]["size_in"] > 1.5
    files = pages_of(web, s)
    pngs = [v for k, v in files.items() if k.endswith(".png")]
    svgs = [v for k, v in files.items() if k.endswith(".svg")]
    assert len(pngs) == len(svgs) == s["pages"]
    for n, (png, svg, size) in enumerate(zip(pngs, svgs, s["page_sizes"]), 1):
        im = Image.open(io.BytesIO(png))
        assert im.width <= 2232 and im.height <= 2982
        assert im.size == pytest.approx((size["width_in"] * 300, size["height_in"] * 300), abs=8)
        count, lab = solid_parts(im)
        assert count == sum(i["page"] == n for i in s["items"]) == svg.decode().count("M")
        for k in range(1, count + 1):         # and the gap around it is really there
            away = cv2.distanceTransform((lab != k).astype(np.uint8), cv2.DIST_L2, 5)
            others = away[(lab > 0) & (lab != k)]
            assert not len(others) or others.min() >= gap / 25.4 * 300 - 2


def test_a_sheet_is_kept_with_every_change(web, three, tmp_path, engine):
    s = new_sheet(web, three)
    items = s["items"]
    items[0] |= {"x": 3.5, "y": 8, "angle": 33.5, "size_in": 2}
    got = web.patch(f"/api/sheets/{s['id']}", json={"name": "Party", "items": items, "pages": 2}).json()
    with TestClient(create_app(tmp_path, engine), base_url="http://localhost:8700") as again:
        back = again.get(f"/api/sheets/{s['id']}").json()
        assert back["name"] == "Party" and back["pages"] == 2
        assert back["items"] == got["items"] and back["items"][0]["angle"] == 33.5
        assert [q["name"] for q in sheets(again, web.project)] == ["Party"]
    assert web.get(f"/api/sheets/{s['id']}/preview.png").status_code == 200
    assert web.delete(f"/api/sheets/{s['id']}").status_code == 204
    assert sheets(web) == []
    assert not list((tmp_path / "sheets").iterdir())


def test_a_moved_sticker_prints_where_it_was_put(web, three):
    s = new_sheet(web, three[:1])
    im = opened(web.get(f"/api/pictures/{three[0]}/sticker.png?size=3"))   # what the editor shows
    assert im.width / im.height == pytest.approx(s["items"][0]["w"] / s["items"][0]["h"], abs=0.01)
    one = s["items"][0] | {"x": 4, "y": 5, "angle": 0}
    two = one | {"id": "second", "x": 2, "y": 2, "angle": 90}
    s = web.patch(f"/api/sheets/{s['id']}", json={"items": [one, two]}).json()
    im = opened(web.get(f"/api/sheets/{s['id']}/download"))
    count, lab = solid_parts(im)
    assert count == 2
    mids = sorted((np.mean(np.nonzero((lab == k).any(0))), np.mean(np.nonzero((lab == k).any(1)))) for k in (1, 2))
    assert (mids[1][0] - mids[0][0], mids[1][1] - mids[0][1]) == pytest.approx((600, 900), abs=4)


def test_problems_are_reported(web, three):
    s = new_sheet(web, three)
    a, b, c = s["items"]
    a |= {"x": 3.5, "y": 3, "angle": 0}
    b |= {"x": 4.0, "y": 3.5, "angle": 0}
    c |= {"x": 7.0, "y": 9.5, "angle": 0}
    a, b, c = web.patch(f"/api/sheets/{s['id']}", json={"items": [a, b, c]}).json()["items"]
    assert (a["touches"], b["touches"], c["touches"]) == (True, True, False)
    assert c["outside"] and c["corner"] and not a["outside"] and not a["corner"]
    r = web.post(f"/api/sheets/{s['id']}/arrange", json={"mode": "size", "size_in": 20})
    assert r.status_code == 409 and "Too big" in r.json()["detail"]
    assert web.patch(f"/api/sheets/{s['id']}", json={"items": [a | {"size_in": 99}]}).status_code == 422


def test_adding_moves_nothing_and_removed_pictures_leave(web, three):
    s = new_sheet(web, three[:2])
    turned = [s["items"][0] | {"angle": 20, "x": 3.5, "y": 2.5}, s["items"][1] | {"x": 3.5, "y": 7}]
    web.patch(f"/api/sheets/{s['id']}", json={"items": turned})
    got = web.post(f"/api/sheets/{s['id']}/add", json={"ids": [three[2]] * 5, "size_in": 2}).json()
    keep = ("id", "x", "y", "angle", "page")
    assert [[i[k] for k in keep] for i in got["items"][:2]] == [[i[k] for k in keep] for i in turned]
    assert len(got["items"]) == 7 and not any(i["touches"] for i in got["items"])
    web.delete(f"/api/pictures/{three[2]}")
    assert len(web.get(f"/api/sheets/{s['id']}").json()["items"]) == 2
    web.post("/api/pictures/remove", json={"ids": three})
    assert web.get(f"/api/sheets/{s['id']}/download").status_code == 409
    assert web.get(f"/api/sheets/{s['id']}/preview.png").status_code == 200


def test_cut_lines_and_chosen_downloads(web):
    ids = [p["id"] for p in add(web, ("a.jpg", picture()), ("b.jpg", picture()))["pictures"]]
    for i in ids:
        wait(web, i)
    r = web.get(f"/api/pictures/{ids[0]}/cut.svg")
    assert r.headers["content-type"].startswith("image/svg") and 'filename="a.svg"' in r.headers["content-disposition"]
    z = zipfile.ZipFile(io.BytesIO(web.get(f"/api/download.zip?project={web.project}&svg=true&ids={ids[1]}").content))
    assert sorted(z.namelist()) == ["b.png", "b.svg"]


def test_next_picture_starts_while_one_is_being_finished(web, engine, monkeypatch):
    go, real = threading.Event(), st.im.by_colour
    monkeypatch.setattr(st.im, "by_colour", lambda *a: (go.wait(20), real(*a))[1])
    a, b = (p["id"] for p in add(web, ("a.png", picture("PNG")), ("b.png", picture("PNG")))["pictures"])
    for _ in range(200):
        if len(engine.jobs) == 4:
            break
        time.sleep(0.02)
    assert engine.jobs == ["upscale", "mask"] * 2  # both are done with the models, neither is finished
    assert web.get(f"/api/pictures/{a}").json()["status"] == "processing"
    go.set()
    wait(web, a), wait(web, b)


def test_failure_while_finishing_is_shown_and_can_be_retried(web, monkeypatch):
    real = st.im.by_colour
    monkeypatch.setattr(st.im, "by_colour", lambda *a: 1 / 0)
    pid = add(web, ("a.png", picture("PNG")))["pictures"][0]["id"]
    assert "zero" in wait(web, pid, "failed")["error"]
    monkeypatch.setattr(st.im, "by_colour", real)
    assert web.post(f"/api/pictures/{pid}/retry").status_code == 200
    wait(web, pid)


# ---------- photos ----------

def photo(web, data=None, name="cat.jpg", **settings):
    if settings:
        web.patch("/api/settings", json={"project": web.project, "kind": "photo", "ids": [], "settings": settings})
    return wait(web, add(web, (name, data or picture()), kind="photo")["pictures"][0]["id"])


def test_photo_is_only_improved(web, engine):
    p = photo(web)
    assert engine.jobs == ["upscale"]
    assert (p["kind"], p["input"], p["output"], p["see_through"], p["editor_width"]) == ("photo", [300, 400], [1200, 1600], False, None)
    url = f"/api/pictures/{p['id']}"
    r = web.get(f"{url}/download")
    assert opened(r).format == "JPEG" and opened(r).size == (1200, 1600) and 'filename="cat.jpg"' in r.headers["content-disposition"]
    assert opened(web.get(f"{url}/look.webp?most=400")).size == (300, 400)
    assert opened(web.get(f"{url}/before.png")).size == (300, 400)
    for path in ("preview.png", "sticker.png?size=3", "cut.svg", "base.png"):
        assert web.get(f"{url}/{path}").status_code == 409
    assert web.post("/api/sheets", json={"project": web.project, "ids": [p["id"]]}).status_code == 409
    # half the size needs no model, and neither does going back to the original
    for quality, size in ((2, (600, 800)), (1, (300, 400))):
        assert web.patch(url, json={"settings": {"quality": quality}}).json()["status"] == "ready"
        assert opened(web.get(f"{url}/download")).size == size
    assert engine.jobs == ["upscale"]


def test_photo_background_is_done_only_when_asked(web, engine):
    p = photo(web, quality=1)
    url = f"/api/pictures/{p['id']}"
    assert engine.jobs == []
    assert web.patch(url, json={"settings": {"background": "remove"}}).json()["status"] != "ready"
    p = wait(web, p["id"])
    assert engine.jobs == ["mask"] and p["see_through"] and not p["fresh"] and max(p["editor_width"], p["editor_height"]) == 800
    out = opened(web.get(f"{url}/download"))
    assert out.format == "PNG" and out.size == (300, 400) and out.getpixel((5, 5))[3] == 0
    assert out.getpixel((150, 200)) == pytest.approx((200, 20, 20, 255), abs=6)
    # a colour is only paint; more quality later keeps the brush work
    box = {"mode": "erase", "box": [0, 0, 5000, 400]}
    assert web.put(f"{url}/strokes", json={"strokes": [box]}).status_code == 200
    web.patch(url, json={"settings": {"background": "color", "color": "#0000ff", "quality": 2}})
    wait(web, p["id"])
    assert engine.jobs == ["mask", "upscale"]
    out = opened(web.get(f"{url}/download"))
    assert out.format == "JPEG" and out.size == (600, 800)
    assert out.getpixel((300, 200)) == pytest.approx((0, 0, 255), abs=6)
    assert out.getpixel((300, 600)) == pytest.approx((200, 20, 20), abs=6)


def test_improved_logo_stays_see_through(web, engine):
    im = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
    im.paste((0, 90, 200, 255), (40, 20, 160, 80))
    b = io.BytesIO()
    im.save(b, "PNG")
    p = photo(web, b.getvalue(), "logo.png")
    assert engine.jobs == ["upscale"] and p["see_through"]
    out = opened(web.get(f"/api/pictures/{p['id']}/download"))
    assert out.size == (800, 400) and out.getpixel((3, 3))[3] == 0 and out.getpixel((400, 200)) == pytest.approx((0, 90, 200, 255), abs=3)


def test_very_large_photo_stays_within_the_limits(web, engine, monkeypatch):
    monkeypatch.setattr(st, "PHOTO_MOST", 700 * 700)
    p = photo(web)
    assert p["output"] == [606, 808]                # as far as the limit goes, not four times
    monkeypatch.setattr(st, "PHOTO_LARGE", 100 * 100)
    engine.jobs.clear()
    assert photo(web, name="b.jpg")["output"] == [300, 400] and engine.jobs == []


def test_sticker_made_of_a_photo(web, engine):
    p = photo(web, background="remove")
    url = f"/api/pictures/{p['id']}"
    web.put(f"{url}/strokes", json={"strokes": [{"mode": "erase", "box": [0, 0, 5000, 400]}]})
    engine.jobs.clear()
    s = web.post(f"{url}/sticker").json()
    assert (s["kind"], s["name"]) == ("sticker", "cat")
    s = wait(web, s["id"])
    assert engine.jobs == ["mask"] and s["strokes_count"] == 1     # not enlarged again
    assert s["width_in"] / s["height_in"] > 0.8                    # the erased half is gone here too
    assert web.post(f"/api/pictures/{s['id']}/sticker").status_code == 409
    web.delete(url)
    assert web.get(f"/api/pictures/{s['id']}/download").status_code == 200


def test_photos_and_stickers_keep_apart(web, tmp_path, engine):
    a = wait(web, add(web, ("a.jpg", picture()))["pictures"][0]["id"])
    b = photo(web, name="a.jpg", quality=2)
    assert a["name"] == b["name"] == "a"
    both = [a["id"], b["id"]]
    web.patch("/api/settings", json={"project": web.project, "kind": "photo", "ids": both, "settings": {"color": "#00ff00"}})
    now = {p["id"]: p["settings"]["color"] for p in pictures(web)["pictures"]}
    assert now == {a["id"]: "#ffffff", b["id"]: "#00ff00"}
    for kind, name in (("sticker", "a.png"), ("photo", "a.jpg")):
        z = zipfile.ZipFile(io.BytesIO(web.get(f"/api/download.zip?project={web.project}&kind={kind}").content))
        assert z.namelist() == [name]
    assert web.patch(f"/api/pictures/{b['id']}", json={"settings": {"outline": True}}).status_code == 422
    with TestClient(create_app(tmp_path, engine), base_url="http://localhost:8700") as again:
        got = pictures(again, web.project)
        assert [p["kind"] for p in got["pictures"]] == ["sticker", "photo"]
        assert got["defaults"]["photo"] == {"quality": 2, "background": "keep", "color": "#00ff00"}


def test_photo_settings_changed_while_it_is_worked_on(web, engine):
    engine.gate.clear()
    pid = add(web, ("a.jpg", picture()), kind="photo")["pictures"][0]["id"]
    assert wait(web, pid, "processing")["fresh"]
    web.patch(f"/api/pictures/{pid}", json={"settings": {"background": "remove"}})
    engine.gate.set()
    p = wait(web, pid)
    assert engine.jobs == ["upscale", "mask"] and p["editor_width"]


# ---------- projects ----------

def again(tmp_path, engine):
    return TestClient(create_app(tmp_path, engine), base_url="http://localhost:8700")


def test_everything_from_before_goes_into_one_project(web, three, tmp_path, engine):
    s = new_sheet(web, three)
    before = {(i, f.name): f.stat().st_mtime for i in three for f in (tmp_path / "pictures" / i).iterdir() if f.name != "picture.json"}
    for f in [*(tmp_path / "pictures").glob("*/picture.json"), *(tmp_path / "sheets").iterdir()]:
        d = json.loads(f.read_text())
        del d["project"]
        f.write_text(json.dumps(d))
    for f in (tmp_path / "projects").iterdir():
        f.unlink()
    for _ in range(2):                        # the second start changes nothing
        engine.jobs.clear()
        with again(tmp_path, engine) as new:
            [q] = new.get("/api/projects").json()["projects"]
            assert (q["name"], q["stickers"], q["sheets"], q["ready"], q["busy"]) == ("My first project", 3, 1, 3, 0)
            assert [p["id"] for p in pictures(new, q["id"])["pictures"]] == three
            assert new.get(f"/api/sheets/{s['id']}").json()["items"] == s["items"]
            assert engine.jobs == []
    assert before == {(i, f.name): f.stat().st_mtime for i in three for f in (tmp_path / "pictures" / i).iterdir() if f.name != "picture.json"}


def test_a_damaged_project_file_hides_nothing(web, three, tmp_path, engine):
    other = project(web, "Other")
    new_sheet(web, three)
    (tmp_path / "projects" / f"{web.project}.json").write_text("{oops")
    for _ in range(2):
        with again(tmp_path, engine) as new:
            got = {q["name"]: q for q in new.get("/api/projects").json()["projects"]}
            assert set(got) == {"Other", "Found pictures"} and got["Other"]["id"] == other
            assert (got["Found pictures"]["stickers"], got["Found pictures"]["sheets"]) == (3, 1)


def test_projects_keep_apart(web, tmp_path, engine):
    one, two = web.project, project(web, "Dogs")
    assert web.patch(f"/api/projects/{two}", json={"name": "party"}).json()["name"] == "party (2)"
    a = wait(web, add(web, ("a.jpg", picture()))["pictures"][0]["id"])
    b = wait(web, add(web, ("a.jpg", picture()), to=two)["pictures"][0]["id"])
    assert a["name"] == b["name"] == "a"
    both = [a["id"], b["id"]]
    web.patch("/api/settings", json={"project": two, "kind": "sticker", "ids": both, "settings": {"outline_mm": 2}})
    assert [pictures(web, q)["pictures"][0]["settings"]["outline_mm"] for q in (one, two)] == [5, 2]
    assert [add(web, ("n.jpg", picture()), to=q)["pictures"][0]["settings"]["outline_mm"] for q in (one, two)] == [5, 2]
    assert pictures(web, project(web, "Third"))["defaults"]["sticker"]["outline_mm"] == 2   # as used last anywhere

    s = [new_sheet(web, both, q) for q in (one, two)]
    assert [(x["name"], x["pictures"]) for x in s] == [("Sheet 1", [a["id"]]), ("Sheet 1", [b["id"]])]
    assert [x["id"] for x in sheets(web, two)] == [s[1]["id"]]
    assert unzipped(web, f"/api/download.zip?project={two}&ids={','.join(both)}").namelist() == ["a.png"]
    assert web.get("/api/projects").json()["projects"][0]["id"] == two       # worked on last
    with again(tmp_path, engine) as new:
        assert [len(pictures(new, q)["pictures"]) for q in (one, two)] == [2, 2]
        assert pictures(new, one)["defaults"]["sticker"]["outline_mm"] == 5
    assert web.get("/api/pictures?project=nope").status_code == 404
    assert web.get("/api/pictures").status_code == 422


def test_deleting_a_project_while_the_queue_runs(web, three, engine, tmp_path):
    new_sheet(web, three)
    other = project(web, "Other")
    engine.gate.clear()
    ids = [p["id"] for p in add(web, *[(f"{i}.jpg", picture()) for i in range(3)])["pictures"]]
    kept = add(web, ("k.jpg", picture()), to=other)["pictures"][0]["id"]
    wait(web, ids[0], "processing")
    assert web.delete(f"/api/projects/{web.project}").status_code == 204
    assert [q["id"] for q in web.get("/api/projects").json()["projects"]] == [other]
    engine.gate.set()
    wait(web, kept)
    for _ in range(50):
        left = [f.name for f in (tmp_path / "pictures").iterdir()]
        if left == [kept]:
            break
        time.sleep(0.1)
    assert left == [kept] and not list((tmp_path / "sheets").iterdir())
    assert [f.stem for f in (tmp_path / "projects").iterdir()] == [other]
    assert web.post(f"/api/pictures?project={web.project}", files=[("files", ("a.jpg", picture()))]).status_code == 404


def test_moving(web, three, engine, tmp_path):
    two = project(web, "Dogs")
    add(web, ("a.jpg", picture()), to=two)
    s = new_sheet(web, three)
    old = sheets(web)[0]["revision"]
    move = lambda ids, to: web.post(f"/api/projects/{to}/move", json={"ids": ids})
    assert move([three[0], "unknown"], two).json()["stickers"] == 2
    assert [p["name"] for p in pictures(web, two)["pictures"]] == ["a (2)", "a"]     # in the order they were added
    assert [p["id"] for p in pictures(web)["pictures"]] == three[1:]
    now = sheets(web)[0]
    assert now["pictures"] == sorted(three[1:]) and now["revision"] != old
    assert new_sheet(web, three, two)["pictures"] == [three[0]]
    with again(tmp_path, engine) as new:
        assert [len(pictures(new, q)["pictures"]) for q in (web.project, two)] == [2, 2]
        assert sheets(new, web.project)[0]["count"] == 2
    move([three[0]], web.project)                                                    # by mistake: back to its place
    assert web.get(f"/api/sheets/{s['id']}").json()["items"] == s["items"]
    assert move(three, "nope").status_code == 404

    engine.gate.clear()
    busy = add(web, ("z.jpg", picture()))["pictures"][0]["id"]
    wait(web, busy, "processing")
    assert move([busy], two).json()["busy"] >= 1
    engine.gate.set()
    assert wait(web, busy)["project"] == two
    assert json.loads((tmp_path / "pictures" / busy / "picture.json").read_text())["project"] == two


def test_duplicate_is_a_real_copy(web, three, engine, tmp_path):
    shot = photo(web, background="remove")
    web.put(f"/api/pictures/{three[0]}/strokes", json={"strokes": [{"mode": "erase", "box": [0, 0, 5000, 300]}]})
    s = new_sheet(web, three)
    engine.jobs.clear()
    copy = web.post(f"/api/projects/{web.project}/duplicate").json()
    assert (copy["name"], copy["stickers"], copy["photos"], copy["sheets"], copy["busy"]) == ("Party copy", 3, 1, 1, 0)
    assert engine.jobs == []
    old, new = pictures(web)["pictures"], pictures(web, copy["id"])["pictures"]
    same = lambda ps: [{k: v for k, v in p.items() if k not in ("id", "project")} for p in ps]
    assert same(old) == same(new) and not {p["id"] for p in old} & {p["id"] for p in new}
    [c] = sheets(web, copy["id"])
    items = web.get(f"/api/sheets/{c['id']}").json()["items"]
    assert [(i["x"], i["y"]) for i in items] == [(i["x"], i["y"]) for i in s["items"]]
    assert {i["picture"] for i in items} == {p["id"] for p in new[:3]}

    file = lambda pid: web.get(f"/api/pictures/{pid}/download").content
    was = file(three[0])
    assert file(new[0]["id"]) == was
    web.put(f"/api/pictures/{new[0]['id']}/strokes", json={"strokes": []})
    assert file(new[0]["id"]) != was and file(three[0]) == was
    web.delete(f"/api/projects/{web.project}")
    assert file(new[1]["id"]) and web.get(f"/api/pictures/{new[3]['id']}/look.webp").status_code == 200
    with again(tmp_path, engine) as later:
        assert same(pictures(later, copy["id"])["pictures"])[1:] == same(new)[1:]
    assert shot["id"] not in {p["id"] for p in new}


def test_duplicate_with_unfinished_pictures(web, engine):
    engine.gate.clear()
    ids = [p["id"] for p in add(web, ("a.jpg", picture()), ("b.jpg", picture()))["pictures"]]
    wait(web, ids[0], "processing")
    copy = web.post(f"/api/projects/{web.project}/duplicate").json()
    assert copy["busy"] == 2
    engine.gate.set()
    for p in pictures(web, copy["id"])["pictures"]:
        assert wait(web, p["id"])["width_in"]


def test_duplicate_on_a_full_disk(web, three, tmp_path, monkeypatch):
    import errno
    real, n = st.shutil.copytree, []

    def full(*a, **k):
        n.append(1)
        if len(n) == 2:
            raise OSError(errno.ENOSPC, "No space left on device")
        return real(*a, **k)
    monkeypatch.setattr(st.shutil, "copytree", full)
    r = web.post(f"/api/projects/{web.project}/duplicate")
    assert r.status_code == 409 and "room" in r.json()["detail"]
    assert {f.name for f in (tmp_path / "pictures").iterdir()} == set(three)
    assert len(web.get("/api/projects").json()["projects"]) == 1


def test_whole_project_in_one_zip(web, three):
    url = f"/api/projects/{web.project}/download.zip"
    photo(web)
    for _ in range(2):
        s = new_sheet(web, three * 12)
        assert s["pages"] > 1
        web.patch(f"/api/sheets/{s['id']}", json={"name": "Fun"})
    names = unzipped(web, url).namelist()
    assert {"Stickers/a.png", "Stickers/b.png", "Stickers/c.png", "Photos/cat.jpg", "Sheets/Fun page 1.png", "Sheets/Fun (2) page 2.png"} <= set(names)
    assert len(names) == len(set(names)) == 4 + 2 * s["pages"]
    assert "Sheets/Fun page 1.svg" in unzipped(web, f"{url}?svg=true").namelist()
    assert web.get(f"/api/projects/{project(web, 'Empty')}/download.zip").status_code == 409
