"""Puts back parts the model dropped, by colour, inside one region of the picture."""
import numpy as np
from PIL import Image
from scipy import ndimage
from pymatting import estimate_foreground_ml

for name, region in (("rapunzel", (0.0, 0.70, 1.0, 1.0)), ("mickey-mouse", (0.0, 0.80, 0.35, 1.0))):
    big = Image.open(f"/out/work/{name}.big.png").convert("RGB")
    rgb = np.asarray(big, np.float64) / 255
    a = np.clip((np.load(f"/out/work/{name}.mask.npy") / 255 - 0.25) / 0.5, 0, 1)
    if name == "rapunzel":  # golden hair on pure white; the grey floor shadow has no colour
        extra = np.clip((np.ptp(rgb, axis=2) * 255 - 14) / 24, 0, 1)
    else:  # black tail on a pale checkerboard
        extra = np.clip((170 - rgb.mean(axis=2) * 255) / 80, 0, 1)
    h, w = a.shape
    l, u, r, d = region
    box = np.zeros_like(a)
    box[int(u * h):int(d * h), int(l * w):int(r * w)] = 1
    a = np.maximum(a, extra * box)
    holes = ndimage.binary_fill_holes(a > 0.5) & ~(a > 0.5)  # pale highlights inside the hair
    lab, n = ndimage.label(holes)
    if n:
        small = np.r_[False, ndimage.sum_labels(holes, lab, range(1, n + 1)) < 1500]
        a[small[lab]] = 1
    lab, n = ndimage.label(a > 0.1)
    area = ndimage.sum_labels(np.ones_like(a), lab, range(1, n + 1))
    a = np.where(np.r_[False, area >= max(400, area.max() * 0.002)][lab], a, 0)
    rgba = (np.dstack([estimate_foreground_ml(rgb, a), a]).clip(0, 1) * 255).round().astype(np.uint8)
    rgba[rgba[..., 3] == 0] = 0
    out = Image.fromarray(rgba, "RGBA")
    l, u, r, d = out.getchannel("A").getbbox()
    out.crop((max(l - 8, 0), max(u - 8, 0), min(r + 8, w), min(d + 8, h))).save(f"/out/png/{name}.png", dpi=(300, 300))
    print("fixed", name)
