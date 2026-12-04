// Dunk Contest mode (designed by Jack).
// Run up with the joystick, hold DUNK at the glowing spot, let go at the top of the jump.
// Five judges score every dunk (6-10), the crowd goes wild, and made dunks get a slow-motion replay.
import * as THREE from 'three';
import { mocapClip } from './characters.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const ease = (t) => t * t * (3 - 2 * t);
const rand = (a, b) => a + Math.random() * (b - a);
const V = () => new THREE.Vector3();
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// The dunk list. The first two are the real mocap dunks; the others remix them with arm reach (IK) and spins.
export const DUNKS = [
  { name: 'Power Slam', emoji: '💥', stars: 1, clip: 'Slam_Dunk_01', hands: 2, info: 'Two hands, all power' },
  { name: 'Rim Rocker', emoji: '🤘', stars: 1, clip: 'Slam_Dunk_02', hands: 2, hang: 0.8, info: 'Slam it, then hang on the rim' },
  { name: 'Tomahawk', emoji: '🪓', stars: 2, clip: 'Slam_Dunk_02', hands: 1, style: 'tomahawk', info: 'Ball way back behind your head' },
  { name: 'Windmill', emoji: '🌀', stars: 3, clip: 'Slam_Dunk_01', hands: 1, style: 'windmill', info: 'Swing the ball round in a big circle' },
  { name: '360 Spin', emoji: '🌪️', stars: 3, clip: 'Slam_Dunk_02', hands: 2, spin: 1, info: 'Spin all the way around in the air' },
];

const ZONES = { rookie: 0.1, pro: 0.062, legend: 0.032 };   // half-width of the green zone (seconds)
const NEAR = 0.1;                    // just outside the green: an ugly dunk that rattles in
const TG = 0.16;                     // gather step before the feet leave the floor
const TA = 0.62;                     // top of the jump (seconds after pressing DUNK)
const T_FULL = TA / 0.88, T_FORCE = T_FULL + 0.18;
const SLAM_T = 0.13;
const SWEET = 1.9, SWEET_IN = 1.4, SWEET_OUT = 2.4;   // the glowing take-off spot (metres from the rim)
const MAX_D = 5.2, VMAX = 6.4;
const ATTEMPTS = 3;
const START_SPOTS = [[0, 8.2], [-4.4, 6.8], [4.4, 6.8]];
const REPLAY_PRE = 1.0, REPLAY_POST = 1.1;

export function createDunkMode(ctx) {
  const { scene, camera, player, held, ui, sfx, arena, game, hoopFx, armIK, consts } = ctx;
  const { RIM_Y, RIM_R, BALL_R, G } = consts;
  const HOOP = new THREE.Vector3(0, RIM_Y, 0);
  const $ = (id) => document.getElementById(id);
  const el = {
    pick: $('dunkPick'), list: $('dunkList'), pickSub: $('pickSub'),
    judges: $('judges'), cards: $('jCards'), jTitle: $('jTitle'), jInfo: $('jInfo'), jTotal: $('jTotal'), jGo: $('judgesGo'),
    replay: $('replayUI'), skip: $('skipReplay'), joy: $('joy'), joyBase: $('joyBase'), joyKnob: $('joyKnob'), lbl: $('timerLbl'),
  };

  let data = null, dataP = null;
  const S = {
    on: false, phase: 'off', round: 1, attempt: 0, results: [], total: 0, dunk: DUNKS[0],
    vel: V(), yaw: 0, y: 0, T: 0, dW: 0, runW: 0, holdW: 1, dribT: 0, clock: 0,
    J: null, bs: 'held', shot: null, rat: null, made: false, celebrated: false, missShown: false,
    flex: 0, flexV: 0, shake: 0, afterT: 0, replayN: 0, rp: null, rec: [], recOn: false, events: [], bones: [],
    meterFill: 0, meterHide: 0, judgeT: 0, stick: { x: 0, y: 0 }, keys: new Set(),
  };
  const rball = ctx.ballMesh(false);
  rball.visible = false;
  scene.add(rball);

  // ---------------------------------------------------------------- the glowing take-off spot on the floor
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(SWEET_IN, SWEET_OUT, 48, 1, Math.PI * 1.5 - 1.3, 2.6),
    new THREE.MeshBasicMaterial({ color: 0x35e06f, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.012;
  ring.renderOrder = 5;          // after the painted court (also see-through), so it shows on top
  ring.visible = false;
  scene.add(ring);

  // ---------------------------------------------------------------- data + per-player dunk animations
  function loadData() {
    if (!dataP) dataP = fetch('assets/mocap/dunks.json').then((r) => r.json()).then((d) => (data = d));
    return dataP;
  }
  function getAnim(clip) {
    const ch = player.char;
    ch.dunkAnims ||= {};
    if (!ch.dunkAnims[clip]) {
      const m = mocapClip(ch, data, clip);
      const a = ch.mixer.clipAction(m.clip);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.play();
      a.paused = true;
      a.setEffectiveWeight(0);
      m.action = a;
      ch.dunkAnims[clip] = m;
    }
    return ch.dunkAnims[clip];
  }
  const hipsAt = (anim, T) => anim.hips[clamp(Math.round(T * anim.fps), 0, anim.n - 1)];

  // ---------------------------------------------------------------- HUD bits
  function buildChips() {
    ui.racks.innerHTML = '';
    for (let i = 0; i < ATTEMPTS; i++) {
      const c = document.createElement('div');
      c.className = 'chip';
      c.innerHTML = `<small>Dunk ${i + 1}</small><b>–</b>`;
      ui.racks.appendChild(c);
    }
  }
  function markChips() {
    [...ui.racks.children].forEach((c, i) => {
      c.classList.toggle('now', i === S.attempt && S.phase !== 'over');
      const r = S.results[i];
      if (r) { c.querySelector('b').textContent = r.made ? r.total : '✖'; c.classList.toggle('made', r.made); c.classList.toggle('miss', !r.made); }
    });
  }
  function buildPicker() {
    el.list.innerHTML = '';
    DUNKS.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'btn dk' + (d.stars >= 3 ? ' hard' : d.stars === 2 ? ' blue' : '');
      b.innerHTML = `<span class="em">${d.emoji}</span>${d.name}<small>${'⭐'.repeat(d.stars)} · ${d.info}</small>`;
      b.addEventListener('click', () => choose(i));
      el.list.appendChild(b);
    });
  }
  buildPicker();

  // ---------------------------------------------------------------- touch joystick (left side) + keyboard
  const joy = { id: null, x: 0, y: 0, cx: 0, cy: 0, R: 62 };
  function joyReset() {
    joy.id = null; joy.x = joy.y = 0;
    el.joyBase.style.left = ''; el.joyBase.style.top = '';
    el.joyBase.classList.remove('on');
    el.joyKnob.style.transform = '';
  }
  el.joy.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ctx.audio();
    joy.id = e.pointerId;
    try { el.joy.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
    joy.cx = e.clientX; joy.cy = e.clientY;
    el.joyBase.style.left = e.clientX + 'px'; el.joyBase.style.top = e.clientY + 'px';
    el.joyBase.classList.add('on');
  });
  el.joy.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.cx, dy = e.clientY - joy.cy;
    const d = Math.hypot(dx, dy);
    if (d > joy.R) { dx *= joy.R / d; dy *= joy.R / d; }
    el.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    joy.x = dx / joy.R; joy.y = dy / joy.R;
  });
  for (const ev of ['pointerup', 'pointercancel']) el.joy.addEventListener(ev, (e) => { if (e.pointerId === joy.id) joyReset(); });
  const KEYMAP = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
  addEventListener('keydown', (e) => { if (KEYMAP[e.code]) S.keys.add(KEYMAP[e.code]); });
  addEventListener('keyup', (e) => { if (KEYMAP[e.code]) S.keys.delete(KEYMAP[e.code]); });
  addEventListener('blur', () => { S.keys.clear(); joyReset(); });
  function stickInput() {
    let x = joy.x + S.stick.x, y = joy.y + S.stick.y;
    if (S.keys.has('l')) x -= 1;
    if (S.keys.has('r')) x += 1;
    if (S.keys.has('u')) y -= 1;
    if (S.keys.has('d')) y += 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return { x, y };
  }

  // ---------------------------------------------------------------- contest flow
  async function start(nextRound) {
    if (!data) {
      ui.loading.hidden = false; ui.loadText.textContent = 'Warming up the dunkers 🔥';
      await loadData();
      ui.loading.hidden = true;
    }
    S.on = true;
    game.mode = 'dunk';
    S.round = nextRound ? S.round + 1 : 1;
    S.attempt = 0; S.results = []; S.total = 0;
    ctx.setRacksVisible(false);
    ui.hud.hidden = false;
    el.lbl.textContent = 'DUNK';
    ui.shoot.textContent = 'DUNK';
    ui.score.textContent = '0';
    ui.timerBox.classList.remove('low');
    buildChips();
    S.bones = [];
    player.char.model.traverse((o) => { if (o.isBone) S.bones.push(o); });
    for (const d of DUNKS) getAnim(d.clip);
    arena.calm();
    arena.setBoard({ title: 'DUNK CONTEST', name: ctx.playerName().toUpperCase(), msg: '', labels: ['ROUND', 'SCORE'], time: String(S.round), score: '0' });
    sfx.say('round_' + Math.min(5, S.round));
    beginAttempt();
  }

  function beginAttempt() {
    if (S.attempt >= ATTEMPTS) return roundOver();
    ctx.clearShots();
    S.phase = 'pick';
    S.J = null; S.bs = 'held'; S.shot = null; S.rat = null; S.made = false; S.celebrated = false; S.missShown = false;
    S.dW = 0; S.y = 0; S.holdW = 1; S.vel.set(0, 0, 0);
    held.mesh.visible = held.visible = true;
    ctx.setMoney(held.mesh, false);
    const sp = START_SPOTS[S.attempt % START_SPOTS.length];
    player.pos.set(sp[0], 0, sp[1]);
    S.yaw = Math.atan2(-sp[0], -sp[1]);
    S.rec = []; S.events = []; S.recOn = true; S.landClock = S.slamClock = 0;
    el.pick.hidden = false;
    el.pickSub.textContent = `Round ${S.round} · Dunk ${S.attempt + 1} of ${ATTEMPTS}`;
    ui.timer.textContent = `${S.attempt + 1}/${ATTEMPTS}`;
    ui.hint.hidden = true;
    el.joy.hidden = true;
    ring.visible = true;
    markChips();
    snapCamera();
  }

  function choose(i) {
    if (S.phase !== 'pick') return;
    sfx.click();
    ctx.audio();
    S.dunk = DUNKS[i];
    el.pick.hidden = true;
    S.phase = 'run';
    el.joy.hidden = false;
    joyReset();
    ui.hint.textContent = ctx.padActive()
      ? 'Stick: run to the green spot ➜ hold ✕, let go at the top!'
      : 'Run to the green spot ➜ hold DUNK, let go at the top!';
    ui.hint.hidden = !!localStorage.getItem('hoops.dunkhint') && S.attempt > 0;
    ctx.showMsg(`${S.dunk.emoji} ${S.dunk.name}`, true);
  }

  // ---------------------------------------------------------------- the dunk
  function press() {
    if (!S.on || S.phase !== 'run' || !player.char) return false;
    const d = Math.hypot(player.pos.x, player.pos.z);
    if (d > MAX_D) { ctx.showMsg('Get closer! 🏃', true); return false; }
    const u = V().set(-player.pos.x, 0, -player.pos.z).normalize();
    const vg = clamp(S.vel.dot(u), 2.2, 5.5);
    const J = S.J = {
      tau: 0, sub: 'gather', u, from: player.pos.clone(), released: false, cls: null, anim: getAnim(S.dunk.clip),
      st: 0, ht: 0, ft: 0, lt: 0, baseYaw: S.yaw,
    };
    J.P0 = J.from.clone().addScaledVector(u, Math.min(vg * TG, Math.max(0, d - 0.7)));
    J.dT = Math.hypot(J.P0.x, J.P0.z);
    J.dPress = d;
    J.PA = J.dT < 0.62 ? J.P0.clone() : HOOP.clone().setY(0).addScaledVector(u, -0.48);
    J.YA = RIM_Y + 0.3 - 2.28 * player.hs;     // root height at the top (ball just over the rim)
    J.YH = RIM_Y - 2.02 * player.hs;           // root height hanging on the rim
    J.yawHoop = Math.atan2(u.x, u.z);
    J.zone = ZONES[game.level] * (1 - 0.1 * (S.dunk.stars - 1));
    // where the ball starts, in the body's own frame (so it rides along with the gather step)
    frame(S.yaw);
    const rel = held.pos.clone().sub(rootPos(_v1));
    J.bf = [rel.dot(F), rel.dot(Rt), rel.y];
    S.phase = 'jump';
    S.bs = 'held';
    ui.hint.hidden = true;
    localStorage.setItem('hoops.dunkhint', '1');
    el.joy.hidden = true;
    joyReset();
    const c = TA / T_FULL, hw = J.zone / T_FULL;
    ui.tZone.style.bottom = (c - hw) * 100 + '%';
    ui.tZone.style.height = hw * 2 * 100 + '%';
    ui.tmeter.className = 'on';
    ui.tLabel.textContent = '';
    S.meterHide = 0;
    sfx.squeak();
    return true;
  }
  function release() {
    if (S.phase === 'jump' && S.J && !S.J.released) doRelease();
  }

  function doRelease() {
    const J = S.J;
    J.released = true;
    J.tRel = J.tau;
    const err = J.tau - TA, ae = Math.abs(err), z = J.zone;
    J.cls = ae <= z ? 'green' : ae <= z + NEAR ? 'ugly' : 'miss';
    if (J.sub === 'gather') J.cls = 'miss';
    J.early = err < 0;
    J.timing = J.cls === 'green' ? 1 - (ae / z) * 0.7 : 0;
    J.perfect = J.cls === 'green' && ae <= z * 0.35;
    ui.tmeter.className = 'on ' + (J.cls === 'green' ? 'green' : J.cls === 'ugly' ? 'rim' : 'air');
    ui.tLabel.textContent = J.cls === 'green' ? (J.perfect ? 'PERFECT!' : 'GOOD') : J.early ? 'EARLY' : 'LATE';
    if (J.cls === 'green') sfx.green();
    S.meterFill = Math.min(1, J.tau / T_FULL);
    S.meterHide = performance.now() + 900;
    if (J.cls === 'miss') {
      throwMiss();
    } else {
      J.sub = 'slam'; J.st = 0;
      J.slamFrom = held.pos.clone();
      J.slamRoot = player.pos.clone(); J.slamY = S.y;
      J.slamTo = J.cls === 'green'
        ? HOOP.clone().addScaledVector(UP, 0.17).addScaledVector(J.u, -0.03)
        : HOOP.clone().addScaledVector(J.u, 0.15).addScaledVector(UP, 0.15);   // ugly: slams the back of the rim
    }
  }

  // a missed dunk: the ball clanks off the front of the rim
  function throwMiss() {
    const J = S.J, from = held.pos.clone();
    const target = J.early
      ? HOOP.clone().addScaledVector(J.u, -(RIM_R + 0.04)).addScaledVector(UP, -0.02)
      : HOOP.clone().addScaledVector(J.u, -(RIM_R + 0.02)).addScaledVector(UP, 0.12);
    const tf = clamp(from.distanceTo(target) / 6, 0.12, 0.45);
    const vel = target.sub(from).divideScalar(tf).addScaledVector(UP, 0.5 * G * tf);
    vel.addScaledVector(J.u, -0.6);
    freeBall(from, vel);
    S.events.push({ t: S.clock, type: 'throw' });
  }
  function freeBall(from, vel) {
    const spin = V().crossVectors(S.J.u, UP).multiplyScalar(-8);
    S.shot = ctx.spawnBall(from, vel, spin);
    S.bs = 'free';
    held.mesh.visible = held.visible = false;
  }

  // ---------------------------------------------------------------- body frame helpers
  const F = V(), Rt = V(), _v1 = V(), _v2 = V(), _v3 = V();
  function frame(yaw) { F.set(Math.sin(yaw), 0, Math.cos(yaw)); Rt.crossVectors(F, UP); }
  const rootPos = (out) => out.set(player.pos.x, S.y, player.pos.z);
  const body = (out, f, u, r) => rootPos(out).addScaledVector(F, f).addScaledVector(Rt, r).addScaledVector(UP, u * player.hs);
  const ik = { r: { t: V(), p: V(), w: 0 }, l: { t: V(), p: V(), w: 0 } };
  function twoHands(B, out) {     // both hands on the sides of the ball
    ik.r.t.copy(B).addScaledVector(Rt, 0.135).addScaledVector(F, -0.03);
    ik.l.t.copy(B).addScaledVector(Rt, -0.135).addScaledVector(F, -0.03);
    ik.r.p.copy(Rt).multiplyScalar(0.8).addScaledVector(UP, -0.5).addScaledVector(F, out);
    ik.l.p.copy(Rt).multiplyScalar(-0.8).addScaledVector(UP, -0.5).addScaledVector(F, out);
  }
  function oneHand(B) {           // right hand behind the ball, away from the shoulder
    const sh = player.char.bones.RightArm.getWorldPosition(_v3);
    ik.r.t.copy(B).add(_v2.copy(B).sub(sh).normalize().multiplyScalar(0.11));
    ik.r.p.copy(Rt).multiplyScalar(0.9).addScaledVector(UP, -0.3);
  }

  // ---------------------------------------------------------------- per frame: the player
  function update(dt) {
    const ch = player.char;
    if (!ch) return;
    S.clock += dt;
    if (S.phase === 'replay') return updateReplay(dt);
    const hs = player.hs;
    let ikOn = false;

    if (S.phase === 'pick' || S.phase === 'run') {
      // ---- run-up: joystick, camera-relative (up = toward the hoop)
      const inp = S.phase === 'run' ? stickInput() : { x: 0, y: 0 };
      const fwd = cam.fwd, right = _v1.crossVectors(fwd, UP);
      const want = _v2.copy(fwd).multiplyScalar(-inp.y).addScaledVector(right, inp.x).multiplyScalar(VMAX);
      S.vel.lerp(want, 1 - Math.exp(-7 * dt));
      player.pos.addScaledVector(S.vel, dt);
      player.pos.x = clamp(player.pos.x, -7.3, 7.3);
      player.pos.z = clamp(player.pos.z, -0.15, 13);
      const sp = S.vel.length();
      if (sp > 0.5) S.yaw = lerpAngle(S.yaw, Math.atan2(S.vel.x, S.vel.z), 1 - Math.exp(-12 * dt));
      else S.yaw = lerpAngle(S.yaw, Math.atan2(-player.pos.x, -player.pos.z), 1 - Math.exp(-5 * dt));
      S.runW = clamp(sp / 4, 0, 1);
      ch.actions.run.timeScale = 0.75 + 0.45 * sp / VMAX;
      S.dW = Math.max(0, S.dW - dt * 3);
      S.y = 0;
      frame(S.yaw);
      // ---- ball: dribble while running, hold at the chest when standing
      S.holdW += ((sp > 0.7 ? 0 : 1) - S.holdW) * (1 - Math.exp(-7 * dt));
      const was = S.dribT % 1;
      S.dribT += dt * (1.7 + sp * 0.12);
      const ph = S.dribT % 1;
      if (was < 0.5 && ph >= 0.5 && S.holdW < 0.5) sfx.bounce(0.3);
      const top = 0.9 * hs;
      const dy = top - (top - BALL_R) * (1 - (2 * ph - 1) ** 2);
      const drib = body(_v1, 0.32 + sp * 0.04, 0, 0.3).setY(dy);
      const chest = body(_v2, 0.34, 1.18 + Math.sin(S.clock * 4) * 0.02, 0);
      held.pos.lerpVectors(drib, chest, S.holdW);
      twoHands(held.pos, -0.2);
      const handTop = _v3.copy(held.pos).addScaledVector(Rt, 0.04).setY(Math.max(held.pos.y + BALL_R + 0.03, 0.78 * hs));
      ik.r.t.lerp(handTop, 1 - S.holdW);
      ik.r.w = 1; ik.l.w = S.holdW;
      ikOn = true;
      ring.material.opacity = 0.22 + 0.12 * Math.sin(S.clock * 5) + (inSweet() ? 0.3 : 0);
    } else if (S.phase === 'jump') {
      ikOn = updateJump(dt);
    } else {
      // after the dunk: stand, then face the camera for the judges
      S.dW = Math.max(0, S.dW - dt * 2.5);
      S.runW = 0; S.y = 0;
      if (S.phase === 'judges' || S.phase === 'over') S.yaw = lerpAngle(S.yaw, Math.atan2(cam.pos.x - player.pos.x, cam.pos.z - player.pos.z), 1 - Math.exp(-4 * dt));
      frame(S.yaw);
      ik.r.w = ik.l.w = 0;
    }
    updateBall(dt);
    updateRim(dt);

    // ---- pose: idle/run blended with the dunk mocap, then arm reach (IK)
    const anim = S.J?.anim;
    const hips = anim && S.dW > 0 ? Math.min(0, hipsAt(anim, S.T)) * S.dW : 0;
    player.root.position.set(player.pos.x, S.y + hips, player.pos.z);
    player.root.rotation.y = S.yaw;
    player.yaw = S.yaw; player.jump = S.y;
    const rest = 1 - S.dW;
    ch.actions.run.setEffectiveWeight(S.runW * rest);
    ch.actions.idle.setEffectiveWeight((1 - S.runW) * rest);
    for (const k in ch.dunkAnims) {
      const m = ch.dunkAnims[k];
      const on = anim === m;
      m.action.setEffectiveWeight(on ? S.dW : 0);
      if (on) m.action.time = clamp(S.T, 0, m.clip.duration - 0.001);
    }
    ch.mixer.update(dt);
    player.root.updateMatrixWorld(true);
    if (ikOn) {
      armIK('r', ik.r.t, ik.r.p, ik.r.w);
      armIK('l', ik.l.t, ik.l.p, ik.l.w);
    }
    held.mesh.position.copy(held.pos);
    held.mesh.rotation.y = S.yaw;
    record();

    if (S.phase === 'after') {
      S.afterT += dt;
      const ballDone = !S.shot || S.shot.made || S.shot.resolved || S.afterT > 3;
      if (ballDone && S.made && S.afterT > 1.0) startReplay();
      else if (ballDone && !S.made && S.afterT > 1.3) showJudges();
    }
  }
  const inSweet = () => { const d = Math.hypot(player.pos.x, player.pos.z); return d >= SWEET_IN && d <= SWEET_OUT && player.pos.z > -0.1; };

  function updateJump(dt) {
    const J = S.J, A = J.anim, K = A.keys, hs = player.hs;
    J.tau += dt;
    const tau = J.tau;
    if (!J.released && tau >= T_FORCE) doRelease();
    const T0 = Math.max(0, K.takeoff - 0.32);
    S.dW = Math.min(1, S.dW + dt / 0.1);
    S.runW = Math.max(0, S.runW - dt * 5);
    let spinYaw = 0;

    switch (J.sub) {
      case 'gather': {
        const k = Math.min(1, tau / TG);
        player.pos.lerpVectors(J.from, J.P0, k);
        S.y = 0;
        S.T = lerp(T0, K.takeoff, k);
        J.baseYaw = lerpAngle(J.baseYaw, J.yawHoop, 1 - Math.exp(-20 * dt));
        if (tau >= TG) { J.sub = 'air'; sfx.squeak(); S.events.push({ t: S.clock, type: 'takeoff' }); }
        break;
      }
      case 'air': {              // flying: up to the rim, and back down if there's no slam
        const s = (tau - TG) / (TA - TG);
        player.pos.lerpVectors(J.P0, J.PA, Math.min(1, s));
        if (s > 1) player.pos.addScaledVector(J.u, -(s - 1) * 0.5);
        S.y = Math.max(0, J.YA * (1 - (s - 1) ** 2));
        S.T = s <= 1 ? lerp(K.takeoff, K.peak, s) : lerp(K.peak, K.land, Math.min(1, s - 1));
        if (S.dunk.spin) spinYaw = Math.PI * 2 * S.dunk.spin * ease(clamp(s / 0.92, 0, 1));
        J.baseYaw = lerpAngle(J.baseYaw, J.yawHoop, 1 - Math.exp(-20 * dt));
        if (s >= 2) land();
        break;
      }
      case 'slam': {
        J.st += dt;
        const k = Math.min(1, J.st / SLAM_T);
        if (J.cls === 'green') {
          const hang = _v1.copy(J.PA);
          player.pos.lerpVectors(J.slamRoot, hang, ease(k));
          S.y = lerp(J.slamY, J.YH, ease(k));
        }
        S.T = K.peak;
        if (k >= 1) slamDone();
        break;
      }
      case 'hang': {             // hanging on the rim
        J.ht += dt;
        const sw = Math.sin(J.ht * 7) * 0.07 * Math.exp(-J.ht * 2.2);
        player.pos.copy(J.PA).addScaledVector(J.u, -sw);
        S.y = J.YH + Math.sin(J.ht * 9) * 0.015 * Math.exp(-J.ht * 3);
        S.T = K.peak + Math.min(0.06, J.ht * 0.1);
        if (J.ht >= (S.dunk.hang || 0.5)) startFall();
        break;
      }
      case 'fall': {
        J.ft += dt;
        S.y = Math.max(0, J.fy0 - 0.5 * G * J.ft * J.ft);
        player.pos.copy(J.fpos).addScaledVector(J.u, -J.ft * 0.7);
        S.T = lerp(K.peak, K.land, clamp(1 - S.y / Math.max(J.fy0, 0.01), 0, 1));
        if (S.y <= 0) land();
        break;
      }
      case 'land': {
        J.lt += dt;
        S.y = 0;
        S.T = Math.min(K.land + J.lt, A.clip.duration - 0.01);
        if (J.lt > 0.45) S.dW = Math.max(0, 1 - (J.lt - 0.45) / 0.35);
        if (J.lt > 0.95) { S.phase = 'after'; S.afterT = 0; }
        break;
      }
    }
    S.yaw = J.baseYaw + spinYaw;
    frame(S.yaw);

    // ---- where the ball and hands go
    if (!J.released) {
      const B0 = rootPos(_v1).addScaledVector(F, J.bf[0]).addScaledVector(Rt, J.bf[1]).setY(S.y + J.bf[2]);
      const s = clamp(tau / (TA * 0.85), 0, 1);
      const st = S.dunk.style;
      let B;
      if (st === 'windmill') {
        const sh = player.char.bones.RightArm.getWorldPosition(_v3);
        const phi = THREE.MathUtils.degToRad(lerp(-60, -315, ease(clamp(tau / (TA * 0.95), 0, 1))));
        const R = 0.6 * hs;
        B = _v2.copy(sh).addScaledVector(Rt, 0.08).addScaledVector(F, Math.cos(phi) * R).addScaledVector(UP, Math.sin(phi) * R);
        B.lerpVectors(B0, B, Math.min(1, tau / 0.14));
      } else if (st === 'tomahawk') {
        B = body(_v2, -0.2, 2.12, 0.16);
        B.lerpVectors(B0, B, ease(Math.min(1, tau / (TA * 0.75))));
      } else {
        B = body(_v2, 0.3, 2.28, 0);
        B.lerpVectors(B0, B, ease(s));
      }
      held.pos.copy(B);
      if (S.dunk.hands === 2) { twoHands(B, 0.3); ik.r.w = ik.l.w = 1; }
      else {
        oneHand(B); ik.r.w = 1;
        ik.l.t.copy(HOOP).addScaledVector(J.u, -0.3).addScaledVector(Rt, -0.12).addScaledVector(UP, 0.05);
        ik.l.p.copy(Rt).multiplyScalar(-0.8).addScaledVector(UP, -0.4);
        ik.l.w = ease(clamp((tau - 0.15) / 0.35, 0, 1)) * 0.9;
      }
      return true;
    }
    if (J.sub === 'slam') {
      const k = ease(Math.min(1, J.st / SLAM_T));
      held.pos.lerpVectors(J.slamFrom, J.slamTo, k);
      if (S.dunk.hands === 2) twoHands(held.pos, 0.4);
      else { oneHand(held.pos); ik.l.w *= 0.9; }
      ik.r.w = 1;
      return true;
    }
    if (J.sub === 'hang') {
      const front = _v1.copy(HOOP).addScaledVector(J.u, -RIM_R * 0.9).addScaledVector(UP, 0.03);
      ik.r.t.copy(front).addScaledVector(Rt, 0.12);
      ik.l.t.copy(front).addScaledVector(Rt, -0.12);
      ik.r.p.copy(Rt).multiplyScalar(0.7).addScaledVector(F, 0.5);
      ik.l.p.copy(Rt).multiplyScalar(-0.7).addScaledVector(F, 0.5);
      ik.r.w = ik.l.w = 1;
      return true;
    }
    // let go: the arms ease back to the mocap
    const since = J.sub === 'fall' ? J.ft : J.sub === 'land' ? 1 : tau - J.tRel;
    const w = Math.max(0, 1 - since / 0.3);
    ik.r.w = Math.min(ik.r.w, w); ik.l.w = Math.min(ik.l.w, w);
    return w > 0;
  }

  function slamDone() {
    const J = S.J;
    S.events.push({ t: S.clock, type: 'slam', big: J.cls === 'green' });
    S.slamClock = S.clock;
    if (J.cls === 'green') {
      const from = HOOP.clone().addScaledVector(UP, 0.15).addScaledVector(J.u, -0.02);
      freeBall(from, V().set(0, -6.5, 0).addScaledVector(J.u, 0.25));
      sfx.slam(1);
      S.flexV += 2.6;
      S.shake = 0.35;
      J.sub = 'hang'; J.ht = 0;
    } else {
      sfx.rim(1);
      S.flexV += 1.2;
      S.shake = 0.15;
      S.bs = 'rattle';
      S.rat = { t: 0, from: held.pos.clone() };
      startFall();
    }
  }
  function startFall() {
    const J = S.J;
    J.sub = 'fall'; J.ft = 0; J.fy0 = S.y; J.fpos = player.pos.clone();
  }
  function land() {
    const J = S.J;
    J.sub = 'land'; J.lt = 0; S.y = 0;
    sfx.land();
    S.events.push({ t: S.clock, type: 'land' });
    S.landClock = S.clock;
  }

  // ---------------------------------------------------------------- the ball after the slam
  function updateBall(dt) {
    if (S.bs === 'rattle') {             // ugly dunk: off the back rim, up, and down through the hoop
      const r = S.rat;
      r.t += dt;
      const k = Math.min(1, r.t / 0.6);
      held.pos.lerpVectors(r.from, _v1.copy(HOOP).addScaledVector(UP, 0.15), k);
      held.pos.y += 0.5 * 4 * k * (1 - k);
      if (k >= 1) freeBall(held.pos.clone(), V().set(0, -3, 0));
    }
    const sh = S.shot;
    if (!sh) return;
    if (sh.made && !S.celebrated) celebrate();
    else if (sh.resolved && !sh.made && !S.missShown && !S.made) {
      S.missShown = true;
      ctx.showMsg(S.J.early ? 'Too early! Clank!' : 'Too late! Clank!', true);
      sfx.aww();
      arena.setBoard({ msg: 'OOPS!' });
    }
  }
  function celebrate() {
    const big = S.J.cls === 'green';
    S.celebrated = S.made = true;
    S.events.push({ t: S.clock, type: 'swish', big });
    ctx.getNet().swish(big ? 1.3 : 0.8, S.shot.body.linvel());
    arena.wild(big ? 5.5 : 3);
    sfx.crowdRoar(big ? 5.5 : 3.5, big ? 0.85 : 0.55);
    sfx.jingle(true);
    ctx.pad.rumble(true);
    ctx.fxBurst(HOOP, big ? 50 : 20);
    ctx.showMsg(big ? (S.J.perfect ? `PERFECT ${S.dunk.name.toUpperCase()}!` : `${S.dunk.name}! ${S.dunk.emoji}`) : 'Ugly… but it counts!', !big);
    arena.setBoard({ msg: big ? 'SLAM!' : 'IT COUNTS!' });
  }

  // rim bends down on a slam and springs back
  function updateRim(dt) {
    const target = S.J && S.J.sub === 'hang' ? 0.09 : 0;
    S.flexV += (-260 * (S.flex - target) - 9 * S.flexV) * dt;
    S.flex += S.flexV * dt;
    hoopFx.pivot.rotation.x = S.flex;
    S.shake = Math.max(0, S.shake - dt);
  }

  // ---------------------------------------------------------------- replay: record, then play back in slow motion
  function record() {
    if (!S.recOn) return;
    const q = new Float32Array(S.bones.length * 4);
    S.bones.forEach((b, i) => b.quaternion.toArray(q, i * 4));
    const sm = S.shot && !S.shot.gone ? S.shot.mesh : null;
    S.rec.push({
      t: S.clock, p: player.root.position.clone(), yaw: S.yaw, q, flex: S.flex,
      hv: held.mesh.visible, hp: held.mesh.position.clone(),
      bv: !!sm, bp: sm ? sm.position.clone() : null, bq: sm ? sm.quaternion.clone() : null,
    });
    if (S.phase === 'pick' || S.phase === 'run') while (S.rec.length && S.rec[0].t < S.clock - REPLAY_PRE) S.rec.shift();
    if (S.landClock && S.clock > S.landClock + REPLAY_POST && S.phase !== 'jump') S.recOn = false;
  }

  function startReplay() {
    S.phase = 'replay';
    S.recOn = false;
    ctx.clearShots();
    S.shot = null;
    const rec = S.rec;
    if (rec.length < 2) return showJudges();
    S.rp = { t: rec[0].t, prev: rec[0].t, end: rec[rec.length - 1].t, i: 0, cam: S.replayN++ % 3, slamT: S.slamClock || rec[0].t };
    const u = S.J.u;
    S.rp.u = u.clone();
    S.rp.side = Math.random() < 0.5 ? -1 : 1;
    S.rp.a0 = Math.atan2(-u.x, -u.z) + S.rp.side * Math.PI * 0.45;
    el.replay.hidden = false;
    ui.hud.hidden = true;
    ui.tmeter.className = ''; S.meterHide = 0;
    ui.msg.className = '';
    arena.wild(2);
    sfx.crowdRoar(6, 0.35);
  }
  function updateReplay(dt) {
    const rp = S.rp, rec = S.rec;
    const sp = Math.abs(rp.t - rp.slamT) < 0.3 ? 0.22 : 0.5;
    rp.prev = rp.t;
    rp.t += dt * sp;
    game.netScale = sp;
    arena.cheer(1);
    for (const e of S.events) {
      if (e.t > rp.prev && e.t <= rp.t) {
        if (e.type === 'slam') { sfx.slam(0.55); S.shake = 0.3; }
        else if (e.type === 'swish') ctx.getNet().swish(e.big ? 1.3 : 0.8, new THREE.Vector3(0, -1, 0));
        else if (e.type === 'land') sfx.land();
      }
    }
    if (rp.t >= rp.end) return endReplay();
    while (rp.i < rec.length - 2 && rec[rp.i + 1].t <= rp.t) rp.i++;
    const A = rec[rp.i], B = rec[rp.i + 1];
    const k = clamp((rp.t - A.t) / Math.max(1e-4, B.t - A.t), 0, 1);
    player.root.position.lerpVectors(A.p, B.p, k);
    player.root.rotation.y = lerpAngle(A.yaw, B.yaw, k);
    S.bones.forEach((b, i) => {
      THREE.Quaternion.slerpFlat(_qa, 0, A.q, i * 4, B.q, i * 4, k);
      b.quaternion.fromArray(_qa);
    });
    held.mesh.visible = A.hv;
    held.mesh.position.lerpVectors(A.hp, B.hp, k);
    rball.visible = A.bv && B.bv;
    if (rball.visible) { rball.position.lerpVectors(A.bp, B.bp, k); rball.quaternion.slerpQuaternions(A.bq, B.bq, k); }
    hoopFx.pivot.rotation.x = lerp(A.flex, B.flex, k);
    S.shake = Math.max(0, S.shake - dt);
  }
  const _qa = [0, 0, 0, 1];
  function endReplay() {
    if (S.phase !== 'replay') return;
    el.replay.hidden = true;
    rball.visible = false;
    held.mesh.visible = held.visible = false;
    game.netScale = 1;
    hoopFx.pivot.rotation.x = S.flex = S.flexV = 0;
    const last = S.rec[S.rec.length - 1];
    if (last) { player.pos.set(last.p.x, 0, last.p.z); S.yaw = last.yaw; }
    ui.hud.hidden = false;
    showJudges();
  }
  el.skip.addEventListener('click', () => { sfx.click(); endReplay(); });

  // ---------------------------------------------------------------- the five judges
  function scoreDunk() {
    const J = S.J;
    if (!J || !S.made) return { made: false, cards: [0, 0, 0, 0, 0], total: 0 };
    const off = Math.max(0, Math.abs(J.dPress - SWEET) - (SWEET_OUT - SWEET_IN) / 2);
    const takeoff = clamp(1 - off / 1.3, 0, 1);
    const stars = S.dunk.stars;
    let cards;
    if (J.cls !== 'green') cards = [0, 0, 0, 0, 0].map(() => (Math.random() < 0.6 ? 6 : 7));
    else {
      const q = clamp(0.42 * J.timing + 0.3 * takeoff + 0.28 * (stars - 1) / 2, 0, 1);
      cards = [0, 0, 0, 0, 0].map(() => {
        if (q >= 0.93) return Math.random() < 0.88 ? 10 : 9;
        return clamp(Math.round(6 + 4 * q + rand(-0.7, 0.7)), 6, 10);
      });
    }
    return { made: true, cards, total: cards.reduce((a, b) => a + b, 0), takeoff, timing: J.cls === 'green' ? (J.perfect ? 'PERFECT' : 'Good') : 'Ugly' };
  }
  function showJudges() {
    S.phase = 'judges';
    S.judgeT = 0;
    const r = scoreDunk();
    r.name = S.dunk.name;
    S.results[S.attempt] = r;
    S.total += r.total;
    el.jTitle.textContent = r.made ? `${S.dunk.emoji} ${S.dunk.name}` : '❌ No dunk!';
    el.cards.innerHTML = '';
    r.cards.forEach((v, i) => {
      const c = document.createElement('div');
      c.className = 'jcard' + (v === 10 ? ' ten' : '') + (r.made ? '' : ' x');
      c.style.animationDelay = 0.25 + i * 0.3 + 's';
      c.innerHTML = `<small>Judge ${i + 1}</small><b>${r.made ? v : '✖'}</b>`;
      el.cards.appendChild(c);
      setTimeout(() => { if (S.phase === 'judges') sfx.click(); }, (0.25 + i * 0.3) * 1000);
    });
    el.jInfo.textContent = r.made
      ? `Timing: ${r.timing} · Take-off: ${r.takeoff > 0.95 ? 'perfect spot' : r.takeoff > 0.5 ? 'close' : 'too far'} · ${'⭐'.repeat(S.dunk.stars)}`
      : 'Missed dunks score 0. Let go in the green!';
    el.jTotal.textContent = '';
    el.jTotal.className = '';
    el.judges.hidden = false;
    ui.score.textContent = S.total;
    markChips();
    arena.setBoard({ time: String(S.round), score: String(S.total) });
    setTimeout(() => {
      if (S.phase !== 'judges') return;
      el.jTotal.textContent = r.made ? (r.total === 50 ? 'PERFECT 50! 🔥' : `${r.total} points`) : '0 points';
      el.jTotal.className = 'show' + (r.total === 50 ? ' fifty' : '');
      if (r.total === 50) { sfx.say('flawless_victory'); arena.wild(4); sfx.crowdRoar(4, 0.7); }
      else if (r.total >= 45) { arena.cheer(2); sfx.cheer(true); }
      if (r.made) arena.setBoard({ msg: r.total === 50 ? '50!' : `${r.total} PTS` });
    }, (0.25 + 5 * 0.3 + 0.2) * 1000);
  }
  function nextAttempt() {
    if (S.phase !== 'judges') return;
    sfx.click();
    el.judges.hidden = true;
    S.attempt++;
    beginAttempt();
  }
  el.jGo.addEventListener('click', nextAttempt);

  function roundOver() {
    S.phase = 'over';
    el.joy.hidden = true;
    ring.visible = false;
    held.mesh.visible = held.visible = false;
    ui.hud.hidden = true;
    const key = 'hoops.dunkbest.' + game.level;
    const best = +localStorage.getItem(key) || 0;
    const isBest = S.total > best;
    if (isBest) localStorage.setItem(key, S.total);
    const max = ATTEMPTS * 50;
    ctx.showOver({
      title: `Round ${S.round} done!`,
      final: `${S.total} / ${max}`,
      rank: S.total >= 140 ? '👑 DUNK KING!' : S.total >= 120 ? '🔥 HIGH FLYER!' : S.total >= 90 ? '💪 SLAM MASTER!' : '🏀 Keep jamming!',
      best: isBest ? '🎉 New best round!' : `🏅 Best round (${ctx.levelName()}): ${best} / ${max}`,
      again: '🔁 Next round',
      win: isBest || S.total >= 120,
      isBest,
    });
    arena.setBoard({ msg: `${S.total} PTS` });
  }

  function stop() {
    S.on = false; S.phase = 'off';
    for (const e of [el.pick, el.judges, el.replay, el.joy]) e.hidden = true;
    joyReset();
    ring.visible = false;
    rball.visible = false;
    ctx.setRacksVisible(true);
    el.lbl.textContent = 'TIME';
    ui.shoot.textContent = 'SHOOT';
    game.netScale = 1;
    hoopFx.pivot.rotation.x = S.flex = S.flexV = 0;
    ui.tmeter.className = ''; S.meterHide = 0;
    held.mesh.visible = held.visible = false;
    const ch = player.char;
    if (ch?.dunkAnims) for (const k in ch.dunkAnims) ch.dunkAnims[k].action.setEffectiveWeight(0);
    S.dW = 0;
    arena.setBoard({ labels: ['TIME', 'SCORE'] });
  }

  // ---------------------------------------------------------------- camera
  const cam = { pos: V(), look: V(), fwd: V(0, 0, -1), side: 0.85 };
  function camGoal(p, l) {
    const ph = S.phase;
    const pp = player.pos;
    if (ph === 'judges' || ph === 'over') {        // in front of the player, who stands in the top half (judges' cards below)
      const away = _v1.set(pp.x * 0.3, 0, pp.z + 4).sub(pp).setY(0).normalize();
      p.copy(pp).addScaledVector(away, 4.6).setY(1.45);
      l.copy(pp).setY(0.45);
      return;
    }
    const u = _v1.set(-pp.x, 0, -pp.z);
    const d = u.length();
    if (d > 1.2 && ph !== 'jump') cam.fwd.lerp(u.normalize(), 0.08).normalize();
    const f = cam.fwd, r = _v2.crossVectors(f, UP);
    const y = S.y;
    cam.side += ((ph === 'jump' ? 2.3 : 0.85) - cam.side) * 0.05;   // swing out to the side for the dunk
    p.copy(pp).addScaledVector(f, ph === 'jump' ? -4.0 : -4.4).addScaledVector(r, cam.side).setY(2.5 + y * 0.35);
    l.copy(pp).addScaledVector(f, Math.min(d, 2.5)).setY(1.8 + y * 0.6);
    if (ph === 'jump') l.lerp(_v3.copy(HOOP).setY(RIM_Y - 0.3), 0.55);
  }
  const _cp = V(), _cl = V();
  function snapCamera() {
    const u = V().set(-player.pos.x, 0, -player.pos.z).normalize();
    cam.fwd.copy(u);
    camGoal(cam.pos, cam.look);
  }
  function updateCamera(dt) {
    if (S.phase === 'replay') { replayCam(); return true; }
    camGoal(_cp, _cl);
    const k = 1 - Math.exp(-(S.phase === 'jump' ? 5 : 3.5) * dt);
    cam.pos.lerp(_cp, k); cam.look.lerp(_cl, k);
    camera.position.copy(cam.pos);
    if (S.shake > 0) camera.position.add(_v1.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(S.shake * 0.12));
    camera.lookAt(cam.look);
    return true;
  }
  function replayCam() {
    const rp = S.rp, p = player.root.position;
    const k = clamp((rp.t - S.rec[0].t) / Math.max(0.1, rp.end - S.rec[0].t), 0, 1);
    const u = rp.u, sd = _v2.crossVectors(u, UP).multiplyScalar(rp.side);
    if (rp.cam === 0) {                       // swinging around the player
      const a = rp.a0 - rp.side * k * 2.4;
      camera.position.set(p.x + Math.sin(a) * 3.4, 1.4 + p.y * 0.75 + Math.sin(k * Math.PI) * 0.4, p.z + Math.cos(a) * 3.4);
      camera.lookAt(_v1.set(p.x, p.y + 1.3, p.z));
    } else if (rp.cam === 1) {                // low on the floor beside the lane, looking up at the rim
      camera.position.copy(HOOP).setY(0.4).addScaledVector(u, -2.7).addScaledVector(sd, 2.3);
      camera.lookAt(_v1.copy(HOOP).addScaledVector(u, -0.7).setY(Math.max(2.2, p.y + 1.5)).lerp(_v3.set(p.x, p.y + 1.3, p.z), 0.35));
    } else {                                  // from behind the backboard, through the glass
      camera.position.set(0.55, 3.75, -2.6);
      camera.lookAt(_v1.set(p.x * 0.6, Math.max(2.0, p.y + 1.4), p.z * 0.7 + 0.3));
    }
    if (S.shake > 0) camera.position.add(_v1.set(rand(-1, 1), rand(-1, 1), 0).multiplyScalar(S.shake * 0.08));
    cam.pos.copy(camera.position);
  }

  // ---------------------------------------------------------------- timing meter (follows the player)
  const _proj = V();
  function updateMeter() {
    const J = S.J;
    const on = (S.phase === 'jump' && J && !J.released) || performance.now() < S.meterHide;
    if (!on) { if (ui.tmeter.className) ui.tmeter.className = ''; return; }
    if (J && !J.released) S.meterFill = Math.min(1, J.tau / T_FULL);
    ui.tFill.style.height = S.meterFill * 100 + '%';
    const r = _v1.crossVectors(cam.fwd, UP);
    _proj.copy(player.pos).addScaledVector(r, 0.75).setY(1.6 + S.y).project(camera);
    const x = (_proj.x * 0.5 + 0.5) * innerWidth, y = (-_proj.y * 0.5 + 0.5) * innerHeight;
    ui.tmeter.style.transform = `translate(${Math.round(x)}px, ${Math.round(y - 80)}px)`;
  }

  return {
    DUNKS,
    start, stop, press, release, update, updateMeter,
    camera: updateCamera,
    active: () => S.on,
    phase: () => S.phase,
    setStick(x, y) { S.stick.x = x; S.stick.y = y; },
    skipReplay: () => { if (S.phase === 'replay') { sfx.click(); endReplay(); } },
    nextAttempt,
    state: S,
  };
}
