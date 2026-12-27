"""The two models, in a process of their own.

If the GPU driver takes the process down, the server lives on and tries again on the CPU. It also
lets the server give the memory back when idle. One JSON request per line in, JSON lines out.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

MODELS = os.environ.get("CUTOUT_MODELS", "/data/models")
# Largest tile side, and how far a tile looks past the part of it that is used. With less than 32 the
# borders come out measurably different from a picture done in one piece. A processor is quicker with small tiles.
TILES = {"cuda": (512, 48), "cpu": (288, 32)}


def cuts(length: int, most: int, pad: int) -> tuple[int, list[tuple[int, int, int]]]:
    """Tiles along one side, all of one size and none larger than needed: (size, [(start, from, to)]).

    `from`..`to` is the part of the tile that is used; together these cover the side exactly once.
    """
    n = max(-(-(length - 2 * pad) // (most - 2 * pad)), 1)
    size = min(-(-(length + 2 * pad * (n - 1)) // n), length)
    starts = [min(i * (size - 2 * pad), length - size) for i in range(n)]
    edges = [0] + [s + pad for s in starts[1:]] + [length]
    return size, list(zip(starts, edges, edges[1:]))


def broken(t) -> bool:
    return not bool(t.isfinite().all())


class Upscaler:
    def __init__(self, device: str):
        import torch
        from spandrel import ModelLoader

        self.torch, self.device = torch, device
        self.type = torch.half if device == "cuda" else torch.float  # half the numbers' size, a third faster
        self.net = ModelLoader(device="cpu").load_from_file(f"{MODELS}/RealESRGAN_x4plus.pth").model.eval()
        self.net.to(device, self.type)

    def run(self, rgb: np.ndarray, progress, src: str) -> np.ndarray:
        torch = self.torch
        h, w = rgb.shape[:2]
        th, rows = cuts(h, *TILES[self.device])
        tw, cols = cuts(w, *TILES[self.device])
        out = np.empty((h * 4, w * 4, 3), np.uint8)
        with torch.inference_mode():
            x = torch.from_numpy(rgb.copy()).to(self.device, self.type).permute(2, 0, 1)[None] / 255
            for i, ((y, y0, y1), (c, c0, c1)) in enumerate((r, k) for r in rows for k in cols):
                r = self.net(x[:, :, y:y + th, c:c + tw])[0]
                if broken(r):
                    raise RuntimeError("the model returned broken numbers")
                piece = r[:, (y0 - y) * 4:(y1 - y) * 4, (c0 - c) * 4:(c1 - c) * 4]
                piece = (piece.float().clamp(0, 1) * 255).round().to(torch.uint8).permute(1, 2, 0)
                out[y0 * 4:y1 * 4, c0 * 4:c1 * 4] = piece.cpu().numpy()
                progress((i + 1) / (len(rows) * len(cols)))
                if not os.path.exists(src):
                    raise RuntimeError("cancelled")  # the picture was removed: stop at once
        return out


class Segmenter:
    """BiRefNet: PyTorch on the graphics card, ONNX on the processor, each the fastest in its place."""

    def __init__(self, device: str):
        onnx, torch_file = f"{MODELS}/BiRefNet-general-epoch_244.onnx", f"{MODELS}/BiRefNet-general-epoch_244.pth"
        # a machine with a graphics card may not have the ONNX file: PyTorch then does it, more slowly
        self.ask = self._torch(torch_file, device) if device == "cuda" or not os.path.exists(onnx) else self._onnx(onnx)

    @staticmethod
    def _torch(path: str, device: str):
        import torch

        from .birefnet import load

        kind = torch.half if device == "cuda" else torch.float
        net = load(path).to(device, kind)

        def ask(x: np.ndarray) -> np.ndarray:
            with torch.inference_mode():
                y = net(torch.from_numpy(x).to(device, kind))[0, 0].float()
                if broken(y):
                    raise RuntimeError("the model returned broken numbers")
                return y.sigmoid().cpu().numpy()
        return ask

    @staticmethod
    def _onnx(path: str):
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.enable_cpu_mem_arena = False  # 8 GB at the peak instead of 14, for about a second more
        net = ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])
        return lambda x: 1 / (1 + np.exp(-net.run(None, {net.get_inputs()[0].name: x})[-1][0, 0]))

    def run(self, im: Image.Image) -> Image.Image:
        x = np.asarray(im.resize((1024, 1024), Image.LANCZOS), np.float32) / 255
        x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
        y = self.ask(x.transpose(2, 0, 1)[None].astype(np.float32))
        y = Image.fromarray(y.astype(np.float32)).resize(im.size, Image.BICUBIC)
        return Image.fromarray((np.asarray(y).clip(0, 1) * 255).round().astype(np.uint8))


def pick_device(wanted: str) -> str:
    if wanted == "gpu":
        import torch

        if torch.cuda.is_available():
            return "cuda"
    return "cpu"


def main():
    # libraries like to print; keep the real stdout for ourselves
    pipe = os.fdopen(os.dup(1), "w", buffering=1)
    os.dup2(2, 1)
    say = lambda **m: pipe.write(json.dumps(m) + "\n")
    device = pick_device(sys.argv[1])
    say(device="gpu" if device == "cuda" else "cpu")
    upscaler = segmenter = None
    last = None, None  # the picture just enlarged is the next one to get a mask: no need to read it back
    for line in sys.stdin:
        job = json.loads(line)
        try:
            im = last[1] if job["src"] == last[0] else Image.open(job["src"]).convert("RGB")
            last = None, None
            if job["op"] == "upscale":
                upscaler = upscaler or Upscaler(device)
                big = Image.fromarray(upscaler.run(np.asarray(im), lambda p: say(progress=p), job["src"]))
                big = big.resize(job["size"], Image.LANCZOS)
                big.save(job["dst"], compress_level=1)
                last = job["dst"], big
            else:
                segmenter = segmenter or Segmenter(device)
                segmenter.run(im).save(job["dst"], compress_level=1)
            say(done=True)
        except Exception as e:  # noqa: BLE001 - reported to the server, which decides what to do
            say(error=f"{type(e).__name__}: {e}"[:400])


if __name__ == "__main__":
    main()
