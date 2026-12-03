// Character roster, loading (GLB or Mixamo FBX) and animation retargeting.
// Every Mixamo rig shares bone names, so any Mixamo animation can drive any character.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Placeholder players until Jack's Mixamo characters are in characters/roster.json
const PLACEHOLDERS = [
  { name: 'Michelle', file: 'assets/Michelle.glb', height: 1.82, card: '#c8102e' },
  { name: 'Vanguard', file: 'assets/Soldier.glb', height: 1.95, card: '#2e8b57' },
  { name: 'X-Bot', file: 'assets/Xbot.glb', height: 1.9, tint: 0x2f6bff, card: '#1f4fd1' },
  { name: 'Red Rocket', file: 'assets/Xbot.glb', height: 1.9, tint: 0xe02424, card: '#ff7a1a' },
];
const ANIM_SOURCE = 'assets/Xbot.glb'; // supplies idle + run for anyone who has none

export async function loadRoster() {
  try {
    const res = await fetch('characters/roster.json', { cache: 'no-store' });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list) && list.length) return list.map((c) => ({ height: 1.9, ...c }));
    }
  } catch (e) { /* no roster yet */ }
  return PLACEHOLDERS;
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
  const file = await loadFile(def.file);
  const model = SkeletonUtils.clone(file.scene);
  const wrap = new THREE.Group();
  wrap.add(model);
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
      if (def.tint !== undefined) {
        o.material = o.material.clone();
        o.material.color.set(/Joints/i.test(o.material.name) ? 0xf2f2f2 : def.tint);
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
  return { root: wrap, model, mixer, actions, bones, armLen, def };
}
