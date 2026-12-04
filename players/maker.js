// Player Maker: pick body, skin, hair, clothes, name + number. Saved on this iPad for every game.
import * as THREE from 'three';
import {
  BODIES, HAIRS, SKINS, HAIR_COLORS, CLOTH_COLORS, HEIGHT, DEFAULT,
  listPlayers, savePlayer, deletePlayer, currentPlayer, setCurrent, randomPlayer, buildPlayer, recolor,
} from './players.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- 3D stage
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a2a55, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(2.5, 5, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 2.5, bottom: -0.5, near: 1, far: 15 });
scene.add(sun);
const rim = new THREE.DirectionalLight(0xb48cff, 1.4);
rim.position.set(-3, 3, -4);
scene.add(rim);
// podium
const podium = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.16, 48), new THREE.MeshStandardMaterial({ color: 0x2a2050, roughness: 0.5 }));
podium.position.y = -0.08; podium.receiveShadow = true;
scene.add(podium);
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.02, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
ring.rotation.x = Math.PI / 2; ring.position.y = 0.001;
scene.add(ring);

const turn = new THREE.Group();       // spins the player
scene.add(turn);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  frame();
}
let camH = 1.8;
function frame() {
  // fit the whole player (plus the podium) in view
  const tall = camH + 0.35, fov = THREE.MathUtils.degToRad(camera.fov);
  let dist = (tall / 2) / Math.tan(fov / 2) * 1.12;
  if (camera.aspect < 0.6) dist /= camera.aspect / 0.6;
  camera.position.set(0, tall / 2 + 0.05, dist);
  camera.lookAt(0, tall / 2 - 0.12, 0);
}
addEventListener('resize', resize);

// drag to spin
let spin = 0, spinVel = 0.35, dragging = false, lastX = 0, idleSpin = 0;
stage.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX; lastX = e.clientX;
  spin += dx * 0.012; spinVel = dx * 0.6; idleSpin = 2.5;
});
stage.addEventListener('pointerup', () => { dragging = false; });
stage.addEventListener('pointercancel', () => { dragging = false; });

// ---------------------------------------------------------------- the player on the podium
let edit = null;          // the player being made
let built = null, mixer = null, actions = {}, buildNo = 0, mood = 'idle';
async function rebuild() {
  const my = ++buildNo;
  $('loading').hidden = !!built;
  const b = await buildPlayer(edit);
  if (my !== buildNo) return;
  if (built) turn.remove(built.scene);
  built = b;
  const s = edit.height / 1.8;
  b.scene.scale.setScalar(s * 1.8 / b.height);   // real height in metres
  camH = edit.height;
  frame();
  turn.add(b.scene);
  mixer = new THREE.AnimationMixer(b.scene);
  actions = {};
  for (const c of b.animations) actions[c.name] = mixer.clipAction(c);
  play(mood === 'idle' ? 'idle' : mood, true);
  $('loading').hidden = true;
}
function play(name, instant) {
  const a = actions[name];
  if (!a) return;
  for (const k in actions) if (k !== name) actions[k].fadeOut(instant ? 0 : 0.25);
  a.reset().setEffectiveWeight(1).fadeIn(instant ? 0 : 0.25).play();
  if (name !== 'idle' && name !== 'dance') {
    a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
  }
  mood = name === 'dance' ? 'dance' : 'idle';
}
function cheer() { if (actions.yes) { play('yes'); setTimeout(() => { if (mood === 'idle') play('idle'); }, actions.yes.getClip().duration * 1000 - 250); } }

// change something: colour-only changes are instant, the rest rebuilds the model
const SHAPE = ['body', 'skin', 'hair', 'beard', 'number', 'name'];
let nameTimer = 0;
function change(key, value) {
  edit[key] = value;
  if (key === 'height') {
    if (built) { built.scene.scale.setScalar(edit.height / built.height); camH = edit.height; frame(); }
  } else if (key === 'name' || key === 'number') {
    clearTimeout(nameTimer);
    nameTimer = setTimeout(rebuild, 400);
  } else if (key === 'shirt') {
    rebuild();                          // number colour may flip between white and black
  } else if (SHAPE.includes(key) || !built) {
    rebuild();
  } else {
    recolor(built, edit);
  }
  dirty = true;
  if (key === 'name' || key === 'number' || key === 'height') drawMine();   // keep the keyboard / slider
  else draw();
}

// ---------------------------------------------------------------- panel
let tab = 'body', dirty = false;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
function sec(title, ...kids) { const s = el('div', 'sec'); s.append(el('b', '', title), ...kids); return s; }
function tiles(items, key) {
  const r = el('div', 'row');
  for (const it of items) {
    const b = el('button', 'tile' + (edit[key] === it.id ? ' on' : ''), `<span>${it.emoji}</span>${it.label}`);
    b.onclick = () => { click(); change(key, it.id); };
    r.append(b);
  }
  return r;
}
function swatches(colors, key) {
  const r = el('div', 'row');
  for (const c of colors) {
    const b = el('button', 'sw' + (edit[key].toLowerCase() === c.toLowerCase() ? ' on' : ''));
    b.style.background = c;
    b.onclick = () => { click(); change(key, c); };
    r.append(b);
  }
  return r;
}
function toggle(key, offLabel, onLabel) {
  return tiles([{ id: false, label: offLabel[1], emoji: offLabel[0] }, { id: true, label: onLabel[1], emoji: onLabel[0] }], key);
}
function draw() {
  const o = $('opts');
  const keepScroll = o.scrollTop;
  o.innerHTML = '';
  if (tab === 'body') {
    o.append(sec('Who', tiles(BODIES, 'body')));
    o.append(sec('Skin', swatches(SKINS, 'skin')));
    const r = el('input'); r.type = 'range'; r.min = HEIGHT.min; r.max = HEIGHT.max; r.step = 0.01; r.value = edit.height;
    const lab = el('div', 'hint');
    const ft = (m) => { const inch = Math.round(m / 0.0254); return `${Math.floor(inch / 12)} ft ${inch % 12} in`; };
    lab.textContent = ft(edit.height);
    r.oninput = () => { lab.textContent = ft(+r.value); change('height', +r.value); };
    o.append(sec('How tall', r, lab));
  } else if (tab === 'hair') {
    o.append(sec('Hair', tiles(HAIRS, 'hair')));
    o.append(sec('Hair color', swatches(HAIR_COLORS, 'hairColor')));
    o.append(sec('Beard', toggle('beard', ['🙂', 'No'], ['🧔', 'Yes'])));
  } else if (tab === 'clothes') {
    o.append(sec('Shirt', swatches(CLOTH_COLORS, 'shirt')));
    o.append(sec('Sleeves', toggle('sleeves', ['🎽', 'Tank top'], ['👕', 'T-shirt'])));
    o.append(sec('Shorts', swatches(CLOTH_COLORS, 'shorts')));
    o.append(sec('Shoes', swatches(CLOTH_COLORS, 'shoes')));
  } else {
    const n = el('input'); n.type = 'text'; n.maxLength = 12; n.value = edit.name; n.placeholder = 'Your name';
    n.autocapitalize = 'words'; n.spellcheck = false;
    n.oninput = () => change('name', n.value);
    n.onkeydown = (e) => { if (e.key === 'Enter') n.blur(); };
    const num = el('input'); num.type = 'number'; num.inputMode = 'numeric'; num.min = 0; num.max = 99; num.value = edit.number;
    num.oninput = () => { const v = num.value.replace(/\D/g, '').slice(0, 2); change('number', v); };
    o.append(sec('Name', n), sec('Jersey number (0–99)', num));
  }
  o.scrollTop = keepScroll;
  drawMine();
}
function drawMine() {
  const mine = $('mine');
  mine.innerHTML = '';
  const list = listPlayers();
  for (const p of list) {
    const c = el('button', 'chip' + (p.id === edit.id ? ' on' : ''));
    const dot = el('i'); dot.style.background = p.shirt;
    c.append(dot, document.createTextNode(p.name || 'Player'));
    c.onclick = () => { click(); open(p); };
    mine.append(c);
  }
  if (!list.length) mine.append(el('div', 'hint', 'Make your first player, then tap 💾 Save!'));
  if (edit.id && !list.some((p) => p.id === edit.id)) edit.id = '';
  $('del').style.visibility = edit.id ? 'visible' : 'hidden';
  $('save').textContent = dirty || !edit.id ? '💾 Save' : '✅ Saved';
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  click();
  tab = t.dataset.tab;
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
  draw();
}));

function open(p) {
  edit = { ...p };
  dirty = false;
  if (p.id) setCurrent(p.id);
  rebuild();
  draw();
}
$('new').onclick = () => { click(); open(randomPlayer({ name: 'Player ' + (listPlayers().length + 1) })); dirty = true; draw(); };
$('dice').onclick = () => { click(); open(randomPlayer({ id: edit.id, name: edit.name, number: edit.number })); dirty = true; draw(); cheerSoon(); };
$('dance').onclick = () => { click(); if (mood === 'dance') play('idle'); else play('dance'); };
$('cheer').onclick = () => { click(); cheer(); };
$('save').onclick = () => {
  click();
  if (!edit.name.trim()) { tab = 'name'; document.querySelector('[data-tab=name]').click(); return; }
  savePlayer(edit);
  dirty = false;
  draw();
  cheer();
  ding();
  $('toast').hidden = false;
};
$('keep').onclick = () => { click(); $('toast').hidden = true; };
$('toast').addEventListener('click', (e) => { if (e.target.id === 'toast') $('toast').hidden = true; });
$('del').onclick = () => {
  if (!edit.id) return;
  if (!confirm(`Delete ${edit.name || 'this player'}?`)) return;
  deletePlayer(edit.id);
  const next = currentPlayer();
  open(next || { ...DEFAULT });
};
function cheerSoon() { setTimeout(cheer, 350); }

// ---------------------------------------------------------------- little sounds (made in code, no files)
let ac = null;
function tone(f, t = 0.08, type = 'triangle', v = 0.12, when = 0) {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + when;
    o.type = type; o.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + t);
    o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + t + 0.02);
  } catch (e) { /* no sound */ }
}
function click() { tone(660, 0.06); }
function ding() { tone(784, 0.15, 'triangle', 0.14); tone(1047, 0.25, 'triangle', 0.14, 0.12); }

// ---------------------------------------------------------------- go
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!dragging) {
    idleSpin = Math.max(0, idleSpin - dt);
    const target = idleSpin > 0 ? 0 : 0.35;
    spinVel += (target - spinVel) * Math.min(1, dt * 1.5);
    spin += spinVel * dt;
  }
  turn.rotation.y = spin;
  if (mixer) mixer.update(dt);
  renderer.render(scene, camera);
}
resize();
open(currentPlayer() || randomPlayer({ name: '' }));
if (!listPlayers().length) { dirty = true; draw(); }
loop();
window.__maker = { get edit() { return edit; }, get built() { return built; }, rebuild, change, scene, open, play, stop: (a) => { spinVel = 0; idleSpin = 1e9; spin = a; } };
