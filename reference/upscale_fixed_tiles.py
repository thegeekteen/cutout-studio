import os, sys, time, numpy as np, torch
T = int(os.environ.get("TILE", "256")); S = T + 32
n = 0
from PIL import Image
from spandrel import ModelLoader
dev = sys.argv[1]
esr = ModelLoader().load_from_file("/models/RealESRGAN_x4plus.pth").model.eval().to(dev)
for f in sys.argv[2:]:
    x = torch.from_numpy(np.asarray(Image.open(f).convert("RGB"), np.float32) / 255).permute(2, 0, 1)[None]
    _, _, h, w = x.shape
    out = torch.zeros(3, h * 4, w * 4)
    t = time.time()
    with torch.inference_mode():
        for y in range(0, h, T):
            for c in range(0, w, T):
                # fixed-size tiles (edges padded), so every run of the model has the same shape
                y0, c0 = max(min(y - 16, h - S), 0), max(min(c - 16, w - S), 0)
                r = esr(x[:, :, y0:y0 + S, c0:c0 + S].to(dev))[0].cpu()
                th, tw = min(T, h - y) * 4, min(T, w - c) * 4
                out[:, y * 4:y * 4 + th, c * 4:c * 4 + tw] = r[:, (y - y0) * 4:(y - y0) * 4 + th, (c - c0) * 4:(c - c0) * 4 + tw]
                n += 1; print("tile", n, flush=True)
    print(f"{dev} {w}x{h}: {time.time() - t:.1f}s", flush=True)
