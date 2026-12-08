/* Spy King - a 2D sneaking game rendered on a Canvas 2D context.
 * Controls: Left/Right move, Up jump, Down crouch (hold to sneak).
 * Win: reach the target on the pedestal in each level without being caught.
 *   Level 1 (sewer): the jewel. Level 2 (London): the pug.
 * Lose: enter a guard's view until detection maxes out, touch a guard, or trip a laser.
 */
(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const levelSelect = document.getElementById('level-select');

  const W = canvas.width;
  const H = canvas.height;

  // ---- Tuning -------------------------------------------------------------
  const WORLD_W = 2500;
  const FLOOR_Y = 480;
  const GRAVITY = 1800;
  const JUMP_V = -680; // peak height ~128px, ~0.76s airtime; step crate + 120px tower still reachable
  const JUMP_BUFFER = 0.15; // seconds a jump press stays queued before landing
  const WALK_SPEED = 210;
  const CROUCH_SPEED = 95;
  const PW = 26; // player hitbox width
  const STAND_H = 60;
  const CROUCH_H = 34;
  const VIEW_RANGE = 230;
  const EYE_Y = 432;
  const DETECT_STAND = 0.9; // detection per second while seen standing
  const DETECT_CROUCH = 0.35; // detection per second while seen crouched
  const DETECT_DECAY = 0.5; // detection drop per second when unseen

  // Camera zoom: the world is drawn this many times larger than before.
  const ZOOM = 1.6;
  const VIEW_W = W / ZOOM; // world units visible across the canvas
  const OFF_Y = H - 70 - FLOOR_Y * ZOOM; // puts the floor ~70px above the bottom edge

  // ---- Levels -------------------------------------------------------------
  // Every level uses the same mechanics. Only the setting, layout, and target change.
  // Solids block movement and line of sight. Lasers are deadly on contact.
  const LEVELS = [
    {
      name: 'Level 1 · Sewer Vault',
      mission: 'MISSION: STEAL THE JEWEL',
      target: 'jewel',
      guardShirt: '#2e5b3c', // green uniform
      winTitle: 'JEWEL SECURED',
      winText: 'The jewel is yours.\n\nNext stop: London.\n\nPress ENTER to continue.',
      solids: [
        { kind: 'crate', x: 500, y: 420, w: 60, h: 60 }, // step up to the tower
        { kind: 'crate', x: 560, y: 360, w: 60, h: 120 },
        { kind: 'duct', x: 1300, y: 360, w: 180, h: 80 }, // crouch to pass under
        { kind: 'crate', x: 1900, y: 420, w: 60, h: 60 }, // step up to the tower
        { kind: 'crate', x: 1960, y: 360, w: 50, h: 120 },
        { kind: 'pedestal', x: 2300, y: 420, w: 70, h: 60 }, // jewel sits on top
      ],
      lasers: [
        { x: 800, y: 462, w: 60, h: 8 }, // low: jump over
        { x: 1560, y: 428, w: 140, h: 8 }, // high: crouch under
        { x: 2100, y: 462, w: 60, h: 8 }, // low: jump over
      ],
      guards: [
        [380, 480, 55],
        [1040, 1260, 70],
        [1720, 1840, 60],
      ],
    },
    {
      name: 'Level 2 · London',
      mission: 'MISSION: STEAL THE PUG',
      target: 'pug',
      guardShirt: '#b3212a', // red uniform
      winTitle: 'MISSION COMPLETE',
      winText: 'The pug is yours. Clean getaway.\n\nPress ENTER to play again from Level 1.',
      solids: [
        { kind: 'awning', x: 300, y: 350, w: 170, h: 90 }, // crouch under right away
        { kind: 'stone', x: 640, y: 440, w: 70, h: 40 }, // low bench: hop over it
        { kind: 'stone', x: 1100, y: 450, w: 40, h: 30 }, // staircase up...
        { kind: 'stone', x: 1140, y: 420, w: 40, h: 60 }, // ...to a tall wall
        { kind: 'stone', x: 1180, y: 360, w: 70, h: 120 },
        { kind: 'stone', x: 1840, y: 430, w: 90, h: 50 }, // planter just before the pug
        { kind: 'plinth', x: 2300, y: 420, w: 70, h: 60 }, // pug sits on top
      ],
      lasers: [
        { x: 900, y: 462, w: 60, h: 8 }, // low: jump over
        { x: 1420, y: 428, w: 140, h: 8 }, // high: crouch under
        { x: 2060, y: 462, w: 60, h: 8 }, // low: jump over
      ],
      guards: [
        [520, 610, 60], // patrols the short stretch after the awning
        [1300, 1520, 75], // fast guard past the staircase
        [1960, 2220, 70], // covers the approach to the pug
      ],
    },
  ];

  // The target sits in the same spot on the pedestal in both levels.
  const TARGET = { x: 2315, y: 388, w: 40, h: 32 };

  // Active level data, set by loadLevel().
  let levelIndex = 0;
  let LEVEL = LEVELS[0];
  let SOLIDS = [];
  let LASERS = [];

  function loadLevel(i) {
    levelIndex = i;
    LEVEL = LEVELS[i];
    SOLIDS = LEVEL.solids;
    LASERS = LEVEL.lasers;
  }

  // ---- State --------------------------------------------------------------
  const keys = {};
  let state = 'title'; // title | playing | won | caught
  let p = null;
  let guards = [];
  let suspicion = 0;
  let cam = 0;
  let jumpQueued = false;
  let jumpTimer = 0; // remaining buffer time for a queued jump
  let elapsed = 0;

  function makeGuard(minX, maxX, speed) {
    return { cx: minX, minX, maxX, speed, dir: 1, pause: 0, t: 0, seen: false };
  }

  function makePlayer() {
    return {
      x: 80,
      y: FLOOR_Y - STAND_H,
      h: STAND_H,
      vy: 0,
      onGround: true,
      crouched: false,
      facing: 1,
      moving: false,
      walkT: 0,
    };
  }

  function resetWorld() {
    p = makePlayer();
    guards = LEVEL.guards.map(([a, b, s]) => makeGuard(a, b, s));
    suspicion = 0;
    cam = 0;
    jumpQueued = false;
    jumpTimer = 0;
  }

  // showLevels: show the level-picker buttons (title screen only).
  function showOverlay(title, text, showLevels = false) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    levelSelect.hidden = !showLevels;
    overlay.hidden = false;
  }

  // Begin or restart the current level.
  function start() {
    resetWorld();
    state = 'playing';
    overlay.hidden = true;
  }

  // Start a specific level from the title screen (0 = Level 1, 1 = Level 2).
  function chooseLevel(i) {
    loadLevel(i);
    start();
  }

  // Move on after a win. After the last level, wrap back to Level 1.
  function nextLevel() {
    loadLevel((levelIndex + 1) % LEVELS.length);
    start();
  }

  // ---- Helpers ------------------------------------------------------------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function playerRect() {
    return { x: p.x, y: p.y, w: PW, h: p.h };
  }

  function canStand() {
    const feet = p.y + p.h;
    const r = { x: p.x, y: feet - STAND_H, w: PW, h: STAND_H };
    return !SOLIDS.some((s) => overlaps(r, s));
  }

  function setHeight(h) {
    const feet = p.y + p.h;
    p.h = h;
    p.y = feet - h;
    p.crouched = h === CROUCH_H;
  }

  function updateCrouch(wantCrouch) {
    if (wantCrouch && !p.crouched) setHeight(CROUCH_H);
    else if (!wantCrouch && p.crouched && canStand()) setHeight(STAND_H);
  }

  // True if the segment between two points passes through any solid.
  function blocked(x1, y1, x2, y2) {
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      for (const s of SOLIDS) {
        if (x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h) return true;
      }
    }
    return false;
  }

  // Guard vision: a fan that widens with distance, blocked by solids.
  function inCone(g) {
    const cx = p.x + PW / 2;
    const cy = p.y + p.h / 2;
    const dx = (cx - g.cx) * g.dir;
    if (dx < 0 || dx > VIEW_RANGE) return false;
    if (Math.abs(cy - EYE_Y) > 14 + dx * 0.12) return false;
    return !blocked(g.cx, EYE_Y, cx, cy);
  }

  // ---- Outcomes -----------------------------------------------------------
  function caught(reason) {
    state = 'caught';
    showOverlay('BUSTED', `${reason}\n\nPress R or ENTER to try again.`);
  }

  function won() {
    state = 'won';
    showOverlay(LEVEL.winTitle, LEVEL.winText);
  }

  // ---- Update -------------------------------------------------------------
  function update(dt) {
    elapsed += dt;

    if (p.onGround) updateCrouch(!!keys.ArrowDown);

    if (jumpTimer > 0) jumpTimer -= dt;
    if (jumpQueued) {
      jumpTimer = JUMP_BUFFER;
      jumpQueued = false;
    }
    if (jumpTimer > 0 && p.onGround && !p.crouched) {
      p.vy = JUMP_V;
      p.onGround = false;
      jumpTimer = 0;
    }

    const left = !!keys.ArrowLeft;
    const right = !!keys.ArrowRight;
    let dir = 0;
    if (left && !right) dir = -1;
    else if (right && !left) dir = 1;
    if (dir !== 0) p.facing = dir;
    p.moving = dir !== 0 && p.onGround;

    // Horizontal movement and collision.
    const speed = p.crouched ? CROUCH_SPEED : WALK_SPEED;
    p.x = clamp(p.x + dir * speed * dt, 0, WORLD_W - PW);
    if (dir !== 0) {
      for (const s of SOLIDS) {
        if (overlaps(playerRect(), s)) {
          if (dir > 0) p.x = s.x - PW;
          else p.x = s.x + s.w;
        }
      }
    }

    // Vertical movement and collision.
    p.vy += GRAVITY * dt;
    p.y += p.vy * dt;
    p.onGround = false;
    for (const s of SOLIDS) {
      if (overlaps(playerRect(), s)) {
        if (p.vy > 0) {
          p.y = s.y - p.h;
          p.onGround = true;
        } else if (p.vy < 0) {
          p.y = s.y + s.h;
        }
        p.vy = 0;
      }
    }
    if (p.y + p.h >= FLOOR_Y) {
      p.y = FLOOR_Y - p.h;
      p.vy = 0;
      p.onGround = true;
    }

    if (p.moving) p.walkT += dt * (p.crouched ? 6 : 10);

    // Guards patrol, pausing and turning at each end.
    for (const g of guards) {
      if (g.pause > 0) {
        g.pause -= dt;
      } else {
        g.cx += g.dir * g.speed * dt;
        g.t += dt;
        if (g.cx >= g.maxX) {
          g.cx = g.maxX;
          g.dir = -1;
          g.pause = 1.4;
        } else if (g.cx <= g.minX) {
          g.cx = g.minX;
          g.dir = 1;
          g.pause = 1.4;
        }
      }
    }

    // Detection meter.
    let seen = false;
    for (const g of guards) {
      g.seen = inCone(g);
      if (g.seen) seen = true;
    }
    if (seen) {
      suspicion += dt * (p.crouched ? DETECT_CROUCH : DETECT_STAND);
    } else {
      suspicion -= dt * DETECT_DECAY;
    }
    suspicion = clamp(suspicion, 0, 1);

    const pr = playerRect();
    if (suspicion >= 1) return caught('A guard spotted you.');
    for (const g of guards) {
      if (overlaps(pr, { x: g.cx - 12, y: FLOOR_Y - 62, w: 24, h: 62 })) {
        return caught('A guard grabbed you.');
      }
    }
    for (const l of LASERS) {
      if (overlaps(pr, l)) return caught('You tripped a laser.');
    }
    if (overlaps(pr, TARGET)) return won();

    cam = clamp(p.x + PW / 2 - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  }

  // ---- Drawing: backdrop (screen space) -----------------------------------
  function drawBackdrop() {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    if (LEVEL.target === 'pug') {
      sky.addColorStop(0, '#060a1a');
      sky.addColorStop(1, '#1c2746');
    } else {
      sky.addColorStop(0, '#050807');
      sky.addColorStop(1, '#101815');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    if (LEVEL.target === 'pug') {
      // Moon over the Thames.
      ctx.fillStyle = '#f3eedb';
      ctx.beginPath();
      ctx.arc(W * 0.82, 80, 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- Underground set dressing -------------------------------------------
  // Pipes, drips, and lamps are scenery only: they never block movement.
  const MAIN_PIPE = { y: 200, r: 11 };
  const SECONDARY_PIPE = { y: 236, r: 6 };
  const PIPE_COLUMNS = [300, 1180, 2060];
  const VALVES = [700, 1800];
  const DRIP_SOURCES = [420, 1000, 1460, 2220];
  const WALL_LAMPS = [250, 900, 1500, 2200];
  const DRAIN_GRATES = [620, 1350, 2380];
  const RUST_SPOTS = [
    [140, 330],
    [760, 300],
    [1420, 340],
    [1990, 310],
    [2380, 270],
  ];

  // Brick sewer wall, pre-rendered once so it costs nothing per frame.
  let wallLayer = null;
  function buildWallLayer() {
    const top = 150;
    const height = FLOOR_Y + 50 - top;
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = height;
    const g = c.getContext('2d');
    g.fillStyle = '#121a18'; // mortar
    g.fillRect(0, 0, c.width, c.height);

    const BW = 48;
    const BH = 20;
    let row = 0;
    for (let y = 0; y < height; y += BH, row++) {
      const offset = row % 2 ? BW / 2 : 0;
      for (let x = -BW; x < c.width; x += BW) {
        const v = Math.abs(x * 7 + y * 13) % 9; // stable per-brick variation
        g.fillStyle = `rgb(${34 + v},${46 + v},${42 + v})`;
        g.fillRect(x + offset + 1, y + 1, BW - 2, BH - 2);
      }
    }

    // Water stains running down the wall.
    for (let x = 90; x < WORLD_W; x += 230) {
      const sg = g.createLinearGradient(0, 0, 0, 150);
      sg.addColorStop(0, 'rgba(20,50,46,0.55)');
      sg.addColorStop(1, 'rgba(20,50,46,0)');
      g.fillStyle = sg;
      g.fillRect(x, 0, 26 + ((x * 3) % 20), 150);
    }

    // Rust blotches.
    g.fillStyle = 'rgba(130,70,35,0.22)';
    for (const [x, y] of RUST_SPOTS) {
      g.beginPath();
      g.arc(x, y - top, 22, 0, Math.PI * 2);
      g.fill();
    }

    // Grime darkens toward the floor.
    const grime = g.createLinearGradient(0, height - 130, 0, height);
    grime.addColorStop(0, 'rgba(0,0,0,0)');
    grime.addColorStop(1, 'rgba(0,0,0,0.65)');
    g.fillStyle = grime;
    g.fillRect(0, height - 130, c.width, 130);

    wallLayer = { canvas: c, top };
  }

  function drawWallLamps() {
    for (const x of WALL_LAMPS) {
      const y = 275;
      const glow = ctx.createRadialGradient(x, y, 4, x, y, 150);
      glow.addColorStop(0, 'rgba(200,230,160,0.20)');
      glow.addColorStop(1, 'rgba(200,230,160,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 150, y - 150, 300, 300);
      // Caged bulb on a bracket.
      ctx.fillStyle = '#20262a';
      ctx.fillRect(x - 2, y - 30, 4, 12);
      ctx.fillStyle = '#2a3034';
      ctx.beginPath();
      ctx.moveTo(x - 12, y - 18);
      ctx.lineTo(x + 12, y - 18);
      ctx.lineTo(x + 8, y);
      ctx.lineTo(x - 8, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e4eda6';
      ctx.beginPath();
      ctx.arc(x, y - 8, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawHorizontalPipe(y, r, base, flangeEvery) {
    ctx.fillStyle = base;
    ctx.fillRect(0, y - r, WORLD_W, r * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(0, y - r + 2, WORLD_W, Math.max(2, r * 0.35));
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, y + r - Math.max(2, r * 0.3), WORLD_W, Math.max(2, r * 0.3));
    if (flangeEvery) {
      ctx.fillStyle = '#2f3a35';
      for (let x = 40; x < WORLD_W; x += flangeEvery) {
        ctx.fillRect(x, y - r - 3, 8, r * 2 + 6);
      }
    }
  }

  function drawVerticalPipe(x, r, top, bottom) {
    ctx.fillStyle = '#4f5d56';
    ctx.fillRect(x - r, top, r * 2, bottom - top);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x - r + 2, top, Math.max(2, r * 0.35), bottom - top);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + r - 3, top, 3, bottom - top);
    ctx.fillStyle = '#2f3a35';
    for (let y = top + 30; y < bottom; y += 150) {
      ctx.fillRect(x - r - 3, y, r * 2 + 6, 8);
    }
  }

  // A red valve wheel mounted on the main pipe. It turns slowly.
  function drawValve(x, y, spin) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);
    ctx.strokeStyle = '#b3412e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.moveTo(-9, 0);
    ctx.lineTo(9, 0);
    ctx.moveTo(0, -9);
    ctx.lineTo(0, 9);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#2f3a35';
    ctx.fillRect(x - 3, y - 3, 6, 6);
  }

  // Water drips from the main pipe and lands in a puddle on the floor.
  function drawDrips() {
    const startY = MAIN_PIPE.y + MAIN_PIPE.r;
    const fallH = FLOOR_Y - startY;
    for (const x of DRIP_SOURCES) {
      for (let i = 0; i < 2; i++) {
        const t = (elapsed * 0.55 + i * 0.5 + x * 0.0013) % 1;
        ctx.fillStyle = 'rgba(140,220,200,0.75)';
        ctx.fillRect(x - 1, startY + t * fallH, 2, 7);
      }
      ctx.fillStyle = 'rgba(90,160,150,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, FLOOR_Y + 2, 16, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Concrete floor with a drainage channel, grates, and a flowing water line.
  function drawFloor() {
    ctx.fillStyle = '#262a28';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, H);
    ctx.fillStyle = '#1a1d1b';
    for (let x = 0; x < WORLD_W; x += 120) ctx.fillRect(x, FLOOR_Y, 2, H);
    ctx.fillStyle = '#4b5550';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, 3);

    ctx.fillStyle = '#132925';
    ctx.fillRect(0, FLOOR_Y + 18, WORLD_W, 14);
    ctx.fillStyle = 'rgba(120,200,170,0.18)';
    for (let x = (elapsed * 30) % 60 - 60; x < WORLD_W; x += 60) {
      ctx.fillRect(x, FLOOR_Y + 21, 28, 2);
    }

    for (const x of DRAIN_GRATES) {
      ctx.fillStyle = '#101312';
      ctx.fillRect(x, FLOOR_Y + 2, 50, 10);
      ctx.fillStyle = '#3a4340';
      for (let gx = x + 4; gx < x + 50; gx += 8) ctx.fillRect(gx, FLOOR_Y + 3, 2, 8);
    }
  }

  // ---- Drawing: world (world space) ---------------------------------------
  function drawSewerScenery() {
    ctx.drawImage(wallLayer.canvas, 0, wallLayer.top);
    drawWallLamps();

    // Pipes run behind the obstacles.
    drawHorizontalPipe(MAIN_PIPE.y, MAIN_PIPE.r, '#5a6a60', 220);
    drawHorizontalPipe(SECONDARY_PIPE.y, SECONDARY_PIPE.r, '#46534d', 0);
    for (const x of PIPE_COLUMNS) drawVerticalPipe(x, 9, MAIN_PIPE.y, FLOOR_Y);
    for (const x of VALVES) drawValve(x, MAIN_PIPE.y, elapsed * 0.6);

    drawFloor();
    drawDrips();
  }

  function drawWorld() {
    if (LEVEL.target === 'pug') drawLondonScenery();
    else drawSewerScenery();

    // Obstacles.
    for (const s of SOLIDS) {
      if (s.kind === 'crate') {
        // Draw the tower as stacked crates, each 60px tall.
        const CRATE_H = 60;
        for (let cy = s.y; cy < s.y + s.h; cy += CRATE_H) {
          const ch = Math.min(CRATE_H, s.y + s.h - cy);
          ctx.fillStyle = '#e8772e';
          ctx.fillRect(s.x, cy, s.w, ch);
          ctx.strokeStyle = '#9a4a14';
          ctx.lineWidth = 3;
          ctx.strokeRect(s.x + 1.5, cy + 1.5, s.w - 3, ch - 3);
          ctx.beginPath();
          ctx.moveTo(s.x, cy);
          ctx.lineTo(s.x + s.w, cy + ch);
          ctx.moveTo(s.x + s.w, cy);
          ctx.lineTo(s.x, cy + ch);
          ctx.stroke();
        }
      } else if (s.kind === 'duct') {
        ctx.fillStyle = '#3a4252';
        ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.fillStyle = '#596276';
        for (let rx = s.x + 10; rx < s.x + s.w; rx += 30) {
          ctx.beginPath();
          ctx.arc(rx, s.y + 10, 3, 0, Math.PI * 2);
          ctx.arc(rx, s.y + s.h - 10, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#e0b84a';
        ctx.fillRect(s.x, s.y + s.h - 6, s.w, 6);
      } else if (s.kind === 'stone') {
        drawStoneBlock(s);
      } else if (s.kind === 'awning') {
        drawAwning(s);
      } else if (s.kind === 'plinth') {
        drawPlinth(s);
      } else if (s.kind === 'pedestal') {
        ctx.fillStyle = '#d8d2c4';
        ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.fillStyle = '#e0b84a';
        ctx.fillRect(s.x - 2, s.y - 4, s.w + 4, 4);
        ctx.fillStyle = '#b5ae9e';
        ctx.fillRect(s.x + 8, s.y + 12, s.w - 16, s.h - 20);
      }
    }

  }

  function drawLasers() {
    const flicker = 0.75 + 0.25 * Math.sin(elapsed * 20);
    for (const l of LASERS) {
      ctx.save();
      ctx.globalAlpha = flicker;
      ctx.shadowColor = '#ff2b2b';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ff3b3b';
      ctx.fillRect(l.x, l.y, l.w, l.h);
      ctx.restore();
      ctx.fillStyle = '#333340';
      ctx.fillRect(l.x - 6, l.y - 14, 6, 30);
      ctx.fillRect(l.x + l.w, l.y - 14, 6, 30);
    }
  }

  // The jewel: a faceted gem with a pulsing glow and a sparkle.
  function drawJewel() {
    const L = TARGET.x, R = TARGET.x + TARGET.w, T = TARGET.y, B = TARGET.y + TARGET.h;
    const cx = TARGET.x + TARGET.w / 2, my = TARGET.y + 12;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3);
    ctx.save();
    ctx.shadowColor = 'rgba(255,90,180,0.95)';
    ctx.shadowBlur = 14 + 8 * pulse;
    // Main body.
    ctx.fillStyle = '#ff4fa3';
    ctx.beginPath();
    ctx.moveTo(cx - 12, T);
    ctx.lineTo(cx + 12, T);
    ctx.lineTo(R, my);
    ctx.lineTo(cx, B);
    ctx.lineTo(L, my);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // Facets.
    ctx.fillStyle = '#ffc2e2';
    ctx.beginPath();
    ctx.moveTo(cx - 12, T);
    ctx.lineTo(cx + 12, T);
    ctx.lineTo(cx, my);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c2246f';
    ctx.beginPath();
    ctx.moveTo(L, my);
    ctx.lineTo(cx, my);
    ctx.lineTo(cx, B);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e0408f';
    ctx.beginPath();
    ctx.moveTo(R, my);
    ctx.lineTo(cx, my);
    ctx.lineTo(cx, B);
    ctx.closePath();
    ctx.fill();
    // Sparkle that twinkles in the upper-right facet.
    const sx = cx + 9, sy = T + 6, arm = 2 + 4 * pulse;
    ctx.strokeStyle = `rgba(255,255,255,${0.5 + 0.5 * pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx - arm, sy);
    ctx.lineTo(sx + arm, sy);
    ctx.moveTo(sx, sy - arm);
    ctx.lineTo(sx, sy + arm);
    ctx.stroke();
    ctx.restore();
  }

  // ---- London set dressing ------------------------------------------------
  // Night skyline, Big Ben, gas lamps, and wet pavement. Scenery only.
  const LAMP_POSTS = [240, 980, 1520, 2180];
  const BIG_BEN_X = 1560;

  function drawSkyline() {
    for (let x = -20; x < WORLD_W; x += 70) {
      const h = 150 + ((x * 37) % 90); // stable per-building height
      ctx.fillStyle = '#121a30';
      ctx.fillRect(x, FLOOR_Y - h, 66, h);
      ctx.fillStyle = 'rgba(242,199,107,0.55)';
      for (let wy = FLOOR_Y - h + 14; wy < FLOOR_Y - 20; wy += 22) {
        for (let wx = x + 8; wx < x + 58; wx += 16) {
          if (((wx * 13 + wy * 7) | 0) % 5 === 0) ctx.fillRect(wx, wy, 6, 8);
        }
      }
    }
  }

  function drawBigBen() {
    const x = BIG_BEN_X;
    const w = 44;
    const top = 250;
    ctx.fillStyle = '#0e1528';
    ctx.fillRect(x, top, w, FLOOR_Y - top);
    ctx.beginPath(); // spire
    ctx.moveTo(x - 2, top);
    ctx.lineTo(x + w / 2, top - 60);
    ctx.lineTo(x + w + 2, top);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(242,199,107,0.85)'; // clock face
    ctx.beginPath();
    ctx.arc(x + w / 2, top + 26, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0e1528';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, top + 26);
    ctx.lineTo(x + w / 2, top + 17);
    ctx.moveTo(x + w / 2, top + 26);
    ctx.lineTo(x + w / 2 + 8, top + 26);
    ctx.stroke();
  }

  function drawGasLamps() {
    for (const x of LAMP_POSTS) {
      const top = FLOOR_Y - 150;
      const glow = ctx.createRadialGradient(x, top, 4, x, top, 140);
      glow.addColorStop(0, 'rgba(255,214,140,0.28)');
      glow.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 140, top - 140, 280, 280);
      ctx.fillStyle = '#1a1f2a';
      ctx.fillRect(x - 3, top, 6, FLOOR_Y - top); // post
      ctx.fillRect(x - 10, top - 4, 20, 4); // cap
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(x - 6, top - 18, 12, 14); // lantern
      ctx.fillStyle = '#1a1f2a';
      ctx.beginPath();
      ctx.moveTo(x - 9, top - 18);
      ctx.lineTo(x + 9, top - 18);
      ctx.lineTo(x, top - 26);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Paving slabs, a kerb, and the Thames running along the embankment.
  function drawPavement() {
    ctx.fillStyle = '#2b3038';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, H);
    ctx.fillStyle = '#20242c';
    for (let x = 0; x < WORLD_W; x += 80) ctx.fillRect(x, FLOOR_Y, 2, H);
    for (let y = FLOOR_Y + 30; y < H; y += 30) ctx.fillRect(0, y, WORLD_W, 1);
    ctx.fillStyle = '#7b8290';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, 3);
    ctx.fillStyle = '#0f2236';
    ctx.fillRect(0, FLOOR_Y + 16, WORLD_W, 12);
    ctx.fillStyle = 'rgba(120,170,220,0.22)';
    for (let x = (elapsed * 24) % 60 - 60; x < WORLD_W; x += 60) {
      ctx.fillRect(x, FLOOR_Y + 19, 26, 2);
    }
  }

  function drawLondonScenery() {
    drawSkyline();
    drawBigBen();
    drawGasLamps();
    drawPavement();
  }

  // Grey stone blocks for London walls and steps.
  function drawStoneBlock(s) {
    ctx.fillStyle = '#6b727c';
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeStyle = '#4a5058';
    ctx.lineWidth = 2;
    for (let y = s.y + 20; y < s.y + s.h; y += 20) {
      ctx.beginPath();
      ctx.moveTo(s.x, y);
      ctx.lineTo(s.x + s.w, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#8a929c';
    ctx.fillRect(s.x, s.y, s.w, 4);
  }

  // Striped shop awning at head height, with posts down to the pavement.
  function drawAwning(s) {
    const postTop = s.y + s.h;
    ctx.fillStyle = '#3b3f4a';
    ctx.fillRect(s.x + 8, postTop, 6, FLOOR_Y - postTop);
    ctx.fillRect(s.x + s.w - 14, postTop, 6, FLOOR_Y - postTop);
    const stripeW = 20;
    for (let x = s.x, i = 0; x < s.x + s.w; x += stripeW, i++) {
      ctx.fillStyle = i % 2 ? '#f4f1e8' : '#b3412e';
      ctx.fillRect(x, s.y, Math.min(stripeW, s.x + s.w - x), s.h - 14);
    }
    ctx.fillStyle = '#2a2d36';
    ctx.fillRect(s.x, s.y + s.h - 14, s.w, 14);
  }

  // Stone plinth that the pug sits on.
  function drawPlinth(s) {
    ctx.fillStyle = '#b8b2a4';
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.fillStyle = '#e4dccb';
    ctx.fillRect(s.x - 4, s.y - 4, s.w + 8, 6);
    ctx.fillStyle = '#9d978a';
    ctx.fillRect(s.x + 8, s.y + 14, s.w - 16, s.h - 24);
  }

  // Light rain, drawn in screen space over the London scene.
  function drawRain() {
    ctx.strokeStyle = 'rgba(170,190,230,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 70; i++) {
      const x = (i * 131.7) % W;
      const y = ((elapsed * 0.9 + i * 0.37) % 1) * H;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 10);
    }
    ctx.stroke();
  }

  // Level 2 target: a pug modelled on the reference illustration (tan body,
  // brown mask with eyes set into it, floppy dark ears, curled tail).
  // Shapes are laid out in reference units and mapped onto the plinth.
  function drawPug() {
    const cx = TARGET.x + TARGET.w / 2;
    const base = TARGET.y + TARGET.h; // top of the plinth
    const S = 0.088; // reference units -> world pixels
    const X = (v) => cx + (v - 530) * S;
    const Y = (v) => base + (v - 815) * S;
    const len = (v) => v * S;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3);
    const wag = Math.sin(elapsed * 6) * 0.12;
    const CREAM = '#f3dcbc';
    const TAN = '#cfa97f';
    const BROWN = '#6b5242';
    const DARK = '#2e231c';

    const blob = (x, y, rx, ry, rot, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(X(x), Y(y), len(rx), len(ry), rot, 0, Math.PI * 2);
      ctx.fill();
    };

    ctx.save();
    ctx.shadowColor = 'rgba(255,200,90,0.9)';
    ctx.shadowBlur = 12 + 8 * pulse;
    ctx.lineCap = 'round';

    // Curled tail on the rump, behind the body.
    ctx.strokeStyle = CREAM;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(X(780), Y(468), len(44), Math.PI * 0.95 + wag, Math.PI * 2.55 + wag);
    ctx.stroke();

    // Back legs, with a tan shadow on the inner side.
    blob(545, 765, 40, 62, 0, CREAM);
    blob(785, 752, 40, 60, 0, CREAM);
    blob(560, 770, 14, 50, 0, TAN);

    // Wide, low body.
    blob(570, 640, 245, 105, 0, CREAM);
    // Tan chest band across the top of the body.
    blob(490, 572, 190, 36, 0, TAN);

    // Front legs.
    blob(392, 728, 42, 74, 0, CREAM);
    blob(675, 730, 40, 62, 0, CREAM);
    blob(400, 752, 14, 46, 0, TAN);

    // Large floppy ears hang outside the head.
    blob(255, 355, 46, 86, 0.25, BROWN);
    blob(665, 355, 46, 86, -0.25, BROWN);

    // Head.
    blob(455, 395, 170, 150, 0, CREAM);

    // Brown mask: two cheeks and a muzzle.
    blob(355, 400, 48, 52, 0, BROWN);
    blob(550, 400, 48, 52, 0, BROWN);
    blob(450, 478, 80, 62, 0, BROWN);

    // Eyes sit in the mask, above the nose.
    blob(355, 402, 19, 19, 0, DARK);
    blob(550, 402, 19, 19, 0, DARK);

    // Nose.
    blob(450, 420, 34, 22, 0, DARK);

    // Mouth.
    ctx.shadowBlur = 0;
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(X(392), Y(522));
    ctx.quadraticCurveTo(X(425), Y(478), X(455), Y(492));
    ctx.quadraticCurveTo(X(485), Y(478), X(512), Y(522));
    ctx.stroke();

    // Red collar at the neck, with a gold tag.
    ctx.strokeStyle = '#c4161c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(X(455), Y(540), len(105), len(38), 0, Math.PI * 0.1, Math.PI * 0.9);
    ctx.stroke();
    ctx.fillStyle = '#e0b84a';
    ctx.strokeStyle = '#8a6a1a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(X(455), Y(588), 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // The active level's target.
  function drawTarget() {
    if (LEVEL.target === 'pug') drawPug();
    else drawJewel();
  }

  function drawVision(g) {
    const R = VIEW_RANGE;
    const d = g.dir;
    const spread = 14 + R * 0.12;
    ctx.beginPath();
    ctx.moveTo(g.cx + d * 4, EYE_Y - 4);
    ctx.lineTo(g.cx + d * R, EYE_Y - spread);
    ctx.lineTo(g.cx + d * R, EYE_Y + spread);
    ctx.lineTo(g.cx + d * 4, EYE_Y + 4);
    ctx.closePath();
    ctx.fillStyle = g.seen ? 'rgba(255,70,70,0.30)' : 'rgba(255,230,120,0.13)';
    ctx.fill();
  }

  function drawGuard(g) {
    const sw = g.pause <= 0 ? Math.sin(g.t * 9) * 4 : 0;
    ctx.save();
    ctx.translate(g.cx, FLOOR_Y);
    ctx.scale(g.dir, 1);
    // Legs
    ctx.fillStyle = '#1d2a44';
    ctx.fillRect(-6 + sw, -24, 5, 24);
    ctx.fillRect(1 - sw, -24, 5, 24);
    // Uniform
    ctx.fillStyle = LEVEL.guardShirt;
    ctx.fillRect(-9, -50, 18, 28);
    ctx.fillStyle = '#111';
    ctx.fillRect(-9, -26, 18, 3);
    // Flashlight arm
    ctx.fillStyle = LEVEL.guardShirt;
    ctx.fillRect(5, -46, 12, 5);
    ctx.fillStyle = '#222';
    ctx.fillRect(15, -48, 6, 8);
    // Head and cap
    ctx.fillStyle = '#e0b08a';
    ctx.beginPath();
    ctx.arc(0, -57, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15171c';
    ctx.fillRect(-8, -66, 16, 7);
    ctx.fillRect(-9, -61, 20, 2);
    ctx.restore();

    if (g.seen) {
      ctx.fillStyle = '#ff3b3b';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', g.cx, FLOOR_Y - 78);
    }
  }

  // The spy: charcoal suit, white shirt, red bowtie, slicked hair.
  function drawSpy() {
    const cx = p.x + PW / 2;
    const feet = p.y + p.h;
    const k = p.h / STAND_H; // squash when crouched
    const swing = p.moving ? Math.sin(p.walkT) * 6 : 0;

    ctx.save();
    ctx.translate(cx, feet);
    ctx.scale(p.facing, k);

    // Trousers and shoes
    ctx.fillStyle = '#16161c';
    ctx.fillRect(-7 + swing * 0.6, -22, 6, 22);
    ctx.fillRect(1 - swing * 0.6, -22, 6, 22);
    ctx.fillStyle = '#0b0b0d';
    ctx.fillRect(-8 + swing * 0.6, -3, 9, 3);
    ctx.fillRect(0 - swing * 0.6, -3, 9, 3);

    // Back arm
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(-13 - swing * 0.8, -44, 4, 22);
    ctx.fillStyle = '#e0b08a';
    ctx.fillRect(-13 - swing * 0.8, -22, 4, 3);

    // Jacket
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(-10, -46, 20, 26);

    // Shirt V
    ctx.fillStyle = '#f4f4f0';
    ctx.beginPath();
    ctx.moveTo(-3, -46);
    ctx.lineTo(3, -46);
    ctx.lineTo(0, -30);
    ctx.closePath();
    ctx.fill();

    // Lapels
    ctx.fillStyle = '#0e0f13';
    ctx.beginPath();
    ctx.moveTo(-10, -46);
    ctx.lineTo(-3, -46);
    ctx.lineTo(-5, -24);
    ctx.lineTo(-10, -26);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(10, -46);
    ctx.lineTo(3, -46);
    ctx.lineTo(5, -24);
    ctx.lineTo(10, -26);
    ctx.closePath();
    ctx.fill();

    // Bowtie
    ctx.fillStyle = '#c4161c';
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.lineTo(-6, -48);
    ctx.lineTo(-6, -40);
    ctx.closePath();
    ctx.moveTo(0, -44);
    ctx.lineTo(6, -48);
    ctx.lineTo(6, -40);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8a0d12';
    ctx.beginPath();
    ctx.arc(0, -44, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Front arm
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(9 + swing * 0.8, -44, 4, 22);
    ctx.fillStyle = '#e0b08a';
    ctx.fillRect(9 + swing * 0.8, -22, 4, 3);

    // Neck and head
    ctx.fillStyle = '#e0b08a';
    ctx.fillRect(-3, -50, 6, 4);
    ctx.beginPath();
    ctx.arc(0, -57, 8, 0, Math.PI * 2);
    ctx.fill();

    // Slicked hair
    ctx.fillStyle = '#0c0c0e';
    ctx.beginPath();
    ctx.arc(0, -58, 8.5, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-8.5, -58, 17, 2);

    // Eye
    ctx.fillStyle = '#0c0c0e';
    ctx.fillRect(3, -58, 2, 2);

    ctx.restore();
  }

  // ---- HUD (screen space) -------------------------------------------------
  function drawHUD() {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(16, 16, 236, 40);
    ctx.fillStyle = '#e9e4d4';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('DETECTION', 26, 32);
    ctx.strokeStyle = '#4a5268';
    ctx.lineWidth = 1;
    ctx.strokeRect(26.5, 38.5, 216, 10);
    ctx.fillStyle =
      suspicion > 0.66 ? '#ff3b3b' : suspicion > 0.33 ? '#ffb13b' : '#e0b84a';
    ctx.fillRect(27, 39, 215 * suspicion, 9);
    ctx.fillStyle = '#a9b1c4';
    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(LEVEL.name.toUpperCase(), 16, 70);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#e0b84a';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(LEVEL.mission, W - 16, 30);

    if (p && p.crouched) {
      ctx.fillStyle = '#a9b1c4';
      ctx.font = '12px monospace';
      ctx.fillText('SNEAKING', W - 16, 48);
    }
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawBackdrop();
    ctx.save();
    ctx.translate(0, OFF_Y);
    ctx.scale(ZOOM, ZOOM);
    ctx.translate(-Math.round(cam), 0);
    drawWorld();
    drawLasers();
    drawTarget();
    for (const g of guards) drawVision(g);
    for (const g of guards) drawGuard(g);
    drawSpy();
    ctx.restore();
    if (LEVEL.target === 'pug') drawRain();
    drawHUD();
  }

  // ---- Input --------------------------------------------------------------
  const PREVENT_DEFAULT = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ']);

  window.addEventListener('keydown', (e) => {
    // When a level button has focus, let Enter/Space click it instead of starting directly.
    const onButton = e.target instanceof HTMLButtonElement;
    if (!onButton && PREVENT_DEFAULT.has(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys[e.key] = true;
    if (e.key === 'ArrowUp') jumpQueued = true;
    if ((e.key === '1' || e.key === '2') && state !== 'playing') chooseLevel(Number(e.key) - 1);
    if ((e.key === 'Enter' || e.key === ' ') && state !== 'playing' && !onButton) {
      if (state === 'won') nextLevel();
      else start();
    }
    if (e.key === 'r' || e.key === 'R') start();
  });

  window.addEventListener('keyup', (e) => {
    keys[e.key] = false;
  });

  window.addEventListener('blur', () => {
    for (const k of Object.keys(keys)) keys[k] = false;
  });

  // ---- Loop ---------------------------------------------------------------
  buildWallLayer();
  loadLevel(0);
  resetWorld();
  for (const btn of levelSelect.querySelectorAll('button[data-level]')) {
    btn.addEventListener('click', () => chooseLevel(Number(btn.dataset.level)));
  }
  showOverlay(
    'SPY KING',
    'Sneak past the guards and lasers.\nTwo missions: the jewel, then the pug.\nDon\'t get caught.\n\nPick a level below, press 1 or 2, or press ENTER to start Level 1.',
    true
  );

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (state === 'playing') update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
