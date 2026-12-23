# DeskPal
A desktop pet that reacts to Claude Code and Claude chat. Personal build. Character art: "Opus 5.5" by ThatLev (thatpet.app), for personal use; do not redistribute.

- `src/engine.js` movement, physics, animation · `src/agents.js` events to pet state · `src/claude-settings.js` hook install/removal
- `src/packs.js` characters: list, load, add from .zip/.rar/folder, make one from plain PNGs, export as .zip. How to draw one: [docs/making-a-character.md](docs/making-a-character.md)
- `native/hook.c` tiny program Claude Code runs per event (named pipe to the pet) · `native/watch.cpp` reads the Claude desktop window via Windows UI Automation
- `extension/` Chrome/Edge extension for claude.ai

Run from source: `npm install && npx electron .` (run `build/native.sh` first). Tests: `node --test test/unit.test.js`, `test/run-e2e.sh <dir> [code|mouse|chat|settings]`.
Windows build: `build/native.sh` (needs mingw-w64), `node build/package.mjs <electron-win32-x64.zip> dist`, then `makensis -DVERSION=<version> -DAPP=<abs>/dist/DeskPal -DOUT=<abs>/DeskPal-Setup.exe build/installer.nsi`.

Claude desktop app in another language: edit the button names in `%APPDATA%\DeskPal\desktop-labels.json`.

## Releasing
Set the new version in `package.json` (`npm version <x.y.z> --no-git-tag-version`), update `RELEASE_NOTES.md`, push to `main`, then on GitHub: Actions > Release > Run workflow. It builds, installs and drives the app on a real Windows machine, and publishes only if that passes. Untick "Publish" for a trial run.
