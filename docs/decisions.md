# Decisions

Format: **ID · date · title** – decision, why, alternatives rejected. Never delete; mark superseded.

**D-001 · 2026-12-18 · Tauri 2 over Electron / .NET**
Small portable exe (~5 MB) using the system WebView2. Electron would be 100+ MB; a self-contained
.NET exe 60–80 MB. Trade-off: depends on WebView2 (present on Windows 11 / updated 10).

**D-002 · 2026-12-18 · Group weighted unique colors, not pixels**
Same accuracy, far faster, and naturally supports batches (one palette across all images).

**D-003 · 2026-12-18 · Work in OKLab / OKLCH**
Perceptually uniform, so shading offsets transfer cleanly to a new color. RGB/HSV give
uneven results.

**D-004 · 2026-12-18 · Grays handled separately (chroma < 0.035)**
Grays have no meaningful hue; they are grouped by lightness, and recoloring a gray group tints it
with chroma following the lightness profile.

**D-005 · 2026-12-18 · Grouping = density peaks + persistence merging**
Two density peaks stay separate only if the density valley between them is below `keep × lower peak`.
The Grouping slider maps to `keep` between `keepMax` and `keepMin` per mode (`MODES` in engine.js).

**D-006 · 2026-12-18 · Partial (two-group) assignment for edge pixels**
Each palette color has `g1`, `g2`, `w1`. Antialiased edges move by the weighted movement of both
bases, so no halos appear when a group changes.

**D-007 · 2026-12-18 · Recolor via per-palette-color LUT**
`buildLUT` computes one output RGB per unique color; `applyLUT` is a flat index lookup.
Live preview is cheap regardless of image count. (WebGL preview was planned but not needed.)

**D-008 · 2026-12-18 · Hue shifts slider (hueKeep, default 0.5)**
Keeping 100 % of the hue deviation turned orange shadows of a yellow star teal when moved to blue.
User chooses how much hue variation survives.

**D-009 · 2026-12-18 · Each image contributes equal total weight to the palette**
Prevents small sprites from being drowned out by big ones in a batch.

**D-010 · 2026-12-19 · Realistic textures need spatial grouping** _(built as D-018)_
Materials in realistic textures are defined by region, not per-pixel color. Plan: superpixels +
region merging + manual correction. AI segmentation (Segment Anything-type) rejected for now:
adds hundreds of MB and works poorly on UV atlases.

**D-011 · 2026-12-18 · Portable data dir next to the exe**
WebView2 user data goes to `HueGroups_data/` beside the exe if writable, else default AppData.

**D-012 · 2026-12-18 · Cross-compile on Linux to x86_64-pc-windows-gnu** _(superseded by D-014)_
mingw linker + `build-std` (see `.cargo/config.toml`). Consequence: `WebView2Loader.dll` must ship
next to the exe. Config kept in `scripts/cross-windows-gnu.toml` for emergency local builds
(`cargo +nightly build --release --target x86_64-pc-windows-gnu --config ../scripts/cross-windows-gnu.toml`).

**D-013 · 2026-12-18 · UI in English, dark theme, zero JS dependencies**
A utility app that others may use: English UI, dark theme. Plain ES modules, no bundler.

**D-014 · 2026-12-20 · Release builds on GitHub Actions, windows-latest, MSVC target**
Releases are built automatically. MSVC links `WebView2LoaderStatic.lib` (webview2-com-sys), so the
portable zip is just `HueGroups.exe` + README. Plain `cargo build --release`: no tauri-cli needed because
`frontendDist` is static and `custom-protocol` is enabled in Cargo.toml.

**D-015 · 2026-12-20 · Exe metadata from tauri.conf + rcedit for FileDescription**
tauri-build writes version info from `tauri.conf.json` (productName, version, bundle.publisher,
bundle.copyright) but always sets FileDescription = productName, with no override. Changing productName
would rename the product, so CI runs `rcedit` after the build to set FileDescription, OriginalFilename
and InternalName, then checks every field with PowerShell. Full manifest in
`src-tauri/windows-app-manifest.xml`, passed via `WindowsAttributes::app_manifest` in build.rs.

**D-016 · 2026-12-20 · Engine tests with node:test, real assets and a golden snapshot**
Zero dependencies (Node's built-in runner + a ~50-line PNG decoder in `tests/helpers/png.mjs`).
The golden file pins colors / group count / bases per fixture and mode, so any grouping change shows
up as a diff that must be accepted on purpose. Behaviour tests cover color math, identity LUT,
recolor, shading order, grays, merge, masks and batches.

**D-017 · 2026-12-20 · Release on version bump, not on a hand-pushed tag**
Releasing should not need a hand-pushed tag, only a merge. The workflow
creates tag `v<version>` and the Release itself on a push to `main` when that tag does not exist yet.
Hand-pushed tags still work.

**D-018 · 2026-12-20 · Texture mode algorithm**
Per image at ~1024 px: 2× bilateral filter in OKLab (radius 4, sigma 0.06) → feature
[0.3·L, 3·a/(L+0.15)·1.15, 3·b/(L+0.15)·1.15] (hue matters more than shading; darker shades keep
their feature). Batch k-means++ (18·√images clusters, ≤48, 40k samples, fixed seed → deterministic).
Groups = sets of clusters joined by average linkage on a hue-chord distance with saturation at 0.5
weight; Grouping slider = join threshold 0.03..0.13. Pixels get top-2 groups with a logistic soft
weight, 3×3 majority vote; recolor upsamples weights bilinearly and blends the per-group
`makeTransform` of each pixel's own color. Rejected: superpixel/SLIC (more code, no gain seen on
the test textures); Segment-Anything-type AI (hundreds of MB, poor on UV atlases); centroid linkage
(chains skin, shirt and hair into one group, M-008).

**D-019 · 2026-12-20 · Texture mode runs in a module worker**
4K textures take seconds; the UI must stay responsive. The worker owns full-res copies + analysis;
the main thread only holds work-res assignments (hover masks, clicks) and outputs. Recolor
requests are coalesced (latest wins). Preview at work res, full res after 700 ms idle and on export.

**D-020 · 2026-12-20 · Mode backends with one interface**
`modes/color.js` and `modes/texture.js` expose the same async API (rebuild, setTargets,
updateGroup, output, exportPixels, mask, groupAt, merge, newStrip, stats, snapshot, restore,
release). `app.js` only picks the backend, so undo, presets, export and the picker work in every
mode without mode-specific code.

**D-021 · 2026-12-31 · Common base as a copied folder**
Settings, languages, color and the notice of new versions are the same in several apps. `src/common/` is copied unchanged and has
a version number. A package or a submodule was rejected: the apps have no build step, and one repository should be enough to build.
The app only tells about new versions: updating by itself would need a signature and replace an exe that is in use.

**D-022 · 2026-12-31 · MIT with the Commons Clause**
Anyone can use, read and change the app, also at work, but not sell it. It is "source available", not open source. Plain MIT was
replaced because it allows reselling the app. What the app exports has no conditions.

**D-023 · 2026-12-31 · Content policy for the window**
The window had no limits (`csp: null`). Now it loads only its own files (the texture worker included) and can only contact
`api.github.com`. Inline styles stay allowed, because the color strips are drawn with them.
