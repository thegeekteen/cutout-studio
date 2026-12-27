"""Keeps the model process running, restarts it when it breaks, and fetches the model files."""
import hashlib
import json
import logging
import os
import queue
import subprocess
import sys
import threading
import urllib.request
from pathlib import Path

log = logging.getLogger("cutout")

MODELS = Path(os.environ.get("CUTOUT_MODELS", "/data/models"))
FILES = {
    "RealESRGAN_x4plus.pth": (
        "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth",
        67040989, "4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1"),
    "BiRefNet-general-epoch_244.onnx": (
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-epoch_244.onnx",
        972666916, "58f621f00f5d756097615970a88a791584600dcf7c45b18a0a6267535a1ebd3c"),
    "BiRefNet-general-epoch_244.pth": (
        "https://github.com/ZhengPeng7/BiRefNet/releases/download/v1/BiRefNet-general-epoch_244.pth",
        885082437, "11341a6a1c12646627e8d28da025bfec8aad027929d377cbe8fd4759636cc77c"),
}
NOT_FOR = {"gpu": ".onnx", "cpu": ".pth"}  # the same model twice; each device has its fastest form
IDLE_S = {"gpu": 1200, "cpu": 300}  # give the models' memory back after this long without work (2 GB; 8 GB)
SILENCE_S = {"gpu": 120, "cpu": 400}  # no sign of life for this long means it hangs


class WorkerFailed(Exception):
    pass


class WorkerDied(WorkerFailed):
    pass


class Engine:
    def __init__(self):
        self.device = os.environ.get("CUTOUT_DEVICE", "cpu")
        self.ready = False
        self.message: str | None = "Starting"
        self._proc: subprocess.Popen | None = None
        self._lines: queue.Queue = queue.Queue()
        self._lock = threading.Lock()
        self._idle: threading.Timer | None = None
        self._gpu_failures: dict[str, int] = {}  # in a row, for each of the two models

    # ---------- model files ----------

    def fetch_models(self):
        try:
            MODELS.mkdir(parents=True, exist_ok=True)
            for name, (url, size, sha) in FILES.items():
                if name.startswith("BiRefNet") and name.endswith(NOT_FOR[self.device]):
                    continue
                target = MODELS / name
                if not target.exists() or target.stat().st_size != size:
                    self._download(url, target, size, sha)
            self.message, self.ready = None, True
        except Exception as e:  # noqa: BLE001 - shown on the page
            log.exception("model download failed")
            self.message = f"Could not download the model files ({e}). Check the internet connection and restart."

    def _download(self, url: str, target: Path, size: int, sha: str):
        part, digest, got = target.with_suffix(".part"), hashlib.sha256(), 0
        with urllib.request.urlopen(url, timeout=60) as r, open(part, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
                digest.update(chunk)
                got += len(chunk)
                self.message = f"First start: downloading the models, {got * 100 // size}% of {size // 1_000_000} MB"
        if digest.hexdigest() != sha:
            part.unlink()
            raise RuntimeError(f"{target.name} arrived damaged")
        part.replace(target)

    # ---------- running a job ----------

    def run(self, op: str, src: Path, dst: Path, progress=lambda p: None, cancelled=lambda: False, **more):
        """One model step. If the GPU breaks, the same step is done again on the CPU."""
        with self._lock:
            if self._idle:
                self._idle.cancel()
            job = {"op": op, "src": str(src), "dst": str(dst), **more}
            try:
                self._ask(job, progress)
                if self.device == "gpu":
                    self._gpu_failures[op] = 0
            except WorkerFailed as e:
                if cancelled():
                    raise
                if self.device != "gpu" and not isinstance(e, WorkerDied):
                    raise
                log.warning("%s failed on the %s (%s), trying on the CPU", op, self.device, e)
                was = self.device
                self.stop()
                self.device = "cpu"
                self._ask(job, progress)
                if was == "gpu":
                    self._gpu_failures[op] = self._gpu_failures.get(op, 0) + 1
                    if self._gpu_failures[op] < 2:  # once can be bad luck; twice in a row and we stay on the CPU
                        self.stop()
                        self.device = "gpu"
            finally:
                self._idle = threading.Timer(IDLE_S[self.device], self._stop_if_idle)
                self._idle.daemon = True
                self._idle.start()

    def _start(self):
        self._lines = lines = queue.Queue()
        self._proc = proc = subprocess.Popen(
            [sys.executable, "-m", "app.worker", self.device],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)

        def pump():
            for line in proc.stdout:
                lines.put(json.loads(line))
            lines.put(None)

        threading.Thread(target=pump, daemon=True).start()
        self.device = self._next()["device"]

    def _next(self) -> dict:
        try:
            m = self._lines.get(timeout=SILENCE_S[self.device])
        except queue.Empty:
            self.stop()
            raise WorkerDied("the model process stopped responding") from None
        if m is None:
            self.stop()
            raise WorkerDied("the model process stopped, maybe out of memory")
        return m

    def _ask(self, job: dict, progress):
        if self._proc is None or self._proc.poll() is not None:
            self._start()
        try:
            self._proc.stdin.write(json.dumps(job) + "\n")
        except OSError:
            self.stop()
            raise WorkerDied("the model process stopped") from None
        while True:
            m = self._next()
            if "error" in m:
                raise WorkerFailed(m["error"])
            if m.get("done"):
                return
            progress(m["progress"])

    def _stop_if_idle(self):
        if self._lock.acquire(blocking=False):
            try:
                self.stop()
            finally:
                self._lock.release()

    def stop(self):
        proc, self._proc = self._proc, None
        if proc:
            proc.kill()
            proc.wait()
