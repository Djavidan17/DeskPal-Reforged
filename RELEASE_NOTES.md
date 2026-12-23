DeskPal for Windows 10/11 (64-bit).

New in 1.4.3:
- **Project threads, for real this time.** She now watches the thread's status line ("Claude is working" / "Claude работает") and its Stop button, which is what the Claude app actually shows. 1.4.0 to 1.4.2 looked for a bare "Working", which also matched that word in messages, so she worked whenever such a message was on screen.
- Those guessed words are removed from `desktop-labels.json` automatically.

New in 1.4.2:
- She no longer works just because a thread is open: only a "Working" badge you can actually see counts, not hidden or off-screen copies the Claude app keeps around. (A minimized Claude window is still watched.)
- **Show what she sees** marks hidden items with "(hidden)".
- When GitHub limits update checks from your network, DeskPal checks the release page instead, so updates still arrive.

New in 1.4.1:
- Project threads, Stop and approval buttons are also recognised when the Claude app or claude.ai is in **Russian**.
- **Show what she sees** now also lists short status words (up to three words), so a "Working" badge shows up there.

New in 1.4.0:
- **Reacts to Claude's project threads.** Those threads run in the cloud, so Claude Code on your PC never hears them. Now she gets to work while a thread shows **Working** in the Claude desktop app or on claude.ai (with the browser extension), says "Working in the cloud", and celebrates when it's done. Restart your browser once so the extension picks up the change.
- Not reacting? Settings > Connect > **Show what she sees** lists the names in the Claude window; add the right one under `working` in `desktop-labels.json`.

New in 1.3.0:
- **Make your own pet.** Settings > Character > **Make your own pet…** (or right-click her > Characters). Drop in any picture: PNG, JPG, GIF, WebP or BMP. DeskPal cuts out a plain background, stands it on the floor and previews it walking around. Give it a name, say which way it faces, and optionally add frames for Walking, Thinking, Working, Needs you and Done (an animated GIF adds all its frames). Without walking frames it waddles.
- Making a character from a folder of PNGs is still there, as **From a folder of PNGs…**.

New in 1.2.0:
- **Updates itself.** DeskPal checks for a new version every few hours, downloads it in the background, and asks you to restart. Settings > Updates has **Check now**. Works for the installed app and the portable folder.
- **Bring your own character.** DeskPal no longer comes with one. The first time, it asks you to add a character pack (.zip or .rar) or make one from your own pictures.
- A new, plain icon.

Files:
- **DeskPal-Portable-Windows.zip**: extract the whole folder, then run `DeskPal.exe`. No installation.
- **DeskPal-Setup.exe**: installs for your user, no admin needed.

The app is unsigned, so Windows may show a SmartScreen warning: More info > Run anyway.
