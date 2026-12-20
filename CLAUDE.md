# HueGroups – working rules

Portable Windows 11 desktop app (Tauri 2 + vanilla JS) that groups the colors of 2D assets
(including shading and gradients) and recolors whole groups while keeping their variations.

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

## Code rules
- `src/engine.js` is pure: no DOM, no Tauri, no globals. Only RGBA buffers in, data out.
  Anything about color math, grouping or recoloring lives there.
- `src/app.js` owns UI state (`S`) and DOM. It calls the engine, never re-implements it.
- Rust (`src-tauri/src/main.rs`) only does what the webview cannot: file I/O, image decode/encode,
  native window setup. Keep commands small and generic.
- No new runtime dependency without a decision entry. The JS side has zero dependencies on purpose.
- UI text in English. Dark theme only; colors come from the CSS variables in `src/styles.css`.
- Bump the version in `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` together.
