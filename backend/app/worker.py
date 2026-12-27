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
TILE, PAD = 256, 16


class Upscaler:
    def __init__(self, device: str):
        import torch
        from spandrel import ModelLoader

        self.torch, self.device = torch, device
        self.net = ModelLoader(device="cpu").load_from_file(f"{MODELS}/RealESRGAN_x4plus.pth").model.eval().to(device)

    def run(self, rgb: np.ndarray, progress, src: str) -> np.ndarray:
        torch, side = self.torch, TILE + 2 * PAD
        h, w = rgb.shape[:2]
        # every tile has the same shape: the GPU compiles its kernels once
        x = np.pad(rgb, ((0, max(side - h, 0)), (0, max(side - w, 0)), (0, 0)), mode="edge")
        x = torch.from_numpy(x.astype(np.float32) / 255).permute(2, 0, 1)[None]
        ph, pw = x.shape[2:]
        out = np.zeros((h * 4, w * 4, 3), np.uint8)
        spots = [(y, c) for y in range(0, h, TILE) for c in range(0, w, TILE)]
        with torch.inference_mode():
            for i, (y, c) in enumerate(spots):
                y0, c0 = max(min(y - PAD, ph - side), 0), max(min(c - PAD, pw - side), 0)
                r = self.net(x[:, :, y0:y0 + side, c0:c0 + side].to(self.device))[0].float().cpu()
                if not torch.isfinite(r).all():
                    raise RuntimeError("the model returned broken numbers")
                th, tw = min(TILE, h - y) * 4, min(TILE, w - c) * 4
                a, b = (y - y0) * 4, (c - c0) * 4
                piece = r[:, a:a + th, b:b + tw].clamp(0, 1).permute(1, 2, 0).numpy()
                out[y * 4:y * 4 + th, c * 4:c * 4 + tw] = (piece * 255).round().astype(np.uint8)
                progress((i + 1) / len(spots))
                if not os.path.exists(src):
                    raise RuntimeError("cancelled")  # the picture was removed: stop at once
        return out


class Segmenter:
    def __init__(self):
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.enable_cpu_mem_arena = False  # 8 GB at the peak instead of 14, for about a second more
        self.net = ort.InferenceSession(f"{MODELS}/BiRefNet-general-epoch_244.onnx", options, providers=["CPUExecutionProvider"])

    def run(self, im: Image.Image) -> Image.Image:
        x = np.asarray(im.resize((1024, 1024), Image.LANCZOS), np.float32) / 255
        x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
        y = self.net.run(None, {self.net.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[-1][0, 0]
        y = 1 / (1 + np.exp(-y))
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
    for line in sys.stdin:
        job = json.loads(line)
        try:
            im = Image.open(job["src"]).convert("RGB")
            if job["op"] == "upscale":
                upscaler = upscaler or Upscaler(device)
                big = Image.fromarray(upscaler.run(np.asarray(im), lambda p: say(progress=p), job["src"]))
                big.resize(job["size"], Image.LANCZOS).save(job["dst"], compress_level=1)
            else:
                segmenter = segmenter or Segmenter()
                segmenter.run(im).save(job["dst"], compress_level=1)
            say(done=True)
        except Exception as e:  # noqa: BLE001 - reported to the server, which decides what to do
            say(error=f"{type(e).__name__}: {e}"[:400])


if __name__ == "__main__":
    main()
