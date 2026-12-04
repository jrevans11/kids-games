// Character roster, loading (GLB or Mixamo FBX) and animation retargeting.
// Every Mixamo rig shares bone names, so any Mixamo animation can drive any character.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { listPlayers, currentPlayer, buildPlayer } from '/players/players.js';

// Placeholder players until Jack's Mixamo characters are in characters/roster.json
const PLACEHOLDERS = [
  { name: 'Curry #30', file: 'assets/Xbot.glb', height: 1.88, tint: 0x1d428a, jointTint: 0xffc72c, card: '#1d428a', number: '30', jersey: 'CURRY' },
  { name: 'Michelle', file: 'assets/Michelle.glb', height: 1.82, card: '#c8102e' },
  { name: 'Vanguard', file: 'assets/Soldier.glb', height: 1.95, card: '#2e8b57' },
  { name: 'X-Bot', file: 'assets/Xbot.glb', height: 1.9, tint: 0x2f6bff, card: '#1f4fd1' },
  { name: 'Red Rocket', file: 'assets/Xbot.glb', height: 1.9, tint: 0xe02424, card: '#ff7a1a' },
];
const ANIM_SOURCE = 'assets/Xbot.glb'; // supplies idle + run for anyone who has none

// Players made in the Player Maker (/players/) come first, the one picked last at the front.
function myPlayers() {
  const cur = currentPlayer(), list = listPlayers();
  if (cur) list.sort((a, b) => (b.id === cur.id) - (a.id === cur.id));
  return list.map((p) => ({ name: p.name || 'Player', custom: p, height: p.height, card: p.shirt }));
}
export const rosterKey = (d) => (d.custom ? d.custom.id : d.name);

export async function loadRoster() {
  const mine = myPlayers();
  try {
    const res = await fetch('characters/roster.json', { cache: 'no-store' });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list) && list.length) return [...mine, ...list.map((c) => ({ height: 1.9, ...c }))];
    }
  } catch (e) { /* no roster yet */ }
  return [...mine, ...PLACEHOLDERS];
}

const fileCache = new Map();
function loadFile(url) {
  if (!fileCache.has(url)) {
    const p = /\.fbx$/i.test(url)
      ? new FBXLoader().loadAsync(url).then((g) => ({ scene: g, animations: g.animations }))
      : new GLTFLoader().loadAsync(url).then((g) => ({ scene: g.scene, animations: g.animations }));
    fileCache.set(url, p);
  }
  return fileCache.get(url);
}

export const boneKey = (name) => name.replace(/^mixamorig\d*:?/i, '').replace(/^.*:/, '');
function boneMap(root) {
  const m = {};
  root.traverse((o) => { if (o.isBone) m[boneKey(o.name)] = o; });
  return m;
}

// Put a rig into its T-pose (if it ships one) so rest poses match for retargeting.
function applyTPose(root, clips) {
  const t = clips.find((c) => /t-?pose/i.test(c.name));
  if (!t) return;
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(t).play();
  mixer.setTime(0);
  mixer.stopAllAction();
}

function worldQuats(root, bones) {
  root.updateMatrixWorld(true);
  const m = {};
  for (const k in bones) m[k] = bones[k].getWorldQuaternion(new THREE.Quaternion());
  return m;
}

// Bake a clip from one Mixamo rig onto another (world-space rotation deltas from T-pose).
function retarget(src, clip, dst) {
  const fps = 30, n = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(n);
  const mixer = new THREE.AnimationMixer(src.root);
  mixer.clipAction(clip).play();
  const order = [];
  dst.root.traverse((o) => { if (o.isBone) order.push(o); });
  const vals = new Map(order.map((b) => [b, new Float32Array(n * 4)]));
  const world = new Map(), tmp = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const restLocal = new Map(order.map((b) => [b, b.quaternion.clone()]));
  dst.root.updateMatrixWorld(true);
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * clip.duration;
    times[i] = t;
    mixer.setTime(t);
    src.root.updateMatrixWorld(true);
    world.clear();
    for (const b of order) {
      const pw = world.get(b.parent) || b.parent.getWorldQuaternion(new THREE.Quaternion());
      const k = boneKey(b.name), sb = src.bones[k];
      let qw, local;
      if (sb && src.rest[k] && dst.rest[k]) {
        qw = sb.getWorldQuaternion(new THREE.Quaternion()).multiply(inv.copy(src.rest[k]).invert()).multiply(dst.rest[k]);
        local = tmp.copy(pw).invert().multiply(qw);
      } else {
        local = restLocal.get(b);
        qw = pw.clone().multiply(local);
      }
      world.set(b, qw);
      local.toArray(vals.get(b), i * 4);
    }
  }
  mixer.stopAllAction();
  const tracks = order.map((b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, vals.get(b)));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

let animSource = null;
async function getAnimSource() {
  if (!animSource) {
    animSource = (async () => {
      const f = await loadFile(ANIM_SOURCE);
      const root = SkeletonUtils.clone(f.scene);
      const bones = boneMap(root);
      return { root, bones, rest: worldQuats(root, bones), clips: f.animations };
    })();
  }
  return animSource;
}

const findClip = (clips, re) => clips.find((c) => re.test(c.name));
// Keep rotation tracks only (we move the player ourselves), renamed to this rig's bones.
function inPlace(clip, bones) {
  const tracks = [];
  for (const tr of clip.tracks) {
    const [node, prop] = tr.name.split('.');
    const bone = bones[boneKey(node)];
    if (!bone || prop !== 'quaternion') continue;
    const t = tr.clone();
    t.name = `${bone.name}.quaternion`;
    tracks.push(t);
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// Build a playable character: { root, mixer, actions: {idle, run}, bones, armLen }
export async function createCharacter(def) {
  // a Player Maker player is built fresh (body, hair, clothes, jersey) and already has idle + run
  const file = def.custom ? await buildPlayer(def.custom) : await loadFile(def.file);
  const model = def.custom ? file.scene : SkeletonUtils.clone(file.scene);
  const wrap = new THREE.Group();
  wrap.add(model);
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
      if (def.tint !== undefined) {
        o.material = o.material.clone();
        o.material.color.set(/Joints/i.test(o.material.name) ? def.jointTint ?? 0xf2f2f2 : def.tint);
      }
    }
  });
  const bones = boneMap(model);

  // gather idle / run clips: own file, extra FBX animation files, or retargeted from X-Bot
  let clips = [...file.animations];
  if (def.anims) {
    for (const [key, url] of Object.entries(def.anims)) {
      try {
        const a = await loadFile(url);
        if (a.animations[0]) { const c = a.animations[0].clone(); c.name = key; clips.push(c); }
      } catch (e) { console.warn('Animation failed', url, e); }
    }
  }
  let idle = findClip(clips, /^idle/i) || findClip(clips, /idle/i);
  let run = findClip(clips, /^run/i) || findClip(clips, /run|jog/i);
  if (!idle || !run) {
    const src = await getAnimSource();
    const sameRig = def.file === ANIM_SOURCE;
    applyTPose(model, clips);
    const dst = { root: model, bones, rest: worldQuats(model, bones) };
    if (!idle) { const c = findClip(src.clips, /^idle$/); idle = sameRig ? c : retarget(src, c, dst); }
    if (!run) { const c = findClip(src.clips, /^run$/); run = sameRig ? c : retarget(src, c, dst); }
  }
  // rest (T-) pose of every bone, used to retarget the dunk mocap onto this rig
  const restLocal = new Map();
  model.traverse((o) => { if (o.isBone) restLocal.set(o, o.quaternion.clone()); });
  idle = inPlace(idle, bones);
  run = inPlace(run, bones);

  // scale to the player's height, feet on the floor
  const mixer = new THREE.AnimationMixer(model);
  const actions = { idle: mixer.clipAction(idle), run: mixer.clipAction(run) };
  actions.idle.play(); actions.run.play();
  actions.run.setEffectiveWeight(0);
  mixer.setTime(0);
  wrap.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const h = box.max.y - box.min.y || 1;
  const s = (def.height || 1.9) / h;
  model.scale.multiplyScalar(s);
  wrap.updateMatrixWorld(true);
  box.setFromObject(model, true);
  model.position.y -= box.min.y;
  wrap.updateMatrixWorld(true);

  const wp = (b) => b.getWorldPosition(new THREE.Vector3());
  // Mixamo characters should face +z; turn around any that face the other way
  if (bones.LeftArm && bones.RightArm && wp(bones.LeftArm).x < wp(bones.RightArm).x) {
    model.rotation.y += Math.PI;
    wrap.updateMatrixWorld(true);
  }
  const armLen = {};
  for (const [side, S] of [['r', 'Right'], ['l', 'Left']]) {
    const a = bones[S + 'Arm'], f = bones[S + 'ForeArm'], hd = bones[S + 'Hand'];
    armLen[side] = a && f && hd ? [wp(a).distanceTo(wp(f)), wp(f).distanceTo(wp(hd))] : [0.28, 0.26];
  }
  if (def.number) addJersey(wrap, bones, def);
  return { root: wrap, model, mixer, actions, bones, armLen, def, restLocal };
}

// Jersey number on the chest and name + number on the back (flat decals that ride on the upper spine bone).
function addJersey(wrap, bones, def) {
  const spine = bones.Spine2 || bones.Spine1;
  if (!spine) return;
  const tex = (draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const num = (g, y, size) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${size}px "Lilita One", Impact, sans-serif`;
    g.lineWidth = 14; g.strokeStyle = '#ffffff'; g.strokeText(def.number, 128, y);
    g.fillStyle = '#ffc72c'; g.fillText(def.number, 128, y);
  };
  const front = tex((g) => num(g, 140, 190));
  const back = tex((g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '52px "Lilita One", Impact, sans-serif'; g.fillStyle = '#ffffff';
    g.fillText(def.jersey || '', 128, 40);
    num(g, 158, 170);
  });
  wrap.updateMatrixWorld(true);
  const at = spine.getWorldPosition(new THREE.Vector3());
  const h = def.height || 1.9;
  for (const [map, dz, ry] of [[front, 0.165, 0], [back, -0.125, Math.PI]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({
      map, transparent: true, alphaTest: 0.4, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    m.scale.setScalar(0.2 * h / 1.9);
    m.position.set(at.x, at.y - 0.02 * h, at.z + dz * h / 1.9);
    m.rotation.y = ry;
    wrap.add(m);
    spine.attach(m);          // keeps this exact spot, then moves with the body
  }
}

// ---------------------------------------------------------------- mocap (dunks) -> this rig
// data = assets/mocap/dunks.json: world rotations of the Quaternius-rig mocap, facing +z,
// already renamed to Mixamo bone names. Retarget = same world-space change from the T-pose.
const CHILD = {
  Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head',
  LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
};
export function mocapClip(ch, data, name) {
  const cd = data.clips[name];
  const { model, bones, restLocal } = ch;
  const Q = THREE.Quaternion;
  const order = [];
  model.traverse((o) => { if (o.isBone) order.push(o); });
  // the rig in its T-pose, measured in the player's own frame (wrap)
  const saved = order.map((b) => b.quaternion.clone());
  order.forEach((b) => b.quaternion.copy(restLocal.get(b) || b.quaternion));
  ch.root.updateMatrixWorld(true);
  const wrapInv = ch.root.getWorldQuaternion(new Q()).invert();
  const wq = (o) => wrapInv.clone().multiply(o.getWorldQuaternion(new Q()));
  const wp = (o) => o.getWorldPosition(new THREE.Vector3()).applyQuaternion(wrapInv);
  const dstRest = new Map(order.map((b) => [b, wq(b)]));
  const parentRest = new Map(order.map((b) => [b, b.parent.isBone ? null : wq(b.parent)]));
  const src = {};                     // per mapped bone: srcRest^-1 * offset * dstRest
  for (const b of order) {
    const k = boneKey(b.name);
    if (!cd.q[k] || !data.restQ[k]) continue;
    const off = new Q();
    const sd = data.restDir[k], c = bones[CHILD[k]];
    if (sd && c) {
      const dd = wp(c).sub(wp(b)).normalize();
      off.setFromUnitVectors(dd, new THREE.Vector3(...sd));
    }
    src[b.uuid] = new Q(...data.restQ[k]).invert().multiply(off).multiply(dstRest.get(b));
  }
  let hipsY = 1;
  if (bones.Hips) hipsY = ch.root.worldToLocal(bones.Hips.getWorldPosition(new THREE.Vector3())).y;
  order.forEach((b, i) => b.quaternion.copy(saved[i]));
  ch.root.updateMatrixWorld(true);

  const n = cd.n, times = new Float32Array(n), vals = new Map();
  const world = new Map(), qs = new Q(), tmp = new Q();
  const tracked = order.filter((b) => src[b.uuid]);
  tracked.forEach((b) => vals.set(b, new Float32Array(n * 4)));
  for (let i = 0; i < n; i++) {
    times[i] = i / cd.fps;
    world.clear();
    for (const b of tracked) {
      const a = cd.q[boneKey(b.name)];
      qs.set(a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3]);
      const qw = qs.clone().multiply(src[b.uuid]);
      const pw = world.get(b.parent) || parentRest.get(b) || dstRest.get(b.parent);
      tmp.copy(pw).invert().multiply(qw).toArray(vals.get(b), i * 4);
      world.set(b, qw);
    }
  }
  const tracks = tracked.map((b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, vals.get(b)));
  // hips height change (m, scaled to this player) for crouch / landing
  const k = hipsY / data.standPelvisY;
  const hips = new Float32Array(n);
  for (let i = 0; i < n; i++) hips[i] = (cd.pelvis[i * 3 + 1] - data.standPelvisY) * k;
  return { clip: new THREE.AnimationClip(name, (n - 1) / cd.fps, tracks), keys: cd.keys, hips, fps: cd.fps, n };
}
