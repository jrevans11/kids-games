// Shared "My Player" code: saved players (on this iPad) + building the 3D player.
// Used by the Player Maker (/players/) and by the games (hoops-contest, leaf-blower).
//
//   import { currentPlayer, buildPlayer } from '/players/players.js';
//   const p = currentPlayer();                 // null if nobody made a player yet
//   const { scene, animations } = await buildPlayer(p);
//
// scene: a Group, feet at y=0, facing +z, about 1.8 m tall (scale it yourself).
//        Bones use Mixamo names (Hips, Spine2, RightArm, LeftUpLeg...) so the games' IK + mocap code works.
// animations: idle, walk, run, sprint, dance, yes, wave(fold arms), jumpStart, jumpLoop, jumpLand.
// Models: Quaternius Universal Base Characters + Animation Library (CC0), see /players/CREDITS.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const BASE = new URL('./assets/quaternius/', import.meta.url).href;

// ---------------------------------------------------------------- choices
export const BODIES = [
  { id: 'boy', label: 'Boy', emoji: '👦', file: 'Superhero_Male_FullBody' },
  { id: 'girl', label: 'Girl', emoji: '👧', file: 'Superhero_Female_FullBody' },
];
export const HAIRS = [
  { id: 'none', label: 'Bald', emoji: '🥚' },
  { id: 'buzz', label: 'Buzz', emoji: '💈', file: { boy: 'Hair_Buzzed', girl: 'Hair_BuzzedFemale' } },
  { id: 'parted', label: 'Short', emoji: '💇', file: 'Hair_SimpleParted' },
  { id: 'long', label: 'Long', emoji: '💁', file: 'Hair_Long' },
  { id: 'buns', label: 'Buns', emoji: '🎀', file: 'Hair_Buns' },
];
export const BEARD_FILE = 'Hair_Beard';
export const SKINS = ['#f6d8c3', '#ebbf9c', '#d9a47a', '#c08a60', '#a0704a', '#7f5436'];
export const HAIR_COLORS = ['#17110d', '#4a2f1d', '#8a5a2b', '#e0b868', '#c2442b', '#e9e9e9', '#2f6bff', '#ff4fa3', '#2fc46b', '#8a3dff'];
export const CLOTH_COLORS = ['#1d428a', '#c8102e', '#ffc72c', '#2e8b57', '#7a2bd1', '#ff7a1a', '#00b4d8', '#ff4fa3', '#111111', '#ffffff', '#8b5a2b', '#9aa4b1'];
export const HEIGHT = { min: 1.55, max: 2.15 };

// ---------------------------------------------------------------- saved players (localStorage, shared by all games)
const KEY = 'kg.players', CUR = 'kg.player';
export function listPlayers() {
  try { const l = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(l) ? l.map(fix) : []; } catch (e) { return []; }
}
function fix(p) { return { ...DEFAULT, ...p }; }
export const DEFAULT = {
  id: '', name: 'Player', body: 'boy', skin: SKINS[1], hair: 'parted', hairColor: HAIR_COLORS[1], beard: false,
  shirt: '#1d428a', sleeves: false, shorts: '#ffffff', shoes: '#111111', number: '1', height: 1.8,
};
export function savePlayer(p) {
  const l = listPlayers();
  if (!p.id) p.id = 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4);
  const i = l.findIndex((q) => q.id === p.id);
  if (i >= 0) l[i] = { ...p }; else l.push({ ...p });
  localStorage.setItem(KEY, JSON.stringify(l));
  setCurrent(p.id);
  // games remember their last pick under kg.pick.<game>; forget it so they start with this player
  for (const k of Object.keys(localStorage)) if (k.startsWith('kg.pick.')) localStorage.removeItem(k);
  return p;
}
export function deletePlayer(id) {
  localStorage.setItem(KEY, JSON.stringify(listPlayers().filter((p) => p.id !== id)));
  if (localStorage.getItem(CUR) === id) localStorage.removeItem(CUR);
}
export function setCurrent(id) { localStorage.setItem(CUR, id); }
export function currentPlayer() {
  const l = listPlayers();
  return l.find((p) => p.id === localStorage.getItem(CUR)) || l[0] || null;
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
export function randomPlayer(base = {}) {
  const body = pick(BODIES).id;
  let shirt = pick(CLOTH_COLORS), shorts = pick(CLOTH_COLORS);
  if (Math.random() < 0.5) shorts = shirt;           // matching uniform half the time
  return {
    ...DEFAULT, ...base, body, skin: pick(SKINS), hair: pick(HAIRS).id, hairColor: pick(HAIR_COLORS.slice(0, 6)),
    beard: body === 'boy' && Math.random() < 0.15, shirt, shorts, shoes: pick(['#111111', '#ffffff', shirt]),
    sleeves: Math.random() < 0.3, number: String(Math.floor(Math.random() * 100)),
    height: Math.round((1.65 + Math.random() * 0.4) * 100) / 100,
  };
}

// ---------------------------------------------------------------- loading
const loader = new GLTFLoader();
const files = new Map();
function load(name) {
  if (!files.has(name)) files.set(name, loader.loadAsync(BASE + name + (/\.glb$/.test(name) ? '' : '.gltf')));
  return files.get(name);
}
/** Loads every part (for "Save for offline" and to make the first build quick). */
export function preloadAll() {
  const names = ['anims.glb', BEARD_FILE, ...BODIES.map((b) => b.file)];
  for (const h of HAIRS) if (h.file) names.push(...(typeof h.file === 'string' ? [h.file] : Object.values(h.file)));
  return Promise.all([...new Set(names)].map(load));
}

// Quaternius (Unreal-style) bone names -> Mixamo names
const SIDE = { l: 'Left', r: 'Right' };
const LIMB = { clavicle: 'Shoulder', upperarm: 'Arm', lowerarm: 'ForeArm', hand: 'Hand', thigh: 'UpLeg', calf: 'Leg', foot: 'Foot', ball: 'ToeBase' };
const CORE = { pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2', neck_01: 'Neck', Head: 'Head' };
export function mixamoName(n) {
  if (CORE[n]) return CORE[n];
  let m = /^(clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_([lr])$/.exec(n);
  if (m) return SIDE[m[2]] + LIMB[m[1]];
  if ((m = /^ball_leaf_([lr])$/.exec(n))) return SIDE[m[1]] + 'ToeEnd';
  if ((m = /^(thumb|index|middle|ring|pinky)_0(\d)(?:_leaf)?_([lr])$/.exec(n))) {
    return SIDE[m[3]] + 'Hand' + m[1][0].toUpperCase() + m[1].slice(1) + m[2];
  }
  return n;
}

// ---------------------------------------------------------------- clothes
// Each body vertex gets a "cloth" attribute: (height 0..1, arm?, how far along the upper arm, head/neck?).
// The shader paints shoes / socks / shorts / shirt by height, so the hems are straight lines.
const prepCache = new Map();
function prepBody(mesh) {
  const key = mesh.geometry.uuid;
  if (prepCache.has(key)) return prepCache.get(key);
  const g = mesh.geometry, sk = mesh.skeleton;
  const bonePos = {};      // bind pose, same space as the vertices below
  sk.bones.forEach((b, i) => { bonePos[b.name] = new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert()); });
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const v = new THREE.Vector3(), n = pos.count;
  let minY = Infinity, maxY = -Infinity;
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).toArray(P, i * 3);
    minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
  }
  const H = maxY - minY;
  const ny = (y) => (y - minY) / H;
  const by = (b) => ny(bonePos[b].y);
  const th = {
    waist: by('pelvis') + 0.55 * (by('spine_01') - by('pelvis')),
    shortsEnd: by('calf_l') + 0.05,          // just above the knee
    sockTop: by('foot_l') + 0.085,
    shoeTop: by('foot_l') + 0.022,
    sole: 0.012,
    neck: by('neck_01') + 0.012,
    H,
  };
  const cloth = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    const bone = sk.bones[best].name;
    const arm = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(bone);
    let t = 0;
    if (/^upperarm/.test(bone)) {
      const side = bone.slice(-1), a = bonePos['upperarm_' + side], b = bonePos['lowerarm_' + side];
      t = v.fromArray(P, i * 3).sub(a).dot(b.clone().sub(a)) / a.distanceToSquared(b);
    } else if (arm) t = 2;
    cloth.set([ny(P[i * 3 + 1]), arm ? 1 : 0, t, /^(Head|neck)/.test(bone) ? 1 : 0], i * 4);
  }
  const ng = g.clone();
  ng.setAttribute('cloth', new THREE.BufferAttribute(cloth, 4));
  // chest depth (front/back of the upper body) for the jersey number
  const sp = bonePos.spine_03, cy = sp.y - 0.02 * H;
  let front = -Infinity, back = Infinity;
  for (let i = 0; i < n; i++) {
    if (cloth[i * 4 + 1] < 0.5 && Math.abs(P[i * 3 + 1] - cy) < 0.03 * H && Math.abs(P[i * 3] - sp.x) < 0.04 * H) {
      front = Math.max(front, P[i * 3 + 2]); back = Math.min(back, P[i * 3 + 2]);
    }
  }
  const out = { geometry: ng, H, th, chest: { x: sp.x, y: sp.y, z: sp.z, front: front - sp.z, back: back - sp.z } };
  prepCache.set(key, out);
  return out;
}

function bodyMaterial(base, def, th) {
  const m = base.clone();
  const U = {
    uShirt: { value: new THREE.Color(def.shirt) }, uShorts: { value: new THREE.Color(def.shorts) },
    uShoes: { value: new THREE.Color(def.shoes) }, uSole: { value: new THREE.Color() }, uSocks: { value: new THREE.Color('#f2f2f2') },
    uTh: { value: new THREE.Vector4(th.waist, th.shortsEnd, th.sockTop, th.shoeTop) },
    uTh2: { value: new THREE.Vector4(th.sole, th.neck, def.sleeves ? 0.5 : -1, 0) },
    uPuff: { value: 0.018 * th.H },
  };
  U.uSole.value.set(soleColor(def.shoes));
  m.userData.cloth = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 cloth;\nvarying vec4 vCloth;')
      .replace('#include <common>', '#include <common>\nuniform vec4 uTh, uTh2;\nuniform float uPuff;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCloth = cloth;
if (cloth.y < 0.5 && cloth.w < 0.5) {      // baggy shorts, slightly loose shirt
  if (cloth.x > uTh.y && cloth.x < uTh.x) transformed += normal * uPuff * (0.6 + 0.4 * smoothstep(uTh.y, uTh.y + 0.08, cloth.x));
  else if (cloth.x >= uTh.x && cloth.x < uTh2.y) transformed += normal * uPuff * 0.3;
  else if (cloth.x < uTh.w) transformed += normal * uPuff * 0.5 * smoothstep(uTh.w + 0.01, uTh.w - 0.01, cloth.x);
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vCloth;
uniform vec3 uShirt, uShorts, uShoes, uSole, uSocks;
uniform vec4 uTh, uTh2;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float clothK = 0.0;
{
  float y = vCloth.x;
  vec3 c = vec3(0.0);
  if (vCloth.y < 0.5 && vCloth.w < 0.5) {
    if (y < uTh2.x) { c = uSole; clothK = 1.0; }
    else if (y < uTh.w) { c = uShoes; clothK = 1.0; }
    else if (y < uTh.z) { c = uSocks; clothK = 1.0; }
    else if (y > uTh.y && y < uTh.x) { c = uShorts; clothK = 1.0; }
    else if (y >= uTh.x && y < uTh2.y) { c = uShirt; clothK = 1.0; }
  } else if (vCloth.y >= 0.5 && vCloth.z < uTh2.z) { c = uShirt; clothK = 1.0; }
  if (clothK > 0.0) diffuseColor.rgb = c;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, clothK);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, clothK * 0.75));');
  };
  m.customProgramCacheKey = () => 'kg-player-cloth';
  return m;
}
const soleColor = (shoes) => (new THREE.Color(shoes).getHSL({}).l > 0.8 ? '#2a2a2a' : '#f2f2f2');

// skin tone: recolor the body texture (keeps lips, shading and details)
const skinTex = new Map();
function skinTexture(orig, tone) {
  const key = orig.uuid + tone;
  if (skinTex.has(key)) return skinTex.get(key);
  const img = orig.image, w = img.width, h = img.height;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h), px = d.data;
  // average skin colour of the texture (skip the dark underwear)
  let sr = 0, sg = 0, sb = 0, cnt = 0;
  for (let i = 0; i < px.length; i += 64) {
    if (px[i] > 120 && px[i] > px[i + 2] + 25) { sr += px[i]; sg += px[i + 1]; sb += px[i + 2]; cnt++; }
  }
  const T = new THREE.Color(tone);
  const k = [T.r * 255 * cnt / sr, T.g * 255 * cnt / sg, T.b * 255 * cnt / sb];
  for (let i = 0; i < px.length; i += 4) {
    px[i] = Math.min(255, px[i] * k[0]); px[i + 1] = Math.min(255, px[i + 1] * k[1]); px[i + 2] = Math.min(255, px[i + 2] * k[2]);
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = orig.flipY; t.colorSpace = orig.colorSpace; t.wrapS = orig.wrapS; t.wrapT = orig.wrapT;
  t.anisotropy = 4;
  skinTex.set(key, t);
  return t;
}

// animations, renamed to Mixamo bones, with the hips height fitted to this body
const CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', dance: 'Dance_Loop', yes: 'Yes',
  fold: 'Idle_FoldArms_Loop', jumpStart: 'Jump_Start', jumpLoop: 'Jump_Loop', jumpLand: 'Jump_Land',
};
const clipCache = new Map();
async function clipsFor(bodyFile, pelvisRest) {
  if (clipCache.has(bodyFile)) return clipCache.get(bodyFile);
  const lib = await load('anims.glb');
  const idle = lib.animations.find((c) => c.name === CLIPS.idle);
  const pt = idle.tracks.find((t) => t.name === 'pelvis.position');
  const off = pt ? [pelvisRest.x - pt.values[0], pelvisRest.y - pt.values[1], pelvisRest.z - pt.values[2]] : [0, 0, 0];
  const out = [];
  for (const [name, src] of Object.entries(CLIPS)) {
    const c = lib.animations.find((a) => a.name === src);
    if (!c) continue;
    const tracks = [];
    for (const t of c.tracks) {
      const [node, prop] = t.name.split('.');
      if (prop === 'position' && node !== 'pelvis') continue;
      const nt = t.clone();
      nt.name = mixamoName(node) + '.' + prop;
      if (node === 'pelvis' && prop === 'position') {
        for (let i = 0; i < nt.values.length; i += 3) {
          nt.values[i] = pelvisRest.x;                       // in place (games move the player)
          nt.values[i + 1] += off[1];
          nt.values[i + 2] += off[2];
        }
      }
      tracks.push(nt);
    }
    out.push(new THREE.AnimationClip(name, c.duration, tracks));
  }
  clipCache.set(bodyFile, out);
  return out;
}

const hairFile = (id, body) => {
  const h = HAIRS.find((x) => x.id === id);
  return !h || !h.file ? null : typeof h.file === 'string' ? h.file : h.file[body];
};

function contrast(hex) {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.55 ? '#111111' : '#ffffff';
}

/**
 * Builds a player. Returns { scene, animations, materials, height }.
 * opts.number: false to skip the jersey number/name.
 */
export async function buildPlayer(def, opts = {}) {
  def = fix(def || {});
  const body = BODIES.find((b) => b.id === def.body) || BODIES[0];
  const hf = hairFile(def.hair, body.id);
  const [bodyFile, hairGl, beardGl] = await Promise.all([
    load(body.file), hf ? load(hf) : null, def.beard ? load(BEARD_FILE) : null,
  ]);
  const model = SkeletonUtils.clone(bodyFile.scene);
  const bonesByName = {};
  model.traverse((o) => { if (o.isBone) bonesByName[o.name] = o; });
  const mats = { hair: [] };
  let bodyMesh = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    if (/Superhero/i.test(o.material.name)) bodyMesh = o;
    else if (/Hair/i.test(o.material.name)) {     // eyebrows
      o.material = o.material.clone();
      o.material.color.set(def.hairColor);
      mats.hair.push(o.material);
    }
  });

  // body: skin tone + clothes
  const prep = prepBody(bodyMesh);
  bodyMesh.geometry = prep.geometry;
  const skin = bodyMaterial(bodyMesh.material, def, prep.th);
  skin.map = skinTexture(bodyMesh.material.map, def.skin);
  bodyMesh.material = skin;
  mats.skin = skin;

  // hair + beard: same rig, so bind them to this body's bones
  for (const gl of [hairGl, beardGl]) {
    if (!gl) continue;
    gl.scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const mat = o.material.clone();
      mat.color.set(def.hairColor);
      mats.hair.push(mat);
      const m = new THREE.SkinnedMesh(o.geometry, mat);
      m.name = o.name;
      m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
      m.castShadow = true; m.frustumCulled = false;
      bodyMesh.parent.add(m);
      const bones = o.skeleton.bones.map((b) => bonesByName[b.name]);
      m.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix.clone());
    });
  }

  // Mixamo bone names from here on
  const pelvisRest = bonesByName.pelvis.position.clone();
  model.traverse((o) => { if (o.isBone) o.name = mixamoName(o.name); });
  const animations = await clipsFor(body.file, pelvisRest);

  // wrap: feet on the floor, facing +z
  const wrap = new THREE.Group();
  wrap.name = 'Player_' + (def.name || '');
  wrap.add(model);
  wrap.updateMatrixWorld(true);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const wp = (b) => b.getWorldPosition(new THREE.Vector3());
  if (bones.LeftArm && bones.RightArm && wp(bones.LeftArm).x < wp(bones.RightArm).x) model.rotation.y += Math.PI;
  wrap.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  model.position.y -= box.min.y;
  wrap.updateMatrixWorld(true);

  if (opts.number !== false && document.fonts) {
    try { await document.fonts.load('60px "Lilita One"'); } catch (e) { /* fall back to Impact */ }
    addJersey(wrap, bones, def, prep);
  }
  return { scene: wrap, animations, materials: mats, height: prep.H, def };
}

// Number on the chest, name + number on the back: flat decals riding on the upper spine bone.
function addJersey(wrap, bones, def, split) {
  const spine = bones.Spine2;
  const num = String(def.number ?? '').slice(0, 2), name = String(def.name || '').toUpperCase().slice(0, 12);
  if (!spine || (!num && !name)) return;
  const fg = contrast(def.shirt), stroke = fg === '#ffffff' ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.7)';
  const tex = (draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    draw(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const drawNum = (g, y, size) => {
    g.font = `${size}px "Lilita One", Impact, sans-serif`;
    g.lineWidth = 12; g.strokeStyle = stroke; g.strokeText(num, 128, y);
    g.fillStyle = fg; g.fillText(num, 128, y);
  };
  const front = tex((g) => drawNum(g, 140, 170));
  const back = tex((g) => {
    let s = 50;
    g.font = `${s}px "Lilita One", Impact, sans-serif`;
    while (s > 20 && g.measureText(name).width > 230) { s -= 2; g.font = `${s}px "Lilita One", Impact, sans-serif`; }
    g.fillStyle = fg; g.fillText(name, 128, 42);
    drawNum(g, 160, 160);
  });
  // place them in the model's own (bind pose) space, then let them ride on the spine bone
  const model = wrap.children[0], s = split.H / 1.8, c = split.chest;
  wrap.updateMatrixWorld(true);
  const q = model.getWorldQuaternion(new THREE.Quaternion());
  for (const [map, z, ry, size] of [[front, c.front + 0.02 * s, 0, 0.2], [back, c.back - 0.02 * s, Math.PI, 0.22]]) {
    if (!isFinite(z)) continue;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({
      map, emissiveMap: map, emissive: 0x555555, transparent: true, alphaTest: 0.35, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    m.name = 'jersey';
    m.scale.setScalar(size * s * model.scale.x);
    m.position.copy(model.localToWorld(new THREE.Vector3(c.x, c.y - 0.03 * s, c.z + z)));
    m.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry));
    wrap.add(m);
    spine.attach(m);
  }
}

/** Quick colour change without rebuilding (hair, shirt, shorts, shoes). Jersey text colour needs a rebuild. */
export function recolor(built, def) {
  const m = built.materials, U = m.skin.userData.cloth;
  m.hair.forEach((h) => h.color.set(def.hairColor));
  U.uShirt.value.set(def.shirt); U.uShorts.value.set(def.shorts); U.uShoes.value.set(def.shoes);
  U.uSole.value.set(soleColor(def.shoes));
  U.uTh2.value.z = def.sleeves ? 0.5 : -1;
}
