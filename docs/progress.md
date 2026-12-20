# Progress

_Last updated: 2026-12-20 · Version: 0.1.1 (first CI release, pending tag)_

## State
v0.1 works and the user is happy with it on UI assets, flat icons, cartoon / stylized art and
textures with well-separated palettes (e.g. a bird texture). Delivered as a portable win64 zip.

Not yet verified on real Windows by the developer side (built on Linux by cross-compiling):
drag & drop from Explorer, native open/save dialogs, export to folder. The user ran it and it works.

## Done (v0.1)
- Load one or many images (drag & drop or "Add images"); a batch shares one set of color groups.
- Two modes: UI / Flat and Illustration.
- Grouping slider (Split ⇄ Merge) and Hue shifts slider (Flatten ⇄ Keep, default middle).
- Color picker per group with live preview; shading, gradients and antialiased edges follow.
- Hover a group to highlight its pixels; multi-select + "Merge selected".
- Hold Space to compare with the original; undo / redo; wheel zoom.
- Export PNG with suffix, without overwriting existing files.
- Save / load palette presets as JSON.

## Known limitations
- Realistic, noisy textures (e.g. 4096² character atlases: denim, skin, hair) collapse into one
  group: 70–80 % of pixels are near-gray and form one continuous cloud in color space.
  Color-only grouping cannot separate them. See `decisions.md` D-010 for the planned approach.
- Batches of unrelated images can mix shades across images (bolt orange joins bomb fuse brown).
  Workaround: merge groups. Matching-outfit character batches are fine.
- No split-group tool yet. No connected-region mode yet.

## Done (v0.1.1)
- Private GitHub repo + `Build & Release` workflow (Windows runner, MSVC). Tag `vX.Y.Z` → GitHub Release.
- No more `WebView2Loader.dll`: MSVC build links the loader statically (D-014).
- Exe metadata: ProductName, FileDescription, version, CompanyName, LegalCopyright, OriginalFilename,
  plus full manifest (asInvoker, Win10/11, PerMonitorV2 DPI, long paths) (D-015).
- Engine tests (`npm test`): 17 tests on 11 real fixture assets, incl. a golden grouping snapshot (D-016).
- Removed duplicated "nearest group" code → `E.nearestGroup`.

## Technical debt (open)
- `app.js` (~540 lines) mixes UI, picker, export and presets. Split before Texture mode.
- All processing runs on the main thread; 4K textures will freeze the UI. Worker or Rust for Texture mode.
- CSP is `null`. Low risk (local files only) but should be tightened.
- No UI / end-to-end tests; only the engine is tested.

## Next steps
0. Merge the release-on-version-bump PR → v0.1.1 release; check the exe on Windows (opens without the DLL).
1. "Texture" mode: superpixels → merge neighbor regions by stats → group similar regions →
   recolor by soft region mask. Preview at reduced resolution, full res on export.
2. Click / brush correction ("this is denim") on top of the Texture mode.
3. Split a group; connected-region mode to separate two objects of the same color.
