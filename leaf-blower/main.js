// Leaf Blower Simulator — designed by Benji (age 5)
// Three.js for graphics, Rapier for the worker + treasure physics, and a custom
// instanced leaf simulation (thousands of leaves in one draw call, cheap enough for iPad).
// Realistic look: LOLIPOP trees/plants (LODs), Poly Haven + ambientCG textures, Kenney sounds (see CREDITS.md).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { currentPlayer, buildPlayer } from '/players/players.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import RAPIER from '@dimforge/rapier3d-compat';

// ---------------------------------------------------------------- game data
const PLAYER_H = 1.8;
const CELL = 0.35;                 // leaf pile grid cell (m)
const LEAF_LAYER = 0.008;          // height one resting leaf adds to a pile

const BLOWERS = [
  { id: 'hand',  name: 'Handheld Blower',     emoji: '💨', price: 0,   range: 4.4, angle: 17, speed: 13, move: 3.4, power: 1, width: 1, color: '#e8601c' },
  { id: 'pack',  name: 'Backpack Blower',     emoji: '🎒', price: 100, range: 5.8, angle: 23, speed: 17, move: 3.6, power: 2, width: 2, color: '#2f86de' },
  { id: 'push',  name: 'Push Blower',         emoji: '🛞', price: 300, range: 7.2, angle: 31, speed: 21, move: 3.4, power: 3, width: 3, color: '#8a4fd6' },
  { id: 'mower', name: 'Riding Mower Blower', emoji: '🚜', price: 800, range: 9.0, angle: 38, speed: 26, move: 5.8, power: 4, width: 4, color: '#2fa84f' },
];

const YARDS = [
  { name: 'Little Yellow House', emoji: '🏡', w: 16, d: 12, leaves: 1500, trees: 1, treasures: 3, pay: 40,  house: '#f0cc5c', roof: '#6a4532', door: '#b8322b', shutter: '#3d6b45', stories: 1, zones: [0],           color: '#d39a12' },
  { name: 'Blue Cottage',        emoji: '🏠', w: 20, d: 14, leaves: 2200, trees: 2, treasures: 4, pay: 70,  house: '#8cb8e2', roof: '#3b3f4a', door: '#f2c94c', shutter: '#ffffff', stories: 1, zones: [0],           color: '#2f7fd1' },
  { name: 'Big Red Farmhouse',   emoji: '🚜', w: 26, d: 18, leaves: 3300, trees: 3, treasures: 5, pay: 120, house: '#b5452f', roof: '#2f2f33', door: '#2f5d3a', shutter: '#f4efe6', stories: 2, zones: [0], garage: true, color: '#c0392b' },
  { name: 'Green Garden House',  emoji: '🌳', w: 32, d: 22, leaves: 4800, trees: 4, treasures: 6, pay: 200, house: '#a3c495', roof: '#4a3a30', door: '#7b3fa0', shutter: '#2d4a2a', stories: 2, zones: [-0.25, 0.25], garage: true, color: '#2e9c57' },
  { name: 'Giant Mansion',       emoji: '🏰', w: 40, d: 28, leaves: 6800, trees: 5, treasures: 8, pay: 350, house: '#ebe4d4', roof: '#33343b', door: '#1f3f8a', shutter: '#1f3f8a', stories: 2, zones: [-0.3, 0.3],   garage: true, color: '#7a4fc9' },
];
// realistic trees for the yard (LOLIPOP packs); background trees are the big maples and oaks
const YARD_TREES = ['Medium_oak_tree__002', 'Medium_oak_tree__003', 'Acer_medium_2', 'Acer_medium_3', 'Medium_oak_tree__001', 'Acer_medium_1'];
const SMALL_TREES = ['Acer_small_2', 'Small_oak_tree__001', 'Acer_small_3', 'Small_oak_tree__002'];
const BIG_TREES = ['Acer_large_1', 'Acer_large_2', 'Acer_large_3', 'Big_oak_tree__002', 'Big_oak_tree__003', 'Large_oak_tree_004'];

const TREASURES = {
  frog:  { name: 'Froggy',         emoji: '🐸', value: 25 },
  coins: { name: 'Gold Coins',     emoji: '💰', value: 10 },
  car:   { name: 'Toy Car',        emoji: '🚗', value: 15 },
  duck:  { name: 'Rubber Duck',    emoji: '🦆', value: 15 },
  ball:  { name: 'Beach Ball',     emoji: '🏐', value: 10 },
  bear:  { name: 'Teddy Bear',     emoji: '🧸', value: 20 },
  dino:  { name: 'Toy Dinosaur',   emoji: '🦖', value: 20 },
  chest: { name: 'Treasure Chest', emoji: '👑', value: 50 },
};

const LEAF_COLORS = ['#c0392b', '#d9480f', '#e67e22', '#f0a020', '#f4c430', '#d4a017', '#9c2a1f', '#a0522d', '#b5651d', '#c8a24a', '#8c5a2b', '#e05a2b', '#b8b23a'];

// ---------------------------------------------------------------- save
const SAVE_KEY = 'leafblower.v1';
const save = { money: 0, owned: ['hand'], equipped: 'hand', cleaned: [], tips: false };
try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* fresh save */ }
if (!Array.isArray(save.cleaned)) save.cleaned = [];
if (!Array.isArray(save.owned)) save.owned = ['hand'];
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ } };
const blowerDef = () => BLOWERS.find((b) => b.id === save.equipped) || BLOWERS[0];
const yardUnlocked = (i) => i === 0 || (save.cleaned[i - 1] || 0) > 0;

// ---------------------------------------------------------------- helpers
const R = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = THREE.MathUtils.clamp;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- DOM
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), fill: document.querySelector('#progress .fill'), pct: document.querySelector('#progress .pct'),
  treasures: $('treasures'), money: $('money'), joy: $('joy'), knob: $('knob'), blow: $('blow'),
  tipMove: $('tipMove'), tipBlow: $('tipBlow'), tipLook: $('tipLook'), msg: $('msg'),
  loading: $('loading'), loadText: $('loadText'), yards: $('yards'), yardCards: $('yardCards'), bankYards: $('bankYards'),
  shop: $('shop'), shopCards: $('shopCards'), bankShop: $('bankShop'),
  pause: $('pause'),
  done: $('done'), doneLines: $('doneLines'), doneTotal: $('doneTotal'), toYards: $('toYards'),
};

// ---------------------------------------------------------------- renderer / scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const MAX_ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(new THREE.Color('#cdd3d3'), 60, 260);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 700);

function onResize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1.2 ? 68 : 55;
  camera.updateProjectionMatrix();
}
addEventListener('resize', onResize);
onResize();

// ---------------------------------------------------------------- sky + light (Poly Haven "Autumn Field" HDR, hooked up once it loads)
const SUN_DIR = new THREE.Vector3(0.5, 0.62, 0.6).normalize();
scene.background = new THREE.Color('#c3ccd2');
const hemi = new THREE.HemisphereLight(0xd6e4ff, 0x6b5a3a, 0.3);
scene.add(hemi);
function setupSky(hdr) {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr;
  scene.environment = hdr;
  scene.environmentIntensity = 0.8;
  // aim the shadow-casting sun at the brightest spot of the sky picture
  const { data, width: w, height: h } = hdr.image;
  const val = data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat : (v) => v;
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const l = val(data[i]) * 0.3 + val(data[i + 1]) * 0.6 + val(data[i + 2]) * 0.1;
      if (l > best) { best = l; bx = x; by = y; }
    }
  }
  const phi = ((bx + 0.5) / w - 0.5) * Math.PI * 2;
  let el = Math.abs(((by + 0.5) / h - 0.5) * Math.PI);
  el = clamp(el, 0.62, 1.05); // keep shadows a friendly length
  SUN_DIR.set(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el)).normalize();
}

const sun = new THREE.DirectionalLight(0xfff0dc, 2.7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 90 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- canvas textures
function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = MAX_ANISO;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function wrapPaint(w, h, x, y, m, fn) {
  fn(x, y);
  if (x < m) fn(x + w, y);
  if (x > w - m) fn(x - w, y);
  if (y < m) fn(x, y + h);
  if (y > h - m) fn(x, y - h);
}
function noiseFill(g, w, h, base, n, alpha) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

const TEX = {};
function buildTextures() {
  TEX.siding = canvasTex(256, 256, (g, w, h) => {
    noiseFill(g, w, h, '#f4f4f4', 2500, 0.06);
    for (let i = 0; i < 8; i++) {
      const y = i * 32;
      const gr = g.createLinearGradient(0, y, 0, y + 32);
      gr.addColorStop(0, 'rgba(0,0,0,0.0)'); gr.addColorStop(0.85, 'rgba(0,0,0,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.28)');
      g.fillStyle = gr; g.fillRect(0, y, w, 32);
    }
  }, true);

  TEX.shingle = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, w, h);
    for (let row = 0; row < 8; row++) {
      for (let col = -1; col < 9; col++) {
        const x = col * 32 + (row % 2) * 16, y = row * 32;
        const v = R(150, 235) | 0;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x + 1, y + 1, 30, 30);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 1, y + 24, 30, 7);
      }
    }
  }, true);

  TEX.brick = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#d8d0c4'; g.fillRect(0, 0, w, h);
    for (let row = 0; row < 8; row++) {
      for (let col = -1; col < 5; col++) {
        g.fillStyle = `hsl(${R(5, 18) | 0},${R(45, 60) | 0}%,${R(30, 42) | 0}%)`;
        g.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
      }
    }
  }, true);

  TEX.concrete = canvasTex(256, 256, (g, w, h) => {
    noiseFill(g, w, h, '#c4c0b8', 9000, 0.12);
    g.fillStyle = 'rgba(70,65,60,0.5)'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
  }, true);

  TEX.asphalt = canvasTex(256, 256, (g, w, h) => {
    noiseFill(g, w, h, '#47474a', 14000, 0.22);
  }, true);

  TEX.kraft = canvasTex(128, 128, (g, w, h) => {
    noiseFill(g, w, h, '#c49a62', 2500, 0.1);
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(80,50,20,0.08)'; g.fillRect(0, R(0, h), w, R(2, 6)); }
  });
  TEX.bagFront = canvasTex(256, 384, (g, w, h) => {
    noiseFill(g, w, h, '#c49a62', 5000, 0.1);
    g.fillStyle = '#2f7d32';
    g.font = '900 54px Nunito, system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('LEAVES', w / 2, 300);
    g.font = '130px system-ui'; g.fillText('🍁', w / 2, 220);
  });
  TEX.bagTop = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#6b4320'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      g.fillStyle = pick(LEAF_COLORS);
      g.beginPath(); g.ellipse(R(0, w), R(0, h), R(5, 11), R(3, 7), R(0, 7), 0, 7); g.fill();
    }
  });

  TEX.sparkle = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,220,1)'); gr.addColorStop(0.25, 'rgba(255,230,120,0.6)'); gr.addColorStop(1, 'rgba(255,200,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath(); g.moveTo(32, 0); g.lineTo(36, 28); g.lineTo(64, 32); g.lineTo(36, 36); g.lineTo(32, 64); g.lineTo(28, 36); g.lineTo(0, 32); g.lineTo(28, 28); g.closePath(); g.fill();
  });
  TEX.beachBall = canvasTex(256, 128, (g, w, h) => {
    const cols = ['#e63946', '#ffffff', '#1d7fe0', '#ffd23f', '#ffffff', '#2fb36b'];
    cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * w / 6, 0, w / 6 + 1, h); });
  });
  TEX.label = canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = 'rgba(40,25,10,0.75)';
    g.beginPath(); if (g.roundRect) g.roundRect(8, 8, w - 16, h - 16, 40); else g.rect(8, 8, w - 16, h - 16); g.fill();
    g.fillStyle = '#ffd84d'; g.font = '900 78px Nunito, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('LEAF BAGS', w / 2, h / 2 + 4);
  });
}

// ---------------------------------------------------------------- real assets: loading (see assets/ASSETS.md)
const ASSETS = './assets/';
const A = { tex: {}, gltf: {}, leafImgs: [], puff: null, hdr: null, snd: {} };
const SURFACES = {
  lawn: 'ambientcg/lawn_grass_a', leaves: 'ambientcg/scattered_leaves', drive: 'polyhaven/driveway_concrete',
  pavers: 'polyhaven/walkway_pavers', mulch: 'polyhaven/mulch', fence: 'polyhaven/fence_planks',
};
const PACKS = { oak_trees_autumn: 10.7, maple_trees_autumn: 6.6, bushes: 1.6, lilacs: 3.8, grass_clumps: 0.5, clover: 0.3, ivy: 4.3, daisies: 1.0 };
const LEAF_SPRITES = [
  'leaf_maple_mixed_01', 'leaf_maple_mixed_03', 'leaf_maple_mixed_05', 'leaf_maple_mixed_07',
  'leaf_yellow_elm_01', 'leaf_yellow_elm_03', 'leaf_yellow_elm_05', 'leaf_red_beech_01',
  'leaf_red_beech_03', 'leaf_brown_oak_01', 'leaf_brown_oak_04', 'leaf_brown_oak_07',
  'leaf_tan_oak_02', 'leaf_tan_oak_06', 'leaf_tan_oak_11', 'leaf_maple_mixed_09',
];
const SOUNDS = { // name: [file, takes]
  stepGrass: ['impact/footstep_grass', 5], stepHard: ['impact/footstep_concrete', 5], stepLeaves: ['impact/footstep_snow', 5],
  bag: ['impact/impactSoft_medium', 5], click: ['interface/click_002'], open: ['interface/select_002'],
  error: ['interface/error_004'], confirm: ['interface/confirmation_002'], jingle: ['jingles/jingles_STEEL10'],
};
async function loadAssets(onProgress) {
  let total = 0, done = 0;
  const track = (p, w) => { total += w; return p.then((v) => { done += w; onProgress(done / total); return v; }); };
  const jobs = [];
  const tl = new THREE.TextureLoader();
  const tex = (path, srgb) => track(tl.loadAsync(ASSETS + path), 0.4).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  for (const [k, base] of Object.entries(SURFACES)) {
    A.tex[k] = {};
    jobs.push(tex(base + '_color.webp', true).then((t) => { A.tex[k].map = t; }));
    jobs.push(tex(base + '_normal.webp', false).then((t) => { A.tex[k].normal = t; }));
  }
  jobs.push(tex('polyhaven/walkway_pavers_arm.webp', false).then((t) => { A.tex.pavers.arm = t; }));
  jobs.push(track(new RGBELoader().loadAsync(ASSETS + 'polyhaven/autumn_sky_2k.hdr'), 4.4).then((t) => { A.hdr = t; }));
  const gl = new GLTFLoader();
  gl.setMeshoptDecoder(MeshoptDecoder);
  for (const [p, mb] of Object.entries(PACKS)) jobs.push(track(gl.loadAsync(`${ASSETS}lolipop/${p}.glb`), mb).then((g) => { A.gltf[p] = g; }));
  const img = (path) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('missing ' + path)); i.src = ASSETS + path; });
  LEAF_SPRITES.forEach((n, k) => jobs.push(track(img(`ambientcg/leaves/${n}.webp`), 0.05).then((i) => { A.leafImgs[k] = i; })));
  jobs.push(track(tl.loadAsync(ASSETS + 'kenney/smoke/white_puff/whitepuff03.webp'), 0.05).then((t) => { t.colorSpace = THREE.SRGBColorSpace; A.puff = t; }));
  for (const [k, [base, takes]] of Object.entries(SOUNDS)) { // sounds are optional: never block the game on them
    A.snd[k] = [];
    for (let i = 0; i < (takes || 1); i++) {
      const f = takes ? `${base}_00${i}.mp3` : `${base}.mp3`;
      jobs.push(track(fetch(ASSETS + 'kenney/sounds/' + f).then((r) => r.arrayBuffer()), 0.03).then((b) => { A.snd[k].push(b); }).catch(() => {}));
    }
  }
  await Promise.all(jobs);
}
// the 16 real leaf pictures packed into one 4x4 texture, so all the leaves stay one draw call
function buildLeafAtlas() {
  const S = 1024, C = S / 4, pad = 12;
  TEX.leaf = canvasTex(S, S, (g) => {
    A.leafImgs.forEach((im, k) => {
      const sc = Math.min((C - pad * 2) / im.width, (C - pad * 2) / im.height);
      const w = im.width * sc, h = im.height * sc;
      g.drawImage(im, (k % 4) * C + (C - w) / 2, Math.floor(k / 4) * C + (C - h) / 2, w, h);
    });
  });
}

// ---------------------------------------------------------------- plant library (LOLIPOP: LOD trees + instanced plants)
// Near the camera, leaves and bark dissolve in a dither so they never block the view.
function addCameraFade(mat, near = 1.8, far = 4.2) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFadeWP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 fadeP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fadeP = instanceMatrix * fadeP;
        #endif
        vFadeWP = (modelMatrix * fadeP).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFadeWP;')
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        float fadeD = distance(vFadeWP, cameraPosition);
        if (fadeD < ${far.toFixed(2)} && fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) > (fadeD - ${near.toFixed(2)}) / ${(far - near).toFixed(2)}) discard;`);
  };
}
function prepPack(root) {
  const swap = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.userData.shared = true;
    const m0 = o.material;
    if (!swap.has(m0)) { // simpler standard material, alpha cut-outs instead of slow blending
      const m = new THREE.MeshStandardMaterial({
        name: m0.name, map: m0.map, normalMap: m0.normalMap, roughnessMap: m0.roughnessMap, metalnessMap: m0.metalnessMap,
        color: m0.color, roughness: m0.roughness, metalness: m0.metalness, side: m0.side,
        alphaTest: m0.transparent ? 0.5 : m0.alphaTest, transparent: false,
      });
      if (m0.normalMap) m.normalScale.copy(m0.normalScale);
      m.userData.shared = true;
      addCameraFade(m);
      swap.set(m0, m);
    }
    o.material = swap.get(m0);
  });
  root.updateMatrixWorld(true);
}
const PREFABS = {};
const lodRank = (n) => (/LOD0$/.test(n) ? 0 : /LOD1$/.test(n) ? 1 : /LOD2$/.test(n) ? 2 : 3);
const _p = new THREE.Vector3();
function prefab(pack, name) {
  const key = pack + '/' + name;
  if (PREFABS[key]) return PREFABS[key];
  let v = null;
  A.gltf[pack].scene.traverse((o) => { if (!v && o.name === name) v = o; });
  if (!v) throw new Error('Missing plant ' + name);
  let kids = v.children.filter((c) => /_(LOD\d|Billboard(_LOD3)?)$/.test(c.name) && c.name.startsWith(name));
  if (!kids.length) kids = [v];
  kids.sort((a, b) => lodRank(a.name) - lodRank(b.name));
  const levels = kids.map((k) => {
    const base = k.getWorldPosition(new THREE.Vector3());   // the LODs sit side by side in the file: undo that offset
    const inv = new THREE.Matrix4().makeTranslation(-base.x, -base.y, -base.z);
    const parts = [];
    k.traverse((m) => { if (m.isMesh) parts.push({ geo: m.geometry, mat: m.material, matrix: inv.clone().multiply(m.matrixWorld) }); });
    return { parts, billboard: /Billboard|LOD3/.test(k.name) };
  });
  // center on the trunk (or the middle of the plant)
  const bb = new THREE.Box3(), bark = [];
  for (const p of levels[0].parts) {
    const pos = p.geo.attributes.position, isBark = /bark|stem/i.test(p.mat.name);
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i).applyMatrix4(p.matrix);
      bb.expandByPoint(_p);
      if (isBark) bark.push(_p.x, _p.y, _p.z);
    }
  }
  let cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2, trunkR = Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.3;
  if (bark.length) {
    let minY = Infinity;
    for (let i = 1; i < bark.length; i += 3) minY = Math.min(minY, bark[i]);
    let sx = 0, sz = 0, n = 0;
    for (let i = 0; i < bark.length; i += 3) if (bark[i + 1] < minY + 0.6) { sx += bark[i]; sz += bark[i + 2]; n++; }
    cx = sx / n; cz = sz / n;
    let r = 0;
    for (let i = 0; i < bark.length; i += 3) if (bark[i + 1] < minY + 0.6) r = Math.max(r, Math.hypot(bark[i] - cx, bark[i + 2] - cz));
    trunkR = clamp(r * 0.7, 0.08, 0.6);
  }
  const shift = new THREE.Matrix4().makeTranslation(-cx, 0, -cz);
  for (const l of levels) for (const p of l.parts) p.matrix.premultiply(shift);
  const pf = { levels, trunkR, height: bb.max.y, radius: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 };
  PREFABS[key] = pf;
  return pf;
}
const treePF = (name) => prefab(name.startsWith('Acer') ? 'maple_trees_autumn' : 'oak_trees_autumn', name);
// one tree that swaps to simpler versions with distance
function makeTree(pf, x, z, rot, s, dists, shadow) {
  const lod = new THREE.LOD();
  pf.levels.forEach((lvl, i) => {
    const g = new THREE.Group();
    for (const p of lvl.parts) {
      const m = new THREE.Mesh(p.geo, p.mat);
      m.matrixAutoUpdate = false; m.matrix.copy(p.matrix);
      m.castShadow = shadow && !lvl.billboard && i < 2;
      m.receiveShadow = !lvl.billboard;
      g.add(m);
    }
    lod.addLevel(g, dists[i]);
  });
  lod.position.set(x, 0, z); lod.rotation.y = rot; lod.scale.setScalar(s);
  return lod;
}
// many copies of one plant in a single draw call per material
const _im = new THREE.Matrix4();
function scatter(group, pf, level, mats, shadow = false) {
  if (!mats.length) return;
  const lvl = pf.levels[Math.min(level, pf.levels.length - 1)];
  for (const p of lvl.parts) {
    const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length);
    mats.forEach((M, i) => im.setMatrixAt(i, _im.multiplyMatrices(M, p.matrix)));
    im.castShadow = shadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
}
const place = (x, z, rot = R(0, 6.28), s = 1, y = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, rot), new THREE.Vector3(s, s, s));
// spread placements across a few plant variants
function scatterMix(group, pack, names, level, mats, shadow = false) {
  const buckets = names.map(() => []);
  mats.forEach((m, i) => buckets[i % names.length].push(m));
  names.forEach((n, i) => scatter(group, prefab(pack, n), level, buckets[i], shadow));
}

// ---------------------------------------------------------------- ground surfaces (shared materials, UVs sized in metres)
const MAT = {};
const coverUni = {
  uCover: { value: new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat) },
  uCoverOrigin: { value: new THREE.Vector2() }, uCoverSize: { value: new THREE.Vector2(1, 1) },
};
coverUni.uCover.value.needsUpdate = true;
function planeXZ(w, d, tile) {
  const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * d / tile);
  return g;
}
function buildSurfaces() {
  const T = A.tex;
  const std = (t, o = {}) => { const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, roughness: 0.9, ...o }); m.userData.shared = true; return m; };
  MAT.lawn = std(T.lawn, { color: new THREE.Color('#e6dfc0'), roughness: 0.95 });
  MAT.lawn.onBeforeCompile = (sh) => { // big soft light/dark patches so the tiling doesn't show
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float macro = dot(texture2D(map, vMapUv * 0.071).rgb, vec3(0.33)) + dot(texture2D(map, vMapUv * 0.023 + 0.5).rgb, vec3(0.33));
      diffuseColor.rgb *= mix(vec3(0.82, 0.84, 0.78), vec3(1.12, 1.08, 0.96), smoothstep(0.35, 0.75, macro));`);
  };
  MAT.drive = std(T.drive, { roughness: 0.92 });
  MAT.pavers = std(T.pavers, { roughness: 1, metalness: 1, roughnessMap: T.pavers.arm, metalnessMap: T.pavers.arm, aoMap: T.pavers.arm });
  MAT.mulch = std(T.mulch, { roughness: 1 });
  MAT.fence = std(T.fence, { roughness: 0.85 });
  MAT.post = std(T.fence, { roughness: 0.9, color: new THREE.Color('#8a7a6a') });
  // leaf carpet: drawn wherever leaves lie, and cleared as they get blown away
  MAT.cover = std(T.leaves, { roughness: 0.95, transparent: true, depthWrite: false });
  MAT.cover.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, coverUni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCovUv;\nuniform vec2 uCoverOrigin, uCoverSize;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCovUv = ((modelMatrix * vec4(transformed, 1.0)).xz - uCoverOrigin) / uCoverSize;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCovUv;\nuniform sampler2D uCover;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float cov = texture2D(uCover, vCovUv).r;
        float grain = texture2D(map, vMapUv * 0.37 + 0.13).g;
        diffuseColor.a = smoothstep(0.2, 0.6, cov + (grain - 0.4) * 0.55);`);
  };
}

// ---------------------------------------------------------------- sound (synthesized + Kenney samples)
let actx = null, master = null, noiseBuf = null;
function audio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return actx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  actx = new AC();
  master = actx.createGain(); master.gain.value = 0.7; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  decodeSamples();
  return actx;
}
// Kenney samples: decoded once the iPad lets us start audio (first tap)
const SB = {};
let samplesDecoded = false;
function decodeSamples() {
  if (samplesDecoded || !actx || !Object.keys(A.snd).length) return;
  samplesDecoded = true;
  for (const [k, list] of Object.entries(A.snd)) {
    SB[k] = [];
    for (const ab of list) actx.decodeAudioData(ab.slice(0)).then((b) => SB[k].push(b)).catch(() => {});
  }
}
function sample(name, vol = 0.5, rate = 1) {
  if (!actx || !SB[name] || !SB[name].length) return false;
  const s = actx.createBufferSource(), g = actx.createGain();
  s.buffer = pick(SB[name]); s.playbackRate.value = rate; g.gain.value = vol;
  s.connect(g).connect(master); s.start();
  return true;
}
document.addEventListener('visibilitychange', () => { if (actx) document.hidden ? actx.suspend() : actx.resume(); });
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
const later = (ms, fn) => setTimeout(fn, ms);
const sfx = {
  click: () => sample('click', 0.55) || tone(660, 0.08, 0.2, 'triangle', 880),
  open: () => sample('open', 0.5) || tone(660, 0.08, 0.2, 'triangle', 880),
  fwoop: () => sample('bag', 0.22, R(1.1, 1.7)) || (noise(0.2, 0.13, 'bandpass', 1100, 260, 0.01), tone(300, 0.14, 0.05, 'sine', 150)),
  step: (kind) => sample(kind, kind === 'stepLeaves' ? 0.32 : 0.22, R(0.9, 1.12)),
  coin: () => { tone(988, 0.09, 0.2, 'square'); later(85, () => tone(1319, 0.35, 0.2, 'square')); },
  found: () => [523, 659, 784, 1047].forEach((f, i) => later(i * 90, () => tone(f, 0.25, 0.22, 'triangle'))),
  ribbit: () => { for (let i = 0; i < 2; i++) later(i * 130, () => { tone(210, 0.1, 0.25, 'square', 120); noise(0.08, 0.06, 'bandpass', 500); }); },
  nope: () => sample('error', 0.45) || tone(220, 0.25, 0.18, 'sawtooth', 150),
  yay: () => { if (!sample('jingle', 0.7)) [523, 659, 784, 1047, 1319].forEach((f, i) => later(i * 110, () => tone(f, 0.32, 0.2, 'triangle'))); noise(1.6, 0.12, 'bandpass', 1400, 900, 0.2); },
  chirp: () => { const f = R(2600, 3600); tone(f, 0.07, 0.035, 'sine', f * 1.4); later(110, () => tone(f * 1.1, 0.07, 0.03, 'sine', f * 1.5)); },
  whoosh: () => noise(1.6, 0.25, 'bandpass', 300, 2200, 0.35),
  buy: () => { sample('confirm', 0.5); sfx.coin(); later(200, () => sfx.found()); },
};
let eng = null;
function engineStart() {
  if (!audio() || eng) return;
  const o1 = actx.createOscillator(), o2 = actx.createOscillator(), lp = actx.createBiquadFilter(), g = actx.createGain();
  o1.type = 'sawtooth'; o2.type = 'triangle';
  lp.type = 'lowpass'; lp.frequency.value = 500; g.gain.value = 0;
  o1.connect(lp); o2.connect(lp); lp.connect(g).connect(master);
  const n = actx.createBufferSource(), bp = actx.createBiquadFilter(), ng = actx.createGain();
  n.buffer = noiseBuf; n.loop = true; bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6; ng.gain.value = 0;
  n.connect(bp).connect(ng).connect(master);
  const rn = actx.createBufferSource(), hp = actx.createBiquadFilter(), rg = actx.createGain();
  rn.buffer = noiseBuf; rn.loop = true; rn.playbackRate.value = 0.8; hp.type = 'highpass'; hp.frequency.value = 2800; rg.gain.value = 0;
  rn.connect(hp).connect(rg).connect(master);
  o1.start(); o2.start(); n.start(); rn.start();
  eng = { o1, o2, lp, g, bp, ng, rg };
}
function engineUpdate(active, blowing, flying) {
  if (!eng) return;
  const t = actx.currentTime, b = blowerDef();
  const base = b.id === 'mower' ? 36 : b.id === 'push' ? 46 : 58;
  const rev = blowing ? 1.8 : 1;
  eng.o1.frequency.setTargetAtTime(base * rev, t, 0.12);
  eng.o2.frequency.setTargetAtTime(base * rev * 2.01, t, 0.12);
  eng.lp.frequency.setTargetAtTime(blowing ? 1100 : 420, t, 0.1);
  eng.g.gain.setTargetAtTime(active ? (blowing ? 0.05 : 0.022) : 0, t, 0.12);
  eng.ng.gain.setTargetAtTime(active && blowing ? 0.16 + b.power * 0.02 : 0, t, 0.08);
  eng.bp.frequency.setTargetAtTime(blowing ? 700 + b.power * 180 : 500, t, 0.1);
  eng.rg.gain.setTargetAtTime(active ? Math.min(0.14, flying * 0.001) : 0, t, 0.15);
}

// ---------------------------------------------------------------- input
const input = { jx: 0, jy: 0, joyId: null, joyX: 0, joyY: 0, blowId: null, camId: null, camX: 0, camY: 0, keys: {}, kbBlow: false };
// chase camera: always behind the worker, looking where they walk. A swipe peeks around, then it springs back.
const CAM_PITCH = 0.36;
const cam = { yaw: 0, pitch: CAM_PITCH, dist: 5.6, peekYaw: 0, peekPitch: 0, target: new THREE.Vector3(), pos: new THREE.Vector3(), menuT: 0 };
const JOY_R = 72;

function setBlowPressed(on) { ui.blow.classList.toggle('on', on); }
canvas.addEventListener('pointerdown', (e) => {
  audio(); engineStart();
  if (game.mode !== 'play') return;
  const leftZone = e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.28;
  if (leftZone && input.joyId === null) {
    input.joyId = e.pointerId; input.joyX = e.clientX; input.joyY = e.clientY;
    ui.joy.style.left = e.clientX + 'px'; ui.joy.style.top = e.clientY + 'px';
    ui.knob.style.transform = '';
  } else if (input.camId === null) {
    input.camId = e.pointerId; input.camX = e.clientX; input.camY = e.clientY;
  }
});
addEventListener('pointermove', (e) => {
  if (e.pointerId === input.joyId) {
    let dx = e.clientX - input.joyX, dy = e.clientY - input.joyY;
    const l = Math.hypot(dx, dy);
    if (l > JOY_R) { dx *= JOY_R / l; dy *= JOY_R / l; }
    input.jx = dx / JOY_R; input.jy = dy / JOY_R;
    ui.knob.style.transform = `translate(${dx}px,${dy}px)`;
    if (l > 10) hideTip('move');
  } else if (e.pointerId === input.camId) {
    cam.peekYaw = clamp(cam.peekYaw - (e.clientX - input.camX) * 0.0065, -2.2, 2.2);
    cam.peekPitch = clamp(cam.peekPitch + (e.clientY - input.camY) * 0.0045, 0.12 - CAM_PITCH, 1.1 - CAM_PITCH);
    input.camX = e.clientX; input.camY = e.clientY;
  }
});
function endPointer(e) {
  if (e.pointerId === input.joyId) {
    input.joyId = null; input.jx = input.jy = 0;
    ui.joy.style.left = ''; ui.joy.style.top = ''; ui.knob.style.transform = '';
  }
  if (e.pointerId === input.camId) input.camId = null;
  if (e.pointerId === input.blowId) { input.blowId = null; setBlowPressed(false); }
}
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);
ui.blow.addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  audio(); engineStart();
  input.blowId = e.pointerId; setBlowPressed(true); hideTip('blow');
});
ui.blow.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  input.keys[e.code] = true;
  if (e.code === 'Space') { input.kbBlow = true; audio(); engineStart(); e.preventDefault(); }
});
addEventListener('keyup', (e) => { input.keys[e.code] = false; if (e.code === 'Space') input.kbBlow = false; });
addEventListener('blur', () => { input.keys = {}; input.kbBlow = false; });

// ---------------------------------------------------------------- player (Mixamo Xbot as a placeholder worker)
const player = {
  root: new THREE.Group(), model: null, mixer: null, acts: {}, bones: {}, hipsH: 0.95,
  armLen: { r: [0.28, 0.26], l: [0.28, 0.26] },
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: Math.PI, speed: 0,
  rig: null, hat: null,
  body: null, collider: null, ctrl: null,
};
scene.add(player.root);

async function loadPlayer() {
  try {
    // the player made in the Player Maker (/players/), or the green X-Bot if nobody made one yet
    const mine = currentPlayer();
    let gltf = null;
    if (mine) {
      try { gltf = await buildPlayer(mine, { number: false }); } catch (e) { console.warn('My player failed to load, using X-Bot', e); }
    }
    if (!gltf) gltf = await new GLTFLoader().loadAsync('./assets/Xbot.glb');
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    model.scale.setScalar(PLAYER_H / (box.max.y - box.min.y));
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.frustumCulled = false;
        if (mine && gltf.def) return;
        const name = o.material.name || '';
        o.material = o.material.clone();
        o.material.color.set(/Joints/i.test(name) ? 0x3b3b3b : 0x3f8f4a);
      }
      if (o.isBone) player.bones[o.name.replace(/^mixamorig:?/, '')] = o;
    });
    player.model = model;
    player.root.add(model);
    player.mixer = new THREE.AnimationMixer(model);
    for (const n of ['idle', 'walk', 'run']) {
      const clip = gltf.animations.find((a) => a.name === n);
      if (clip) { const a = player.mixer.clipAction(clip); a.play(); a.setEffectiveWeight(n === 'idle' ? 1 : 0); player.acts[n] = a; }
    }
    player.mixer.update(0);
    player.root.updateMatrixWorld(true);
    const b = player.bones, wp = (bn) => bn.getWorldPosition(new THREE.Vector3());
    for (const [side, S] of [['r', 'Right'], ['l', 'Left']]) {
      if (b[S + 'Arm']) player.armLen[side] = [wp(b[S + 'Arm']).distanceTo(wp(b[S + 'ForeArm'])), wp(b[S + 'ForeArm']).distanceTo(wp(b[S + 'Hand']))];
    }
    if (b.Hips) player.hipsH = wp(b.Hips).y - player.root.position.y;
  } catch (e) {
    console.warn('Character failed to load, using a stand-in', e);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.2, 4, 8), new THREE.MeshStandardMaterial({ color: 0x3f8f4a }));
    m.position.y = 0.9; m.castShadow = true;
    player.root.add(m);
  }
  // orange cap
  const capMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.6 });
  const hat = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.015, 16, 1, false, -Math.PI / 2, Math.PI), capMat);
  brim.scale.set(1.1, 1, 1.4); brim.position.set(0, 0.005, 0.07);
  dome.castShadow = brim.castShadow = true;
  hat.add(dome, brim);
  scene.add(hat);
  player.hat = hat;
}

// --- simple IK on top of the Mixamo animation (same approach as the hoops game)
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), QI = new THREE.Quaternion();
function aimBone(bone, child, dir, w = 1) {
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
function armIK(side, target, pole) {
  const S = side === 'r' ? 'Right' : 'Left', b = player.bones;
  const upper = b[S + 'Arm'], lower = b[S + 'ForeArm'], hand = b[S + 'Hand'];
  if (!upper || !lower || !hand) return;
  const [la, lb] = player.armLen[side];
  const sh = upper.getWorldPosition(new THREE.Vector3());
  const to = target.clone().sub(sh);
  let d = to.length();
  const dir = to.divideScalar(d || 1);
  d = clamp(d, Math.abs(la - lb) + 0.01, (la + lb) * 0.995);
  const cosA = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-6) perp.set(0, -1, 0);
  perp.normalize();
  const elbow = sh.clone().addScaledVector(dir, la * cosA).addScaledVector(perp, la * sinA);
  aimBone(upper, lower, elbow.sub(sh).normalize());
  const reach = sh.clone().addScaledVector(dir, d);
  lower.getWorldPosition(_d);
  aimBone(lower, hand, reach.sub(_d).normalize());
}

// ---------------------------------------------------------------- blower models (root-local: +z forward, -x is the worker's right)
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, ...o });
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function rod(a, b, r, mat, seg = 10) { // cylinder from a to b
  const dir = new THREE.Vector3().subVectors(b, a), len = dir.length();
  const m = mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}
function buildRig(id) {
  const def = BLOWERS.find((b) => b.id === id);
  const g = new THREE.Group();
  const body = M(def.color, { roughness: 0.4 });
  const dark = M(0x222222, { roughness: 0.7 });
  const grey = M(0xd8d8d8, { roughness: 0.35 });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const rig = { group: g, id, gripR: null, gripL: null, nozzle: V(0, 0.3, 1.3), seated: false, wheels: [] };

  if (id === 'hand' || id === 'pack') {
    const grip = V(-0.2, 1.0, 0.34), nozzle = V(-0.2, 0.3, 1.38);
    if (id === 'hand') {
      g.add(mesh(new THREE.BoxGeometry(0.2, 0.24, 0.34), body, -0.22, 0.85, 0.3));
      g.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 16).rotateZ(Math.PI / 2), dark, -0.22, 0.84, 0.18));
    } else {
      g.add(mesh(new THREE.BoxGeometry(0.44, 0.52, 0.26), body, 0, 1.2, -0.3));
      g.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.24, 18).rotateZ(Math.PI / 2), dark, 0, 1.0, -0.36));
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.06, 0.34), dark, 0, 0.92, -0.32));
      const hose = new THREE.CatmullRomCurve3([V(-0.2, 0.95, -0.34), V(-0.38, 0.78, -0.1), V(-0.3, 0.86, 0.18), V(-0.2, 0.95, 0.32)]);
      const hm = mesh(new THREE.TubeGeometry(hose, 24, 0.05, 10), M(0x333333, { roughness: 0.8 }));
      g.add(hm);
    }
    g.add(mesh(new THREE.BoxGeometry(0.05, 0.07, 0.16), dark, grip.x, grip.y + 0.02, grip.z));
    g.add(rod(V(-0.2, 0.92, 0.38), nozzle, 0.055, grey, 14));
    const tip = mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.12, 14), body);
    tip.position.copy(nozzle); tip.quaternion.setFromUnitVectors(UP, nozzle.clone().sub(V(-0.2, 0.92, 0.38)).normalize());
    g.add(tip);
    rig.gripR = grip; rig.gripL = V(-0.1, 0.7, 0.72); rig.nozzle = nozzle;
  } else if (id === 'push') {
    g.add(mesh(new THREE.BoxGeometry(0.66, 0.42, 0.62), body, 0, 0.42, 1.05));
    g.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.26, 16), dark, 0, 0.74, 1.05));
    g.add(mesh(new THREE.BoxGeometry(0.3, 0.06, 0.2), body, 0, 0.9, 1.05));
    for (const s of [-1, 1]) {
      const w = mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 20).rotateZ(Math.PI / 2), dark, s * 0.4, 0.26, 0.92);
      g.add(w); rig.wheels.push(w);
      g.add(rod(V(s * 0.24, 0.6, 0.8), V(s * 0.23, 1.0, 0.34), 0.022, grey));
    }
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10), dark, 0, 0.08, 1.32));
    g.add(rod(V(-0.26, 1.0, 0.34), V(0.26, 1.0, 0.34), 0.026, dark));
    const chute = mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.36, 16).rotateX(Math.PI / 2), body, 0.12, 0.3, 1.48);
    g.add(chute);
    rig.gripR = V(-0.22, 1.0, 0.34); rig.gripL = V(0.22, 1.0, 0.34); rig.nozzle = V(0.12, 0.3, 1.68);
  } else { // riding mower
    rig.seated = true;
    g.add(mesh(new THREE.BoxGeometry(1.0, 0.22, 1.7), body, 0, 0.32, 0.25));
    g.add(mesh(new THREE.BoxGeometry(1.3, 0.12, 0.9), dark, 0, 0.2, 0.25));
    g.add(mesh(new THREE.BoxGeometry(0.9, 0.38, 0.72), body, 0, 0.62, 0.78));
    g.add(mesh(new THREE.BoxGeometry(0.92, 0.06, 0.74), M(0xffd84d), 0, 0.83, 0.78));
    g.add(mesh(new THREE.BoxGeometry(0.52, 0.12, 0.46), dark, 0, 0.82, -0.22));
    g.add(mesh(new THREE.BoxGeometry(0.52, 0.5, 0.1), dark, 0, 1.08, -0.47));
    g.add(rod(V(0, 0.8, 0.5), V(0, 1.12, 0.26), 0.03, dark));
    const sw = mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 24), dark, 0, 1.13, 0.25);
    sw.rotation.x = -Math.PI / 2 + 0.5; g.add(sw);
    for (const s of [-1, 1]) {
      const rw = mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 22).rotateZ(Math.PI / 2), dark, s * 0.6, 0.34, -0.3);
      const fw = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 18).rotateZ(Math.PI / 2), dark, s * 0.5, 0.22, 0.92);
      g.add(rw, fw); rig.wheels.push(rw, fw);
    }
    const blowerBox = M(0xff7a1a, { roughness: 0.4 });
    g.add(mesh(new THREE.BoxGeometry(0.7, 0.4, 0.3), blowerBox, 0, 0.42, 1.28));
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.4, 18).rotateX(Math.PI / 2), blowerBox, 0, 0.32, 1.55));
    rig.gripR = V(-0.16, 1.15, 0.25); rig.gripL = V(0.16, 1.15, 0.25); rig.nozzle = V(0, 0.32, 1.78);
  }
  return rig;
}
function setRig(id) {
  if (player.rig) {
    player.root.remove(player.rig.group);
    player.rig.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }
  player.rig = buildRig(id);
  player.root.add(player.rig.group);
  if (player.model) {
    const seated = player.rig.seated;
    player.model.position.set(0, seated ? 0.95 - player.hipsH : 0, seated ? -0.2 : 0);
  }
}

// ---------------------------------------------------------------- shared materials / geometry
let leafGeoBase = null, leafMat = null, grassGeo = null, grassMat = null;
const grassUni = {
  uTime: { value: 0 }, uBlowPos: { value: new THREE.Vector3() }, uBlowDir: { value: new THREE.Vector2(0, 1) },
  uBlowRange: { value: 4 }, uBlowCos: { value: 0.9 }, uBlowAmt: { value: 0 },
};
function buildShared() {
  // cupped leaf: lies in the XZ plane
  leafGeoBase = new THREE.PlaneGeometry(1, 1, 2, 2).rotateX(-Math.PI / 2);
  const p = leafGeoBase.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, 0.09 - x * x * 0.36 - z * z * 0.1); }
  leafGeoBase.computeVertexNormals();
  leafMat = new THREE.MeshLambertMaterial({ map: TEX.leaf, alphaTest: 0.5, side: THREE.DoubleSide });
  leafMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShape;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * 0.25 + vec2(mod(aShape, 4.0) * 0.25, 0.75 - floor(aShape / 4.0) * 0.25);');
  };

  // a grass tuft: 7 tapered blades, normals pointing up for soft lawn shading
  const pos = [], col = [], nrm = [];
  const cBase = new THREE.Color('#3a4a1c'), cTip = new THREE.Color('#a8a85a');
  for (let b = 0; b < 7; b++) {
    const a = R(0, Math.PI * 2), r = R(0, 0.11), bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const fa = R(0, Math.PI * 2), wdt = R(0.012, 0.02), h = R(0.6, 1.0);
    const lx = Math.cos(a) * R(0.02, 0.07), lz = Math.sin(a) * R(0.02, 0.07);
    const px = Math.cos(fa) * wdt, pz = Math.sin(fa) * wdt;
    const v = [
      [bx - px, 0, bz - pz], [bx + px, 0, bz + pz],
      [bx - px * 0.6 + lx * 0.4, h * 0.55, bz - pz * 0.6 + lz * 0.4], [bx + px * 0.6 + lx * 0.4, h * 0.55, bz + pz * 0.6 + lz * 0.4],
      [bx + lx, h, bz + lz],
    ];
    const tris = [[0, 1, 2], [1, 3, 2], [2, 3, 4]];
    for (const t of tris) for (const k of t) {
      pos.push(...v[k]); nrm.push(0, 1, 0);
      const c = cBase.clone().lerp(cTip, v[k][1] / h);
      col.push(c.r, c.g, c.b);
    }
  }
  grassGeo = new THREE.BufferGeometry();
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  grassGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  grassMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, grassUni, coverUni);
    sh.vertexShader = 'uniform float uTime;\nuniform vec3 uBlowPos;\nuniform vec2 uBlowDir;\nuniform float uBlowRange;\nuniform float uBlowCos;\nuniform float uBlowAmt;\nuniform sampler2D uCover;\nuniform vec2 uCoverOrigin, uCoverSize;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', /* glsl */`
        #include <begin_vertex>
        float hgt = clamp(position.y, 0.0, 1.0);
        vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        transformed.y *= 1.0 - 0.8 * smoothstep(0.25, 0.9, texture2D(uCover, (ip - uCoverOrigin) / uCoverSize).r); // hidden under thick leaves
        float sw = sin(uTime * 1.6 + ip.x * 0.5 + ip.y * 0.35) * 0.6 + sin(uTime * 2.9 + ip.x * 1.7) * 0.3;
        vec2 off = vec2(sw * 0.05, sw * 0.03);
        vec2 dv = ip - uBlowPos.xz; float dl = length(dv);
        if (uBlowAmt > 0.0 && dl < uBlowRange) {
          vec2 dn = dv / max(dl, 0.001);
          if (dot(dn, uBlowDir) > uBlowCos || dl < 0.6) {
            float f = (1.0 - dl / uBlowRange) * uBlowAmt;
            off += (dn * 0.5 + uBlowDir * 0.5) * f * (0.12 + 0.04 * sin(uTime * 30.0 + ip.x * 9.0));
          }
        }
        transformed.x += off.x * hgt * hgt * sign(instanceMatrix[0][0]);
        transformed.z += off.y * hgt * hgt * sign(instanceMatrix[2][2]);
      `);
  };
}

// ---------------------------------------------------------------- world: static scenery shared by every yard
function buildBackdrop() {
  const ground = new THREE.Mesh(planeXZ(500, 500, 2.6), MAT.lawn);
  ground.receiveShadow = true;
  scene.add(ground);
}

// ---------------------------------------------------------------- yard building
let yard = null;
let world = null;

function disposeTree(o) {
  o.traverse((c) => {
    if (c.isInstancedMesh) c.dispose();
    if (c.geometry && !c.geometry.userData.shared) c.geometry.dispose();
    if (c.material && !c.material.userData?.shared) {
      (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => { if (m.map?.userData.own) m.map.dispose(); m.dispose(); });
    }
  });
}
function clearYard() {
  if (!yard) return;
  scene.remove(yard.group);
  disposeTree(yard.group);
  for (const t of yard.treasures) { if (t.sprite) t.sprite.material.dispose(); }
  if (yard.coverTex) yard.coverTex.dispose();
  if (world) {
    if (player.ctrl) world.removeCharacterController(player.ctrl);
    world.free();
    world = null; player.ctrl = null; player.body = null; player.collider = null;
  }
  yard = null;
}

const own = (t) => { t.userData.own = true; return t; };
function sidingMat(color, repY) {
  const t = own(TEX.siding.clone()); t.repeat.set(1, repY); t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ color, map: t, roughness: 0.85 });
}
function gableRoof(width, depth, rise, wallMat, roofMat) {
  const shape = new THREE.Shape([new THREE.Vector2(-depth / 2 - 0.5, 0), new THREE.Vector2(depth / 2 + 0.5, 0), new THREE.Vector2(0, rise)]);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width + 0.7, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-(width + 0.7) / 2, 0, 0);
  const m = new THREE.Mesh(geo, [wallMat, roofMat]);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function addWindow(group, x, y, z, w, h, trimMat, shutterMat, glassMat, rotY = 0) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.06), trimMat, 0, 0, 0.01));
  g.add(mesh(new THREE.BoxGeometry(w, h, 0.04), glassMat, 0, 0, 0.04));
  g.add(mesh(new THREE.BoxGeometry(0.05, h, 0.03), trimMat, 0, 0, 0.07));
  g.add(mesh(new THREE.BoxGeometry(w, 0.05, 0.03), trimMat, 0, 0, 0.07));
  g.add(mesh(new THREE.BoxGeometry(w + 0.3, 0.07, 0.14), trimMat, 0, -h / 2 - 0.1, 0.06));
  if (shutterMat) for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(w * 0.45, h + 0.1, 0.04), shutterMat, s * (w / 2 + w * 0.25 + 0.12), 0, 0.03));
  g.position.set(x, y, z); g.rotation.y = rotY;
  group.add(g);
}
function pumpkin(x, y, z, s) {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(0.22, 18, 12);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const k = 1 + 0.07 * Math.cos(Math.atan2(vz, vx) * 8);
    p.setXYZ(i, vx * k, vy * 0.72, vz * k);
  }
  geo.computeVertexNormals();
  g.add(mesh(geo, M(0xe8731a, { roughness: 0.55 }), 0, 0.16, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.1, 6), M(0x4b6b2a), 0, 0.33, 0));
  g.position.set(x, y, z); g.scale.setScalar(s);
  return g;
}
function simpleHouse(group, x, z, rotY, color, roofColor, w, d, h) {
  const g = new THREE.Group();
  const wall = sidingMat(color, h / 1.6);
  const body = mesh(new THREE.BoxGeometry(w, h, d), wall, 0, h / 2, 0);
  g.add(body);
  const gable = sidingMat(color, 1); gable.map.repeat.set(0.6, 0.6);
  const roof = gableRoof(w, d, d * 0.36, gable, new THREE.MeshStandardMaterial({ color: roofColor, map: TEX.shingle, roughness: 0.9 }));
  roof.position.y = h; g.add(roof);
  const trim = M(0xffffff), glass = M(0x2a3b4f, { roughness: 0.08, metalness: 0.3 });
  g.add(mesh(new THREE.BoxGeometry(1, 2.1, 0.08), M(pick(['#7a2e2e', '#2e4a7a', '#2f5d3a'])), 0, 1.05, d / 2 + 0.03));
  addWindow(g, -w * 0.28, 1.6, d / 2 + 0.02, 1.2, 1.2, trim, null, glass);
  addWindow(g, w * 0.28, 1.6, d / 2 + 0.02, 1.2, 1.2, trim, null, glass);
  g.position.set(x, 0, z); g.rotation.y = rotY;
  group.add(g);
}
function flat(group, geo, mat, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.receiveShadow = true;
  group.add(m);
  return m;
}

function buildYard(index) {
  clearYard();
  const Y = YARDS[index];
  const w = Y.w, d = Y.d;
  const group = new THREE.Group();
  scene.add(group);
  const frontZ = -d / 2;             // house front wall
  const backZ = frontZ - 1.5;        // fence returns beside the house
  const lawnEnd = d / 2;
  const curbZ = d / 2 + 4.2;
  const hw = Math.min(w * 0.55, 16), hd = 9;
  const wallH = Y.stories === 2 ? 5.8 : 3.0;
  const garageW = 5;
  const houseRight = Y.garage ? hw / 2 + garageW : hw / 2;
  // driveway: up to the garage, or along the right side of the house
  const driveX = Y.garage ? hw / 2 + garageW / 2 : (hw / 2 + w / 2) / 2;
  const driveW = Y.garage ? 4.2 : Math.min(3.2, w / 2 - hw / 2 - 0.5);

  const L = {
    index, def: Y, w, d, group, frontZ, backZ, curbZ,
    boxes: [], circles: [], camBoxes: [], zones: [], treesXZ: [], treasures: [],
    bounds: { x0: -w / 2 + 0.12, x1: w / 2 - 0.12, z0: backZ + 0.1, z1: curbZ - 0.05 },
    noGrass: [], hard: [], walls: [],
  };
  yard = L;

  // --- street, curbs, sidewalks
  const ext = 220;
  flat(group, planeXZ(ext, 1.5, 2.5), MAT.drive, 0, 0.025, lawnEnd + 1.15);
  flat(group, planeXZ(ext, 1.5, 2.5), MAT.drive, 0, 0.025, curbZ + 12.6);
  L.hard.push({ x0: -ext / 2, x1: ext / 2, z0: lawnEnd + 0.4, z1: lawnEnd + 1.9 });
  const street = flat(group, new THREE.PlaneGeometry(ext, 9).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: own(TEX.asphalt.clone()), roughness: 0.9 }), 0, 0.02, curbZ + 4.7);
  street.material.map.repeat.set(ext / 4, 9 / 4); street.material.map.needsUpdate = true;
  const curbMat = new THREE.MeshStandardMaterial({ map: A.tex.drive.map, color: 0xd8d4cc, roughness: 0.9 });
  for (const cz of [curbZ + 0.1, curbZ + 9.3]) group.add(mesh(new THREE.BoxGeometry(ext, 0.15, 0.2), curbMat, 0, 0.075, cz));

  // --- concrete driveway (+ apron through the strip of grass by the street)
  const dz0 = Y.garage ? frontZ : backZ + 0.15, dz1 = lawnEnd + 0.4;
  flat(group, planeXZ(driveW, dz1 - dz0, 3), MAT.drive, driveX, 0.022, (dz0 + dz1) / 2);
  flat(group, planeXZ(driveW, curbZ - lawnEnd - 1.9, 3), MAT.drive, driveX, 0.022, (lawnEnd + 1.9 + curbZ) / 2);
  for (const r of [{ z0: dz0, z1: dz1 }, { z0: lawnEnd + 1.9, z1: curbZ }]) {
    const b = { x0: driveX - driveW / 2, x1: driveX + driveW / 2, ...r };
    L.noGrass.push(b); L.hard.push(b);
  }
  // --- paver walkway from the porch to the sidewalk
  const wz0 = frontZ + 1.5, wz1 = lawnEnd + 0.4;
  flat(group, planeXZ(1.4, wz1 - wz0, 1.4), MAT.pavers, 0, 0.024, (wz0 + wz1) / 2);
  L.noGrass.push({ x0: -0.75, x1: 0.75, z0: wz0, z1: wz1 });
  L.hard.push({ x0: -1.4, x1: 1.4, z0: frontZ, z1: wz1 });

  // --- the house
  const trimMat = M(0xffffff, { roughness: 0.6 });
  const glassMat = M(0x23364a, { roughness: 0.06, metalness: 0.4 });
  const shutterMat = M(Y.shutter, { roughness: 0.6 });
  const wall = sidingMat(Y.house, wallH / 1.6);
  const roofMat = new THREE.MeshStandardMaterial({ color: Y.roof, map: TEX.shingle, roughness: 0.9 });
  const gableWall = sidingMat(Y.house, 0.6); gableWall.map.repeat.set(0.6, 0.6);
  const house = new THREE.Group();
  house.add(mesh(new THREE.BoxGeometry(hw, wallH, hd), wall, 0, wallH / 2, frontZ - hd / 2));
  const roof = gableRoof(hw, hd, hd * 0.38, gableWall, roofMat);
  roof.position.set(0, wallH, frontZ - hd / 2); house.add(roof);
  house.add(mesh(new THREE.BoxGeometry(hw + 0.1, 0.25, hd + 0.1), M(0x9a948a, { roughness: 0.9 }), 0, 0.12, frontZ - hd / 2)); // foundation
  house.add(mesh(new THREE.BoxGeometry(hw + 0.4, 0.14, 0.14), trimMat, 0, wallH - 0.05, frontZ + 0.05)); // fascia
  const chim = new THREE.MeshStandardMaterial({ map: TEX.brick, roughness: 0.9 });
  house.add(mesh(new THREE.BoxGeometry(0.9, hd * 0.38 + 1.6, 0.9), chim, hw / 2 - 1.4, wallH + (hd * 0.38 + 1.6) / 2 - 0.4, frontZ - hd / 2 - 1));
  // porch + door
  const stoneMat = new THREE.MeshStandardMaterial({ map: A.tex.drive.map, normalMap: A.tex.drive.normal, color: 0xcfc8bc, roughness: 0.9 });
  house.add(mesh(new THREE.BoxGeometry(2.8, 0.25, 1.5), stoneMat, 0, 0.125, frontZ + 0.75));
  house.add(mesh(new THREE.BoxGeometry(2.2, 0.25, 0.8), stoneMat, 0, 0.375, frontZ + 0.4));
  house.add(mesh(new THREE.BoxGeometry(1.3, 2.35, 0.08), trimMat, 0, 0.5 + 1.1, frontZ + 0.03));
  house.add(mesh(new THREE.BoxGeometry(1.05, 2.15, 0.1), M(Y.door, { roughness: 0.4 }), 0, 0.5 + 1.05, frontZ + 0.05));
  house.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), M(0xd4af37, { metalness: 0.9, roughness: 0.2 }), 0.38, 1.55, frontZ + 0.13));
  house.add(mesh(new THREE.BoxGeometry(0.16, 0.28, 0.12), M(0x222222), 0.95, 2.35, frontZ + 0.08));
  house.add(pumpkin(-0.85, 0.25, frontZ + 1.0, 1.0), pumpkin(0.9, 0.25, frontZ + 1.1, 0.8), pumpkin(-0.6, 0.5, frontZ + 0.5, 0.6));
  // windows
  const nWin = Math.max(1, Math.floor((hw / 2 - 1.6) / 2.6));
  for (let i = 0; i < nWin; i++) {
    for (const s of [-1, 1]) {
      const x = s * (2.2 + i * 2.6 + 0.6);
      if (Math.abs(x) > hw / 2 - 0.9) continue;
      addWindow(house, x, 1.65, frontZ + 0.01, 1.1, 1.3, trimMat, shutterMat, glassMat);
      if (Y.stories === 2) addWindow(house, x, 4.4, frontZ + 0.01, 1.1, 1.2, trimMat, shutterMat, glassMat);
    }
  }
  if (Y.stories === 2) addWindow(house, 0, 4.4, frontZ + 0.01, 1.0, 1.1, trimMat, shutterMat, glassMat);
  for (const s of [-1, 1]) addWindow(house, s * (hw / 2 + 0.01), 1.65, frontZ - hd / 2, 1.1, 1.3, trimMat, null, glassMat, s * Math.PI / 2);
  group.add(house);
  L.boxes.push({ x0: -hw / 2, x1: hw / 2, z0: frontZ - hd, z1: frontZ, h: 20 });
  L.boxes.push({ x0: -1.4, x1: 1.4, z0: frontZ, z1: frontZ + 1.5, h: 0.5 });
  L.camBoxes.push(new THREE.Box3(new THREE.Vector3(-hw / 2 - 0.4, 0, frontZ - hd - 0.6), new THREE.Vector3(hw / 2 + 0.4, wallH + hd * 0.4, frontZ + 0.2)));
  if (Y.garage) {
    const gx = hw / 2 + garageW / 2, gh = 3.0, gd = 7;
    const gwall = sidingMat(Y.house, gh / 1.6);
    group.add(mesh(new THREE.BoxGeometry(garageW, gh, gd), gwall, gx, gh / 2, frontZ - gd / 2));
    const groof = gableRoof(garageW, gd, gd * 0.3, gableWall, roofMat);
    groof.position.set(gx, gh, frontZ - gd / 2); group.add(groof);
    group.add(mesh(new THREE.BoxGeometry(3.6, 2.4, 0.08), M(0xf4f1ea, { roughness: 0.6 }), gx, 1.2, frontZ + 0.03));
    for (let i = 1; i < 4; i++) group.add(mesh(new THREE.BoxGeometry(3.6, 0.03, 0.03), M(0xc9c4b8), gx, i * 0.6, frontZ + 0.08));
    L.boxes.push({ x0: hw / 2, x1: hw / 2 + garageW, z0: frontZ - gd, z1: frontZ, h: 20 });
    L.camBoxes.push(new THREE.Box3(new THREE.Vector3(hw / 2, 0, frontZ - gd - 0.4), new THREE.Vector3(hw / 2 + garageW + 0.3, gh + gd * 0.32, frontZ + 0.2)));
  }

  // --- mulch flower beds along the front of the house, with real bushes and daisies
  const bushes = [], daisies = [], grassClumps = [];
  const edgeMat = M(0x5a5048, { roughness: 0.9 });
  for (const s of [-1, 1]) {
    const x0 = 1.55, x1 = hw / 2 - 0.15;
    if (x1 - x0 < 1) continue;
    const bw = x1 - x0, bx = s * (x0 + bw / 2);
    flat(group, planeXZ(bw, 1.4, 1.6), MAT.mulch, bx, 0.026, frontZ + 0.7);
    group.add(mesh(new THREE.BoxGeometry(bw, 0.08, 0.05), edgeMat, bx, 0.04, frontZ + 1.42));
    L.noGrass.push({ x0: bx - bw / 2, x1: bx + bw / 2, z0: frontZ, z1: frontZ + 1.45 });
    for (let x = x0 + 0.5; x < x1 - 0.3; x += R(1.0, 1.25)) {
      bushes.push(place(s * x, frontZ + 0.66, R(0, 6.28), R(0.95, 1.2)));
      L.circles.push({ x: s * x, z: frontZ + 0.66, r: 0.36, h: 1.0 });
      if (Math.random() < 0.6) daisies.push(place(s * (x + 0.55), frontZ + 1.15, R(0, 6.28), R(0.8, 1.1)));
    }
  }

  // --- plank fences
  const fenceLines = [
    [-w / 2, backZ, -w / 2, lawnEnd], [w / 2, backZ, w / 2, lawnEnd],
    [-w / 2, backZ, -hw / 2, backZ], [houseRight, backZ, w / 2, backZ],
  ];
  buildFence(group, fenceLines, L, grassClumps);

  // --- neighbourhood
  const nb = ['#d8c9a8', '#a9c1d9', '#c98f73', '#e6e1d3', '#9fb59a', '#d9b44a', '#b9a0c9'];
  for (const s of [-1, 1]) simpleHouse(group, s * (w / 2 + 9), frontZ - 4.5, 0, pick(nb), pick(['#3b3f4a', '#5a3b2c', '#2f2f33']), 11, 9, 3.2);
  for (let x = -42; x <= 42; x += 14) simpleHouse(group, x + R(-1.5, 1.5), curbZ + 21, Math.PI, pick(nb), pick(['#3b3f4a', '#5a3b2c', '#2f2f33']), R(9, 12), 9, R(3, 5.6));

  // --- lilacs and bushes along the outside of the side fences
  const lilacs = [];
  for (const s of [-1, 1]) for (let z = backZ + 1.5; z < lawnEnd - 0.5; z += R(3.6, 4.6)) lilacs.push(place(s * (w / 2 + R(1.4, 2.0)), z, R(0, 6.28), R(0.75, 0.95)));
  scatterMix(group, 'lilacs', ['Lilac_small_bush_1', 'Lilac_bush_3'], 1, lilacs, true);

  // --- yard trees: real autumn oaks and maples
  const zoneXs = Y.zones.map((f) => f * w);
  const zoneZ = lawnEnd + 3.0;
  const tScale = w < 19 ? 0.85 : 1;
  const names = YARD_TREES.slice().sort(() => Math.random() - 0.5);
  let tries = 0;
  while (L.treesXZ.length < Y.trees && tries++ < 600) {
    const x = R(-w / 2 + 2.6, w / 2 - 2.6), z = R(frontZ + 4.2, lawnEnd - 1.6);
    if (L.treesXZ.some((t) => Math.hypot(t.x - x, t.z - z) < 7.5)) continue;
    if (Math.abs(x - driveX) < driveW / 2 + 1.8) continue;
    if (Math.abs(x) < 2.4) continue; // keep the walkway clear
    if (zoneXs.some((zx) => Math.hypot(zx - x, zoneZ - z) < 5.5)) continue;
    L.treesXZ.push({ x, z });
  }
  if (!L.treesXZ.length) L.treesXZ.push({ x: -w / 4, z: 0 });
  L.treesXZ.forEach((t, i) => {
    const pf = treePF(names[i % names.length]);
    const s = tScale * R(0.92, 1.08);
    group.add(makeTree(pf, t.x, t.z, R(0, 6.28), s, [0, 20, 40, 75], true));
    t.r = pf.radius * s;
    L.circles.push({ x: t.x, z: t.z, r: pf.trunkR * s + 0.05, h: 20 });
    for (let k = 0; k < 6; k++) { const a = R(0, 6.28), rr = pf.trunkR * s + R(0.1, 0.35); grassClumps.push(place(t.x + Math.cos(a) * rr, t.z + Math.sin(a) * rr, R(0, 6.28), R(0.9, 1.3))); }
  });
  // background: big maples and oaks behind the houses, more trees down the street
  const bg = [];
  for (let i = 0; i < 7; i++) bg.push([R(-w / 2 - 25, w / 2 + 25), frontZ - hd - R(6, 18), BIG_TREES, R(0.8, 1.0)]);
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) bg.push([s * (w / 2 + R(7, 16)), R(frontZ + 2, lawnEnd - 2), YARD_TREES, R(0.85, 1.05)]);
  for (let x = -49; x <= 49; x += 14) bg.push([x + R(-2, 2), curbZ + R(13.5, 14.5), YARD_TREES, R(0.8, 1.0)]);
  for (const [x, z, list, s] of bg) group.add(makeTree(treePF(pick(list)), x, z, R(0, 6.28), s, [0, 22, 42, 70], false));

  // --- leaf bags at the curb
  for (const zx of zoneXs) buildZone(group, zx, zoneZ, w > 25 ? 2.4 : 2.1, L);
  // mailbox
  const mbx = zoneXs[0] + (zoneXs.length > 1 ? 4 : 3.3);
  group.add(mesh(new THREE.BoxGeometry(0.1, 1.05, 0.1), M(0x6b4a2b), mbx, 0.52, curbZ - 0.5));
  group.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.45, 14, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), M(0x2c3e70), mbx, 1.08, curbZ - 0.5));
  group.add(mesh(new THREE.BoxGeometry(0.3, 0.15, 0.45), M(0x2c3e70), mbx, 1.03, curbZ - 0.5));
  L.circles.push({ x: mbx, z: curbZ - 0.5, r: 0.12, h: 1.2 });
  for (let k = 0; k < 4; k++) grassClumps.push(place(mbx + R(-0.3, 0.3), curbZ - 0.5 + R(-0.3, 0.3), R(0, 6.28), R(0.8, 1.1)));

  // --- small plants: bushes in the beds, grass clumps, clover and daisies in the lawn, ivy on the house
  scatterMix(group, 'bushes', ['Bush_medium_002', 'Bush_medium_004', 'Bush_medium_005'], 1, bushes, true);
  const clover = [];
  const lawnArea = w * (lawnEnd - frontZ);
  for (let k = 0; k < lawnArea * 0.25; k++) {
    const x = R(-w / 2 + 0.3, w / 2 - 0.3), z = R(frontZ + 1.6, lawnEnd - 0.2);
    if (L.noGrass.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)) continue;
    if (Math.random() < 0.85) clover.push(place(x, z, R(0, 6.28), R(0.9, 1.4)));
    else daisies.push(place(x, z, R(0, 6.28), R(0.7, 1.0)));
  }
  scatterMix(group, 'clover', ['clover_1', 'clover_2_flower', 'clover_3'], 1, clover);
  scatterMix(group, 'daisies', ['Daisy_patch_small_1', 'Daisy_patch_small_3', 'Daisy_2'], 1, daisies);
  scatterMix(group, 'grass_clumps', ['Grass_large_1', 'Grass_medium_2', 'Grass_small_3'], 0, grassClumps);
  const ivy = [];
  for (const s of [-1, 1]) ivy.push(place(s * (hw / 2 + 0.02), frontZ - 2.0, s * Math.PI / 2, 0.9));
  scatter(group, prefab('ivy', 'Ivy_wall_2'), 1, ivy);
  scatter(group, prefab('ivy', 'Ivy_corner_1'), 1, [place(-hw / 2, frontZ, 0, 0.85)]);

  // --- grass tufts that bend in the blower wind, and the leaf carpet
  buildGrass(group, L, hw, houseRight);

  // --- physics + treasures + leaves
  buildPhysics(L, houseRight);
  placeTreasures(L);
  buildLeaves(L);
  buildCover(L);
  buildWalls(L);
}

function buildFence(group, lines, L, grassClumps) {
  const H = 1.55;
  const posts = [];
  for (const [x0, z0, x1, z1] of lines) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.2) continue;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    const rot = Math.atan2(-uz, ux);
    const geo = new THREE.BoxGeometry(len, H, 0.05);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 1.6, uv.getY(i) * H / 1.6);
    geo.translate(0, H / 2 + 0.04, 0);
    const panel = new THREE.Mesh(geo, MAT.fence);
    panel.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); panel.rotation.y = rot;
    panel.castShadow = true; panel.receiveShadow = true;
    group.add(panel);
    for (const y of [0.3, 1.3]) { // rails on the yard side
      const rm = mesh(new THREE.BoxGeometry(len, 0.09, 0.05), MAT.post, (x0 + x1) / 2, y, (z0 + z1) / 2);
      rm.rotation.y = rot; group.add(rm);
    }
    for (let t = 0; t <= len + 0.01; t += Math.max(1.5, len / Math.ceil(len / 2.4))) posts.push([x0 + ux * t, z0 + uz * t]);
    for (let t = R(0.2, 0.6); t < len; t += R(0.55, 1.0)) { // grass at the foot of the fence
      const side = (x0 === x1 ? (x0 < 0 ? 1 : -1) : 1) * 0.16;
      grassClumps.push(place(x0 + ux * t + (x0 === x1 ? side : 0), z0 + uz * t + (x0 === x1 ? 0 : side), R(0, 6.28), R(0.8, 1.3)));
    }
    L.boxes.push({ x0: Math.min(x0, x1) - 0.1, x1: Math.max(x0, x1) + 0.1, z0: Math.min(z0, z1) - 0.1, z1: Math.max(z0, z1) + 0.1, h: H, fence: true });
  }
  const pgeo = new THREE.BoxGeometry(0.12, H + 0.15, 0.12).translate(0, (H + 0.15) / 2, 0);
  const pm = new THREE.InstancedMesh(pgeo, MAT.post, posts.length);
  const m4 = new THREE.Matrix4();
  posts.forEach(([x, z], i) => pm.setMatrixAt(i, m4.makeTranslation(x, 0, z)));
  pm.castShadow = true; pm.receiveShadow = true;
  group.add(pm);
}

function buildZone(group, x, z, r, L) {
  const zone = { x, z, r, bags: [], ring: null, arrow: null, label: null };
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.14, r, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd84d, transparent: true, opacity: 0.9, depthWrite: false }));
  ring.position.set(x, 0.045, z); group.add(ring);
  const disk = new THREE.Mesh(new THREE.CircleGeometry(r - 0.14, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd84d, transparent: true, opacity: 0.12, depthWrite: false }));
  disk.position.set(x, 0.04, z); group.add(disk);
  const mats = [M(0xffffff, { map: TEX.kraft, roughness: 0.95 }), null, M(0xffffff, { map: TEX.bagTop, roughness: 1 }), null, null, M(0xffffff, { map: TEX.bagFront, roughness: 0.95 })];
  mats[1] = mats[3] = mats[4] = mats[0];
  for (let i = -1; i <= 1; i++) {
    const bag = mesh(new THREE.BoxGeometry(0.55, 0.95, 0.4), mats, x + i * 0.72, 0.475, z + r * 0.55);
    bag.rotation.y = R(-0.15, 0.15);
    group.add(bag);
    zone.bags.push({ mesh: bag, pulse: 0, mouth: new THREE.Vector3(x + i * 0.72, 0.95, z + r * 0.55) });
  }
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 4).rotateX(Math.PI), new THREE.MeshStandardMaterial({ color: 0xffd84d, emissive: 0xffa000, emissiveIntensity: 0.6 }));
  arrow.position.set(x, 2.4, z); group.add(arrow);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.label, transparent: true, depthWrite: false }));
  label.scale.set(2.2, 0.69, 1); label.position.set(x, 3.6, z); group.add(label);
  Object.assign(zone, { ring, disk, arrow, label });
  L.zones.push(zone);
}

function buildGrass(group, L, hw, houseRight) {
  const { w, d, frontZ, backZ, curbZ } = L;
  const rects = [
    { x0: -w / 2 + 0.05, x1: w / 2 - 0.05, z0: frontZ + 0.1, z1: d / 2 + 0.38 },
    { x0: -w / 2 + 0.05, x1: -hw / 2, z0: backZ, z1: frontZ + 0.1 },
    { x0: houseRight, x1: w / 2 - 0.05, z0: backZ, z1: frontZ + 0.1 },
    { x0: -w / 2, x1: w / 2, z0: d / 2 + 1.92, z1: curbZ },
  ];
  const area = rects.reduce((a, r) => a + Math.max(0, r.x1 - r.x0) * Math.max(0, r.z1 - r.z0), 0);
  const n = Math.min(11000, Math.round(area * 9));
  const im = new THREE.InstancedMesh(grassGeo, grassMat, n);
  grassGeo.userData.shared = true; grassMat.userData.shared = true;
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  let k = 0, guard = 0;
  while (k < n && guard++ < n * 4) {
    let pickA = Math.random() * area, r = rects[0];
    for (const rr of rects) { const a = Math.max(0, rr.x1 - rr.x0) * Math.max(0, rr.z1 - rr.z0); if (pickA < a) { r = rr; break; } pickA -= a; }
    const x = R(r.x0, r.x1), z = R(r.z0, r.z1);
    if (L.noGrass.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)) continue;
    if (L.boxes.some((b) => !b.fence && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)) continue;
    const s = R(0.8, 1.3), h = R(0.06, 0.11);
    m4.makeScale(Math.random() < 0.5 ? -s : s, h, Math.random() < 0.5 ? -s : s);
    m4.setPosition(x, 0, z);
    im.setMatrixAt(k, m4);
    im.setColorAt(k, col.setHSL(R(0.13, 0.22), R(0.25, 0.45), R(0.3, 0.45)));
    k++;
  }
  im.count = k;
  im.receiveShadow = true;
  im.frustumCulled = false;
  group.add(im);
}

// the leaf carpet: one texel per leaf-grid cell, brighter where more leaves lie
function buildCover(L) {
  const g = L.grid;
  const data = new Uint8Array(g.nx * g.nz);
  const tex = new THREE.DataTexture(data, g.nx, g.nz, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  L.coverTex = tex; L.coverData = data;
  coverUni.uCover.value = tex;
  coverUni.uCoverOrigin.value.set(g.x0, g.z0);
  coverUni.uCoverSize.value.set(g.nx * CELL, g.nz * CELL);
  const W = g.nx * CELL, D = g.nz * CELL;
  const m = flat(L.group, planeXZ(W, D, 2.2), MAT.cover, g.x0 + W / 2, 0.03, g.z0 + D / 2);
  m.renderOrder = 1;
  updateCover();
}
function updateCover() {
  const src = yard.grid.data, dst = yard.coverData;
  for (let i = 0; i < src.length; i++) dst[i] = Math.min(255, src[i] * 150);
  yard.coverTex.needsUpdate = true;
}

// faces of every box (house, fences, porch) plus the yard edges, for the leaves-against-a-wall airflow
function buildWalls(L) {
  const W = L.walls;
  for (const b of L.boxes) {
    W.push({ ax: 1, pos: b.x0, sg: -1, lo: b.z0, hi: b.z1, h: b.h });
    W.push({ ax: 1, pos: b.x1, sg: 1, lo: b.z0, hi: b.z1, h: b.h });
    W.push({ ax: 0, pos: b.z0, sg: -1, lo: b.x0, hi: b.x1, h: b.h });
    W.push({ ax: 0, pos: b.z1, sg: 1, lo: b.x0, hi: b.x1, h: b.h });
  }
  const B = L.bounds;
  W.push({ ax: 1, pos: B.x0, sg: 1, lo: B.z0, hi: B.z1, h: 99 }, { ax: 1, pos: B.x1, sg: -1, lo: B.z0, hi: B.z1, h: 99 });
  W.push({ ax: 0, pos: B.z0, sg: 1, lo: B.x0, hi: B.x1, h: 99 }, { ax: 0, pos: B.z1, sg: -1, lo: B.x0, hi: B.x1, h: 99 });
}

// ---------------------------------------------------------------- physics (Rapier)
function buildPhysics(L, houseRight) {
  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
  for (const b of L.boxes) {
    const h = Math.min(b.h, 6);
    world.createCollider(RAPIER.ColliderDesc.cuboid((b.x1 - b.x0) / 2, h / 2, (b.z1 - b.z0) / 2).setTranslation((b.x0 + b.x1) / 2, h / 2, (b.z0 + b.z1) / 2));
  }
  for (const c of L.circles) world.createCollider(RAPIER.ColliderDesc.cylinder(1, c.r + 0.05).setTranslation(c.x, 1, c.z));
  for (const z of L.zones) world.createCollider(RAPIER.ColliderDesc.cuboid(1.1, 0.5, 0.25).setTranslation(z.x, 0.5, z.z + z.r * 0.55));
  // invisible walls: yard sides down to the street, and the curb
  const { w, d, curbZ } = L;
  for (const s of [-1, 1]) world.createCollider(RAPIER.ColliderDesc.cuboid(0.1, 1, (curbZ - d / 2) / 2 + 0.2).setTranslation(s * w / 2, 1, (curbZ + d / 2) / 2));
  world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, 1, 0.1).setTranslation(0, 1, curbZ + 0.05));
  createPlayerBody(L);
}
function createPlayerBody(L) {
  const seated = blowerDef().id === 'mower';
  const r = seated ? 0.9 : 0.34, hh = seated ? 0.05 : 0.55;
  const y = r + hh + 0.06;
  const zone = L.zones[0];
  player.pos.set(zone.x, 0, L.d / 2 - 2.5);
  player.yaw = Math.PI;
  player.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(player.pos.x, y, player.pos.z));
  player.collider = world.createCollider(RAPIER.ColliderDesc.capsule(hh, r), player.body);
  player.bodyY = y;
  player.ctrl = world.createCharacterController(0.02);
  player.ctrl.setApplyImpulsesToDynamicBodies(true);
}

// ---------------------------------------------------------------- treasures
function makeTreasureMesh(type) {
  const g = new THREE.Group();
  const add = (geo, color, x, y, z, opts) => { const m = mesh(geo, M(color, opts), x, y, z); g.add(m); return m; };
  if (type === 'coins') {
    for (let i = 0; i < 7; i++) {
      const c = add(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 22), 0xffc928, R(-0.13, 0.13), 0.02 + (i < 4 ? i * 0.032 : 0), R(-0.13, 0.13), { metalness: 1, roughness: 0.25 });
      if (i >= 4) c.rotation.set(R(-0.5, 0.5), 0, R(-0.5, 0.5));
    }
  } else if (type === 'car') {
    add(new THREE.BoxGeometry(0.46, 0.13, 0.24), 0xe63946, 0, 0.13, 0, { roughness: 0.3 });
    add(new THREE.BoxGeometry(0.24, 0.11, 0.21), 0x9fd3ff, -0.03, 0.25, 0, { roughness: 0.1 });
    for (const x of [-0.14, 0.14]) for (const z of [-0.12, 0.12]) add(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 14).rotateX(Math.PI / 2), 0x222222, x, 0.065, z);
  } else if (type === 'duck') {
    const b = add(new THREE.SphereGeometry(0.17, 18, 14), 0xffd23f, 0, 0.15, 0, { roughness: 0.3 }); b.scale.set(1.25, 0.85, 1);
    add(new THREE.SphereGeometry(0.11, 16, 12), 0xffd23f, 0.13, 0.33, 0, { roughness: 0.3 });
    add(new THREE.ConeGeometry(0.05, 0.12, 10).rotateZ(-Math.PI / 2), 0xff8c1a, 0.27, 0.32, 0);
    for (const z of [-0.06, 0.06]) add(new THREE.SphereGeometry(0.02, 8, 6), 0x111111, 0.21, 0.37, z);
  } else if (type === 'ball') {
    const b = mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.MeshStandardMaterial({ map: TEX.beachBall, roughness: 0.35 }), 0, 0.2, 0);
    b.rotation.z = 0.4; g.add(b);
  } else if (type === 'bear') {
    const fur = 0x9a6233;
    const b = add(new THREE.SphereGeometry(0.15, 16, 12), fur, 0, 0.17, 0, { roughness: 0.95 }); b.scale.y = 1.15;
    add(new THREE.SphereGeometry(0.115, 16, 12), fur, 0, 0.39, 0, { roughness: 0.95 });
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(0.045, 10, 8), fur, s * 0.08, 0.49, 0, { roughness: 0.95 });
      add(new THREE.SphereGeometry(0.06, 10, 8), fur, s * 0.16, 0.2, 0.05, { roughness: 0.95 });
      add(new THREE.SphereGeometry(0.07, 10, 8), fur, s * 0.08, 0.05, 0.09, { roughness: 0.95 });
      add(new THREE.SphereGeometry(0.018, 8, 6), 0x111111, s * 0.04, 0.42, 0.1);
    }
    add(new THREE.SphereGeometry(0.05, 10, 8), 0xe0b98a, 0, 0.37, 0.1, { roughness: 0.9 });
  } else if (type === 'frog') {
    const green = 0x3fae3a;
    const b = add(new THREE.SphereGeometry(0.17, 18, 14), green, 0, 0.11, 0, { roughness: 0.35 }); b.scale.set(1, 0.62, 1.15);
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(0.06, 12, 10), 0xffffff, s * 0.075, 0.21, 0.08, { roughness: 0.2 });
      add(new THREE.SphereGeometry(0.032, 10, 8), 0x111111, s * 0.075, 0.22, 0.125, { roughness: 0.2 });
      const leg = add(new THREE.SphereGeometry(0.07, 10, 8), green, s * 0.15, 0.05, -0.08, { roughness: 0.35 }); leg.scale.set(0.8, 0.5, 1.4);
    }
    const belly = add(new THREE.SphereGeometry(0.13, 14, 10), 0xc8e66b, 0, 0.07, 0.04); belly.scale.set(1, 0.5, 1.1);
  } else if (type === 'dino') {
    const c = 0x6cc04a;
    const b = add(new THREE.SphereGeometry(0.16, 16, 12), c, 0, 0.2, 0); b.scale.set(1.45, 0.9, 0.9);
    add(new THREE.SphereGeometry(0.1, 14, 10), c, 0.25, 0.4, 0);
    add(rod(new THREE.Vector3(0.12, 0.25, 0), new THREE.Vector3(0.24, 0.38, 0), 0.06, M(c)).geometry, c, 0.18, 0.31, 0).rotation.z = -0.8;
    add(new THREE.ConeGeometry(0.08, 0.32, 10).rotateZ(Math.PI / 2), c, -0.34, 0.18, 0);
    for (const x of [-0.12, 0.12]) for (const z of [-0.08, 0.08]) add(new THREE.CylinderGeometry(0.035, 0.04, 0.12, 8), c, x, 0.06, z);
    for (let i = 0; i < 4; i++) add(new THREE.ConeGeometry(0.035, 0.08, 6), 0xff8c1a, -0.15 + i * 0.1, 0.35 - Math.abs(i - 1.5) * 0.02, 0);
    for (const z of [-0.05, 0.05]) add(new THREE.SphereGeometry(0.018, 8, 6), 0x111111, 0.32, 0.44, z);
  } else { // chest
    add(new THREE.BoxGeometry(0.46, 0.24, 0.3), 0x7a4a22, 0, 0.12, 0, { roughness: 0.8 });
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.46, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), 0x8a5428, 0, 0.24, 0, { roughness: 0.8 });
    for (const x of [-0.16, 0.16]) add(new THREE.BoxGeometry(0.04, 0.41, 0.32), 0xffc928, x, 0.2, 0, { metalness: 1, roughness: 0.3 });
    add(new THREE.BoxGeometry(0.08, 0.1, 0.03), 0xffc928, 0, 0.22, 0.16, { metalness: 1, roughness: 0.3 });
  }
  return g;
}

function placeTreasures(L) {
  const Y = L.def;
  const types = ['frog'];
  const pool = ['coins', 'car', 'duck', 'ball', 'bear', 'dino'];
  if (L.index >= 2) pool.push('chest');
  while (types.length < Y.treasures) types.push(pick(pool));
  const spots = [];
  let tries = 0;
  while (spots.length < types.length && tries++ < 800) {
    const x = R(-L.w / 2 + 1, L.w / 2 - 1), z = R(L.frontZ + 2, L.d / 2 - 0.8);
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 2.8)) continue;
    if (L.treesXZ.some((t) => Math.hypot(t.x - x, t.z - z) < 1.4)) continue;
    if (L.zones.some((zz) => Math.hypot(zz.x - x, zz.z - z) < zz.r + 2.5)) continue;
    if (L.boxes.some((b) => x > b.x0 - 0.6 && x < b.x1 + 0.6 && z > b.z0 - 0.6 && z < b.z1 + 0.6)) continue;
    if (L.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.8)) continue;
    spots.push({ x, z });
  }
  spots.forEach((s, i) => {
    const type = types[i];
    const m = makeTreasureMesh(type);
    m.visible = false;
    L.group.add(m);
    const glow = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.46, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.visible = false; L.group.add(glow);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.sparkle, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sprite.position.set(s.x, 0.35, s.z); sprite.scale.setScalar(0.01); L.group.add(sprite);
    L.treasures.push({ type, def: TREASURES[type], x: s.x, z: s.z, state: 'hidden', mesh: m, glow, sprite, body: null, phase: R(0, 6), hopT: R(1, 2.5) });
  });
}

function revealTreasure(t) {
  t.state = 'revealed';
  t.mesh.visible = true; t.glow.visible = true; t.sprite.visible = false;
  t.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(t.x, 0.3, t.z).lockRotations().setLinearDamping(0.5));
  world.createCollider(RAPIER.ColliderDesc.ball(0.2).setRestitution(0.4).setFriction(0.9), t.body);
  t.body.setLinvel({ x: R(-0.6, 0.6), y: 3.6, z: R(-0.6, 0.6) }, true);
  sfx.found();
  if (t.type === 'frog') later(350, sfx.ribbit);
  showMsg(`${t.def.emoji} ${t.def.name}!`, 'Go grab it!');
}
function collectTreasure(t) {
  t.state = 'collected';
  t.mesh.visible = false; t.glow.visible = false;
  if (t.body) { world.removeRigidBody(t.body); t.body = null; }
  save.money += t.def.value; persist();
  game.found.push(t);
  sfx.coin();
  floatText(t.mesh.position, `+$${t.def.value} ${t.def.emoji}`);
  updateHud(true);
}

// ---------------------------------------------------------------- leaves
function buildLeaves(L) {
  const N = L.def.leaves;
  const C = (L.bounds.x1 - L.bounds.x0 + 2) / CELL;
  const g = {
    x0: L.bounds.x0 - 1, z0: L.bounds.z0 - 1,
    nx: Math.ceil(C), nz: Math.ceil((L.bounds.z1 - L.bounds.z0 + 2) / CELL),
  };
  g.data = new Uint16Array(g.nx * g.nz);
  L.grid = g;
  const lv = {
    N, px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N),
    vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N),
    rx: new Float32Array(N), ry: new Float32Array(N), rz: new Float32Array(N),
    wx: new Float32Array(N), wy: new Float32Array(N), wz: new Float32Array(N),
    s: new Float32Array(N), st: new Uint8Array(N), cell: new Int32Array(N),
    ph: new Float32Array(N), stick: new Float32Array(N),
    t: new Float32Array(N), rate: new Float32Array(N),
    ax: new Float32Array(N), ay: new Float32Array(N), az: new Float32Array(N), bag: new Int16Array(N),
    bagged: 0, flying: 0,
  };
  L.leaves = lv;
  const geo = leafGeoBase.clone();
  const shape = new Float32Array(N);
  for (let i = 0; i < N; i++) shape[i] = (Math.random() * 16) | 0;
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 1));
  const im = new THREE.InstancedMesh(geo, leafMat, N);
  leafMat.userData.shared = true;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.frustumCulled = false;
  im.receiveShadow = true;
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) im.setColorAt(i, col.setRGB(1, R(0.88, 1), R(0.8, 1)).multiplyScalar(R(0.72, 1.05))); // the photos carry the colour
  L.group.add(im);
  L.leafMesh = im;

  const B = L.bounds;
  const blocked = (x, z) => L.boxes.some((b) => x > b.x0 - 0.05 && x < b.x1 + 0.05 && z > b.z0 - 0.05 && z < b.z1 + 0.05)
    || L.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.05)
    || L.zones.some((zz) => Math.hypot(zz.x - x, zz.z - z) < zz.r + 0.4)
    || x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1;
  const spot = (kind, t) => {
    for (let k = 0; k < 30; k++) {
      let x, z;
      if (kind === 'clump') { const a = R(0, 6.28), r = Math.sqrt(Math.random()) * 0.6; x = t.x + Math.cos(a) * r; z = t.z + Math.sin(a) * r; }
      else if (kind === 'tree') { const a = R(0, 6.28), r = (t.r || 3) * 1.15 * Math.pow(Math.random(), 0.75); x = t.x + Math.cos(a) * r; z = t.z + Math.sin(a) * r; }
      else if (kind === 'fence') { // blown up against the fences and the house
        if (Math.random() < 0.7) { const s = Math.random() < 0.5 ? -1 : 1; x = s * (L.w / 2 - R(0.15, 0.9)); z = R(B.z0, L.d / 2); }
        else { x = R(B.x0, B.x1); z = L.frontZ + R(0.05, 0.9); }
      } else { x = R(B.x0, B.x1); z = R(L.frontZ + 0.3, B.z1); }
      if (!blocked(x, z)) return [x, z];
    }
    return [0, L.d / 2 - 1];
  };
  let i = 0;
  const place = (x, z) => {
    lv.px[i] = x; lv.pz[i] = z;
    lv.s[i] = R(0.2, 0.3);
    lv.ry[i] = R(0, 6.28); lv.rx[i] = R(-0.25, 0.25) + (Math.random() < 0.3 ? Math.PI : 0); lv.rz[i] = R(-0.25, 0.25);
    lv.ph[i] = R(0, 6.28); lv.stick[i] = R(1.6, 4.2);
    sleepLeaf(i);
    i++;
  };
  for (const t of L.treasures) for (let k = 0; k < 30 && i < N; k++) place(...spot('clump', t));
  const rest = N - i;
  for (let k = 0; k < rest; k++) {
    const r = Math.random();
    if (r < 0.5) place(...spot('tree', pick(L.treesXZ)));
    else if (r < 0.62) place(...spot('fence'));
    else place(...spot('lawn'));
  }
  for (let j = 0; j < N; j++) writeLeaf(im.instanceMatrix.array, j);
  im.instanceMatrix.needsUpdate = true;
  L.total = N;
}
function cellAt(x, z) {
  const g = yard.grid;
  const ix = clamp(Math.floor((x - g.x0) / CELL), 0, g.nx - 1), iz = clamp(Math.floor((z - g.z0) / CELL), 0, g.nz - 1);
  return iz * g.nx + ix;
}
function restHeight(c) { return 0.034 + Math.min(yard.grid.data[c], 36) * LEAF_LAYER; }
function sleepLeaf(i) {
  const lv = yard.leaves, c = cellAt(lv.px[i], lv.pz[i]);
  lv.st[i] = 0; lv.cell[i] = c;
  lv.py[i] = restHeight(c);
  yard.grid.data[c]++;
  lv.vx[i] = lv.vy[i] = lv.vz[i] = 0;
}
function writeLeaf(a, i) {
  const lv = yard.leaves;
  const o = i * 16;
  if (lv.st[i] === 3) { a.fill(0, o, o + 16); return; }
  let s = lv.s[i];
  if (lv.st[i] === 2) s *= 1 - 0.75 * clamp(lv.t[i], 0, 1);
  const rx = lv.rx[i], ry = lv.ry[i], rz = lv.rz[i];
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  a[o] = (cy * cz + sy * sx * sz) * s; a[o + 1] = cx * sz * s; a[o + 2] = (-sy * cz + cy * sx * sz) * s; a[o + 3] = 0;
  a[o + 4] = (-cy * sz + sy * sx * cz) * s; a[o + 5] = cx * cz * s; a[o + 6] = (sy * sz + cy * sx * cz) * s; a[o + 7] = 0;
  a[o + 8] = sy * cx * s; a[o + 9] = -sx * s; a[o + 10] = cy * cx * s; a[o + 11] = 0;
  a[o + 12] = lv.px[i]; a[o + 13] = lv.py[i]; a[o + 14] = lv.pz[i]; a[o + 15] = 1;
}
function startSuck(i, zone, rate, delay = 0) {
  const lv = yard.leaves;
  if (lv.st[i] === 0) yard.grid.data[lv.cell[i]]--;
  let best = 0, bd = 1e9;
  zone.bags.forEach((b, k) => { const dd = Math.hypot(b.mouth.x - lv.px[i], b.mouth.z - lv.pz[i]); if (dd < bd) { bd = dd; best = k; } });
  lv.st[i] = 2; lv.t[i] = -delay; lv.rate[i] = rate;
  lv.ax[i] = lv.px[i]; lv.ay[i] = lv.py[i]; lv.az[i] = lv.pz[i];
  lv.bag[i] = yard.zones.indexOf(zone) * 3 + best;
}

const blowState = { on: false, nx: 0, nz: 0, dx: 0, dz: 1, range: 4, cosH: 0.95, tanH: 0.3, speed: 10 };
function nearZone(x, z) {
  for (const zo of yard.zones) { const pr = zo.r + 1.6; if ((zo.x - x) ** 2 + (zo.z - z) ** 2 < pr * pr) return true; }
  return false;
}
let lastFwoop = 0;
function updateLeaves(dt, time) {
  const L = yard, lv = L.leaves, G = L.grid.data, arr = L.leafMesh.instanceMatrix.array;
  const B = L.bounds, boxes = L.boxes, circles = L.circles, zones = L.zones, walls = L.walls;
  const bs = blowState, R2 = bs.range * bs.range;
  const plx = player.pos.x, plz = player.pos.z, pvx = player.vel.x, pvz = player.vel.z;
  const pSpeed = Math.hypot(pvx, pvz);
  const kickR = blowerDef().id === 'mower' ? 1.15 : 0.5, kickR2 = kickR * kickR;
  let moved = false, flying = 0;
  for (let i = 0; i < lv.N; i++) {
    const st = lv.st[i];
    if (st === 3) continue;
    if (st === 2) { // flying into a bag
      lv.t[i] += dt * lv.rate[i];
      const t = lv.t[i];
      if (t <= 0) continue;
      const bag = zones[(lv.bag[i] / 3) | 0].bags[lv.bag[i] % 3];
      if (t >= 1) {
        lv.st[i] = 3; L.leaves.bagged++;
        bag.pulse = 1;
        if (time - lastFwoop > 0.07) { lastFwoop = time; sfx.fwoop(); }
      } else {
        const e = t * t * (3 - 2 * t);
        lv.px[i] = lv.ax[i] + (bag.mouth.x - lv.ax[i]) * e;
        lv.pz[i] = lv.az[i] + (bag.mouth.z - lv.az[i]) * e;
        lv.py[i] = lv.ay[i] + (bag.mouth.y - lv.ay[i]) * e + Math.sin(Math.PI * t) * 1.1;
        lv.ry[i] += dt * 12; lv.rx[i] += dt * 7;
      }
      writeLeaf(arr, i); moved = true;
      continue;
    }
    let px = lv.px[i], py = lv.py[i], pz = lv.pz[i];
    // airflow from the blower cone
    let ws = 0, wdx = 0, wdz = 0;
    if (bs.on) {
      const ex = px - bs.nx, ez = pz - bs.nz, d2 = ex * ex + ez * ez;
      if (d2 < R2 && py < 2.6) {
        // a forgiving cone: starts 0.45 m wide at the nozzle and widens with distance
        const along = ex * bs.dx + ez * bs.dz;
        if (along > -0.3) {
          const perp = Math.abs(ex * bs.dz - ez * bs.dx), halfW = 0.45 + Math.max(0, along) * bs.tanH;
          if (perp < halfW) {
            const dd = Math.sqrt(d2) + 1e-4, a = 1 - perp / halfW;
            ws = bs.speed * (1 - dd / bs.range) * (0.4 + 0.6 * a);
            wdx = (ex / dd) * 0.35 + bs.dx * 0.65; wdz = (ez / dd) * 0.35 + bs.dz * 0.65;
            const wl = Math.hypot(wdx, wdz) || 1; wdx /= wl; wdz /= wl;
          }
        }
      }
    }
    // air that hits a fence or wall doesn't pin leaves there: it bounces back out, slides along the wall
    // and lifts, so leaves wobble up and out of edges and corners instead of packing in
    let lift = 0;
    if (ws > 0) {
      let cnx = 0, cnz = 0, cn = 0;
      for (let f = 0; f < walls.length; f++) {
        const o = walls[f];
        if (py > o.h) continue;
        const dist = (o.ax ? px - o.pos : pz - o.pos) * o.sg;
        if (dist < -0.05 || dist > WALL_NEAR) continue;
        const tc = o.ax ? pz : px;
        if (tc < o.lo - 0.25 || tc > o.hi + 0.25) continue;
        const nx = o.ax ? o.sg : 0, nz = o.ax ? 0 : o.sg;
        cnx += nx; cnz += nz; cn++;
        const into = -(wdx * nx + wdz * nz);
        if (into <= 0) continue;
        const c = into * (1 - Math.max(0, dist) / WALL_NEAR);
        const tx = -nz, tz = nx;
        let side = wdx * tx + wdz * tz;
        side = Math.abs(side) > 0.2 ? Math.sign(side) : ((px - bs.nx) * tx + (pz - bs.nz) * tz >= 0 ? 1 : -1);
        const wob = Math.sin(time * 6 + lv.ph[i] * 5) * 0.7;
        wdx += nx * c * 1.7 + tx * c * (side + wob);
        wdz += nz * c * 1.7 + tz * c * (side + wob);
        lift += c * ws * 1.1;
      }
      if (cn >= 2) { // tucked in a corner: pop out along the corner's middle line
        const l = Math.hypot(cnx, cnz) || 1;
        wdx += (cnx / l) * 1.3; wdz += (cnz / l) * 1.3;
        lift += ws * 0.7;
      }
      if (cn) { const l = Math.hypot(wdx, wdz) || 1; wdx /= l; wdz /= l; }
    }
    let kick = false, qx = 0, qz = 0;
    if (pSpeed > 0.4) { qx = px - plx; qz = pz - plz; kick = qx * qx + qz * qz < kickR2; }
    if (st === 0) {
      if (ws + lift * 0.5 > lv.stick[i]) {
        G[lv.cell[i]]--; lv.st[i] = 1;
        lv.vx[i] = wdx * ws * 0.3; lv.vz[i] = wdz * ws * 0.3; lv.vy[i] = R(0.6, 1.0) + Math.random() * 2.2 * Math.min(1, ws / 10);
        lv.wx[i] = R(-10, 10); lv.wy[i] = R(-6, 6); lv.wz[i] = R(-10, 10);
      } else if (kick) {
        G[lv.cell[i]]--; lv.st[i] = 1;
        const ql = Math.hypot(qx, qz) || 1;
        lv.vx[i] = pvx * 0.8 + (qx / ql) * 1.2 + R(-0.4, 0.4); lv.vz[i] = pvz * 0.8 + (qz / ql) * 1.2 + R(-0.4, 0.4); lv.vy[i] = R(0.8, 1.8);
        lv.wx[i] = R(-8, 8); lv.wy[i] = R(-5, 5); lv.wz[i] = R(-8, 8);
      } else continue;
    }
    flying++;
    let vx = lv.vx[i], vy = lv.vy[i], vz = lv.vz[i];
    const rest = restHeight(cellAt(px, pz));
    const onGround = py <= rest + 0.03;
    if (ws > 0) {
      const k = onGround ? 2.4 : 3.2;
      vx += (wdx * ws - vx) * Math.min(1, k * dt);
      vz += (wdz * ws - vz) * Math.min(1, k * dt);
      vy += (ws * (0.45 + 0.6 * Math.sin(time * 9 + lv.ph[i])) + lift) * dt; // turbulent lift: leaves hop and tumble
    } else {
      const k = onGround ? 4.2 : 0.8;
      vx -= vx * Math.min(1, k * dt); vz -= vz * Math.min(1, k * dt);
    }
    vy -= 9.8 * dt;
    vy -= vy * Math.min(1, 5.5 * dt);   // air drag: leaves float down slowly
    if (!onGround) { // flutter
      vx += Math.sin(time * 5.3 + lv.ph[i]) * 3.2 * dt;
      vz += Math.cos(time * 4.1 + lv.ph[i] * 1.7) * 3.2 * dt;
    }
    for (let z = 0; z < zones.length; z++) { // the bags gently suck in leaves that get close
      const zo = zones[z], ex = zo.x - px, ez = zo.z - pz, d2 = ex * ex + ez * ez, pr = zo.r + 1.6;
      if (d2 < pr * pr) { const dd = Math.sqrt(d2) || 1; vx += (ex / dd) * 7 * dt; vz += (ez / dd) * 7 * dt; }
    }
    px += vx * dt; py += vy * dt; pz += vz * dt;
    // obstacles
    for (let b = 0; b < boxes.length; b++) {
      const o = boxes[b];
      if (py < o.h && px > o.x0 && px < o.x1 && pz > o.z0 && pz < o.z1) {
        const l = px - o.x0, r = o.x1 - px, f = pz - o.z0, bk = o.z1 - pz, m = Math.min(l, r, f, bk);
        if (m === l) { px = o.x0; if (vx > 0) vx *= -0.25; }
        else if (m === r) { px = o.x1; if (vx < 0) vx *= -0.25; }
        else if (m === f) { pz = o.z0; if (vz > 0) vz *= -0.25; }
        else { pz = o.z1; if (vz < 0) vz *= -0.25; }
      }
    }
    for (let c = 0; c < circles.length; c++) {
      const o = circles[c];
      if (py > o.h) continue;
      const ex = px - o.x, ez = pz - o.z, d2 = ex * ex + ez * ez;
      if (d2 < o.r * o.r) {
        const dd = Math.sqrt(d2) || 1e-3, nx = ex / dd, nz = ez / dd;
        px = o.x + nx * o.r; pz = o.z + nz * o.r;
        const vn = vx * nx + vz * nz;
        if (vn < 0) { vx -= 1.3 * vn * nx; vz -= 1.3 * vn * nz; }
      }
    }
    if (px < B.x0) { px = B.x0; vx = Math.abs(vx) * 0.25; }
    if (px > B.x1) { px = B.x1; vx = -Math.abs(vx) * 0.25; }
    if (pz < B.z0) { pz = B.z0; vz = Math.abs(vz) * 0.25; }
    if (pz > B.z1) { pz = B.z1; vz = -Math.abs(vz) * 0.25; }
    const rest2 = restHeight(cellAt(px, pz));
    if (py < rest2) { py = rest2; if (vy < 0) vy *= -0.12; }
    // spin: tumble in the air, settle flat on the ground
    if (py > rest2 + 0.05) {
      lv.rx[i] += lv.wx[i] * dt; lv.ry[i] += lv.wy[i] * dt; lv.rz[i] += lv.wz[i] * dt;
    } else {
      const hs = Math.hypot(vx, vz);
      lv.rx[i] += hs * dt * 3 * Math.sign(lv.wx[i] || 1);
      const k = Math.min(1, 7 * dt);
      lv.rx[i] += (Math.round(lv.rx[i] / Math.PI) * Math.PI - lv.rx[i]) * k;
      lv.rz[i] += (Math.round(lv.rz[i] / Math.PI) * Math.PI - lv.rz[i]) * k;
      lv.ry[i] += lv.wy[i] * dt * 0.2;
    }
    lv.px[i] = px; lv.py[i] = py; lv.pz[i] = pz;
    lv.vx[i] = vx; lv.vy[i] = vy; lv.vz[i] = vz;
    // into a leaf bag zone?
    let sucked = false;
    for (let z = 0; z < zones.length; z++) {
      const zo = zones[z], ex = px - zo.x, ez = pz - zo.z;
      if (ex * ex + ez * ez < zo.r * zo.r) { startSuck(i, zo, 2.4); sucked = true; break; }
    }
    if (!sucked && py <= rest2 + 0.01 && ws < 0.3 && vx * vx + vz * vz < 0.05 && Math.abs(vy) < 0.35 && !nearZone(px, pz)) {
      lv.rx[i] = Math.round(lv.rx[i] / Math.PI) * Math.PI + R(-0.2, 0.2);
      lv.rz[i] = Math.round(lv.rz[i] / Math.PI) * Math.PI + R(-0.2, 0.2);
      sleepLeaf(i);
    }
    writeLeaf(arr, i);
    moved = true;
  }
  lv.flying = flying;
  if (moved) L.leafMesh.instanceMatrix.needsUpdate = true;
}

// wind particles so kids can see the air
const WIND_N = 110;
const WALL_NEAR = 0.75;            // how close to a wall the bounce-back air reaches
const wind = { pts: null, pos: new Float32Array(WIND_N * 3), vel: new Float32Array(WIND_N * 3), life: new Float32Array(WIND_N), next: 0, acc: 0 };
function buildWind() {
  const g = new THREE.BufferGeometry();
  for (let i = 0; i < WIND_N; i++) wind.pos[i * 3 + 1] = -100;
  g.setAttribute('position', new THREE.BufferAttribute(wind.pos, 3).setUsage(THREE.DynamicDrawUsage));
  wind.pts = new THREE.Points(g, new THREE.PointsMaterial({ map: A.puff, size: 0.75, transparent: true, opacity: 0.2, depthWrite: false, color: 0xffffff }));
  wind.pts.frustumCulled = false;
  scene.add(wind.pts);
}
function updateWind(dt, nozzleW) {
  const bs = blowState;
  if (bs.on) {
    wind.acc += dt * 160;
    while (wind.acc > 1) {
      wind.acc -= 1;
      const i = wind.next; wind.next = (wind.next + 1) % WIND_N;
      const spread = Math.tan(Math.acos(bs.cosH)) * 0.85;
      const sx = bs.dx + (-bs.dz) * R(-spread, spread), sz = bs.dz + bs.dx * R(-spread, spread);
      const sp = bs.speed * 0.45;
      wind.pos[i * 3] = nozzleW.x; wind.pos[i * 3 + 1] = nozzleW.y; wind.pos[i * 3 + 2] = nozzleW.z;
      wind.vel[i * 3] = sx * sp; wind.vel[i * 3 + 1] = -nozzleW.y * 1.2 + R(-0.2, 0.4); wind.vel[i * 3 + 2] = sz * sp;
      wind.life[i] = bs.range / sp;
    }
  }
  for (let i = 0; i < WIND_N; i++) {
    if (wind.life[i] <= 0) { wind.pos[i * 3 + 1] = -100; continue; }
    wind.life[i] -= dt;
    wind.pos[i * 3] += wind.vel[i * 3] * dt;
    wind.pos[i * 3 + 1] = Math.max(0.08, wind.pos[i * 3 + 1] + wind.vel[i * 3 + 1] * dt);
    wind.pos[i * 3 + 2] += wind.vel[i * 3 + 2] * dt;
  }
  wind.pts.geometry.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- game state + flow
const game = { mode: 'loading', paused: false, yardIndex: 0, found: [], finishing: false, finishT: 0, checkT: 0, birdT: 3, helper: null, helperT: 0, lookTipT: 0 };

function showMsg(text, sub = '') {
  ui.msg.innerHTML = '';
  ui.msg.append(text);
  if (sub) { const s = document.createElement('small'); s.textContent = sub; ui.msg.append(s); }
  ui.msg.classList.remove('show'); void ui.msg.offsetWidth; ui.msg.classList.add('show');
}
const _proj = new THREE.Vector3();
function floatText(worldPos, text) {
  _proj.copy(worldPos).setY(worldPos.y + 0.8).project(camera);
  const el = document.createElement('div');
  el.className = 'float'; el.textContent = text;
  el.style.left = ((_proj.x + 1) / 2 * innerWidth) + 'px';
  el.style.top = ((1 - _proj.y) / 2 * innerHeight) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}
function hideTip(which) {
  if (which === 'move') ui.tipMove.hidden = true;
  if (which === 'blow') ui.tipBlow.hidden = true;
  if (ui.tipMove.hidden && ui.tipBlow.hidden && !save.tips) { save.tips = true; persist(); }
}
let lastMoney = -1;
function updateHud(bump = false) {
  if (!yard) return;
  const p = Math.min(1, yard.leaves.bagged / (yard.total * 0.92));
  ui.fill.style.width = (p * 100).toFixed(1) + '%';
  ui.pct.textContent = Math.floor(p * 100) + '%';
  const found = yard.treasures.filter((t) => t.state === 'collected').length;
  ui.treasures.textContent = `🎁 ${found} / ${yard.treasures.length}`;
  if (save.money !== lastMoney) {
    ui.money.textContent = '$' + save.money; lastMoney = save.money;
    if (bump) { ui.money.classList.remove('bump'); void ui.money.offsetWidth; ui.money.classList.add('bump'); }
  }
}

function setHudVisible(on) {
  ui.hud.hidden = !on; ui.blow.hidden = !on; ui.joy.hidden = !on; ui.toYards.hidden = !on;
  if (!on) { ui.tipMove.hidden = ui.tipBlow.hidden = ui.tipLook.hidden = true; }
}
function overlay(which) {
  for (const k of ['yards', 'shop', 'done', 'loading', 'pause']) ui[k].hidden = k !== which;
  game.paused = which === 'pause';
}
function showYards() {
  game.mode = 'menu';
  setHudVisible(false);
  overlay('yards');
  ui.bankYards.textContent = '💰 $' + save.money;
  ui.yardCards.innerHTML = '';
  YARDS.forEach((Y, i) => {
    const b = document.createElement('button');
    const open = yardUnlocked(i);
    b.className = 'card' + (open ? '' : ' locked');
    b.style.setProperty('--c', Y.color);
    const times = save.cleaned[i] || 0;
    b.innerHTML = `<span class="e">${Y.emoji}</span><span class="n">${Y.name}</span>` +
      `<span class="d">🍂 ${Y.leaves} leaves · 🎁 ${Y.treasures}</span><span class="d">💰 Pays $${Y.pay}</span>` +
      (times ? `<span class="tag">⭐ ×${times}</span>` : '') +
      (open ? '' : `<span class="d">Clean ${YARDS[i - 1].name} first!</span>`);
    b.onclick = () => { audio(); engineStart(); if (!open) { sfx.nope(); return; } sfx.click(); startYard(i); };
    ui.yardCards.appendChild(b);
  });
  if (!yard) buildYard(game.yardIndex);
}
function showShop() {
  game.mode = 'menu';
  overlay('shop');
  ui.bankShop.textContent = '💰 $' + save.money;
  ui.shopCards.innerHTML = '';
  BLOWERS.forEach((bl) => {
    const owned = save.owned.includes(bl.id), using = save.equipped === bl.id, can = save.money >= bl.price;
    const b = document.createElement('button');
    b.className = 'card'; b.style.setProperty('--c', bl.color);
    const stars = (n) => '⭐'.repeat(n) + '<span style="opacity:.35">' + '⭐'.repeat(4 - n) + '</span>';
    b.innerHTML = `<span class="e">${bl.emoji}</span><span class="n">${bl.name}</span>` +
      `<span class="stars">💪 ${stars(bl.power)}</span><span class="stars">↔️ ${stars(bl.width)}</span>` +
      `<span class="buy ${using ? 'using' : owned ? '' : can ? '' : 'cant'}">${using ? '✅ Using' : owned ? 'Use it' : '$' + bl.price}</span>`;
    b.onclick = () => {
      audio(); engineStart();
      if (using) { sfx.click(); return; }
      if (!owned) {
        if (!can) { sfx.nope(); showMsg(`Need $${bl.price - save.money} more!`, 'Clean more yards 🍂'); return; }
        save.money -= bl.price; save.owned.push(bl.id); sfx.buy();
        showMsg(`${bl.emoji} New blower!`);
      } else sfx.click();
      save.equipped = bl.id; persist();
      setRig(bl.id);
      showShop();
    };
    ui.shopCards.appendChild(b);
  });
}
function startYard(i) {
  game.yardIndex = i;
  buildYard(i);
  setRig(save.equipped);
  game.found = []; game.finishing = false; game.mode = 'play';
  overlay(null);
  setHudVisible(true);
  cam.yaw = player.yaw + Math.PI; cam.pitch = CAM_PITCH; cam.peekYaw = cam.peekPitch = 0;
  cam.dist = blowerDef().id === 'mower' ? 7.6 : 5.6;
  cam.target.set(player.pos.x, 1.3, player.pos.z);
  cam.pos.set(0, 0, 0);
  lastMoney = -1; updateHud();
  if (!save.tips) { ui.tipMove.hidden = false; ui.tipBlow.hidden = false; }
  ui.tipLook.hidden = false; game.lookTipT = 6;
  showMsg(YARDS[i].name, 'Blow the leaves into the bags! 🍂');
}
function finishYard() {
  game.finishing = true; game.finishT = 0;
  sfx.whoosh();
  showMsg('WHOOSH! 🌬️', 'The wind got the last ones!');
  const lv = yard.leaves;
  for (let i = 0; i < lv.N; i++) {
    if (lv.st[i] === 0 || lv.st[i] === 1) {
      let best = yard.zones[0], bd = 1e9;
      for (const z of yard.zones) { const dd = Math.abs(z.x - lv.px[i]); if (dd < bd) { bd = dd; best = z; } }
      startSuck(i, best, R(0.7, 1.1), R(0, 0.8));
    }
  }
}
function showDone() {
  game.mode = 'done';
  setHudVisible(false);
  const Y = yard.def, first = !(save.cleaned[yard.index] > 0);
  // any treasures uncovered but not grabbed get picked up for you
  for (const t of yard.treasures) if (t.state === 'revealed') { t.state = 'collected'; t.mesh.visible = t.glow.visible = false; save.money += t.def.value; game.found.push(t); }
  save.cleaned[yard.index] = (save.cleaned[yard.index] || 0) + 1;
  save.money += Y.pay;
  persist();
  const tSum = game.found.reduce((a, t) => a + t.def.value, 0);
  ui.doneLines.innerHTML = '';
  const line = (s) => { const d = document.createElement('div'); d.textContent = s; ui.doneLines.appendChild(d); };
  line(`🏡 Yard pay: $${Y.pay}`);
  line(game.found.length ? `🎁 Treasures: ${game.found.map((t) => t.def.emoji).join(' ')}  +$${tSum}` : '🎁 No treasures this time');
  if (first && YARDS[yard.index + 1]) line(`🔓 New yard: ${YARDS[yard.index + 1].emoji} ${YARDS[yard.index + 1].name}!`);
  const nextBl = BLOWERS.find((b) => !save.owned.includes(b.id));
  if (nextBl && save.money >= nextBl.price) line(`🛒 You can buy the ${nextBl.name}!`);
  ui.doneTotal.textContent = '+$' + (Y.pay + tSum);
  overlay('done');
  sfx.yay();
  game.yardIndex = Math.min(yard.index + (first ? 1 : 0), YARDS.length - 1);
}
ui.toYards.onclick = () => { sfx.click(); showYards(); };
$('openShop').onclick = () => { audio(); sfx.click(); showShop(); };
$('closeShop').onclick = () => { sfx.click(); showYards(); };
$('doneYards').onclick = () => { sfx.click(); showYards(); };
$('doneShop').onclick = () => { sfx.click(); showShop(); };
$('pResume').onclick = () => { sfx.click(); overlay(null); };
$('pYards').onclick = () => { sfx.click(); showYards(); };
$('pShop').onclick = () => { sfx.click(); showShop(); };

// ---------------------------------------------------------------- PS4 / gamepad (extra input; touch + keyboard keep working untouched)
// Standard mapping: 0=X 1=Circle 3=Triangle 7=R2 9=Options 12-15=D-pad, axes 0/1 = left stick, 2/3 = right stick.
const pad = {
  on: false, idx: -1, prev: [], jx: 0, jy: 0, lx: 0, ly: 0, blow: 0, lookOn: false,
  scanT: 0, errT: 0, navT: 0, navDir: '', sel: null, selIdx: 0,
};
const PAD_DEAD = 0.1;
function padStick(x, y) { // radial dead zone so a resting thumb doesn't drift
  const l = Math.hypot(x, y);
  if (l < PAD_DEAD) return [0, 0];
  const s = Math.min(1, (l - PAD_DEAD) / (1 - PAD_DEAD)) / l;
  return [x * s, y * s];
}
function padReset() {
  pad.jx = pad.jy = pad.lx = pad.ly = pad.blow = 0; pad.lookOn = false; pad.prev = []; pad.navDir = '';
}
function padOff() { // controller went away: let go of everything, bring the touch buttons back
  pad.on = false; pad.idx = -1; padReset();
  document.body.classList.remove('padmode');
  padClearSel();
}
function padUsed() { document.body.classList.add('padmode'); }
// any touch / click brings the on-screen buttons back
addEventListener('pointerdown', () => { document.body.classList.remove('padmode'); padClearSel(); }, true);
addEventListener('gamepadconnected', (e) => { if (!pad.on) { pad.on = true; pad.idx = e.gamepad.index; padReset(); } });
addEventListener('gamepaddisconnected', (e) => { if (e.gamepad.index === pad.idx) padOff(); });

function padFind() {
  const list = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of list) if (g && g.connected && (g.mapping === 'standard' || (g.buttons.length >= 16 && g.axes.length >= 4))) return g;
  return null;
}

// --- menu selection (which card / button is highlighted)
function padItems() {
  const root = [ui.yards, ui.shop, ui.done, ui.pause].find((o) => !o.hidden);
  return root ? [...root.querySelectorAll('.card, .btn')] : [];
}
function padClearSel() { if (pad.sel) { pad.sel.classList.remove('padsel'); pad.sel = null; } }
function padSelect(el) {
  if (pad.sel === el) return;
  padClearSel();
  pad.sel = el; el.classList.add('padsel');
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function padEnsureSel() {
  const items = padItems();
  if (!items.length) { padClearSel(); return null; }
  const root = [ui.yards, ui.shop, ui.done, ui.pause].find((o) => !o.hidden);
  if (root !== pad.root) { pad.root = root; pad.selIdx = 0; padClearSel(); } // new screen: start at the top
  if (pad.sel && pad.sel.isConnected && items.includes(pad.sel)) { pad.selIdx = items.indexOf(pad.sel); return pad.sel; }
  // first time on this screen (or the cards were rebuilt): start on the next yard, or keep the old spot
  const start = ui.yards.hidden ? Math.min(pad.selIdx, items.length - 1) : Math.min(game.yardIndex, items.length - 1);
  padSelect(items[Math.max(0, start)]);
  return pad.sel;
}
function padMove(dx, dy) {
  const cur = padEnsureSel(); if (!cur) return;
  const a = cur.getBoundingClientRect(), cx = a.left + a.width / 2, cy = a.top + a.height / 2;
  let best = null, bs = 1e9;
  for (const el of padItems()) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect(), ex = r.left + r.width / 2 - cx, ey = r.top + r.height / 2 - cy;
    const along = ex * dx + ey * dy, perp = Math.abs(ex * dy - ey * dx);
    if (along < 8) continue;
    const sc = along + perp * 2.5;
    if (sc < bs) { bs = sc; best = el; }
  }
  if (best) { padSelect(best); audio(); sfx.click(); }
}
function padClick(id) { const el = $(id); if (el && !el.closest('.overlay').hidden) el.click(); }

function pollPad(dt) {
  try {
    let g = null;
    if (pad.on) {
      const list = navigator.getGamepads ? navigator.getGamepads() : [];
      g = list[pad.idx] || null;
      if (!g || !g.connected) { padOff(); return; }
    } else {
      // Safari only shows a controller after a button press: keep an eye out about once a second
      pad.scanT -= dt;
      if (pad.scanT > 0) return;
      pad.scanT = 1;
      g = padFind();
      if (!g) return;
      pad.on = true; pad.idx = g.index; padReset();
    }
    const b = g.buttons, ax = g.axes;
    const down = (i) => !!(b[i] && b[i].pressed);
    const now = [];
    for (let i = 0; i < 16; i++) now[i] = down(i);
    if (!pad.prev.length) { pad.prev = now; return; } // first look: don't treat already-held buttons as presses
    const hit = (i) => now[i] && !pad.prev[i];
    const [lx, ly] = padStick(ax[0] || 0, ax[1] || 0);
    const [rx, ry] = padStick(ax[2] || 0, ax[3] || 0);
    const trig = Math.max(b[7] ? b[7].value : 0, now[7] ? 1 : 0);
    let used = lx || ly || rx || ry || trig > 0.05;
    for (let i = 0; i < 16; i++) if (hit(i)) used = true;
    if (used) padUsed();

    const playing = game.mode === 'play' && !game.paused;
    pad.jx = playing ? lx : 0; pad.jy = playing ? ly : 0;
    pad.lx = rx; pad.ly = ry;
    pad.lookOn = playing && (rx !== 0 || ry !== 0);
    pad.blow = playing && trig > 0.08 ? trig : 0;
    if (pad.blow) hideTip('blow');
    if (pad.jx || pad.jy) hideTip('move');

    if (playing) {
      if (hit(9)) { audio(); sfx.click(); overlay('pause'); padEnsureSel(); }
    } else if (game.mode === 'play' || game.mode === 'menu' || game.mode === 'done') {
      // ---- menus: D-pad or left stick moves the highlight, X confirms, Circle goes back, Triangle opens the shop
      let dir = '';
      if (now[12] || ly < -0.6) dir = 'u'; else if (now[13] || ly > 0.6) dir = 'd';
      else if (now[14] || lx < -0.6) dir = 'l'; else if (now[15] || lx > 0.6) dir = 'r';
      if (!dir) pad.navDir = '';
      else if (dir !== pad.navDir) { pad.navDir = dir; pad.navT = 0.4; navStep(dir); }
      else { pad.navT -= dt; if (pad.navT <= 0) { pad.navT = 0.15; navStep(dir); } }
      if (hit(0)) { const el = padEnsureSel(); if (el) { audio(); engineStart(); el.click(); } }
      if (hit(1)) {
        audio();
        if (!ui.pause.hidden) padClick('pResume');
        else if (!ui.shop.hidden) padClick('closeShop');
        else if (!ui.done.hidden) padClick('doneYards');
      }
      if (hit(3)) {
        audio();
        if (!ui.yards.hidden) padClick('openShop');
        else if (!ui.done.hidden) padClick('doneShop');
        else if (!ui.pause.hidden) padClick('pShop');
      }
      if (hit(9) && !ui.pause.hidden) padClick('pResume');
    }
    pad.prev = now;
  } catch (e) {
    // never let a flaky controller take the game down: drop it and try again in a moment
    console.warn('gamepad', e);
    padOff(); pad.scanT = 2;
  }
}
function navStep(dir) { padMove(dir === 'l' ? -1 : dir === 'r' ? 1 : 0, dir === 'u' ? -1 : dir === 'd' ? 1 : 0); }

// ---------------------------------------------------------------- per-frame updates
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _nozzle = new THREE.Vector3();
function updatePlayer(dt) {
  const b = blowerDef(), playing = game.mode === 'play';
  // steering: stick up/down walks forward/back, stick left/right turns. The camera stays behind.
  let fwd = 0, turn = 0;
  if (playing) {
    fwd = -input.jy - pad.jy; turn = -input.jx - pad.jx; // pad.* are 0 unless a controller is being used
    const k = input.keys;
    if (k.KeyW || k.ArrowUp) fwd += 1;
    if (k.KeyS || k.ArrowDown) fwd -= 1;
    if (k.KeyA || k.ArrowLeft) turn += 1;
    if (k.KeyD || k.ArrowRight) turn -= 1;
  }
  const dead = (v) => (Math.abs(v) < 0.15 ? 0 : clamp((v - Math.sign(v) * 0.15) / 0.85, -1, 1));
  fwd = dead(fwd); turn = dead(turn);
  const fullBlow = input.blowId !== null || input.kbBlow; // touch button / spacebar = full power, like always
  const blowing = playing && (fullBlow || pad.blow > 0);
  const power = fullBlow ? 1 : pad.blow; // R2 squeeze: 0..1
  const turnRate = b.id === 'mower' ? 1.7 : 2.5;
  player.yaw += turn * Math.abs(turn) * turnRate * dt;
  const dirX = Math.sin(player.yaw), dirZ = Math.cos(player.yaw);
  const targetSpeed = fwd * b.move * (fwd < 0 ? 0.5 : 1) * (blowing && b.id !== 'mower' ? 0.85 : 1);
  player.speed += (targetSpeed - player.speed) * Math.min(1, dt * 8);
  const vx = dirX * player.speed, vz = dirZ * player.speed;
  if (world && player.ctrl) {
    player.ctrl.computeColliderMovement(player.collider, { x: vx * dt, y: 0, z: vz * dt }, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
    const m = player.ctrl.computedMovement();
    player.pos.x += m.x; player.pos.z += m.z;
    player.body.setNextKinematicTranslation({ x: player.pos.x, y: player.bodyY, z: player.pos.z });
    player.vel.set(m.x / Math.max(dt, 1e-4), 0, m.z / Math.max(dt, 1e-4));
  }
  player.root.position.copy(player.pos);
  player.root.rotation.y = player.yaw;
  const sp = Math.hypot(player.vel.x, player.vel.z);

  // animation
  const rig = player.rig, A = player.acts;
  if (player.mixer) {
    const seated = rig && rig.seated;
    const walkW = seated ? 0 : clamp(sp / 1.2, 0, 1) * (1 - clamp((sp - 2.2) / 1.2, 0, 1));
    const runW = seated ? 0 : clamp((sp - 2.2) / 1.2, 0, 1);
    A.idle?.setEffectiveWeight(Math.max(0, 1 - walkW - runW));
    A.walk?.setEffectiveWeight(walkW); if (A.walk) A.walk.timeScale = clamp(sp / 1.5, 0.6, 1.6) * (player.speed < 0 ? -1 : 1);
    A.run?.setEffectiveWeight(runW); if (A.run) A.run.timeScale = clamp(sp / 4.2, 0.7, 1.3);
    player.mixer.update(dt);
    player.root.updateMatrixWorld(true);
    const bn = player.bones;
    const fwd = _v.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const left = _w.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    if (seated && bn.LeftUpLeg) {
      for (const [S, s] of [['Left', 1], ['Right', -1]]) {
        const thigh = fwd.clone().multiplyScalar(0.95).addScaledVector(UP, -0.22).addScaledVector(left, 0.18 * s).normalize();
        const shin = fwd.clone().multiplyScalar(0.3).addScaledVector(UP, -1).addScaledVector(left, 0.05 * s).normalize();
        aimBone(bn[S + 'UpLeg'], bn[S + 'Leg'], thigh);
        aimBone(bn[S + 'Leg'], bn[S + 'Foot'], shin);
      }
    }
    if (rig && bn.RightArm) {
      const down = new THREE.Vector3(0, -1, 0);
      const gr = player.root.localToWorld(rig.gripR.clone());
      armIK('r', gr, down.clone().addScaledVector(left, -0.7).addScaledVector(fwd, -0.2));
      const gl = player.root.localToWorld(rig.gripL.clone());
      armIK('l', gl, down.clone().addScaledVector(left, 0.7).addScaledVector(fwd, -0.2));
    }
    if (player.hat && bn.Head) {
      bn.Head.getWorldPosition(player.hat.position);
      bn.Head.getWorldQuaternion(player.hat.quaternion);
      player.hat.position.add(new THREE.Vector3(0, 0.15, 0.02).applyQuaternion(player.hat.quaternion));
    }
  } else if (player.hat) {
    player.hat.position.set(player.pos.x, 1.62, player.pos.z);
  }
  if (rig) for (const w of rig.wheels) w.rotation.x += player.speed * dt / 0.3;
  // footsteps: crunchy on leaves, tappy on concrete
  if (playing && rig && !rig.seated && sp > 0.4) {
    player.stepAcc = (player.stepAcc || 0) + sp * dt;
    if (player.stepAcc > (sp > 2.4 ? 0.95 : 0.7)) {
      player.stepAcc = 0;
      const x = player.pos.x, z = player.pos.z;
      const onLeaves = yard && yard.grid.data[cellAt(x, z)] > 0;
      const hard = yard && yard.hard.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
      sfx.step(onLeaves ? 'stepLeaves' : hard ? 'stepHard' : 'stepGrass');
    }
  }

  // blower airflow for this frame
  const bs = blowState;
  bs.on = blowing && !game.finishing;
  if (rig) player.root.localToWorld(_nozzle.copy(rig.nozzle)); else _nozzle.copy(player.pos);
  bs.nx = _nozzle.x; bs.nz = _nozzle.z;
  bs.dx = Math.sin(player.yaw); bs.dz = Math.cos(player.yaw);
  const pw = power >= 1 ? 1 : 0.35 + 0.65 * power; // light squeeze = gentle breeze, full squeeze = full blast
  bs.range = pw >= 1 ? b.range : b.range * (0.55 + 0.45 * pw); bs.cosH = Math.cos(THREE.MathUtils.degToRad(b.angle)); bs.tanH = Math.tan(THREE.MathUtils.degToRad(b.angle)); bs.speed = pw >= 1 ? b.speed : b.speed * pw;
  grassUni.uBlowAmt.value += ((bs.on ? 1 : 0) - grassUni.uBlowAmt.value) * Math.min(1, dt * 6);
  grassUni.uBlowPos.value.copy(_nozzle);
  grassUni.uBlowDir.value.set(bs.dx, bs.dz);
  grassUni.uBlowRange.value = bs.range;
  grassUni.uBlowCos.value = bs.cosH;
  return sp;
}

const _ray = new THREE.Ray(), _hit = new THREE.Vector3(), _off = new THREE.Vector3(), _desired = new THREE.Vector3();
function updateCamera(dt, time) {
  if (!yard) return;
  const b = blowerDef();
  if (game.mode === 'play') {
    // chase cam: a little above and behind, looking a bit ahead of the worker
    const ahead = 1.2;
    const tgt = _v.set(player.pos.x + Math.sin(player.yaw) * ahead, 1.45, player.pos.z + Math.cos(player.yaw) * ahead);
    cam.target.lerp(tgt, 1 - Math.exp(-dt * 10));
    if (input.camId === null && pad.lookOn) { // right stick: look around, springs back when let go
      const k = 1 - Math.exp(-dt * 9);
      cam.peekYaw += (clamp(-pad.lx * 2.2, -2.2, 2.2) - cam.peekYaw) * k;
      cam.peekPitch += (clamp(pad.ly * 0.8, 0.12 - CAM_PITCH, 1.1 - CAM_PITCH) - cam.peekPitch) * k;
    } else if (input.camId === null) { // a peek springs back once the finger lifts
      const k = 1 - Math.exp(-dt * 2.5);
      cam.peekYaw -= cam.peekYaw * k; cam.peekPitch -= cam.peekPitch * k;
    }
    let dy = player.yaw + Math.PI + cam.peekYaw - cam.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    cam.yaw += dy * (1 - Math.exp(-dt * 7));
    cam.pitch += (CAM_PITCH + cam.peekPitch - cam.pitch) * (1 - Math.exp(-dt * 8));
    const want = b.id === 'mower' ? 7.6 : b.id === 'push' ? 6.4 : 5.6;
    cam.dist += (want - cam.dist) * Math.min(1, dt * 2);
  } else {
    cam.menuT += dt;
    cam.target.lerp(_v.set(0, 1.2, yard.d * 0.05), 1 - Math.exp(-dt * 2));
    cam.yaw = Math.sin(cam.menuT * 0.12) * 0.5;
    cam.pitch += (0.42 - cam.pitch) * Math.min(1, dt);
    cam.dist += (yard.w * 0.62 + 7 - cam.dist) * Math.min(1, dt * 1.5);
  }
  _off.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
  let dist = cam.dist;
  _ray.set(cam.target, _off);
  for (const box of yard.camBoxes) {
    if (_ray.intersectBox(box, _hit)) { const hd = _hit.distanceTo(cam.target); if (hd < dist) dist = Math.max(1.6, hd - 0.3); }
  }
  _desired.copy(cam.target).addScaledVector(_off, dist);
  _desired.y = Math.max(0.6, _desired.y);
  if (cam.pos.lengthSq() === 0) cam.pos.copy(_desired);
  cam.pos.lerp(_desired, 1 - Math.exp(-dt * 14));
  camera.position.copy(cam.pos);
  camera.lookAt(cam.target);
  sun.position.copy(cam.target).addScaledVector(SUN_DIR, 45);
  sun.target.position.copy(cam.target);
}

function updateWorldBits(dt, time) {
  // zones: pulsing ring, bobbing arrow, bag puffs
  for (const z of yard.zones) {
    z.ring.material.opacity = 0.65 + 0.3 * Math.sin(time * 4);
    z.arrow.position.y = 2.6 + Math.sin(time * 3) * 0.2;
    z.arrow.rotation.y += dt * 1.5;
    // fade the sign + arrow when the worker is close so they never block the view
    const near = game.mode === 'play' ? smooth(3.5, 8, Math.hypot(player.pos.x - z.x, player.pos.z - z.z)) : 1;
    z.label.material.opacity = near; z.label.visible = near > 0.02;
    z.arrow.visible = near > 0.3;
    for (const bag of z.bags) {
      bag.pulse = Math.max(0, bag.pulse - dt * 4);
      const s = 1 + bag.pulse * 0.08;
      bag.mesh.scale.set(s, 1 + bag.pulse * 0.04, s);
    }
  }
  // treasures
  const pickR = blowerDef().id === 'mower' ? 1.9 : 1.15;
  for (const t of yard.treasures) {
    if (t.state === 'hidden') {
      const tw = Math.pow(Math.max(0, Math.sin(time * 1.7 + t.phase)), 14);
      t.sprite.scale.setScalar(0.05 + tw * 0.75);
    } else if (t.state === 'revealed' && t.body) {
      const p = t.body.translation();
      t.mesh.position.set(p.x, p.y - 0.2, p.z);
      t.mesh.rotation.y += dt * (t.type === 'frog' ? 0 : 1.2);
      t.glow.position.set(p.x, 0.04, p.z);
      t.glow.material.opacity = 0.45 + 0.3 * Math.sin(time * 5);
      if (t.type === 'frog') {
        t.hopT -= dt;
        if (t.hopT <= 0 && p.y < 0.25) {
          t.hopT = R(1.6, 3.2);
          const a = R(0, 6.28);
          t.body.setLinvel({ x: Math.sin(a) * 1.3, y: 3.4, z: Math.cos(a) * 1.3 }, true);
          t.mesh.rotation.y = a;
          if (game.mode === 'play') sfx.ribbit();
        }
      }
      if (game.mode === 'play' && Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < pickR) collectTreasure(t);
    }
  }
  // check for uncovered treasures and the finish line a few times a second
  game.checkT -= dt;
  if (game.checkT <= 0 && game.mode === 'play' && !game.finishing) {
    game.checkT = 0.2;
    const G = yard.grid;
    for (const t of yard.treasures) {
      if (t.state !== 'hidden') continue;
      const c = cellAt(t.x, t.z), cx = c % G.nx, cz = (c / G.nx) | 0;
      let n = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const ix = clamp(cx + dx, 0, G.nx - 1), iz = clamp(cz + dz, 0, G.nz - 1);
        n += G.data[iz * G.nx + ix];
      }
      if (n <= 3) revealTreasure(t);
    }
    updateHud();
    if (yard.leaves.bagged >= yard.total * 0.92) finishYard();
    updateHelper();
  }
  if (game.finishing) {
    game.finishT += dt;
    if (game.finishT > 2.6 && game.mode === 'play') showDone();
  }
}

// a little arrow at the worker's feet pointing to leftover leaves near the end
function updateHelper() {
  if (!game.helper) {
    const s = new THREE.Shape([new THREE.Vector2(-0.22, 0), new THREE.Vector2(0.22, 0), new THREE.Vector2(0.22, 0.5), new THREE.Vector2(0.45, 0.5), new THREE.Vector2(0, 0.95), new THREE.Vector2(-0.45, 0.5), new THREE.Vector2(-0.22, 0.5)]);
    game.helper = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x35e06f, transparent: true, opacity: 0.85, depthWrite: false }));
    game.helper.geometry.rotateY(Math.PI);
    scene.add(game.helper);
  }
  const lv = yard.leaves;
  const left = yard.total - lv.bagged;
  game.helper.visible = false;
  if (left > yard.total * 0.25) return;
  let best = -1, bd = 1e9;
  for (let i = 0; i < lv.N; i++) {
    if (lv.st[i] > 1) continue;
    const dd = (lv.px[i] - player.pos.x) ** 2 + (lv.pz[i] - player.pos.z) ** 2;
    if (dd < bd) { bd = dd; best = i; }
  }
  if (best < 0 || bd < 16) return;
  game.helper.visible = true;
  game.helper.userData.yaw = Math.atan2(lv.px[best] - player.pos.x, lv.pz[best] - player.pos.z);
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), frameAcc = 0, frameN = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, raw);
  const time = now / 1000;
  // gentle dynamic resolution for older iPads
  frameAcc += raw; frameN++;
  if (frameAcc > 2.5) {
    const avg = frameAcc / frameN;
    if (avg > 1 / 45 && pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight); }
    frameAcc = 0; frameN = 0;
  }
  pollPad(dt);
  if (game.paused) { engineUpdate(false, false, 0); renderer.render(scene, camera); return; } // paused: freeze everything
  grassUni.uTime.value = time;
  if (yard && world && game.mode !== 'loading') {
    updatePlayer(dt);
    world.timestep = Math.min(dt, 1 / 30) || 1 / 60;
    world.step();
    updateLeaves(dt, time);
    updateCover();
    updateWind(dt, _nozzle);
    updateWorldBits(dt, time);
    if (game.helper?.visible) {
      game.helper.position.set(player.pos.x, 0.06, player.pos.z);
      game.helper.rotation.y = game.helper.userData.yaw;
      game.helper.translateZ(1.3);
    }
    engineUpdate(game.mode === 'play', blowState.on, yard.leaves.flying);
    if (game.lookTipT > 0) { game.lookTipT -= dt; if (game.lookTipT <= 0) ui.tipLook.hidden = true; }
    game.birdT -= dt;
    if (game.birdT <= 0) { game.birdT = R(4, 10); if (game.mode !== 'loading') sfx.chirp(); }
  }
  updateCamera(dt, time);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- boot
(async () => {
  try {
    ui.loadText.textContent = 'Painting the leaves… 🍁';
    await new Promise((r) => setTimeout(r, 30));
    buildTextures();
    await loadAssets((f) => { ui.loadText.textContent = `Planting the trees… 🌳 ${Math.floor(f * 100)}%`; });
    buildLeafAtlas();
    buildShared();
    buildSurfaces();
    for (const g of Object.values(A.gltf)) prepPack(g.scene);
    setupSky(A.hdr);
    buildBackdrop();
    buildWind();
    ui.loadText.textContent = 'Fueling up the blower… ⛽';
    await RAPIER.init();
    ui.loadText.textContent = 'Waking up the worker… 👷';
    await loadPlayer();
    setRig(save.equipped);
    game.yardIndex = Math.max(0, Math.min(YARDS.length - 1, save.cleaned.length));
    while (game.yardIndex > 0 && !yardUnlocked(game.yardIndex)) game.yardIndex--;
    buildYard(game.yardIndex);
    requestAnimationFrame(loop);
    showYards();
    window.__leaf = { game, player, save, cam, startYard, blowState, get yard() { return yard; }, get world() { return world; }, THREE, renderer };
  } catch (e) {
    console.error(e);
    ui.loadText.textContent = 'Oops, something broke. Try reloading! (' + e.message + ')';
  }
})();
