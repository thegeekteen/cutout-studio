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
from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .engine import Engine
from .imaging import DPI, MAX_IN, cut_line
from .project import Projects
from .sheet import MOST, Sheets, drawn
from .studio import VIEW, Picture, Refused, Studio, free_name, png_bytes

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


class PhotoSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    quality: Literal[1, 2, 4]
    background: Literal["keep", "remove", "color"]
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")


Kind = Literal["sticker", "photo"]


def merged(kind: str, old: dict, change: dict) -> dict:
    try:
        return (PhotoSettings if kind == "photo" else Settings)(**{**old, **change}).model_dump()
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


class NewProject(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class ChangeSome(Ids):
    project: str
    kind: Kind
    settings: dict


class NewSheet(Ids):
    project: str
    paper: Literal["letter", "a4"] = "letter"


class SheetItem(BaseModel):
    id: str = Field(pattern=r"^[0-9a-zA-Z-]{1,40}$")
    picture: str = Field(max_length=40)
    page: int = Field(ge=1, le=99)
    x: float = Field(ge=-30, le=30)
    y: float = Field(ge=-30, le=30)
    size_in: float = Field(ge=0.5, le=MAX_IN)
    angle: float = Field(ge=0, lt=360)


class SheetChange(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    paper: Literal["letter", "a4"] | None = None
    gap_mm: float | None = Field(default=None, ge=0, le=20)
    corners: bool | None = None
    pages: int | None = Field(default=None, ge=1, le=99)
    items: list[SheetItem] | None = Field(default=None, max_length=MOST)


class SheetAdd(Ids):
    size_in: float = Field(default=3, ge=0.5, le=MAX_IN)


class Arrange(BaseModel):
    mode: Literal["keep", "size", "fit"]
    size_in: float = Field(default=3, ge=0.5, le=MAX_IN)


class Strokes(BaseModel):
    strokes: list[Stroke] = Field(max_length=2000)


def create_app(root: Path, engine: Engine | None = None, page: Path | None = None) -> FastAPI:
    engine = engine or Engine()
    studio = Studio(root, engine)
    sheets = Sheets(root, studio)
    projects = Projects(root, studio, sheets)

    @asynccontextmanager
    async def life(_):
        threading.Thread(target=engine.fetch_models, daemon=True).start()
        studio.start()
        yield
        studio.close()

    app = FastAPI(title="Cutout Studio", lifespan=life, docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.state.studio, app.state.sheets, app.state.projects = studio, sheets, projects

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

    def project(qid: str) -> dict:
        q = projects.all.get(qid)
        if q is None:
            raise HTTPException(404, "That project is gone.")
        return q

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

    def a(kind: str, pid: str) -> Picture:
        p = ready(pid)
        if p.kind != kind:
            raise HTTPException(409, f"This works only for a {kind}.")
        return p

    @app.get("/api/health")
    def health():
        return {"device": engine.device, "ready": engine.ready, "message": engine.message}

    # ---------- projects ----------

    @app.get("/api/projects")
    def all_projects():
        return {"projects": projects.listing()}

    @app.post("/api/projects")
    def new_project(body: NewProject):
        return projects.public(projects.create(body.name))

    @app.patch("/api/projects/{qid}")
    def rename_project(qid: str, body: NewProject):
        q = project(qid)
        projects.rename(q, body.name)
        return projects.public(q)

    @app.delete("/api/projects/{qid}", status_code=204)
    def remove_project(qid: str):
        """With everything in it. What is still being worked on is cancelled."""
        projects.remove(project(qid))

    @app.post("/api/projects/{qid}/duplicate")
    def duplicate_project(qid: str):
        q = project(qid)
        return projects.public(made(lambda: projects.duplicate(q)))

    @app.post("/api/projects/{qid}/move")
    def move(qid: str, body: Ids):
        """Pictures from other projects into this one."""
        q = project(qid)
        made(lambda: projects.move(q, [p for i in set(body.ids) if (p := studio.pictures.get(i))]))
        return projects.public(q)

    @app.get("/api/projects/{qid}/download.zip")
    def download_project(qid: str, svg: bool = False):
        """Everything that is finished, in a folder for each kind."""
        q = project(qid)
        inside = lambda folder, files: [(f"{folder}/{name}", data) for name, data in files]
        some = [lambda p=p, folder=folder: inside(folder, p.files(svg))
                for kind, folder in (("sticker", "Stickers"), ("photo", "Photos")) for p in finished(qid, kind)]
        pages, taken = [], []
        for s in projects.sheets_of(qid):
            taken.append(free_name(s["name"], taken))  # two sheets may have the same name
            for n in sorted({i["page"] for i in sheets.live(s)}):
                pages.append(lambda s=s, n=n, name=taken[-1]: inside("Sheets", page_files(s, n, svg, name)))
        if not some and not pages:
            raise HTTPException(409, "Nothing is finished in this project yet.")
        return zipped(f"{q['name']}.zip", studio, some, pages)

    # ---------- pictures ----------

    def here(p: Picture) -> dict:
        """A new picture, unless its project was deleted while it was being added."""
        if p.project not in projects.all:
            studio.remove([p])
            raise HTTPException(404, "That project is gone.")
        projects.touch(p.project)
        return p.public()

    @app.get("/api/pictures")
    def pictures(project_id: str = Query(alias="project")):
        return {"defaults": project(project_id)["defaults"], "pictures": studio.listing(project_id)}

    @app.post("/api/pictures")
    def add(files: list[UploadFile] = File(), project_id: str = Query(alias="project"), kind: Kind = "sticker"):
        q = project(project_id)
        added, rejected = [], []
        for f in files:
            name = f.filename or "picture"
            try:
                data = f.file.read(MAX_FILE + 1)
                if len(data) > MAX_FILE:
                    raise Refused("This file is larger than 60 MB.")
                added.append(here(studio.add(name, data, kind, q["id"], q["defaults"][kind])))
            except Refused as e:
                rejected.append({"name": name, "reason": str(e)})
        return {"pictures": added, "rejected": rejected}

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
        projects.touch(p.project)
        if body.settings is not None:
            studio.set_settings(p, merged(p.kind, p.settings, body.settings))
        if body.name is not None:
            studio.rename(p, body.name)
        if body.nothing_missing:
            studio.nothing_missing(p)
        return p.public()

    @app.delete("/api/pictures/{pid}", status_code=204)
    def remove(pid: str):
        studio.remove([get(pid)])

    @app.patch("/api/settings")
    def change_some(body: ChangeSome):
        """The same change for several pictures of one kind. New ones start with it too."""
        q = project(body.project)
        checked = merged(body.kind, q["defaults"][body.kind], body.settings)
        chosen = [p for i in dict.fromkeys(body.ids) if (p := studio.pictures.get(i)) and p.kind == body.kind and p.project == q["id"]]
        projects.set_some(q, body.kind, chosen, {k: checked[k] for k in body.settings})
        return pictures(q["id"])

    @app.post("/api/pictures/{pid}/sticker")
    def make_sticker(pid: str):
        p = get(pid)
        if p.kind != "photo":
            raise HTTPException(409, "This is a sticker already.")
        return here(made(lambda: studio.sticker_of(p, project(p.project)["defaults"]["sticker"])))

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
        return Response(a("sticker", pid).shown()[0], media_type="image/png", headers=keep)

    @app.get("/api/pictures/{pid}/look.webp")
    def look(pid: str, most: int = Query(default=600, ge=50, le=VIEW)):
        """The finished photo, small enough to show."""
        p = a("photo", pid)
        return Response(made(lambda: p.look(most)), media_type="image/webp", headers=keep)

    @app.get("/api/pictures/{pid}/before.png")
    def before(pid: str):
        view = get(pid).file("input_view.png")
        return FileResponse(view if view.exists() else get(pid).file("input.png"), headers=keep)

    @app.get("/api/pictures/{pid}/sticker.png")
    def sticker(pid: str, size: float = Query(ge=0.5, le=MAX_IN)):
        """The finished sticker at one size, to put on a sheet: the outline keeps its millimetres."""
        p = a("sticker", pid)
        return Response(made(lambda: png_bytes(drawn(p, size, min(200, 1000 / size))[0])), media_type="image/png", headers=keep)

    @app.get("/api/pictures/{pid}/{layer}.png")
    def layer(pid: str, layer: Literal["source", "base", "smart"]):
        f = ready(pid).file(f"editor_{layer}.png")
        if not f.exists():
            raise HTTPException(409, "The background of this photo was not removed.")
        return FileResponse(f, headers=keep)

    @app.get("/api/pictures/{pid}/strokes")
    def strokes(pid: str):
        return {"strokes": get(pid).strokes}

    @app.put("/api/pictures/{pid}/strokes")
    def paint(pid: str, body: Strokes):
        p = ready(pid)
        if p.kind == "photo" and not p.facts.get("cut"):
            raise HTTPException(409, "The background of this photo was not removed.")
        studio.set_strokes(p, [s.model_dump() for s in body.strokes])
        projects.touch(p.project)
        return p.public()

    @app.get("/api/pictures/{pid}/download")
    def download(pid: str):
        p = ready(pid)
        return sent(*made(lambda: p.files())[0])

    @app.get("/api/pictures/{pid}/cut.svg")
    def cut(pid: str):
        p = a("sticker", pid)
        return sent(*made(lambda: p.files(svg=True, png=False))[0])

    def finished(qid: str, kind: str) -> list[Picture]:
        return [p for p in studio.of(qid) if p.kind == kind and p.status == "ready" and (kind == "photo" or p.facts.get("content"))]

    @app.get("/api/download.zip")
    def download_all(project_id: str = Query(alias="project"), kind: Kind = "sticker", svg: bool = False, ids: str | None = None):
        q = project(project_id)
        wanted = set(ids.split(",")) if ids else None
        chosen = [p for p in finished(q["id"], kind) if wanted is None or p.id in wanted]
        if not chosen:
            raise HTTPException(409, "No picture is ready yet.")
        return zipped(f"{q['name']} {kind}s.zip", studio, [lambda p=p: p.files(svg) for p in chosen])

    # ---------- sticker sheets ----------

    def sheet(sid: str) -> dict:
        s = sheets.all.get(sid)
        if s is None:
            raise HTTPException(404, "That sheet is gone.")
        return s

    @app.get("/api/sheets")
    def all_sheets(project_id: str = Query(alias="project")):
        return {"sheets": [sheets.brief(s) for s in projects.sheets_of(project(project_id)["id"])]}

    @app.post("/api/sheets")
    def new_sheet(body: NewSheet):
        q = project(body.project)
        s = made(lambda: sheets.create(body.ids, body.paper, q["id"]))
        if q["id"] not in projects.all:  # deleted meanwhile
            sheets.remove(s)
            raise HTTPException(404, "That project is gone.")
        projects.touch(q["id"])
        return sheets.full(s)

    @app.get("/api/sheets/{sid}")
    def one_sheet(sid: str):
        return sheets.full(sheet(sid))

    @app.patch("/api/sheets/{sid}")
    def change_sheet(sid: str, body: SheetChange):
        s = sheet(sid)
        sheets.update(s, body.model_dump(exclude_none=True))
        projects.touch(s["project"])
        return sheets.full(s)

    @app.delete("/api/sheets/{sid}", status_code=204)
    def remove_sheet(sid: str):
        sheets.remove(sheet(sid))

    @app.post("/api/sheets/{sid}/add")
    def add_to_sheet(sid: str, body: SheetAdd):
        s = sheet(sid)
        made(lambda: sheets.add(s, body.ids, body.size_in))
        return sheets.full(s)

    @app.post("/api/sheets/{sid}/arrange")
    def arrange_sheet(sid: str, body: Arrange):
        s = sheet(sid)
        made(lambda: sheets.arrange(s, body.mode, body.size_in))
        return sheets.full(s)

    def filled(s: dict) -> list[int]:
        pages = sorted({i["page"] for i in sheets.live(s)})
        if not pages:
            raise HTTPException(409, "There is nothing on this sheet yet.")
        return pages

    def page_files(s: dict, n: int, svg: bool, name: str = "") -> list[tuple[str, bytes]]:
        out = sheets.draw(s, n, DPI)
        name = name or s["name"]
        name = name if s["pages"] == 1 else f"{name} page {n}"
        files = [(f"{name}.png", png_bytes(out, 4, dpi=(DPI, DPI)))]
        return files + [(f"{name}.svg", cut_line(np.asarray(out.getchannel("A")), DPI).encode())] if svg else files

    @app.get("/api/sheets/{sid}/preview.png")
    def sheet_preview(sid: str):
        s = sheet(sid)
        page = next(iter(sorted({i["page"] for i in sheets.live(s)})), 1)
        return Response(made(lambda: png_bytes(sheets.draw(s, page, 60, whole=True))), media_type="image/png", headers=keep)

    @app.get("/api/sheets/{sid}/download")
    def sheet_download(sid: str, svg: bool = False):
        """One page without a cut line is a PNG; anything more is a zip."""
        s = sheet(sid)
        pages = filled(s)
        if len(pages) == 1 and not svg:
            return sent(*made(lambda: page_files(s, pages[0], False))[0])
        return zipped(f"{s['name']}.zip", studio, [], [lambda n=n: page_files(s, n, svg) for n in pages])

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
    kind = {"svg": "image/svg+xml", "jpg": "image/jpeg"}.get(name.rsplit(".", 1)[-1], "image/png")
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


def zipped(name: str, studio: Studio, jobs: list, slow: list | None = None) -> StreamingResponse:
    return StreamingResponse(_zip(studio, jobs, slow or []), media_type="application/zip", headers={"Content-Disposition": attachment(name)})


def _zip(studio: Studio, jobs: list, slow: list):
    """Each job makes a list of (name, bytes). The slow ones, pages of a sheet, use the pool themselves:
    they run one at a time and outside it, or they could wait for each other for ever."""
    pipe, todo, busy = _Pipe(), deque(jobs), deque()
    with zipfile.ZipFile(pipe, "w", zipfile.ZIP_STORED) as z:
        while todo or busy or slow:
            while todo and len(busy) < 4:  # a few at a time: each one is large in memory
                busy.append(studio.pool.submit(todo.popleft()))
            try:
                for name, data in busy.popleft().result() if busy else slow.pop(0)():
                    z.writestr(name, data)
            except (Refused, OSError):  # deleted or emptied meanwhile
                continue
            yield pipe.take()
    yield pipe.take()
