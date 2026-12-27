"""White sticker border with one smooth outer cut line, from /out/png to /out/outlined."""
import glob, os
import numpy as np
from PIL import Image
from scipy import ndimage

R, C = 60, 30  # border width; extra rounding so the blade has no tight notches (px at 3000 long side)

for path in sorted(glob.glob("/out/png/*.png")):
    name = os.path.basename(path)
    if os.path.exists(f"/out/outlined/{name}"):
        continue
    src = Image.open(path).convert("RGBA")
    pad = R + C + 16
    art = Image.new("RGBA", (src.width + 2 * pad, src.height + 2 * pad))
    art.paste(src, (pad, pad))
    solid = np.asarray(art.getchannel("A")) > 127
    grown = ndimage.distance_transform_edt(~solid) <= R + C
    shape = ndimage.binary_fill_holes(ndimage.distance_transform_edt(grown) > C)
    soft = ndimage.gaussian_filter(shape.astype(np.float32), 4)
    edge = np.clip((soft - 0.5) * 10 + 0.5, 0, 1)
    back = Image.new("RGBA", art.size, "white")
    back.putalpha(Image.fromarray((edge * 255).round().astype(np.uint8)))
    out = Image.alpha_composite(back, art)
    out = out.crop(out.getchannel("A").getbbox())
    out.save(f"/out/outlined/{name}", dpi=(300, 300))
    print(name, "pieces:", ndimage.label(shape)[1], flush=True)
