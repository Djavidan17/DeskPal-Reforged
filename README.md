# DeskPal
A desktop pet that reacts to Claude Code and Claude chat. DeskPal ships with no character: add a pack (.zip or .rar) or make one from your own pictures. Never commit character art you may not share: releases are public. `src/pack-format.json` holds the standard poses and animations, with no pictures.

- `src/engine.js` movement, physics, animation · `src/agents.js` events to pet state · `src/claude-settings.js` hook install/removal
- `src/updater.js` checks this repository's GitHub releases, downloads a newer version in the background and hands over to the installer (or, for the portable copy, swaps the files and restarts)
- `src/packs.js` characters: list, load, add from .zip/.rar/folder, make one from plain PNGs, export as .zip. How to draw one: [docs/making-a-character.md](docs/making-a-character.md)
- `native/hook.c` tiny program Claude Code runs per event (named pipe to the pet) · `native/watch.cpp` reads the Claude desktop window via Windows UI Automation
- `extension/` Chrome/Edge extension for claude.ai

Run from source: `npm install && npx electron .` (run `build/native.sh` first). Tests: `node --test test/unit.test.js`, `test/run-e2e.sh <dir> [code|mouse|chat|settings]`.
Windows build: `build/native.sh` (needs mingw-w64), `node build/package.mjs <electron-win32-x64.zip> dist`, then `makensis -DVERSION=<version> -DAPP=<abs>/dist/DeskPal -DOUT=<abs>/DeskPal-Setup.exe build/installer.nsi`.

Claude desktop app in another language: edit the button names in `%APPDATA%\DeskPal\desktop-labels.json`.

## Releasing
Set the new version in `package.json` (`npm version <x.y.z> --no-git-tag-version`) and update `RELEASE_NOTES.md` in the same pull request. Merging it to `main` starts the Release workflow: it builds, installs and drives the app on a real Windows machine, and publishes only if that passes. DeskPal (1.2.0 and later) finds the new release within 4 hours, or at once with Settings > Updates > Check now, downloads it, and asks to restart.
Merges that leave the version alone publish nothing. For a trial run: Actions > Release > Run workflow, with "Publish" unticked.
