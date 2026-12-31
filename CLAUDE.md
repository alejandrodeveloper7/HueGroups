# HueGroups – working rules

Portable Windows 11 desktop app (Tauri 2 + vanilla JS) that groups the colors of 2D assets
(including shading and gradients) and recolors whole groups while keeping their variations.
Texture mode does the same for realistic textures by grouping material regions.

## Before touching code
1. Read `docs/progress.md` (current state, next steps).
2. Read `docs/catalog.md` before creating **any** function, module, dependency or UI pattern.
   If something similar exists, reuse or extend it. Do not duplicate.
3. Skim `docs/mistakes.md` so known errors are not repeated.
4. For structural changes, read `docs/architecture.md` and the relevant entries in `docs/decisions.md`.

## After every change (same commit)
- `docs/progress.md`: update state, done items, next steps.
- `docs/catalog.md`: add / change / remove every module, export, command, dependency or reusable helper you touched.
- `docs/decisions.md`: add an entry for any non-obvious choice (what, why, alternatives rejected).
- `docs/mistakes.md`: add any bug or wrong approach worth not repeating, with the fix.
- `docs/architecture.md`: update if layers, data flow or file layout changed.

## Checks and releases
- Run `npm test` (Node 22, no install) before every commit. CI runs it too.
- UI changes: `NODE_PATH=$(npm root -g) node tests/ui/run.mjs [screenshot folder]` (needs Playwright installed globally;
  `ONLY=<part of a name>` runs one scenario). A new flow adds a scenario. After a visible change, remake the README image
  with `IMAGE=docs/images/screenshot.jpg`.
- Grouping changes that are intended: review the golden diff, then `UPDATE_GOLDEN=1 npm test` and commit `tests/golden.json`.
- Release: bump the version (see below) and merge to `main`. GitHub Actions builds on Windows, creates tag
  `vX.Y.Z` and publishes `HueGroups-X.Y.Z-portable-win64.zip`. Never hand-build release zips.
  Releases never depend on pushing a tag by hand.

## Code rules
- `src/engine.js` (color math, color-mode grouping, LUT recolor) and `src/texture.js` (texture-mode
  analysis, clustering, region recolor) are pure: no DOM, no Tauri, no globals. Buffers in, data out.
  `texture.js` reuses `engine.js` (OKLab, `makeTransform`); never copy color math between them.
- `src/modes/*.js` are the mode backends with ONE shared interface (see architecture.md). A new mode is a
  new backend with that interface; `app.js` must not branch on mode beyond choosing the backend and
  showing mode-only tools.
- Heavy per-pixel work on big images goes to a worker (`src/workers/`), never the main thread.
- `src/app.js` owns UI state (`S`) and DOM wiring. `src/io.js` = file I/O, `src/ui/` = reusable widgets.
- Rust (`src-tauri/src/main.rs`) only does what the webview cannot: file I/O, image decode/encode,
  native window setup. Keep commands small and generic.
- No new runtime dependency without a decision entry. The JS side has zero dependencies on purpose.
- Every text of the interface lives in `src/i18n.js`, in English and Spanish at the same time. Mode backends give ids
  (`stats()`), never a text.
- `src/common/` is the common base shared by several apps. Never edit it for HueGroups only: read its `README.md` first.
- The only address the app contacts is `api.github.com` (`csp` in `tauri.conf.json`). `open_url` opens only pages of this repository.
- The license is MIT with the Commons Clause: write "source available", never "open source".
- Dark theme only; colors come from the CSS variables in `src/styles.css`.
- Bump the version in `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, the root package in `src-tauri/Cargo.lock` and the `assemblyIdentity` in
  `src-tauri/windows-app-manifest.xml` together (CI fails if they differ).

## Public repo
- The repo is public. `README.md` is for users: what the app does, its features, how to build and test.
  Release and harness details stay in this file and `docs/`.
- Never commit paid or third-party assets: the repo is public. Texture tests use the procedural
  textures in `tests/helpers/synth-texture.mjs`. README images use the bomb icon (`tests/fixtures/bomb.png`).
- Write docs, comments and commit messages neutrally: no personal data, no quotes of conversations,
  no notes about who said or tested what.
