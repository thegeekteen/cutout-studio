import logging
import os
import re
import zipfile
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from urllib.parse import quote, urlsplit
import threading

import numpy as np
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .engine import Engine
from .imaging import DPI, MAX_IN, cut_line
from .sheet import MOST, Page, arrange, draw
from .studio import Picture, Refused, Studio, png_bytes

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
MAX_FILE = 60 * 1024 * 1024


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    outline: bool
    outline_mm: float = Field(ge=0.5, le=10)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    smooth: int = Field(ge=0, le=100)
    fill_holes: bool
    size_in: float | None = Field(ge=1, le=MAX_IN)
    paper: Literal["letter", "a4"]


def merged(old: dict, change: dict) -> dict:
    try:
        return Settings(**{**old, **change}).model_dump()
    except ValueError as e:
        raise HTTPException(422, "Those settings are not valid.") from e


class Stroke(BaseModel):
    mode: Literal["restore", "erase"]
    smart: bool = False
    radius: float = Field(default=1, gt=0, le=1000)
    points: list[tuple[float, float]] = Field(default=[], max_length=20000)
    box: tuple[float, float, float, float] | None = None
    area: bool = False

    @model_validator(mode="after")
    def something_painted(self):
        if self.area and len(self.points) < 3:
            raise ValueError("an area needs at least three points")
        if not self.points and self.box is None:
            raise ValueError("a stroke needs points or a box")
        flat = [v for p in self.points for v in p] + list(self.box or ())
        if any(not -10000 < v < 10000 for v in flat):  # also refuses NaN
            raise ValueError("a stroke is far outside the picture")
        return self


class Change(BaseModel):
    settings: dict | None = None
    name: str | None = Field(default=None, min_length=1, max_length=200)
    nothing_missing: bool = False


class Ids(BaseModel):
    ids: list[str] = Field(max_length=5000)


class SheetItem(BaseModel):
    id: str
    copies: int = Field(ge=1, le=100)


class Sheet(BaseModel):
    items: list[SheetItem] = Field(min_length=1, max_length=MOST)
    mode: Literal["size", "fit", "own"] = "size"
    size_in: float = Field(default=3, ge=1, le=MAX_IN)
    gap_mm: float = Field(default=3, ge=0, le=20)
    paper: Literal["letter", "a4"] = "letter"
    corners: bool = True


class Strokes(BaseModel):
    strokes: list[Stroke] = Field(max_length=2000)


def create_app(root: Path, engine: Engine | None = None, page: Path | None = None) -> FastAPI:
    engine = engine or Engine()
    studio = Studio(root, engine)

    @asynccontextmanager
    async def life(_):
        threading.Thread(target=engine.fetch_models, daemon=True).start()
        studio.start()
        yield
        studio.close()

    app = FastAPI(title="Cutout Studio", lifespan=life, docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.state.studio = studio

    @app.middleware("http")
    async def only_this_computer(request: Request, call_next):
        """Other websites open in the same browser must not be able to reach the app."""
        host = request.headers.get("host", "")
        origin = request.headers.get("origin")
        if host.rsplit(":", 1)[0] not in ("localhost", "127.0.0.1"):
            return JSONResponse({"detail": "Open the app on localhost."}, 403)
        if origin and urlsplit(origin).netloc != host:
            return JSONResponse({"detail": "Requests from other sites are refused."}, 403)
        return await call_next(request)

    def get(pid: str) -> Picture:
        p = studio.pictures.get(pid)
        if p is None:
            raise HTTPException(404, "That picture is gone.")
        return p

    def ready(pid: str) -> Picture:
        p = get(pid)
        if p.status != "ready":
            raise HTTPException(409, "This picture is not ready yet.")
        return p

    @app.get("/api/health")
    def health():
        return {"device": engine.device, "ready": engine.ready, "message": engine.message}

    @app.get("/api/pictures")
    def pictures():
        return {"pictures": studio.listing(), "defaults": studio.defaults}

    @app.post("/api/pictures")
    def add(files: list[UploadFile] = File()):
        added, rejected = [], []
        for f in files:
            name = f.filename or "picture"
            try:
                data = f.file.read(MAX_FILE + 1)
                if len(data) > MAX_FILE:
                    raise Refused("This file is larger than 60 MB.")
                added.append(studio.add(name, data).public())
            except Refused as e:
                rejected.append({"name": name, "reason": str(e)})
        return {"pictures": added, "rejected": rejected}

    @app.delete("/api/pictures", status_code=204)
    def remove_all():
        studio.remove(list(studio.pictures.values()))

    @app.post("/api/pictures/remove", status_code=204)
    def remove_some(body: Ids):
        """Also cancels: a picture still in the queue, or being worked on, just goes away."""
        studio.remove([p for i in set(body.ids) if (p := studio.pictures.get(i))])

    @app.get("/api/pictures/{pid}")
    def one(pid: str):
        return get(pid).public()

    @app.patch("/api/pictures/{pid}")
    def change(pid: str, body: Change):
        p = get(pid)
        if body.settings is not None:
            studio.set_settings(p, merged(p.settings, body.settings))
        if body.name is not None:
            studio.rename(p, body.name)
        if body.nothing_missing:
            studio.nothing_missing(p)
        return p.public()

    @app.delete("/api/pictures/{pid}", status_code=204)
    def remove(pid: str):
        studio.remove([get(pid)])

    @app.patch("/api/settings")
    def everywhere(change: dict):
        studio.set_all(merged(studio.defaults, change), set(change))
        return pictures()

    @app.post("/api/pictures/{pid}/retry")
    def retry(pid: str):
        p = get(pid)
        if p.status != "failed":
            raise HTTPException(409, "Only a failed picture can be tried again.")
        studio.retry(p)
        return p.public()

    @app.get("/api/pictures/{pid}/thumb.png")
    def thumb(pid: str):
        return FileResponse(get(pid).file("thumb.png"))

    # the page adds ?v=revision, so these may be kept by the browser
    keep = {"Cache-Control": "private, max-age=86400"}

    @app.get("/api/pictures/{pid}/preview.png")
    def preview(pid: str):
        return Response(ready(pid).shown()[0], media_type="image/png", headers=keep)

    @app.get("/api/pictures/{pid}/{layer}.png")
    def layer(pid: str, layer: Literal["source", "base", "smart"]):
        return FileResponse(ready(pid).file(f"editor_{layer}.png"), headers=keep)

    @app.get("/api/pictures/{pid}/strokes")
    def strokes(pid: str):
        return {"strokes": get(pid).strokes}

    @app.put("/api/pictures/{pid}/strokes")
    def paint(pid: str, body: Strokes):
        p = ready(pid)
        studio.set_strokes(p, [s.model_dump() for s in body.strokes])
        return p.public()

    @app.get("/api/pictures/{pid}/download")
    def download(pid: str):
        p = ready(pid)
        return sent(*made(lambda: p.files())[0])

    @app.get("/api/pictures/{pid}/cut.svg")
    def cut(pid: str):
        p = ready(pid)
        return sent(*made(lambda: p.files(svg=True, png=False))[0])

    @app.get("/api/download.zip")
    def download_all(svg: bool = False, ids: str | None = None):
        wanted = set(ids.split(",")) if ids else None
        chosen = [p for p in studio.pictures.values()
                  if p.status == "ready" and p.facts.get("content") and (wanted is None or p.id in wanted)]
        if not chosen:
            raise HTTPException(409, "No picture is ready yet.")
        return zipped("stickers.zip", studio, [lambda p=p: p.files(svg) for p in chosen])

    # ---------- several stickers on a page ----------

    sheet: dict = {"version": 0, "pages": []}  # the last arrangement; small enough to keep just one

    @app.put("/api/sheet")
    def arrange_sheet(body: Sheet):
        items = [(p, i.copies) for i in body.items
                 if (p := studio.pictures.get(i.id)) and p.status == "ready" and p.facts.get("content")]
        if not items:
            raise HTTPException(409, "Choose at least one finished sticker.")
        if sum(n for _, n in items) > MOST:
            raise HTTPException(422, f"That is more than {MOST} stickers. Make a few batches instead.")
        try:
            pages, skipped, size = arrange(items, body.mode, body.size_in, body.gap_mm, body.paper, body.corners, studio.pool)
        except OSError as e:
            raise HTTPException(409, "A sticker was removed meanwhile. Try again.") from e
        sheet.update(version=sheet["version"] + 1, pages=pages)
        return {
            "version": sheet["version"], "size_in": size,
            "pages": [{"width_in": round(p.size[0], 3), "height_in": round(p.size[1], 3), "count": len(p.placed)} for p in pages],
            "too_big": sorted({p.name for p in skipped}),
        }

    def page_of(n: int, version: int) -> Page:
        if version != sheet["version"] or not 1 <= n <= len(sheet["pages"]):
            raise HTTPException(409, "The sheet has changed. Open it again.")
        return sheet["pages"][n - 1]

    def page_files(n: int, p: Page, svg: bool) -> list[tuple[str, bytes]]:
        out = draw(p, DPI, studio.pool)
        files = [(f"sheet-{n}.png", png_bytes(out, 4, dpi=(DPI, DPI)))]
        return files + [(f"sheet-{n}.svg", cut_line(np.asarray(out.getchannel("A")), DPI).encode())] if svg else files

    @app.get("/api/sheet/{version}/{n}/preview.png")
    def sheet_preview(version: int, n: int):
        p = page_of(n, version)
        return Response(made(lambda: png_bytes(draw(p, 110, studio.pool))), media_type="image/png", headers=keep)

    @app.get("/api/sheet/{version}/{n}/download")
    def sheet_page(version: int, n: int):
        p = page_of(n, version)
        return sent(*made(lambda: page_files(n, p, False))[0])

    @app.get("/api/sheet/{version}/{n}/cut.svg")
    def sheet_cut(version: int, n: int):
        p = page_of(n, version)
        return sent(*made(lambda: page_files(n, p, True))[1])

    @app.get("/api/sheet/{version}/all.zip")
    def sheet_all(version: int, svg: bool = False):
        page_of(1, version)
        # one page at a time: drawing a page already uses the pool
        return zipped("sheets.zip", None, [lambda n=n, p=p: page_files(n, p, svg) for n, p in enumerate(sheet["pages"], 1)])

    page = page or Path(os.environ.get("CUTOUT_PAGE", "/srv/page"))
    if page.is_dir():
        app.mount("/", StaticFiles(directory=page, html=True))
    return app


def made(job):
    try:
        return job()
    except Refused as e:
        raise HTTPException(409, str(e)) from e
    except OSError as e:
        raise HTTPException(404, "That picture is gone.") from e


def sent(name: str, data: bytes) -> Response:
    kind = "image/svg+xml" if name.endswith(".svg") else "image/png"
    return Response(data, media_type=kind, headers={"Content-Disposition": attachment(name)})


def attachment(name: str) -> str:
    plain = re.sub(r"[^\w .()-]", "_", name, flags=re.ASCII)
    return f"attachment; filename=\"{plain}\"; filename*=UTF-8''{quote(name)}"


class _Pipe:
    """Lets zipfile write to the browser while the next picture is still being made."""

    def __init__(self):
        self.parts, self.at = [], 0

    def write(self, b):
        self.parts.append(bytes(b))
        self.at += len(b)
        return len(b)

    def tell(self):
        return self.at

    def flush(self):
        pass

    def take(self) -> bytes:
        out, self.parts = b"".join(self.parts), []
        return out


def zipped(name: str, studio: Studio | None, jobs: list) -> StreamingResponse:
    return StreamingResponse(_zip(studio, jobs), media_type="application/zip", headers={"Content-Disposition": attachment(name)})


def _zip(studio: Studio | None, jobs: list):
    """Each job makes a list of (name, bytes)."""
    pipe, todo, busy = _Pipe(), deque(jobs), deque()
    with zipfile.ZipFile(pipe, "w", zipfile.ZIP_STORED) as z:
        while todo or busy:
            while todo and len(busy) < 4:  # a few at a time: each one is large in memory
                job = todo.popleft()
                busy.append(studio.pool.submit(job).result if studio else job)
            try:
                for name, data in busy.popleft()():
                    z.writestr(name, data)
            except (Refused, OSError):  # deleted or emptied meanwhile
                continue
            yield pipe.take()
    yield pipe.take()
