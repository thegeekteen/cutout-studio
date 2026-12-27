"""Upscale, cut out the background and save print-ready PNGs.  usage: cutout.py name=file.jpg ..."""
import sys, time
import numpy as np, torch, onnxruntime as ort
from PIL import Image
from scipy import ndimage
from spandrel import ModelLoader
from pymatting import estimate_foreground_ml

LONG = 3000  # px on the long side: 10 inches at 300 dpi
esr = ModelLoader().load_from_file("/models/RealESRGAN_x4plus.pth").model.eval()
seg = ort.InferenceSession("/models/BiRefNet-general-epoch_244.onnx", providers=["CPUExecutionProvider"])

def upscale(im, tile=256, pad=16):
    x = torch.from_numpy(np.asarray(im, np.float32) / 255).permute(2, 0, 1)[None]
    _, _, h, w = x.shape
    out = torch.zeros(3, h * 4, w * 4)
    with torch.inference_mode():
        for y in range(0, h, tile):
            for c in range(0, w, tile):
                y0, c0 = max(y - pad, 0), max(c - pad, 0)
                r = esr(x[:, :, y0:y + tile + pad, c0:c + tile + pad])[0]
                th, tw = min(tile, h - y) * 4, min(tile, w - c) * 4
                out[:, y * 4:y * 4 + th, c * 4:c * 4 + tw] = r[:, (y - y0) * 4:(y - y0) * 4 + th, (c - c0) * 4:(c - c0) * 4 + tw]
    big = Image.fromarray((out.clamp(0, 1).permute(1, 2, 0).numpy() * 255).round().astype(np.uint8))
    k = LONG / max(big.size)
    return big.resize((round(big.width * k), round(big.height * k)), Image.LANCZOS)

def mask(im):
    x = np.asarray(im.resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    y = seg.run(None, {seg.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[-1][0, 0]
    y = 1 / (1 + np.exp(-y))
    return np.asarray(Image.fromarray(y.astype(np.float32), "F").resize(im.size, Image.BICUBIC))

for arg in sys.argv[1:]:
    name, path = arg.split("=", 1)
    t = time.time()
    big = upscale(Image.open(path).convert("RGB"))
    raw = mask(big)
    np.save(f"/out/work/{name}.mask.npy", (np.clip(raw, 0, 1) * 255).astype(np.uint8))
    big.save(f"/out/work/{name}.big.png", compress_level=1)
    # crisp edge: a soft or shadowed edge would give the Cricut a ragged cut line
    a = np.clip((raw - 0.25) / 0.5, 0, 1)
    lab, n = ndimage.label(a > 0.1)
    if n:
        area = ndimage.sum_labels(np.ones_like(a), lab, range(1, n + 1))
        keep = np.r_[False, area >= max(400, area.max() * 0.002)]
        a = np.where(keep[lab], a, 0)
    rgb = np.asarray(big, np.float64) / 255
    fg = estimate_foreground_ml(rgb, a.astype(np.float64))  # takes the old white out of the edge pixels
    rgba = (np.dstack([fg, a]).clip(0, 1) * 255).round().astype(np.uint8)
    rgba[rgba[..., 3] == 0] = 0
    out = Image.fromarray(rgba, "RGBA")
    l, u, r, d = out.getchannel("A").getbbox()
    out.crop((max(l - 8, 0), max(u - 8, 0), min(r + 8, out.width), min(d + 8, out.height))).save(f"/out/png/{name}.png", dpi=(300, 300))
    print(f"{name}: {time.time() - t:.0f}s", flush=True)
