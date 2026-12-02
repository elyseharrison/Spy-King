/* Spy King - a 3D-rendered sneaking game (Three.js).
 * Gameplay runs on a 2D side-scrolling plane; the scene is rendered in 3D
 * with a camera that follows the spy down the corridor.
 * Controls: Left/Right move, Up jump, Down crouch (hold to sneak).
 * Win: take the money bag from the vault without being caught.
 * Lose: a guard's view fills the detection meter, you touch a guard, or you trip a laser.
 */
const container = document.getElementById('game-view');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayText = document.getElementById('overlay-text');
const detectBar = document.getElementById('detect-bar');
const sneakTag = document.getElementById('sneak-tag');

// Show a readable message instead of failing silently.
function fatal(message) {
  console.error('[Spy King] ' + message);
  overlayTitle.textContent = "CAN'T START";
  overlayText.textContent = message;
  overlay.hidden = false;
}

// Three.js is vendored under /static/vendor so it loads without a CDN.
let THREE;
try {
  THREE = await import('/static/vendor/three.module.js');
} catch (err) {
  fatal(`The 3D engine failed to load.\n${err.message}`);
  throw err;
}

// ---- Tuning (gameplay units are px; PX px = 1 three.js unit) --------------
const PX = 100;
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
const VIEW_W = 960; // px of corridor visible across the screen
const DETECT_STAND = 0.9; // detection per second while seen standing
const DETECT_CROUCH = 0.35; // detection per second while seen crouched
const DETECT_DECAY = 0.5; // detection drop per second when unseen

const wx = (x) => x / PX;
const wy = (y) => (FLOOR_Y - y) / PX;

// ---- Level ----------------------------------------------------------------
// Solid obstacles block movement and line of sight.
const SOLIDS = [
  { kind: 'crate', x: 560, y: 410, w: 60, h: 70 },
  { kind: 'duct', x: 1300, y: 360, w: 180, h: 80 }, // crouch to pass under
  { kind: 'crate', x: 1960, y: 410, w: 50, h: 70 },
  { kind: 'pedestal', x: 2300, y: 420, w: 70, h: 60 }, // bag sits on top
];

// Lasers are deadly on contact.
const LASERS = [
  { x: 800, y: 462, w: 60, h: 8 }, // low: jump over
  { x: 1560, y: 428, w: 140, h: 8 }, // high: crouch under
  { x: 2100, y: 462, w: 60, h: 8 }, // low: jump over
];

const BAG = { x: 2315, y: 388, w: 40, h: 32 };

// ---- Three.js setup -------------------------------------------------------
const renderer = (() => {
  try {
    return new THREE.WebGLRenderer({ antialias: true });
  } catch (err) {
    fatal('WebGL is not available in this browser. Try a current Chrome, Edge, Firefox, or Safari.');
    throw err;
  }
})();
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.className = 'game-canvas';
renderer.domElement.setAttribute('aria-label', 'Spy King 3D corridor');
container.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1018);

const FOV = 40;
const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 100);

scene.add(new THREE.HemisphereLight(0x8890a8, 0x1a1412, 0.9));
const key = new THREE.DirectionalLight(0xfff1d6, 1.1);
key.position.set(3, 7, 8);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -8, right: 8, top: 6, bottom: -2, near: 1, far: 25 });
scene.add(key);

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...extra });
}

function add(mesh, parent = scene, cast = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function box(w, h, d, color, x, y, z, parent, extra) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, extra));
  mesh.position.set(x, y, z);
  return add(mesh, parent ?? scene);
}

// ---- Static world ---------------------------------------------------------
const levelWidth = WORLD_W / PX;
const levelCenter = levelWidth / 2;

// Floor with tile seams.
box(levelWidth, 0.1, 4, 0x2b2933, levelCenter, -0.05, 0);
for (let x = 0; x < levelWidth; x += 0.8) {
  box(0.02, 0.006, 4, 0x1f1e25, x, 0.001, 0, null, null);
}
// Floor trim line.
box(levelWidth, 0.03, 0.2, 0x4a4656, levelCenter, 0.015, 0.4);

// Back wall, wainscot, and ceiling.
box(levelWidth, 4.8, 0.2, 0x1c1f2a, levelCenter, 2.4, -2.2);
box(levelWidth, 0.9, 0.1, 0x262b3b, levelCenter, 0.45, -2.05);
box(levelWidth, 0.04, 0.12, 0x2c3142, levelCenter, 0.92, -2.02);
box(levelWidth, 0.2, 4, 0x15161c, levelCenter, 4.9, -0.5);

// Background cabinets for depth.
for (const x of [5, 9, 15, 19, 23]) {
  box(0.8, 1.6, 0.6, 0x222838, x, 0.8, -1.4);
}

// Framed pictures on the wall.
for (const x of [200, 620, 1100, 1550, 2150]) {
  const cx = wx(x + 50);
  const cy = wy(150);
  box(1.0, 0.8, 0.08, 0x2a2116, cx, cy, -2.1);
  box(0.84, 0.64, 0.03, 0x3b3328, cx, cy, -2.05);
  box(0.6, 0.36, 0.02, 0x5a4a25, cx, cy, -2.03);
}

// Ceiling light panels and their light.
for (let lx = 150; lx < WORLD_W; lx += 500) {
  const panel = box(0.5, 0.06, 0.4, 0xfff0c8, wx(lx), 4.75, 0, null, {
    emissive: 0xffe2a8,
    emissiveIntensity: 0.8,
  });
  panel.castShadow = false;
  const light = new THREE.PointLight(0xffe2a8, 0.7, 6);
  light.position.set(wx(lx), 4.4, 0.8);
  scene.add(light);
}

// Obstacles.
for (const s of SOLIDS) {
  const w = s.w / PX;
  const h = s.h / PX;
  const cx = wx(s.x + s.w / 2);
  const cy = wy(s.y + s.h / 2);
  if (s.kind === 'crate') {
    box(w, h, 1.0, 0x7a5230, cx, cy, 0);
    box(w + 0.02, 0.05, 1.04, 0x4a2f19, cx, cy + h / 2 - 0.02, 0);
    box(w + 0.02, 0.05, 1.04, 0x4a2f19, cx, cy - h / 2 + 0.02, 0);
  } else if (s.kind === 'duct') {
    box(w, h, 1.2, 0x3a4252, cx, cy, 0);
    box(w + 0.02, 0.06, 1.25, 0xe0b84a, cx, cy - h / 2 + 0.03, 0);
  } else if (s.kind === 'pedestal') {
    box(w, h, 0.8, 0xd8d2c4, cx, cy, 0);
    box(w + 0.08, 0.04, 0.88, 0xe0b84a, cx, cy + h / 2 + 0.02, 0);
  }
}

// Lasers, with emitter posts at each end.
const laserBeams = [];
for (const l of LASERS) {
  const beamY = wy(l.y + l.h / 2);
  const beam = box(l.w / PX, l.h / PX, 0.06, 0xff3b3b, wx(l.x + l.w / 2), beamY, 0, null, {
    emissive: 0xff1a1a,
    emissiveIntensity: 1,
    transparent: true,
    opacity: 0.95,
  });
  beam.castShadow = false;
  laserBeams.push(beam);
  box(0.06, 0.3, 0.14, 0x333340, wx(l.x) - 0.03, beamY, 0);
  box(0.06, 0.3, 0.14, 0x333340, wx(l.x + l.w) + 0.03, beamY, 0);
}

// Money bag on the pedestal.
const bagGroup = new THREE.Group();
bagGroup.position.set(wx(BAG.x + 20), wy(406), 0);
scene.add(bagGroup);
const bagMesh = add(
  new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 20, 16),
    mat(0xc9a14a, { emissive: 0x6b5410, emissiveIntensity: 0.6 })
  ),
  bagGroup
);
bagMesh.scale.set(1, 0.85, 0.75);
add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.12), mat(0xa07c30)), bagGroup).position.y = 0.14;
const bagLight = new THREE.PointLight(0xffd25a, 0.6, 1.5);
bagLight.position.set(0, 0.2, 0.6);
bagGroup.add(bagLight);

// Vault door at the far end.
box(0.7, 1.8, 0.2, 0x4b4f57, wx(2455), 0.9, -0.1);
const wheel = add(
  new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.04, 10, 28), mat(0xb0b6c0, { metalness: 0.4 }))
);
wheel.position.set(wx(2455), 0.9, 0.05);
box(0.44, 0.05, 0.06, 0xb0b6c0, wx(2455), 0.9, 0.06);
box(0.05, 0.44, 0.06, 0xb0b6c0, wx(2455), 0.9, 0.06);
box(0.3, 0.07, 0.04, 0xe0b84a, wx(2455), 1.4, 0.12);

// ---- Characters -----------------------------------------------------------
// The spy: charcoal suit, white shirt, red bowtie, slicked hair.
function buildSpy() {
  const group = new THREE.Group();
  scene.add(group);

  const charcoal = mat(0x1b1d24);
  const trousers = mat(0x16161c);
  const shoes = mat(0x0b0b0d);
  const skin = mat(0xe0b08a);
  const hair = mat(0x0c0c0e);
  const shirt = mat(0xf4f4f0);
  const lapel = mat(0x0e0f13);
  const tie = mat(0xc4161c);

  // Legs pivot at the hips so they can swing.
  const legs = [-0.05, 0.05].map((x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.22, 0);
    group.add(pivot);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.12), trousers), pivot).position.y = -0.11;
    add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.16), shoes), pivot).position.set(0, -0.23, 0.02);
    return pivot;
  });

  // Jacket and shirt.
  add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.15), charcoal), group).position.set(0, 0.34, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.02), shirt), group).position.set(0, 0.38, 0.08);
  for (const s of [-1, 1]) {
    const l = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.03), lapel), group);
    l.position.set(s * 0.08, 0.36, 0.09);
    l.rotation.z = -s * 0.2;
  }

  // Bowtie: two wings and a knot.
  for (const s of [-1, 1]) {
    const wing = add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.05, 4), tie), group);
    wing.rotation.z = s * Math.PI / 2;
    wing.position.set(s * 0.035, 0.45, 0.1);
  }
  add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02), mat(0x8a0d12)), group).position.set(0, 0.45, 0.1);

  // Arms pivot at the shoulders.
  const arms = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.14, 0.44, 0);
    group.add(pivot);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.07), charcoal), pivot).position.y = -0.11;
    add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), skin), pivot).position.y = -0.24;
    return pivot;
  });

  // Head, slicked hair, eyes.
  add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 18, 14), skin), group).position.set(0, 0.56, 0);
  const hairMesh = add(
    new THREE.Mesh(new THREE.SphereGeometry(0.086, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), hair),
    group
  );
  hairMesh.position.set(0, 0.575, -0.005);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.01), hair), group).position.set(0.035, 0.57, 0.078);

  return { group, legs, arms };
}

// A guard: green uniform, peaked cap, flashlight.
function buildGuard() {
  const group = new THREE.Group();
  scene.add(group);

  const uniform = mat(0x2e5b3c);
  const pants = mat(0x1d2a44);
  const black = mat(0x15171c);
  const skin = mat(0xe0b08a);

  const legs = [-0.06, 0.06].map((x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.24, 0);
    group.add(pivot);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.12), pants), pivot).position.y = -0.12;
    return pivot;
  });

  add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.12), uniform), group).position.set(0, 0.36, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.13), black), group).position.set(0, 0.25, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.05), uniform), group).position.set(0.15, 0.46, 0.05);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.06), black), group).position.set(0.22, 0.46, 0.08);

  add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 12), skin), group).position.set(0, 0.57, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.16), black), group).position.set(0, 0.635, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.12), black), group).position.set(0, 0.61, 0.05);

  return { group, legs };
}

// Vision cone: a flat translucent triangle in the play plane.
function buildCone() {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({
      color: 0xffe678,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

// ---- State ----------------------------------------------------------------
const keys = {};
let state = 'title'; // title | playing | won | caught
let p = null;
let guards = [];
let spy = null;
let suspicion = 0;
let jumpQueued = false;
let jumpTimer = 0; // remaining buffer time for a queued jump
let elapsed = 0;

function makeGuard(minX, maxX, speed) {
  const visual = buildGuard();
  const cone = buildCone();
  const alert = add(
    new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mat(0xff3b3b, { emissive: 0xff1a1a, emissiveIntensity: 1 })),
    scene,
    false
  );
  return { cx: minX, minX, maxX, speed, dir: 1, pause: 0, t: 0, seen: false, visual, cone, alert };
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

function disposeGuards() {
  for (const g of guards) {
    scene.remove(g.visual.group, g.cone, g.alert);
  }
}

function resetWorld() {
  disposeGuards();
  if (!spy) spy = buildSpy();
  p = makePlayer();
  guards = [makeGuard(380, 520, 55), makeGuard(1040, 1260, 70)];
  suspicion = 0;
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

// ---- Helpers --------------------------------------------------------------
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

// ---- Outcomes -------------------------------------------------------------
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

// ---- Update (2D gameplay rules) -------------------------------------------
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
}

// ---- Render (3D) ----------------------------------------------------------
function updateSpy() {
  const { group, legs, arms } = spy;
  group.position.set(wx(p.x + PW / 2), wy(p.y + p.h), 0);
  group.rotation.y = p.facing * 0.4;
  group.scale.y = p.h / STAND_H;

  const swing = p.moving ? Math.sin(p.walkT) * 0.6 : 0;
  legs[0].rotation.x = swing;
  legs[1].rotation.x = -swing;
  arms[0].rotation.x = -swing * 0.8;
  arms[1].rotation.x = swing * 0.8;
}

function updateGuard(g) {
  const gx = wx(g.cx);
  g.visual.group.position.set(gx, 0, 0);
  g.visual.group.rotation.y = g.dir * 0.5;
  const swing = g.pause <= 0 ? Math.sin(g.t * 9) * 0.4 : 0;
  g.visual.legs[0].rotation.x = swing;
  g.visual.legs[1].rotation.x = -swing;

  // Vision cone from the guard's eyes, fanning out in front.
  const d = g.dir;
  const R = VIEW_RANGE / PX;
  const spread = (14 + VIEW_RANGE * 0.12) / PX;
  const eyeY = wy(EYE_Y);
  const ox = gx + d * 0.04;
  const pos = g.cone.geometry.attributes.position;
  pos.setXYZ(0, ox, eyeY, 0.01);
  pos.setXYZ(1, gx + d * R, eyeY + spread, 0.01);
  pos.setXYZ(2, gx + d * R, eyeY - spread, 0.01);
  pos.needsUpdate = true;
  g.cone.material.color.set(g.seen ? 0xff4646 : 0xffe678);
  g.cone.material.opacity = g.seen ? 0.3 : 0.13;

  g.alert.position.set(gx, 0.9, 0);
  g.alert.visible = g.seen;
}

function updateCamera() {
  const half = VIEW_W / 2;
  const centerPx = clamp(p.x + PW / 2, half, WORLD_W - half);
  const cx = wx(centerPx);
  // Distance chosen so exactly VIEW_W px of the corridor fits across the screen at z=0.
  const visibleWidth = VIEW_W / PX;
  const dist = visibleWidth / 2 / (Math.tan((FOV * Math.PI) / 360) * camera.aspect);
  camera.position.set(cx, 2.9, dist);
  camera.lookAt(cx, 2.3, 0);
}

function render() {
  if (p) {
    updateSpy();
    for (const g of guards) updateGuard(g);
    updateCamera();
  }
  const flicker = 0.85 + 0.15 * Math.sin(elapsed * 20);
  for (const b of laserBeams) b.material.emissiveIntensity = flicker;
  bagMesh.material.emissiveIntensity = 0.5 + 0.3 * Math.sin(elapsed * 4);
  renderer.render(scene, camera);
}

function updateHUD() {
  const s = p ? suspicion : 0;
  detectBar.style.width = `${(s * 100).toFixed(1)}%`;
  detectBar.style.background = s > 0.66 ? '#ff3b3b' : s > 0.33 ? '#ffb13b' : '#e0b84a';
  sneakTag.hidden = !(p && p.crouched);
}

function resize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ---- Input ----------------------------------------------------------------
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

// Clicking the game (or its Start button) starts or restarts it. This also
// works in embedded previews where key presses don't reach the page.
container.addEventListener('click', () => {
  if (state !== 'playing') start();
});

window.addEventListener('resize', resize);
resize();

// ---- Loop -----------------------------------------------------------------
resetWorld();
showOverlay(
  'SPY KING',
  "Sneak past the guards and lasers.\nSteal the money bag from the vault.\nDon't get caught.\n\nPress ENTER or SPACE to begin."
);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (state === 'playing') update(dt);
  updateHUD();
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
console.log('[Spy King] ready');
