# Handoff: Cutout Studio

Build a web app that runs on this PC: drop in pictures, get back large transparent PNGs with a sticker outline, ready for Cricut Print Then Cut.

The method below already works: it turned 37 character JPGs into PNGs by hand with throwaway scripts. The job is to turn it into an app. Improve on it where you can.

## Status

- **Since 2026-12-28 the app is a page without a backend** (WebGPU, or the processor), served by a small static image; start with `README.md`. The Python version is still here as `old.*` and `backend/`, until the owner says it can go. What was learned on the way:
  - The enlarger used before (`RealESRGAN_x4plus`) is about 8 times slower with WebGPU than with ROCm, in the browser as well as in a container. The small `realesr-general-x4v3` takes about a second and comes very close on drawings. Photos of people were not compared yet.
  - BiRefNet runs on WebGPU only after `deform_conv2d` is rewritten with GridSample, and fits on the processor in a browser (4 GB) only because the end of the model adds its layers up before enlarging them. Both are in `tools/models/export.py`, with a check that the answers stay the same.
  - In a WSL container, WebGPU needs Mesa's experimental `dzn` driver and a layer that claims `fullDrawIndexUint32`. It worked, but the browser is simpler and faster.
  - Not tested: other graphics cards than the Radeon 8060S, and real phones.
  - Next: Electron, then Capacitor for Android, around the same page.
- Test with 1 to 3 pictures, not with all 37: the owner finds that too slow.

- **Stages 1 and 2 were built** in Python (2026-12-27). The rest of this file is kept for the background: what was tried, what failed on the GPU, and stage 3. `reference/` holds the scripts from the first run, as they were.
- The owner approved **stages 1 and 2** below.
- This is a separate project. Do not touch `../laundry-system`, whose Docker stacks may be running.

## What to build

**Stage 1**
- Add many pictures at once (JPG, PNG, WebP), a queue with progress per picture.
- A grid of results on a dark background, so leftover white shows.
- Outline options with live preview: on/off, thickness in mm, colour (white by default), fill enclosed gaps or cut them out.
- Finished size in inches or cm, with a warning when it does not fit the Print Then Cut area.
- Download one PNG or all as a zip. Apply one outline and size to the whole batch.

**Stage 2**
- A brush to restore or erase parts of the cutout, with undo. This is the most useful feature: the model drops thin parts and someone has to bring them back.
- A warning when a picture would cut as more than one piece.

**Stage 3** (sheets and SVG cut lines were built on 2026-12-27; the cartoon model was dropped, because the app is also for photos of people)**:** several stickers on one page, a separate SVG cut line, a faster model for flat cartoons (`RealESRGAN_x4plus_anime_6B`, never tested here).

**Added later:** a Photos tab (better quality, other background) for pictures that are not stickers, and settings that apply to the ticked pictures only (2026-12-28).

**Not wanted:** accounts, online hosting, sending to the Cricut.

## The pipeline that worked

1. **Upscale** with Real-ESRGAN x4plus, loaded through `spandrel`, in 256 px tiles with 16 px padding. Then Lanczos to 3000 px on the long side. In the app, skip the model when the input is already large.
2. **Background mask** with BiRefNet-general (ONNX). Input 1024×1024, ImageNet mean and std, take the last output, apply a sigmoid, resize back with bicubic.
3. **Crisp edge:** `alpha = clip((mask - 0.25) / 0.5, 0, 1)`. A soft edge gives the Cricut a ragged cut.
4. **Drop specks:** keep connected parts (`alpha > 0.1`) of at least `max(400 px, 0.2 % of the largest)`.
5. **Edge colours:** `pymatting.estimate_foreground_ml` takes the old white out of the edge pixels.
6. **Outline:** grow the shape by `R + C` with a distance transform, shrink by `C`, fill holes, blur (sigma 4) and sharpen the edge, then composite the picture on top. At 3000 px: `R = 60`, `C = 30`.

See `reference/cutout.py` and `reference/outline.py`.

Weights (download at run time, keep them out of git):
- https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth
- https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-epoch_244.onnx

### Where it went wrong

- BiRefNet dropped Rapunzel's coil of hair on the floor and Mickey's thin tail. `reference/fix.py` brought them back by colour inside one region.
- That suggests a **smart restore** brush: inside the painted area, bring back only pixels that differ from the background colours. Allow for two background colours, since one source had a pale checkerboard.

### Improvements to consider

- Run the slow steps (1 and 2) once and save the results. Outline, size and brush changes then reuse them and feel instant.
- Work out the outline in real millimetres at the finished size, at 300 dpi, instead of fixed pixels. The first run used a fixed 3000 px (10 in), which is larger than a Letter page allows.

## Cricut limits

From [Cricut's help page](https://help.cricut.com/hc/en-us/articles/360009429814-How-large-can-I-Print-Then-Cut), Explore, Maker and Venture, maximum horizontal × vertical:

| Paper | Area |
|---|---|
| Letter | 7.44 × 9.94 in |
| A4 | 7.2 × 10.62 in |

The corners are partly reserved for sensor marks. Joy 2 is much narrower (about 3 in). Whether Design Space reads a PNG's dpi was not checked, so show each picture's finished size for typing in there.

## The machine

AMD Ryzen AI Max+ 388 (Radeon 8060S, `gfx1151`), WSL2 with Docker. No NVIDIA, so no CUDA. Run everything in containers, install nothing in WSL.

**Since 2026-12-28 both models run on the GPU.** The first plan was: upscale on the GPU, BiRefNet on the CPU, and still work (slowly) with no GPU. These were the times of that plan:

| Per picture | Time |
|---|---|
| Upscale, CPU | about 93 s |
| Upscale, GPU | about 6 s |
| BiRefNet, CPU | about 10 s |
| All steps, CPU only | about 105 s |
| All steps, upscale on GPU | about 21 s |

### GPU in a container (tested 2026-12-27)

Every run needs `--device /dev/dxg` and `-v /usr/lib/wsl/lib/libdxcore.so:/usr/lib/libdxcore.so:ro`.

**ROCm 7.2.1, released, recommended.**
- Image `rocm/pytorch:rocm7.2.1_ubuntu24.04_py3.12_pytorch_release_2.9.1`.
- Install [librocdxg 1.2.0](https://github.com/ROCm/librocdxg/releases/download/v1.2.0/rocdxg-roct_1.2.0_amd64.deb) inside it with `dpkg -i`. Newer releases exist, untested.
- Set `HSA_ENABLE_DXG_DETECTION=1` and `MIOPEN_FIND_MODE=FAST`. Without the second, convolutions fail.

**ROCm 10.3.0 nightly** also works with no settings, on `python:3.12-slim` (`reference/Dockerfile.rocm103`). A nightly can vanish from the index, and it has no MIGraphX.

**Do not use ROCm 10.2.0:** it crashes on real models with a memory aperture violation.

**BiRefNet on the GPU: with PyTorch, not with ONNX** (tested 2026-12-28 on ROCm 7.2.1).
- The PyTorch weights in half precision take about 0.5 s instead of 8 s, with 2 GB of memory. The mask is the same apart from at most 0.03 % of the pixels. The code is `backend/app/birefnet.py`; it gives the same numbers as the authors' code, and the ONNX file is the one that is slightly off.
- On the CPU the ONNX file stays: 8 s against 15 s for PyTorch.
- Real-ESRGAN in half precision is a third faster too. New tile sizes cost almost nothing, so tiles are cut to fit the picture. An overlap of 16 px was too small: up to 1 % of the pixels differed from a picture done in one piece. 48 px fixes that.
- All steps: about 6 s per picture, 4 s each for a batch of 37 (it was 23 s in the same test).

**Do not try the ONNX version with MIGraphX.** It never ran. On 7.2.1 the MIGraphX compile failed after 39 minutes; with deeper templates and stack it grew to 43 GB and Linux killed it after over 3 hours. On the CPU it takes about 10 s. The `onnxruntime_migraphx` line in `reference/Dockerfile.rocm721` belongs to those attempts and can go.

### Practical notes

- Put a memory limit on the containers. An unlimited one took all of WSL's memory once.
- `pymatting` uses numba: give it a writable `NUMBA_CACHE_DIR` and `HOME` if the container does not run as root.
- `spandrel` installed with `--no-deps` still needs `torch`, `torchvision` (matching versions), `safetensors` and `einops`.
- The test images were removed afterwards, so the first build downloads tens of GB again.
- Bind to `127.0.0.1`. The Windows browser reaches it through WSL's localhost forwarding.

## Stack suggestion

Python with FastAPI for the server and the pipeline, one worker thread for the queue, a folder per picture instead of a database. Vue 3 with TypeScript for the page (the owner knows it). One command to start.

## How the owner likes to work

- Show the plan before building anything big.
- Commit small and often, one working piece at a time. Do not push without being asked.
- Look at screenshots of your own screens, desktop and phone size, and fix what looks wrong before showing them.
- Keep reports short and plain.

## Test material and done check

- Source pictures: `/mnt/c/Users/renza/Downloads/Compressed/Disney Characters-20261226T133209Z-1-001.zip`
- Results to compare against: `/mnt/c/Users/renza/Downloads/Compressed/Disney Characters PNG/` (`With outline/` and `No outline/`, 37 each). Do not overwrite them.
- The zip is downloaded data: unpack it into its own empty folder.

Done means: the 37 pictures go through the app, each is checked by eye on a dark background, Rapunzel and Mickey can be fixed with the brush alone, and each finished sticker is one piece.
