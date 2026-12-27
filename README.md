# Cutout Studio

Drop in pictures, get back large transparent PNGs with a sticker outline, ready for Cricut Print Then Cut. It runs on this PC only; no picture leaves it.

## Start

```
./start.sh
```

Then open http://localhost:8700. The first start downloads and builds a lot (over 10 GB with the graphics card, plus 1 GB of models). Later starts take seconds.

- `./start.sh stop` stops it. Pictures and edits stay in `data/`.
- `./start.sh cpu` leaves the graphics card alone. It is slower: one to two minutes per picture instead of about 6 seconds (4 when there are many).
- `CUTOUT_PORT=9000 ./start.sh` uses another port.

You need Docker, nothing else. The graphics card part is made for AMD cards in WSL2. Without one it uses the processor.

## Use

1. **Add pictures.** Drop, paste or choose JPG, PNG or WebP files.
2. **Set size and outline** for all stickers on the right. Open a sticker to give it its own.
3. **Look for the tags.** "Part may be missing", "Cuts as 3 pieces" and "Too big for Letter" are worth opening.
4. **Fix the cutout** with the brush. "Bring back, smart" returns only what differs from the background, so you can paint roughly. "Erase an area" takes away everything inside a line you draw, for example to keep only a head.
5. **Make a sticker sheet** to put several on one page. The stickers are arranged for you by their real shape; after that you can drag, size, turn, duplicate or take them off. Sheets are saved by themselves and stay above your stickers, so you can open and change them later. You get a warning when stickers touch, because they would be cut as one piece.
6. **Download**, then type the size shown under the sticker in Design Space.

"Fit the page" is the largest size inside the Print Then Cut area (Letter 7.44 × 9.94 in, A4 7.2 × 10.62 in, for Explore, Maker and Venture). The page corners are partly used by the sensor marks. Sheets keep 0.7 in free in every corner; that is a careful guess, since Cricut's exact figure could not be checked. Single stickers are not checked for this.

To remove or cancel several pictures, tick them (Shift for a range, Ctrl+A for all). For photos of people, "Smoothness" rounds off the bumps that stray hairs make in the outline.

**SVG cut lines** are optional: Print Then Cut finds the edge of a PNG by itself. The SVG has the same size as its PNG, so the two line up when centred on each other.

## Where things are kept

Everything is in the `data/` folder, saved as you work. It survives closing the browser, stopping the app and restarting the PC. Copy the folder to make a backup.

- `data/pictures/`: one folder per picture with the original, the cutout, its settings and brush strokes. Removing a picture deletes its folder.
- `data/sheets/`: one small file per sheet: which sticker sits where. A sheet uses the live stickers, so fixing a cutout also fixes it on every sheet, and removing a picture takes it off.
- `data/defaults.json`: the settings for new pictures. `data/models/`: the two models.

Only small preferences (inches or cm, SVG on or off) are in the browser.

## For developers

- `backend/app/imaging.py`: cutout, brush, outline, sizes. `worker.py`: the two models, in their own process; `birefnet.py`: the background model for the graphics card (the processor uses the ONNX file, which is faster there). `engine.py`: keeps that process alive and falls back to the CPU. `studio.py`: pictures and queue. `sheet.py`: saved sheets, arranging and drawing them. `main.py`: the API, described in `API.md`.
- `frontend/`: Vue 3 and TypeScript. `src/paint.ts` is the browser's copy of the server's brush.
- `./test.sh` runs the tests.
- `reference/` and `HANDOFF.md`: the scripts and notes this grew from.
