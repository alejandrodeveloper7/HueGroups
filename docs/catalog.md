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
| JS | – | – | **None.** Plain ES modules, no bundler (D-013). `package.json` only holds the test script |
| rcedit | v2.0.0 | CI only | Sets FileDescription etc. on the exe (D-015) |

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
| `nearestGroup(groups, lab, maxDist, skip?)` | Closest group base within `maxDist`, or -1. Use it for any "which group is this color" lookup |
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
| `REMAP_DIST` (0.06) / `PRESET_DIST` (0.08) | Max distance to carry edits to new groups after a regroup / from a preset |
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

## Tests (`tests/`)
| Name | Purpose |
|---|---|
| `engine.test.mjs` | All engine tests (`npm test`) |
| `helpers/png.mjs` `decodePng(path)` | Zero-dep PNG → `{w, h, data RGBA}` (8-bit, non-interlaced, types 0/2/3/4/6) |
| `fixtures/*.png` | 11 real assets: bars (gradients), button, hands (white + glow), star, bolt, bomb, emerald, lock |
| `golden.json` | Grouping snapshot per fixture × mode |

## Build, CI, packaging
| File | Purpose |
|---|---|
| `.github/workflows/build-release.yml` | Tests, Windows MSVC build, rcedit, metadata check, zip, artifact; Release when the version has no tag yet (D-017) |
| `src-tauri/windows-app-manifest.xml` | Windows app manifest (keep Common-Controls v6: dialogs need it) |
| `src-tauri/build.rs` | Passes the manifest to tauri-build |
| `packaging/README.txt` | README inside the zip; `{{VERSION}}` is replaced by CI |
| `scripts/cross-windows-gnu.toml` | Legacy Linux cross-compile config (D-012) |
