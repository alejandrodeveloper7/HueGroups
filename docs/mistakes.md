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
Always package it in the portable zip and mention it in the README.

**M-004 · Assuming color grouping works on realistic textures**
Noisy, desaturated materials form one continuous cloud in OKLab. Diagnose with real assets
before promising results; a color-only tweak (slider) cannot fix it (D-010).

**M-005 · Relying on tauri-build defaults for exe metadata**
v0.1 exe gets version info and a manifest only from tauri-build defaults: FileDescription is just
"HueGroups", CompanyName "huegroups", and the manifest only declares Common-Controls (no
requestedExecutionLevel / supportedOS). Project rule asks for full name, version, description and
a proper manifest so antivirus heuristics trust it more. Set them explicitly before the next release.
