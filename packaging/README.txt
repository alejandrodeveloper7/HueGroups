HueGroups {{VERSION}} - portable
==========================

Run HueGroups.exe. No install needed, nothing else to copy.
App data is stored in "HueGroups_data" next to the exe (when the folder is writable).

First launch: Windows SmartScreen may say "Windows protected your PC" because the
exe isn't digitally signed. Click "More info" > "Run anyway".

Requires Microsoft Edge WebView2 Runtime (already included in Windows 11 and updated
Windows 10). If the app doesn't open, install it from:
https://developer.microsoft.com/microsoft-edge/webview2/

To update without losing your settings
1. Close HueGroups.
2. Put the new HueGroups.exe in the place of the old one.
Your settings are in "HueGroups_data", next to the exe: leave that folder where it is.

Connections: once a day at most, HueGroups asks GitHub whether there is a new version. It sends nothing about you or
your images, and you can turn it off in Settings. There are no other connections.

License: free to use, also at work. Selling HueGroups is not allowed. See LICENSE.txt and THIRD-PARTY-NOTICES.txt.

How to use
- Drop images (PNG, JPG, BMP, TGA, GIF) or click "Add images". Several images = one batch:
  they share the same color groups, so one change recolors all of them.
- Mode: "UI / Flat" for flat UI art, "Illustration" for shaded art, "Texture" for realistic or
  noisy textures (denim, skin, blood...): it groups by material area instead of single colors.
  Textures are analysed in the background; the preview is ~1024 px and the full resolution
  appears a moment after you stop editing.
- Pick (I): click the image to find a color's group. New group (N, texture mode): click a material
  the automatic groups missed and it becomes its own group.
- Grouping slider: Split <-> Merge to get fewer or more groups.
- Hue shifts slider: how much of the original hue variation is kept in the new color
  (e.g. orange shadows on a yellow star). Lower = cleaner single-hue result.
- Click a group's color swatch to change it. Shading, gradients and anti-aliased edges follow.
- Hover a group to highlight its pixels. Tick 2+ groups and "Merge selected" to join them.
- Hold Space or the "Original" button to compare. Mouse wheel = zoom, drag = pan, double-click = fit.
- Ctrl+Z / Ctrl+Y undo/redo. Ctrl+E export (PNG, with suffix, never overwrites by default).
- Save palette / Load palette: store your color changes as JSON and reuse them on other files.
