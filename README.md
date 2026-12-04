# Spy King

A 2D browser stealth game. A suited spy in a bowtie sneaks through an underground sewer corridor, dodging guards and lasers, to steal a big pink jewel without getting caught.

## Project Overview
- **Name**: Spy King
- **Goal**: Steal the big pink jewel from the pedestal at the end of the corridor without being caught.
- **Core loop**: Sneak, Crouch, Jump
- **Renderer**: HTML5 Canvas 2D (`public/static/game.js`), served by Hono on Cloudflare Pages

## Controls
| Key | Action |
| --- | --- |
| ← / → | Move left / right |
| ↑ | Jump |
| ↓ | Crouch (hold while moving to sneak) |
| Enter / Space | Start or restart from the title/end screen |
| R | Restart at any time |

## Win / Lose
- **Win**: Touch the pink jewel on the pedestal at the end of the corridor.
- **Lose**:
  - The detection meter fills while a guard's vision cone sees you. Standing is detected faster than crouching.
  - Touching a guard.
  - Touching a red laser.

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
