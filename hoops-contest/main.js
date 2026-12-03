// Dunk & 3-Point Contest — 3-point mode
// Three.js for graphics, Rapier for ball physics, a Mixamo-rigged character (Xbot).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import RAPIER from '@dimforge/rapier3d-compat';

// ---------------------------------------------------------------- constants
const G = 9.81;
const BALL_R = 0.12;                       // size-7 ball
const RIM_Y = 3.05, RIM_R = 0.2286, RIM_TUBE = 0.011;
const BOARD_W = 1.83, BOARD_H = 1.07, BOARD_T = 0.05, BOARD_BOTTOM = 2.9;
const BOARD_FRONT_Z = -(RIM_R + 0.15);     // rim is 6" off the glass
const BASELINE_Z = BOARD_FRONT_Z - 1.22;   // glass is 4' in from the baseline
const COURT_W = 15, HALF_LEN = 14.33;
const GAME_TIME = 60;
const PLAYER_H = 1.9;
const UP = new THREE.Vector3(0, 1, 0);
const HOOP = new THREE.Vector3(0, RIM_Y, 0);
const STEP = 1 / 120;

// Rack spots, starting in the shooter's left corner and going round the arc.
const R3 = 7.24 + 0.38;
const D45 = Math.PI / 4;
const RACK_SPOTS = [
  new THREE.Vector3(-6.95, 0, 0.45),
  new THREE.Vector3(-R3 * Math.sin(D45), 0, R3 * Math.cos(D45)),
  new THREE.Vector3(0, 0, R3),
  new THREE.Vector3(R3 * Math.sin(D45), 0, R3 * Math.cos(D45)),
  new THREE.Vector3(6.95, 0, 0.45),
];

// ---------------------------------------------------------------- DOM
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), timer: $('timer'), timerBox: $('timerBox'), score: $('score'), racks: $('racks'),
  msg: $('msg'), hint: $('hint'), count: $('count'), meter: $('meter'),
  meterFill: document.querySelector('#meter .fill'), meterZone: document.querySelector('#meter .zone'),
  trail: document.querySelector('#trail polyline'),
  loading: $('loading'), loadText: $('loadText'), menu: $('menu'), over: $('over'),
  final: $('final'), rank: $('rank'), bestMenu: $('bestMenu'), bestOver: $('bestOver'),
};

// ---------------------------------------------------------------- renderer / scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0f1f);
scene.fog = new THREE.Fog(0x0a0f1f, 24, 52);

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 120);
camera.position.set(0, 4, 12);

function onResize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1.3 ? 68 : 55;
  camera.updateProjectionMatrix();
}
addEventListener('resize', onResize);
onResize();

scene.add(new THREE.HemisphereLight(0xcfdcff, 0x3a2614, 1.1));
const sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
sun.position.set(5, 14, 9);
sun.target.position.set(0, 0, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function ballTexture(money) {
  return canvasTex(512, 256, (g, w, h) => {
    if (money) {
      const cols = ['#d62828', '#ffffff', '#1d4ed8', '#ffffff'];
      cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * w / 4, 0, w / 4, h); });
    } else {
      g.fillStyle = '#e2681c'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2500; i++) { // pebble grain
        g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.08)' : 'rgba(255,190,120,.10)';
        g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      }
    }
    g.strokeStyle = '#1b0f07'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();             // equator
    for (const x of [0, w / 2, w]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (const cx of [w / 4, 3 * w / 4]) {                                        // curved seams
      for (const s of [-1, 1]) {
        g.beginPath();
        for (let y = 0; y <= h; y += 4) {
          const phi = (y / h - 0.5) * Math.PI;
          const x = cx + s * 58 * Math.cos(phi);
          y === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.stroke();
      }
    }
  });
}
const BALL_GEO = new THREE.SphereGeometry(BALL_R, 24, 16);
const BALL_MAT = new THREE.MeshStandardMaterial({ map: ballTexture(false), roughness: 0.75 });
const MONEY_MAT = new THREE.MeshStandardMaterial({ map: ballTexture(true), roughness: 0.6 });
function ballMesh(money) {
  const m = new THREE.Mesh(BALL_GEO, money ? MONEY_MAT : BALL_MAT);
  m.castShadow = true;
  return m;
}

// ---------------------------------------------------------------- court
const PAINT = '#1f4fd1';
function buildCourt() {
  const ppm = 2048 / COURT_W;
  const H = Math.round(HALF_LEN * ppm);
  const X = (x) => (x + COURT_W / 2) * ppm;
  const Z = (z) => (z - BASELINE_Z) * ppm;
  const tex = canvasTex(2048, H, (g, w, h) => {
    // maple planks
    const plank = 0.075 * ppm;
    for (let x = 0, i = 0; x < w; x += plank, i++) {
      let z = -Math.random() * 300;
      while (z < h) {
        const len = 250 + Math.random() * 500;
        const l = 62 + Math.random() * 8;
        g.fillStyle = `hsl(${30 + Math.random() * 5}, ${52 + Math.random() * 10}%, ${l}%)`;
        g.fillRect(x, z, plank + 1, len);
        g.fillStyle = 'rgba(80,40,10,.25)'; g.fillRect(x, z, plank, 1.5);
        z += len;
      }
      g.fillStyle = 'rgba(80,40,10,.18)'; g.fillRect(x, 0, 1.5, h);
    }
    const lw = 0.05 * ppm;
    g.lineWidth = lw; g.strokeStyle = '#ffffff';
    // paint
    g.fillStyle = PAINT;
    g.fillRect(X(-2.44), Z(BASELINE_Z), 4.88 * ppm, (5.8) * ppm);
    g.strokeRect(X(-2.44), Z(BASELINE_Z), 4.88 * ppm, 5.8 * ppm);
    // free-throw circle
    const ftZ = BASELINE_Z + 5.8;
    g.beginPath(); g.arc(X(0), Z(ftZ), 1.8 * ppm, 0, Math.PI); g.stroke();
    g.setLineDash([0.4 * ppm, 0.3 * ppm]);
    g.beginPath(); g.arc(X(0), Z(ftZ), 1.8 * ppm, Math.PI, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    // restricted arc
    g.beginPath(); g.arc(X(0), Z(0), 1.22 * ppm, 0, Math.PI); g.stroke();
    // three-point line
    const cx = 6.6, cz = Math.sqrt(7.24 * 7.24 - cx * cx);
    g.beginPath(); g.moveTo(X(-cx), Z(BASELINE_Z)); g.lineTo(X(-cx), Z(cz)); g.stroke();
    g.beginPath(); g.moveTo(X(cx), Z(BASELINE_Z)); g.lineTo(X(cx), Z(cz)); g.stroke();
    const a0 = Math.atan2(cz, cx);
    g.beginPath(); g.arc(X(0), Z(0), 7.24 * ppm, a0, Math.PI - a0); g.stroke();
    // boundary + half-court
    g.lineWidth = lw * 2;
    g.strokeRect(lw, lw, w - lw * 2, h + lw * 4);
    g.beginPath(); g.moveTo(0, h - lw); g.lineTo(w, h - lw); g.stroke();
    g.lineWidth = lw;
    g.fillStyle = 'rgba(31,79,209,.85)';
    g.beginPath(); g.arc(X(0), h, 1.83 * ppm, Math.PI, 2 * Math.PI); g.fill(); g.stroke();
    g.fillStyle = '#ffcc33'; g.font = `${0.9 * ppm}px "Lilita One", Impact, sans-serif`; g.textAlign = 'center';
    g.fillText('EVANS', X(0), h - 0.45 * ppm);
  });
  const court = new THREE.Mesh(
    new THREE.PlaneGeometry(COURT_W, HALF_LEN),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.0 }),
  );
  court.rotation.x = -Math.PI / 2;
  court.position.set(0, 0, BASELINE_Z + HALF_LEN / 2);
  court.receiveShadow = true;
  scene.add(court);

  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: 0x3a1f12, roughness: 0.8 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, -0.005, 6);
  apron.receiveShadow = true;
  scene.add(apron);
}

// ---------------------------------------------------------------- hoop + net
let net;
function buildHoop() {
  const hoop = new THREE.Group();
  const orange = new THREE.MeshStandardMaterial({ color: 0xff4f12, roughness: 0.4, metalness: 0.5 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.5, metalness: 0.6 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x1f4fd1, roughness: 0.8 });

  const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, RIM_TUBE, 8, 40), orange);
  rim.rotation.x = Math.PI / 2; rim.position.copy(HOOP); rim.castShadow = true;
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.16), orange);
  bracket.position.set(0, RIM_Y - 0.02, BOARD_FRONT_Z + 0.08);

  // glass + markings
  const boardCY = BOARD_BOTTOM + BOARD_H / 2;
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_W, BOARD_H, BOARD_T),
    new THREE.MeshStandardMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false }),
  );
  glass.position.set(0, boardCY, BOARD_FRONT_Z - BOARD_T / 2);
  const lines = canvasTex(732, 428, (g, w, h) => {
    const s = w / BOARD_W, lw = 0.05 * s;
    g.strokeStyle = '#fff'; g.lineWidth = lw;
    g.strokeRect(lw / 2, lw / 2, w - lw, h - lw);
    const iw = 0.59 * s, ih = 0.45 * s, bottom = h - (RIM_Y - BOARD_BOTTOM) * s;
    g.strokeRect(w / 2 - iw / 2, bottom - ih, iw, ih);
  });
  const marks = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H),
    new THREE.MeshBasicMaterial({ map: lines, transparent: true, depthWrite: false }));
  marks.position.set(0, boardCY, BOARD_FRONT_Z + 0.002);
  const padBottom = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W + 0.06, 0.08, BOARD_T + 0.06), pad);
  padBottom.position.set(0, BOARD_BOTTOM - 0.02, BOARD_FRONT_Z - BOARD_T / 2);

  // stanchion behind the baseline
  const baseZ = BASELINE_Z - 1.1;
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.6), pad);
  base.position.set(0, 0.5, baseZ - 0.3);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.2, 0.22), steel);
  pole.position.set(0, 2.6, baseZ + 0.1);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, Math.abs(BOARD_FRONT_Z - BOARD_T - baseZ)), steel);
  arm.position.set(0, boardCY, (BOARD_FRONT_Z - BOARD_T + baseZ) / 2);
  const armPad = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.0, 0.3), pad);
  armPad.position.set(0, 1.9, baseZ + 0.1);

  for (const m of [bracket, base, pole, arm, armPad]) { m.castShadow = true; m.receiveShadow = true; }
  hoop.add(rim, bracket, glass, marks, padBottom, base, pole, arm, armPad);
  scene.add(hoop);

  net = makeNet();
  scene.add(net.mesh);
}

function makeNet() {
  const N = 14, ROWS = 6, DEPTH = 0.44, BOT_R = 0.14;
  const verts = [];
  const vtx = (i, j, swish, sway) => {
    const k = j / ROWS;
    const ang = ((i + (j % 2) * 0.5) / N) * Math.PI * 2;
    let r = RIM_R + (BOT_R - RIM_R) * Math.pow(k, 0.8);
    const y = RIM_Y - k * DEPTH;
    r *= 1 + swish * Math.exp(-((k - swishWave) ** 2) * 18) * 0.55;
    return [Math.cos(ang) * r + sway.x * k, y + swish * 0.05 * k, Math.sin(ang) * r + sway.z * k];
  };
  let swishWave = 0;
  const segs = N * ROWS * 2;
  const pos = new Float32Array(segs * 2 * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
  const sway = new THREE.Vector3();
  const state = { t: 9, power: 0 };
  function rebuild() {
    let o = 0;
    const swish = state.t < 1 ? state.power * (1 - state.t) : 0;
    swishWave = Math.min(1.2, state.t * 2.2);
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < N; i++) {
        const a = vtx(i, j, swish, sway);
        const nbrs = j % 2 === 0 ? [i - 1, i] : [i, i + 1];
        for (const n of nbrs) {
          const b = vtx((n + N) % N, j + 1, swish, sway);
          pos.set(a, o); pos.set(b, o + 3); o += 6;
        }
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeBoundingSphere();
  }
  rebuild();
  return {
    mesh,
    swish(power, dir) { state.t = 0; state.power = power; sway.set(dir.x, 0, dir.z).multiplyScalar(0.08); },
    update(dt) {
      if (state.t > 1.5) return;
      state.t += dt;
      sway.multiplyScalar(Math.exp(-4 * dt));
      rebuild();
    },
  };
}

// ---------------------------------------------------------------- arena dressing
function buildArena() {
  // crowd: two instanced meshes (bodies + heads) = 2 draw calls
  const spots = [];
  const addRow = (x0, x1, z0, z1, y) => {
    const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.62);
    for (let i = 0; i <= n; i++) {
      if (Math.random() < 0.22) continue;
      const t = i / n;
      spots.push(new THREE.Vector3(x0 + (x1 - x0) * t + (Math.random() - .5) * .12, y, z0 + (z1 - z0) * t));
    }
  };
  const standMat = new THREE.MeshStandardMaterial({ color: 0x1a2140, roughness: 0.9 });
  for (let r = 0; r < 7; r++) {
    const y = 0.45 + r * 0.5;
    const zb = BASELINE_Z - 3.6 - r * 0.85;
    addRow(-12, 12, zb, zb, y);
    for (const s of [-1, 1]) addRow(s * (10.6 + r * 0.85), s * (10.6 + r * 0.85), -2, 13, y);
    const back = new THREE.Mesh(new THREE.BoxGeometry(26, y, 0.85), standMat);
    back.position.set(0, y / 2, zb); back.receiveShadow = true; scene.add(back);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.85, y, 16), standMat);
      side.position.set(s * (10.6 + r * 0.85), y / 2, 5.5); scene.add(side);
    }
  }
  const body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.42, 2, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.9 }), spots.length);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 8, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.8 }), spots.length);
  const shirt = [0x1f4fd1, 0xffcc33, 0xffffff, 0xff7a1a, 0xd62828, 0x35e06f, 0x1f4fd1];
  const skin = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
  const c = new THREE.Color();
  spots.forEach((p, i) => {
    body.setColorAt(i, c.setHex(shirt[i % shirt.length]));
    head.setColorAt(i, c.setHex(skin[(i * 7) % skin.length]));
  });
  crowd = { body, head, spots, phase: spots.map(() => Math.random() * 6.28), cheer: 0 };
  setCrowd(0);
  scene.add(body, head);

  // banner on the back wall
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(16, 2.4), new THREE.MeshBasicMaterial({
    map: canvasTex(1024, 154, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, '#1f4fd1'); gr.addColorStop(1, '#6a2bd9');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffcc33'; g.font = '96px "Lilita One", Impact, sans-serif'; g.textAlign = 'center';
      g.fillText('3-POINT CONTEST', w / 2, 112);
    }), fog: false,
  }));
  banner.position.set(0, 7.2, BASELINE_Z - 10.5);
  scene.add(banner);

  // ceiling lights
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff6dd, fog: false });
  for (let x = -8; x <= 8; x += 4) for (let z = -2; z <= 12; z += 5) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.5), lightMat);
    l.rotation.x = Math.PI / 2; l.position.set(x, 14, z); scene.add(l);
  }
}
let crowd;
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);
function setCrowd(time) {
  const { body, head, spots, phase, cheer } = crowd;
  spots.forEach((p, i) => {
    const hop = cheer > 0 ? Math.max(0, Math.sin(time * 14 + phase[i])) * 0.25 * Math.min(1, cheer) : Math.sin(time * 1.5 + phase[i]) * 0.015;
    _p.set(p.x, p.y + 0.41 + hop, p.z); _m.compose(_p, _q, _s); body.setMatrixAt(i, _m);
    _p.y += 0.44; _m.compose(_p, _q, _s); head.setMatrixAt(i, _m);
  });
  body.instanceMatrix.needsUpdate = true;
  head.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- ball racks
const racks = [];
function buildRacks() {
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3b5, roughness: 0.35, metalness: 0.8 });
  const railGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.36, 8);
  const legGeo = new THREE.BoxGeometry(0.04, 0.95, 0.04);
  RACK_SPOTS.forEach((spot) => {
    const f = HOOP.clone().setY(0).sub(spot).normalize();
    const r = new THREE.Vector3().crossVectors(f, UP);
    const g = new THREE.Group();
    g.position.copy(spot).addScaledVector(r, -0.78).addScaledVector(f, 0.15);
    g.rotation.y = Math.atan2(f.x, f.z);
    for (const sx of [-0.075, 0.075]) {
      const rail = new THREE.Mesh(railGeo, metal);
      rail.rotation.x = Math.PI / 2; rail.position.set(sx, 0.95, 0); g.add(rail);
      for (const sz of [-0.62, 0.62]) {
        const leg = new THREE.Mesh(legGeo, metal);
        leg.position.set(sx * 2.2, 0.475, sz); leg.rotation.z = sx > 0 ? -0.18 : 0.18; leg.castShadow = true; g.add(leg);
      }
    }
    const balls = [];
    for (let i = 0; i < 5; i++) {
      const b = ballMesh(i === 4);
      b.position.set(0, 0.95 + 0.1, -0.52 + i * 0.26);
      g.add(b); balls.push(b);
    }
    scene.add(g);
    racks.push({ group: g, balls });
  });
}

// ---------------------------------------------------------------- physics
let world, eventQueue;
const colliderKind = new Map();
function buildPhysics() {
  world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = STEP;
  eventQueue = new RAPIER.EventQueue(true);
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const add = (desc, kind) => { const c = world.createCollider(desc, fixed); colliderKind.set(c.handle, kind); return c; };
  const box = (hx, hy, hz, x, y, z) => RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z);

  add(box(30, 0.5, 30, 0, -0.5, 0).setRestitution(0.85).setFriction(0.8), 'floor');
  add(box(BOARD_W / 2, BOARD_H / 2, BOARD_T / 2, 0, BOARD_BOTTOM + BOARD_H / 2, BOARD_FRONT_Z - BOARD_T / 2)
    .setRestitution(0.5).setFriction(0.35), 'board');
  add(box(0.07, 0.025, 0.08, 0, RIM_Y - 0.02, BOARD_FRONT_Z + 0.08).setRestitution(0.3), 'rim');
  // rim = ring of short capsules
  const N = 28, q = new THREE.Quaternion(), t = new THREE.Vector3();
  for (let k = 0; k < N; k++) {
    const a = ((k + 0.5) / N) * Math.PI * 2;
    t.set(-Math.sin(a), 0, Math.cos(a));
    q.setFromUnitVectors(UP, t);
    add(RAPIER.ColliderDesc.capsule(RIM_R * Math.sin(Math.PI / N), RIM_TUBE)
      .setTranslation(Math.cos(a) * RIM_R, RIM_Y, Math.sin(a) * RIM_R)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setRestitution(0.45).setFriction(0.6), 'rim');
  }
  const baseZ = BASELINE_Z - 1.1;
  add(box(0.7, 0.5, 0.8, 0, 0.5, baseZ - 0.3).setRestitution(0.3), 'pad');
  add(box(0.15, 1.6, 0.15, 0, 2.6, baseZ + 0.1).setRestitution(0.3), 'pad');
  // invisible walls keep balls near the court
  add(box(0.5, 5, 20, -10.3, 5, 5), 'wall');
  add(box(0.5, 5, 20, 10.3, 5, 5), 'wall');
  add(box(12, 5, 0.5, 0, 5, BASELINE_Z - 3.2), 'wall');
  add(box(12, 5, 0.5, 0, 5, 15), 'wall');
}

// ---------------------------------------------------------------- sound (all synthesized)
let actx = null, master = null, noiseBuf = null;
function audio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return actx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  actx = new AC();
  master = actx.createGain(); master.gain.value = 0.7; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return actx;
}
function env(gain, t0, a, peak, dur) {
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + a);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
}
function tone(freq, dur, vol, type = 'sine', freqEnd) {
  if (!actx) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  env(g, t, 0.005, vol, dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol, filter, f0, f1, attack = 0.005) {
  if (!actx) return;
  const t = actx.currentTime, s = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  fl.type = filter; fl.frequency.setValueAtTime(f0, t);
  if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, attack, vol, dur);
  s.connect(fl).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.05);
}
const sfx = {
  bounce: (v) => { tone(140, 0.14, 0.5 * v, 'sine', 55); noise(0.05, 0.15 * v, 'lowpass', 900); },
  rim: (v) => { for (const [f, a] of [[520, 1], [1240, 0.6], [2110, 0.35]]) tone(f, 0.35, 0.22 * v * a, 'triangle'); },
  board: (v) => { tone(95, 0.18, 0.45 * v, 'sine', 60); noise(0.09, 0.25 * v, 'bandpass', 700); },
  swish: () => noise(0.32, 0.35, 'bandpass', 4200, 1800, 0.03),
  release: () => noise(0.12, 0.08, 'highpass', 2500),
  cheer: (big) => { noise(big ? 2.2 : 1.3, big ? 0.32 : 0.18, 'bandpass', 1300, 900, 0.25); },
  beep: (hi) => tone(hi ? 880 : 520, hi ? 0.45 : 0.18, 0.3, 'square'),
  buzzer: () => { tone(190, 1.0, 0.25, 'sawtooth'); tone(193, 1.0, 0.2, 'square'); },
};

// ---------------------------------------------------------------- player (Mixamo Xbot)
const player = {
  root: new THREE.Group(), model: null, mixer: null, idle: null, run: null, bones: {},
  armLen: { r: [0.28, 0.26], l: [0.28, 0.26] },
  pos: new THREE.Vector3(), yaw: 0, jump: 0,
  state: 'idle', t: 0, rack: 0, ball: 0, w: 0, queued: null, shotReq: null, released: false,
  moveFrom: null, moveTo: null, moveDur: 1,
};
scene.add(player.root);
const held = { mesh: ballMesh(false), money: ballMesh(true), pos: new THREE.Vector3(), from: new THREE.Vector3() };
held.mesh.visible = held.money.visible = false;
scene.add(held.mesh, held.money);

async function loadPlayer() {
  try {
    const gltf = await new GLTFLoader().loadAsync('./assets/Xbot.glb');
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const h = box.max.y - box.min.y;
    model.scale.setScalar(PLAYER_H / h);
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.frustumCulled = false;
        const name = o.material.name || '';
        o.material = o.material.clone();
        if (/Joints/i.test(name)) o.material.color.set(0xf2f2f2);
        else o.material.color.set(0x2f6bff);
      }
      if (o.isBone) player.bones[o.name.replace(/^mixamorig:?/, '')] = o;
    });
    player.model = model;
    player.root.add(model);
    player.mixer = new THREE.AnimationMixer(model);
    const clip = (n) => gltf.animations.find((a) => a.name === n);
    player.idle = player.mixer.clipAction(clip('idle'));
    player.run = player.mixer.clipAction(clip('run'));
    player.idle.play(); player.run.play();
    player.run.setEffectiveWeight(0);
    player.root.updateMatrixWorld(true);
    const b = player.bones, wp = (bn) => bn.getWorldPosition(new THREE.Vector3());
    for (const [side, S] of [['r', 'Right'], ['l', 'Left']]) {
      player.armLen[side] = [wp(b[S + 'Arm']).distanceTo(wp(b[S + 'ForeArm'])), wp(b[S + 'ForeArm']).distanceTo(wp(b[S + 'Hand']))];
    }
  } catch (e) {
    console.warn('Character failed to load, using a stand-in', e);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.3, 4, 8), new THREE.MeshStandardMaterial({ color: 0x2f6bff }));
    m.position.y = 0.9; m.castShadow = true;
    player.root.add(m);
  }
}

// --- simple IK on top of the Mixamo animation
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _fl = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), QI = new THREE.Quaternion();
function aimBone(bone, child, dir, w) {
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  _b.sub(_a).normalize();
  _qa.setFromUnitVectors(_b, dir);
  if (w < 1) _qa.slerpQuaternions(QI, _qa, w);
  bone.getWorldQuaternion(_qb);
  _qa.multiply(_qb);
  bone.parent.getWorldQuaternion(_qc).invert();
  bone.quaternion.copy(_qc.multiply(_qa));
  bone.updateMatrixWorld(true);
}
function armIK(side, target, pole, w) {
  const S = side === 'r' ? 'Right' : 'Left', b = player.bones;
  const upper = b[S + 'Arm'], lower = b[S + 'ForeArm'], hand = b[S + 'Hand'];
  if (!upper || !lower || !hand || w <= 0.001) return;
  const [la, lb] = player.armLen[side];
  const sh = upper.getWorldPosition(new THREE.Vector3());
  const to = target.clone().sub(sh);
  let d = to.length();
  const dir = to.divideScalar(d || 1);
  d = THREE.MathUtils.clamp(d, Math.abs(la - lb) + 0.01, (la + lb) * 0.995);
  const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-6) perp.set(0, -1, 0);
  perp.normalize();
  const elbow = sh.clone().addScaledVector(dir, la * cosA).addScaledVector(perp, la * sinA);
  aimBone(upper, lower, elbow.sub(sh).normalize(), w);
  const reach = sh.clone().addScaledVector(dir, d);
  lower.getWorldPosition(_d);
  aimBone(lower, hand, reach.sub(_d).normalize(), w);
}
function flickWrist(side, dir, w) {
  const S = side === 'r' ? 'Right' : 'Left', b = player.bones;
  const hand = b[S + 'Hand'], tip = b[S + 'HandMiddle1'];
  if (hand && tip && w > 0.001) aimBone(hand, tip, dir, w);
}

// ---------------------------------------------------------------- game state
const game = {
  mode: 'menu', time: GAME_TIME, timeScale: 1, debugCam: null, score: 0, streak: 0, countT: 0, overT: 0,
  level: localStorage.getItem('hoops.level') || 'easy',
  shots: [], dots: [],
};
const ballByCollider = new Map();

function buildRackHud() {
  ui.racks.innerHTML = '';
  game.dots = [];
  for (let r = 0; r < 5; r++) {
    const g = document.createElement('div'); g.className = 'rack';
    const row = [];
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('div');
      d.className = 'dot' + (i === 4 ? ' money' : '');
      g.appendChild(d); row.push(d);
    }
    ui.racks.appendChild(g);
    game.dots.push(row);
  }
}
function highlightRack() {
  [...ui.racks.children].forEach((el, i) => el.classList.toggle('now', i === player.rack && game.mode === 'play'));
}

function showMsg(text, miss) {
  ui.msg.textContent = text;
  ui.msg.className = '';
  void ui.msg.offsetWidth; // restart animation
  ui.msg.className = 'show' + (miss ? ' miss' : '');
}

function facingAt(p) { return _c.copy(HOOP).setY(0).sub(_d.copy(p).setY(0)).normalize().clone(); }

function resetGame() {
  for (const s of game.shots) removeShot(s);
  game.shots = [];
  game.time = GAME_TIME; game.score = 0; game.streak = 0;
  racks.forEach((r) => r.balls.forEach((b) => (b.visible = true)));
  buildRackHud();
  ui.score.textContent = '0';
  ui.timer.textContent = GAME_TIME;
  ui.timerBox.classList.remove('low');
  player.rack = 0; player.ball = 0;
  player.pos.copy(RACK_SPOTS[0]);
  const f = facingAt(player.pos);
  player.yaw = Math.atan2(f.x, f.z);
  player.jump = 0; player.queued = null;
  startPickup();
  snapCamera();
}

function startPickup() {
  const rack = racks[player.rack];
  const b = rack.balls[player.ball];
  b.getWorldPosition(held.from);
  b.visible = false;
  const money = player.ball === 4;
  held.mesh.visible = !money; held.money.visible = money;
  held.pos.copy(held.from);
  player.state = 'pickup'; player.t = 0;
}

// --- body-relative frame & ball anchor points
const F = new THREE.Vector3(), Rt = new THREE.Vector3();
function frame() {
  F.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  Rt.crossVectors(F, UP);
}
function anchor(out, fwd, up, right) {
  return out.copy(player.pos).addScaledVector(F, fwd).addScaledVector(Rt, right).setY(player.pos.y + player.jump + up);
}
const CHEST = [0.34, 1.18, 0.0], SETPT = [0.2, 2.02, 0.07], RELEASE = [0.3, 2.22, 0.05];
const ease = (t) => t * t * (3 - 2 * t);
const T_SET = 0.2, T_REL = 0.33, T_END = 0.62;

function updatePlayer(dt) {
  player.t += dt;
  frame();
  const st = player.state;
  let runW = 0, ikW = 0, setMix = 0;

  if (st === 'pickup') {
    const k = Math.min(1, player.t / 0.32);
    anchor(_a, ...CHEST);
    held.pos.lerpVectors(held.from, _a, ease(k));
    ikW = Math.min(1, player.t / 0.08);
    if (k >= 1) {
      player.state = 'ready'; player.t = 0;
      if (player.queued && game.mode === 'play') { const q = player.queued; player.queued = null; startShot(q); }
    }
  } else if (st === 'ready') {
    anchor(held.pos, CHEST[0], CHEST[1] + Math.sin(performance.now() / 260) * 0.03, CHEST[2]);
    ikW = 1;
  } else if (st === 'shoot') {
    const t = player.t;
    player.jump = t > 0.1 && t < 0.56 ? Math.sin(Math.PI * (t - 0.1) / 0.46) * 0.34 : 0;
    ikW = t < 0.45 ? 1 : Math.max(0, 1 - (t - 0.45) / 0.25);
    if (t < T_SET) {
      setMix = ease(t / T_SET);
      anchor(_a, ...CHEST); anchor(_b, ...SETPT);
      held.pos.lerpVectors(_a, _b, setMix);
    } else if (!player.released) {
      setMix = 1;
      anchor(_a, ...SETPT); anchor(_b, ...RELEASE);
      held.pos.lerpVectors(_a, _b, ease(Math.min(1, (t - T_SET) / (T_REL - T_SET))));
      if (t >= T_REL) releaseBall();
    } else setMix = 1;
    if (t >= T_END) {
      player.jump = 0;
      nextBall();
    }
  } else if (st === 'move') {
    const k = Math.min(1, player.t / player.moveDur);
    const e = ease(k);
    const a0 = Math.atan2(player.moveFrom.x, player.moveFrom.z), a1 = Math.atan2(player.moveTo.x, player.moveTo.z);
    const r0 = Math.hypot(player.moveFrom.x, player.moveFrom.z), r1 = Math.hypot(player.moveTo.x, player.moveTo.z);
    const a = a0 + (a1 - a0) * e, r = r0 + (r1 - r0) * e;
    const prev = player.pos.clone();
    player.pos.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    const mv = player.pos.clone().sub(prev);
    runW = k < 0.85 ? 1 : (1 - k) / 0.15;
    if (mv.lengthSq() > 1e-6 && k < 0.8) {
      player.yaw = lerpAngle(player.yaw, Math.atan2(mv.x, mv.z), 1 - Math.exp(-14 * dt));
    } else {
      const f = facingAt(player.pos);
      player.yaw = lerpAngle(player.yaw, Math.atan2(f.x, f.z), 1 - Math.exp(-14 * dt));
    }
    if (k >= 1) startPickup();
  } else if (st === 'idle' || st === 'done') {
    const f = facingAt(player.pos);
    player.yaw = lerpAngle(player.yaw, Math.atan2(f.x, f.z), 1 - Math.exp(-8 * dt));
  }

  // face the hoop while working the rack
  if (st === 'pickup' || st === 'ready' || st === 'shoot') {
    const f = facingAt(player.pos);
    player.yaw = lerpAngle(player.yaw, Math.atan2(f.x, f.z), 1 - Math.exp(-16 * dt));
  }

  player.root.position.set(player.pos.x, player.jump, player.pos.z);
  player.root.rotation.y = player.yaw;
  if (!player.mixer) { syncHeldBall(); return; }
  player.run.setEffectiveWeight(runW);
  player.idle.setEffectiveWeight(1 - runW);
  player.mixer.update(dt);
  player.root.updateMatrixWorld(true);

  // hands on the ball
  frame();
  const holding = held.mesh.visible || held.money.visible;
  if (holding && ikW > 0) {
    const sm = setMix;
    const rT = held.pos.clone()
      .addScaledVector(Rt, 0.15 * (1 - sm) + 0.01 * sm)
      .addScaledVector(F, -0.04 * (1 - sm) - 0.1 * sm)
      .addScaledVector(UP, -0.02 * (1 - sm) - 0.12 * sm);
    const lT = held.pos.clone().addScaledVector(Rt, -0.15).addScaledVector(F, -0.03).addScaledVector(UP, -0.02 * (1 - sm));
    const rP = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(Rt, 0.6 - 0.3 * sm).addScaledVector(F, -0.2 + 0.8 * sm);
    const lP = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(Rt, -0.7).addScaledVector(F, -0.2 + 0.4 * sm);
    armIK('r', rT, rP, ikW);
    armIK('l', lT, lP, ikW);
    flickWrist('r', _fl.copy(UP).multiplyScalar(0.6).addScaledVector(F, 0.6 - 0.9 * sm).addScaledVector(UP, -0.2).normalize(), ikW * 0.6);
  } else if (st === 'shoot' && player.released && ikW > 0) {
    // follow-through: arm up toward the rim, wrist snapped down
    anchor(_b, RELEASE[0] + 0.3, RELEASE[1] - 0.05, RELEASE[2] + 0.12);
    armIK('r', _b, new THREE.Vector3().addScaledVector(UP, -0.6).addScaledVector(F, 0.6).addScaledVector(Rt, 0.3), ikW);
    anchor(_c, RELEASE[0] + 0.05, RELEASE[1] - 0.15, RELEASE[2] - 0.3);
    armIK('l', _c, new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(Rt, -0.7), ikW * 0.8);
    flickWrist('r', _fl.copy(F).multiplyScalar(0.5).addScaledVector(UP, -0.9).normalize(), ikW);
  }
  syncHeldBall();
}
function syncHeldBall() {
  held.mesh.position.copy(held.pos);
  held.money.position.copy(held.pos);
  held.mesh.rotation.y = held.money.rotation.y = player.yaw;
}
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------------------------------------------------------------- shooting
function startShot(req) {
  player.state = 'shoot'; player.t = 0; player.released = false; player.shotReq = req;
  ui.hint.hidden = true;
}

function solveVelocity(from, target, angleDeg) {
  const dx = target.x - from.x, dz = target.z - from.z, h = target.y - from.y;
  const d = Math.hypot(dx, dz), th = THREE.MathUtils.degToRad(angleDeg);
  const c = Math.cos(th), denom = 2 * c * c * (d * Math.tan(th) - h);
  const v = Math.sqrt((G * d * d) / Math.max(denom, 0.01));
  return { v, th, dir: new THREE.Vector3(dx / d, 0, dz / d) };
}
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function releaseBall() {
  player.released = true;
  const req = player.shotReq;
  const easy = game.level === 'easy';
  const money = player.ball === 4;
  held.mesh.visible = held.money.visible = false;

  // power: how close the swipe was to the sweet spot
  const zone = easy ? 0.17 : 0.09;
  const e = req.p - 1, ae = Math.abs(e);
  const eff = ae <= zone ? e * 0.1 : Math.sign(e) * (zone * 0.1 + (ae - zone));
  const scale = 1 + eff * (easy ? 0.065 : 0.08) + gauss() * (easy ? 0.0008 : 0.0015);
  // direction: swipe angle away from straight up
  const dead = easy ? 11 : 6, aa = Math.abs(req.angle);
  const yaw = aa <= dead ? 0 : Math.sign(req.angle) * -(aa - dead) * (Math.PI / 180) * 0.22;

  const from = held.pos.clone();
  const sol = solveVelocity(from, HOOP, 52);
  sol.dir.applyAxisAngle(UP, yaw);
  const v = sol.v * scale;
  const vel = sol.dir.clone().multiplyScalar(v * Math.cos(sol.th)).addScaledVector(UP, v * Math.sin(sol.th));
  const spin = new THREE.Vector3().crossVectors(sol.dir, UP).multiplyScalar(Math.PI * 2 * 2.2); // backspin

  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(from.x, from.y, from.z)
    .setLinvel(vel.x, vel.y, vel.z)
    .setAngvel({ x: spin.x, y: spin.y, z: spin.z })
    .setCcdEnabled(true).setAngularDamping(0.3));
  const col = world.createCollider(RAPIER.ColliderDesc.ball(BALL_R).setDensity(86)
    .setRestitution(0.8).setFriction(0.7)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
  const mesh = ballMesh(money);
  mesh.position.copy(from);
  scene.add(mesh);
  const shot = {
    body, col, mesh, money, rack: player.rack, idx: player.ball, power: e,
    age: 0, made: false, resolved: false, hitRim: false, hitBoard: false, prevY: from.y, lastSound: 0,
    counts: game.mode === 'play',
  };
  ballByCollider.set(col.handle, shot);
  game.shots.push(shot);
  game.dots[shot.rack][shot.idx].classList.add('used');
  sfx.release();
}

function nextBall() {
  if (game.mode !== 'play') { player.state = 'done'; return; }
  if (player.ball < 4) { player.ball++; startPickup(); return; }
  if (player.rack < 4) {
    player.rack++; player.ball = 0;
    player.moveFrom = player.pos.clone();
    player.moveTo = RACK_SPOTS[player.rack].clone();
    player.moveDur = Math.max(0.7, player.moveFrom.distanceTo(player.moveTo) / 6.2);
    player.state = 'move'; player.t = 0;
    highlightRack();
    if (player.rack === 4) showMsg('Last rack!', true);
    return;
  }
  player.state = 'done';
}

function removeShot(s) {
  ballByCollider.delete(s.col.handle);
  world.removeRigidBody(s.body);
  scene.remove(s.mesh);
}

function scoreShot(s) {
  s.made = true;
  if (!s.counts) return;
  const pts = s.money ? 2 : 1;
  game.score += pts;
  game.streak++;
  ui.score.textContent = game.score;
  game.dots[s.rack][s.idx].classList.add('made');
  const vel = s.body.linvel();
  net.swish(s.hitRim ? 0.6 : 1, vel);
  sfx.swish();
  crowd.cheer = s.money ? 2.2 : 1.2;
  sfx.cheer(s.money);
  let text = s.hitBoard ? 'BANK!' : s.hitRim ? 'Rattled in!' : 'SWISH!';
  if (s.money) text = 'MONEY! +2';
  if (game.streak >= 3 && !s.money) text = game.streak >= 5 ? 'ON FIRE! 🔥' : 'Heating up!';
  showMsg(text);
}

function missShot(s) {
  s.resolved = true;
  if (!s.counts) return;
  game.streak = 0;
  game.dots[s.rack][s.idx].classList.add('miss');
  let text = 'Rimmed out!';
  if (!s.hitRim && !s.hitBoard) text = s.power < -0.12 ? 'Short! Swipe longer' : s.power > 0.12 ? 'Long! Swipe shorter' : 'Wide! Swipe straight';
  else if (!s.hitRim && s.hitBoard) text = 'Off the glass!';
  showMsg(text, true);
}

// ---------------------------------------------------------------- physics step
const _v = new THREE.Vector3();
function physicsStep() {
  for (const s of game.shots) s.prevY = s.body.translation().y;
  world.step(eventQueue);
  eventQueue.drainCollisionEvents((h1, h2, started) => {
    if (!started) return;
    const s = ballByCollider.get(h1) || ballByCollider.get(h2);
    if (!s) return;
    const other = ballByCollider.has(h1) ? h2 : h1;
    const kind = colliderKind.get(other);
    const lv = s.body.linvel();
    const v = Math.min(1, Math.hypot(lv.x, lv.y, lv.z) / 8);
    if (kind === 'rim') { if (!s.made) s.hitRim = true; }
    if (kind === 'board') { if (!s.made) s.hitBoard = true; }
    if (s.age - s.lastSound < 0.06 || v < 0.08) return;
    s.lastSound = s.age;
    if (kind === 'rim') sfx.rim(v);
    else if (kind === 'board') sfx.board(v);
    else if (kind === 'floor') sfx.bounce(v);
  });
  for (const s of game.shots) {
    s.age += STEP;
    const p = s.body.translation();
    const lv = s.body.linvel();
    const hd = Math.hypot(p.x, p.z);
    if (!s.made && !s.resolved && s.prevY >= RIM_Y && p.y < RIM_Y && hd < RIM_R - 0.035 && lv.y < 0) {
      s.resolved = true;
      scoreShot(s);
    }
    // the net grabs a made ball and slows it down
    if (s.made && p.y < RIM_Y && p.y > RIM_Y - 0.5 && hd < RIM_R + 0.02) {
      s.body.setLinvel({ x: lv.x * 0.94 - p.x * 0.4, y: Math.max(lv.y * 0.985, -4.5), z: lv.z * 0.94 - p.z * 0.4 }, true);
    }
    if (!s.made && !s.resolved && ((s.age > 0.4 && lv.y < 0 && p.y < RIM_Y - 0.65) || s.age > 5)) missShot(s);
  }
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function cameraTarget(outPos, outLook) {
  const f = facingAt(player.pos);
  const r = new THREE.Vector3().crossVectors(f, UP);
  const d = Math.hypot(player.pos.x, player.pos.z);
  outPos.copy(player.pos).addScaledVector(f, -3.7).addScaledVector(r, 1.05).setY(2.6);
  outLook.copy(player.pos).addScaledVector(f, d * 0.62).setY(2.35);
}
function snapCamera() {
  cameraTarget(camPos, camLook);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3();
function updateCamera(dt) {
  if (game.mode === 'menu' || game.mode === 'loading') {
    const t = performance.now() / 1000 * 0.12;
    camera.position.set(Math.sin(t) * 9, 3.6, 5 + Math.cos(t) * 5);
    camera.lookAt(0, 2.4, 0);
    return;
  }
  if (game.debugCam) { camera.position.copy(game.debugCam.pos); camera.lookAt(game.debugCam.look); return; }
  cameraTarget(_cp, _cl);
  const k = 1 - Math.exp(-3.5 * dt);
  camPos.lerp(_cp, k); camLook.lerp(_cl, k);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

// ---------------------------------------------------------------- swipe input
const swipe = { id: null, x0: 0, y0: 0, pts: [] };
const swipeLen = () => Math.max(160, innerHeight * 0.36);
function canShoot() { return game.mode === 'play' && (player.state === 'ready' || player.state === 'pickup'); }

canvas.addEventListener('pointerdown', (e) => {
  audio();
  if (swipe.id !== null || !canShoot()) return;
  swipe.id = e.pointerId; swipe.x0 = e.clientX; swipe.y0 = e.clientY; swipe.pts = [[e.clientX, e.clientY]];
  const zone = game.level === 'easy' ? 0.17 : 0.09;
  const hi = (1 + zone) / 1.8, lo = (1 - zone) / 1.8;
  ui.meterZone.style.bottom = lo * 100 + '%';
  ui.meterZone.style.height = (hi - lo) * 100 + '%';
  updateMeter(0);
  ui.meter.classList.add('on');
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== swipe.id) return;
  swipe.pts.push([e.clientX, e.clientY]);
  if (swipe.pts.length > 24) swipe.pts.shift();
  ui.trail.setAttribute('points', swipe.pts.map((p) => p.join(',')).join(' '));
  updateMeter(Math.max(0, swipe.y0 - e.clientY) / swipeLen());
});
function endSwipe(e, cancel) {
  if (e.pointerId !== swipe.id) return;
  swipe.id = null;
  ui.meter.classList.remove('on');
  ui.trail.setAttribute('points', '');
  if (cancel) return;
  const dx = e.clientX - swipe.x0, up = swipe.y0 - e.clientY;
  if (up < 30 || !canShoot()) return;
  const req = { p: THREE.MathUtils.clamp(up / swipeLen(), 0.3, 2.0), angle: THREE.MathUtils.radToDeg(Math.atan2(dx, up)) };
  if (player.state === 'ready') startShot(req); else player.queued = req;
}
canvas.addEventListener('pointerup', (e) => endSwipe(e, false));
canvas.addEventListener('pointercancel', (e) => endSwipe(e, true));
function updateMeter(p) {
  const zone = game.level === 'easy' ? 0.17 : 0.09;
  ui.meterFill.style.height = `calc(${Math.min(1, p / 1.8) * 100}% - 8px)`;
  ui.meterFill.className = 'fill' + (Math.abs(p - 1) <= zone ? ' good' : Math.abs(p - 1) > 0.45 && p > 0.2 ? ' bad' : '');
}
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------------------------------------------------------------- menus
function bestKey() { return 'hoops.best3.' + game.level; }
function refreshMenu() {
  document.querySelectorAll('#level button').forEach((b) => b.classList.toggle('on', b.dataset.level === game.level));
  const best = +localStorage.getItem(bestKey()) || 0;
  ui.bestMenu.textContent = best ? `🏅 Best score (${game.level === 'easy' ? 'Rookie' : 'Pro'}): ${best} / 30` : '';
}
document.querySelectorAll('#level button').forEach((b) => b.addEventListener('click', () => {
  game.level = b.dataset.level; localStorage.setItem('hoops.level', game.level); refreshMenu();
}));
$('play3').addEventListener('click', () => { audio(); goFullscreen(); startContest(); });
$('playDunk').addEventListener('click', () => { const b = $('playDunk'); b.querySelector('small').textContent = 'Being built next! 🔨'; });
$('again').addEventListener('click', () => { audio(); startContest(); });
$('toMenu').addEventListener('click', () => { ui.over.hidden = true; ui.menu.hidden = false; ui.hud.hidden = true; game.mode = 'menu'; refreshMenu(); });
function goFullscreen() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn && !document.fullscreenElement && !document.webkitFullscreenElement) { try { fn.call(el).catch?.(() => {}); } catch (e) { /* not on iPhone */ } }
}

function startContest() {
  ui.menu.hidden = true; ui.over.hidden = true; ui.hud.hidden = false;
  resetGame();
  game.mode = 'count'; game.countT = 0;
  ui.count.hidden = false; ui.count.textContent = '3';
  sfx.beep(false);
  highlightRack();
}

function updateGame(dt) {
  if (game.mode === 'count') {
    const before = Math.floor(game.countT);
    game.countT += dt;
    const now = Math.floor(game.countT);
    if (now !== before) {
      if (now < 3) { ui.count.textContent = String(3 - now); sfx.beep(false); }
      else { ui.count.textContent = 'GO!'; sfx.beep(true); game.mode = 'play'; highlightRack(); if (!localStorage.getItem('hoops.shot')) ui.hint.hidden = false; }
    }
  } else if (ui.count.textContent === 'GO!' && game.countT < 4) {
    game.countT += dt;
    if (game.countT > 3.7) ui.count.hidden = true;
  }

  if (game.mode === 'play') {
    game.time = Math.max(0, game.time - dt);
    ui.timer.textContent = Math.ceil(game.time);
    ui.timerBox.classList.toggle('low', game.time <= 10);
    const allDone = player.state === 'done' && game.shots.every((s) => s.resolved || s.made);
    if (game.time <= 0 || allDone) {
      if (game.time <= 0) { sfx.buzzer(); showMsg('Buzzer!', true); }
      game.mode = 'ending'; game.overT = 0;
      if (player.state !== 'shoot' || player.released) {
        held.mesh.visible = held.money.visible = false;
        player.state = 'done';
      }
      highlightRack();
      localStorage.setItem('hoops.shot', '1');
      ui.hint.hidden = true;
    }
  } else if (game.mode === 'ending') {
    game.overT += dt;
    const flying = game.shots.some((s) => !s.resolved && !s.made);
    if ((!flying && game.overT > 1.4) || game.overT > 5) finishContest();
  }

  // tidy up old balls
  for (let i = game.shots.length - 1; i >= 0; i--) {
    const s = game.shots[i];
    if ((s.resolved || s.made) && s.age > 6) { removeShot(s); game.shots.splice(i, 1); }
  }
  for (const s of game.shots) {
    const p = s.body.translation(), q = s.body.rotation();
    s.mesh.position.set(p.x, p.y, p.z);
    s.mesh.quaternion.set(q.x, q.y, q.z, q.w);
  }
}

function finishContest() {
  game.mode = 'over';
  held.mesh.visible = held.money.visible = false;
  const best = +localStorage.getItem(bestKey()) || 0;
  const isBest = game.score > best;
  if (isBest) localStorage.setItem(bestKey(), game.score);
  ui.over.querySelector('h1').textContent = game.time <= 0 ? 'Time!' : 'All racks done!';
  ui.final.textContent = `${game.score} / 30`;
  ui.rank.textContent = game.score >= 22 ? '👑 LEGEND!' : game.score >= 15 ? '⭐ ALL-STAR!' : game.score >= 8 ? '💪 STARTER!' : '🏀 ROOKIE — keep shooting!';
  ui.bestOver.textContent = isBest ? '🎉 New best score!' : `🏅 Best: ${best} / 30`;
  ui.over.hidden = false;
  crowd.cheer = 2.5; sfx.cheer(true);
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), acc = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * game.timeScale;
  last = now;
  if (world) {
    acc += dt;
    while (acc >= STEP) { physicsStep(); acc -= STEP; }
    updateGame(dt);
  }
  if (game.mode !== 'menu' && game.mode !== 'loading') updatePlayer(dt);
  net?.update(dt);
  if (crowd) {
    if (crowd.cheer > 0) crowd.cheer -= dt;
    setCrowd(now / 1000);
  }
  updateCamera(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- boot
game.mode = 'loading';
buildCourt();
buildHoop();
buildArena();
buildRacks();
requestAnimationFrame(loop);
(async () => {
  try {
    ui.loadText.textContent = 'Pumping up the balls 🏀';
    await RAPIER.init();
    buildPhysics();
    ui.loadText.textContent = 'Lacing up sneakers 👟';
    await loadPlayer();
    player.pos.copy(RACK_SPOTS[2]);
    updatePlayer(0);
    game.mode = 'menu';
    ui.loading.hidden = true;
    ui.menu.hidden = false;
    refreshMenu();
    window.__hoops = { game, player, world, camera, THREE }; // handy for debugging
  } catch (e) {
    console.error(e);
    ui.loadText.textContent = 'Oops, something broke. Try reloading! (' + e.message + ')';
  }
})();
