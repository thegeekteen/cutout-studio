# Handoff: Cutout Studio

Drop in pictures, get back large transparent PNGs with a sticker outline, ready for Cricut Print Then Cut. `README.md` tells what it does and where the code is. This file is for whoever works on it next: what was learned, and what is left.

## Status

- Since 2026-12-28 the app is a page without a backend (WebGPU, or the processor), served by a small static image.
- **Next:** Electron, then Capacitor for Android, around the same page.
- **Not tested:** other graphics cards than the Radeon 8060S, real phones, how fast moving and zooming feels on a real trackpad (only simulated), and the fast enlarger on photos of people.
- **Not wanted:** accounts, sending to the Cricut.
- The first version was a Python server for AMD cards in WSL. It is only in git now, before the commit that removed `backend/`, with its scripts, its notes on ROCm and a longer version of this file.

## How a sticker is made

1. **Enlarge** with Real-ESRGAN, in tiles that overlap. Skipped when the picture is large already.
2. **Background mask** with BiRefNet: 1024 × 1024, ImageNet mean and std, sigmoid, resized back with bicubic.
3. **Crisp edge:** `alpha = clip((mask - 0.25) / 0.5, 0, 1)`. A soft edge gives the Cricut a ragged cut.
4. **Drop specks:** small loose parts go.
5. **Edge colours:** take the old background out of the edge pixels.
6. **Outline:** grow the shape, shrink it a little, fill holes, smooth, then put the picture on top. In real millimetres at the finished size, at 300 dpi.

Steps 1 and 2 are slow, so their results are kept. Outline, size and brush reuse them.

## What was learned

- The large enlarger (`RealESRGAN_x4plus`) is about 8 times slower with WebGPU than it was with ROCm. The small `realesr-general-x4v3` takes about a second and comes very close on drawings.
- BiRefNet runs on WebGPU only after `deform_conv2d` is rewritten with GridSample. It fits on the processor in a browser (4 GB) only because the end of the model adds its layers up before enlarging them. Both are in `tools/models/export.py`, with a check that the answers stay the same.
- BiRefNet drops thin parts: Rapunzel's coil of hair on the floor, Mickey's tail. That is why there is a "smart" brush, which brings back only what differs from the background. It allows for two background colours, since one picture had a pale checkerboard.
- Brush strokes are saved in pixels of the editor's picture (1500 long at most), but the brush is sized in pixels of the screen. So zooming in gives finer work, and strokes fit whatever the zoom or quality was.
- Splitting follows shapes, not boxes: on a page of six faces, the ear of one reached into the box of the next. Each piece is cut from the picture as it came, its neighbours are painted over with the background colour, and it goes through both models again. The background model sees 1024 × 1024 pixels, so a face alone gets a finer edge, and white parts it had left out on the full page came back. Brush work is moved along, because the models would make the same mistakes again.
- Touch-ups change `input.png`, the picture as it came, and everything else is made again. So the models, "Split" and "Make a sticker of this" need to know nothing about them. The first version stays in `input_first.png`. The page fills at full size and hands in the pixels, so what is kept is what was on the screen.
- Filling copies matching patches from around the spot, no model. Averaging the patches loses the grain, and copying single pixels from the start brings in far-off colours; so it averages on the small copies and copies only at the end. The whole brush is replaced, also its soft edge, or a rim of the old colour stays.
- "Find more like this" first compared the example with its surroundings, and then took clouds for the dot. Now it takes the most even patch with the sharpest edge. Measured with 25 grey dots, two pictures, three example dots each and one picture in two sizes, slider in the middle: 20 to 23 found in six of nine cases, with 1 to 7 wrong ones on plain ground and 24 to 37 with an example on fur. A dot touching an edge found only 9 to 14, and one small dot on rough rock found 277 wrong ones. So the example should stand free. A brush six times as wide as the dot picks the wrong thing more often.
- Light, half see-through text is found on water and fur, but only partly on rock.
- A picture the browser got from a file cannot be shown any more once that file is written again. `Core.view` hands out copies.
- A pinch on a trackpad reaches the page as a wheel event with Ctrl, in small steps. A mouse wheel comes in steps of about 100, so `view.ts` limits them.
- In a WSL container, WebGPU needs Mesa's experimental `dzn` driver and a layer that claims `fullDrawIndexUint32`. It worked, but the browser is simpler and faster.
- Put a memory limit on containers. One without took all of WSL's memory once.

## Cricut limits

From [Cricut's help page](https://help.cricut.com/hc/en-us/articles/360009429814-How-large-can-I-Print-Then-Cut), Explore, Maker and Venture, maximum horizontal × vertical:

| Paper | Area |
|---|---|
| Letter | 7.44 × 9.94 in |
| A4 | 7.2 × 10.62 in |

The corners are partly reserved for sensor marks. Joy 2 is much narrower (about 3 in). Whether Design Space reads a PNG's dpi was not checked, so each picture shows its finished size for typing in there.

## How the owner likes to work

- Show the plan before building anything big.
- Commit small and often, one working piece at a time. Do not push without being asked.
- Look at screenshots of your own screens, desktop and phone size, and fix what looks wrong before showing them.
- Test with 1 to 3 pictures, not with all 37: that is too slow.
- Run everything in containers, install nothing in WSL. Other projects' Docker stacks may be running: leave them alone.
- Keep reports short and plain.

## Test material

- Source pictures: `/mnt/c/Users/renza/Downloads/Compressed/Disney Characters-20261226T133209Z-1-001.zip`. It is downloaded data: unpack it into its own empty folder.
- Results to compare against: `/mnt/c/Users/renza/Downloads/Compressed/Disney Characters PNG/` (`With outline/` and `No outline/`, 37 each). Do not overwrite them.
