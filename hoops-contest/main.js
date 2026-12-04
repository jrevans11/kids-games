// Dunk & 3-Point Contest — 3-point mode (the Dunk Contest lives in dunk.js)
// Three.js graphics, Rapier ball physics, Mixamo characters, 2K-style timing shot.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildArena } from './arena.js';
import { loadRoster, createCharacter, rosterKey } from './characters.js';
import { setCurrent } from '/players/players.js';
import { setupGamepad } from './gamepad.js';
import { createDunkMode } from './dunk.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- constants
const G = 9.81;
const BALL_R = 0.12;
const RIM_Y = 3.05, RIM_R = 0.2286, RIM_TUBE = 0.011;
const BOARD_W = 1.83, BOARD_H = 1.07, BOARD_T = 0.05, BOARD_BOTTOM = 2.9;
const BOARD_FRONT_Z = -(RIM_R + 0.15);
const BASELINE_Z = BOARD_FRONT_Z - 1.22;
const COURT_W = 15.24, HALF_LEN = 14.33;
const GAME_TIME = 60;
const UP = new THREE.Vector3(0, 1, 0);
const HOOP = new THREE.Vector3(0, RIM_Y, 0);
const STEP = 1 / 120;
const MAX_SCORE = 40;

// Shot timing (seconds after pressing SHOOT)
const T_SET = 0.2, T_RAISE = 0.38, T_APEX = 0.48, JUMP_START = 0.1, JUMP_LEN = 0.76, JUMP_H = 0.38;
const T_FULL = T_APEX / 0.88;            // meter is full a little after the top of the jump
const T_FORCE = T_FULL + 0.2;            // held too long: the ball goes anyway
const LEVELS = {
  rookie: { name: 'Rookie', zone: 0.065 },
  pro: { name: 'Pro', zone: 0.038 },
  legend: { name: 'Legend', zone: 0.016 },
};
const NEAR_BAND = 0.08;                  // just outside the green = rim out; further = airball

const R3 = 7.24 + 0.38, D45 = Math.PI / 4;
const RACK_SPOTS = [
  new THREE.Vector3(-6.95, 0, 0.45),
  new THREE.Vector3(-R3 * Math.sin(D45), 0, R3 * Math.cos(D45)),
  new THREE.Vector3(0, 0, R3),
  new THREE.Vector3(R3 * Math.sin(D45), 0, R3 * Math.cos(D45)),
  new THREE.Vector3(6.95, 0, 0.45),
];
const SPOT_NAMES = ['Left corner', 'Left wing', 'Top of the key', 'Right wing', 'Right corner'];
// Deep shots: one ball each, worth 3, about 5 ft behind the arc between the wings and the top
const RD = 7.24 + 1.52 + 0.3, D22 = Math.PI / 8;
const STATIONS = [
  { pos: RACK_SPOTS[0], rack: 0, n: 5 },
  { pos: RACK_SPOTS[1], rack: 1, n: 5 },
  { pos: new THREE.Vector3(-RD * Math.sin(D22), 0, RD * Math.cos(D22)), deep: true, n: 1 },
  { pos: RACK_SPOTS[2], rack: 2, n: 5 },
  { pos: new THREE.Vector3(RD * Math.sin(D22), 0, RD * Math.cos(D22)), deep: true, n: 1 },
  { pos: RACK_SPOTS[3], rack: 3, n: 5 },
  { pos: RACK_SPOTS[4], rack: 4, n: 5 },
];
const LAST = STATIONS.length - 1;

// ---------------------------------------------------------------- DOM
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), timer: $('timer'), timerBox: $('timerBox'), score: $('score'), racks: $('racks'),
  msg: $('msg'), hint: $('hint'), count: $('count'), shoot: $('shootBtn'),
  tmeter: $('tmeter'), tFill: document.querySelector('#tmeter .fill'), tZone: document.querySelector('#tmeter .zone'), tLabel: $('tLabel'),
  loading: $('loading'), loadText: $('loadText'), menu: $('menu'), over: $('over'), select: $('select'), money: $('money'),
  final: $('final'), rank: $('rank'), bestMenu: $('bestMenu'), bestOver: $('bestOver'),
  pName: $('pName'), pLoad: $('pLoad'), spots: $('spots'), moneyGo: $('moneyGo'), moneyPick: $('moneyPick'),
  pause: $('pause'),
};

// ---------------------------------------------------------------- renderer / scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 160);
camera.position.set(0, 6, 14);
function onResize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1.3 ? 68 : 55;
  camera.updateProjectionMatrix();
}
addEventListener('resize', onResize);
onResize();

const arena = buildArena(scene, renderer, { BASELINE_Z, COURT_W, HALF_LEN });

// ---------------------------------------------------------------- balls
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function drawSeams(g, w, h, color, width) {
  g.strokeStyle = color; g.lineWidth = width;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  for (const x of [0, w / 2, w]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (const cx of [w / 4, 3 * w / 4]) for (const s of [-1, 1]) {
    g.beginPath();
    for (let y = 0; y <= h; y += 4) {
      const x = cx + s * 58 * Math.cos((y / h - 0.5) * Math.PI);
      y === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }
}
const ballTex = canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#d9621a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.09)' : 'rgba(255,190,120,.10)';
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  drawSeams(g, w, h, '#1b0f07', 5);
});
const moneyTex = canvasTex(512, 256, (g, w, h) => {
  const cols = ['#d61f2c', '#ffffff', '#1d4ed8', '#ffffff'];
  cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * w / 4, 0, w / 4, h); });
  g.fillStyle = '#ffffff';
  const star = (x, y, r) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.fill();
  };
  for (let i = 0; i < 6; i++) star(w / 2 + 30 + (i % 3) * 32, 40 + Math.floor(i / 3) * 150 + (i % 2) * 20, 13);
  g.fillStyle = '#d61f2c';
  for (let i = 0; i < 5; i++) star(w / 4 + 20 + (i % 2) * 40, 30 + i * 46, 10);
  drawSeams(g, w, h, '#ffc629', 7);
});
let BALL_GEO = new THREE.SphereGeometry(BALL_R, 24, 16), MONEY_GEO = BALL_GEO;
let BALL_MAT = new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.78, envMapIntensity: 0.4 });
let DEEP_MAT = new THREE.MeshPhysicalMaterial({ map: ballTex, color: 0x8fd8ff, roughness: 0.35, clearcoat: 1, emissive: 0x0a3a99, emissiveIntensity: 0.5 });
let MONEY_MAT = new THREE.MeshPhysicalMaterial({
  map: moneyTex, roughness: 0.3, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05,
  emissive: 0xffffff, emissiveMap: moneyTex, emissiveIntensity: 0.18,
});
const haloMat = new THREE.SpriteMaterial({
  map: canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,230,120,.0)'); gr.addColorStop(0.35, 'rgba(255,220,90,.55)'); gr.addColorStop(1, 'rgba(255,200,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4;
      g.beginPath(); g.moveTo(w / 2 - Math.cos(a) * 60, h / 2 - Math.sin(a) * 60); g.lineTo(w / 2 + Math.cos(a) * 60, h / 2 + Math.sin(a) * 60); g.stroke();
    }
  }),
  blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
});
function ballMesh(money = false) {
  const m = new THREE.Mesh(BALL_GEO, BALL_MAT);
  m.castShadow = true;
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(0.62);
  m.add(halo);
  m.userData.halo = halo;
  setMoney(m, money);
  return m;
}
// kind: false = normal, true = money ball, 'deep' = deep 3-pointer
function setMoney(m, kind) {
  m.geometry = kind === true ? MONEY_GEO : BALL_GEO;
  m.material = kind === 'deep' ? DEEP_MAT : kind ? MONEY_MAT : BALL_MAT;
  m.userData.halo.visible = !!kind;
  m.userData.kind = kind;
}
// Real ball model (Sketchfab): classic for normal balls, the second colorway for money balls
function floatGeo(src, matrix) {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) {
    const a = src.attributes[k];
    if (!a) continue;
    const n = a.itemSize, arr = new Float32Array(a.count * n), get = [a.getX, a.getY, a.getZ, a.getW];
    for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) arr[i * n + c] = get[c].call(a, i);
    g.setAttribute(k, new THREE.BufferAttribute(arr, n));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  g.applyMatrix4(matrix);
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3()), sz = g.boundingBox.getSize(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  const k = (2 * BALL_R) / Math.max(sz.x, sz.y, sz.z);
  g.scale(k, k, k);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
async function loadRealBall() {
  const gl = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('assets/sketchfab/basketball.glb');
  gl.scene.updateMatrixWorld(true);
  const pick = (re) => {
    let best = null;
    gl.scene.traverse((o) => {
      if (o.isMesh && re.test(o.material.name) && (!best || o.geometry.attributes.position.count > best.geometry.attributes.position.count)) best = o;
    });
    return best;
  };
  const a = pick(/default/i), b = pick(/colorway/i);
  if (!a) return;
  BALL_GEO = floatGeo(a.geometry, a.matrixWorld);
  BALL_MAT = a.material; BALL_MAT.envMapIntensity = 0.5;
  DEEP_MAT = a.material.clone();
  DEEP_MAT.color.set(0x8fd8ff);
  if (DEEP_MAT.emissive) { DEEP_MAT.emissive.set(0x0a3a99); DEEP_MAT.emissiveIntensity = 0.6; }
  if (b) {
    MONEY_GEO = floatGeo(b.geometry, b.matrixWorld);
    MONEY_MAT = b.material;
    if (MONEY_MAT.emissive) { MONEY_MAT.emissive.set(0x332200); }
  } else MONEY_GEO = BALL_GEO;
  refreshRackInstances();
  dressRacks();
  setMoney(held.mesh, held.mesh.userData.kind);
}

// ---------------------------------------------------------------- hoop + net
let net;
function buildHoop() {
  const orange = new THREE.MeshStandardMaterial({ color: 0xff4f12, roughness: 0.35, metalness: 0.5 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.45, metalness: 0.6 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x1f4fd1, roughness: 0.7 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, RIM_TUBE, 8, 40), orange);
  rim.rotation.x = Math.PI / 2; rim.position.copy(HOOP); rim.castShadow = true;
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.16), orange);
  bracket.position.set(0, RIM_Y - 0.02, BOARD_FRONT_Z + 0.08);
  const boardCY = BOARD_BOTTOM + BOARD_H / 2;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W, BOARD_H, BOARD_T),
    new THREE.MeshPhysicalMaterial({ color: 0xdff0ff, transparent: true, opacity: 0.22, roughness: 0.02, metalness: 0, depthWrite: false }));
  glass.position.set(0, boardCY, BOARD_FRONT_Z - BOARD_T / 2);
  const lines = canvasTex(732, 428, (g, w, h) => {
    const s = w / BOARD_W, lw = 0.05 * s;
    g.strokeStyle = '#fff'; g.lineWidth = lw;
    g.strokeRect(lw / 2, lw / 2, w - lw, h - lw);
    const iw = 0.59 * s, ih = 0.45 * s, bottom = h - (RIM_Y - BOARD_BOTTOM) * s;
    g.strokeRect(w / 2 - iw / 2, bottom - ih, iw, ih);
  });
  const marks = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), new THREE.MeshBasicMaterial({ map: lines, transparent: true, depthWrite: false }));
  marks.position.set(0, boardCY, BOARD_FRONT_Z + 0.002);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W + 0.06, 0.08, BOARD_T + 0.06), pad);
  frame.position.set(0, BOARD_BOTTOM - 0.02, BOARD_FRONT_Z - BOARD_T / 2);
  const shotClock = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.35, 0.3), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  shotClock.position.set(0, BOARD_BOTTOM + BOARD_H + 0.25, BOARD_FRONT_Z - 0.2);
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
  scene.add(bracket, glass, marks, frame, shotClock, base, pole, arm, armPad);
  // rim + net hang on a pivot at the back of the rim, so a slam can bend the rim down
  const zb = -RIM_R - 0.02, pivot = new THREE.Group();
  pivot.position.set(0, RIM_Y, zb);
  rim.position.set(0, 0, -zb);
  pivot.add(rim);
  net = makeNet();
  net.mesh.position.set(0, -RIM_Y, -zb);
  pivot.add(net.mesh);
  scene.add(pivot);
  hoopFx.pivot = pivot;
}
const hoopFx = { pivot: null };
function makeNet() {
  const N = 14, ROWS = 6, DEPTH = 0.44, BOT_R = 0.14;
  let swishWave = 0;
  const sway = new THREE.Vector3();
  const vtx = (i, j, swish) => {
    const k = j / ROWS;
    const ang = ((i + (j % 2) * 0.5) / N) * Math.PI * 2;
    let r = RIM_R + (BOT_R - RIM_R) * Math.pow(k, 0.8);
    r *= 1 + swish * Math.exp(-((k - swishWave) ** 2) * 18) * 0.55;
    return [Math.cos(ang) * r + sway.x * k, RIM_Y - k * DEPTH + swish * 0.05 * k, Math.sin(ang) * r + sway.z * k];
  };
  const pos = new Float32Array(N * ROWS * 2 * 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff }));
  const st = { t: 9, power: 0 };
  function rebuild() {
    let o = 0;
    const swish = st.t < 1 ? st.power * (1 - st.t) : 0;
    swishWave = Math.min(1.2, st.t * 2.2);
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < N; i++) {
      const a = vtx(i, j, swish);
      for (const n of j % 2 === 0 ? [i - 1, i] : [i, i + 1]) {
        pos.set(a, o); pos.set(vtx((n + N) % N, j + 1, swish), o + 3); o += 6;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeBoundingSphere();
  }
  rebuild();
  return {
    mesh,
    swish(power, dir) { st.t = 0; st.power = power; sway.set(dir.x, 0, dir.z).multiplyScalar(0.08); },
    update(dt) { if (st.t > 1.5) return; st.t += dt; sway.multiplyScalar(Math.exp(-4 * dt)); rebuild(); },
  };
}

// ---------------------------------------------------------------- racks
const racks = [];
// One reusable 3-point rack: black powder-coat frame (one merged mesh), two rails sloped down
// toward the pick-up end, an end-stop arch at each end, a bottom stretcher, feet and casters.
// Balls are two shared InstancedMeshes (classic + money design) for all five racks.
const rackBlack = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.3, metalness: 0.9 });
const rackGold = new THREE.MeshStandardMaterial({ color: 0xffc629, roughness: 0.3, metalness: 0.9, emissive: 0x332200 });
const RACK = { y0: 0.95, slope: 0.04, gap: 0.08, tube: 0.015, z0: -0.52, step: 0.26, len: 1.44 };
RACK.sit = Math.sqrt((BALL_R + RACK.tube) ** 2 - RACK.gap ** 2);   // ball centre above the rail line
const railY = (z) => RACK.y0 + z * RACK.slope;
const slotPos = (slot, out = new THREE.Vector3()) => {
  const z = RACK.z0 + slot * RACK.step;
  return out.set(0, railY(z) + RACK.sit, z);
};
function rackFrameGeometry() {
  const parts = [], m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const T = RACK.tube, zA = RACK.z0 - BALL_R - T, zB = RACK.z0 + 4 * RACK.step + BALL_R + 0.06;
  const add = (geo, pos, rot) => {
    q.setFromEuler(rot || new THREE.Euler());
    parts.push(geo.applyMatrix4(m.compose(pos, q, new THREE.Vector3(1, 1, 1))));
  };
  const tubeZ = (len, x, y, z, tilt = 0) => add(new THREE.CylinderGeometry(T, T, len, 6), new THREE.Vector3(x, y, z), new THREE.Euler(Math.PI / 2 - tilt, 0, 0));
  const railLen = zB - zA, railMid = (zA + zB) / 2;
  for (const x of [-RACK.gap, RACK.gap]) tubeZ(railLen / Math.cos(Math.atan(RACK.slope)), x, railY(railMid), railMid, Math.atan(RACK.slope));
  for (const z of [zA, zB]) {
    const top = railY(z) + 0.13;
    for (const x of [-RACK.gap, RACK.gap]) add(new THREE.CylinderGeometry(T, T, top - 0.08, 6), new THREE.Vector3(x, 0.08 + (top - 0.08) / 2, z));
    add(new THREE.TorusGeometry(RACK.gap, T, 5, 10, Math.PI), new THREE.Vector3(0, top, z));        // end-stop arch
    add(new THREE.CylinderGeometry(T * 1.3, T * 1.3, 0.42, 6), new THREE.Vector3(0, 0.08, z), new THREE.Euler(0, 0, Math.PI / 2)); // foot
    for (const x of [-0.19, 0.19]) {
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 5), new THREE.Vector3(x, 0.055, z));        // caster stem
      add(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 8), new THREE.Vector3(x, 0.032, z), new THREE.Euler(0, 0, Math.PI / 2)); // wheel
    }
  }
  tubeZ(zB - zA, 0, 0.22, railMid);                                                                    // bottom stretcher
  for (const z of [zA, zB]) add(new THREE.CylinderGeometry(T, T, 0.14, 6), new THREE.Vector3(0, 0.15, z)); // stretcher drop
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}
const RACK_BALLS = 25;
let rackInst = null;           // { normal, money } InstancedMesh
const _m4 = new THREE.Matrix4(), _zero = new THREE.Matrix4().makeScale(0, 0, 0);
function makeRackInstances() {
  const mk = (geo, mat) => {
    const im = new THREE.InstancedMesh(geo, mat, RACK_BALLS);
    im.castShadow = true; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < RACK_BALLS; i++) im.setMatrixAt(i, _zero);
    scene.add(im);
    return im;
  };
  rackInst = { normal: mk(BALL_GEO, BALL_MAT), money: mk(MONEY_GEO, MONEY_MAT) };
}
function refreshRackInstances() {      // after the real ball model loads
  rackInst.normal.geometry = BALL_GEO; rackInst.normal.material = BALL_MAT;
  rackInst.money.geometry = MONEY_GEO; rackInst.money.material = MONEY_MAT;
}
function syncRackBalls() {
  for (const r of racks) {
    if (r.deep) continue;
    for (const b of r.balls) {
      const n = b.userData.inst;
      if (b.visible) { b.updateWorldMatrix(true, false); _m4.copy(b.matrixWorld); } else _m4.copy(_zero);
      rackInst.money.setMatrixAt(n, b.visible && b.userData.kind ? _m4 : _zero);
      rackInst.normal.setMatrixAt(n, b.visible && !b.userData.kind ? _m4 : _zero);
    }
  }
  rackInst.normal.instanceMatrix.needsUpdate = rackInst.money.instanceMatrix.needsUpdate = true;
}
// a ball was taken: the ones behind it roll forward one slot
function rollRack(r) {
  let moved = false;
  const left = r.balls.filter((b) => !b.userData.taken);
  left.forEach((b, k) => { if (b.userData.slot !== k) { b.userData.slot = k; moved = true; } });
  if (moved) { setTimeout(() => sfx.roll(), 60); setTimeout(() => sfx.clunk(), 380); }
}
function updateRacks(dt) {
  for (const r of racks) {
    if (r.deep) continue;
    for (const b of r.balls) {
      const target = slotPos(b.userData.slot, _a);
      const dz = target.z - b.position.z;
      if (Math.abs(dz) < 1e-4) continue;
      const step = Math.sign(dz) * Math.min(Math.abs(dz), 1.1 * dt);
      b.position.z += step;
      b.position.y = railY(b.position.z) + RACK.sit;
      b.rotateX(step / BALL_R);
    }
  }
  if (rackInst) syncRackBalls();
}
function buildRacks() {
  const frameGeo = rackFrameGeometry();
  const pedGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.0, 16);
  const pedMat = new THREE.MeshStandardMaterial({ color: 0x1f8fff, roughness: 0.3, metalness: 0.6, emissive: 0x0a2a66 });
  makeRackInstances();
  let inst = 0;
  STATIONS.forEach((st) => {
    const spot = st.pos;
    const f = HOOP.clone().setY(0).sub(spot).normalize();
    const r = new THREE.Vector3().crossVectors(f, UP);
    const g = new THREE.Group();
    g.position.copy(spot).addScaledVector(r, -0.78).addScaledVector(f, 0.15);
    g.rotation.y = Math.atan2(f.x, f.z);
    if (st.deep) {   // long-shot pedestal (unchanged)
      const ped = new THREE.Mesh(pedGeo, pedMat);
      ped.position.y = 0.5; ped.castShadow = true; g.add(ped);
      const b = ballMesh('deep');
      b.position.set(0, 1.12, 0);
      g.add(b);
      scene.add(g);
      racks.push({ group: g, balls: [b], frame: null, deep: true });
      return;
    }
    const frame = new THREE.Mesh(frameGeo, rackBlack);
    frame.castShadow = true;
    g.add(frame);
    const balls = [];
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Object3D();       // placeholder; drawn by the shared InstancedMesh
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(0.62);
      b.add(halo);
      b.userData = { halo, inst: inst++, slot: i, kind: false, taken: false, spin: Math.random() * Math.PI * 2 };
      g.add(b); balls.push(b);
    }
    scene.add(g);
    racks.push({ group: g, balls, frame });
  });
}
const isMoney = (st, i) => (STATIONS[st].deep ? 'deep' : STATIONS[st].rack === game.moneyRack || i === 4);
const ballPts = (kind) => (kind === 'deep' ? 3 : kind ? 2 : 1);
function dressRacks() {
  racks.forEach((r, ri) => {
    if (r.deep) { r.balls[0].visible = true; setMoney(r.balls[0], 'deep'); return; }
    r.frame.material = STATIONS[ri].rack === game.moneyRack ? rackGold : rackBlack;
    r.balls.forEach((b, i) => {
      const kind = isMoney(ri, i);
      Object.assign(b.userData, { kind, slot: i, taken: false });
      b.userData.halo.visible = !!kind;
      b.visible = true;
      slotPos(i, b.position);
      b.rotation.set(b.userData.spin, b.userData.spin * 0.7, 0);
    });
  });
  if (rackInst) syncRackBalls();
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
  add(box(40, 0.5, 40, 0, -0.5, 0).setRestitution(0.85).setFriction(0.8), 'floor');
  add(box(BOARD_W / 2, BOARD_H / 2, BOARD_T / 2, 0, BOARD_BOTTOM + BOARD_H / 2, BOARD_FRONT_Z - BOARD_T / 2).setRestitution(0.5).setFriction(0.35), 'board');
  add(box(0.07, 0.025, 0.08, 0, RIM_Y - 0.02, BOARD_FRONT_Z + 0.08).setRestitution(0.3), 'rim');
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
  const wx = COURT_W / 2 + 3.2, wz0 = arena.Z_END + 0.2;
  add(box(0.5, 6, 30, -wx - 0.5, 6, 10), 'wall');
  add(box(0.5, 6, 30, wx + 0.5, 6, 10), 'wall');
  add(box(wx + 1, 6, 0.5, 0, 6, wz0 - 0.5), 'wall');
  add(box(wx + 1, 6, 0.5, 0, 6, 16), 'wall');
}

// ---------------------------------------------------------------- sound (synthesized)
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
  loadSamples();
  return actx;
}
// Kenney sound files (synth sounds stay as a backup until these load)
const SND = 'assets/kenney/sounds/';
const five = (n) => [0, 1, 2, 3, 4].map((i) => `impact/${n}_00${i}.mp3`);
const SAMPLE_FILES = {
  bounce: five('impactSoft_heavy'), rim: five('impactMetal_light'), board: five('impactWood_heavy'),
  squeak: five('footstep_wood'), roll: five('impactSoft_medium'), clunk: five('impactPlank_medium'), click: ['interface/click_001.mp3'],
  hit: ['jingles/jingles_HIT00.mp3'], hitBig: ['jingles/jingles_HIT05.mp3'], win: ['jingles/jingles_SAX00.mp3'], best: ['jingles/jingles_SAX04.mp3'],
  '1': ['announcer/1.mp3'], '2': ['announcer/2.mp3'], '3': ['announcer/3.mp3'], begin: ['announcer/begin.mp3'], ready: ['announcer/ready.mp3'],
  time: ['announcer/time.mp3'], you_win: ['announcer/you_win.mp3'], game_over: ['announcer/game_over.mp3'],
  rimBig: five('impactMetal_heavy'), thud: five('impactPunch_heavy'), flawless_victory: ['announcer/flawless_victory.mp3'],
  round_1: ['announcer/round_1.mp3'], round_2: ['announcer/round_2.mp3'], round_3: ['announcer/round_3.mp3'],
  round_4: ['announcer/round_4.mp3'], round_5: ['announcer/round_5.mp3'],
};
const samples = {};
function loadSamples() {
  for (const [key, files] of Object.entries(SAMPLE_FILES)) {
    samples[key] = [];
    for (const f of files) {
      fetch(SND + f).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(f)))
        .then((ab) => new Promise((ok, no) => actx.decodeAudioData(ab, ok, no)))
        .then((buf) => samples[key].push(buf)).catch(() => {});
    }
  }
}
function sample(key, vol = 1, rate = 1) {
  const list = samples[key];
  if (!actx || !list || !list.length) return false;
  const src = actx.createBufferSource(), g = actx.createGain();
  src.buffer = list[Math.floor(Math.random() * list.length)];
  src.playbackRate.value = rate;
  g.gain.value = vol;
  src.connect(g).connect(master); src.start();
  return true;
}
function env(g, t0, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
}
function tone(freq, dur, vol, type = 'sine', freqEnd) {
  if (!actx) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  env(g, t, 0.005, vol, dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol, type, f0, f1, attack = 0.005) {
  if (!actx) return;
  const t = actx.currentTime, s = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  fl.type = type; fl.frequency.setValueAtTime(f0, t);
  if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, attack, vol, dur);
  s.connect(fl).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.05);
}
const synth = {
  bounce: (v) => { tone(140, 0.14, 0.5 * v, 'sine', 55); noise(0.05, 0.15 * v, 'lowpass', 900); },
  rim: (v) => { for (const [f, a] of [[520, 1], [1240, 0.6], [2110, 0.35]]) tone(f, 0.35, 0.22 * v * a, 'triangle'); },
  board: (v) => { tone(95, 0.18, 0.45 * v, 'sine', 60); noise(0.09, 0.25 * v, 'bandpass', 700); },
  click: () => tone(660, 0.06, 0.12, 'triangle'),
};
const sfx = {
  bounce: (v) => sample('bounce', 0.25 + 0.9 * v, rand(0.9, 1.1)) || synth.bounce(v),
  rim: (v) => sample('rim', 0.2 + 0.8 * v, rand(0.95, 1.1)) || synth.rim(v),
  board: (v) => sample('board', 0.25 + 0.8 * v, rand(0.9, 1.05)) || synth.board(v),
  click: () => sample('click', 0.6) || synth.click(),
  roll: () => sample('roll', 0.35, rand(0.8, 0.95)),
  clunk: () => sample('clunk', 0.4, rand(0.95, 1.1)),
  squeak: () => { sample('squeak', 0.7, 1.2); setTimeout(() => sample('squeak', 0.5, 1.35), 160); },
  say: (word) => sample(word, 1),
  jingle: (big, best) => sample(best ? 'best' : big ? 'win' : 'hit', 0.45),
  swish: () => noise(0.32, 0.35, 'bandpass', 4200, 1800, 0.03),
  release: () => noise(0.12, 0.08, 'highpass', 2500),
  green: () => { tone(988, 0.12, 0.15, 'square'); setTimeout(() => tone(1319, 0.18, 0.15, 'square'), 70); },
  cheer: (big) => noise(big ? 2.4 : 1.4, big ? 0.34 : 0.2, 'bandpass', 1300, 900, 0.25),
  aww: () => noise(0.9, 0.12, 'lowpass', 600, 250, 0.1),
  beep: (hi) => tone(hi ? 880 : 520, hi ? 0.45 : 0.18, 0.3, 'square'),
  buzzer: () => { tone(190, 1.0, 0.25, 'sawtooth'); tone(193, 1.0, 0.2, 'square'); },
  // dunk: rim clang + backboard + body thump (rate < 1 = deep slow-motion version for the replay)
  slam: (rate = 1) => {
    if (!sample('rimBig', 1, rate * rand(0.95, 1.05))) synth.rim(1);
    sample('board', 0.7, rate * 0.9) || synth.board(1);
    sample('thud', 0.6, rate * 0.85);
  },
  land: () => { sample('bounce', 0.5, 0.7); sample('squeak', 0.4, 1.1); },
  crowdRoar: (dur, vol) => crowdRoar(dur, vol),
};

// A big arena crowd, synthesized: a roar, "aaah" voices, applause and a few whistles.
let clapBuf = null;
function makeClapBuf() {
  const sr = actx.sampleRate, n = sr * 2, b = actx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let k = 0; k < 300; k++) {
    const at = Math.floor(Math.random() * n), len = Math.floor(sr * (0.005 + Math.random() * 0.01)), amp = 0.3 + Math.random() * 0.7;
    for (let i = 0; i < len; i++) d[(at + i) % n] += (Math.random() * 2 - 1) * amp * Math.exp(-i / (len * 0.3));
  }
  return b;
}
function crowdRoar(dur = 4, vol = 0.6) {
  if (!actx) return;
  const t = actx.currentTime, end = t + dur + 0.1, out = actx.createGain();
  out.connect(master);
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(vol, t + 0.15);
  out.gain.setValueAtTime(vol, t + dur * 0.4);
  out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const loop = (buf, rate) => { const s = actx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(t, Math.random()); s.stop(end); return s; };
  const filt = (type, f, q) => { const b = actx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const gain = (v) => { const g = actx.createGain(); g.gain.value = v; return g; };
  loop(noiseBuf, 1).connect(filt('bandpass', 480, 0.5)).connect(gain(1.2)).connect(out);
  loop(noiseBuf, 0.97).connect(filt('bandpass', 1500, 0.7)).connect(gain(0.45)).connect(out);
  const voices = gain(0.045);
  voices.connect(filt('bandpass', 750, 1.6)).connect(out);
  voices.connect(filt('bandpass', 1150, 3)).connect(out);
  for (let i = 0; i < 14; i++) {
    const o = actx.createOscillator(), f0 = 170 + Math.random() * 190;
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * (1.05 + Math.random() * 0.15), t + 0.5);
    o.frequency.linearRampToValueAtTime(f0 * (0.9 + Math.random() * 0.1), t + dur);
    o.connect(voices); o.start(t); o.stop(end);
  }
  if (!clapBuf) clapBuf = makeClapBuf();
  loop(clapBuf, 1).connect(filt('highpass', 900, 0.7)).connect(gain(0.9)).connect(out);
  for (let i = 0; i < 3; i++) {
    const o = actx.createOscillator(), g = actx.createGain(), ts = t + 0.2 + Math.random() * dur * 0.5;
    o.frequency.setValueAtTime(1900 + Math.random() * 500, ts);
    o.frequency.linearRampToValueAtTime(2700 + Math.random() * 600, ts + 0.25);
    o.frequency.linearRampToValueAtTime(2300, ts + 0.6);
    g.gain.setValueAtTime(0.0001, ts);
    g.gain.exponentialRampToValueAtTime(0.05, ts + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, ts + 0.65);
    o.connect(g).connect(out); o.start(ts); o.stop(ts + 0.7);
  }
}

// ---------------------------------------------------------------- hot-streak flames (one Points draw call)
const FX_N = 220;
const fx = {
  pos: new Float32Array(FX_N * 3).fill(-99), col: new Float32Array(FX_N * 3), vel: new Float32Array(FX_N * 3),
  base: new Float32Array(FX_N * 3), life: new Float32Array(FX_N), max: new Float32Array(FX_N).fill(1), i: 0,
};
const fxGeo = new THREE.BufferGeometry();
fxGeo.setAttribute('position', new THREE.BufferAttribute(fx.pos, 3));
fxGeo.setAttribute('color', new THREE.BufferAttribute(fx.col, 3));
const fxTex = new THREE.TextureLoader().load('assets/kenney/particles/flame_02.webp');
const fxPts = new THREE.Points(fxGeo, new THREE.PointsMaterial({
  size: 0.34, map: fxTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}));
fxPts.frustumCulled = false;
scene.add(fxPts);
function fxEmit(p, vx, vy, vz, r, g, b, life) {
  const i = fx.i, k = i * 3;
  fx.i = (i + 1) % FX_N;
  fx.pos[k] = p.x; fx.pos[k + 1] = p.y; fx.pos[k + 2] = p.z;
  fx.vel[k] = vx; fx.vel[k + 1] = vy; fx.vel[k + 2] = vz;
  fx.base[k] = r; fx.base[k + 1] = g; fx.base[k + 2] = b;
  fx.life[i] = fx.max[i] = life;
}
function fxTrail(p) {
  for (let n = 0; n < 2; n++) fxEmit(p, rand(-0.3, 0.3), rand(0.2, 0.8), rand(-0.3, 0.3), 1, rand(0.35, 0.6), 0.1, rand(0.25, 0.45));
}
function fxBurst(p, n) {
  for (let j = 0; j < n; j++) {
    const a = Math.random() * Math.PI * 2, sp = rand(1, 3.2);
    fxEmit(p, Math.cos(a) * sp, rand(0.5, 3), Math.sin(a) * sp, 1, rand(0.6, 0.9), 0.25, rand(0.5, 0.9));
  }
}
function updateFx(dt) {
  let any = false;
  for (let i = 0; i < FX_N; i++) {
    if (fx.life[i] <= 0) continue;
    any = true;
    const k = i * 3;
    fx.life[i] -= dt;
    const f = Math.max(0, fx.life[i] / fx.max[i]);
    fx.vel[k + 1] += 1.2 * dt;
    for (let c = 0; c < 3; c++) { fx.pos[k + c] += fx.vel[k + c] * dt; fx.col[k + c] = fx.base[k + c] * f; }
  }
  if (any || fx.dirty) { fxGeo.attributes.position.needsUpdate = fxGeo.attributes.color.needsUpdate = true; }
  fx.dirty = any;
}

// ---------------------------------------------------------------- player + IK
const player = {
  root: new THREE.Group(), char: null, hs: 1,
  pos: new THREE.Vector3(), yaw: 0, jump: 0,
  state: 'idle', t: 0, rack: 0, ball: 0, released: false, tRel: 0,
  moveFrom: null, moveTo: null, moveDur: 1,
};
scene.add(player.root);
const held = { mesh: ballMesh(false), pos: new THREE.Vector3(), from: new THREE.Vector3(), visible: false };
held.mesh.visible = false;
scene.add(held.mesh);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _fl = new THREE.Vector3();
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
  const c = player.char;
  if (!c || w <= 0.001) return;
  const S = side === 'r' ? 'Right' : 'Left', b = c.bones;
  const upper = b[S + 'Arm'], lower = b[S + 'ForeArm'], hand = b[S + 'Hand'];
  if (!upper || !lower || !hand) return;
  const [la, lb] = c.armLen[side];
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
function flickWrist(dir, w) {
  const b = player.char?.bones;
  if (b?.RightHand && b.RightHandMiddle1 && w > 0.001) aimBone(b.RightHand, b.RightHandMiddle1, dir, w);
}

const charCache = new Map();
let roster = [], rosterIdx = 0;
async function getCharacter(i) {
  if (!charCache.has(i)) charCache.set(i, createCharacter(roster[i]));
  return charCache.get(i);
}
async function usePlayer(i) {
  const ch = await getCharacter(i);
  if (player.char) player.root.remove(player.char.root);
  player.char = ch;
  player.hs = (roster[i].height || 1.9) / 1.9;
  player.root.add(ch.root);
}

// ---------------------------------------------------------------- game state
const game = {
  mode: 'loading', time: GAME_TIME, score: 0, streak: 0, countT: 0, overT: 0, timeScale: 1, debugCam: null,
  level: localStorage.getItem('hoops.level') || 'rookie', moneyRack: -1, paused: false,
  shots: [], dots: [],
};
if (!LEVELS[game.level]) game.level = 'rookie';
const ballByCollider = new Map();
const input = { held: false, queued: false };

function buildRackHud() {
  ui.racks.innerHTML = '';
  game.dots = [];
  for (let r = 0; r < STATIONS.length; r++) {
    const g = document.createElement('div');
    g.className = 'rack' + (STATIONS[r].rack === game.moneyRack ? ' moneyrack' : '') + (STATIONS[r].deep ? ' deeprack' : '');
    const row = [];
    for (let i = 0; i < STATIONS[r].n; i++) {
      const d = document.createElement('div');
      const k = isMoney(r, i);
      d.className = 'dot' + (k === 'deep' ? ' deep' : k ? ' money' : '');
      if (k === 'deep') d.textContent = '3';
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
  void ui.msg.offsetWidth;
  ui.msg.className = 'show' + (miss ? ' miss' : '');
}
const facingAt = (p) => new THREE.Vector3(-p.x, 0, -p.z).normalize();

function resetGame() {
  for (const s of game.shots) removeShot(s);
  game.shots = [];
  game.time = GAME_TIME; game.score = 0; game.streak = 0;
  dressRacks();
  buildRackHud();
  ui.score.textContent = '0';
  ui.timer.textContent = GAME_TIME;
  ui.timerBox.classList.remove('low');
  player.rack = 0; player.ball = 0;
  player.pos.copy(RACK_SPOTS[0]);
  const f = facingAt(player.pos);
  player.yaw = Math.atan2(f.x, f.z);
  player.jump = 0;
  input.held = input.queued = false;
  startPickup();
  snapCamera();
}

function startPickup() {
  const rk = racks[player.rack], b = rk.balls[player.ball];
  b.getWorldPosition(held.from);
  b.visible = false;
  b.userData.taken = true;
  if (!rk.deep) rollRack(rk);
  setMoney(held.mesh, isMoney(player.rack, player.ball));
  held.mesh.visible = held.visible = true;
  held.pos.copy(held.from);
  player.state = 'pickup'; player.t = 0;
}

// body-relative frame + ball anchors
const F = new THREE.Vector3(), Rt = new THREE.Vector3();
function frame() { F.set(Math.sin(player.yaw), 0, Math.cos(player.yaw)); Rt.crossVectors(F, UP); }
function anchor(out, fwd, up, right) {
  return out.copy(player.pos).addScaledVector(F, fwd).addScaledVector(Rt, right).setY(player.pos.y + player.jump + up * player.hs);
}
const CHEST = [0.34, 1.18, 0.0], SETPT = [0.2, 2.02, 0.07], RELEASE = [0.3, 2.2, 0.05];
const ease = (t) => t * t * (3 - 2 * t);
const jumpAt = (t) => (t > JUMP_START && t < JUMP_START + JUMP_LEN ? Math.sin((Math.PI * (t - JUMP_START)) / JUMP_LEN) * JUMP_H : 0);
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
function faceHoop(dt, rate) {
  const f = facingAt(player.pos);
  player.yaw = lerpAngle(player.yaw, Math.atan2(f.x, f.z), 1 - Math.exp(-rate * dt));
}

function updatePlayer(dt) {
  player.t += dt;
  frame();
  const st = player.state;
  let runW = 0, ikW = 0, setMix = 0;

  if (st === 'showcase') {
    player.yaw = Math.sin(performance.now() / 1400) * 0.35;
  } else if (st === 'pickup') {
    const k = Math.min(1, player.t / 0.32);
    held.pos.lerpVectors(held.from, anchor(_a, ...CHEST), ease(k));
    ikW = Math.min(1, player.t / 0.08);
    faceHoop(dt, 16);
    if (k >= 1) {
      player.state = 'ready'; player.t = 0;
      if (input.held && input.queued && game.mode === 'play') { input.queued = false; startShot(); }
    }
  } else if (st === 'ready') {
    anchor(held.pos, CHEST[0], CHEST[1] + Math.sin(performance.now() / 260) * 0.03, CHEST[2]);
    ikW = 1;
    faceHoop(dt, 16);
  } else if (st === 'shoot') {
    const t = player.t;
    player.jump = jumpAt(t);
    faceHoop(dt, 16);
    if (!player.released) {
      ikW = 1;
      if (t < T_SET) {
        setMix = ease(t / T_SET);
        held.pos.lerpVectors(anchor(_a, ...CHEST), anchor(_b, ...SETPT), setMix);
      } else {
        setMix = 1;
        held.pos.lerpVectors(anchor(_a, ...SETPT), anchor(_b, ...RELEASE), ease(Math.min(1, (t - T_SET) / (T_RAISE - T_SET))));
      }
      if (t >= T_FORCE) releaseBall();
    } else {
      setMix = 1;
      const since = t - player.tRel;
      ikW = since < 0.3 ? 1 : Math.max(0, 1 - (since - 0.3) / 0.25);
      if (since > 0.35 && t > JUMP_START + JUMP_LEN) { player.jump = 0; nextBall(); }
    }
  } else if (st === 'move') {
    const k = Math.min(1, player.t / player.moveDur), e = ease(k);
    const a0 = Math.atan2(player.moveFrom.x, player.moveFrom.z), a1 = Math.atan2(player.moveTo.x, player.moveTo.z);
    const r0 = Math.hypot(player.moveFrom.x, player.moveFrom.z), r1 = Math.hypot(player.moveTo.x, player.moveTo.z);
    const a = a0 + (a1 - a0) * e, r = r0 + (r1 - r0) * e;
    const prev = player.pos.clone();
    player.pos.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    const mv = player.pos.clone().sub(prev);
    runW = k < 0.85 ? 1 : (1 - k) / 0.15;
    if (mv.lengthSq() > 1e-6 && k < 0.8) player.yaw = lerpAngle(player.yaw, Math.atan2(mv.x, mv.z), 1 - Math.exp(-14 * dt));
    else faceHoop(dt, 14);
    if (k >= 1) startPickup();
  } else {
    faceHoop(dt, 8);
  }

  player.root.position.set(player.pos.x, player.jump, player.pos.z);
  player.root.rotation.y = player.yaw;
  const c = player.char;
  if (!c) return syncHeld();
  c.actions.run.setEffectiveWeight(runW);
  c.actions.idle.setEffectiveWeight(1 - runW);
  c.mixer.update(dt);
  player.root.updateMatrixWorld(true);

  frame();
  if (held.visible && ikW > 0) {
    const sm = setMix;
    const rT = held.pos.clone().addScaledVector(Rt, 0.15 * (1 - sm) + 0.01 * sm)
      .addScaledVector(F, -0.04 * (1 - sm) - 0.1 * sm).addScaledVector(UP, -0.02 * (1 - sm) - 0.12 * sm);
    const lT = held.pos.clone().addScaledVector(Rt, -0.15).addScaledVector(F, -0.03).addScaledVector(UP, -0.02 * (1 - sm));
    const rP = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(Rt, 0.6 - 0.3 * sm).addScaledVector(F, -0.2 + 0.8 * sm);
    const lP = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(Rt, -0.7).addScaledVector(F, -0.2 + 0.4 * sm);
    armIK('r', rT, rP, ikW);
    armIK('l', lT, lP, ikW);
    flickWrist(_fl.copy(UP).multiplyScalar(0.4).addScaledVector(F, 0.6 - 0.9 * sm).normalize(), ikW * 0.6);
  } else if (st === 'shoot' && player.released && ikW > 0) {
    anchor(_b, RELEASE[0] + 0.3, RELEASE[1] - 0.05, RELEASE[2] + 0.12);
    armIK('r', _b, new THREE.Vector3().addScaledVector(UP, -0.6).addScaledVector(F, 0.6).addScaledVector(Rt, 0.3), ikW);
    anchor(_c, RELEASE[0] + 0.05, RELEASE[1] - 0.15, RELEASE[2] - 0.3);
    armIK('l', _c, new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(Rt, -0.7), ikW * 0.8);
    flickWrist(_fl.copy(F).multiplyScalar(0.5).addScaledVector(UP, -0.9).normalize(), ikW);
  }
  syncHeld();
}
function syncHeld() {
  held.mesh.position.copy(held.pos);
  held.mesh.rotation.y = player.yaw;
}

// ---------------------------------------------------------------- shooting (timing meter)
function startShot() {
  player.state = 'shoot'; player.t = 0; player.released = false;
  ui.hint.hidden = true;
  const z = LEVELS[game.level].zone;
  const c = T_APEX / T_FULL, hw = z / T_FULL;
  ui.tZone.style.bottom = (c - hw) * 100 + '%';
  ui.tZone.style.height = hw * 2 * 100 + '%';
  ui.tmeter.className = 'on';
  ui.tLabel.textContent = '';
  meter.hideAt = 0;
}

function solveVelocity(from, target, angleDeg) {
  const dx = target.x - from.x, dz = target.z - from.z, h = target.y - from.y;
  const d = Math.hypot(dx, dz), th = THREE.MathUtils.degToRad(angleDeg);
  const c = Math.cos(th);
  const v = Math.sqrt((G * d * d) / Math.max(2 * c * c * (d * Math.tan(th) - h), 0.01));
  return { v, th, dir: new THREE.Vector3(dx / d, 0, dz / d) };
}
const rand = (a, b) => a + Math.random() * (b - a);

function releaseBall() {
  if (player.released) return;
  player.released = true;
  player.tRel = player.t;
  const money = isMoney(player.rack, player.ball);
  held.mesh.visible = held.visible = false;

  // judge the release
  const zone = LEVELS[game.level].zone;
  const err = player.t - T_APEX, ae = Math.abs(err);
  const cls = ae <= zone ? 'green' : ae <= zone + NEAR_BAND ? 'rim' : 'air';
  const side = err < 0 ? 'early' : 'late';
  let along = 0, lateral = 0;
  if (cls === 'green') { along = (err / zone) * 0.04; lateral = rand(-0.015, 0.015); }
  else if (cls === 'rim') { along = (side === 'early' ? -1 : 1) * rand(0.24, 0.29); lateral = rand(-0.05, 0.05); }
  else if (side === 'early') { along = -rand(0.95, 1.35); lateral = rand(-0.2, 0.2); }
  else { along = rand(0.2, 0.45); lateral = (Math.random() < 0.5 ? -1 : 1) * rand(1.3, 1.6); }

  const from = held.pos.clone();
  const toHoop = HOOP.clone().setY(0).sub(_a.copy(from).setY(0)).normalize();
  const side3 = new THREE.Vector3().crossVectors(toHoop, UP);
  const target = HOOP.clone().addScaledVector(toHoop, along).addScaledVector(side3, lateral);
  const sol = solveVelocity(from, target, 52);
  const vel = sol.dir.clone().multiplyScalar(sol.v * Math.cos(sol.th)).addScaledVector(UP, sol.v * Math.sin(sol.th));
  const spin = new THREE.Vector3().crossVectors(sol.dir, UP).multiplyScalar(Math.PI * 2 * 2.2);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(from.x, from.y, from.z).setLinvel(vel.x, vel.y, vel.z)
    .setAngvel({ x: spin.x, y: spin.y, z: spin.z }).setCcdEnabled(true).setAngularDamping(0.3));
  const col = world.createCollider(RAPIER.ColliderDesc.ball(BALL_R).setDensity(86).setRestitution(0.8).setFriction(0.7)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
  const mesh = ballMesh(money);
  mesh.position.copy(from);
  scene.add(mesh);
  const shot = {
    body, col, mesh, money, fire: game.streak >= 3, rack: player.rack, idx: player.ball, cls, side, perfect: ae <= zone * 0.35,
    age: 0, made: false, resolved: false, hitRim: false, hitBoard: false, prevY: from.y, lastSound: 0,
    counts: game.mode === 'play',
  };
  ballByCollider.set(col.handle, shot);
  game.shots.push(shot);
  game.dots[shot.rack][shot.idx].classList.add('used');
  sfx.release();

  // meter feedback
  ui.tmeter.className = 'on ' + cls;
  ui.tLabel.textContent = cls === 'green' ? (shot.perfect ? 'PERFECT!' : 'GOOD') : side === 'early' ? 'EARLY' : 'LATE';
  if (cls === 'green') sfx.green();
  meter.fill = Math.min(1, player.t / T_FULL);
  meter.hideAt = performance.now() + 900;
}

function nextBall() {
  if (game.mode !== 'play') { player.state = 'done'; return; }
  if (player.ball < STATIONS[player.rack].n - 1) { player.ball++; startPickup(); return; }
  if (player.rack < LAST) {
    player.rack++; player.ball = 0;
    player.moveFrom = player.pos.clone();
    player.moveTo = STATIONS[player.rack].pos.clone();
    sfx.squeak();
    player.moveDur = Math.max(0.7, player.moveFrom.distanceTo(player.moveTo) / 6.2);
    player.state = 'move'; player.t = 0;
    highlightRack();
    if (STATIONS[player.rack].deep) showMsg('🎯 Deep shot! 3 pts', true);
    else if (STATIONS[player.rack].rack === game.moneyRack) showMsg('💰 Money rack!', true);
    else if (player.rack === LAST) showMsg('Last rack!', true);
    return;
  }
  player.state = 'done';
}

function removeShot(s) {
  s.gone = true;
  ballByCollider.delete(s.col.handle);
  world.removeRigidBody(s.body);
  scene.remove(s.mesh);
}

// a loose ball for the dunk contest (it never counts for the 3-point score)
function spawnBall(from, vel, spin) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(from.x, from.y, from.z).setLinvel(vel.x, vel.y, vel.z)
    .setAngvel({ x: spin.x, y: spin.y, z: spin.z }).setCcdEnabled(true).setAngularDamping(0.3));
  const col = world.createCollider(RAPIER.ColliderDesc.ball(BALL_R).setDensity(86).setRestitution(0.8).setFriction(0.7)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
  const mesh = ballMesh(false);
  mesh.position.copy(from);
  scene.add(mesh);
  const shot = { body, col, mesh, money: false, age: 0, made: false, resolved: false, hitRim: false, hitBoard: false, prevY: from.y, lastSound: 0, counts: false, dunk: true };
  ballByCollider.set(col.handle, shot);
  game.shots.push(shot);
  return shot;
}
function clearShots() {
  for (const s of game.shots) removeShot(s);
  game.shots = [];
}
function setRacksVisible(v) {
  for (const r of racks) r.group.visible = v;
  if (rackInst) rackInst.normal.visible = rackInst.money.visible = v;
}

function scoreShot(s) {
  s.made = true;
  if (!s.counts) return;
  game.score += ballPts(s.money);
  game.streak++;
  ui.score.textContent = game.score;
  game.dots[s.rack][s.idx].classList.add('made');
  net.swish(s.hitRim ? 0.6 : 1, s.body.linvel());
  sfx.swish();
  pad.rumble(!!s.money);
  arena.cheer(s.money ? 1.3 : 0.75 + Math.min(game.streak, 5) * 0.08);
  sfx.cheer(s.money);
  let text = s.hitBoard ? 'BANK!' : s.hitRim ? 'Rattled in!' : 'SWISH!';
  if (s.money) text = s.money === 'deep' ? 'DEEP THREE! +3' : 'MONEY! +2';
  if (game.streak >= 3 && !s.money) text = game.streak >= 5 ? 'ON FIRE! 🔥' : 'Heating up!';
  showMsg(text);
  arena.setBoard({ msg: s.money === 'deep' ? 'DEEP 3!' : s.money ? 'MONEY!' : game.streak >= 5 ? 'ON FIRE!' : text.replace(/!.*$/, '!') });
  if (s.money) sfx.jingle(s.money === 'deep');
  if (game.streak >= 3) fxBurst(HOOP, 36);
}

function missShot(s) {
  s.resolved = true;
  if (!s.counts) return;
  game.streak = 0;
  game.dots[s.rack][s.idx].classList.add('miss');
  const when = s.side === 'early' ? 'Early!' : 'Late!';
  let text = s.cls === 'air' ? `Airball! ${s.side === 'early' ? 'Way early' : 'Way late'}` : `${when} Rimmed out`;
  if (s.cls === 'green') text = s.hitRim ? 'Rimmed out!' : 'So close!';
  if (s.cls === 'air') sfx.aww();
  showMsg(text, true);
}

// ---------------------------------------------------------------- physics step
function physicsStep() {
  for (const s of game.shots) s.prevY = s.body.translation().y;
  world.step(eventQueue);
  eventQueue.drainCollisionEvents((h1, h2, started) => {
    if (!started) return;
    const s = ballByCollider.get(h1) || ballByCollider.get(h2);
    if (!s) return;
    const kind = colliderKind.get(ballByCollider.has(h1) ? h2 : h1);
    const lv = s.body.linvel();
    const v = Math.min(1, Math.hypot(lv.x, lv.y, lv.z) / 8);
    if (kind === 'rim' && !s.made) s.hitRim = true;
    if (kind === 'board' && !s.made) s.hitBoard = true;
    if (s.age - s.lastSound < 0.06 || v < 0.08) return;
    s.lastSound = s.age;
    if (kind === 'rim') sfx.rim(v);
    else if (kind === 'board') sfx.board(v);
    else if (kind === 'floor') sfx.bounce(v);
  });
  for (const s of game.shots) {
    s.age += STEP;
    const p = s.body.translation(), lv = s.body.linvel();
    const hd = Math.hypot(p.x, p.z);
    if (!s.made && !s.resolved && s.prevY >= RIM_Y && p.y < RIM_Y && hd < RIM_R - 0.035 && lv.y < 0) {
      s.resolved = true;
      scoreShot(s);
    }
    if (s.made && p.y < RIM_Y && p.y > RIM_Y - 0.5 && hd < RIM_R + 0.02) {
      s.body.setLinvel({ x: lv.x * 0.94 - p.x * 0.4, y: Math.max(lv.y * 0.985, -4.5), z: lv.z * 0.94 - p.z * 0.4 }, true);
    }
    if (!s.made && !s.resolved && ((s.age > 0.4 && lv.y < 0 && p.y < RIM_Y - 0.65) || s.age > 5)) missShot(s);
  }
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function cameraTarget(outPos, outLook) {
  const f = facingAt(player.pos), r = new THREE.Vector3().crossVectors(f, UP);
  const d = Math.hypot(player.pos.x, player.pos.z);
  outPos.copy(player.pos).addScaledVector(f, -3.7).addScaledVector(r, 1.05).setY(2.6);
  outLook.copy(player.pos).addScaledVector(f, d * 0.62).setY(2.5);
}
function snapCamera() { cameraTarget(camPos, camLook); camera.position.copy(camPos); camera.lookAt(camLook); }
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3();
const SHOWCASE = { at: new THREE.Vector3(0, 0, 4.2) };
function updateCamera(dt) {
  if (game.debugCam) { camera.position.copy(game.debugCam.pos); camera.lookAt(game.debugCam.look); return; }
  const m = game.mode;
  if (m === 'dunk' && dunk.camera(dt)) return;
  if (m === 'menu' || m === 'loading') {
    const t = performance.now() / 1000 * 0.1;
    camera.position.set(Math.sin(t) * 11, 7.5, 9 + Math.cos(t) * 6);
    camera.lookAt(0, 3, 0);
    return;
  }
  if (m === 'select') {
    _cp.set(0.35, 1.35, SHOWCASE.at.z + 3.2); _cl.set(0, 1.05, SHOWCASE.at.z);
  } else if (m === 'money') {
    _cp.set(0, 10.5, 14); _cl.set(0, 0, 2.6);
  } else cameraTarget(_cp, _cl);
  const k = 1 - Math.exp(-3.5 * dt);
  camPos.lerp(_cp, k); camLook.lerp(_cl, k);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

// ---------------------------------------------------------------- shot meter (follows the player like 2K)
const meter = { fill: 0, hideAt: 0 };
const _proj = new THREE.Vector3();
function updateMeter() {
  if (game.mode === 'dunk') return dunk.updateMeter();
  const on = player.state === 'shoot' || performance.now() < meter.hideAt;
  if (!on) { if (ui.tmeter.className) ui.tmeter.className = ''; return; }
  if (player.state === 'shoot' && !player.released) meter.fill = Math.min(1, player.t / T_FULL);
  ui.tFill.style.height = meter.fill * 100 + '%';
  frame();
  _proj.copy(player.pos).addScaledVector(Rt, 0.7).setY(1.6 + player.jump).project(camera);
  const x = (_proj.x * 0.5 + 0.5) * innerWidth, y = (-_proj.y * 0.5 + 0.5) * innerHeight;
  ui.tmeter.style.transform = `translate(${Math.round(x)}px, ${Math.round(y - 80)}px)`;
}

// ---------------------------------------------------------------- input: SHOOT button / space bar
function press() {
  audio();
  if (game.paused || input.held) return;
  if (game.mode === 'dunk') {
    if (dunk.press()) { input.held = true; ui.shoot.classList.add('down'); }
    return;
  }
  if (game.mode !== 'play') return;
  input.held = true;
  ui.shoot.classList.add('down');
  if (player.state === 'ready') startShot();
  else if (player.state === 'pickup') input.queued = true;
}
function release() {
  if (!input.held) return;
  input.held = false; input.queued = false;
  ui.shoot.classList.remove('down');
  if (game.mode === 'dunk') { dunk.release(); return; }
  if (player.state === 'shoot' && !player.released) releaseBall();
}
ui.shoot.addEventListener('pointerdown', (e) => { e.preventDefault(); try { ui.shoot.setPointerCapture(e.pointerId); } catch (_) {} press(); });
ui.shoot.addEventListener('pointerup', release);
ui.shoot.addEventListener('pointercancel', release);
addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.repeat) { e.preventDefault(); press(); } });
addEventListener('keyup', (e) => { if (e.code === 'Space') release(); });
addEventListener('blur', release);
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------------------------------------------------------------- screens
const bestKey = () => 'hoops.best40.' + game.level;
function show(id) {
  for (const k of ['menu', 'select', 'money', 'over']) ui[k].hidden = k !== id;
}
// the end screen, shared by both contests
function showOver(o) {
  ui.over.querySelector('h1').textContent = o.title;
  ui.final.textContent = o.final;
  ui.rank.textContent = o.rank;
  ui.bestOver.textContent = o.best;
  $('again').textContent = o.again;
  show('over');
  arena.cheer(1.4); sfx.cheer(true);
  sfx.say(o.win ? 'you_win' : 'game_over');
  sfx.jingle(true, o.isBest);
}
function refreshMenu() {
  document.querySelectorAll('#level button').forEach((b) => b.classList.toggle('on', b.dataset.level === game.level));
  const best = +localStorage.getItem(bestKey()) || 0;
  const dbest = +localStorage.getItem('hoops.dunkbest.' + game.level) || 0;
  ui.bestMenu.textContent = [best ? `🏅 3-point best (${LEVELS[game.level].name}): ${best} / ${MAX_SCORE}` : '', dbest ? `🔥 Dunk best: ${dbest} / 150` : ''].filter(Boolean).join('   ·   ');
}
document.querySelectorAll('#level button').forEach((b) => b.addEventListener('click', () => {
  sfx.click(); game.level = b.dataset.level; localStorage.setItem('hoops.level', game.level); refreshMenu();
}));
$('play3').addEventListener('click', () => { audio(); goFullscreen(); game.contest = '3pt'; openSelect(); });
$('playDunk').addEventListener('click', () => { audio(); goFullscreen(); game.contest = 'dunk'; openSelect(); });

// character select
let selectBusy = 0;
async function showChoice() {
  const my = ++selectBusy;
  const def = roster[rosterIdx];
  ui.pName.textContent = def.name;
  ui.pName.style.background = def.card || '#1f4fd1';
  ui.pLoad.hidden = charCache.has(rosterIdx);
  try {
    await usePlayer(rosterIdx);
  } catch (e) {
    console.error(e);
    ui.pName.textContent = def.name + ' (could not load)';
  }
  if (my !== selectBusy) return;
  ui.pLoad.hidden = true;
  player.pos.copy(SHOWCASE.at);
  player.state = 'showcase'; player.jump = 0;
  held.mesh.visible = held.visible = false;
}
function openSelect() {
  game.mode = 'select';
  ui.hud.hidden = true;
  show('select');
  camPos.copy(camera.position);
  camLook.set(0, 1.5, 0);
  showChoice();
}
$('prevP').addEventListener('click', () => { sfx.click(); rosterIdx = (rosterIdx + roster.length - 1) % roster.length; showChoice(); });
$('nextP').addEventListener('click', () => { sfx.click(); rosterIdx = (rosterIdx + 1) % roster.length; showChoice(); });
$('pickP').addEventListener('click', () => {
  if (!ui.pLoad.hidden) return;
  sfx.click();
  localStorage.setItem('kg.pick.hoops', rosterKey(roster[rosterIdx]));
  if (roster[rosterIdx].custom) setCurrent(roster[rosterIdx].custom.id);
  if (game.contest === 'dunk') { show(null); dunk.start(); } else openMoney();
});
$('backP').addEventListener('click', () => { sfx.click(); toMenu(); });

// money-rack picker
function openMoney() {
  game.mode = 'money';
  ui.hud.hidden = true;
  show('money');
  game.moneyRack = -1;
  dressRacks();
  player.pos.copy(RACK_SPOTS[0]);
  player.state = 'idle';
  ui.moneyGo.disabled = true;
  ui.moneyPick.textContent = 'Tap a spot!';
  ui.spots.querySelectorAll('.spot').forEach((s) => s.classList.remove('on'));
}
ui.spots.querySelectorAll('.spot').forEach((el) => el.addEventListener('click', () => {
  sfx.click();
  game.moneyRack = +el.dataset.i;
  ui.spots.querySelectorAll('.spot').forEach((s) => s.classList.toggle('on', s === el));
  ui.moneyPick.textContent = `💰 ${SPOT_NAMES[game.moneyRack]}`;
  ui.moneyGo.disabled = false;
  dressRacks();
}));
ui.moneyGo.addEventListener('click', () => { if (game.moneyRack >= 0) { audio(); startContest(); } });

$('again').addEventListener('click', () => {
  sfx.click();
  if (game.contest === 'dunk') { show(null); dunk.start(true); } else openMoney();
});
$('changeP').addEventListener('click', () => { sfx.click(); dunk.stop(); openSelect(); });
$('toMenu').addEventListener('click', () => { sfx.click(); toMenu(); });
function toMenu() {
  if (dunk.active()) dunk.stop();
  show('menu'); ui.hud.hidden = true; game.mode = 'menu';
  player.state = 'idle';
  refreshMenu();
}
function goFullscreen() {
  const el = document.documentElement, fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn && !document.fullscreenElement && !document.webkitFullscreenElement) { try { fn.call(el)?.catch?.(() => {}); } catch (_) { /* not supported */ } }
}

// ---------------------------------------------------------------- pause (opened with the controller's Options button)
function pauseGame() {
  if (game.paused || (game.mode !== 'count' && game.mode !== 'play' && game.mode !== 'dunk')) return;
  if (game.mode === 'dunk' && !ui.over.hidden) return;
  game.paused = true;
  game.timeScale = 0;               // freezes the clock, physics and player (the loop keeps drawing)
  ui.pause.hidden = false;
}
function resumeGame() {
  if (!game.paused) return;
  game.paused = false;
  game.timeScale = 1;
  ui.pause.hidden = true;
}
function quitToMenu() {
  resumeGame();
  release();
  input.held = input.queued = false;
  for (const s of game.shots) removeShot(s);
  game.shots = [];
  held.mesh.visible = held.visible = false;
  ui.count.hidden = true; ui.hint.hidden = true;
  ui.tmeter.className = ''; meter.hideAt = 0;
  toMenu();
}
$('resume').addEventListener('click', () => { sfx.click(); resumeGame(); });
$('quit').addEventListener('click', () => { sfx.click(); quitToMenu(); });

// ---------------------------------------------------------------- controller (extra input, see gamepad.js)
function padScreen() {
  if (!ui.loading.hidden) return null;
  if (game.paused) return 'pause';
  if (!ui.over.hidden) return 'over';
  if (!ui.money.hidden) return 'money';
  if (!ui.select.hidden) return 'select';
  if (!ui.menu.hidden) return 'menu';
  if (game.mode === 'dunk') {
    const ph = dunk.phase();
    return ph === 'pick' ? 'dunkpick' : ph === 'replay' ? 'replay' : ph === 'judges' ? 'judges' : ph === 'over' ? null : 'play';
  }
  return game.mode === 'play' || game.mode === 'count' ? 'play' : null;
}
const pad = setupGamepad({
  screen: padScreen,
  shootDown: () => { if (input.held) return false; press(); return input.held; },
  shootUp: () => release(),
  pause: () => (game.paused ? resumeGame() : pauseGame()),
  back: (screen) => {
    if (screen === 'pause') resumeGame();
    else if (screen === 'select') $('backP').click();
    else if (screen === 'over') $('toMenu').click();
    else if (screen === 'money') { sfx.click(); openSelect(); }
    else if (screen === 'replay') dunk.skipReplay();
    else if (screen === 'judges') dunk.nextAttempt();
  },
  stick: (x, y) => dunk.setStick(x, y),
  tick: () => sfx.click(),
  touch: () => audio(),
  soundOn: () => !!actx && actx.state === 'running',
  onActive: (on) => {
    padOn = on;
    if (game.mode === 'dunk') ui.hint.textContent = on ? 'Stick: run to the green spot ➜ hold ✕, let go at the top!' : 'Run to the green spot ➜ hold DUNK, let go at the top!';
    else ui.hint.textContent = on ? 'Hold ✕ ➜ let go at the top of the jump!' : 'Hold SHOOT ➜ let go at the top of the jump!';
  },
});
let padOn = false;

// ---------------------------------------------------------------- dunk contest (dunk.js)
const dunk = createDunkMode({
  scene, camera, player, held, ui, sfx, arena, game, hoopFx, pad, armIK,
  consts: { RIM_Y, RIM_R, BALL_R, G },
  ballMesh, setMoney, audio, spawnBall, clearShots, setRacksVisible, showMsg, fxBurst, showOver,
  getNet: () => net,
  playerName: () => roster[rosterIdx]?.name || 'Player',
  levelName: () => LEVELS[game.level].name,
  padActive: () => padOn,
});

function startContest() {
  show(null);
  ui.hud.hidden = false;
  resetGame();
  game.mode = 'count'; game.countT = 0;
  ui.count.hidden = false; ui.count.textContent = '3';
  if (!sfx.say('3')) sfx.beep(false);
  highlightRack();
  arena.setBoard({ title: '3-POINT CONTEST', name: roster[rosterIdx].name.toUpperCase(), msg: '', labels: ['TIME', 'SCORE'] });
}

function updateGame(dt) {
  if (game.mode === 'count') {
    const before = Math.floor(game.countT);
    game.countT += dt;
    const now = Math.floor(game.countT);
    if (now !== before) {
      if (now < 3) { ui.count.textContent = String(3 - now); if (!sfx.say(String(3 - now))) sfx.beep(false); }
      else {
        ui.count.textContent = 'GO!'; sfx.beep(true); sfx.say('begin'); game.mode = 'play'; highlightRack();
        if (!localStorage.getItem('hoops.timing')) ui.hint.hidden = false;
        arena.cheer(0.6);
      }
    }
  } else if (!ui.count.hidden) {
    game.countT += dt;
    if (game.countT > 3.7) ui.count.hidden = true;
  }

  if (game.mode === 'play') {
    game.time = Math.max(0, game.time - dt);
    ui.timer.textContent = Math.ceil(game.time);
    ui.timerBox.classList.toggle('low', game.time <= 10);
    const allDone = player.state === 'done' && game.shots.every((s) => s.resolved || s.made);
    if (game.time <= 0 || allDone) {
      if (game.time <= 0) { sfx.buzzer(); sfx.say('time'); showMsg('Buzzer!', true); }
      game.mode = 'ending'; game.overT = 0;
      if (player.state !== 'shoot' || player.released) { held.mesh.visible = held.visible = false; player.state = 'done'; }
      release();
      highlightRack();
      localStorage.setItem('hoops.timing', '1');
      ui.hint.hidden = true;
    }
  } else if (game.mode === 'ending') {
    game.overT += dt;
    const flying = game.shots.some((s) => !s.resolved && !s.made);
    if ((!flying && game.overT > 1.4) || game.overT > 5) finishContest();
  }
  if (['count', 'play', 'ending'].includes(game.mode)) {
    const secs = Math.ceil(game.time);
    arena.setBoard({ time: `0:${String(secs).padStart(2, '0')}`, score: String(game.score) });
  }

  for (let i = game.shots.length - 1; i >= 0; i--) {
    const s = game.shots[i];
    if ((s.resolved || s.made) && s.age > 6) { removeShot(s); game.shots.splice(i, 1); }
  }
  for (const s of game.shots) {
    const p = s.body.translation(), q = s.body.rotation();
    s.mesh.position.set(p.x, p.y, p.z);
    s.mesh.quaternion.set(q.x, q.y, q.z, q.w);
    if (s.fire && !s.resolved && s.age < 2.5) fxTrail(s.mesh.position);
  }
}

function finishContest() {
  game.mode = 'over';
  ui.hud.hidden = true;
  held.mesh.visible = held.visible = false;
  const best = +localStorage.getItem(bestKey()) || 0;
  const isBest = game.score > best;
  if (isBest) localStorage.setItem(bestKey(), game.score);
  showOver({
    title: game.time <= 0 ? 'Time!' : 'All racks done!',
    final: `${game.score} / ${MAX_SCORE}`,
    rank: game.score >= 29 ? '👑 LEGEND!' : game.score >= 21 ? '⭐ ALL-STAR!' : game.score >= 12 ? '💪 STARTER!' : '🏀 ROOKIE — keep shooting!',
    best: isBest ? '🎉 New best score!' : `🏅 Best (${LEVELS[game.level].name}): ${best} / ${MAX_SCORE}`,
    again: '🔁 Play again', win: isBest || game.score >= 21, isBest,
  });
  arena.setBoard({ msg: `${game.score} PTS` });
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), acc = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * game.timeScale;
  last = now;
  pad.update(now);          // controller check (one cheap call per second when none is connected)
  if (world) {
    acc += dt;
    while (acc >= STEP) { physicsStep(); acc -= STEP; }
    updateGame(dt);
  }
  if (player.char && game.mode !== 'menu' && game.mode !== 'loading') {
    if (game.mode === 'dunk') dunk.update(dt); else updatePlayer(dt);
  }
  net?.update(dt * (game.netScale ?? 1));
  haloMat.rotation += dt * 0.8;
  haloMat.opacity = 0.75 + Math.sin(now / 180) * 0.25;
  arena.update(dt, now / 1000);
  updateFx(dt);
  updateRacks(dt);
  updateCamera(dt);
  updateMeter();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- boot
buildHoop();
buildRacks();
requestAnimationFrame(loop);
(async () => {
  try {
    ui.loadText.textContent = 'Pumping up the balls 🏀';
    await RAPIER.init();
    buildPhysics();
    ui.loadText.textContent = 'Lacing up sneakers 👟';
    roster = await loadRoster();
    // last pick here; a newly made player (the Player Maker clears the pick) or the first one
    rosterIdx = Math.max(0, roster.findIndex((d) => rosterKey(d) === localStorage.getItem('kg.pick.hoops')));
    await usePlayer(rosterIdx);
    try { await loadRealBall(); } catch (e) { console.warn('Ball model failed, using the drawn ball', e); }
    player.pos.copy(RACK_SPOTS[2]);
    game.mode = 'menu';
    ui.loading.hidden = true;
    show('menu');
    refreshMenu();
    window.__hoops = { game, player, world, camera, THREE, renderer, press, release, dunk, quitToMenu };
  } catch (e) {
    console.error(e);
    ui.loadText.textContent = 'Oops, something broke. Try reloading! (' + e.message + ')';
  }
})();
