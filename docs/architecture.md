# Architecture

```
HueGroups.exe (Rust, Tauri 2)        WebView2 window (src/)
┌────────────────────────┐  IPC   ┌───────────────────────────────────────────────────────┐
│ main.rs                │◄──────►│ app.js  state S, viewer, panels, tools, undo, export   │
│  load_image / save_png │        │   ├─ io.js            file I/O (Tauri or browser)      │
│  read/write_text       │        │   ├─ ui/dom.js, ui/picker.js                           │
│  file_exists, dialogs  │        │   └─ backend() ─┬─ modes/color.js  ──► engine.js       │
│  portable data dir     │        │                 └─ modes/texture.js ─► workers/        │
└────────────────────────┘        │                        texture-worker.js ─► texture.js │
                                  └───────────────────────────────────────────────────────┘
```

## Layers
| Layer | File | Responsibility | Must not |
|---|---|---|---|
| Native shell | `src-tauri/src/main.rs` | Window, file I/O, image decode/encode, dialogs, portable data dir | Contain color logic |
| Engines (pure) | `src/engine.js`, `src/texture.js` | Color math, color grouping + LUT; texture analysis, clustering, region recolor | Touch DOM, Tauri or global state |
| Mode backends | `src/modes/color.js`, `src/modes/texture.js` | One interface per mode (D-020); texture talks to the worker | Touch DOM |
| Worker | `src/workers/texture-worker.js` | Holds full-res textures + analysis, runs texture.js | Know about UI |
| App / UI | `src/app.js`, `src/ui/*`, `src/io.js` | State, rendering, tools, undo, export, presets | Re-implement engine math or branch on mode beyond picking the backend |
| Common base | `src/common/`, `src/setup.js`, `src/i18n.js` | Settings, languages, color, new versions | Know about images; be edited for one app |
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

### Texture mode flow
1. `TextureBackend.rebuild` sends each new image to the worker once (`add`: analyse, keep full-res copy).
2. `group`: batch k-means (cached while the image set is the same) → `groupClusters(grouping)` →
   `buildTextureModel` → groups + per-image work-res assignment back to the main thread.
3. Edits → `recolor` at work res (coalesced) → preview; after 700 ms idle the shown image is rendered
   at full res. Export renders every image at full res in the worker.
4. Merge / New group edit the cluster→group table (`mergeTable`, `addClusterAt`) and re-assign.
5. Undo stores the worker snapshot (centers, counts, table) and restores it with `restore`.

## State (`S` in app.js)
`images[] {uid, name, path, w, h, src, …backend caches}`, `cur`, `mode` (ui | illustration | texture),
`grouping`, `hueKeep`, `groups[]`, `targets[]`, `sel`, `hover`, `tool`, `busy`, `showOriginal`, `bg`,
`view{zoom,x,y,fit}`, `undo[]/redo[]` (snapshots incl. the backend's snapshot, max 100), `exportFolder`.
Changing mode/grouping or the image set calls `rebuild(keepEdits)`; edits map to new groups by
nearest base color.

## Build
- GitHub Actions `Build & Release` on `windows-latest`: `npm test` → `cargo build --release --locked`
  (target x86_64-pc-windows-msvc) → rcedit sets FileDescription → metadata check → zip.
  A push to `main` whose version has no tag yet creates tag `vX.Y.Z` + GitHub Release (D-017). Release profile: LTO, 1 codegen unit, strip, panic=abort.
- No bundler: `frontendDist` is `../src`, served as-is. `withGlobalTauri: true`.
- Output: `HueGroups-X.Y.Z-portable-win64.zip` = `HueGroups/HueGroups.exe` + `README.txt` + `LICENSE.txt` + `THIRD-PARTY-NOTICES.txt`.
- Legacy local cross-compile (gnu, needs WebView2Loader.dll): see D-012.

## Where new things go
- A new grouping approach = a new pure engine module + a new backend in `src/modes/` with the shared
  interface. Reuse `rgbToOklab`, `makeTransform`, `nearestGroup`, the strip format; never copy them.
- Heavy per-pixel work goes to a worker; Rust only if a worker is still too slow.
- New native capability: one small generic Tauri command in `main.rs`, registered in
  `generate_handler!`, listed in the catalog.
