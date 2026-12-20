# Catalog – what exists (check here before creating anything)

Keep this in sync with the code. If you add, rename or remove something listed here, update it in
the same commit.

## Dependencies
| Name | Version | Where | Why |
|---|---|---|---|
| tauri | 2 (`custom-protocol`) | Rust | Window + WebView2 + IPC |
| tauri-build | 2 | Rust build | Codegen, Windows resources (version info, manifest) |
| tauri-plugin-dialog | 2 | Rust + `T.dialog` in JS | Native open / save / folder dialogs |
| image | 0.25 (png, jpeg, bmp, tga, gif) | Rust | Decode input, encode PNG |
| serde, serde_json | 1 | Rust | Command args |
| JS | – | – | **None.** Plain ES modules, no bundler (D-013) |

Supported input formats: `png jpg jpeg bmp tga gif` (`EXTS` in app.js must match the `image` features).

## Rust commands (`src-tauri/src/main.rs`)
| Command | Signature | Notes |
|---|---|---|
| `load_image` | `(path) → binary [w u32 LE][h u32 LE][rgba…]` | Any supported format → RGBA8 |
| `save_png` | raw body `[w][h][rgba…]`, header `x-path` (URI-encoded) | Creates parent dirs |
| `read_text` | `(path) → String` | Presets |
| `write_text` | `(path, text)` | Presets |
| `file_exists` | `(path) → bool` | Export skip-existing |
| helper `percent_decode` | `&str → String` | For the `x-path` header |
| helper `portable_data_dir` | `→ Option<PathBuf>` | `HueGroups_data/` beside exe if writable (D-011) |

## Engine (`src/engine.js`) – pure, reusable
| Export | Purpose |
|---|---|
| `rgbToOklab(r,g,b)` / `oklabToRgb(L,a,b)` | Color conversion (gamut-mapped back to sRGB 0–255) |
| `hexToRgb`, `rgbToHex`, `labToHex` | Hex helpers |
| `labDist(a,b)` | Euclidean OKLab distance |
| `MODES` | Per-mode params: `lightW, radius, keepMax, keepMin, floorFrac, minGroupFrac` |
| `class Palette` | `addImage(rgba) → idx Uint32Array` (0xffffffff = transparent), `finalize()` → `lab`, `count` |
| `groupColors(pal, mode, grouping0to100)` | → `{groups, assign{g1,g2,w1}, mode, bases}` (D-005, D-006) |
| `makeTransform(base, target, hueKeep)` | `f(L,a,b)` keeping lightness / chroma / hue offsets |
| `buildLUT(pal, grouping, targets, {hueKeep})` | RGB per palette color; works on sub-palettes too |
| `applyLUT(src, idx, lut, dst?)` | Apply LUT to one image, alpha untouched |
| `groupMask(idx, grouping, gi)` | Per-pixel membership 0–1 (hover highlight) |
| `mergeGroups(pal, grouping, ids)` | New grouping; biggest group keeps its base |
| internal `makeStrip(pal, members)` | 24-step representative gradient for the list |
| internal `ACHROMA = 0.035` | Gray threshold (D-004) |

## App (`src/app.js`) – reusable helpers
| Name | Purpose |
|---|---|
| `$` | `getElementById` |
| `IS_TAURI` | Running in Tauri vs plain browser (headless tests) |
| `loadFromPath` / `loadFromFile` / `addImages` | Image loading, both runtimes |
| `rebuild(keepEdits)` | Rebuild palette + grouping + LUT; remaps edits to nearest new group |
| `prepGroupColorLists`, `updateLUTForGroup`, `subPalette`, `subGrouping` | Fast live LUT update for one group |
| `outputOf(im)` | Cached recolored buffer per image (`im.dirty`) |
| `pushUndo` / `undo` / `redo` / `snapshot` / `restore` | Undo stack (max 100) |
| `requestDraw` / `invalidate` | rAF-batched redraw |
| `fitView` / `zoomAt` | View transform |
| `openPicker` / `applyPicker` / `drawPicker`, `hsvToRgb`, `rgbToHsv` | Custom HSV color picker |
| `dragOn(canvas, fn)` | Pointer-drag helper for canvases |
| `setSeg(id, attr, val)` | Segmented-control state |
| `stripCss(cols)` | Gradient CSS for a strip |
| `esc` | HTML escape |
| `dirOf`, `sepOf`, `stem` | Path helpers (Windows `\` and `/`) |
| `applyPreset(text)` | Load palette JSON `{mode, grouping, hueKeep, mappings[{from,to}]}` |
| `toast(msg, err)` | Non-blocking notification |

## UI / style
- CSS variables in `src/styles.css` `:root`: `--bg --panel --panel2 --line --line2 --text --dim
  --faint --accent --accent2 --danger --radius --font`. Use them; do not hard-code colors.
- Icons: CSS classes `ic ic-*` in styles.css.
- Keyboard: Ctrl+O add, Ctrl+E export, Ctrl+Z / Ctrl+Y undo/redo, Space compare.

## Known duplication to clean up
- "Find nearest group to a base color" is written twice: in `rebuild` (threshold 0.06, one target per
  group) and in `applyPreset` (threshold 0.08). Extract `nearestGroup(groups, lab, maxDist)` into the
  engine next time either is touched.
