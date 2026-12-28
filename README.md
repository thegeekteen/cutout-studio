# Cutout Studio

Drop in pictures, get back large transparent PNGs with a sticker outline, ready to print and cut. It is also an easy photo editor: sharper and larger, another background, crop, light, text. And it turns the pages of a PDF into photos.

It is a web page without a server behind it: your browser does all the work, on your own graphics card. No picture leaves your device.

## Start

You need Docker and a current Chrome, Edge, Firefox or Safari.

```
./start.sh
```

Then open http://localhost:8701. The first start builds everything, which takes some minutes and about 600 MB for the result. `./start.sh stop` stops it. It needs no graphics card setup: Docker only hands out files.

**As an app:** Chrome and Edge can install it, with the button in the address bar. On an iPhone or iPad, use Share and "Add to Home Screen". It then has its own window and icon. It still needs `./start.sh`, or the web host, to open. On a phone, that has to be a web host with https.

**On a web host:** `docker build --target site -o site .` writes the same files to the folder `site/`. Any host for static files will do, if it uses https. No file is larger than 25 MB. Let the host send the headers in `site/_headers`; without them it still works, but without a graphics card it is several times slower.

## Speed

The first project fetches the models, about 480 MB, once. After that, per sticker:

| | Time |
|---|---|
| With a graphics card (WebGPU; measured on a Radeon 8060S) | 2 to 3 s for the models, plus about 3 s to clean up the edges |
| Processor, several cores | about half a minute |
| Processor, one core | 2 minutes or more |

**Speed and quality**, in the settings of the app, has two choices:

- **Enlarging:** "Fast" is the default. "Best quality" uses a larger model that takes about ten times as long and needs a graphics card. Fast comes very close for drawings; compare them yourself for photos of people.
- **Removing the background:** "Precise" is the default on computers. "Light" is the default on phones: a fifth of the download and half the memory, but it makes more mistakes.

A choice counts for new pictures. Tick finished ones and press "Do again", at the bottom of the panel on the right, to use it for those too. If the graphics card fails, the processor takes over by itself.

Keep the page open while pictures are being made. When you close it, it goes on the next time.

## Colours

**Settings**, at the bottom of the menu, has light, dark or auto, which follows your device, and six colour schemes. Behind your pictures it stays dark in all of them, so that white edges show.

## Projects

A project is the folder around one job. It has a tab for stickers, with their sheets, and a tab for photos. Choose **New project**, or drop pictures on the first page to start one with them. The menu on the left has them all; on phones it is behind ☰.

- Each project remembers its own settings for new stickers. A new project starts with the ones you used last anywhere. Photos start as they came, unless you choose otherwise first.
- **⋯** has "Download everything" (one zip with the folders Stickers, Sheets and Photos), "Duplicate" (a full copy, so you can change it freely) and "Delete" (with everything in it).
- To sort pictures, tick them and choose **Move**. A moved sticker leaves the sheets of its old project. If you move it back, it returns to its place there, unless you changed that sheet meanwhile.
- All projects share one queue. You can work in one while another is still being processed.

Click the name of a project, picture or sheet to change it, in the lists or at the top of its own page.

## Stickers

1. **Add pictures.** Drop, paste or choose JPG, PNG or WebP files, or a PDF. You can choose size, outline and models before that: while nothing is ticked, the panel "New stickers" is for the ones you add next.
2. **Set size and outline** on the right, for the pictures that are ticked. New pictures are ticked for you, and start with the settings you used last in this project. "Mixed" means that the ticked ones differ. Click a picture to open it and change only that one.
3. **Look for the tags.** "Part may be missing", "Cuts as 3 pieces" and "Too big for Letter" are worth opening.
4. **Correct the cutout.** Open the sticker and choose "Cutout". "Check them one by one" goes to each part that may be missing and shows in yellow what would come back. For the rest there is a brush. "Bring back, smart" returns only what differs from the background, so you can paint roughly. "Erase an area" takes away everything inside a line you draw, for example to keep only a head. Two fingers on a trackpad move the picture and a pinch zooms; with a mouse, hold Ctrl and scroll to zoom, and drag with the right button to move. The brush keeps its size on the screen, so zoom in for fine work.
5. **Split a picture with several faces.** Open it and choose "Split". Every part has a number: tick the ones you want, and each becomes a sticker of its own. Small things such as letters and logos start unticked. If two touch each other, use "Draw around one"; if one sticker should have several parts, use "Join ticked parts". The picture itself stays, so "Download all" includes it until you remove it.
6. **Make a sticker sheet** ("New sheet", above the stickers) to put several on one page. The stickers are arranged for you by their real shape; after that you can drag, size, turn, duplicate or take them off. Sheets are saved by themselves and stay above your stickers, so you can open and change them later. You get a warning when stickers touch, because they would be cut as one piece.
7. **Download**, then print and cut it at the size shown under the sticker.

"Fit the page" is the largest size that leaves room for the marks a cutting machine prints around it: 7.44 × 9.94 in on Letter, 7.2 × 10.62 in on A4. Those marks also need some of the corners. Sheets keep 0.7 in free in every corner, which is a careful guess; you can turn it off. Single stickers are not checked for this.

To remove or cancel several pictures, tick them (Shift for a range, Ctrl+A for all). For photos of people, "Smoothness" rounds off the bumps that stray hairs make in the outline.

The size is the longest side, outline included.

**SVG cut lines** are optional, and in the settings under "Units and files": most cutting programs find the edge of a PNG by themselves. The SVG has the same size as its PNG, so the two line up when centred on each other.

## Photos

The other tab of a project, with its own list. A new photo stays as it came, and is ready to edit at once. The models work on it only when you choose a better quality or another background. You can choose those before you add photos, under "New photos" while nothing is ticked. They then count for every photo you add until you leave the project. For each photo, or for several ticked ones:

- **Quality:** as it came, or 2 or 4 times larger and sharper. Best for small, blurry pictures and drawings. The model guesses fine detail, so check faces and small text. The result has at most 50 megapixels, and photos over 25 megapixels stay as they are. Going back to "Original" stops the work when it takes too long.
- **Background:** keep it, remove it, blur it, or put a colour or a picture of your own there. Hair keeps a softer edge than on a sticker, but thin hair on a busy background stays difficult. **Put back or erase parts**, also in the tab **Cutout**, is the same brush as for stickers.
- **Crop:** drag the frame, or choose a shape. Turn, flip and straighten are there too. It is saved as you go. "Back to the whole photo" undoes it, also much later. A crop belongs to one photo, so "Use these for all photos" leaves it out.
- **Light:** "Improve automatically", ready-made looks such as black and white, and sliders for brightness, contrast, colour and warmth. Hold "Hold to see before" to compare. Undo takes back one change at a time. For several ticked photos it is under "Light and colour" in the panel; each one is then improved by itself.
- **Border and corners:** a border in any colour, and round corners. With a square crop, corners at 100 make a circle.
- **Download as:** JPG, PNG or WebP, and how long the longest side may be, for example 1080 pixels.
- **Text:** text in four fonts, emoji, pen, marker, arrow, line, box and oval. Click something with "Select" to move, change or delete it, also much later. "Hide" turns a face, a name or a number into blocks. All of it stays with what is under it when you crop or enlarge the photo.
- **Touch up:** see below. Touch up and Cutout always show the whole photo, without crop and text.

**From a PDF:** drop, paste or choose it like a photo. Tick the pages you want (Shift for a range), and choose how they are drawn. **Sharpness** is 150, 300 or 600 dpi; at 300, the default, a Letter page has 2550 × 3300 pixels. Very large pages stop at 36 megapixels, on phones and tablets at 16. **Background** "White" is like paper. "Transparent" leaves out the paper, so a logo needs no cutting out; a white box that is part of the page stays. Stickers start with Transparent, photos with White. "Download all" gives white pages as JPG. A PDF with a password does not open: save a copy without one first.

Open a photo and drag the yellow line to compare before and after, once there is something to compare; pinch, or hold Ctrl and scroll, to look closer. "Make a sticker of this" puts a copy in the other tab; of a cropped photo, only what you kept. The light and hidden parts go along; text and drawings do not. Unless you choose otherwise, see-through photos download as PNG and others as JPG. Large photos take longest, especially without a graphics card.

## Touch up

A tool for every sticker and photo, for small flaws in the picture itself: a date stamp, light text, grey dots, dust, a scratch, a small object. What you choose is filled in from what is around it.

- **Find marks:** paint roughly over text or dots. Only the marks turn yellow, not the picture between them.
- **Find more like this:** paint over one dot. Others in the whole picture with about the same colour and size turn yellow. Take one that stands free, not one that touches an edge.
- **Fill all:** everything under the brush is filled when you let go.

With the first two, nothing changes until you press **Fill in**. Click a yellow mark to leave it out, or use the slider to find less or more. Finding goes by contrast and size, so on a busy background it misses some marks and suggests some real details: look before you fill. Large objects, or ones in front of a face, will look made up.

**Done**, or leaving the tool, makes the result again from the changed picture; settings and cutout brush stay. "Put the original back" undoes all touch-ups, also much later.

## Where things are kept

In the storage of your browser, on this device only, saved as you work. It survives closing the browser and restarting the device. It is gone when you clear the data of this site, and private windows may not keep it at all. So:

- **Save a backup** (under Backup in the menu) makes one zip of everything.
- **Open a backup** puts it back, here or in another browser. It never replaces what is there.

The storage belongs to the address: `localhost:8701` and another port or website are separate. Only one tab at a time can be open; another one offers to take over.

## For developers

- `app/utils/core/` does the work, in workers. `core.ts`: everything the page can ask for. `studio.ts`: pictures and queue. `jobs.ts`: the heavy steps on one picture. `imaging.ts`: cutout, brush, outline, sizes; `shapes.ts`, `foreground.ts`, `resize.ts`, `turn.ts` and `png.ts` are what it needs. `photo.ts` puts a finished photo together: `light.ts` for light and looks, `frame.ts` for cropping and turning, `extras.ts` for text and drawings. The page uses them too, to show a change while you drag. `heal.ts`: fills small spots; `spots.ts`: finds them. `split.ts`: several subjects in one picture. `sheet.ts`, `project.ts`, `backup.ts`, `zip.ts`: as named.
- `app/utils/core/models/`: downloads the models, runs them, starts them again after a failure, falls back to the processor.
- It is a [Nuxt](https://nuxt.com) app in TypeScript, in the [folders Nuxt expects](https://nuxt.com/docs/4.x/directory-structure). It has no server side: `nuxt generate` makes plain files, and the address of a page is after the `#`.
  - `app/pages/` has the pages and `app/layouts/` the menu around them. In `app/components/`, `base/` has what everything is made of, `editor/` the tools that work on a picture in the frame of `Shell.vue`, `panel/` the settings, and `dialog/` what the app asks.
  - `app/composables/useStudio.ts` is what is open, and the talk with the workers; `usePictures.ts`, `useSheets.ts` and `useProjects.ts` are what can be done with each. `useView.ts` is moving and zooming, with its speed at the top of `app/utils/view.ts`; `useKeys.ts` the keys; `useDesk.ts` how a tool puts undo and "Saved" at the top; `useOneTab.ts` sees to it that only one tab works at a time.
  - The look is [Nuxt UI](https://ui.nuxt.com) and [Tailwind](https://tailwindcss.com). `app/assets/css/schemes.css` has the colour schemes, and says how to add one. Nothing is fetched from elsewhere: icons and typeface are packed in, and a test sees to it that every scheme can be read.
  - `app/utils/api.ts` is the way to the workers. `icons.ts` has every icon, by what it stands for. `pdf.ts` makes pictures of the pages of a PDF; what it needs is fetched with the first one, and `nuxt.config.ts` copies its fonts and decoders to `pdf/`.
  - For a desktop or phone app, two things are worth changing: `core/files.ts` (where things are kept) and `save` in `api.ts` (how a file gets to the user).
- `tools/models/export.py` turns the published weights into what WebGPU can run; `birefnet.py` is the model it needs for that. `Dockerfile` calls it, so this is the only Python left, and only for building.
- `./test.sh` runs the tests. The reference pictures in `test/unit/golden/` come from the first version of the app, which was in Python.
- `bench/` is a speed test for other devices: `npx vite build bench`.
- `http://localhost:8701/?processor` leaves the graphics card alone.

## Thanks

Cutout Studio stands on the work of others, who gave it away for everyone to use. Thank you!

**The AI models**

| | What it does here | By | Licence |
|---|---|---|---|
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | Makes pictures larger and sharper. "Fast" is `realesr-general-x4v3`, "Best quality" is `RealESRGAN_x4plus`. | Xintao Wang, Liangbin Xie, Chao Dong and Ying Shan ([paper](https://arxiv.org/abs/2107.10833)) | BSD 3-Clause |
| [BiRefNet](https://github.com/ZhengPeng7/BiRefNet) | Finds the subject, so that the background can go. "Precise" is the general model, "Light" the general model with the small backbone. | Peng Zheng, Dehong Gao, Deng-Ping Fan, Li Liu, Jorma Laaksonen, Wanli Ouyang and Nicu Sebe ([paper](https://arxiv.org/abs/2401.03407)) | MIT |
| [Swin Transformer](https://github.com/microsoft/Swin-Transformer) | The backbone inside BiRefNet. | Ze Liu and others at Microsoft ([paper](https://arxiv.org/abs/2103.14030)) | MIT |

**In the page**

- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT) runs the models in the browser, on the graphics card or the processor.
- [Nuxt](https://nuxt.com) and [Vue](https://vuejs.org) (both MIT) are what the page is built with, [Nuxt UI](https://ui.nuxt.com) with [Reka UI](https://reka-ui.com) and [Tailwind CSS](https://tailwindcss.com) (all MIT) what it looks like.
- [client-zip](https://github.com/Touffy/client-zip) (MIT) by David Junger makes the zip files.
- [PDF.js](https://github.com/mozilla/pdf.js) (Apache License 2.0) by Mozilla reads the PDFs. It comes with the Foxit and Liberation fonts and the decoders OpenJPEG, JBIG2 and qcms; their licences are next to them in `pdf/`.
- [Tabler Icons](https://github.com/tabler/tabler-icons) (MIT) by Paweł Kuna are the icons.
- [Figtree](https://github.com/erikdkennedy/figtree) (SIL Open Font License) by Erik Kennedy is the typeface, packed by [Fontsource](https://fontsource.org).
- [Pacifico](https://github.com/googlefonts/Pacifico), [Anton](https://github.com/googlefonts/AntonFont) and [DM Serif Display](https://github.com/googlefonts/dm-fonts) (all SIL Open Font License) are the other fonts for text on photos.

**Methods**

None of these are installed or included. The code is our own TypeScript, but the ideas came from others:

- Taking the old background out of the edge colours: Germer and others, "Fast Multi-Level Foreground Estimation" (2020). We learned it from the Python library [PyMatting](https://github.com/pymatting/pymatting) (MIT).
- Filling spots in "Touch up": Wexler and others, "Space-Time Completion of Video" (2007), and Barnes and others, "PatchMatch" (2009).
- Cut lines: Suzuki and Abe for following the edge, Douglas and Peucker for leaving out points.
- Resizing: the same arithmetic as the Python library [Pillow](https://github.com/python-pillow/Pillow), which the first version of this app used.

**For building and testing**

[PyTorch](https://pytorch.org), [spandrel](https://github.com/chaiNNer-org/spandrel) and [ONNX](https://onnx.ai) turn the models into what a browser can run. That is the only Python left: it runs once, while building, and is not part of the app. [Vite](https://vite.dev), [TypeScript](https://www.typescriptlang.org) and [Vitest](https://vitest.dev) build and test the page, [nginx](https://nginx.org) serves it.

All of these stay under their own licences.
