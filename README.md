# HueGroups

![HueGroups recoloring a batch of four game icons: the slime character turned from purple to orange](docs/images/screenshot.jpg)

**Change one color. Every shade follows.** HueGroups is a portable Windows app that recolors 2D assets: UI, sprites, icons, stylized art and semi-realistic textures. It groups similar colors, including their shadows, highlights and gradients, into color groups. Pick a new color for a group and every shade of it changes, in one image or a whole batch.

![Four icons before and after: red potion to green, blue shield to red, green gem to blue, purple slime to orange](docs/images/before-after.png)

**Download:** get the latest `HueGroups-<version>-portable-win64.zip` from [Releases](../../releases), unzip it and run `HueGroups.exe`. There is nothing to install.

## Highlights

- **Recolor whole batches at once.** Every image in the batch shares the same color groups, so one change recolors a full character, icon set or texture set the same way.
- **Shading stays intact.** Shadows, highlights, gradients and anti-aliased edges follow the new color.
- **Works on realistic textures too.** Texture mode separates materials such as denim, skin, hair and blood, so you can recolor one and leave the rest untouched.
- **Corrections with a click.** Pick a pixel to edit its group, or turn a missed material into its own group.
- **Portable and light.** About 2 MB, no install, dark interface.

## All features

- **Three grouping modes:**
  - **UI / Flat:** flat UI, icons and buttons with soft gradients. Anti-aliased edges are kept.
  - **Illustration:** shaded sprites and cartoon art. Each color stays with its shadows and highlights, even when they shift hue.
  - **Texture:** realistic, noisy textures. It groups by material, not by single colors, and blends softly at the borders. A 4K texture is analysed in about 2 seconds in the background, so the window never freezes.
- **Color editing:**
  - A color picker per group with a live preview, a hex field and a reset to the original color.
  - **Grouping** slider (Split ⇄ Merge) for finer or broader groups.
  - **Hue shifts** slider (Flatten ⇄ Keep) for how much of the original hue variation stays, such as warm shadows on a yellow star.
- **Group tools:**
  - Hover a group to highlight its pixels.
  - **Pick** (`I`): click the image to open the color of that pixel's group.
  - **New group** (`N`, Texture mode): click a material the automatic groups missed and it becomes its own group.
  - Tick several groups and **Merge selected** to join them.
- **Batches:** load many images at once with drag and drop or **Add images**.
- **Palettes:** **Save palette** and **Load palette** store your color changes as JSON, to apply the same variant to other assets.
- **Export:** PNG with a name suffix, to the source folder or one you choose. Existing files are not overwritten: a number is added instead (you can turn that off).
- **Comfort:** hold `Space` (or **Original**) to compare with the original, undo and redo (also across mode changes), wheel zoom, fit (`F`) and actual pixels (`1`), and a checker, dark or light preview background.
- **Formats:** PNG, JPG, BMP, TGA and GIF in, PNG out.
- **Interface:** English, dark theme.

Requirements: Windows 10 or 11 with Microsoft Edge WebView2, which Windows 11 already includes. The .exe is not signed, so SmartScreen may warn the first time. Choose "More info" and then "Run anyway".

## How it works

- Colors are compared in OKLab, a perceptual color space, so the groups match what the eye sees.
- UI / Flat and Illustration find the main color peaks, then recolor every pixel through a lookup table that keeps its lightness and shading.
- Texture mode smooths the texture with a bilateral filter, clusters it with k-means, joins the clusters into materials by hue (average linkage), and gives each pixel soft weights for its two closest materials. That keeps the borders between materials invisible.

HueGroups is built with Tauri 2 (Rust) and plain JavaScript modules, with no JS dependencies.

## Building on Windows

1. Install [Rust](https://rustup.rs) with the Visual Studio Build Tools ("Desktop development with C++" workload).
2. In `src-tauri/`, run `cargo build --release`. The executable is written to `src-tauri/target/release/huegroups.exe`.
   Built this way (MSVC), the .exe does not need `WebView2Loader.dll` next to it.

You can also try the interface in a browser: serve `src/` with any static server (for example `npx http-server src`). In the browser, images come from the file picker and exports are downloaded.

## Tests

The tests need [Node.js](https://nodejs.org) 20 or later and install nothing.

- `npm test`: the engine and Texture mode tests, on real assets and synthetic noisy textures, with golden snapshots.
- `UPDATE_GOLDEN=1 npm test`: rewrites the golden snapshots after an intended change in grouping.

## License

[MIT](LICENSE) for the source code and the demo images in `docs/images/`. The test images in `tests/fixtures/` are not covered: they belong to their authors and are included only to test the app.
