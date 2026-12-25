# HueGroups

![HueGroups recoloring a 4K clothes texture: the denim turns green while the blood stays red](docs/images/screenshot.jpg)

**Change one color. Every shade follows.** HueGroups is a portable Windows app that recolors 2D assets: UI, sprites, stylized art and semi-realistic textures. It groups similar colors, including their shadows, highlights and gradients, into color groups. Pick a new color for a group and every shade of it changes, in one image or a whole batch. It is a desktop app built with Tauri 2 and plain JavaScript, with no JS dependencies.

**Download:** get the latest `HueGroups-<version>-portable-win64.zip` from [Releases](../../releases), unzip it and run `HueGroups.exe`. There is nothing to install.

## Features

- **Three grouping modes:**
  - **UI / Flat:** flat UI, icons and buttons with soft gradients. Anti-aliased edges are kept.
  - **Illustration:** shaded sprites and cartoon art. Each color stays with its shadows and highlights, even when they shift hue.
  - **Texture:** realistic, noisy textures (denim, skin, hair, blood, dirt). It groups by material, not by single colors, and blends softly at the borders. Turn blood into green slime and leave the clothes as they are, or change only the denim and the skin and keep the blood.
- **Fast on big textures:** a 4K texture is analysed in about 2 seconds, in a background worker, so the window never freezes. The preview is instant and the full resolution follows a moment after you stop editing.
- **Color editing:**
  - A color picker per group with a live preview, a hex field and a reset to the original color.
  - **Grouping** slider (Split ⇄ Merge) for finer or broader groups.
  - **Hue shifts** slider (Flatten ⇄ Keep) for how much of the original hue variation stays, such as warm shadows on a yellow star.
- **Corrections with a click:**
  - Hover a group to highlight its pixels.
  - **Pick** (`I`): click the image to open the color of that pixel's group.
  - **New group** (`N`, Texture mode): click a material the automatic groups missed and it becomes its own group.
  - Tick several groups and **Merge selected** to join them.
- **Batches:** load many images at once (drag and drop or **Add images**). They share one set of groups, so a single change recolors a whole character, icon set or texture set the same way.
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

## Project layout

Read [`CLAUDE.md`](CLAUDE.md) before changing code. The project documentation lives in [`docs/`](docs/): progress, architecture, catalog, decisions and mistakes.

- `src/`: the whole interface, as plain ES modules served as they are.
  - `engine.js`: OKLab color math, grouping and recoloring for the UI / Flat and Illustration modes.
  - `texture.js`: the Texture mode engine (smoothing, clusters, materials, soft masks, full-resolution recolor).
  - `workers/texture-worker.js`: runs the Texture engine off the UI thread.
  - `modes/color.js` and `modes/texture.js`: both modes behind one backend interface.
  - `app.js`: state, undo and redo, tools and wiring. `io.js`: files, dialogs and export. `ui/`: DOM helpers and the color picker.
- `src-tauri/`: the native Rust wrapper. It opens and saves files, and carries the exe metadata and the Windows manifest.
- `tests/`: engine tests on real assets, synthetic texture tests and golden snapshots.
- `packaging/README.txt`: the readme shipped inside the zip.

## Releases

Every push to `main` is built by GitHub Actions (`.github/workflows/build-release.yml`) on a Windows runner. If the version in `src-tauri/tauri.conf.json` has no tag yet, a Release is published with `HueGroups-<version>-portable-win64.zip`.

To ship a version, bump it in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/windows-app-manifest.xml` (they must match), then merge into `main`.

## Building on Windows

1. Install [Rust](https://rustup.rs) with the Visual Studio Build Tools ("Desktop development with C++" workload), and [Node.js](https://nodejs.org) 20+ for the tests.
2. In `src-tauri/`, run `cargo build --release`. The executable is written to `src-tauri/target/release/huegroups.exe` (CI renames it to `HueGroups.exe` and sets its file description).
   Built this way (MSVC), the .exe does not need `WebView2Loader.dll` next to it.

You can also try the interface in a browser: serve `src/` with any static server (for example `npx http-server src`). In the browser, images come from the file picker and exports are downloaded.

## Tests

- `npm test`: the engine and Texture mode tests (every `tests/*.test.mjs`).
- `UPDATE_GOLDEN=1 npm test`: rewrites the golden snapshots after an intended change in grouping.
