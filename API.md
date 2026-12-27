# Cutout Studio API

Local app for one person. JSON over HTTP, same origin, no auth. The page is served by the same server at `/`.
All decisions (sizes, fit, piece count, rendering) are made by the server; the page only shows them.

## Objects

```
Settings {
  outline: bool            // white-sticker border on or off
  outline_mm: number       // 0.5 .. 10
  color: "#rrggbb"         // outline colour
  fill_holes: bool         // true = fill enclosed gaps with the outline colour, false = cut them out
  size_in: number          // longest side of the finished sticker, outline included, in inches, 1 .. 23
  paper: "letter" | "a4"   // for the "does it fit Print Then Cut" check
}

Picture {
  id: string
  name: string                                   // file name without extension
  status: "queued" | "processing" | "ready" | "failed"
  step: "enlarging" | "removing_background" | "cleaning_edges" | null
  progress: number                               // 0..1
  error: string | null
  settings: Settings
  revision: number                               // bumps whenever images change: use ?v={revision} on image URLs
  width_in: number | null                        // finished size, null until ready
  height_in: number | null
  pieces: number | null                          // > 1 means it will cut as more than one piece: warn
  fits_page: bool | null                         // inside the largest cuttable area of the paper (either way up)
  editor_width: number | null                    // pixel size of source.png and cutout.png; stroke coordinates use it
  editor_height: number | null
  strokes_count: number
}

Stroke {
  mode: "restore" | "erase"
  smart: bool              // restore only: bring back just what differs from the background colour
  radius: number           // in editor pixels
  points: [[x, y], ...]    // in editor pixels, at least one
}
```

## Endpoints

| Method and path | Body | Returns |
|---|---|---|
| GET /api/health | | `{device: "gpu"\|"cpu", ready: bool, message: string\|null}`. `ready` false while model files download (message says so) or if loading failed |
| GET /api/pictures | | `{pictures: Picture[], defaults: Settings}` |
| POST /api/pictures | multipart, field `files` (repeated); JPG, PNG, WebP | `{pictures: Picture[], rejected: [{name, reason}]}` (`pictures` = the new ones) |
| GET /api/pictures/{id} | | Picture |
| PATCH /api/pictures/{id} | `{settings?: Partial<Settings>, name?: string}` | Picture |
| DELETE /api/pictures/{id} | | 204 |
| DELETE /api/pictures | | 204 (removes all) |
| PUT /api/settings | Settings (all fields) | `{pictures, defaults}`: applies to every picture and becomes the default for new ones |
| POST /api/pictures/{id}/retry | | Picture |
| GET /api/pictures/{id}/thumb.png | | the picture as added, small (available at once) |
| GET /api/pictures/{id}/preview.png | | the finished sticker as it will look, max 1000 px, transparent (ready only, 409 before) |
| GET /api/pictures/{id}/source.png | | enlarged original, opaque, editor size (ready only) |
| GET /api/pictures/{id}/cutout.png | | current cutout without outline, transparent, editor size, aligned with source.png (ready only) |
| GET /api/pictures/{id}/strokes | | `{strokes: Stroke[]}` |
| PUT /api/pictures/{id}/strokes | `{strokes: Stroke[]}` (the whole list, replaces the saved one; `[]` undoes all) | Picture (takes a few seconds: recomputes the cutout) |
| GET /api/pictures/{id}/download | | full-size PNG, 300 dpi, attachment |
| GET /api/download.zip | | zip of every ready picture |

Errors: `{detail: string}` with 4xx.

Poll `GET /api/pictures` (about every 1.5 s) while any picture is queued or processing.
