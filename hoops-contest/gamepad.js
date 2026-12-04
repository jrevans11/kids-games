// Optional controller support (Gamepad API, "standard" mapping: PS4 / PS5 / Xbox pads in Safari).
// This is an EXTRA input. Touch and keyboard never depend on it: with no controller connected,
// update() does one cheap check per second and nothing else.
//
// Standard-mapping buttons used (PS4 names): 0 = X, 1 = Circle, 9 = Options, 12-15 = D-pad.
// Left stick = axes 0 (left/right) and 1 (up/down).

const DEAD = 0.25;      // stick dead zone: ignore anything smaller so the stick never drifts
const NAV = 0.55;       // how far the stick must be pushed to count as "move the highlight"
const FIRST = 0.4;      // seconds before a held direction starts repeating
const AGAIN = 0.14;     // seconds between repeats after that
const B = { X: 0, O: 1, OPTIONS: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

// What each screen can focus, as rows of elements (up/down = rows, left/right = inside a row).
const $ = (id) => document.getElementById(id);
const all = (sel) => [...document.querySelectorAll(sel)];
const ROWS = {
  menu: () => [[$('play3'), $('playDunk')], all('#level button')],
  select: () => [[$('pickP')], [$('backP')]],          // left/right change the player instead
  money: () => [all('#spots .spot'), [$('moneyGo')]],
  over: () => [[$('again'), $('changeP'), $('toMenu')]],
  pause: () => [[$('resume'), $('quit')]],
  dunkpick: () => { const d = all('#dunkList .dk'); return [d.slice(0, 3), d.slice(3)]; },
  judges: () => [[$('judgesGo')]],
  replay: () => [[$('skipReplay')]],
};
const START = { money: [0, 2] };                        // start on "Top of the key"
const KEYS = {
  menu: 'D-pad / stick: move   ✕: choose',
  select: '◀ ▶: change player   ✕: pick   ○: back',
  money: '◀ ▶: choose rack   ✕: select   ○: back',
  over: 'D-pad / stick: move   ✕: choose   ○: menu',
  pause: 'D-pad / stick: move   ✕: choose   ○ or OPTIONS: resume',
  dunkpick: 'D-pad / stick: pick a dunk   ✕: go!',
  judges: '✕: next dunk',
  replay: '✕ or ○: skip replay',
};

// hooks (all supplied by main.js):
//   screen() -> 'menu' | 'select' | 'money' | 'over' | 'pause' | 'play' | null
//   shootDown() -> true if the shot meter started   shootUp()   pause()   back(screen)   stick(x, y) left stick in play
//   tick() menu move sound   touch() unlock audio on a tap   soundOn() -> bool   onActive(bool)
export function setupGamepad(h) {
  const body = document.body, keys = $('padKeys'), toast = $('padToast');
  let off = typeof navigator.getGamepads !== 'function';
  let padIdx = -1, padRef = null, prev = [], lastScan = -1e9, lastT = 0, errors = 0;
  let active = false;            // true while the controller is the thing being used
  let screen = null, fr = 0, fc = 0;
  let holding = false;           // the controller is holding the shot meter
  let dirKey = 0, dirT = 0, waitNeutral = false;

  const say = (text) => {
    if (!toast) return;
    toast.textContent = text;
    toast.classList.remove('show'); void toast.offsetWidth; toast.classList.add('show');
  };

  // ---- rows / highlight
  function rows() {
    const f = ROWS[screen];
    if (!f) return [];
    return f().map((r) => r.filter((el) => el && !el.disabled)).filter((r) => r.length);
  }
  function clampFocus(rs) {
    fr = Math.max(0, Math.min(fr, rs.length - 1));
    fc = Math.max(0, Math.min(fc, rs[fr].length - 1));
  }
  function applySel() {
    for (const el of all('.pad-sel')) el.classList.remove('pad-sel');
    if (!active) return;
    const rs = rows();
    if (!rs.length) return;
    clampFocus(rs);
    rs[fr][fc].classList.add('pad-sel');
  }
  function updateKeys() {
    body.dataset.screen = screen || '';
    if (keys) keys.textContent = active ? KEYS[screen] || '' : '';
  }
  function setActive(on) {
    if (on === active) return;
    active = on;
    body.classList.toggle('pad-on', on);
    applySel(); updateKeys();
    h.onActive?.(on);
  }
  function setScreen(s) {
    screen = s;
    [fr, fc] = START[s] || [0, 0];
    waitNeutral = true;          // a direction held across a screen change doesn't fire on the new one
    applySel(); updateKeys();
  }

  // ---- menu actions
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  function move(dx, dy) {
    if (screen === 'select' && dx) { click($(dx < 0 ? 'prevP' : 'nextP')); return; }
    const rs = rows();
    if (!rs.length) return;
    clampFocus(rs);
    const r0 = fr, c0 = fc;
    if (dy) { fr = Math.max(0, Math.min(fr + dy, rs.length - 1)); fc = Math.min(fc, rs[fr].length - 1); }
    else fc = Math.max(0, Math.min(fc + dx, rs[fr].length - 1));
    if (fr !== r0 || fc !== c0) { applySel(); h.tick?.(); }
  }
  function confirm() {
    const rs = rows();
    if (!rs.length) return;
    clampFocus(rs);
    click(rs[fr][fc]);
    if (screen === 'money' && fr === 0 && rows()[1]) { fr = 1; fc = 0; applySel(); }   // rack picked: jump to "Let's go"
  }

  // ---- controller found / lost
  function lost() {
    padIdx = -1; padRef = null; prev.length = 0; dirKey = 0;
    h.stick?.(0, 0);
    if (holding) { holding = false; h.shootUp?.(); }     // never leave a shot hanging
    setActive(false);                                    // touch buttons come back
    say('🎮 Controller off — touch controls are back');
  }
  function find() {
    const list = navigator.getGamepads();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      // "standard" is what Safari reports for a PS4 pad; 16+ buttons is the same layout
      if (p && p.connected && (p.mapping === 'standard' || p.buttons.length >= 16)) return p;
    }
    return null;
  }
  const pressed = (p, i) => !!p.buttons[i] && p.buttons[i].pressed;

  function poll(t) {
    if (padIdx < 0 && t - lastScan < 1) return;          // nothing connected: look again once a second
    lastScan = t;
    const p = find();
    if (!p) { if (padIdx >= 0) lost(); return; }
    padRef = p;
    const dt = Math.min(0.1, t - lastT); lastT = t;

    if (p.index !== padIdx) {                            // just appeared (or switched pad)
      padIdx = p.index;
      for (let i = 0; i < p.buttons.length; i++) prev[i] = pressed(p, i);
      setActive(true);
      say('🎮 Controller connected' + (h.soundOn?.() === false ? ' — tap the screen once for sound' : ''));
    }
    const s = h.screen();
    if (s !== screen) setScreen(s);

    // buttons (edges only)
    const xNow = pressed(p, B.X), oNow = pressed(p, B.O), opNow = pressed(p, B.OPTIONS);
    const xDown = xNow && !prev[B.X], oDown = oNow && !prev[B.O], opDown = opNow && !prev[B.OPTIONS];
    prev[B.X] = xNow; prev[B.O] = oNow; prev[B.OPTIONS] = opNow;

    // direction: D-pad, else left stick (with dead zone)
    let dx = (pressed(p, B.RIGHT) ? 1 : 0) - (pressed(p, B.LEFT) ? 1 : 0);
    let dy = (pressed(p, B.DOWN) ? 1 : 0) - (pressed(p, B.UP) ? 1 : 0);
    if (!dx && !dy) {
      let x = p.axes[0] || 0, y = p.axes[1] || 0;
      if (Math.hypot(x, y) < DEAD) x = y = 0;
      if (Math.abs(x) >= Math.abs(y) && Math.abs(x) > NAV) dx = x > 0 ? 1 : -1;
      else if (Math.abs(y) > NAV) dy = y > 0 ? 1 : -1;
    }

    // letting go of X always ends a shot the controller started, whatever screen we're on
    if (holding && !xNow) { holding = false; h.shootUp?.(); }

    if (screen === 'play') {
      let sx = p.axes[0] || 0, sy = p.axes[1] || 0;
      if (Math.hypot(sx, sy) < DEAD) sx = sy = 0;
      if (pressed(p, B.LEFT)) sx = -1; else if (pressed(p, B.RIGHT)) sx = 1;
      if (pressed(p, B.UP)) sy = -1; else if (pressed(p, B.DOWN)) sy = 1;
      if (sx || sy) setActive(true);
      h.stick?.(sx, sy);
      if (xDown) { setActive(true); holding = !!h.shootDown?.(); }
      if (opDown) { setActive(true); h.pause?.(); }
      return;
    }
    h.stick?.(0, 0);
    if (screen === 'pause' && opDown) { setActive(true); h.pause?.(); return; }
    if (!screen) return;

    // menus: the first press after using touch only shows the highlight
    const reveal = !active && (xDown || oDown || dx || dy);
    if (reveal) { setActive(true); waitNeutral = true; return; }

    let fire = false;
    if (waitNeutral) { if (!dx && !dy) waitNeutral = false; }
    else if (dx || dy) {
      const k = dx * 2 + dy;
      if (k !== dirKey) { dirKey = k; dirT = FIRST; fire = true; }
      else if ((dirT -= dt) <= 0) { dirT = AGAIN; fire = true; }
    } else dirKey = 0;
    if (!dx && !dy) dirKey = 0;

    if (fire) move(dx, dy);
    if (xDown) confirm();
    else if (oDown) h.back?.(screen);
  }

  // Light buzz on a made shot, if this browser lets us. Quietly does nothing if not.
  function rumble(big) {
    try {
      const a = padRef && padRef.vibrationActuator;
      if (a && a.playEffect) {
        const r = a.playEffect(a.type || 'dual-rumble', { startDelay: 0, duration: big ? 160 : 90, weakMagnitude: 0.5, strongMagnitude: big ? 0.35 : 0.2 });
        r && r.catch && r.catch(() => {});
      } else if (padRef && padRef.hapticActuators && padRef.hapticActuators[0] && padRef.hapticActuators[0].pulse) {
        padRef.hapticActuators[0].pulse(0.4, big ? 160 : 90);
      }
    } catch (_) { /* not supported: skip quietly */ }
  }

  // Touching the screen hands control back to touch (buttons fade back in). A tap also unlocks sound.
  addEventListener('pointerdown', () => setActive(false), true);
  addEventListener('pointerup', () => h.touch?.(), true);
  addEventListener('gamepadconnected', () => { lastScan = -1e9; });
  addEventListener('gamepaddisconnected', () => { lastScan = -1e9; });

  return {
    update(nowMs) {
      if (off) return;
      try { poll(nowMs / 1000); errors = 0; }
      catch (e) {
        console.warn('Controller check failed', e);
        if (++errors > 5) { off = true; if (holding) { holding = false; try { h.shootUp?.(); } catch (_) {} } setActive(false); }
      }
    },
    rumble,
  };
}
