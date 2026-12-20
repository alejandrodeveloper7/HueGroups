# Architecture

```
HueGroups.exe (Rust, Tauri 2)            WebView2 window (src/)
┌──────────────────────────┐   IPC     ┌──────────────────────────────────────┐
│ main.rs                  │◄─────────►│ app.js   UI state S, DOM, canvas view │
│  load_image  (decode)    │  invoke   │   │                                   │
│  save_png    (encode)    │           │   ▼ calls only                        │
│  read_text / write_text  │           │ engine.js  pure color engine          │
│  file_exists             │           │   Palette → groupColors → buildLUT    │
│  dialog plugin           │           │   → applyLUT                          │
│  portable data dir       │           └──────────────────────────────────────┘
└──────────────────────────┘
```

## Layers
| Layer | File | Responsibility | Must not |
|---|---|---|---|
| Native shell | `src-tauri/src/main.rs` | Window, file I/O, image decode/encode, dialogs, portable data dir | Contain color logic |
| Engine | `src/engine.js` | Color math (OKLab), palette, grouping, recolor transform, LUT, masks, merge | Touch DOM, Tauri or global state |
| App / UI | `src/app.js` | State `S`, rendering, picker, undo/redo, export, presets, input | Re-implement engine math |
| Markup / style | `src/index.html`, `src/styles.css` | Layout, dark theme via CSS variables | Inline colors outside variables |

## Data flow
1. **Load**: path → `invoke('load_image')` → `[w u32][h u32][rgba…]` (binary IPC). In a browser
   (no Tauri) files are decoded with a canvas instead (`loadFromFile`), used for headless testing.
2. **Palette**: `Palette.addImage(rgba)` per image → per-pixel `idx` into a batch-wide unique-color
   table with alpha-weighted counts (each image normalised to equal weight). `finalize()` → OKLab.
3. **Group**: `groupColors(pal, mode, grouping)` → `{ groups[{base, members, weight, strip}],
   assign{g1, g2, w1}, … }`. Grays are handled separately.
4. **Edit**: the user sets `S.targets[gi] = [L,a,b]` from the picker.
5. **Recolor**: `buildLUT(pal, grp, targets, {hueKeep})` → RGB per unique color;
   `applyLUT(src, idx, lut)` per image for preview and export. Alpha is untouched.
6. **Export**: `invoke('save_png', rawBody, {headers: {'x-path'}})` – raw binary body, path in a
   URI-encoded header. Skip-existing loop uses `file_exists`.

## State (`S` in app.js)
`images[] {name, path, w, h, src, idx, thumb}`, `cur`, `mode`, `grouping`, `hueKeep`, `pal`, `grp`,
`targets[]`, `lut`, `sel`, `hover`, `showOriginal`, `bg`, `view{zoom,x,y,fit}`, `undo[]/redo[]`
(snapshots of targets + grouping, max 100), `exportFolder`.
Changing mode/grouping or the image set calls `rebuild(keepEdits)`; edits map to new groups by
nearest base color.

## Build
- GitHub Actions `Build & Release` on `windows-latest`: `npm test` → `cargo build --release --locked`
  (target x86_64-pc-windows-msvc) → rcedit sets FileDescription → metadata check → zip.
  A push to `main` whose version has no tag yet creates tag `vX.Y.Z` + GitHub Release (D-017). Release profile: LTO, 1 codegen unit, strip, panic=abort.
- No bundler: `frontendDist` is `../src`, served as-is. `withGlobalTauri: true`.
- Output: `HueGroups-X.Y.Z-portable-win64.zip` = `HueGroups/HueGroups.exe` + `README.txt`.
- Legacy local cross-compile (gnu, needs WebView2Loader.dll): see D-012.

## Where new things go
- New color / segmentation algorithms (e.g. Texture mode): new pure module `src/engine/*.js` or
  inside `engine.js` if small; same buffer-in / data-out contract; reuse `rgbToOklab`, `Palette`,
  `buildLUT` instead of new copies. Heavy per-pixel work on 4K textures may move to Rust commands.
- New native capability: one small generic Tauri command in `main.rs`, registered in
  `generate_handler!`, listed in the catalog.
