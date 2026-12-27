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

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .engine import Engine
from .imaging import MAX_IN
from .studio import Picture, Refused, Studio

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
MAX_FILE = 60 * 1024 * 1024


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    outline: bool
    outline_mm: float = Field(ge=0.5, le=10)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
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

    @model_validator(mode="after")
    def something_painted(self):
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
        for p in list(studio.pictures.values()):
            studio.remove(p)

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
        studio.remove(get(pid))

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
        try:
            data = p.finished()
        except Refused as e:
            raise HTTPException(409, str(e)) from e
        return Response(data, media_type="image/png", headers={"Content-Disposition": attachment(f"{p.name}.png")})

    @app.get("/api/download.zip")
    def download_all():
        chosen = [p for p in studio.pictures.values() if p.status == "ready" and p.size]
        if not chosen:
            raise HTTPException(409, "No picture is ready yet.")
        return StreamingResponse(zipped(studio, chosen), media_type="application/zip",
                                 headers={"Content-Disposition": attachment("cutouts.zip")})

    page = page or Path(os.environ.get("CUTOUT_PAGE", "/srv/page"))
    if page.is_dir():
        app.mount("/", StaticFiles(directory=page, html=True))
    return app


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


def zipped(studio: Studio, chosen: list[Picture]):
    pipe, todo, busy = _Pipe(), deque(chosen), deque()
    with zipfile.ZipFile(pipe, "w", zipfile.ZIP_STORED) as z:
        while todo or busy:
            while todo and len(busy) < 4:  # a few at a time: each one is large in memory
                p = todo.popleft()
                busy.append((p, studio.pool.submit(p.finished)))
            p, job = busy.popleft()
            try:
                z.writestr(f"{p.name}.png", job.result())
            except (Refused, OSError):  # deleted or emptied meanwhile
                continue
            yield pipe.take()
    yield pipe.take()
