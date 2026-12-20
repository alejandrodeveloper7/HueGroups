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

**D-010 · 2026-12-19 · Realistic textures need spatial grouping (proposed, not built)**
Materials in realistic textures are defined by region, not per-pixel color. Plan: superpixels +
region merging + manual correction. AI segmentation (Segment Anything-type) rejected for now:
adds hundreds of MB and works poorly on UV atlases.

**D-011 · 2026-12-18 · Portable data dir next to the exe**
WebView2 user data goes to `HueGroups_data/` beside the exe if writable, else default AppData.

**D-012 · 2026-12-18 · Cross-compile on Linux to x86_64-pc-windows-gnu**
mingw linker + `build-std` (see `.cargo/config.toml`). Consequence: `WebView2Loader.dll` must ship
next to the exe. Will move to GitHub Actions on a Windows runner once the repo exists (project rule).

**D-013 · 2026-12-18 · UI in English, dark theme, zero JS dependencies**
Project rules for utility apps that others may use. Plain ES modules, no bundler.
