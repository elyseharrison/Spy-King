# Spy King

A 2D browser stealth game. A suited spy in a bowtie sneaks past guards and lasers to complete three missions without getting caught: steal a jewel from a sewer vault (Level 1), a pug from London (Level 2), then mistletoe from a snowy Christmas village (Level 3).

## Project Overview
- **Name**: Spy King
- **Goal**: Complete all three missions without being caught. Level 1 is the jewel in the sewer. Level 2 is the pug in London. Level 3 is the mistletoe in the snow.
- **Core loop**: Sneak, Crouch, Jump
- **Renderer**: HTML5 Canvas 2D (`public/static/game.js`), served by Hono on Cloudflare Pages

## Controls
| Key | Action |
| --- | --- |
| ← / → | Move left / right |
| ↑ | Jump |
| ↓ | Crouch (hold while moving to sneak) |
| Enter / Space | Start or restart from the title/end screen (starts Level 1 on the title screen) |
| 1 / 2 / 3 | Start Level 1, 2 or 3 from the title screen |
| R | Retry from the last checkpoint (or from the start if none reached) |
| Shift + R | Restart the level from the beginning |

## Win / Lose
- **Win**: Touch the target on the pedestal at the end of each level. Level 1 target: the jewel. Level 2 target: the pug. Level 3 target: the mistletoe. After Level 1 a cutscene plays and then Level 2 starts. After Level 2 a second cutscene (Santa's letter and a snowmobile ride) plays and then Level 3 starts. After Level 3, ENTER returns to Level 1.
- **Lose**:
  - The detection meter fills while a guard's vision cone sees you. Standing is detected faster than crouching.
  - Touching a guard.
  - Touching a red laser.

## Levels
Pick a level on the title screen with the **1 · Sewer Vault**, **2 · London** and **3 · Winter Village** buttons, or with the 1, 2 and 3 keys.

- **Level 1 · Sewer Vault**: underground brick corridor with pipes, valves, and drips. Target: a jewel on a stone pedestal.
- **Level 1 · Sewer Vault**: guards wear green shirts.
- **Level 2 · London**: night skyline with Big Ben, gas lamps, wet pavement, and rain. Target: a pug on a stone plinth. Same mechanics, with a striped awning to crouch under and a red telephone box to jump onto and over. Guards wear red shirts.
- **Level 3 · Winter Wonderland**: snowy night with mountains, pines, log cabins, wreathed lamp posts and falling snow. Same guards (navy winter coats) and lasers. Obstacles: three decorated Christmas trees of the same large size to jump over, a candy-cane market stall to crouch under, and a tree stump holding the target, the mistletoe.
- **Pug target**: the original first design (commit afeac8c). Tan body, dark brown mask, one dark ear, curly tail, and two legs (no collar or tag). Faces left (mirrored from the original). The reference-matched version is in commit d0d8920 if needed.

## Current Features
- Side-scrolling level with camera follow, zoomed to 1.6x
- Jump over low lasers, crouch under the high laser and the duct
- Short step crate before each tall orange crate tower, so the spy can climb up in two jumps
- Three patrolling guards with line-of-sight vision cones (blocked by crates and ducts)
- Detection meter with color warnings
- Win and lose overlays with restart
- Spy character in a charcoal suit, white shirt, and red bowtie
- Underground sewer look: brick wall with stains, wall lamps, drips, a drainage channel with flowing water, and grates
- Decorative pipes (main and secondary horizontal pipes, vertical risers, valves). Pipes are scenery only and do not affect gameplay or collision.

## Entry Points
- `GET /`: Game page (canvas, HUD, and controls help)
- `GET /static/game.js`: Game logic
- `GET /static/style.css`: Page styling

## Project Structure
```
src/index.tsx          Hono route serving the game page
src/renderer.tsx       HTML shell
public/static/game.js  Game loop, physics, AI, rendering
public/static/style.css
```

## Not Yet Implemented
- Touch / mobile controls
- Multiple levels and a level-select screen
- Sound effects and music
- High score or timer tracking

## Recommended Next Steps
1. Playtest and tune guard patrol speed, vision range, and detection rates.
2. Add a second level with moving lasers and more guard types (cameras, dogs).
3. Add sound effects for detection, lasers, and the win.
4. Add a best-time leaderboard backed by D1 if persistence is wanted.

## Development
```bash
npm install
npm run build
pm2 start ecosystem.config.cjs   # serves on port 3000
```

## Deployment
- **Platform**: Cloudflare Pages (`npm run deploy`)
- **Status**: Built and running in the sandbox. Not yet deployed to production.
- **Tech Stack**: Hono, Vite, Canvas 2D, TypeScript (JSX)

## Checkpoints
- Level 1 has 2 checkpoint flags and Levels 2 and 3 have 3 (grey until reached, then a waving gold flag). Walk past one to save your progress automatically; a "CHECKPOINT SAVED" banner appears and the HUD shows `CHECKPOINT n/total`.
- When you get caught, **R** or **ENTER** respawns you at the last checkpoint with detection cleared and guards back at their start positions. **Shift+R** restarts the level from the beginning.
- Checkpoints are placed where no guard can ever see you, so a respawn is never an instant bust.
- Progress lasts for the current level only (it is not stored between page loads) and resets when you pick or advance to a level.
- Level 1 checkpoints at x = 710, 2055; Level 2 at x = 772, 1045, 1782; Level 3 at x = 780, 1045, 1765 (`checkpoints` array in each level in `public/static/game.js`).

## Cutscenes
There are two cutscenes. Press **Enter**, **Space** or **Esc** to skip either one. Both live in `public/static/game.js` (`CUTS` table, `startCutscene`, `updateCutscene`, `drawCutscene`).

### After Level 2: Santa's letter (~26 seconds)
1. A red envelope with a gold seal drops in on a London street at night; the spy catches it.
2. The letter from Santa opens and types itself out: someone has stolen the mistletoe from the Winter Village, please bring it back.
3. The spy sets off on a red snowmobile through snowy mountains under an aurora, with the Winter Village glowing ahead, ending on a "LEVEL 3 / WINTER VILLAGE" mission card. Then Level 3 starts.

### After Level 1: phone call and flight
Beating Level 1 plays a ~28 second cutaway before Level 2:
1. **Street**: the spy walks off with the jewel; his phone rings. The Chief briefs him (typewriter dialogue bubbles): his next mission is to steal the royal pug in London, shown on a "ROYAL PUG / TARGET" photo.
2. **Airport**: he walks to the gate with his briefcase, waves, and boards the plane up the stairs.
3. **Flight**: the plane flies over clouds toward the London skyline, ending on a "LEVEL 2 / LONDON" mission card.

Level 3's win screen has no cutscene.
