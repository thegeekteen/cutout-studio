import io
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


@pytest.fixture
def engine():
    return FakeEngine()


@pytest.fixture
def web(tmp_path, engine):
    with TestClient(create_app(tmp_path, engine), base_url="http://localhost:8700") as c:
        yield c


def add(web, *files):
    r = web.post("/api/pictures", files=[("files", f) for f in files])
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


def test_settings_for_all_and_zip(web):
    ids = [p["id"] for p in add(web, ("hero.jpg", picture()), ("hero.jpg", picture()), ("Ünï.jpg", picture()))["pictures"]]
    for i in ids:
        wait(web, i)
    web.patch(f"/api/pictures/{ids[1]}", json={"settings": {"outline_mm": 2}})
    s = web.get("/api/pictures").json()["defaults"] | {"size_in": 2, "color": "#ff0000"}
    got = web.patch("/api/settings", json={"size_in": 2, "color": "#ff0000"}).json()
    assert [p["settings"]["outline_mm"] for p in got["pictures"]] == [5, 2, 5]  # its own thickness stays
    assert web.patch("/api/settings", json={"color": "red"}).status_code == 422
    assert {p["settings"]["color"] for p in got["pictures"]} == {"#ff0000"} and got["defaults"] == s
    r = web.get("/api/download.zip")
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
    assert web.delete("/api/pictures").status_code == 204
    assert web.get("/api/pictures").json()["pictures"] == []


def test_other_websites_are_refused(web):
    assert web.get("/api/pictures", headers={"host": "evil.example"}).status_code == 403
    assert web.delete("/api/pictures", headers={"origin": "https://evil.example"}).status_code == 403
    assert web.get("/api/pictures", headers={"origin": "http://localhost:8700"}).status_code == 200


def test_remove_many_and_cancel(web, engine, tmp_path):
    engine.gate.clear()                       # the first picture hangs in the model
    ids = [p["id"] for p in add(web, *[(f"{i}.jpg", picture()) for i in range(5)])["pictures"]]
    wait(web, ids[0], "processing")
    t = time.time()
    assert web.post("/api/pictures/remove", json={"ids": ids[:3] + ["unknown"]}).status_code == 204
    assert time.time() - t < 0.5              # does not wait for the step that is running
    assert [p["id"] for p in web.get("/api/pictures").json()["pictures"]] == ids[3:]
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


@pytest.mark.parametrize("body", [
    {"mode": "size", "size_in": 2.5, "gap_mm": 3}, {"mode": "size", "size_in": 4, "gap_mm": 0},
    {"mode": "fit", "gap_mm": 5}, {"mode": "own", "gap_mm": 2, "paper": "a4", "corners": False},
])
def test_sheets_never_overlap(web, body):
    import cv2
    ids = [p["id"] for p in add(web, ("a.jpg", picture()), ("b.jpg", picture(size=(400, 300))), ("c.jpg", picture()))["pictures"]]
    for i in ids:
        wait(web, i)
    web.patch("/api/settings", json={"size_in": 3})
    got = web.put("/api/sheet", json={"items": [{"id": i, "copies": 4} for i in ids], **body}).json()
    assert got["too_big"] == [] and sum(p["count"] for p in got["pages"]) == 12
    if body["mode"] == "fit":
        assert len(got["pages"]) == 1 and got["size_in"] > 1.5
    limit = (7.2, 10.62) if body.get("paper") == "a4" else (7.44, 9.94)
    for n, page in enumerate(got["pages"], 1):
        im = opened(web.get(f"/api/sheet/{got['version']}/{n}/download"))
        assert im.width / 300 <= limit[0] and im.height / 300 <= limit[1]
        count, lab = solid_parts(im)
        assert count == page["count"]         # every sticker is an island of its own
        for k in range(1, count + 1):         # and the gap around it is really there
            me = (lab == k).astype(np.uint8)
            away = cv2.distanceTransform(1 - me, cv2.DIST_L2, 5)
            others = away[(lab > 0) & (lab != k)]
            assert not len(others) or others.min() >= body["gap_mm"] / 25.4 * 300 - 2
    svg = web.get(f"/api/sheet/{got['version']}/1/cut.svg").text
    assert svg.count("M") == got["pages"][0]["count"]
    z = zipfile.ZipFile(io.BytesIO(web.get(f"/api/sheet/{got['version']}/all.zip?svg=true").content))
    assert len(z.namelist()) == 2 * len(got["pages"])
    assert web.get(f"/api/sheet/{got['version'] - 1}/1/preview.png").status_code == 409


def test_sheet_says_what_does_not_fit(web):
    p = wait(web, add(web, ("a.jpg", picture()))["pictures"][0]["id"])
    got = web.put("/api/sheet", json={"items": [{"id": p["id"], "copies": 2}], "mode": "size", "size_in": 20}).json()
    assert got["pages"] == [] and got["too_big"] == ["a"]


def test_cut_lines_and_chosen_downloads(web):
    ids = [p["id"] for p in add(web, ("a.jpg", picture()), ("b.jpg", picture()))["pictures"]]
    for i in ids:
        wait(web, i)
    r = web.get(f"/api/pictures/{ids[0]}/cut.svg")
    assert r.headers["content-type"].startswith("image/svg") and 'filename="a.svg"' in r.headers["content-disposition"]
    z = zipfile.ZipFile(io.BytesIO(web.get(f"/api/download.zip?svg=true&ids={ids[1]}").content))
    assert sorted(z.namelist()) == ["b.png", "b.svg"]
