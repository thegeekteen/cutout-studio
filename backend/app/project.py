"""Projects: the folder around a job, with its own stickers, sheets, photos and settings for new pictures.

Pictures and sheets only carry the id of their project. Their files stay where they are, so moving
one to another project is a small change.
"""
import json
import logging
import threading
import time
import uuid
from pathlib import Path

from .sheet import Sheets
from .studio import DEFAULTS, Picture, Studio, clean_name, free_name, save_json

log = logging.getLogger("cutout")

FIRST = "first"  # gets everything from before there were projects


class Projects:
    def __init__(self, root: Path, studio: Studio, sheets: Sheets):
        self.root, self.studio, self.sheets = root / "projects", studio, sheets
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()  # taken before the locks of pictures and sheets, never after
        self.all: dict[str, dict] = {}
        for f in self.root.glob("*.json"):
            try:
                q = json.loads(f.read_text())
                q["defaults"] = {kind: {**d, **q["defaults"][kind]} for kind, d in DEFAULTS.items()}
                self.all[q["id"]] = {k: q[k] for k in ("id", "name", "added", "used", "defaults")}
            except (OSError, ValueError, KeyError, TypeError):
                log.warning("skipping unreadable project %s", f)
        self._adopt()

    def _adopt(self):
        """Nothing may be out of sight: what has no project, or a lost one, gets it here."""
        for p in self.studio.pictures.values():
            if not p.project:
                self._found(FIRST)
                p.project = FIRST
                p.save()
            self._found(p.project)
        for s in self.sheets.all.values():
            if not s.get("project"):
                self._found(FIRST)
                self.sheets.adopt(s, FIRST)
            self._found(s["project"])

    def _found(self, qid: str):
        if qid not in self.all:
            self._make(qid, "My first project" if qid == FIRST else "Found pictures")

    def _save(self, q: dict):
        save_json(self.root / f"{q['id']}.json", q)

    def _free(self, name: str, but: dict | None = None) -> str:
        return free_name(clean_name(name, "project"), {q["name"] for q in self.all.values() if q is not but})

    def _make(self, qid: str, name: str, defaults: dict | None = None) -> dict:
        now = time.time()
        q = {"id": qid, "name": self._free(name), "added": now, "used": now,
             "defaults": {k: dict(d) for k, d in (defaults or self.studio.defaults).items()}}
        self._save(q)
        self.all[qid] = q
        return q

    def create(self, name: str) -> dict:
        with self.lock:
            return self._make(uuid.uuid4().hex[:12], name)

    def rename(self, q: dict, name: str):
        with self.lock:
            q["name"] = self._free(name, but=q)
            self.touch(q["id"])

    def touch(self, qid: str):
        """The list shows what was worked on last first."""
        with self.lock:
            if q := self.all.get(qid):
                q["used"] = time.time()
                self._save(q)

    def set_some(self, q: dict, kind: str, pictures: list[Picture], change: dict):
        """New pictures in this project, and the next new project, start with these too."""
        with self.lock:
            q["defaults"][kind] = {**q["defaults"][kind], **change}
            self.touch(q["id"])
            self.studio.remember(kind, change)
        self.studio.set_some(pictures, change)

    def sheets_of(self, qid: str) -> list[dict]:
        return sorted((s for s in list(self.sheets.all.values()) if s["project"] == qid), key=lambda s: s["added"])

    def remove(self, q: dict):
        """With everything in it. Its file goes last: stopped halfway, the rest is still there to delete."""
        with self.lock:
            self.all.pop(q["id"], None)
            self.studio.remove(self.studio.of(q["id"]))
            for s in self.sheets_of(q["id"]):
                self.sheets.remove(s)
            (self.root / f"{q['id']}.json").unlink(missing_ok=True)

    # ---------- for the user ----------

    def public(self, q: dict) -> dict:
        pictures = self.studio.of(q["id"])
        return {
            "id": q["id"], "name": q["name"],
            "stickers": sum(p.kind == "sticker" for p in pictures),
            "photos": sum(p.kind == "photo" for p in pictures),
            "sheets": len(self.sheets_of(q["id"])),
            "ready": sum(p.status == "ready" for p in pictures),
            "busy": sum(p.status in ("queued", "processing") for p in pictures),
            "faces": [{"id": p.id, "kind": p.kind, "status": p.status, "revision": p.revision} for p in pictures[:4]],
        }

    def listing(self) -> list[dict]:
        return [self.public(q) for q in sorted(list(self.all.values()), key=lambda q: -q["used"])]
