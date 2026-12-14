/* Spy King - a 2D sneaking game rendered on a Canvas 2D context.
 * Controls: Left/Right move, Up jump, Down crouch (hold to sneak).
 * Win: reach the target on the pedestal in each level without being caught.
 *   Level 1 (sewer): the jewel. Level 2 (London): the pug. Level 3 (snow): the mistletoe.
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
      cutscene: 'london', // plays the phone call + flight to London after the win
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
      // Spots no guard can ever see (past the crate tower, between lasers, etc.).
      checkpoints: [710, 2055, 2230],
    },
    {
      name: 'Level 2 · London',
      cutscene: 'santa', // Santa's letter + snowmobile ride to the Winter Village after the win
      mission: 'MISSION: STEAL THE PUG',
      target: 'pug',
      guardShirt: '#b3212a', // red uniform
      winTitle: 'MISSION COMPLETE',
      winText: 'The pug is yours. Clean getaway.\n\nNext stop: the snowy Alps.\n\nPress ENTER to continue.',
      solids: [
        { kind: 'awning', x: 300, y: 350, w: 170, h: 90 }, // crouch under right away
        { kind: 'bench', x: 640, y: 440, w: 70, h: 40 }, // park bench: hop over it
        { kind: 'phonebox', x: 1130, y: 384, w: 46, h: 96 }, // red telephone box: jump up onto it and over
        { kind: 'bench', x: 1840, y: 440, w: 70, h: 40 }, // park bench just before the pug
        { kind: 'plinth', x: 2300, y: 420, w: 70, h: 60 }, // pug sits on top
      ],
      lasers: [
        { x: 900, y: 462, w: 60, h: 8 }, // low: jump over
        { x: 1420, y: 428, w: 140, h: 8 }, // high: crouch under
        { x: 2060, y: 462, w: 60, h: 8 }, // low: jump over
      ],
      guards: [
        [520, 610, 60], // patrols the short stretch after the awning
        [1300, 1520, 75], // fast guard past the phone box
        [1960, 2220, 70], // covers the approach to the pug
      ],
      // Spots no guard can ever see: after the bench, after the first laser, before the last bench.
      checkpoints: [772, 1045, 1782],
    },
    {
      name: 'Level 3 · Winter Wonderland',
      mission: 'MISSION: STEAL THE MISTLETOE',
      target: 'mistletoe',
      guardShirt: '#2f4f86', // navy winter coats
      winTitle: 'MERRY CHRISTMAS',
      winText: 'The mistletoe is yours. Ho ho ho!\n\nPress ENTER to play again from Level 1.',
      solids: [
        { kind: 'garland', x: 300, y: 350, w: 170, h: 90 }, // crouch under the garland right away
        { kind: 'tree', x: 640, y: 424, w: 44, h: 56 }, // small Christmas tree: hop over it
        { kind: 'tree', x: 1130, y: 390, w: 54, h: 90 }, // big Christmas tree: jump up onto it and over
        { kind: 'tree', x: 1830, y: 424, w: 44, h: 56 }, // small Christmas tree just before the mistletoe
        { kind: 'stump', x: 2300, y: 420, w: 70, h: 60 }, // mistletoe sits on top
      ],
      lasers: [
        { x: 880, y: 462, w: 60, h: 8 }, // low: jump over
        { x: 1560, y: 428, w: 140, h: 8 }, // high: crouch under
        { x: 2090, y: 462, w: 60, h: 8 }, // low: jump over
      ],
      guards: [
        [500, 590, 60], // patrols the short stretch after the garland
        [1220, 1400, 72], // fast guard past the big tree
        [1960, 2220, 70], // covers the approach to the mistletoe
      ],
      // Spots no guard can ever see: after the first tree, after the first laser, before the last tree.
      checkpoints: [780, 1045, 1765],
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
    checkpoint = -1;
    cpToast = 0;
  }

  // ---- State --------------------------------------------------------------
  const keys = {};
  let state = 'title'; // title | playing | won | caught | cutscene
  let p = null;
  let guards = [];
  let suspicion = 0;
  let cam = 0;
  let jumpQueued = false;
  let jumpTimer = 0; // remaining buffer time for a queued jump
  let elapsed = 0;
  let checkpoint = -1; // index of the last checkpoint reached on this level (-1 = none)
  let cpToast = 0; // seconds left to show the "CHECKPOINT SAVED" banner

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

  // Begin or restart the current level. With fromCheckpoint, the spy respawns at
  // the last checkpoint reached (guards and detection reset); otherwise the level
  // restarts from the beginning and checkpoint progress is cleared.
  function start(fromCheckpoint = false) {
    if (!fromCheckpoint) checkpoint = -1;
    resetWorld();
    cpToast = 0;
    if (checkpoint >= 0) {
      p.x = LEVEL.checkpoints[checkpoint] - PW / 2;
      cam = clamp(p.x + PW / 2 - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    }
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
    const retry =
      checkpoint >= 0
        ? 'Press R or ENTER to retry from your last checkpoint.\nPress SHIFT+R to restart the level.'
        : 'Press R or ENTER to try again.';
    showOverlay('BUSTED', `${reason}\n\n${retry}`);
  }

  function won() {
    // Levels 1 and 2 end with a cutaway (flight to London / Santa's letter and snowmobile).
    if (LEVEL.cutscene) return startCutscene();
    state = 'won';
    showOverlay(LEVEL.winTitle, LEVEL.winText);
  }

  // ---- Update -------------------------------------------------------------
  function update(dt) {
    elapsed += dt;
    if (cpToast > 0) cpToast -= dt;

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
    // Checkpoints save automatically when the spy walks past them.
    const cps = LEVEL.checkpoints;
    const pcx = p.x + PW / 2;
    for (let i = checkpoint + 1; i < cps.length; i++) {
      if (pcx >= cps[i]) {
        checkpoint = i;
        cpToast = 2;
      }
    }
    if (overlaps(pr, TARGET)) return won();

    cam = clamp(p.x + PW / 2 - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  }

  // ---- Drawing: backdrop (screen space) -----------------------------------
  function drawBackdrop() {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    if (LEVEL.target === 'mistletoe') {
      sky.addColorStop(0, '#0b1636');
      sky.addColorStop(0.6, '#26407a');
      sky.addColorStop(1, '#6a86b8');
    } else if (LEVEL.target === 'pug') {
      sky.addColorStop(0, '#060a1a');
      sky.addColorStop(1, '#1c2746');
    } else {
      sky.addColorStop(0, '#050807');
      sky.addColorStop(1, '#101815');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    if (LEVEL.target === 'mistletoe') {
      // Stars (they twinkle a little) and a big winter moon.
      for (let i = 0; i < 70; i++) {
        const sx = (i * 197.3) % W;
        const sy = (i * 61.7) % (H * 0.55);
        ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.35 * Math.sin(elapsed * 2 + i)})`;
        ctx.fillRect(sx, sy, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1);
      }
      ctx.fillStyle = 'rgba(255,255,240,0.12)';
      ctx.beginPath();
      ctx.arc(W * 0.8, 84, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbf8e6';
      ctx.beginPath();
      ctx.arc(W * 0.8, 84, 28, 0, Math.PI * 2);
      ctx.fill();
    } else if (LEVEL.target === 'pug') {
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
    if (LEVEL.target === 'mistletoe') drawSnowScenery();
    else if (LEVEL.target === 'pug') drawLondonScenery();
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
      } else if (s.kind === 'tree') {
        drawXmasTree(s);
      } else if (s.kind === 'garland') {
        drawMarketStall(s);
      } else if (s.kind === 'stump') {
        drawStump(s);
      } else if (s.kind === 'bench') {
        drawParkBench(s);
      } else if (s.kind === 'phonebox') {
        drawPhoneBox(s);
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

    drawCheckpoints();
  }

  // Checkpoint markers: a post with a flag. Grey and limp until reached, then a
  // waving gold flag with a soft glow. Scenery only; they never block movement.
  function drawCheckpoints() {
    LEVEL.checkpoints.forEach((x, i) => {
      const on = i <= checkpoint;
      ctx.save();
      ctx.translate(x, FLOOR_Y);
      // Base plate and post
      ctx.fillStyle = on ? '#8a6d1f' : '#3a4152';
      ctx.fillRect(-9, -3, 18, 3);
      ctx.fillStyle = on ? '#c9a227' : '#59627a';
      ctx.fillRect(-1.5, -54, 3, 52);
      ctx.beginPath();
      ctx.arc(0, -56, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // Flag
      const wave = on ? Math.sin(elapsed * 6 + i) * 2.5 : 0;
      if (on) {
        ctx.shadowColor = 'rgba(255,210,90,0.9)';
        ctx.shadowBlur = 10;
      }
      ctx.fillStyle = on ? '#f0c53a' : '#6d7690';
      ctx.beginPath();
      ctx.moveTo(1.5, -52);
      ctx.quadraticCurveTo(12, -52 + wave, 24, -47 + wave * 1.4);
      ctx.lineTo(24, -35 + wave * 1.4);
      ctx.quadraticCurveTo(12, -40 + wave, 1.5, -38);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      if (on) {
        // Little crown mark on the flag
        ctx.fillStyle = '#8a6d1f';
        ctx.fillRect(9, -43 + wave * 0.8, 9, 3);
        ctx.fillRect(9, -46 + wave * 0.8, 2, 3);
        ctx.fillRect(13, -47 + wave * 0.8, 2, 4);
        ctx.fillRect(16, -46 + wave * 0.8, 2, 3);
      }
      ctx.restore();
    });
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

  // Park bench, front view: wooden-slat backrest and seat, black cast-iron
  // frame with armrests and legs. Drawn inside the obstacle's own box so it
  // matches the hitbox exactly.
  function drawParkBench(s) {
    const x = s.x, y = s.y, w = s.w, h = s.h;
    const WOOD = '#9a6a38', WOOD_LIGHT = '#b98550', WOOD_DARK = '#6b4523', IRON = '#23262e';
    // Shadow on the ground and in the gap under the seat
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(x + 8, y + 30, w - 16, h - 30);
    // Iron backrest posts, running down into the seat
    ctx.fillStyle = IRON;
    ctx.fillRect(x + 4, y, 4, 28);
    ctx.fillRect(x + w - 8, y, 4, 28);
    // Backrest slats
    const slat = (sx, sy, sw, sh) => {
      ctx.fillStyle = WOOD;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = WOOD_LIGHT;
      ctx.fillRect(sx, sy, sw, 2);
      ctx.fillStyle = WOOD_DARK;
      ctx.fillRect(sx, sy + sh - 1, sw, 1);
    };
    slat(x + 2, y + 1, w - 4, 6);
    slat(x + 2, y + 9, w - 4, 6);
    // Iron armrests with a small upright
    ctx.fillStyle = IRON;
    ctx.fillRect(x, y + 17, 9, 3);
    ctx.fillRect(x + w - 9, y + 17, 9, 3);
    ctx.fillRect(x + 1, y + 17, 3, 12);
    ctx.fillRect(x + w - 4, y + 17, 3, 12);
    // Seat slats
    slat(x + 1, y + 22, w - 2, 5);
    slat(x + 1, y + 27, w - 2, 5);
    // Iron legs with little curled feet
    ctx.fillStyle = IRON;
    ctx.fillRect(x + 6, y + 32, 4, h - 32);
    ctx.fillRect(x + w - 10, y + 32, 4, h - 32);
    ctx.fillRect(x + 3, y + h - 3, 10, 3);
    ctx.fillRect(x + w - 13, y + h - 3, 10, 3);
  }

  // Classic red London telephone box: domed cap, cream "TELEPHONE" sign panel,
  // a grid of glass panes in a red frame, and a solid red base.
  function drawPhoneBox(s) {
    const x = s.x, y = s.y, w = s.w, h = s.h;
    const RED = '#c8202a', DARK_RED = '#8e141c', GLASS = '#f6e7a8';
    // Body
    ctx.fillStyle = RED;
    ctx.fillRect(x, y, w, h);
    // Cap, slightly wider than the body, with a gentle dome line
    ctx.fillStyle = DARK_RED;
    ctx.fillRect(x - 3, y, w + 6, 6);
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.moveTo(x - 1, y + 6);
    ctx.quadraticCurveTo(x + w / 2, y - 1, x + w + 1, y + 6);
    ctx.closePath();
    ctx.fill();
    // Sign panel with a tiny gold crown mark
    ctx.fillStyle = '#f2ead3';
    ctx.fillRect(x + 4, y + 9, w - 8, 10);
    ctx.fillStyle = '#d4a017';
    ctx.fillRect(x + w / 2 - 5, y + 13, 10, 3);
    ctx.fillRect(x + w / 2 - 5, y + 11, 2, 2);
    ctx.fillRect(x + w / 2 - 1, y + 10, 2, 3);
    ctx.fillRect(x + w / 2 + 3, y + 11, 2, 2);
    // Glass panes: 3 columns x 4 rows, lit from inside
    const gx = x + 4, gy = y + 23, gw = w - 8;
    const gh = h - 23 - 14;
    const cols = 3, rows = 4, gap = 2;
    const pw = (gw - gap * (cols - 1)) / cols;
    const ph = (gh - gap * (rows - 1)) / rows;
    ctx.fillStyle = GLASS;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillRect(gx + c * (pw + gap), gy + r * (ph + gap), pw, ph);
      }
    }
    // Soft glass sheen
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(gx, gy, pw, gh);
    // Door handle bar
    ctx.fillStyle = '#d4a017';
    ctx.fillRect(x + w - 6, y + h / 2, 2, 8);
    // Solid base panel and dark plinth
    ctx.fillStyle = DARK_RED;
    ctx.fillRect(x + 4, y + h - 12, w - 8, 2);
    ctx.fillStyle = '#2a2d36';
    ctx.fillRect(x - 2, y + h - 4, w + 4, 4);
    // Outline
    ctx.strokeStyle = DARK_RED;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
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

  // ---- Level 3: snowy Christmas village ------------------------------------
  const SNOW_LAMPS = [200, 980, 1520, 2150];
  const CABINS = [
    { x: 90, w: 120 },
    { x: 760, w: 140 },
    { x: 1380, w: 130 },
    { x: 2020, w: 150 },
  ];

  // Distant mountains, a ridge of snowy pines, cabins with lit windows, and warm
  // lamp posts strung with lights. Scenery only: none of it blocks movement.
  function drawSnowScenery() {
    // Far mountains with snow caps.
    for (let i = -1; i < 9; i++) {
      const mx = i * 330 + 120;
      const mh = 190 + ((i * 53 + 400) % 90);
      ctx.fillStyle = '#34507f';
      ctx.beginPath();
      ctx.moveTo(mx - 220, FLOOR_Y);
      ctx.lineTo(mx, FLOOR_Y - mh);
      ctx.lineTo(mx + 220, FLOOR_Y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e8f0fb';
      ctx.beginPath();
      ctx.moveTo(mx - 52, FLOOR_Y - mh + 52);
      ctx.lineTo(mx, FLOOR_Y - mh);
      ctx.lineTo(mx + 52, FLOOR_Y - mh + 52);
      ctx.lineTo(mx + 22, FLOOR_Y - mh + 40);
      ctx.lineTo(mx, FLOOR_Y - mh + 56);
      ctx.lineTo(mx - 24, FLOOR_Y - mh + 42);
      ctx.closePath();
      ctx.fill();
    }
    // Ridge of snowy pines.
    for (let x = -10; x < WORLD_W; x += 46) {
      const h = 70 + ((x * 29) % 40);
      const bx = x + ((x * 7) % 13);
      ctx.fillStyle = '#16322f';
      for (let t = 0; t < 3; t++) {
        const ty = FLOOR_Y - 10 - t * (h / 3.4);
        const tw = 24 - t * 6;
        ctx.beginPath();
        ctx.moveTo(bx - tw, ty);
        ctx.lineTo(bx, ty - h / 2.4);
        ctx.lineTo(bx + tw, ty);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(235,244,255,0.75)';
      ctx.beginPath();
      ctx.moveTo(bx - 6, FLOOR_Y - 10 - 2 * (h / 3.4) - h / 4.2);
      ctx.lineTo(bx, FLOOR_Y - 10 - 2 * (h / 3.4) - h / 2.4);
      ctx.lineTo(bx + 6, FLOOR_Y - 10 - 2 * (h / 3.4) - h / 4.2);
      ctx.closePath();
      ctx.fill();
    }
    // Cabins with snowy roofs, glowing windows, and a chimney.
    for (const c of CABINS) {
      const top = FLOOR_Y - 74;
      ctx.fillStyle = '#3a2a24';
      ctx.fillRect(c.x, top, c.w, 74);
      ctx.fillStyle = '#4a3730';
      for (let ly = top + 10; ly < FLOOR_Y; ly += 12) ctx.fillRect(c.x, ly, c.w, 2);
      ctx.fillStyle = '#5a4136';
      ctx.fillRect(c.x + c.w - 26, top - 30, 14, 34); // chimney
      ctx.fillStyle = '#2a1e1a';
      ctx.beginPath();
      ctx.moveTo(c.x - 10, top + 2);
      ctx.lineTo(c.x + c.w / 2, top - 38);
      ctx.lineTo(c.x + c.w + 10, top + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2f7ff';
      ctx.beginPath();
      ctx.moveTo(c.x - 12, top + 2);
      ctx.lineTo(c.x + c.w / 2, top - 42);
      ctx.lineTo(c.x + c.w + 12, top + 2);
      ctx.lineTo(c.x + c.w + 12, top - 4);
      ctx.lineTo(c.x + c.w / 2, top - 46 + 6);
      ctx.lineTo(c.x - 12, top - 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(c.x + 14, top + 22, 22, 22);
      ctx.fillRect(c.x + c.w - 36, top + 22, 22, 22);
      ctx.fillStyle = '#4a3730';
      ctx.fillRect(c.x + 24.5, top + 22, 3, 22);
      ctx.fillRect(c.x + c.w - 26.5, top + 22, 3, 22);
      // Warm spill of light on the snow.
      const g = ctx.createRadialGradient(c.x + c.w / 2, FLOOR_Y, 4, c.x + c.w / 2, FLOOR_Y, c.w);
      g.addColorStop(0, 'rgba(255,214,140,0.22)');
      g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g;
      ctx.fillRect(c.x - c.w / 2, FLOOR_Y - c.w, c.w * 2, c.w);
      // Chimney smoke drifting up.
      for (let k = 0; k < 4; k++) {
        const ph = (elapsed * 0.35 + k * 0.25) % 1;
        ctx.fillStyle = `rgba(220,228,240,${0.28 * (1 - ph)})`;
        ctx.beginPath();
        ctx.arc(c.x + c.w - 19 + Math.sin(ph * 5 + k) * 6, top - 34 - ph * 46, 5 + ph * 8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Lamp posts with a warm glow and a little wreath.
    for (const x of SNOW_LAMPS) {
      const top = FLOOR_Y - 140;
      const glow = ctx.createRadialGradient(x, top, 4, x, top, 130);
      glow.addColorStop(0, 'rgba(255,224,160,0.32)');
      glow.addColorStop(1, 'rgba(255,224,160,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 130, top - 130, 260, 260);
      ctx.fillStyle = '#1b2230';
      ctx.fillRect(x - 3, top, 6, FLOOR_Y - top);
      ctx.fillRect(x - 10, top - 4, 20, 4);
      ctx.fillStyle = '#ffe3a0';
      ctx.fillRect(x - 6, top - 18, 12, 14);
      ctx.fillStyle = '#1b2230';
      ctx.beginPath();
      ctx.moveTo(x - 9, top - 18);
      ctx.lineTo(x + 9, top - 18);
      ctx.lineTo(x, top - 26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2f7ff';
      ctx.fillRect(x - 9, top - 22, 18, 4); // snow on the cap
      ctx.strokeStyle = '#2f7a3f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, top + 34, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#d6263b';
      ctx.fillRect(x - 3, top + 41, 6, 5);
    }
    drawSnowGround();
  }

  // Snow-covered ground with soft drifts and a sparkle or two.
  function drawSnowGround() {
    ctx.fillStyle = '#dbe6f5';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, H);
    ctx.fillStyle = '#c3d3ea';
    for (let y = FLOOR_Y + 22; y < H; y += 26) ctx.fillRect(0, y, WORLD_W, 2);
    ctx.fillStyle = '#f6faff';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, 4);
    // Rounded drifts along the top edge.
    ctx.fillStyle = '#f6faff';
    for (let x = 0; x < WORLD_W; x += 90) {
      const dh = 4 + ((x * 11) % 6);
      ctx.beginPath();
      ctx.ellipse(x + 40, FLOOR_Y + 1, 46, dh, 0, Math.PI, Math.PI * 2);
      ctx.fill();
    }
    for (let x = 30; x < WORLD_W; x += 110) {
      const tw = 0.5 + 0.5 * Math.sin(elapsed * 3 + x);
      ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.5 * tw})`;
      ctx.fillRect(x, FLOOR_Y + 12 + ((x * 5) % 18), 2, 2);
    }
  }

  // Falling snow, drawn in screen space over the scene.
  function drawSnowfall() {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 90; i++) {
      const fall = 0.12 + (i % 5) * 0.035; // slower flakes are further away
      const y = ((elapsed * fall + i * 0.137) % 1) * H;
      const x = ((i * 97.3 + Math.sin(elapsed * 0.8 + i) * 18) % W + W) % W;
      const r = 1 + (i % 3) * 0.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Christmas tree obstacle. Tiers fill the whole hitbox width so the silhouette
  // matches where the spy is blocked; the star sits just above the box.
  function drawXmasTree(s) {
    const x = s.x, y = s.y, w = s.w, h = s.h;
    const trunkH = 8;
    const tiers = h > 70 ? 4 : 3;
    const bodyH = h - trunkH;
    const tierH = bodyH / tiers;
    // Trunk
    ctx.fillStyle = '#5b3d22';
    ctx.fillRect(x + w / 2 - 5, y + h - trunkH, 10, trunkH);
    // Green tiers, widest at the bottom, each overlapping the one above
    for (let t = tiers - 1; t >= 0; t--) {
      const ty = y + t * tierH;
      const half = w / 2 - (tiers - 1 - t) * (w * 0.04);
      const tw = half * (0.62 + 0.38 * ((t + 1) / tiers));
      ctx.fillStyle = t % 2 ? '#1f6b3a' : '#2b8a4b';
      ctx.beginPath();
      ctx.moveTo(x + w / 2, ty - (t === 0 ? 0 : tierH * 0.15));
      ctx.lineTo(x + w / 2 + tw, ty + tierH * 1.18);
      ctx.lineTo(x + w / 2 - tw, ty + tierH * 1.18);
      ctx.closePath();
      ctx.fill();
      // Snow along the tier's upper edges
      ctx.fillStyle = 'rgba(246,250,255,0.92)';
      ctx.beginPath();
      ctx.moveTo(x + w / 2, ty - (t === 0 ? 0 : tierH * 0.15));
      ctx.lineTo(x + w / 2 + tw * 0.55, ty + tierH * 0.5);
      ctx.lineTo(x + w / 2 + tw * 0.18, ty + tierH * 0.42);
      ctx.lineTo(x + w / 2 - tw * 0.2, ty + tierH * 0.5);
      ctx.lineTo(x + w / 2 - tw * 0.55, ty + tierH * 0.45);
      ctx.closePath();
      ctx.fill();
      // Baubles and twinkling lights on this tier
      const cols = ['#e5283b', '#f5c518', '#4aa8ff', '#ff7ac8'];
      for (let k = 0; k < 3; k++) {
        const bx = x + w / 2 + (k - 1) * tw * 0.55 + ((t * 7 + k * 3) % 5) - 2;
        const by = ty + tierH * (0.72 + 0.12 * ((k + t) % 2));
        const on = 0.55 + 0.45 * Math.sin(elapsed * 4 + t * 2 + k * 1.7);
        ctx.fillStyle = cols[(t + k) % cols.length];
        ctx.globalAlpha = 0.55 + 0.45 * on;
        ctx.beginPath();
        ctx.arc(bx, by, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    // Star on top
    const sx = x + w / 2, sy = y - 4;
    const tw2 = 0.5 + 0.5 * Math.sin(elapsed * 3);
    ctx.save();
    ctx.shadowColor = 'rgba(255,220,100,0.95)';
    ctx.shadowBlur = 6 + 6 * tw2;
    ctx.fillStyle = '#ffd84a';
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? 3.2 : 7;
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Christmas market stall: the crouch-under obstacle. A snowy roof wrapped in
  // garland and a red bow, striped posts, and lights, with the open gap below.
  function drawMarketStall(s) {
    const postTop = s.y + s.h;
    // Candy-striped posts
    for (const px of [s.x + 8, s.x + s.w - 14]) {
      for (let y = postTop, i = 0; y < FLOOR_Y; y += 8, i++) {
        ctx.fillStyle = i % 2 ? '#f4f1e8' : '#c4262e';
        ctx.fillRect(px, y, 6, Math.min(8, FLOOR_Y - y));
      }
    }
    // Roof body: dark green garland
    ctx.fillStyle = '#1f6b3a';
    ctx.fillRect(s.x, s.y + 12, s.w, s.h - 26);
    ctx.fillStyle = '#2b8a4b';
    for (let x = s.x + 6; x < s.x + s.w - 4; x += 14) {
      ctx.beginPath();
      ctx.arc(x, s.y + s.h - 14, 8, 0, Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = '#2a2d36';
    ctx.fillRect(s.x, s.y + s.h - 14, s.w, 4);
    // Snow cap, rounded
    ctx.fillStyle = '#f6faff';
    ctx.beginPath();
    ctx.moveTo(s.x - 6, s.y + 16);
    ctx.quadraticCurveTo(s.x + s.w / 2, s.y - 14, s.x + s.w + 6, s.y + 16);
    ctx.lineTo(s.x + s.w + 6, s.y + 20);
    ctx.lineTo(s.x - 6, s.y + 20);
    ctx.closePath();
    ctx.fill();
    // Red bow in the middle
    const bx = s.x + s.w / 2, by = s.y + 30;
    ctx.fillStyle = '#d6263b';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - 14, by - 9);
    ctx.lineTo(bx - 14, by + 9);
    ctx.closePath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + 14, by - 9);
    ctx.lineTo(bx + 14, by + 9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9d1626';
    ctx.beginPath();
    ctx.arc(bx, by, 4, 0, Math.PI * 2);
    ctx.fill();
    // String lights along the roof edge
    const cols = ['#ffd84a', '#ff5a6e', '#6fd0ff', '#8dff9a'];
    for (let x = s.x + 8, i = 0; x < s.x + s.w - 4; x += 16, i++) {
      const on = 0.5 + 0.5 * Math.sin(elapsed * 5 + i * 1.3);
      ctx.save();
      ctx.shadowColor = cols[i % 4];
      ctx.shadowBlur = 6 * on;
      ctx.globalAlpha = 0.6 + 0.4 * on;
      ctx.fillStyle = cols[i % 4];
      ctx.beginPath();
      ctx.arc(x, s.y + s.h - 5, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Snow-capped tree stump that the mistletoe sits on.
  function drawStump(s) {
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.fillStyle = '#4e341d';
    for (let x = s.x + 10; x < s.x + s.w - 4; x += 16) ctx.fillRect(x, s.y + 8, 3, s.h - 8);
    // Cut top with growth rings
    ctx.fillStyle = '#c99a64';
    ctx.beginPath();
    ctx.ellipse(s.x + s.w / 2, s.y, s.w / 2 + 3, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9a6f3e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(s.x + s.w / 2, s.y, s.w / 3, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(s.x + s.w / 2, s.y, s.w / 6, 2.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Snow drifted against the base
    ctx.fillStyle = '#f6faff';
    ctx.beginPath();
    ctx.ellipse(s.x + 6, s.y + s.h, 16, 7, 0, Math.PI, Math.PI * 2);
    ctx.ellipse(s.x + s.w - 6, s.y + s.h, 18, 8, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  }

  // Level 3 target: a sprig of mistletoe tied with a red ribbon, berries and all.
  function drawMistletoe() {
    const cx = TARGET.x + TARGET.w / 2;
    const base = TARGET.y + TARGET.h;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3);
    ctx.save();
    ctx.shadowColor = 'rgba(160,255,170,0.95)';
    ctx.shadowBlur = 12 + 8 * pulse;
    // Stems crossing at the ribbon
    ctx.strokeStyle = '#5c7a2e';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 3, base - 6);
    ctx.lineTo(cx - 14, base - 22);
    ctx.moveTo(cx + 3, base - 6);
    ctx.lineTo(cx + 14, base - 22);
    ctx.moveTo(cx, base - 6);
    ctx.lineTo(cx, base - 30);
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Pairs of oval leaves
    const leaf = (lx, ly, ang, len) => {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = '#3f9b4a';
      ctx.beginPath();
      ctx.ellipse(len / 2, 0, len / 2, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2a6e34';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(1, 0);
      ctx.lineTo(len - 2, 0);
      ctx.stroke();
      ctx.restore();
    };
    leaf(cx - 14, base - 22, -2.7, 13);
    leaf(cx - 14, base - 22, -1.9, 13);
    leaf(cx + 14, base - 22, -0.45, 13);
    leaf(cx + 14, base - 22, -1.25, 13);
    leaf(cx, base - 30, -2.3, 12);
    leaf(cx, base - 30, -0.85, 12);
    leaf(cx - 7, base - 14, -3.0, 11);
    leaf(cx + 7, base - 14, -0.15, 11);
    // White berries (they glint)
    ctx.fillStyle = '#fbfbf2';
    for (const [bx, by] of [[cx - 3, base - 20], [cx + 3, base - 19], [cx, base - 24]]) {
      ctx.beginPath();
      ctx.arc(bx, by, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(255,255,255,${0.6 + 0.4 * pulse})`;
    ctx.fillRect(cx - 4, base - 21, 1.5, 1.5);
    // Red ribbon bow
    ctx.fillStyle = '#d6263b';
    ctx.beginPath();
    ctx.moveTo(cx, base - 7);
    ctx.lineTo(cx - 8, base - 12);
    ctx.lineTo(cx - 8, base - 2);
    ctx.closePath();
    ctx.moveTo(cx, base - 7);
    ctx.lineTo(cx + 8, base - 12);
    ctx.lineTo(cx + 8, base - 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9d1626';
    ctx.beginPath();
    ctx.arc(cx, base - 7, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Level 2 target: a flat-style pug (cream body, brown mask with a Y-shaped
  // muzzle, dark floppy ears, tan far legs and shading, curled tail).
  // Shapes are laid out in reference-image units (about 600 x 570) and scaled
  // down onto the plinth. The pug faces left.
  function pugBlob(pts) {
    // Closed smooth curve through the points (Catmull-Rom -> Bezier).
    const n = pts.length;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      ctx.bezierCurveTo(
        p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
        p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
        p2[0], p2[1]
      );
    }
    ctx.closePath();
  }

  function drawPug() {
    const cx = TARGET.x + 20;
    const base = TARGET.y + TARGET.h;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3);
    const wag = Math.sin(elapsed * 6) * 0.12;
    const CREAM = '#f4dcbc', TAN = '#d0ae85', BROWN = '#685144', DARK = '#3a2a22';
    const S = 0.07;
    ctx.save();
    ctx.translate(cx, base);
    ctx.scale(S, S);
    ctx.translate(-536, -822);
    ctx.shadowColor = 'rgba(255,200,90,0.9)';
    ctx.shadowBlur = 12 + 8 * pulse;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Far legs (tan).
    ctx.fillStyle = TAN;
    pugBlob([[350, 650], [437, 716], [430, 760], [405, 792], [370, 798], [350, 785], [362, 755], [362, 715]]);
    ctx.fill();
    pugBlob([[645, 712], [708, 682], [722, 706], [708, 750], [690, 775], [650, 780], [633, 764], [648, 738]]);
    ctx.fill();

    // Curled tail (wags a little).
    ctx.save();
    ctx.translate(800, 530);
    ctx.rotate(wag);
    ctx.translate(-800, -530);
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.arc(782, 472, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = TAN;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(768, 478, 22, Math.PI * 0.9, Math.PI * 2.4);
    ctx.stroke();
    ctx.restore();

    // Body and near legs (cream).
    ctx.fillStyle = CREAM;
    pugBlob([
      [326, 540], [350, 650], [437, 716], [505, 728], [504, 770], [488, 795], [492, 815], [530, 822],
      [565, 805], [585, 727], [645, 712], [708, 682], [740, 725], [752, 750], [742, 785], [760, 799],
      [795, 797], [818, 770], [823, 700], [814, 655], [816, 590], [803, 535], [780, 480], [720, 465],
      [650, 462], [620, 500], [560, 545]
    ]);
    ctx.fill();

    // Tan collar shading under the head and down the shoulder.
    ctx.fillStyle = TAN;
    pugBlob([
      [326, 538], [380, 570], [460, 590], [545, 572], [605, 525], [627, 455], [650, 465],
      [662, 505], [656, 545], [647, 550], [646, 515], [634, 472], [610, 530], [555, 575], [460, 594], [380, 578]
    ]);
    ctx.fill();

    // Head.
    ctx.fillStyle = CREAM;
    pugBlob([
      [360, 268], [450, 250], [547, 270], [590, 330], [627, 410], [627, 470], [600, 525],
      [545, 558], [460, 572], [390, 548], [326, 540], [285, 480], [282, 420], [310, 360], [335, 300]
    ]);
    ctx.fill();

    // Ears (dark brown).
    ctx.fillStyle = BROWN;
    pugBlob([[355, 270], [320, 275], [262, 300], [237, 320], [240, 350], [262, 410], [272, 414], [292, 398], [320, 355], [335, 305]]);
    ctx.fill();
    pugBlob([[550, 270], [575, 263], [605, 278], [665, 303], [672, 325], [665, 352], [645, 410], [636, 413], [612, 395], [590, 352], [572, 300]]);
    ctx.fill();

    // Brows (tan).
    ctx.strokeStyle = TAN;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(366, 325);
    ctx.quadraticCurveTo(395, 305, 425, 320);
    ctx.quadraticCurveTo(442, 338, 437, 372);
    ctx.moveTo(540, 325);
    ctx.quadraticCurveTo(500, 312, 480, 332);
    ctx.quadraticCurveTo(465, 348, 468, 372);
    ctx.stroke();

    // Mask (brown).
    ctx.fillStyle = BROWN;
    pugBlob([
      [372, 357], [335, 375], [314, 410], [330, 450], [348, 460], [338, 490], [340, 520], [372, 538],
      [400, 536], [450, 552], [512, 538], [545, 538], [568, 512], [568, 480], [556, 458], [585, 440],
      [591, 400], [565, 365], [528, 355], [505, 368], [502, 405], [480, 396], [450, 391], [420, 396],
      [402, 405], [402, 372], [390, 357]
    ]);
    ctx.fill();

    // Eyes, nose and Y-shaped muzzle (dark).
    ctx.fillStyle = DARK;
    ctx.beginPath();
    ctx.arc(355, 407, 21, 0, Math.PI * 2);
    ctx.arc(549, 408, 21, 0, Math.PI * 2);
    ctx.fill();
    pugBlob([[420, 416], [440, 404], [475, 406], [487, 420], [470, 438], [446, 452], [432, 440]]);
    ctx.fill();
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(446, 448);
    ctx.lineTo(444, 472);
    ctx.quadraticCurveTo(418, 490, 392, 524);
    ctx.moveTo(462, 466);
    ctx.quadraticCurveTo(488, 486, 514, 524);
    ctx.stroke();

    // Gold crown, perched on top of the head between the ears.
    ctx.save();
    ctx.translate(455, 266);
    ctx.rotate(-0.07);
    ctx.translate(-455, -266);
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#f5c518';
    ctx.strokeStyle = '#b8860b';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(380, 270);
    ctx.lineTo(372, 175);
    ctx.lineTo(417, 218);
    ctx.lineTo(455, 155);
    ctx.lineTo(493, 218);
    ctx.lineTo(538, 175);
    ctx.lineTo(530, 270);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Darker band along the base.
    ctx.fillStyle = '#d9a40f';
    ctx.fillRect(380, 238, 150, 32);
    ctx.strokeRect(380, 238, 150, 32);
    // Tips and a ruby on the band.
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.moveTo(385, 172);
    ctx.arc(372, 172, 13, 0, Math.PI * 2);
    ctx.moveTo(469, 152);
    ctx.arc(455, 152, 14, 0, Math.PI * 2);
    ctx.moveTo(551, 172);
    ctx.arc(538, 172, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d6263b';
    ctx.beginPath();
    ctx.arc(455, 254, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  // The active level's target.
  function drawTarget() {
    if (LEVEL.target === 'mistletoe') drawMistletoe();
    else if (LEVEL.target === 'pug') drawPug();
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

  // Level 2 guard: a Buckingham Palace Foot Guard. Scarlet tunic, white
  // crossbelts, dark trousers, tall black bearskin with a white plume, and a
  // rifle held at his side. Same footprint as the standard guard.
  function drawPalaceGuard(g, sw) {
    ctx.save();
    ctx.translate(g.cx, FLOOR_Y);
    ctx.scale(g.dir, 1);
    // Trousers and black boots
    ctx.fillStyle = '#232a3d';
    ctx.fillRect(-6 + sw, -24, 5, 21);
    ctx.fillRect(1 - sw, -24, 5, 21);
    ctx.fillStyle = '#0b0b0d';
    ctx.fillRect(-7 + sw, -4, 7, 4);
    ctx.fillRect(1 - sw, -4, 8, 4);
    // Scarlet tunic
    ctx.fillStyle = LEVEL.guardShirt;
    ctx.fillRect(-9, -50, 18, 28);
    // White crossbelts
    ctx.strokeStyle = '#f2efe6';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-8, -49);
    ctx.lineTo(8, -27);
    ctx.moveTo(8, -49);
    ctx.lineTo(-8, -27);
    ctx.stroke();
    // Black belt with gold buckle
    ctx.fillStyle = '#111';
    ctx.fillRect(-9, -26, 18, 3);
    ctx.fillStyle = '#e0b52a';
    ctx.fillRect(-2, -26, 4, 3);
    // Gold buttons down the front, and white collar
    ctx.beginPath();
    ctx.arc(0, -46, 1, 0, Math.PI * 2);
    ctx.arc(0, -41, 1, 0, Math.PI * 2);
    ctx.arc(0, -36, 1, 0, Math.PI * 2);
    ctx.fill();
    // Rifle held upright at the front (steel barrel, wooden stock)
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(13, -34, 4, 16);
    ctx.fillStyle = '#2b2f36';
    ctx.fillRect(14, -66, 2, 33);
    ctx.fillStyle = '#b9bec7';
    ctx.fillRect(14.5, -71, 1, 6);
    // Arm and white glove gripping the rifle
    ctx.fillStyle = LEVEL.guardShirt;
    ctx.fillRect(5, -47, 9, 5);
    ctx.fillStyle = '#f2efe6';
    ctx.fillRect(12, -48, 5, 6);
    // Head
    ctx.fillStyle = '#e0b08a';
    ctx.beginPath();
    ctx.arc(0, -57, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15171c';
    ctx.fillRect(3, -58, 2, 2); // eye
    // Chin strap
    ctx.strokeStyle = '#c9a227';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-6, -62);
    ctx.lineTo(-5, -53);
    ctx.lineTo(5, -52);
    ctx.stroke();
    // Tall black bearskin hat
    ctx.fillStyle = '#17171b';
    ctx.beginPath();
    ctx.moveTo(-9, -61);
    ctx.quadraticCurveTo(-12, -72, -8, -83);
    ctx.quadraticCurveTo(0, -88, 8, -83);
    ctx.quadraticCurveTo(12, -72, 9, -61);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#34343c'; // fur highlights
    ctx.fillRect(-5, -80, 2, 12);
    ctx.fillRect(1, -82, 2, 14);
    ctx.fillRect(6, -78, 1.5, 10);
    // White plume on the side of the hat
    ctx.fillStyle = '#f7f5ee';
    ctx.fillRect(-9, -76, 4, 9);
    ctx.restore();

    if (g.seen) {
      ctx.fillStyle = '#ff3b3b';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', g.cx, FLOOR_Y - 96);
    }
  }

  function drawGuard(g) {
    const sw = g.pause <= 0 ? Math.sin(g.t * 9) * 4 : 0;
    if (LEVEL.target === 'pug') return drawPalaceGuard(g, sw);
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

  // ---- Cutscene: after Level 1 --------------------------------------------
  // A short non-interactive cutaway: the spy pockets the jewel, gets a phone call
  // from his chief ("steal the royal pug in London"), boards a plane, and flies to
  // London. Enter / Space / Esc skips it. Everything is drawn with canvas shapes
  // and driven by one timer (cutT), so there are no extra assets to load.
  const CUT_TITLE = 2.0; // "JEWEL SECURED" card
  const CUT_A = 14.0; // street: jewel + phone call
  const CUT_B = 7.0; // airport: boarding the plane
  const CUT_C = 5.5; // flight to London + title card
  let cutKind = 'london'; // which cutscene is playing: 'london' (after L1) or 'santa' (after L2)
  const BAR = 40; // letterbox bar height
  let cutT = 0;

  const lerp = (a, b, t) => a + (b - a) * t;
  const prog = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
  const smooth = (t) => t * t * (3 - 2 * t);

  function startCutscene() {
    state = 'cutscene';
    cutKind = typeof LEVEL.cutscene === 'string' ? LEVEL.cutscene : 'london';
    cutT = 0;
    overlay.hidden = true;
  }

  // Finish (or skip) the cutscene and begin the next level.
  function endCutscene() {
    nextLevel();
  }

  function cutTotal() {
    return CUT_TITLE + CUTS[cutKind].scenes.reduce((n, sc) => n + sc.len, 0);
  }

  function updateCutscene(dt) {
    cutT += dt;
    if (cutT >= cutTotal()) endCutscene();
  }

  // Dialogue for the phone call (times are seconds into the street scene).
  const CUT_DIALOG = [
    { who: 'CHIEF', t0: 5.9, t1: 8.4, lines: ['Agent King. Splendid work', 'with the jewel.'] },
    { who: 'CHIEF', t0: 8.4, t1: 11.4, lines: ['Your next mission: steal', 'the royal pug in London.'] },
    { who: 'KING', t0: 11.4, t1: 14.0, lines: ['A pug?', '...Consider it done.'] },
  ];

  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Speech bubble with a typewriter effect: `shown` is how many characters to reveal.
  function drawBubble(cx, cy, lines, label, labelColor, shown, tipX, tipY) {
    ctx.save();
    ctx.font = 'bold 19px monospace';
    const lh = 26;
    let tw = 0;
    for (const l of lines) tw = Math.max(tw, ctx.measureText(l).width);
    const w = tw + 40;
    const h = lines.length * lh + 44;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const bx = clamp(tipX, x + 26, x + w - 26);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#15171c';
    ctx.fillStyle = '#f6f1e3';
    // Tail first, then the box over its base so the join is clean.
    ctx.beginPath();
    ctx.moveTo(bx - 11, y + h - 2);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(bx + 11, y + h - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    roundRectPath(x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f6f1e3';
    ctx.fillRect(bx - 9, y + h - 3, 18, 5);
    ctx.textAlign = 'left';
    ctx.fillStyle = labelColor;
    ctx.font = 'bold 12px monospace';
    ctx.fillText(label, x + 20, y + 22);
    ctx.fillStyle = '#15171c';
    ctx.font = 'bold 19px monospace';
    let left = shown;
    lines.forEach((l, i) => {
      ctx.fillText(l.slice(0, Math.max(0, left)), x + 20, y + 30 + (i + 1) * lh - 6);
      left -= l.length;
    });
    ctx.restore();
  }

  // Small version of the jewel, centred on (x, y).
  function drawMiniGem(x, y, s, glow) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.shadowColor = 'rgba(255,90,180,0.95)';
    ctx.shadowBlur = 16 * glow;
    ctx.fillStyle = '#ff4fa3';
    ctx.beginPath();
    ctx.moveTo(-12, -16);
    ctx.lineTo(12, -16);
    ctx.lineTo(24, -4);
    ctx.lineTo(0, 16);
    ctx.lineTo(-24, -4);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffc2e2';
    ctx.beginPath();
    ctx.moveTo(-12, -16);
    ctx.lineTo(12, -16);
    ctx.lineTo(0, -4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c2246f';
    ctx.beginPath();
    ctx.moveTo(-24, -4);
    ctx.lineTo(0, -4);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e0408f';
    ctx.beginPath();
    ctx.moveTo(24, -4);
    ctx.lineTo(0, -4);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // A two-segment arm: jacket-coloured sleeve with a hand at the end.
  function cutLimb(pts) {
    ctx.save();
    ctx.strokeStyle = '#1b1d24';
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    const h = pts[pts.length - 1];
    ctx.fillStyle = '#e0b08a';
    ctx.beginPath();
    ctx.arc(h[0], h[1], 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCutPhone(x, y, w, h, lit) {
    ctx.save();
    ctx.fillStyle = '#20232c';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#5c6478';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x, y, w, h);
    if (lit) {
      ctx.shadowColor = 'rgba(150,215,255,0.95)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#9bd4ff';
      ctx.fillRect(x + 0.8, y + 1, w - 1.6, h * 0.45);
    }
    ctx.restore();
  }

  // The spy for cutscenes: same look as in the game, scaled up, with arm poses.
  //   o.x, o.y (feet), o.s (scale), o.f (facing 1 / -1), o.step (walk phase, 0 = standing)
  //   o.armF: 'down' | 'jewel' | 'chest' | 'ring' | 'phone' | 'wave'
  //   o.armB: 'down' | 'case'      o.gem: [x, y, scale] | null      o.a: animation time
  function drawCutSpy(o) {
    const sw = o.step ? Math.sin(o.step) * 6 : 0;
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.s * o.f, o.s);
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;

    // Trousers and shoes
    ctx.fillStyle = '#16161c';
    ctx.fillRect(-7 + sw * 0.6, -22, 6, 22);
    ctx.fillRect(1 - sw * 0.6, -22, 6, 22);
    ctx.fillStyle = '#0b0b0d';
    ctx.fillRect(-8 + sw * 0.6, -3, 9, 3);
    ctx.fillRect(0 - sw * 0.6, -3, 9, 3);

    // Back arm (with a briefcase when travelling)
    if (o.armB === 'case') {
      const cx = -11 - sw * 0.3;
      cutLimb([[-9, -43], [cx, -33], [cx, -22]]);
      ctx.strokeStyle = '#2a1c10';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 3, -21);
      ctx.lineTo(cx - 3, -24);
      ctx.lineTo(cx + 3, -24);
      ctx.lineTo(cx + 3, -21);
      ctx.stroke();
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(cx - 8, -21, 16, 11);
      ctx.fillStyle = '#4a321c';
      ctx.fillRect(cx - 8, -17, 16, 1.5);
      ctx.fillStyle = '#d4a017';
      ctx.fillRect(cx - 1.5, -18, 3, 2.5);
    } else {
      cutLimb([[-9, -43], [-11 - sw * 0.8, -33], [-12 - sw * 0.8, -22]]);
    }

    // Jacket, shirt, lapels
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(-10, -46, 20, 26);
    ctx.fillStyle = '#f4f4f0';
    ctx.beginPath();
    ctx.moveTo(-3, -46);
    ctx.lineTo(3, -46);
    ctx.lineTo(0, -30);
    ctx.closePath();
    ctx.fill();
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
    let phone = null;
    const fx = o.step ? sw * 0.8 : 0;
    const shake = o.armF === 'ring' ? Math.sin((o.a || 0) * 55) * 0.9 : 0;
    switch (o.armF) {
      case 'jewel':
        cutLimb([[9, -43], [19, -36], [26, -46]]);
        break;
      case 'chest':
        cutLimb([[9, -43], [15, -34], [9, -37]]);
        break;
      case 'ring':
        cutLimb([[9, -43], [16, -35], [20 + shake, -40]]);
        phone = [18 + shake, -49, 5, 9, true];
        break;
      case 'phone':
        cutLimb([[9, -43], [16, -36], [3, -51]]);
        phone = [0.5, -61, 4.5, 11, false];
        break;
      case 'wave': {
        const wv = Math.sin((o.a || 0) * 9) * 4;
        cutLimb([[9, -43], [18, -47], [21 + wv, -61]]);
        break;
      }
      default:
        cutLimb([[9 + fx, -43], [10 + fx, -33], [10 + fx, -22]]);
    }

    // Neck, head, slicked hair, eye
    ctx.fillStyle = '#e0b08a';
    ctx.fillRect(-3, -50, 6, 4);
    ctx.beginPath();
    ctx.arc(0, -57, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c0c0e';
    ctx.beginPath();
    ctx.arc(0, -58, 8.5, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-8.5, -58, 17, 2);
    ctx.fillRect(3, -58, 2, 2);

    if (phone) drawCutPhone(phone[0], phone[1], phone[2], phone[3], phone[4]);
    if (o.gem) {
      drawMiniGem(o.gem[0], o.gem[1], o.gem[2], 1);
      if (o.gem[2] > 0.3) {
        const tw = 0.5 + 0.5 * Math.sin((o.a || 0) * 9);
        const sx = o.gem[0] + 9;
        const sy = o.gem[1] - 8;
        const arm = 2 + 4 * tw;
        ctx.strokeStyle = `rgba(255,255,255,${0.5 + 0.5 * tw})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx - arm, sy);
        ctx.lineTo(sx + arm, sy);
        ctx.moveTo(sx, sy - arm);
        ctx.lineTo(sx, sy + arm);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Polaroid of the target that pops up during the call. k = 0..1 pop-in.
  function drawPugPolaroid(cx, cy, k) {
    if (k <= 0) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(0.1 + (1 - k) * 0.6);
    ctx.scale(k, k);
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#f4efe2';
    ctx.fillRect(-64, -80, 128, 156);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1c2746';
    ctx.fillRect(-56, -72, 112, 108);
    // Pug face
    const BROWN = '#685144', CREAM = '#f4dcbc', DARK = '#3a2a22';
    ctx.fillStyle = BROWN;
    ctx.beginPath();
    ctx.ellipse(-28, -26, 9, 16, 0.35, 0, Math.PI * 2);
    ctx.ellipse(28, -26, 9, 16, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.arc(0, -14, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = BROWN;
    ctx.beginPath();
    ctx.ellipse(0, -5, 18, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = DARK;
    ctx.beginPath();
    ctx.arc(-9, -10, 3.6, 0, Math.PI * 2);
    ctx.arc(9, -10, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -2, 6.5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(0, 6);
    ctx.quadraticCurveTo(-5, 10, -9, 13);
    ctx.moveTo(0, 6);
    ctx.quadraticCurveTo(5, 10, 9, 13);
    ctx.stroke();
    // Gold crown
    ctx.fillStyle = '#f5c518';
    ctx.strokeStyle = '#b8860b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-12, -37);
    ctx.lineTo(-13, -50);
    ctx.lineTo(-6, -44);
    ctx.lineTo(0, -53);
    ctx.lineTo(6, -44);
    ctx.lineTo(13, -50);
    ctx.lineTo(12, -37);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Caption and stamp
    ctx.fillStyle = '#15171c';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ROYAL PUG', 0, 60);
    ctx.save();
    ctx.translate(0, 14);
    ctx.rotate(-0.28);
    ctx.strokeStyle = '#d8232e';
    ctx.fillStyle = '#d8232e';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-36, -11, 72, 22);
    ctx.font = 'bold 15px monospace';
    ctx.fillText('TARGET', 0, 5);
    ctx.restore();
    ctx.restore();
  }

  // ---- Scene A: the street, the jewel, the phone call ----
  function drawCutStreet(a) {
    const GY = 450;
    const sky = ctx.createLinearGradient(0, 0, 0, GY);
    sky.addColorStop(0, '#04070f');
    sky.addColorStop(1, '#1a2442');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 50; i++) {
      ctx.globalAlpha = 0.3 + 0.4 * Math.abs(Math.sin(a * 1.4 + i));
      ctx.fillRect((i * 173) % W, (i * 97) % 240, 2, 2);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#f3eedb';
    ctx.beginPath();
    ctx.arc(830, 95, 28, 0, Math.PI * 2);
    ctx.fill();

    // Skyline with lit windows.
    const BLD = [[0, 90, 170], [95, 70, 230], [170, 110, 150], [285, 60, 260], [350, 90, 190],
      [445, 120, 140], [570, 70, 240], [645, 100, 175], [750, 80, 215], [835, 125, 160]];
    BLD.forEach(([x, w, h], i) => {
      ctx.fillStyle = i % 2 ? '#0a0f1d' : '#0d1424';
      ctx.fillRect(x, 400 - h, w, h);
      ctx.fillStyle = 'rgba(255,208,110,0.75)';
      for (let wy = 400 - h + 14; wy < 384; wy += 22) {
        for (let wx = x + 10; wx < x + w - 12; wx += 18) {
          if ((wx * 7 + wy * 3 + i * 11) % 5 < 2) ctx.fillRect(wx, wy, 8, 11);
        }
      }
    });

    // Pavement and road.
    ctx.fillStyle = '#232a3c';
    ctx.fillRect(0, 400, W, H - 400);
    ctx.fillStyle = '#2e3650';
    ctx.fillRect(0, 400, W, 6);
    ctx.fillStyle = '#161a26';
    ctx.fillRect(0, GY + 28, W, H - GY - 28);
    ctx.fillStyle = '#6b5d2a';
    for (let x = 20; x < W; x += 90) ctx.fillRect(x, GY + 52, 46, 4);

    // Manhole the spy climbed out of, with steam.
    ctx.fillStyle = '#10131c';
    ctx.strokeStyle = '#3b4358';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(130, GY + 10, 36, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const ph = (a * 0.5 + k * 0.25) % 1;
      ctx.fillStyle = `rgba(190,200,220,${0.16 * (1 - ph)})`;
      ctx.beginPath();
      ctx.arc(130 + Math.sin(ph * 6 + k) * 8, GY + 4 - ph * 70, 8 + ph * 14, 0, Math.PI * 2);
      ctx.fill();
    }

    // Street lamp with a glow.
    ctx.fillStyle = '#2b3144';
    ctx.fillRect(738, 210, 5, GY - 210 + 8);
    ctx.fillRect(698, 206, 44, 5);
    ctx.fillRect(688, 208, 26, 8);
    const glow = ctx.createRadialGradient(701, 220, 4, 701, 220, 200);
    glow.addColorStop(0, 'rgba(255,225,150,0.38)');
    glow.addColorStop(1, 'rgba(255,225,150,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(480, 20, 440, 460);
    ctx.fillStyle = 'rgba(255,225,150,0.07)';
    ctx.beginPath();
    ctx.moveTo(692, 216);
    ctx.lineTo(610, GY + 30);
    ctx.lineTo(790, GY + 30);
    ctx.closePath();
    ctx.fill();

    // The spy.
    const S = 2;
    const x = lerp(-70, 330, smooth(prog(a, 0, 2.0)));
    const o = { x, y: GY, s: S, f: 1, step: 0, armF: 'down', armB: 'down', gem: null, a };
    if (a < 2.0) o.step = a * 12;
    if (a >= 2.0 && a < 3.4) {
      o.armF = 'jewel';
      o.gem = [27, -54, 0.45];
    } else if (a >= 3.4 && a < 4.0) {
      const k = prog(a, 3.4, 4.0);
      o.armF = 'chest';
      o.gem = [lerp(27, 10, k), lerp(-54, -38, k), lerp(0.45, 0.05, k)];
    } else if (a >= 4.4 && a < 5.6) {
      o.armF = 'ring';
    } else if (a >= 5.6 && a < 13.4) {
      o.armF = 'phone';
    }
    drawCutSpy(o);

    // Ringing: sound waves and text.
    if (a >= 4.4 && a < 5.6) {
      const px = x + 38;
      const py = GY - 88;
      ctx.strokeStyle = '#ffd34a';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const r = 16 + ((a * 45 + i * 16) % 48);
        ctx.globalAlpha = 1 - (r - 16) / 48;
        ctx.beginPath();
        ctx.arc(px, py, r, -2.3, -0.8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, py, r, 0.8, 2.3);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffd34a';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('RING! RING!', px + 40, py - 40 + Math.sin(a * 30) * 3);
    }

    // Dialogue bubbles and the target photo.
    for (const d of CUT_DIALOG) {
      if (a < d.t0 || a >= d.t1) continue;
      const total = d.lines.join('').length;
      const shown = Math.floor((a - d.t0) * 30);
      if (d.who === 'CHIEF') {
        drawBubble(500, 150, d.lines, 'CHIEF (ON THE PHONE)', '#c4161c', Math.min(shown, total), 346, 300);
      } else {
        drawBubble(330, 175, d.lines, 'AGENT KING', '#1d4f9a', Math.min(shown, total), 334, 304);
      }
    }
    const pk = smooth(prog(a, 8.9, 9.5));
    const pout = a > 11.4 ? 1 - smooth(prog(a, 11.4, 11.9)) : 1;
    drawPugPolaroid(800, 250, pk * pout);
  }

  // ---- Scene B: the airport and the plane ----
  // Side-on airliner, nose at the local origin pointing right. gear: draw the
  // landing gear. t: time for the blinking tail beacon.
  function drawCutPlane(gear, t) {
    const body = () => {
      ctx.beginPath();
      ctx.moveTo(-860, -48);
      ctx.bezierCurveTo(-600, -82, -300, -88, -190, -86);
      ctx.bezierCurveTo(-90, -84, -20, -58, 0, -8);
      ctx.bezierCurveTo(4, 12, -14, 52, -100, 78);
      ctx.bezierCurveTo(-180, 88, -300, 88, -400, 85);
      ctx.bezierCurveTo(-620, 80, -780, 50, -860, 28);
      ctx.closePath();
    };
    if (gear) {
      ctx.fillStyle = '#8a92a6';
      ctx.fillRect(-92, 78, 5, 58);
      ctx.fillRect(-643, 100, 7, 40);
      ctx.fillStyle = '#14161c';
      ctx.beginPath();
      ctx.arc(-89, 141, 14, 0, Math.PI * 2);
      ctx.arc(-640, 141, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6d768b';
      ctx.beginPath();
      ctx.arc(-89, 141, 5, 0, Math.PI * 2);
      ctx.arc(-640, 141, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tail fin, red with a gold crown.
    ctx.fillStyle = '#c4161c';
    ctx.beginPath();
    ctx.moveTo(-850, -45);
    ctx.lineTo(-715, -75);
    ctx.lineTo(-742, -250);
    ctx.lineTo(-832, -250);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f5c518';
    ctx.beginPath();
    ctx.moveTo(-808, -150);
    ctx.lineTo(-812, -182);
    ctx.lineTo(-794, -168);
    ctx.lineTo(-778, -190);
    ctx.lineTo(-762, -168);
    ctx.lineTo(-746, -182);
    ctx.lineTo(-750, -150);
    ctx.closePath();
    ctx.fill();
    // Tailplane
    ctx.fillStyle = '#aab3c6';
    ctx.beginPath();
    ctx.moveTo(-840, -20);
    ctx.lineTo(-700, -30);
    ctx.lineTo(-780, 22);
    ctx.lineTo(-858, 20);
    ctx.closePath();
    ctx.fill();

    // Fuselage
    const g = ctx.createLinearGradient(0, -90, 0, 90);
    g.addColorStop(0, '#f8fafd');
    g.addColorStop(0.55, '#dfe4ee');
    g.addColorStop(1, '#a5afc3');
    ctx.fillStyle = g;
    body();
    ctx.fill();
    ctx.save();
    body();
    ctx.clip();
    ctx.fillStyle = '#25408f';
    ctx.fillRect(-880, 22, 900, 18);
    ctx.fillStyle = '#c4161c';
    ctx.fillRect(-880, 40, 900, 3);
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,50,80,0.55)';
    ctx.lineWidth = 2;
    body();
    ctx.stroke();

    // Wing and engine
    ctx.fillStyle = '#b6bfd1';
    ctx.beginPath();
    ctx.moveTo(-380, 45);
    ctx.lineTo(-580, 45);
    ctx.lineTo(-770, 128);
    ctx.lineTo(-700, 130);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#7c869c';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#8c96ab';
    ctx.fillRect(-540, 62, 32, 22);
    ctx.fillStyle = '#9aa4b8';
    ctx.beginPath();
    ctx.ellipse(-520, 96, 62, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#343a4b';
    ctx.beginPath();
    ctx.ellipse(-460, 96, 9, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c4161c';
    ctx.fillRect(-575, 90, 26, 5);

    // Passenger windows (skipping the door)
    ctx.fillStyle = '#f6dc8a';
    for (let wx = -170; wx > -800; wx -= 48) {
      if (wx < -150 && wx > -300) continue;
      roundRectPath(wx - 10, -48, 20, 26, 7);
      ctx.fill();
    }
    // Door
    ctx.fillStyle = '#cfd6e4';
    roundRectPath(-266, -54, 78, 108, 10);
    ctx.fill();
    ctx.fillStyle = '#2a2416';
    roundRectPath(-260, -48, 66, 98, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,210,120,0.32)';
    roundRectPath(-260, -48, 66, 98, 8);
    ctx.fill();
    // Cockpit windscreen
    ctx.fillStyle = '#1f3a63';
    ctx.beginPath();
    ctx.moveTo(-114, -52);
    ctx.lineTo(-44, -52);
    ctx.lineTo(-22, -28);
    ctx.lineTo(-114, -28);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-80, -50);
    ctx.lineTo(-80, -30);
    ctx.stroke();
    // Livery text
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('SPY AIR  FLIGHT 007', -690, 36);
    // Tail beacon
    if (Math.sin(t * 6) > 0.6) {
      ctx.save();
      ctx.shadowColor = '#ff2b2b';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ff5a5a';
      ctx.beginPath();
      ctx.arc(-787, -254, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const B_GY = 455; // ground line in the airport scene
  const B_STAIR = { x0: 500, y0: B_GY, x1: 668, y1: B_GY - 105 };

  function drawCutAirport(b) {
    const GY = B_GY;
    const sky = ctx.createLinearGradient(0, 0, 0, GY);
    sky.addColorStop(0, '#040812');
    sky.addColorStop(1, '#18213d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 40; i++) {
      ctx.globalAlpha = 0.3 + 0.4 * Math.abs(Math.sin(b * 1.3 + i));
      ctx.fillRect((i * 211) % W, (i * 53) % 200, 2, 2);
    }
    ctx.globalAlpha = 1;

    // Terminal buildings and the control tower in the distance.
    ctx.fillStyle = '#0b1122';
    ctx.fillRect(0, GY - 48, W, 48);
    ctx.fillStyle = 'rgba(255,210,120,0.7)';
    for (let x = 10; x < W; x += 26) ctx.fillRect(x, GY - 36, 10, 6);
    ctx.fillStyle = '#0d1426';
    ctx.fillRect(36, 130, 12, GY - 130);
    ctx.fillRect(18, 100, 48, 30);
    ctx.fillStyle = '#4a7fc4';
    ctx.fillRect(22, 106, 40, 14);
    ctx.fillStyle = Math.sin(b * 5) > 0 ? '#ff5a5a' : '#5a1f1f';
    ctx.fillRect(40, 92, 4, 8);

    // Tarmac, taxi line, edge lights.
    ctx.fillStyle = '#252a37';
    ctx.fillRect(0, GY, W, H - GY);
    ctx.fillStyle = '#d9b83a';
    ctx.fillRect(0, GY + 26, W, 3);
    ctx.fillStyle = '#4aa3ff';
    for (let x = 30; x < W; x += 70) {
      ctx.beginPath();
      ctx.arc(x, GY + 8, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // The plane.
    ctx.save();
    ctx.translate(950, GY - 155);
    drawCutPlane(true, b);
    ctx.restore();

    // Gate sign.
    ctx.fillStyle = '#2b3144';
    ctx.fillRect(110, GY - 95, 5, 95);
    ctx.fillRect(250, GY - 95, 5, 95);
    ctx.fillStyle = '#0f1a33';
    ctx.fillRect(86, GY - 150, 194, 58);
    ctx.strokeStyle = '#e0b84a';
    ctx.lineWidth = 3;
    ctx.strokeRect(86, GY - 150, 194, 58);
    ctx.fillStyle = '#e0b84a';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('FLIGHT 007', 100, GY - 123);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('TO LONDON >>', 100, GY - 100);

    // Boarding stairs.
    const { x0, y0, x1, y1 } = B_STAIR;
    ctx.fillStyle = '#3d4560';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1, y0 - 12);
    ctx.lineTo(x0 + 6, y0);
    ctx.closePath();
    ctx.fill();
    const N = 8;
    for (let i = 0; i < N; i++) {
      const sx = lerp(x0, x1, i / N);
      const sy = lerp(y0, y1, (i + 1) / N);
      ctx.fillStyle = '#c9cfdc';
      ctx.fillRect(sx, sy, (x1 - x0) / N + 1, 4);
      ctx.fillStyle = '#5b6482';
      ctx.fillRect(sx, sy + 4, (x1 - x0) / N + 1, (y0 - y1) / N - 4);
    }
    ctx.fillStyle = '#e0b84a';
    ctx.fillRect(x1 - 2, y1 - 2, 38, 6);
    ctx.strokeStyle = '#e0b84a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - 72);
    ctx.lineTo(x1 + 30, y1 - 72);
    ctx.moveTo(x1 + 30, y1 - 72);
    ctx.lineTo(x1 + 30, y1);
    ctx.stroke();
    ctx.fillStyle = '#14161c';
    ctx.beginPath();
    ctx.arc(x0 + 60, y0 - 4, 10, 0, Math.PI * 2);
    ctx.arc(x1 - 6, y0 - 4, 10, 0, Math.PI * 2);
    ctx.fill();

    // The spy climbs on board with a briefcase.
    const S = 1.3;
    const o = { x: 0, y: GY, s: S, f: 1, step: 0, armF: 'down', armB: 'case', a: b };
    if (b < 2.0) {
      o.x = lerp(-50, x0, smooth(prog(b, 0, 2.0)));
      o.step = b * 13;
    } else if (b < 4.4) {
      const u = smooth(prog(b, 2.0, 4.4));
      o.x = lerp(x0, x1, u);
      o.y = lerp(y0, y1, u);
      o.step = b * 11;
    } else if (b < 5.5) {
      o.x = 676;
      o.y = y1;
      o.f = b < 4.7 ? 1 : -1;
      if (b >= 4.8) o.armF = 'wave';
    } else {
      const u = prog(b, 5.5, 6.4);
      o.x = lerp(676, 724, u);
      o.y = y1;
      o.step = b * 9;
      o.alpha = 1 - smooth(prog(b, 6.0, 6.5));
    }
    drawCutSpy(o);
  }

  // ---- Scene C: the flight to London ----
  function drawCutCloud(x, y, s, alpha) {
    ctx.fillStyle = `rgba(210,220,245,${alpha})`;
    // One puff per path so no stray connecting lines are filled between them.
    for (const [dx, dy, rx, ry] of [[0, 0, 70, 18], [-40, 6, 44, 14], [42, 7, 48, 14], [6, -12, 38, 16]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * s, y + dy * s, rx * s, ry * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCutFlight(c) {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#050a1c');
    sky.addColorStop(0.55, '#1d2b5c');
    sky.addColorStop(1, '#d98a63');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 60; i++) {
      ctx.globalAlpha = (0.3 + 0.4 * Math.abs(Math.sin(c * 1.2 + i))) * (1 - (i * 97 % 300) / 400);
      ctx.fillRect((i * 149) % W, (i * 97) % 300, 2, 2);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#f3eedb';
    ctx.beginPath();
    ctx.arc(120, 100, 24, 0, Math.PI * 2);
    ctx.fill();

    // Far clouds, then London rising on the horizon.
    const layers = [{ y: 170, sp: 70, al: 0.14, s: 0.8 }, { y: 360, sp: 200, al: 0.28, s: 1.2 }];
    const drawLayer = (L) => {
      for (let i = 0; i < 6; i++) {
        const x = ((((i * 260 - c * L.sp) % 1560) + 1560) % 1560) - 240;
        drawCutCloud(x, L.y + ((i * 37) % 46), L.s, L.al);
      }
    };
    drawLayer(layers[0]);

    const bx = lerp(1180, 640, smooth(prog(c, 0.8, 5.0)));
    ctx.fillStyle = '#0b1226';
    ctx.fillRect(bx - 520, 470, 1100, 70);
    // Parliament block, Big Ben, and a London Eye.
    ctx.fillRect(bx - 150, 440, 230, 40);
    for (let i = 0; i < 6; i++) ctx.fillRect(bx - 140 + i * 38, 428, 12, 14);
    ctx.fillRect(bx + 80, 300, 40, 180);
    ctx.beginPath();
    ctx.moveTo(bx + 76, 300);
    ctx.lineTo(bx + 100, 252);
    ctx.lineTo(bx + 124, 300);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f4e7b0';
    ctx.beginPath();
    ctx.arc(bx + 100, 324, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0b1226';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bx - 260, 408, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const an = (i / 12) * Math.PI * 2 + c * 0.1;
      ctx.moveTo(bx - 260, 408);
      ctx.lineTo(bx - 260 + Math.cos(an) * 62, 408 + Math.sin(an) * 62);
    }
    ctx.stroke();
    ctx.fillRect(bx - 266, 408, 12, 70);

    drawLayer(layers[1]);

    // The plane, gently bobbing and descending.
    ctx.save();
    ctx.translate(800, lerp(215, 245, smooth(prog(c, 0, 5.5))) + Math.sin(c * 2.4) * 4);
    ctx.rotate(0.01 + 0.035 * smooth(prog(c, 2.5, 5.5)) + Math.sin(c * 1.7) * 0.006);
    ctx.scale(0.55, 0.55);
    drawCutPlane(false, c);
    ctx.restore();
    // Speed streaks behind the plane.
    ctx.strokeStyle = 'rgba(230,236,255,0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const sx = ((((i * 190 - c * 900) % 1000) + 1000) % 1000);
      const sy = 120 + i * 62 + (i % 2) * 14;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 70, sy);
      ctx.stroke();
    }

    // Title card.
    const card = smooth(prog(c, 3.2, 4.1));
    if (card > 0) {
      ctx.fillStyle = `rgba(0,0,0,${0.62 * card})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = card;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0b84a';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('L E V E L   2', W / 2, 222);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 72px monospace';
      ctx.fillText('LONDON', W / 2, 296);
      ctx.fillStyle = '#e0b84a';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('MISSION: STEAL THE ROYAL PUG', W / 2, 340);
      ctx.globalAlpha = 1;
    }
  }

  // ---- Cutscene: after Level 2 (Santa's letter, then a snowmobile ride) -----
  const CUT_SA = 15.6; // London street: the letter arrives and is read
  const CUT_SB = 9.0; // snowmobile ride to the Winter Village + title card

  // A red envelope with a gold seal, centred on (0, 0). open: 0 closed .. 1 open.
  function drawEnvelope(x, y, sc, rot, open, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    ctx.globalAlpha = alpha;
    const w = 84, h = 56;
    const apexY = lerp(4, -h / 2 - 30, open);
    const flap = (fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.lineTo(0, apexY);
      ctx.lineTo(w / 2, -h / 2);
      ctx.closePath();
      ctx.fill();
    };
    if (open > 0.5) flap('#8a0d12');
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#c9252f';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#a31a24';
    ctx.beginPath();
    ctx.moveTo(-w / 2, h / 2);
    ctx.lineTo(0, 2);
    ctx.lineTo(w / 2, h / 2);
    ctx.lineTo(w / 2, h / 2 - 4);
    ctx.lineTo(0, -4);
    ctx.lineTo(-w / 2, h / 2 - 4);
    ctx.closePath();
    ctx.fill();
    if (open <= 0.5) {
      flap('#d6303b');
      ctx.fillStyle = '#e8b923';
      ctx.beginPath();
      ctx.arc(0, apexY - 2, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9a7410';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('S', 0, apexY + 2);
    }
    ctx.restore();
  }

  // The letter from Santa. k = pop-in scale, chars = typewriter progress.
  const SANTA_LINES = [
    'Dear Agent King,',
    'Ho ho ho! Someone has stolen the',
    'MISTLETOE from my Winter Village.',
    'Without it, Christmas is ruined!',
    'Please bring it back. Be quick, and',
    'mind the guards and the lasers.',
  ];
  function drawSantaLetter(cx, cy, k, chars, signK) {
    if (k <= 0) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.02 + (1 - k) * 0.25);
    ctx.scale(k, k);
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#f7eed6';
    ctx.fillRect(-270, -170, 540, 340);
    ctx.shadowBlur = 0;
    // Candy-cane border
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(-258, -158, 516, 316);
    ctx.setLineDash([14, 14]);
    ctx.strokeStyle = '#c9252f';
    ctx.strokeRect(-258, -158, 516, 316);
    ctx.setLineDash([]);
    // Santa hat icon + header
    ctx.fillStyle = '#c9252f';
    ctx.beginPath();
    ctx.moveTo(-14, -126);
    ctx.quadraticCurveTo(-8, -154, 16, -150);
    ctx.lineTo(18, -126);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-18, -128, 38, 8);
    ctx.beginPath();
    ctx.arc(17, -152, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b3212a';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FROM THE DESK OF SANTA CLAUS, NORTH POLE', 0, -104);
    // Typewriter body
    ctx.textAlign = 'left';
    ctx.fillStyle = '#2a1d16';
    ctx.font = 'italic bold 20px Georgia, "Times New Roman", serif';
    let left = chars;
    SANTA_LINES.forEach((l, i) => {
      ctx.fillText(l.slice(0, Math.max(0, left)), -226, -66 + i * 30);
      left -= l.length;
    });
    if (signK > 0) {
      ctx.globalAlpha = signK;
      ctx.fillStyle = '#c9252f';
      ctx.font = 'italic bold 26px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'right';
      ctx.fillText('Santa', 222, 134);
      ctx.fillStyle = '#e8b923';
      ctx.beginPath();
      ctx.arc(-214, 128, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9a7410';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('S', -214, 133);
    }
    ctx.restore();
  }

  // ---- Scene SA: a London street at night, the letter arrives ----
  function drawCutLetter(a) {
    const GY = 450;
    const sky = ctx.createLinearGradient(0, 0, 0, GY);
    sky.addColorStop(0, '#050914');
    sky.addColorStop(1, '#1b2548');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 50; i++) {
      ctx.globalAlpha = 0.3 + 0.4 * Math.abs(Math.sin(a * 1.3 + i));
      ctx.fillRect((i * 173) % W, (i * 97) % 230, 2, 2);
    }
    ctx.globalAlpha = 1;
    // Skyline, with Big Ben on the left.
    const BLD = [[0, 70, 150], [330, 90, 170], [430, 70, 130], [520, 110, 180], [640, 80, 140],
      [730, 100, 190], [840, 120, 150]];
    BLD.forEach(([x, w, h], i) => {
      ctx.fillStyle = i % 2 ? '#0a0f1d' : '#0d1424';
      ctx.fillRect(x, 400 - h, w, h);
      ctx.fillStyle = 'rgba(255,208,110,0.7)';
      for (let wy = 400 - h + 14; wy < 384; wy += 22) {
        for (let wx = x + 10; wx < x + w - 12; wx += 18) {
          if ((wx * 7 + wy * 3 + i * 11) % 5 < 2) ctx.fillRect(wx, wy, 8, 11);
        }
      }
    });
    ctx.fillStyle = '#0b1226';
    ctx.fillRect(90, 340, 220, 60); // Parliament
    for (let i = 0; i < 6; i++) ctx.fillRect(100 + i * 34, 326, 12, 16);
    ctx.fillRect(230, 130, 54, 270); // Big Ben
    ctx.beginPath();
    ctx.moveTo(224, 130);
    ctx.lineTo(257, 62);
    ctx.lineTo(290, 130);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f4e7b0';
    ctx.beginPath();
    ctx.arc(257, 166, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0b1226';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(257, 166);
    ctx.lineTo(257, 155);
    ctx.moveTo(257, 166);
    ctx.lineTo(264, 170);
    ctx.stroke();
    // Pavement and road
    ctx.fillStyle = '#232a3c';
    ctx.fillRect(0, 400, W, H - 400);
    ctx.fillStyle = '#2e3650';
    ctx.fillRect(0, 400, W, 6);
    ctx.fillStyle = '#161a26';
    ctx.fillRect(0, GY + 28, W, H - GY - 28);
    ctx.fillStyle = '#6b5d2a';
    for (let x = 20; x < W; x += 90) ctx.fillRect(x, GY + 52, 46, 4);
    // Red phone box (a callback to the level)
    ctx.save();
    ctx.translate(830, GY);
    ctx.scale(1.5, 1.5);
    drawPhoneBox({ x: -23, y: -96, w: 46, h: 96 });
    ctx.restore();
    // Street lamp with a glow
    ctx.fillStyle = '#2b3144';
    ctx.fillRect(668, 210, 5, GY - 210 + 8);
    ctx.fillRect(628, 206, 44, 5);
    ctx.fillRect(618, 208, 26, 8);
    const glow = ctx.createRadialGradient(631, 220, 4, 631, 220, 200);
    glow.addColorStop(0, 'rgba(255,225,150,0.34)');
    glow.addColorStop(1, 'rgba(255,225,150,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(410, 20, 440, 460);

    // The spy walks in and looks up.
    const S = 2;
    const x = lerp(-70, 330, smooth(prog(a, 0, 1.6)));
    const o = { x, y: GY, s: S, f: 1, step: 0, armF: 'down', armB: 'down', gem: null, a };
    if (a < 1.6) o.step = a * 12;
    if (a >= 2.2 && a < 3.6) o.armF = 'jewel'; // reaches up to catch the envelope
    drawCutSpy(o);

    // A gentle snowfall that builds up (a hint of where he is headed).
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    const flakes = Math.min(70, Math.floor(a * 7));
    for (let i = 0; i < flakes; i++) {
      const y = ((a * (0.1 + (i % 5) * 0.03) + i * 0.137) % 1) * H;
      const fx = ((i * 97.3 + Math.sin(a * 0.9 + i) * 16) % W + W) % W;
      ctx.beginPath();
      ctx.arc(fx, y, 1 + (i % 3) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dim the street while the letter is on screen.
    const dim = smooth(prog(a, 4.4, 5.4)) * (1 - smooth(prog(a, 12.2, 12.8)));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${0.55 * dim})`;
      ctx.fillRect(0, 0, W, H);
    }

    // The envelope: tumbles down, is caught, flies to centre, and opens.
    if (a >= 1.4 && a < 6.0) {
      const handX = x + 52, handY = GY - 92;
      let ex, ey, es, er, eo = 0, ea = 1;
      if (a < 3.6) {
        const t = prog(a, 1.4, 3.4);
        ex = lerp(470, handX, smooth(t)) + Math.sin(a * 5) * 20 * (1 - t);
        ey = lerp(-30, handY, t * t * 0.4 + t * 0.6);
        es = 0.8;
        er = Math.sin(a * 4) * 0.55 * (1 - t);
        // sparkles trailing the envelope
        if (t < 1) {
          for (let i = 0; i < 6; i++) {
            const ph = (a * 2 + i / 6) % 1;
            ctx.fillStyle = `rgba(255,236,160,${1 - ph})`;
            const sx = ex + Math.sin(i * 2.1 + a * 3) * 18;
            const sy = ey - ph * 40;
            ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
          }
        }
      } else {
        const t = smooth(prog(a, 3.6, 4.6));
        ex = lerp(handX, 480, t);
        ey = lerp(handY, 240, t);
        es = lerp(0.8, 1.7, t);
        er = 0;
        eo = smooth(prog(a, 4.6, 5.4));
        ea = 1 - smooth(prog(a, 5.4, 6.0));
      }
      drawEnvelope(ex, ey, es, er, eo, ea);
    }

    // The letter itself
    const lk = smooth(prog(a, 5.4, 6.0)) * (1 - smooth(prog(a, 12.2, 12.8)));
    if (lk > 0) {
      const total = SANTA_LINES.join('').length;
      const chars = Math.min(total, Math.floor(Math.max(0, a - 6.0) * 40));
      drawSantaLetter(480, 262, lk, chars, smooth(prog(a, 10.6, 11.2)) * (a < 12.2 ? 1 : lk));
    }

    // Agent King's reaction
    if (a >= 12.9 && a < 15.5) {
      const lines = ['Santa needs me?', 'Time to save Christmas.'];
      const total = lines.join('').length;
      drawBubble(330, 175, lines, 'AGENT KING', '#1d4f9a', Math.min(Math.floor((a - 12.9) * 30), total), 334, 304);
    }
  }

  // ---- Scene SB: snowmobile ride to the Winter Village ----
  function drawSnowmobile(t) {
    // Local coordinates: ground contact at (0, 0), nose pointing right (+x).
    // Snow spray kicked up behind the track.
    for (let i = 0; i < 16; i++) {
      const ph = (t * 1.7 + i / 16) % 1;
      ctx.fillStyle = `rgba(245,250,255,${0.75 * (1 - ph)})`;
      ctx.beginPath();
      ctx.arc(-70 - ph * 120, -6 - ph * (16 + (i % 4) * 9), 3 + ph * 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Headlight beam
    const beam = ctx.createLinearGradient(62, 0, 420, 0);
    beam.addColorStop(0, 'rgba(255,240,180,0.35)');
    beam.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(64, -26);
    ctx.lineTo(420, -75);
    ctx.lineTo(420, 8);
    ctx.closePath();
    ctx.fill();
    // Track with wheels and moving treads
    ctx.fillStyle = '#1d2026';
    roundRectPath(-76, -17, 92, 17, 8);
    ctx.fill();
    ctx.strokeStyle = '#3a3f4a';
    ctx.lineWidth = 2;
    const off = (t * 140) % 12;
    ctx.beginPath();
    for (let x = -72 + off; x < 12; x += 12) {
      ctx.moveTo(x, -17);
      ctx.lineTo(x, -13);
      ctx.moveTo(x, -4);
      ctx.lineTo(x, 0);
    }
    ctx.stroke();
    ctx.fillStyle = '#5d6473';
    for (const wx of [-64, -42, -20, 2]) {
      ctx.beginPath();
      ctx.arc(wx, -9, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Front ski
    ctx.strokeStyle = '#cfd5de';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(18, -3);
    ctx.lineTo(62, -3);
    ctx.quadraticCurveTo(80, -3, 84, -15);
    ctx.stroke();
    ctx.strokeStyle = '#777f8f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(40, -24);
    ctx.lineTo(40, -4);
    ctx.stroke();
    // Body
    ctx.fillStyle = '#c4161c';
    ctx.beginPath();
    ctx.moveTo(-64, -18);
    ctx.lineTo(-66, -32);
    ctx.lineTo(-10, -36);
    ctx.lineTo(14, -34);
    ctx.quadraticCurveTo(52, -34, 66, -24);
    ctx.lineTo(62, -14);
    ctx.lineTo(-10, -14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8a0d12';
    ctx.beginPath();
    ctx.moveTo(-60, -18);
    ctx.lineTo(62, -16);
    ctx.lineTo(62, -13);
    ctx.lineTo(-10, -13);
    ctx.lineTo(-60, -15);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f4f4f0'; // racing stripe
    ctx.fillRect(-30, -27, 60, 3);
    // Seat
    ctx.fillStyle = '#14161b';
    roundRectPath(-60, -40, 50, 8, 4);
    ctx.fill();
    // Windshield + handlebar
    ctx.fillStyle = 'rgba(170,215,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(18, -35);
    ctx.lineTo(30, -58);
    ctx.lineTo(37, -56);
    ctx.lineTo(34, -35);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#2a2d36';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, -36);
    ctx.lineTo(20, -52);
    ctx.lineTo(26, -53);
    ctx.stroke();
    // Headlight
    ctx.shadowColor = 'rgba(255,240,170,1)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#fff4b0';
    ctx.beginPath();
    ctx.arc(63, -24, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // The spy, seated and leaning into the wind.
    // Leg: hip to knee to foot on the running board.
    ctx.strokeStyle = '#16161c';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-38, -42);
    ctx.lineTo(-14, -46);
    ctx.lineTo(-8, -20);
    ctx.stroke();
    ctx.fillStyle = '#0b0b0d';
    ctx.fillRect(-14, -21, 14, 5);
    ctx.save();
    ctx.translate(-36, -40);
    ctx.rotate(0.16);
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(-9, -28, 18, 28);
    ctx.fillStyle = '#f4f4f0';
    ctx.beginPath();
    ctx.moveTo(-3, -28);
    ctx.lineTo(3, -28);
    ctx.lineTo(0, -14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c4161c';
    ctx.beginPath();
    ctx.moveTo(0, -26);
    ctx.lineTo(-5, -29);
    ctx.lineTo(-5, -23);
    ctx.closePath();
    ctx.moveTo(0, -26);
    ctx.lineTo(5, -29);
    ctx.lineTo(5, -23);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e0b08a';
    ctx.fillRect(-3, -32, 6, 5);
    ctx.beginPath();
    ctx.arc(0, -38, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c0c0e';
    ctx.beginPath();
    ctx.arc(0, -39, 8.5, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-8.5, -39, 17, 2);
    ctx.fillRect(3, -39, 2, 2);
    ctx.restore();
    // Scarf streaming behind him
    ctx.strokeStyle = '#c4161c';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-38, -68);
    for (let i = 1; i <= 8; i++) {
      ctx.lineTo(-38 - i * 7, -68 + i * 1.5 + Math.sin(t * 16 - i * 0.8) * (2 + i * 0.5));
    }
    ctx.stroke();
    // Arm reaching the handlebar
    cutLimb([[-31, -64], [-8, -54], [21, -53]]);
  }

  function drawCutRide(b) {
    const GY = 440;
    const d = b * 300;
    const wrap = (v, tot, m) => ((v % tot) + tot) % tot - m;
    // Night sky
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#07102a');
    sky.addColorStop(0.55, '#223f7a');
    sky.addColorStop(1, '#7a97c4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 70; i++) {
      ctx.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(b * 1.5 + i));
      ctx.fillRect((i * 149) % W, (i * 97) % 260, 2, 2);
    }
    ctx.globalAlpha = 1;
    // Aurora ribbons
    for (let k = 0; k < 3; k++) {
      const gr = ctx.createLinearGradient(0, 40, 0, 230);
      gr.addColorStop(0, 'rgba(90,255,170,0)');
      gr.addColorStop(0.4, `rgba(90,255,170,${0.2 - k * 0.04})`);
      gr.addColorStop(1, 'rgba(90,255,170,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const y = 80 + k * 34 + Math.sin(x * 0.011 + b * 0.7 + k * 1.7) * 20;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let x = W; x >= 0; x -= 16) {
        ctx.lineTo(x, 130 + k * 34 + Math.sin(x * 0.011 + b * 0.7 + k * 1.7) * 20);
      }
      ctx.closePath();
      ctx.fill();
    }
    // Moon
    const mg = ctx.createRadialGradient(790, 110, 10, 790, 110, 90);
    mg.addColorStop(0, 'rgba(255,248,220,0.35)');
    mg.addColorStop(1, 'rgba(255,248,220,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(690, 10, 200, 200);
    ctx.fillStyle = '#f3eedb';
    ctx.beginPath();
    ctx.arc(790, 110, 28, 0, Math.PI * 2);
    ctx.fill();
    // Far mountains
    for (let i = 0; i < 7; i++) {
      const mx = wrap(i * 330 + 100 - d * 0.06, 2310, 330);
      const mh = 170 + ((i * 53) % 80);
      ctx.fillStyle = '#34507f';
      ctx.beginPath();
      ctx.moveTo(mx - 230, 412);
      ctx.lineTo(mx, 412 - mh);
      ctx.lineTo(mx + 230, 412);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e8f0fb';
      ctx.beginPath();
      ctx.moveTo(mx - 54, 412 - mh + 54);
      ctx.lineTo(mx, 412 - mh);
      ctx.lineTo(mx + 54, 412 - mh + 54);
      ctx.lineTo(mx + 22, 412 - mh + 42);
      ctx.lineTo(mx, 412 - mh + 58);
      ctx.lineTo(mx - 24, 412 - mh + 44);
      ctx.closePath();
      ctx.fill();
    }
    // Pine ridge
    for (let i = 0; i < 30; i++) {
      const bx = wrap(i * 70 - d * 0.3, 2100, 70);
      const h = 70 + ((i * 37) % 40);
      ctx.fillStyle = '#143331';
      for (let t = 0; t < 3; t++) {
        const ty = 416 - t * (h / 3.4);
        const tw = 24 - t * 6;
        ctx.beginPath();
        ctx.moveTo(bx - tw, ty);
        ctx.lineTo(bx, ty - h / 2.4);
        ctx.lineTo(bx + tw, ty);
        ctx.closePath();
        ctx.fill();
      }
    }
    // The Winter Village glowing on the horizon, getting closer.
    const vx = lerp(1250, 640, smooth(prog(b, 0.5, 7.5)));
    const vg = ctx.createRadialGradient(vx, 380, 10, vx, 380, 320);
    vg.addColorStop(0, 'rgba(255,214,140,0.45)');
    vg.addColorStop(1, 'rgba(255,214,140,0)');
    ctx.fillStyle = vg;
    ctx.fillRect(vx - 320, 120, 640, 320);
    const CAB = [[-170, 80], [-70, 90], [80, 90], [180, 74]];
    for (const [ox, cw] of CAB) {
      const cx0 = vx + ox, top = 372;
      ctx.fillStyle = '#3a2a24';
      ctx.fillRect(cx0, top, cw, 46);
      ctx.fillStyle = '#2a1e1a';
      ctx.beginPath();
      ctx.moveTo(cx0 - 8, top + 2);
      ctx.lineTo(cx0 + cw / 2, top - 30);
      ctx.lineTo(cx0 + cw + 8, top + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2f7ff';
      ctx.beginPath();
      ctx.moveTo(cx0 - 9, top + 2);
      ctx.lineTo(cx0 + cw / 2, top - 33);
      ctx.lineTo(cx0 + cw + 9, top + 2);
      ctx.lineTo(cx0 + cw + 9, top - 3);
      ctx.lineTo(cx0 + cw / 2, top - 29);
      ctx.lineTo(cx0 - 9, top - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(cx0 + 12, top + 14, 14, 14);
      ctx.fillRect(cx0 + cw - 26, top + 14, 14, 14);
    }
    // Big village Christmas tree with a glowing star
    ctx.fillStyle = '#1f6b3a';
    for (let t = 0; t < 4; t++) {
      const ty = 414 - t * 30, tw = 44 - t * 9;
      ctx.beginPath();
      ctx.moveTo(vx + 5 - tw, ty);
      ctx.lineTo(vx + 5, ty - 44);
      ctx.lineTo(vx + 5 + tw, ty);
      ctx.closePath();
      ctx.fill();
    }
    const cols = ['#ff4a4a', '#ffd34a', '#6ad0ff', '#ff8be0'];
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = cols[i % 4];
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(b * 4 + i * 1.7);
      ctx.fillRect(vx + 5 + Math.sin(i * 2.3) * (14 + (i % 4) * 6), 392 - i * 9 + (i % 3), 4, 4);
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'rgba(255,230,120,1)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffe36a';
    ctx.beginPath();
    ctx.arc(vx + 5, 290, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Rolling back hills (cover the base of the village)
    ctx.fillStyle = '#c5d5ea';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 20) {
      ctx.lineTo(x, 414 + Math.sin((x + d * 0.6) * 0.008) * 8 + Math.sin((x + d * 0.6) * 0.021) * 3);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    // Foreground snow
    ctx.fillStyle = '#dbe6f5';
    ctx.fillRect(0, GY - 6, W, H - GY + 6);
    ctx.fillStyle = '#f6faff';
    ctx.fillRect(0, GY - 6, W, 4);
    ctx.fillStyle = '#b4c6e0';
    for (let i = 0; i < 9; i++) {
      ctx.fillRect(wrap(i * 130 - d * 1.0, 1170, 130), GY + 16 + (i % 2) * 16, 70, 3);
    }
    // Decorated trees whizzing past
    for (let i = 0; i < 3; i++) {
      const tx = wrap(i * 640 + 400 - d, 1920, 200);
      if (tx > -80 && tx < W + 80) drawXmasTree({ x: tx, y: GY - 112, w: 64, h: 112 });
    }
    // Signpost
    const sx = lerp(1100, -260, prog(b, 1.6, 4.6));
    if (sx > -260 && sx < 1100) {
      ctx.fillStyle = '#5b3d22';
      ctx.fillRect(sx + 70, GY - 86, 8, 86);
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(sx, GY - 96, 160, 34);
      ctx.fillStyle = '#f2f7ff';
      ctx.fillRect(sx - 2, GY - 100, 164, 6);
      ctx.fillStyle = '#fff4d6';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('WINTER VILLAGE >', sx + 80, GY - 74);
    }

    // The snowmobile rolls in, then cruises with a little bounce.
    const mx = lerp(-300, 330, smooth(prog(b, 0, 1.8)));
    const bob = Math.sin(b * 11) * 1.8 + Math.sin(b * 4.3) * 1.2;
    ctx.save();
    ctx.translate(mx, GY + 4 + bob);
    ctx.rotate(-0.012 + Math.sin(b * 6) * 0.012);
    ctx.scale(1.5, 1.5);
    drawSnowmobile(b);
    ctx.restore();

    // Snow rushing past, plus speed streaks
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 80; i++) {
      const y = ((b * (0.1 + (i % 5) * 0.04) + i * 0.137) % 1) * H;
      const fx = wrap(i * 97.3 - b * (120 + (i % 4) * 60) + Math.sin(b + i) * 10, W + 40, 20);
      ctx.beginPath();
      ctx.arc(fx, y, 1 + (i % 3) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(235,242,255,0.3)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const lx = wrap(i * 210 - b * 1100, 1260, 150);
      const ly = 150 + i * 46;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 60, ly);
      ctx.stroke();
    }

    // Title card
    const card = smooth(prog(b, 5.4, 6.3));
    if (card > 0) {
      ctx.fillStyle = `rgba(0,0,0,${0.62 * card})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = card;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0b84a';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('L E V E L   3', W / 2, 222);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 64px monospace';
      ctx.fillText('WINTER VILLAGE', W / 2, 292);
      ctx.fillStyle = '#e0b84a';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('MISSION: STEAL THE MISTLETOE', W / 2, 336);
      ctx.globalAlpha = 1;
    }
  }

  // Location caption shown top-left under the letterbox bar.
  function drawCutCaption(text, s, from, to) {
    const k = Math.min(prog(s, from, from + 0.4), 1 - prog(s, to - 0.4, to));
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'left';
    const w = ctx.measureText(text).width + 24;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(20, BAR + 14, w, 30);
    ctx.fillStyle = '#e0b84a';
    ctx.fillText(text, 32, BAR + 34);
    ctx.restore();
  }

  // Each cutscene: a title card, then scenes (length in seconds, draw fn, caption).
  const CUTS = {
    london: {
      title: 'JEWEL SECURED',
      sub: 'Mission one complete.',
      scenes: [
        { len: CUT_A, draw: drawCutStreet, cap: 'A STREET ABOVE THE VAULT. MIDNIGHT.' },
        { len: CUT_B, draw: drawCutAirport, cap: 'THE AIRPORT. 1:15 AM.' },
        { len: CUT_C, draw: drawCutFlight, cap: 'MEANWHILE, OVER THE CHANNEL...' },
      ],
    },
    santa: {
      title: 'PUG SECURED',
      sub: 'Mission two complete.',
      scenes: [
        { len: CUT_SA, draw: drawCutLetter, cap: 'LONDON. A COLD NIGHT.' },
        { len: CUT_SB, draw: drawCutRide, cap: 'THE ROAD TO THE WINTER VILLAGE...' },
      ],
    },
  };

  function drawCutscene() {
    const t = cutT;
    const cut = CUTS[cutKind];
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    let s = t - CUT_TITLE;
    let len = 0;
    if (t < CUT_TITLE) {
      const k = Math.min(prog(t, 0, 0.5), 1 - prog(t, CUT_TITLE - 0.5, CUT_TITLE));
      ctx.globalAlpha = k;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0b84a';
      ctx.font = 'bold 46px monospace';
      ctx.fillText(cut.title, W / 2, H / 2 - 4);
      ctx.fillStyle = '#a9b1c4';
      ctx.font = '18px monospace';
      ctx.fillText(cut.sub, W / 2, H / 2 + 30);
      ctx.globalAlpha = 1;
    } else {
      let scene = cut.scenes[cut.scenes.length - 1];
      for (const sc of cut.scenes) {
        if (s < sc.len) {
          scene = sc;
          break;
        }
        s -= sc.len;
      }
      len = scene.len;
      scene.draw(s);
      drawCutCaption(scene.cap, s, 0.5, 3.6);
      // Fade through black between scenes.
      const k = Math.min(prog(s, 0, 0.45), 1 - prog(s, len - 0.45, len));
      if (k < 1) {
        ctx.fillStyle = `rgba(0,0,0,${1 - k})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
    // Letterbox bars and skip hint.
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, BAR);
    ctx.fillRect(0, H - BAR, W, BAR);
    ctx.fillStyle = '#7c859b';
    ctx.font = '12px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('ENTER / SPACE: SKIP', W - 16, H - 15);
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
    ctx.fillStyle = checkpoint >= 0 ? '#e0b84a' : '#6d7690';
    ctx.fillText(`CHECKPOINT ${checkpoint + 1}/${LEVEL.checkpoints.length}`, 16, 86);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#e0b84a';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(LEVEL.mission, W - 16, 30);

    if (p && p.crouched) {
      ctx.fillStyle = '#a9b1c4';
      ctx.font = '12px monospace';
      ctx.fillText('SNEAKING', W - 16, 48);
    }

    if (cpToast > 0 && state === 'playing') {
      ctx.save();
      ctx.globalAlpha = Math.min(1, cpToast);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(W / 2 - 110, 96, 220, 30);
      ctx.fillStyle = '#f0c53a';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CHECKPOINT SAVED', W / 2, 116);
      ctx.restore();
    }
  }

  function render() {
    if (state === 'cutscene') return drawCutscene();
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
    else if (LEVEL.target === 'mistletoe') drawSnowfall();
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
    if (state === 'cutscene') {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') endCutscene();
      return;
    }
    if (e.key === 'ArrowUp') jumpQueued = true;
    if ((e.key === '1' || e.key === '2' || e.key === '3') && state !== 'playing') chooseLevel(Number(e.key) - 1);
    if ((e.key === 'Enter' || e.key === ' ') && state !== 'playing' && !onButton) {
      if (state === 'won') nextLevel();
      else start(state === 'caught');
    }
    // R retries from the last checkpoint; Shift+R restarts the level from the beginning.
    if (e.key === 'r' || e.key === 'R') start(!e.shiftKey && state !== 'won');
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
    'Sneak past the guards and lasers.\nThree missions: the jewel, the pug, then the mistletoe.\nDon\'t get caught.\n\nPick a level below, press 1, 2 or 3, or press ENTER to start Level 1.',
    true
  );

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (state === 'playing') update(dt);
    else if (state === 'cutscene') updateCutscene(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
