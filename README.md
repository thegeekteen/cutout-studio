# Cutout Studio

Drop in pictures, get back large transparent PNGs with a sticker outline, ready for Cricut Print Then Cut. It also makes ordinary photos sharper and larger, or takes their background away. It runs on this PC only; no picture leaves it.

## Start

```
./start.sh
```

Then open http://localhost:8700. The first start downloads and builds a lot (over 10 GB with the graphics card, plus 1 GB of models). Later starts take seconds.

- `./start.sh stop` stops it. Pictures and edits stay in `data/`.
- `./start.sh cpu` leaves the graphics card alone. It is slower: one to two minutes per picture instead of about 6 seconds (4 when there are many).
- `CUTOUT_PORT=9000 ./start.sh` uses another port.

You need Docker, nothing else. The graphics card part is made for AMD cards in WSL2. Without one it uses the processor.

## Projects

A project is the folder around one job. It has a tab for stickers, with their sheets, and a tab for photos. Choose **New project**, or drop pictures on the first page to start one with them.

- Each project remembers its own settings for new pictures. A new project starts with the ones you used last anywhere.
- **⋯** has "Download everything" (one zip with the folders Stickers, Sheets and Photos), "Duplicate" (a full copy, so you can change it freely) and "Delete" (with everything in it).
- To sort pictures, tick them and choose **Move**. A moved sticker leaves the sheets of its old project. If you move it back, it returns to its place there, unless you changed that sheet meanwhile.
- All projects share one queue. You can work in one while another is still being processed.

What you had before there were projects is in "My first project". Click the name to change it.

## Stickers

1. **Add pictures.** Drop, paste or choose JPG, PNG or WebP files.
2. **Set size and outline** on the right, for the pictures that are ticked. New pictures are ticked for you, and start with the settings you used last in this project. "Mixed" means that the ticked ones differ. Click a picture to open it and change only that one.
3. **Look for the tags.** "Part may be missing", "Cuts as 3 pieces" and "Too big for Letter" are worth opening.
4. **Fix the cutout** with the brush. "Bring back, smart" returns only what differs from the background, so you can paint roughly. "Erase an area" takes away everything inside a line you draw, for example to keep only a head.
5. **Make a sticker sheet** to put several on one page. The stickers are arranged for you by their real shape; after that you can drag, size, turn, duplicate or take them off. Sheets are saved by themselves and stay above your stickers, so you can open and change them later. You get a warning when stickers touch, because they would be cut as one piece.
6. **Download**, then type the size shown under the sticker in Design Space.

"Fit the page" is the largest size inside the Print Then Cut area (Letter 7.44 × 9.94 in, A4 7.2 × 10.62 in, for Explore, Maker and Venture). The page corners are partly used by the sensor marks. Sheets keep 0.7 in free in every corner; that is a careful guess, since Cricut's exact figure could not be checked. Single stickers are not checked for this.

To remove or cancel several pictures, tick them (Shift for a range, Ctrl+A for all). For photos of people, "Smoothness" rounds off the bumps that stray hairs make in the outline.

The size is the longest side, outline included.

**SVG cut lines** are optional: Print Then Cut finds the edge of a PNG by itself. The SVG has the same size as its PNG, so the two line up when centred on each other.

## Photos

The other tab of a project, with its own list. For each photo, or for several ticked ones:

- **Quality:** as it came, or 2 or 4 times larger and sharper. Best for small, blurry pictures and drawings. The model guesses fine detail, so check faces and small text. The result has at most 50 megapixels, and photos over 25 megapixels stay as they are.
- **Background:** keep it, remove it, or put a colour there. Hair keeps a softer edge than on a sticker, but thin hair on a busy background stays difficult. Fix the cutout with the same brush.

Open a photo and drag the yellow line to compare before and after; scroll to look closer. "Make a sticker of this" puts a copy in the other tab. See-through photos download as PNG, others as JPG. A small photo takes a few seconds, one of 11 megapixels about 50. Without a graphics card a large photo takes many minutes.

## Where things are kept

Everything is in the `data/` folder, saved as you work. It survives closing the browser, stopping the app and restarting the PC. Copy the folder to make a backup.

- `data/projects/`: one small file per project: its name and its settings for new pictures. Pictures and sheets note which project they belong to, so their folders do not move.
- `data/pictures/`: one folder per picture or photo with the original, the cutout, its settings and brush strokes. Removing a picture deletes its folder.
- `data/sheets/`: one small file per sheet: which sticker sits where. A sheet uses the live stickers, so fixing a cutout also fixes it on every sheet, and removing a picture takes it off.
- `data/defaults.json` and `defaults_photo.json`: the settings a new project starts with. `data/models/`: the two models.

Only small preferences (inches or cm, SVG on or off) are in the browser.

## For developers

- `backend/app/imaging.py`: cutout, brush, outline, sizes. `worker.py`: the two models, in their own process; `birefnet.py`: the background model for the graphics card (the processor uses the ONNX file, which is faster there). `engine.py`: keeps that process alive and falls back to the CPU. `studio.py`: pictures and queue. `sheet.py`: saved sheets, arranging and drawing them. `project.py`: projects, and what happens to a whole one. `main.py`: the API, described in `API.md`.
- `frontend/`: Vue 3 and TypeScript. `src/route.ts` is what is open, kept in the address. `src/store.ts` holds only the pictures of the open project. `src/paint.ts` is the browser's copy of the server's brush.
- `./test.sh` runs the tests.
- `reference/` and `HANDOFF.md`: the scripts and notes this grew from.
