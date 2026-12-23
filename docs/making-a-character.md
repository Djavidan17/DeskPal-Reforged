# Making your own character

## The quick way: Make your own pet

In DeskPal, open **Settings > Character > Make your own pet…** (or right-click her > **Characters > Make your own pet…**). Drop in one picture of your pet: PNG, JPG, GIF, WebP or BMP, any size. DeskPal removes a plain background (turn off **Transparent background** to keep it), trims the picture and stands it on the floor. Choose which way it faces, so it turns around to walk the other way.

Under **More pictures** you can add up to 12 frames each for Walking, Thinking, Working, Needs you and Done. An animated GIF adds all its frames with its own timing. Point at a section to preview it. Everything else (climbing, sitting, landing and so on) uses the main picture.

## The full way: a folder of pictures

For every animation, make a folder of PNG pictures. In DeskPal, open **Settings > Character > From a folder of PNGs…** (or right-click her > **Characters > Make character from a folder of pictures…**) and choose the folder. DeskPal writes the `pack.json` itself, switches to the new character, and tells you which animations still need pictures.

The pack it makes is in the `thatpet-pack/1` format, the same one ThatLev's app uses, so **Export…** gives you a `.zip` that works in both apps. Packs that already have a `pack.json` (as a `.zip`, a `.rar` or an unzipped folder) are added as they are.

## The pictures

- PNG with a transparent background, all square and all the same size (512 × 512 is a good choice).
- Draw her the same size in every picture, with her feet at the same height in the standing pictures. DeskPal measures your standing picture to find where the floor is and how tall she is.
- The only picture you must have is a standing one. Every animation you have not drawn yet uses it as a stand-in.

## Two ways to name them

You can mix both in one folder.

**1. Animation folders, any number of frames.** Make a folder named after the animation and put numbered frames in it: `walk_left/1.png`, `walk_left/2.png`, … They play in number order. Looping animations keep the original pace per frame, so more frames make a smoother walk, not a faster one. One-off reactions (like `celebrating`) keep their original total length. A folder named `idle` replaces the standing picture.

**2. One picture per pose**, named exactly like the poses below, for example `idle_stand.png` or `poses/walk_l_1.png`. A pose picture is used in every animation that lists that pose, with the original timing. This is the layout of ThatLev's packs.

If both are present for one animation, its folder wins. Pictures with any other name are listed as "not used".

To fine-tune frame times afterwards, edit `pack.json` in the characters folder (**Open folder** in Settings). Each frame is `["pose", milliseconds]`.

## Animations and poses

| Folder (animation) | When it plays | Pose pictures it uses |
|---|---|---|
| `idle` | Standing around (loops) | `idle_stand`, `idle_blink` |
| `idle_fidget` | Now and then while idle | `idle_look`, `idle_stand`, `idle_signature` |
| `sleep` | Idle for 5 minutes | `sleep_sit` |
| `walk_left` | Walking left | `walk_l_1`, `walk_l_2`, `walk_l_3` |
| `walk_right` | Walking right | `walk_r_1`, `walk_r_2`, `walk_r_3` |
| `sit` | Sitting while idle | `sit_floor` |
| `fall` | Falling, after a drop or throw | `fall` |
| `drag` | Held by the mouse, still | `drag_hang` |
| `drag_left` | Dragged to the left | `drag_swing_l` |
| `drag_right` | Dragged to the right | `drag_swing_r` |
| `climb` | Climbing a screen edge | `climb_1`, `climb_2` |
| `ceiling` | Hanging from the top of the screen | `ceiling_1`, `ceiling_2` |
| `jump_launch` | Crouching before a jump | `jump_crouch` |
| `jump_air` | In the air during a jump | `jump_air` |
| `land_good` | Soft landing | `jump_crouch`, `idle_stand` |
| `land_hard` | Hard landing | `land_hard`, `jump_crouch`, `idle_stand` |
| `land_flop` | Landing after a hard throw | `land_flop`, `sit_floor`, `idle_stand` |
| `thinking` | Claude is thinking | `thinking_1`, `thinking_2` |
| `working` | Claude is using a tool | `working_1`, `working_2` |
| `attention` | Claude needs you | `attention_1`, `attention_2` |
| `grateful` | You approved something | `grateful` |
| `celebrating` | Claude finished | `celebrate_1`, `celebrate_2` |
| `error` | Claude stopped with an error | `error_1`, `error_2`, `error_3`, `idle_stand` |
| `oops` | A tool failed | `error_1`, `error_2` |
| `helper` | A helper agent started | `attention_2`, `idle_signature` |
| `attention_urgent` | Claude has needed you for 30 s | `attention_1`, `attention_2` |
| `compacting` | Claude Code is compacting, or she moves screens | `thinking_2`, `rare_spin_1`, `rare_spin_2`, `idle_stand` |
| `rare_surprise` | Rarely, after Claude finishes | `idle_stand`, `rare_spin_1`, `rare_spin_2`, `rare_wink`, `rare_finale` |
| `tired` | Your Claude plan is running low | `tired_stand` |
