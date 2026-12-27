"""The pictures: a folder each, a queue, and what can be done to them."""
import json
import logging
import os
import re
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from . import imaging as im
from .engine import Engine

log = logging.getLogger("cutout")
Image.MAX_IMAGE_PIXELS = 120_000_000

MASTER = 3000        # long side of the enlarged picture, px
BIG_ENOUGH = 2000    # already this large: no need for the model
EDITOR = 1500        # long side of the pictures the brush works on
PREVIEW = 1000
KINDS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}
PHOTO_MOST = 50_000_000    # pixels an improved photo may have
PHOTO_LARGE = 25_000_000   # a photo of this many pixels is not improved any further
VIEW = 3200                # long side of what the page shows of a photo
DEFAULTS = {
    "sticker": {
        "outline": True, "outline_mm": 5.0, "color": "#ffffff", "smooth": 50, "fill_holes": True,
        "size_in": None, "paper": "letter",
    },
    "photo": {"quality": 4, "background": "keep", "color": "#ffffff"},
}


class Refused(Exception):
    """The file cannot be used; the text is shown to the user."""


def save_json(path: Path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data))
    os.replace(tmp, path)


def clean_name(name: str, otherwise: str = "picture") -> str:
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", name)
    return re.sub(r"\s+", " ", name).strip(" .")[:80] or otherwise


def free_name(name: str, taken) -> str:
    taken = {t.lower() for t in taken}
    free, n = name, 2
    while free.lower() in taken:
        free, n = f"{name} ({n})", n + 1
    return free


class Picture:
    """A sticker, or a photo: that one only gets a better quality, another background, or both."""
    KEEP = ("id", "project", "kind", "name", "added", "status", "error", "settings", "strokes", "revision", "facts")

    def __init__(self, folder: Path, **data):
        self.folder = folder
        self.kind: str = data.get("kind", "sticker")
        self.id: str = data["id"]
        self.project: str | None = data.get("project")
        self.name: str = data["name"]
        self.added: float = data["added"]
        self.status: str = data.get("status", "queued")
        self.error: str | None = data.get("error")
        self.settings: dict = {**DEFAULTS[self.kind], **data["settings"]}
        self.strokes: list = data.get("strokes", [])
        self.revision: int = data.get("revision", 0)
        self.facts: dict = data.get("facts", {})  # sizes in px, own transparency, missing parts
        self.step: str | None = None
        self.progress = 0.0
        self.deleted = False
        self.lock = threading.RLock()
        self._shown: tuple | None = None  # (revision, png, pieces, finish)

    def save(self):
        with self.lock:
            if not self.deleted:
                save_json(self.folder / "picture.json", {k: getattr(self, k) for k in self.KEEP})

    def file(self, name: str) -> Path:
        return self.folder / name

    def shown(self) -> tuple[bytes, int, im.Finish | None]:
        """The preview, the number of pieces and the size, remembered until something changes."""
        with self.lock:
            if self._shown is None or self._shown[0] != self.revision:
                if not self.facts.get("content"):
                    png, n, f = png_bytes(Image.new("RGBA", (8, 8))), 0, None
                else:
                    with Image.open(self.file("art_small.png")) as art:
                        f = im.finish(art, self.facts["content"], self.settings)
                        out, n = im.render(art, f.drawn, self.settings, PREVIEW / max(f.size) * f.zoom)
                    png = png_bytes(out)
                self._shown = (self.revision, png, n, f)
            return self._shown[1:]

    def drawing(self, settings: dict | None = None, dpi: float = im.DPI, small: bool = False):
        """The finished sticker and its size, optionally with other settings than its own. `small` is
        faster, for looking at."""
        with self.lock:
            settings = dict(settings or self.settings)
            if self.deleted or not self.facts.get("content"):
                raise Refused("There is nothing left of this picture. Undo some erasing first.")
            art = Image.open(self.file("art_small.png"))
            f = im.finish(art, self.facts["content"], settings)
            if not small:
                art = Image.open(self.file("art.png"))
            art.load()
        return im.render(art, f.drawn, settings, dpi * f.zoom)[0], f.size

    # ---------- photos ----------

    def grown(self, quality: int) -> tuple[int, int]:
        """The photo's size in pixels at 1, 2 or 4 times, within the limits."""
        w, h = self.facts["input"]
        k = 1.0 if w * h > PHOTO_LARGE else min(quality, (PHOTO_MOST / (w * h)) ** 0.5)
        return round(w * k), round(h * k)

    def wants_large(self) -> bool:
        return self.settings["quality"] > 1 and self.grown(4) != tuple(self.facts["input"])

    def wants_cut(self) -> bool:
        """A picture that came with a see-through background keeps it, also when only its quality changes."""
        return self.settings["background"] != "keep" or self.facts["own_alpha"]

    def lacks(self) -> bool:
        """Does this photo need one of the models for what is asked of it now?"""
        return self.kind == "photo" and (
            self.wants_large() and not self.facts.get("large") or self.wants_cut() and not self.facts.get("cut"))

    def see_through(self) -> bool:
        return self.wants_cut() and self.settings["background"] != "color"

    def photo(self, most: int | None = None) -> Image.Image:
        """The finished photo, or a smaller one for looking at."""
        with self.lock:
            if self.deleted:
                raise Refused("That picture is gone.")
            s = dict(self.settings)
            w, h = self.grown(s["quality"])
            k = min(most / max(w, h), 1) if most else 1
            size = max(round(w * k), 1), max(round(h * k), 1)
            name = "large" if self.wants_large() else "input"
            view = self.file(f"{name}_view.png")
            out = Image.open(view if most and view.exists() else self.file(f"{name}.png")).convert("RGB")
            art = Image.open(self.file("art.png")).convert("RGBA") if self.wants_cut() else None
        out = out if out.size == size else out.resize(size, Image.LANCZOS, reducing_gap=3)
        if art is None:
            return out
        art = np.asarray(art if art.size == size else art.resize(size, Image.LANCZOS))
        # the edge has its own colours, without the old background; everywhere else the photo is sharper
        rgb = np.where(art[..., 3:] < 250, art[..., :3], np.asarray(out))
        if self.see_through():
            return Image.fromarray(np.dstack([rgb, art[..., 3]]))
        a = art[..., 3:].astype(np.float32) / 255
        back = np.float32([int(s["color"][i:i + 2], 16) for i in (1, 3, 5)])
        return Image.fromarray((rgb * a + back * (1 - a)).round().astype(np.uint8))

    def look(self, most: int) -> bytes:
        b = BytesIO()
        self.photo(most).save(b, "WEBP", quality=90, method=1)
        return b.getvalue()

    # ---------- for the user ----------

    def files(self, svg: bool = False, png: bool = True) -> list[tuple[str, bytes]]:
        if self.kind == "photo":
            out, b = self.photo(), BytesIO()
            if out.mode == "RGBA":
                return [(f"{self.name}.png", png_bytes(out, level=4 if out.width * out.height < 12_000_000 else 1))]
            out.save(b, "JPEG", quality=95, subsampling=0)
            return [(f"{self.name}.jpg", b.getvalue())]
        out, _ = self.drawing()
        made = [(f"{self.name}.png", png_bytes(out, level=4, dpi=(im.DPI, im.DPI)))] if png else []
        if svg:
            made.append((f"{self.name}.svg", im.cut_line(np.asarray(out.getchannel("A")), im.DPI).encode()))
        return made

    def public(self) -> dict:
        ready = self.status == "ready"
        photo = self.kind == "photo"
        _, pieces, finish = self.shown() if ready and not photo else (None, None, None)
        size = finish.size if finish else None
        editable = ready and (not photo or self.wants_cut())
        return {
            "id": self.id, "project": self.project, "kind": self.kind, "name": self.name, "status": self.status, "step": self.step,
            "progress": round(self.progress, 3), "error": self.error, "settings": self.settings,
            "revision": self.revision,
            "fresh": self.status != "ready" and not self.facts.get("done"),
            "input": self.facts["input"],
            "output": list(self.grown(self.settings["quality"])) if photo else None,
            "see_through": self.see_through() if photo else True,
            "width_in": round(size[0], 3) if size else None,
            "height_in": round(size[1], 3) if size else None,
            "pieces": pieces,
            "fits_page": im.fits(*size, self.settings["paper"]) if size else None,
            "editor_width": self.facts.get("editor", [None])[0] if editable else None,
            "editor_height": self.facts.get("editor", [None, None])[1] if editable else None,
            "missing": self.facts.get("missing", []) if editable else [],
            "plain_background": self.facts.get("plain", False),
            "strokes_count": len(self.strokes),
        }


def png_bytes(i: Image.Image, level=1, **more) -> bytes:
    b = BytesIO()
    i.save(b, "PNG", compress_level=level, **more)
    return b.getvalue()


def _rgba(path: Path) -> np.ndarray:
    with Image.open(path) as i:
        return np.asarray(i.convert("RGBA"))


class Studio:
    def __init__(self, root: Path, engine: Engine):
        self.root, self.engine = root / "pictures", engine
        self.root.mkdir(parents=True, exist_ok=True)
        # what a new project starts with: the settings used last, in any project
        self.defaults_file = {"sticker": root / "defaults.json", "photo": root / "defaults_photo.json"}
        self.defaults = {kind: {**d, **(json.loads(f.read_text()) if (f := self.defaults_file[kind]).exists() else {})}
                         for kind, d in DEFAULTS.items()}
        self.pictures: dict[str, Picture] = {}
        self.wake = threading.Condition()
        self.closing = False
        self.pool = ThreadPoolExecutor(max_workers=min(os.cpu_count() or 2, 8))
        self.finishing = ThreadPoolExecutor(max_workers=2)  # pictures that are done with the models
        self.parts = ThreadPoolExecutor(max_workers=6)      # work on one picture, side by side; waits for nothing
        self._load()

    def _load(self):
        found = []
        for f in self.root.iterdir():
            try:
                p = Picture(f, **json.loads((f / "picture.json").read_text()))
            except (OSError, ValueError, KeyError):
                if re.fullmatch("[0-9a-f]{12}", f.name) and not (f / "picture.json").exists():
                    shutil.rmtree(f, ignore_errors=True)  # removed just before the app stopped
                else:
                    log.warning("skipping unreadable folder %s", f)
                continue
            if p.status == "processing":  # the app was stopped halfway
                p.status = "queued"
            found.append(p)
        self.pictures = {p.id: p for p in sorted(found, key=lambda p: p.added)}

    def start(self):
        threading.Thread(target=self._loop, daemon=True, name="queue").start()

    def close(self):
        with self.wake:
            self.closing = True
            self.wake.notify_all()
        self.engine.stop()

    def of(self, project: str) -> list[Picture]:
        return sorted((p for p in list(self.pictures.values()) if p.project == project), key=lambda p: p.added)

    def listing(self, project: str) -> list[dict]:
        return list(self.pool.map(lambda p: p.public(), self.of(project)))

    # ---------- adding and removing ----------

    def add(self, filename: str, data: bytes, kind: str, project: str, settings: dict) -> Picture:
        try:
            src = Image.open(BytesIO(data))
            format = src.format
            if format not in KINDS:
                raise Refused("Only JPG, PNG and WebP pictures work here.")
            src.load()
            src = ImageOps.exif_transpose(src)
        except Refused:
            raise
        except Image.DecompressionBombError:
            raise Refused("This picture is too large.") from None
        except Exception:  # noqa: BLE001 - Pillow raises many kinds for broken files
            raise Refused("This is not a picture I can read (JPG, PNG or WebP).") from None
        if min(src.size) < 32:
            raise Refused("This picture is too small.")
        pid = uuid.uuid4().hex[:12]
        folder = self.root / pid
        folder.mkdir()
        (folder / f"original{KINDS[format]}").write_bytes(data)

        rgba = src.convert("RGBA")
        alpha = np.asarray(rgba.getchannel("A"))
        own = bool((alpha < 10).mean() > 0.01 and (alpha > 200).any())
        flat = Image.new("RGBA", rgba.size, "white")
        flat.alpha_composite(rgba)
        flat = flat.convert("RGB")
        flat.save(folder / "input.png", compress_level=1)
        if kind == "photo":
            self._view(flat, folder / "input_view.png")
        if own:
            rgba.getchannel("A").save(folder / "input_alpha.png")
        rgba.thumbnail((500, 500))
        rgba.save(folder / "thumb.png")

        return self.keep(Picture(
            folder, id=pid, project=project, kind=kind, name=self._free_name(clean_name(Path(filename).stem), project, kind),
            added=time.time(), settings=dict(settings), facts={"own_alpha": own, "input": list(src.size)}))

    def sticker_of(self, photo: Picture, settings: dict) -> Picture:
        """A sticker of the same picture. The photo stays, and what is already done for it is used again."""
        pid = uuid.uuid4().hex[:12]
        folder = self.root / pid
        with photo.lock:
            if photo.deleted:
                raise Refused("That picture is gone.")
            folder.mkdir()
            names = ["input.png", "input_alpha.png", "thumb.png"] + ["large.png"] * bool(photo.facts.get("large"))
            for f in [*photo.folder.glob("original.*"), *map(photo.file, names)]:
                if f.exists():
                    shutil.copyfile(f, folder / f.name)
            # both brush editors are EDITOR pixels long, so the strokes fit
            p = Picture(folder, id=pid, project=photo.project, name=self._free_name(photo.name, photo.project, "sticker"),
                        added=time.time(), settings=dict(settings), strokes=list(photo.strokes),
                        facts={k: photo.facts[k] for k in ("own_alpha", "input")})
        return self.keep(p)

    def copy_of(self, p: Picture, project: str) -> Picture | None:
        """For another project; `keep` puts it in the list. Real copies: the files are rewritten in place."""
        pid = uuid.uuid4().hex[:12]
        folder = self.root / pid
        with p.lock:
            if p.deleted:
                return None
            data = json.loads(json.dumps({k: getattr(p, k) for k in p.KEEP}))
            folder.mkdir()
            try:
                done = p.status == "ready"
                if done:
                    # without picture.json, a folder is cleaned up at the next start
                    shutil.copytree(p.folder, folder, dirs_exist_ok=True, ignore=shutil.ignore_patterns("picture.*"))
                if not done or p.status != "ready":  # the models may be writing in there: do it anew
                    shutil.rmtree(folder)
                    folder.mkdir()
                    names = ["input.png", "input_view.png", "input_alpha.png", "thumb.png"]
                    for f in [*p.folder.glob("original.*"), *map(p.file, names)]:
                        if f.exists():
                            shutil.copyfile(f, folder / f.name)
                    data["facts"] = {k: data["facts"][k] for k in ("own_alpha", "input")}
                    data["status"] = "failed" if data["status"] == "failed" else "queued"
            except OSError:
                shutil.rmtree(folder, ignore_errors=True)
                if p.deleted:
                    return None
                raise
        copy = Picture(folder, **{**data, "id": pid, "project": project})
        if copy.status == "ready" and copy.lacks():  # its settings had just been changed
            copy.status = "queued"
        return copy

    def move(self, p: Picture, project: str):
        name = self._free_name(p.name, project, p.kind)
        with p.lock:
            p.name, p.project = name, project
            p.save()

    def keep(self, p: Picture) -> Picture:
        p.save()
        with self.wake:
            self.pictures[p.id] = p
            self.wake.notify_all()
        return p

    @staticmethod
    def _view(i: Image.Image, path: Path):
        """A smaller copy of a large picture, so that looking at it is quick."""
        if max(i.size) > VIEW:
            i = i.copy()
            i.thumbnail((VIEW, VIEW), Image.LANCZOS)
            i.save(path, compress_level=1)

    def _free_name(self, name: str, project: str, kind: str, but: Picture | None = None) -> str:
        return free_name(name, [p.name for p in self.of(project) if p is not but and p.kind == kind])

    def remove(self, pictures: list[Picture]):
        """Gone at once for the user; a running step notices by itself, the disk is cleaned after."""
        with self.wake:
            for p in pictures:
                self.pictures.pop(p.id, None)
                p.deleted = True
        for p in pictures:
            p.file("picture.json").unlink(missing_ok=True)
            self.pool.submit(self._clean, p)

    @staticmethod
    def _clean(p: Picture):
        p.file("input.png").unlink(missing_ok=True)  # this is what stops the model
        with p.lock:
            shutil.rmtree(p.folder, ignore_errors=True)

    # ---------- changing ----------

    def rename(self, p: Picture, name: str):
        p.name = self._free_name(clean_name(name), p.project, p.kind, but=p)
        p.save()

    def nothing_missing(self, p: Picture):
        with p.lock:
            p.facts["missing"] = []
            p.save()

    def set_settings(self, p: Picture, settings: dict):
        with p.lock:
            if settings == p.settings:
                return
            p.settings = settings
            p.revision += 1
        if p.kind == "photo":
            with self.wake:  # never while holding p.lock
                if p.status in ("ready", "failed"):
                    p.status, p.error = "queued" if p.lacks() else "ready", None
                    self.wake.notify_all()
        p.save()

    def remember(self, kind: str, change: dict):
        self.defaults[kind] = {**self.defaults[kind], **change}
        save_json(self.defaults_file[kind], self.defaults[kind])

    def set_some(self, pictures: list[Picture], change: dict):
        """Only the changed settings, so a size given to one picture survives a new colour for several."""
        for p in pictures:
            self.set_settings(p, {**p.settings, **change})

    def set_strokes(self, p: Picture, strokes: list[dict]):
        with p.lock:
            p.strokes = strokes
            self._cut(p)
            p.revision += 1
            p.save()

    def retry(self, p: Picture):
        with self.wake:
            p.status, p.error, p.progress = "queued", None, 0.0
            p.save()
            self.wake.notify_all()

    # ---------- the queue ----------

    def _loop(self):
        while True:
            with self.wake:
                self.wake.wait_for(lambda: self.closing or (self.engine.ready and self._waiting()), timeout=2)
                if self.closing:
                    return
                p = self._waiting() if self.engine.ready else None
                if p is None:
                    continue
                p.status = "processing"
            # the next picture can use the models while this one is being finished
            if self._attempt(p, self._use_models):
                self.finishing.submit(self._finish_up, p)

    def _attempt(self, p: Picture, step) -> bool:
        try:
            step(p)
            return True
        except Exception as e:  # noqa: BLE001 - one bad picture must not stop the rest
            if p.deleted:
                shutil.rmtree(p.folder, ignore_errors=True)
            elif not self.closing:
                log.exception("%s failed", p.name)
                self._settle(p, "failed", str(e)[:300] or type(e).__name__)
            return False

    def _finish_up(self, p: Picture):
        if self._attempt(p, self._clean_up):
            p.facts["done"] = True
            self._settle(p, "ready")

    def _settle(self, p: Picture, status: str, error: str | None = None):
        with self.wake:
            p.step, p.progress = None, 0.0
            p.revision += 1
            # the settings of a photo may have changed meanwhile, and ask for more
            p.status, p.error = "queued" if status == "ready" and p.lacks() else status, error
            self.wake.notify_all()
        p.save()

    def _waiting(self) -> Picture | None:
        return next((p for p in self.pictures.values() if p.status == "queued"), None)

    @staticmethod
    def _at(p: Picture, step: str, start: float, end: float):
        def report(f):
            p.progress = start + (end - start) * f
        p.step = step
        report(0)
        return report

    @staticmethod
    def _size(p: Picture) -> list[int]:
        k = MASTER / max(p.facts["input"])
        return [max(round(v * k), 1) for v in p.facts["input"]]

    def _photo_models(self, p: Picture):
        if p.wants_large() and not p.facts.get("large"):
            report = self._at(p, "enlarging", 0.02, 0.7)
            self.engine.run("upscale", p.file("input.png"), p.file("large.png"), report, lambda: p.deleted, size=p.grown(4))
            with Image.open(p.file("large.png")) as i:
                self._view(i, p.file("large_view.png"))
            p.facts["large"] = True
        if p.wants_cut() and not p.facts.get("cut"):
            self._at(p, "removing_background", 0.7, 0.8)
            # one size for the cutout, whatever the quality: the brush strokes keep fitting
            w, h = p.facts["input"]
            k = min(max(max(w, h), EDITOR), MASTER) / max(w, h)
            size = max(round(w * k), 1), max(round(h * k), 1)
            with Image.open(p.file("large.png" if p.facts.get("large") else "input.png")) as i:
                i.convert("RGB").resize(size, Image.LANCZOS).save(p.file("big.png"), compress_level=1)
            self._mask(p, size)
            self._at(p, "cleaning_edges", 0.8, 1)

    def _mask(self, p: Picture, size):
        if p.facts["own_alpha"]:
            with Image.open(p.file("input_alpha.png")) as i:
                i.resize(size, Image.BICUBIC).save(p.file("mask.png"), compress_level=1)
        else:
            self.engine.run("mask", p.file("big.png"), p.file("mask.png"), cancelled=lambda: p.deleted)

    def _use_models(self, p: Picture):
        if p.kind == "photo":
            return self._photo_models(p)
        w, h = p.facts["input"]
        size = self._size(p)
        report = self._at(p, "enlarging", 0.02, 0.6)
        if p.file("large.png").exists():  # made of a photo that was enlarged already
            with Image.open(p.file("large.png")) as i:
                i.convert("RGB").resize(size, Image.LANCZOS).save(p.file("big.png"), compress_level=1)
        elif max(w, h) >= BIG_ENOUGH:
            with Image.open(p.file("input.png")) as i:
                i.resize(size, Image.LANCZOS).save(p.file("big.png"), compress_level=1)
        else:
            self.engine.run("upscale", p.file("input.png"), p.file("big.png"), report, lambda: p.deleted, size=size)

        self._at(p, "removing_background", 0.6, 0.7)
        self._mask(p, size)
        self._at(p, "cleaning_edges", 0.7, 1)

    def _clean_up(self, p: Picture):
        photo = p.kind == "photo"
        if photo and (p.facts.get("cut") or not p.wants_cut() or not p.file("mask.png").exists()):
            return
        rgb = np.asarray(Image.open(p.file("big.png")).convert("RGB"))
        size = [rgb.shape[1], rgb.shape[0]]
        a = np.asarray(Image.open(p.file("mask.png"))) / 255
        if not photo:
            a = im.crisp(a)  # the blade needs a hard edge
        if not (photo and p.facts["own_alpha"]):
            a = im.drop_specks(a)
        if not (a > 0.5).any():
            log.warning("%s: no subject found", p.name)
        colours = im.by_colour(rgb, a)
        base, smart = self.parts.map(im.with_clean_colours, (rgb, rgb), (a, colours.smart))
        p.progress = 0.85
        e = min(EDITOR / max(size), 1)
        ed = (max(round(size[0] * e), 1), max(round(size[1] * e), 1))
        self._save(p, base=(base, None), smart=(smart, None),
                   editor_source=(rgb, ed), editor_base=(base, ed), editor_smart=(smart, ed))
        with p.lock:
            p.facts |= {
                "master": size, "editor": list(ed), "plain": colours.plain and not p.facts["own_alpha"],
                "missing": [] if p.facts["own_alpha"] else
                [[round(v * ed[0] / size[0], 1) for v in box] for box in im.missing_parts(a, colours)],
            }
            self._cut(p, base)
            p.facts["cut"] = True
        if not photo:
            p.file("large.png").unlink(missing_ok=True)

    def _save(self, p: Picture, **pictures: tuple[np.ndarray, tuple[int, int] | None]):
        """Several files at the same time, each at its own size."""
        def one(name, arr, size):
            i = Image.fromarray(arr)
            (i.resize(size, Image.LANCZOS) if size else i).save(p.file(f"{name}.png"), compress_level=1)
        for job in [self.parts.submit(one, name, *what) for name, what in pictures.items()]:
            job.result()

    def _cut(self, p: Picture, base: np.ndarray | None = None):
        """Base cutout + brush strokes -> the art that gets its outline and size."""
        if base is None:
            base = _rgba(p.file("base.png"))
        if p.strokes:
            rgb = np.asarray(Image.open(p.file("big.png")).convert("RGB"))
            smart = _rgba(p.file("smart.png"))[..., 3].astype(np.float32) / 255
            base = im.apply_strokes(rgb, base, smart, p.strokes, p.facts["master"][0] / p.facts["editor"][0])
        if p.kind == "photo":
            return self._save(p, art=(base, None))
        box = im.content_box(base[..., 3])
        if box is None:
            p.facts["content"] = None
            return
        x0, y0, x1, y1 = box
        art = base[y0:y1, x0:x1].copy()
        w, h = x1 - x0, y1 - y0
        k = min(PREVIEW * 1.2 / max(w, h), 1)
        self._save(p, art=(art, None), art_small=(art, (max(round(w * k), 1), max(round(h * k), 1))))
        p.facts["content"] = [w, h]
