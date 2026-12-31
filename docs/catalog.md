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
| `open_url` | `(url)` | Only pages of this repository, in the browser |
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

## Texture engine (`src/texture.js`) – pure, reusable
| Export | Purpose |
|---|---|
| `TEXTURE_DEFAULTS` | All tuning values (workSize, radius, sigmaR, lightW, chromaW, chromaNorm, k0, minShare, mergeSatW, tau) |
| `analyzeTexture(rgba, w, h, opts)` | Per image: work-res `lab`, `alpha`, features `F`, `preview` RGBA, factor `f` |
| `clusterTextures(analyses, opts)` | Batch k-means → `{centers, counts}` |
| `groupClusters(cl, grouping)` | Cluster → group `table` (Int16Array) for a slider value |
| `buildTextureModel(analyses, cl, table)` | `{groups[{base, weight, share, strip}], assigns[{W,H,f,g1,g2,w1}], table}` sorted by share |
| `mergeTable(table, ids)` | Table with groups `ids` joined |
| `addClusterAt(cl, table, an, x, y)` | New cluster + group from a work-res spot (New group tool) |
| `recolorTexture(src, w, h, assign, groups, targets, {hueKeep})` | Recolor any resolution of the image |
| `textureMask(assign, gi)` / `groupAt(assign, x, y)` | Hover mask / group under a work-res pixel |

## Mode backends (`src/modes/`) – shared interface (D-020)
| Method | Purpose |
|---|---|
| `rebuild(images, {mode, grouping})` → groups | Group the batch |
| `setTargets(images, targets, hueKeep)` / `updateGroup(images, gi, …)` | Recolor (all / one group, fast path) |
| `output(im, {preview})` → `{data, w, h}` | Pixels to show (texture: work res or full res) |
| `exportPixels(im)` → full-res RGBA | For export |
| `mask(im, gi)` → `{m, w, h}`, `groupAt(im, x, y)` | Hover highlight, Pick tool |
| `merge(images, ids)`, `newStrip(gi)`, `stats()` | Merge, recolored strip, status text as `[key, ...values]` of i18n.js or null |
| `snapshot()` / `restore(images, snap, opts)` / `release()` | Undo, freeing memory when leaving a mode |
| `TextureBackend.addGroupAt(images, im, x, y)` | Texture only: New group tool |

`ColorBackend` (`modes/color.js`) wraps engine.js on the main thread; `TextureBackend`
(`modes/texture.js`) talks to `workers/texture-worker.js` (ops: add, remove, group, merge, addAt,
restore, recolor).

## UI modules
| Name | Purpose |
|---|---|
| `ui/dom.js` `$`, `esc`, `clamp01`, `setSeg`, `toast(msg, err, sticky)` | DOM helpers |
| `ui/picker.js` `createPicker(cb)`, `hsvToRgb`, `rgbToHsv`, `dragOn` | Color picker; callbacks base/current/open/input/close |
| `io.js` | `IS_TAURI`, `EXTS`, `isImageName`, `loadFromPath/File` (assign `uid`), `savePng`, `downloadPng`, `download`, dialogs, `readText/writeText`, `dirOf/sepOf/stem` |

## Common base and texts
| Name | Purpose |
|---|---|
| `src/common/` | The same folder in several apps, see its `README.md`: `core.js` (pure), `texts.js`, `base.js` (`createBase`), `dialog.js` (`wireBase`), `common.css` |
| `src/setup.js` | `REPO`, `base`, `t(key, ...args)`, `onBaseChange(fn)` |
| `src/i18n.js` | `TEXTS`. One table with [English, Spanish] per key. Modes `mode.<id>[.tip]`, tools `hint.<tool>`, `stats.*`, `fail.*` |
| `scripts/notices.mjs` | Writes `THIRD-PARTY-NOTICES.txt` for the zip. CI runs it |
| `.github/ISSUE_TEMPLATE/` | Forms for bugs and ideas |

## App (`src/app.js`) – reusable helpers
| Name | Purpose |
|---|---|
| `REMAP_DIST` (0.06) / `PRESET_DIST` (0.08) | Max distance to carry edits to new groups after a regroup / from a preset |
| `addImages(items)` | Load paths or Files, then rebuild |
| `rebuild(keepEdits)` / `setGroups(groups, edits)` / `editsOf(skip)` | Regroup with the active backend; carry edits to nearest new groups |
| `backend()` | Active mode backend |
| `setMode(mode)` | Switch mode (releases texture worker when leaving texture) |
| `setTool(t)` / `onImageClick(e)` / `focusGroup(gi, open)` | Pick / New group tools |
| `setBusy(±1)` | Busy state: disables actions, shows the Analyzing badge in texture mode |
| `pushUndo` / `undo` / `redo` / `snapshot` / `restore` | Undo stack (max 100) |
| `requestDraw` / `invalidate` | rAF-batched redraw |
| `fitView` / `zoomAt` | View transform |
| `renderTexts` | Everything that shows a text; also after changing the language |
| `stripCss(cols)` | Gradient CSS for a strip |
| `applyPreset(text)` | Load palette JSON `{mode, grouping, hueKeep, mappings[{from,to}]}` |

## UI / style
- CSS variables in `src/styles.css` `:root`: `--bg --panel --panel2 --line --line2 --text --dim
  --faint --accent --accent2 --danger --radius --font`. Use them; do not hard-code colors.
- Icons: CSS classes `ic ic-*` in styles.css.
- Keyboard: Ctrl+O add, Ctrl+E export, Ctrl+Z / Ctrl+Y undo/redo, Space compare, I pick, N new group (texture).
- Classes: `button.on` (active tool), `.group.flash`, `.viewer.busy` + `.busy-badge` / `.spin`, `canvas#view.tool`.

## Tests (`tests/`)
| Name | Purpose |
|---|---|
| `engine.test.mjs` | All engine tests (`npm test`) |
| `helpers/png.mjs` `decodePng(path)` | Zero-dep PNG → `{w, h, data RGBA}` (8-bit, non-interlaced, types 0/2/3/4/6) |
| `fixtures/*.png` | 11 icons: bars (gradients), button, hands (white + glow), star, bolt, bomb, emerald, lock |
| `helpers/synth-texture.mjs` | `synthClothes()`, `synthBody()`: seeded procedural textures (noisy denim / shirt / skin / hair + blood splatter) for Texture mode tests and `golden-texture.json` |
| `texture.test.mjs` | Texture mode tests (synthetic noisy materials + golden on the textures) |
| `common.test.mjs`, `i18n.test.mjs` | Common base (the same file in several apps); texts |
| `ui/run.mjs` | UI scenarios with a fake Tauri; `IMAGE=<file>` remakes the README image |
| `golden-texture.json` | Texture grouping snapshot |
| `golden.json` | Grouping snapshot per fixture × mode |

## Build, CI, packaging
| File | Purpose |
|---|---|
| `.github/workflows/build-release.yml` | Tests, Windows MSVC build, rcedit, metadata check, zip, artifact; Release when the version has no tag yet (D-017) |
| `src-tauri/windows-app-manifest.xml` | Windows app manifest (keep Common-Controls v6: dialogs need it) |
| `src-tauri/build.rs` | Passes the manifest to tauri-build |
| `packaging/README.txt` | README inside the zip; `{{VERSION}}` is replaced by CI |
| `README.md` | Public README layout (all apps): horizontal demo GIF, short description, app screenshot, then Highlights (5 points), All features, how it works, build, tests, license |
| `docs/images/demo.gif` | README and portfolio demo strip (1405×400, ~12 s): bomb, picker, color groups and variants, recolored live. Re-record when the UI changes (Playwright frames + ffmpeg palettegen) |
| `docs/images/screenshot.jpg` | README app screenshot under the description (2880×1800): bomb recolored red, picker open, groups on the right |
| `LICENSE` | MIT with the Commons Clause for the code only; images in `docs/images/` and `tests/fixtures/` excluded |
| `scripts/cross-windows-gnu.toml` | Legacy Linux cross-compile config (D-012) |
