# Mistakes already made (do not repeat)

**M-001 · Linking threshold too permissive → everything in one group**
First grouping version merged every color into a single group. Fixed by density-peak +
persistence merging with per-mode `radius` / `keep` values (D-005). When tuning `MODES`, test
on several assets, not one.

**M-002 · Keeping 100 % of hue deviation on recolor**
Yellow→blue star turned its orange shadows teal. Fixed with the `hueKeep` slider (D-008).
Never assume full hue preservation looks right for large hue moves.

**M-003 · Forgetting WebView2Loader.dll**
With the windows-gnu build the exe does not start without `WebView2Loader.dll` beside it.
Fixed in v0.1.1 by building with MSVC (static loader, D-014). If you ever go back to the gnu
target, the DLL must ship again.

**M-004 · Assuming color grouping works on realistic textures**
Noisy, desaturated materials form one continuous cloud in OKLab. Diagnose with real assets
before promising results; a color-only tweak (slider) cannot fix it (D-010).

**M-005 · Relying on tauri-build defaults for exe metadata**
v0.1 exe gets version info and a manifest only from tauri-build defaults: FileDescription is just
"HueGroups", CompanyName "huegroups", and the manifest only declares Common-Controls (no
requestedExecutionLevel / supportedOS). The exe needs a full name, version, description and
a proper manifest so antivirus heuristics trust it more. Fixed in v0.1.1 (D-015). Note: tauri-build
ignores any description field for FileDescription; only the rcedit step in CI sets it.

**M-006 · Test picked the outline instead of the fill**
The "most common pixel" of the bolt is its purple outline, not its yellow. When a test samples a
"main color", filter by the expected hue range first.

**M-007 · Designing the release around a hand-pushed tag**
The v0.1.1 release stalled because it waited for a tag that could not be pushed from the build environment.
Release automation must be triggered by something the normal workflow already does (merge to main).

**M-008 · Centroid linkage chains similar materials together**
Joining texture clusters by centroid let a chain of grays slowly pull skin, shirt, hair and the gray
area into one group in a batch. Average linkage fixed it (D-018). Check batches, not just single images.

**M-009 · One cluster budget for a whole batch**
18 clusters were enough for one texture but not for two different ones together. Scale k with the
batch (18·√n, max 48).

**M-010 · Synthetic test noise that is too easy**
Equal noise on R, G and B keeps the hue intact, so color mode already separated the "noisy" test
materials. Real fabric noise is per channel. Make synthetic tests at least as hard as the real case.

**M-011 · `hidden` lost against `display` in the styles**
"New group" had the `hidden` attribute outside Texture mode, but `button { display: inline-flex }` showed it anyway. A general
`[hidden] { display: none !important; }` fixes every case. Tests should ask whether something is visible, not whether it has
the attribute.
