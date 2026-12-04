/* Spy King - a 2D sneaking game rendered on a Canvas 2D context.
 * Controls: Left/Right move, Up jump, Down crouch (hold to sneak).
 * Win: touch the money bag in the vault without being caught.
 * Lose: enter a guard's view until detection maxes out, touch a guard, or trip a laser.
 */
(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');

  const W = canvas.width;
  const H = canvas.height;

  // ---- Tuning -------------------------------------------------------------
  const WORLD_W = 2500;
  const FLOOR_Y = 480;
  const GRAVITY = 1800;
  const JUMP_V = -720; // peak height ~144px, ~0.8s airtime, clears 70px crates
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
  const ZOOM = 1.3;
  const VIEW_W = W / ZOOM; // world units visible across the canvas
  const OFF_Y = H - 70 - FLOOR_Y * ZOOM; // puts the floor ~70px above the bottom edge

  // ---- Level --------------------------------------------------------------
  // Solid obstacles block movement and line of sight.
  const SOLIDS = [
    { kind: 'crate', x: 500, y: 420, w: 60, h: 60 }, // step up to the tower
    { kind: 'crate', x: 560, y: 360, w: 60, h: 120 },
    { kind: 'duct', x: 1300, y: 360, w: 180, h: 80 }, // crouch to pass under
    { kind: 'crate', x: 1900, y: 420, w: 60, h: 60 }, // step up to the tower
    { kind: 'crate', x: 1960, y: 360, w: 50, h: 120 },
    { kind: 'pedestal', x: 2300, y: 420, w: 70, h: 60 }, // bag sits on top
  ];

  // Lasers are deadly on contact.
  const LASERS = [
    { x: 800, y: 462, w: 60, h: 8 }, // low: jump over
    { x: 1560, y: 428, w: 140, h: 8 }, // high: crouch under
    { x: 2100, y: 462, w: 60, h: 8 }, // low: jump over
  ];

  const BAG = { x: 2315, y: 388, w: 40, h: 32 };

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
    guards = [
      makeGuard(380, 480, 55),
      makeGuard(1040, 1260, 70),
      makeGuard(1720, 1840, 60),
    ];
    suspicion = 0;
    cam = 0;
    jumpQueued = false;
    jumpTimer = 0;
  }

  function showOverlay(title, text) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlay.hidden = false;
  }

  function start() {
    resetWorld();
    state = 'playing';
    overlay.hidden = true;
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
    showOverlay(
      'MISSION COMPLETE',
      'The money bag is yours. Clean getaway.\n\nPress R or ENTER to play again.'
    );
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
    if (overlaps(pr, BAG)) return won();

    cam = clamp(p.x + PW / 2 - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  }

  // ---- Drawing: backdrop (screen space) -----------------------------------
  function drawBackdrop() {
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, 0, W, H);
    // Wallpaper stripes with slight parallax.
    const off = -((cam * 0.4) % 80);
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let x = off - 80; x < W + 80; x += 80) ctx.fillRect(x, 0, 40, FLOOR_Y);
  }

  // ---- Drawing: world (world space) ---------------------------------------
  function drawWorld() {
    // Wall panels and framed pictures.
    for (const x of [200, 620, 1100, 1550, 2150]) {
      ctx.fillStyle = '#2a2116';
      ctx.fillRect(x, 110, 100, 80);
      ctx.fillStyle = '#3b3328';
      ctx.fillRect(x + 8, 118, 84, 64);
      ctx.fillStyle = 'rgba(224,184,74,0.18)';
      ctx.fillRect(x + 20, 132, 60, 36);
    }

    // Ceiling lights.
    for (let lx = 150; lx < WORLD_W; lx += 300) {
      const g = ctx.createRadialGradient(lx, 0, 10, lx, 0, 260);
      g.addColorStop(0, 'rgba(255,225,160,0.14)');
      g.addColorStop(1, 'rgba(255,225,160,0)');
      ctx.fillStyle = g;
      ctx.fillRect(lx - 260, 0, 520, FLOOR_Y);
      ctx.fillStyle = '#3a3a44';
      ctx.fillRect(lx - 20, 0, 40, 8);
    }

    // Wainscot.
    ctx.fillStyle = '#1c1f2a';
    ctx.fillRect(0, FLOOR_Y - 90, WORLD_W, 90);
    ctx.fillStyle = '#2c3142';
    ctx.fillRect(0, FLOOR_Y - 90, WORLD_W, 4);

    // Floor and tiles.
    ctx.fillStyle = '#2b2933';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, H - FLOOR_Y);
    ctx.fillStyle = '#1f1e25';
    for (let x = 0; x < WORLD_W; x += 80) ctx.fillRect(x, FLOOR_Y, 2, H - FLOOR_Y);
    ctx.fillStyle = '#4a4656';
    ctx.fillRect(0, FLOOR_Y, WORLD_W, 3);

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
      } else if (s.kind === 'pedestal') {
        ctx.fillStyle = '#d8d2c4';
        ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.fillStyle = '#e0b84a';
        ctx.fillRect(s.x - 2, s.y - 4, s.w + 4, 4);
        ctx.fillStyle = '#b5ae9e';
        ctx.fillRect(s.x + 8, s.y + 12, s.w - 16, s.h - 20);
      }
    }

    // Vault door at the far end.
    ctx.fillStyle = '#4b4f57';
    ctx.fillRect(2420, 300, 70, 180);
    ctx.strokeStyle = '#b0b6c0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(2455, 390, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(2429, 390);
    ctx.lineTo(2481, 390);
    ctx.moveTo(2455, 364);
    ctx.lineTo(2455, 416);
    ctx.stroke();
    ctx.fillStyle = '#e0b84a';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('VAULT', 2455, 330);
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

  function drawBag() {
    ctx.save();
    ctx.shadowColor = 'rgba(255,210,80,0.9)';
    ctx.shadowBlur = 16 + 6 * Math.sin(elapsed * 4);
    ctx.fillStyle = '#c9a14a';
    ctx.beginPath();
    ctx.ellipse(BAG.x + 20, 406, 17, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a07c30';
    ctx.fillRect(BAG.x + 14, 388, 12, 8);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#2b2110';
    ctx.font = 'bold 16px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('$', BAG.x + 20, 412);
    ctx.restore();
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
    ctx.fillStyle = '#2e5b3c';
    ctx.fillRect(-9, -50, 18, 28);
    ctx.fillStyle = '#111';
    ctx.fillRect(-9, -26, 18, 3);
    // Flashlight arm
    ctx.fillStyle = '#2e5b3c';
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

    ctx.textAlign = 'right';
    ctx.fillStyle = '#e0b84a';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('MISSION: RETRIEVE THE MONEY BAG', W - 16, 30);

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
    drawBag();
    for (const g of guards) drawVision(g);
    for (const g of guards) drawGuard(g);
    drawSpy();
    ctx.restore();
    drawHUD();
  }

  // ---- Input --------------------------------------------------------------
  const PREVENT_DEFAULT = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ']);

  window.addEventListener('keydown', (e) => {
    if (PREVENT_DEFAULT.has(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys[e.key] = true;
    if (e.key === 'ArrowUp') jumpQueued = true;
    if ((e.key === 'Enter' || e.key === ' ') && state !== 'playing') start();
    if (e.key === 'r' || e.key === 'R') start();
  });

  window.addEventListener('keyup', (e) => {
    keys[e.key] = false;
  });

  window.addEventListener('blur', () => {
    for (const k of Object.keys(keys)) keys[k] = false;
  });

  // ---- Loop ---------------------------------------------------------------
  resetWorld();
  showOverlay(
    'SPY KING',
    'Sneak past the guards and lasers.\nSteal the money bag from the vault.\nDon\'t get caught.\n\nPress ENTER or SPACE to begin.'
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
