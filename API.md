# Cutout Studio API

Local app for one person. JSON over HTTP, no auth. The page is served by the same server at `/`. Requests for another host name, or from another site's page, get 403.
All decisions (sizes, fit, piece count, rendering) are made by the server; the page only shows them.

## Objects

```
Settings {
  outline: bool            // white-sticker border on or off
  outline_mm: number       // 0.5 .. 10
  color: "#rrggbb"         // outline colour
  smooth: number           // 0 .. 100: 0 follows every bump, 100 is very round
  fill_holes: bool         // true = fill enclosed gaps with the outline colour, false = cut them out
  size_in: number | null   // longest side of the finished sticker, outline included, in inches, 1 .. 23
                           // null = as large as the paper allows
  paper: "letter" | "a4"   // for the "does it fit Print Then Cut" check
}

PhotoSettings {
  quality: 1 | 2 | 4                             // times larger; 1 = as it came
  background: "keep" | "remove" | "color"
  color: "#rrggbb"
}

Project {
  id: string
  name: string                                   // no two are the same
  stickers, photos, sheets: number
  ready: number                                  // finished pictures
  busy: number                                   // queued or being worked on
  faces: [{id, kind, status, revision}]          // the first four pictures
}

Picture {
  id: string
  project: string
  kind: "sticker" | "photo"                      // a photo only gets a better quality, another background, or both
  name: string                                   // file name without extension
  status: "queued" | "processing" | "ready" | "failed"
  step: "enlarging" | "removing_background" | "cleaning_edges" | null
  progress: number                               // 0..1
  error: string | null
  settings: Settings | PhotoSettings             // by kind
  revision: number                               // bumps whenever images change: use ?v={revision} on image URLs
  fresh: bool                                    // never been ready yet
  input: [w, h]                                  // pixels, as it came
  output: [w, h] | null                          // photos: pixels of the result (limits: 50 MP; over 25 MP nothing is enlarged)
  see_through: bool                              // the download is a PNG with transparency; other photos are JPG
  width_in: number | null                        // finished size, null until ready, and for photos
  height_in: number | null
  pieces: number | null                          // > 1 means it will cut as more than one piece: warn
  fits_page: bool | null                         // inside the largest cuttable area of the paper (either way up)
  editor_width: number | null                    // null for a photo that keeps its background; pixel size of source, base and smart.png; stroke coordinates use it
  editor_height: number | null
  missing: Box[]                                 // places the model may have left out, in editor pixels
  plain_background: bool                         // false: the smart brush may bring back too much
  strokes_count: number
}

Stroke {
  mode: "restore" | "erase"
  smart: bool              // restore only: bring back just what differs from the background colour
  radius: number           // in editor pixels
  points: [[x, y], ...]    // in editor pixels
  area: bool               // the points are the outline of an area; everything inside is meant
  box: Box | null          // instead of points: everything inside [x0, y0, x1, y1]
}
```

## Endpoints

| Method and path | Body | Returns |
|---|---|---|
| GET /api/health | | `{device: "gpu"\|"cpu", ready: bool, message: string\|null}`. `ready` false while model files download (message says so) or if loading failed |
| GET /api/projects | | `{projects: Project[]}`, last changed first |
| POST /api/projects | `{name}` | Project. New pictures in it start with the settings used last anywhere |
| PATCH /api/projects/{id} | `{name}` | Project |
| DELETE /api/projects/{id} | | 204. Everything in it goes too, unfinished pictures are cancelled |
| POST /api/projects/{id}/duplicate | | Project: a full copy. Unfinished pictures are queued again in the copy |
| POST /api/projects/{id}/move | `{ids: string[]}` | Project: these pictures are now in it. They leave the sheets of the old project |
| GET /api/projects/{id}/download.zip | query `svg=true` (optional) | zip of all that is finished, in `Stickers/`, `Sheets/` and `Photos/` |
| GET /api/pictures | query `project` | `{pictures: Picture[], defaults: {sticker: Settings, photo: PhotoSettings}}` of that project |
| POST /api/pictures | query `project`, `kind` (default sticker); multipart, field `files` (repeated); JPG, PNG, WebP | `{pictures: Picture[], rejected: [{name, reason}]}` (`pictures` = the new ones) |
| GET /api/pictures/{id} | | Picture |
| PATCH /api/pictures/{id} | `{settings?: Partial<Settings>, name?: string, nothing_missing?: true}` | Picture. `nothing_missing` clears `missing`. A photo goes back to `queued` when the change needs a model that has not run for it yet |
| DELETE /api/pictures/{id} | | 204 |
| PATCH /api/settings | `{project, kind, ids, settings: Partial<...>}` | `{pictures, defaults}`: changes these fields on the named pictures of that kind and project, and in the defaults for new ones |
| POST /api/pictures/{id}/sticker | | Picture: a new sticker made of this photo, in the same project, brush work included |
| GET /api/pictures/{id}/look.webp | query `most` (50 .. 3200, longest side in pixels) | the finished photo (photos only, ready only) |
| GET /api/pictures/{id}/before.png | | the picture as it came, at most 3200 px (photos) |
| POST /api/pictures/remove | `{ids: string[]}` | 204. Also cancels: queued or running pictures just go away |
| POST /api/pictures/{id}/retry | | Picture |
| GET /api/pictures/{id}/thumb.png | | the picture as added, small (available at once) |
| GET /api/pictures/{id}/preview.png | | the finished sticker as it will look, 1000 px, transparent (ready only, 409 before) |
| GET /api/pictures/{id}/source.png | | enlarged original, opaque, editor size (ready only) |
| GET /api/pictures/{id}/base.png | | cutout before any brush stroke, transparent, editor size (ready only) |
| GET /api/pictures/{id}/smart.png | | everything that differs from the background colour, transparent, editor size: what the smart brush brings back (ready only) |
| GET /api/pictures/{id}/strokes | | `{strokes: Stroke[]}` |
| PUT /api/pictures/{id}/strokes | `{strokes: Stroke[]}` (the whole list, replaces the saved one; `[]` undoes all) | Picture (takes about two seconds) |
| GET /api/pictures/{id}/download | | full-size PNG, 300 dpi (photos: PNG or JPG), attachment |
| GET /api/pictures/{id}/cut.svg | | the cut line, same size as the PNG, attachment |
| GET /api/download.zip | query `project`; optional `kind` (default sticker), `svg=true`, `ids=a,b` | zip of the ready pictures, with cut lines if asked |
| GET /api/pictures/{id}/sticker.png | query `size` (inches) | the finished sticker at that size, for the sheet editor |
| GET /api/sheets | query `project` | `{sheets: [{id, project, name, pages, count, revision, pictures}]}` |
| POST /api/sheets | `{project, ids: string[], paper}` | Sheet: new, arranged at 3 in |
| GET /api/sheets/{id} | | Sheet: the above plus `paper, gap_mm, corners, page_sizes` and `items: [{id, picture, page, x, y, size_in, angle, w, h, touches, outside, corner}]`. `x, y` = middle in inches, `angle` clockwise |
| PATCH /api/sheets/{id} | any of `name, paper, gap_mm, corners, pages, items` | Sheet |
| POST /api/sheets/{id}/add | `{ids, size_in}` | Sheet: new stickers in free places, the others stay |
| POST /api/sheets/{id}/arrange | `{mode: "keep"\|"size"\|"fit", size_in}` | Sheet, laid out anew. `fit` = as large as possible on one page |
| DELETE /api/sheets/{id} | | 204. The pictures stay |
| GET /api/sheets/{id}/preview.png | | first page, small |
| GET /api/sheets/{id}/download | query `svg=true` (optional) | PNG at 300 dpi; a zip when there are more pages or cut lines |

Errors: `{detail: string}` with 4xx.

Poll `GET /api/projects`, and `GET /api/pictures` of the open project, about every 1.5 s while any picture is queued or processing.
