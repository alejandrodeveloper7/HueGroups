# Progress

_Last updated: 2026-12-31 · Version: 0.3.0_

## State
v0.2.0 is released and tested on Windows 11. Color modes work well on UI assets, flat icons,
cartoon / stylized art and textures with well-separated palettes. Texture mode handles realistic,
noisy textures; only very extreme cases (near-black areas) need manual corrections.

## Done (v0.3.0)
- Common base (`src/common/`): settings, English and Spanish, app color, notice of new versions, link for bugs and ideas (D-021).
- MIT with the Commons Clause (D-022), licenses of the libraries in the zip, forms for issues.
- The window can only load its own files and ask GitHub for versions (D-023).
- UI scenarios in headless Chromium with a fake Tauri; the README image is made by the same script.
- "New group" shows only in Texture mode, as intended (M-011). The toolbar fits from 960 px.
- To check by hand on Windows: opening the download page, and Texture mode (its worker) under the new content policy.

## Done (v0.1)
- Load one or many images (drag & drop or "Add images"); a batch shares one set of color groups.
- Two modes: UI / Flat and Illustration.
- Grouping slider (Split ⇄ Merge) and Hue shifts slider (Flatten ⇄ Keep, default middle).
- Color picker per group with live preview; shading, gradients and antialiased edges follow.
- Hover a group to highlight its pixels; multi-select + "Merge selected".
- Hold Space to compare with the original; undo / redo; wheel zoom.
- Export PNG with suffix, without overwriting existing files.
- Save / load palette presets as JSON.

## Done (v0.2.0) – Texture mode
- Third mode "Texture" for realistic / noisy textures (D-018): bilateral smoothing at ~1024 px,
  hue-weighted features, batch k-means, average-linkage grouping, soft region masks, full-res recolor.
- On realistic clothes / body textures: denim, shirt, shoes, blood shades separate; on the body: skin, hair,
  gray area, dirt/blood specks. Recoloring skin or denim leaves blood/dirt untouched.
- Runs in a module worker (D-019): 4K texture analysed in ~2 s, preview at work res, full-res render
  after 700 ms idle and on export (~2.5 s per 4K image in Chrome).
- Tools: Pick (click image → its group, opens color; key I) in all modes; New group (click a missed
  material → own group; key N) in texture mode.
- `app.js` split into `io.js`, `ui/dom.js`, `ui/picker.js`, `modes/color.js`, `modes/texture.js` (D-020).
- Tests: 24 (7 new for texture mode, incl. golden on 384 px copies of both textures). UI checked
  headless in Chrome (load, recolor, hover, pick, new group, merge, undo/redo across modes, presets, export).

## Done (public repo)
- Public README: demo GIF (the app recolors the bomb live; red, green and blue variants on the side),
  5 highlights, All features, how it works, build and tests. Harness and release details stay in
  `CLAUDE.md` and `docs/`.
- License for the code only; the images are not covered.
- Texture tests use seeded procedural textures (`tests/helpers/synth-texture.mjs`); `golden-texture.json` regenerated.

## Known limitations
- Texture mode: blood comes out as 3–4 groups (bright, dark, dried). Merge them or raise Grouping.
  Very dark pixels (near black) have unreliable hue and may join the wrong dark group.
- Texture mode preview is at ~1024 px; the full-res image appears ~0.7 s after the last edit.
- Batches of unrelated images can mix shades across images (bolt orange joins bomb fuse brown).
  Workaround: merge groups. Matching-outfit character batches are fine.
- No split-group tool yet. No connected-region mode yet.

## Done (v0.1.1)
- GitHub repo + `Build & Release` workflow (Windows runner, MSVC). Tag `vX.Y.Z` → GitHub Release.
- No more `WebView2Loader.dll`: MSVC build links the loader statically (D-014).
- Exe metadata: ProductName, FileDescription, version, CompanyName, LegalCopyright, OriginalFilename,
  plus full manifest (asInvoker, Win10/11, PerMonitorV2 DPI, long paths) (D-015).
- Engine tests (`npm test`): 17 tests on 11 real fixture assets, incl. a golden grouping snapshot (D-016).
- Removed duplicated "nearest group" code → `E.nearestGroup`.

## Technical debt (open)
- Color mode still runs on the main thread (fine so far: LUT is fast). Move to a worker if big batches lag.
- Texture worker keeps a full-res copy of every texture (64 MB per 4K image) while in texture mode.
- CSP is `null`. Low risk (local files only) but should be tightened.
- No UI / end-to-end tests; only the engine is tested.

## Next steps
1. Brush correction (paint over a material to assign it) if clicks are not enough.
2. Split a group; connected-region mode to separate two objects of the same color.
