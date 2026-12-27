# Cutout Studio

Drop in pictures, get back large transparent PNGs with a sticker outline, ready for Cricut Print Then Cut. It runs on this PC only; no picture leaves it.

## Start

```
./start.sh
```

Then open http://localhost:8700. The first start downloads and builds a lot (over 10 GB with the graphics card, plus 1 GB of models). Later starts take seconds.

- `./start.sh stop` stops it. Pictures and edits stay in `data/`.
- `./start.sh cpu` leaves the graphics card alone. It is slower: one to two minutes per picture instead of about 15 seconds.
- `CUTOUT_PORT=9000 ./start.sh` uses another port.

You need Docker, nothing else. The graphics card part is made for AMD cards in WSL2. Without one it uses the processor.

## Use

1. **Add pictures.** Drop, paste or choose JPG, PNG or WebP files.
2. **Set size and outline** for all stickers on the right. Open a sticker to give it its own.
3. **Look for the tags.** "Part may be missing", "Cuts as 3 pieces" and "Too big for Letter" are worth opening.
4. **Fix the cutout** with the brush. "Bring back, smart" returns only what differs from the background, so you can paint roughly. "Erase an area" takes away everything inside a line you draw, for example to keep only a head.
5. **Make a sticker sheet** to put several on one page. Stickers are turned and slotted into each other by their real shape. Set the copies, the size and the space between them.
6. **Download**, then type the size shown under the sticker in Design Space.

"Fit the page" is the largest size inside the Print Then Cut area (Letter 7.44 × 9.94 in, A4 7.2 × 10.62 in, for Explore, Maker and Venture). The page corners are partly used by the sensor marks. Sheets keep 0.7 in free in every corner; that is a careful guess, since Cricut's exact figure could not be checked. Single stickers are not checked for this.

To remove or cancel several pictures, tick them (Shift for a range, Ctrl+A for all). For photos of people, "Smoothness" rounds off the bumps that stray hairs make in the outline.

**SVG cut lines** are optional: Print Then Cut finds the edge of a PNG by itself. The SVG has the same size as its PNG, so the two line up when centred on each other.

## For developers

- `backend/app/imaging.py`: cutout, brush, outline, sizes. `worker.py`: the two models, in their own process. `engine.py`: keeps that process alive and falls back to the CPU. `studio.py`: pictures and queue. `sheet.py`: several stickers on a page. `main.py`: the API, described in `API.md`.
- `frontend/`: Vue 3 and TypeScript. `src/paint.ts` is the browser's copy of the server's brush.
- `./test.sh` runs the tests.
- `reference/` and `HANDOFF.md`: the scripts and notes this grew from.
