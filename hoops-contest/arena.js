// NBA-style arena: polished court, lower + upper decks, instanced cheering crowd,
// jumbotrons, banners and LED ribbon boards.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TEAM = '#1f4fd1', GOLD = '#ffc629', RED = '#c8102e';

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildArena(scene, renderer, K) {
  const { BASELINE_Z, COURT_W, HALF_LEN } = K;
  const FULL_LEN = HALF_LEN * 2;

  // ---------------------------------------------------------------- environment (reflections on the polished floor)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  scene.background = new THREE.Color(0x2a3244);
  scene.fog = new THREE.Fog(0x2a3244, 45, 95);

  // ---------------------------------------------------------------- lights (bright arena)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a7a5a, 1.55));
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  const key = new THREE.DirectionalLight(0xfff6e8, 2.2);
  key.position.set(4, 22, 8);
  key.target.position.set(0, 0, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 5, far: 45 });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);

  // ---------------------------------------------------------------- court
  const ppmNear = 2048 / COURT_W;
  const MAPLE = true;
  function drawHalf(g, w, h, ppm, logo) {
    const X = (x) => (x + COURT_W / 2) * ppm;
    const Z = (z) => (z - BASELINE_Z) * ppm;
    // planks are drawn only if the maple photo texture is missing (it sits underneath these lines)
    const plank = 0.072 * ppm;
    for (let x = 0; x < w && !MAPLE; x += plank) {
      let z = -Math.random() * 300;
      while (z < h) {
        const len = (2 + Math.random() * 3) * ppm;
        g.fillStyle = `hsl(${29 + Math.random() * 5}, ${58 + Math.random() * 10}%, ${50 + Math.random() * 8}%)`;
        g.fillRect(x, z, plank + 1, len);
        g.fillStyle = 'rgba(90,45,10,.25)'; g.fillRect(x, z, plank, Math.max(1, ppm * 0.008));
        z += len;
      }
      g.fillStyle = 'rgba(90,45,10,.16)'; g.fillRect(x, 0, Math.max(1, ppm * 0.008), h);
    }
    // soft grain streaks
    for (let i = 0; i < (MAPLE ? 0 : 400); i++) {
      g.fillStyle = `rgba(120,60,20,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, plank * 0.6, ppm * (0.3 + Math.random()));
    }
    const lw = 0.05 * ppm;
    g.lineWidth = lw; g.strokeStyle = '#ffffff';
    // painted key
    g.fillStyle = TEAM;
    g.fillRect(X(-2.44), Z(BASELINE_Z), 4.88 * ppm, 5.8 * ppm);
    g.strokeRect(X(-2.44), Z(BASELINE_Z), 4.88 * ppm, 5.8 * ppm);
    for (const s of [-1, 1]) for (const zz of [2.1, 3.0, 3.9, 4.8]) { // lane hash marks
      g.beginPath(); g.moveTo(X(s * 2.44), Z(BASELINE_Z + zz)); g.lineTo(X(s * 2.64), Z(BASELINE_Z + zz)); g.stroke();
    }
    const ftZ = BASELINE_Z + 5.8;
    g.beginPath(); g.arc(X(0), Z(ftZ), 1.8 * ppm, 0, Math.PI); g.stroke();
    g.setLineDash([0.4 * ppm, 0.3 * ppm]);
    g.beginPath(); g.arc(X(0), Z(ftZ), 1.8 * ppm, Math.PI, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.arc(X(0), Z(0), 1.22 * ppm, 0, Math.PI); g.stroke();
    // three-point line
    const cx = 6.6, cz = Math.sqrt(7.24 * 7.24 - cx * cx);
    g.beginPath(); g.moveTo(X(-cx), Z(BASELINE_Z)); g.lineTo(X(-cx), Z(cz)); g.stroke();
    g.beginPath(); g.moveTo(X(cx), Z(BASELINE_Z)); g.lineTo(X(cx), Z(cz)); g.stroke();
    const a0 = Math.atan2(cz, cx);
    g.beginPath(); g.arc(X(0), Z(0), 7.24 * ppm, a0, Math.PI - a0); g.stroke();
    // boundary + half-court
    g.lineWidth = lw * 1.6;
    g.beginPath(); g.moveTo(lw, h); g.lineTo(lw, lw); g.lineTo(w - lw, lw); g.lineTo(w - lw, h); g.stroke();
    g.lineWidth = lw;
    g.beginPath(); g.moveTo(0, h - lw / 2); g.lineTo(w, h - lw / 2); g.stroke();
    g.fillStyle = 'rgba(31,79,209,.9)';
    g.beginPath(); g.arc(X(0), h, 1.83 * ppm, Math.PI, 2 * Math.PI); g.fill(); g.stroke();
    if (logo) {
      g.fillStyle = GOLD; g.textAlign = 'center';
      g.font = `${0.95 * ppm}px "Lilita One", Impact, sans-serif`;
      g.fillText('EVANS', X(0), h - 0.35 * ppm);
      // baseline lettering
      g.save(); g.translate(X(-4.6), Z(BASELINE_Z + 0.75));
      g.font = `${0.55 * ppm}px "Lilita One", Impact, sans-serif`; g.fillStyle = 'rgba(31,79,209,.85)';
      g.fillText('EVANS', 0, 0); g.restore();
      g.save(); g.translate(X(4.6), Z(BASELINE_Z + 0.75));
      g.font = `${0.55 * ppm}px "Lilita One", Impact, sans-serif`; g.fillStyle = 'rgba(31,79,209,.85)';
      g.fillText('ARENA', 0, 0); g.restore();
    }
  }
  // Poly Haven maple floor underneath, painted lines + key on a see-through layer on top
  const tl = new THREE.TextureLoader();
  const maple = (n, srgb) => {
    const t = tl.load(`assets/polyhaven/court_floor_maple_${n}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(COURT_W / 2.2, (HALF_LEN * 2) / 2.2);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = maple('arm');
  const wood = new THREE.Mesh(new THREE.PlaneGeometry(COURT_W, HALF_LEN * 2), new THREE.MeshPhysicalMaterial({
    map: maple('color', true), normalMap: maple('normal'), normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: arm, aoMap: arm, roughness: 0.9, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.1,
  }));
  wood.rotation.x = -Math.PI / 2;
  wood.position.set(0, -0.001, BASELINE_Z + HALF_LEN);
  wood.receiveShadow = true;
  scene.add(wood);
  const courtMat = (map) => new THREE.MeshStandardMaterial({
    map, transparent: true, roughness: 0.4, metalness: 0, envMapIntensity: 1.1, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const nearTex = canvasTex(2048, Math.round(HALF_LEN * ppmNear), (g, w, h) => drawHalf(g, w, h, ppmNear, true));
  const ppmFar = 1024 / COURT_W;
  const farTex = canvasTex(1024, Math.round(HALF_LEN * ppmFar), (g, w, h) => drawHalf(g, w, h, ppmFar, false));
  const near = new THREE.Mesh(new THREE.PlaneGeometry(COURT_W, HALF_LEN), courtMat(nearTex));
  near.rotation.x = -Math.PI / 2;
  near.position.set(0, 0, BASELINE_Z + HALF_LEN / 2);
  near.receiveShadow = true;
  const far = new THREE.Mesh(new THREE.PlaneGeometry(COURT_W, HALF_LEN), courtMat(farTex));
  far.rotation.set(-Math.PI / 2, 0, Math.PI);
  far.position.set(0, 0, BASELINE_Z + HALF_LEN * 1.5);
  scene.add(near, far);

  // apron (out of bounds) in team colour
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(COURT_W + 7, FULL_LEN + 8), new THREE.MeshPhysicalMaterial({
    color: 0x173a9e, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.2,
  }));
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, -0.004, BASELINE_Z + HALF_LEN);
  apron.receiveShadow = true;
  scene.add(apron);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshLambertMaterial({ color: 0x20263a }));
  outer.rotation.x = -Math.PI / 2; outer.position.set(0, -0.01, 10);
  scene.add(outer);

  // ---------------------------------------------------------------- bowl (rounded-rectangle seating around the hoop end)
  const HX = COURT_W / 2 + 3.4;   // seats start 3.4 m outside the sidelines
  const Z_END = BASELINE_Z - 3.6; // and 3.6 m behind the baseline
  const Z_FAR = BASELINE_Z + FULL_LEN + 3.6;
  const RC = 4.5;
  function segments(d) {
    const r = RC + d, cz = Z_END + RC, cxL = -(HX - RC), cxR = HX - RC;
    return [
      { line: true, a: [-(HX + d), Z_FAR], b: [-(HX + d), cz], n: [1, 0] },
      { arc: true, c: [cxL, cz], r, t0: Math.PI, t1: 1.5 * Math.PI },
      { line: true, a: [cxL, Z_END - d], b: [cxR, Z_END - d], n: [0, 1] },
      { arc: true, c: [cxR, cz], r, t0: 1.5 * Math.PI, t1: 2 * Math.PI },
      { line: true, a: [HX + d, cz], b: [HX + d, Z_FAR], n: [-1, 0] },
    ];
  }
  const segPoint = (s, u) => {
    if (s.line) return { x: s.a[0] + (s.b[0] - s.a[0]) * u, z: s.a[1] + (s.b[1] - s.a[1]) * u, nx: s.n[0], nz: s.n[1] };
    const t = s.t0 + (s.t1 - s.t0) * u, c = Math.cos(t), sn = Math.sin(t);
    return { x: s.c[0] + s.r * c, z: s.c[1] + s.r * sn, nx: -c, nz: -sn };
  };
  const segLen = (s) => (s.line ? Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) : s.r * (s.t1 - s.t0));
  // fixed sample pattern so rows at different depths line up (for geometry)
  function pathPoints(d) {
    const pts = [];
    for (const s of segments(d)) {
      const n = s.line ? 8 : 14;
      for (let i = 0; i <= n; i++) pts.push(segPoint(s, i / n));
    }
    return pts;
  }
  // even spacing along the row (for seats / people)
  function seatsAlong(d, spacing) {
    const out = [];
    for (const s of segments(d)) {
      const L = segLen(s), n = Math.floor(L / spacing);
      for (let i = 0; i < n; i++) out.push(segPoint(s, (i + 0.5) / n));
    }
    return out;
  }

  const LOWER = { rows: 14, d0: 0.8, depth: 0.85, h0: 0.55, rise: 0.45 };
  const UPPER = { rows: 13, d0: 13.6, depth: 0.82, h0: 8.6, rise: 0.62 };
  const rowD = (deck, k) => deck.d0 + k * deck.depth;
  const rowH = (deck, k) => deck.h0 + k * deck.rise;

  // stepped concrete risers (one merged mesh)
  const pos = [], nrm = [], col = [];
  const cTop = new THREE.Color(0x5b6478), cFront = new THREE.Color(0x232a3d), cFace = new THREE.Color(0x1f4fd1);
  const quad = (a, b, c, d, n, color) => {
    for (const p of [a, b, c, a, c, d]) { pos.push(...p); nrm.push(...n); col.push(color.r, color.g, color.b); }
  };
  function addRow(dFront, dBack, y, yBelow, faceColor) {
    const F = pathPoints(dFront), B = pathPoints(dBack);
    for (let i = 0; i < F.length - 1; i++) {
      const f0 = F[i], f1 = F[i + 1], b0 = B[i], b1 = B[i + 1];
      if (Math.hypot(f1.x - f0.x, f1.z - f0.z) < 1e-4) continue;
      quad([f0.x, y, f0.z], [b0.x, y, b0.z], [b1.x, y, b1.z], [f1.x, y, f1.z], [0, 1, 0], cTop);
      const nx = (f0.nx + f1.nx) / 2, nz = (f0.nz + f1.nz) / 2;
      quad([f0.x, yBelow, f0.z], [f0.x, y, f0.z], [f1.x, y, f1.z], [f1.x, yBelow, f1.z], [nx, 0, nz], faceColor);
    }
  }
  for (let k = 0; k < LOWER.rows; k++) {
    const d = rowD(LOWER, k);
    addRow(d - LOWER.depth / 2, d + LOWER.depth / 2 + (k === LOWER.rows - 1 ? 0.9 : 0), rowH(LOWER, k), k ? rowH(LOWER, k - 1) : 0, k ? cFront : cFace);
  }
  for (let k = 0; k < UPPER.rows; k++) {
    const d = rowD(UPPER, k);
    addRow(d - UPPER.depth / 2, d + UPPER.depth / 2 + (k === UPPER.rows - 1 ? 3 : 0), rowH(UPPER, k), k ? rowH(UPPER, k - 1) : rowH(LOWER, LOWER.rows - 1) + 1.3, k ? cFront : cFace);
  }
  // back wall of the upper deck
  const lastD = rowD(UPPER, UPPER.rows - 1) + UPPER.depth / 2 + 3;
  {
    const P = pathPoints(lastD), y0 = rowH(UPPER, UPPER.rows - 1), y1 = y0 + 9;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-4) continue;
      quad([a.x, y0, a.z], [a.x, y1, a.z], [b.x, y1, b.z], [b.x, y0, b.z], [a.nx, 0, a.nz], cFront);
    }
  }
  const bowlGeo = new THREE.BufferGeometry();
  bowlGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bowlGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  bowlGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const bowl = new THREE.Mesh(bowlGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  scene.add(bowl);

  // LED ribbon board between the decks + courtside boards (scrolling)
  const ledTex = canvasTex(1024, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#0b1f6b'); gr.addColorStop(0.5, '#1f4fd1'); gr.addColorStop(1, '#0b1f6b');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.font = '44px "Lilita One", Impact, sans-serif'; g.textBaseline = 'middle';
    g.fillStyle = GOLD; g.fillText('EVANS GAME STUDIO', 20, h / 2 + 2);
    g.fillStyle = '#fff'; g.fillText('★  3-POINT CONTEST  ★', 470, h / 2 + 2);
  });
  ledTex.wrapS = THREE.RepeatWrapping;
  const ledMat = new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false });
  function ribbon(d, y0, y1, uScale) {
    const P = pathPoints(d), p = [], uv = [];
    let u = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 1e-4) continue;
      const u1 = u + L / uScale;
      p.push(a.x, y0, a.z, a.x, y1, a.z, b.x, y1, b.z, a.x, y0, a.z, b.x, y1, b.z, b.x, y0, b.z);
      uv.push(u, 0, u, 1, u1, 1, u, 0, u1, 1, u1, 0);
      u = u1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, ledMat);
    scene.add(m);
    return m;
  }
  const lowerTop = rowH(LOWER, LOWER.rows - 1);
  ribbon(rowD(UPPER, 0) - UPPER.depth / 2 - 0.02, lowerTop + 0.2, lowerTop + 1.25, 16);
  ribbon(0.25, 0.05, 0.9, 14); // courtside LED boards in front of row 1

  // seats + crowd positions
  const seatSpots = [];
  for (const [deck, spacing, fill] of [[LOWER, 0.6, 0.88], [UPPER, 0.7, 0.8]]) {
    for (let k = 0; k < deck.rows; k++) {
      const d = rowD(deck, k) + 0.1, h = rowH(deck, k);
      for (const p of seatsAlong(d, spacing)) {
        if (p.z > BASELINE_Z + 22) continue; // the far end is never on camera
        seatSpots.push({ x: p.x, y: h, z: p.z, yaw: Math.atan2(p.nx, p.nz), upper: deck === UPPER, filled: Math.random() < fill });
      }
    }
  }

  // seats: one instanced mesh (only the empty ones show; people hide the rest)
  const emptySeats = seatSpots.filter((s) => !s.filled);
  const seatGeo = mergeGeometries([
    new THREE.BoxGeometry(0.46, 0.06, 0.4).translate(0, 0.42, 0.02),
    new THREE.BoxGeometry(0.46, 0.5, 0.06).translate(0, 0.66, -0.2),
  ]);
  const seats = new THREE.InstancedMesh(seatGeo, new THREE.MeshLambertMaterial(), emptySeats.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  emptySeats.forEach((s, i) => {
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw);
    m4.compose(v.set(s.x, s.y, s.z), q, sc);
    seats.setMatrixAt(i, m4);
    seats.setColorAt(i, c.set(s.upper ? RED : TEAM));
  });
  seats.computeBoundingSphere();
  scene.add(seats);

  // crowd: low-poly people, animated on the GPU (2 meshes per region)
  const uniforms = { uTime: { value: 0 }, uCheer: { value: 0 }, uWild: { value: 0 } };
  const people = seatSpots.filter((s) => s.filled);
  const regions = [[], [], []]; // left side, end, right side
  for (const p of people) regions[p.x < -HX + 1 ? 0 : p.x > HX - 1 ? 2 : 1].push(p);
  const parts = personGeometries();
  const clothesMat = crowdMaterial(uniforms);
  const skinMat = crowdMaterial(uniforms);
  const shirts = [0x1f4fd1, 0x1f4fd1, 0xffc629, 0xffffff, 0xc8102e, 0x111111, 0x2e8b57, 0x6a2bd9, 0xff7a1a, 0x1f4fd1];
  const skins = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0x5c3a21, 0xd9a066];
  for (const list of regions) {
    if (!list.length) continue;
    const phase = new Float32Array(list.length);
    list.forEach((_, i) => (phase[i] = Math.random()));
    const mk = (geo, mat, colorOf) => {
      const g = geo.clone();
      g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
      const im = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
        const s = 0.9 + Math.random() * 0.18;
        m4.compose(v.set(p.x, p.y - 0.32, p.z - 0), q, sc.set(s, s, s));
        im.setMatrixAt(i, m4);
        im.setColorAt(i, c.setHex(colorOf(i)));
      });
      sc.set(1, 1, 1);
      im.computeBoundingSphere();
      im.boundingSphere.radius += 1;
      scene.add(im);
    };
    mk(parts.clothes, clothesMat, () => shirts[(Math.random() * shirts.length) | 0]);
    mk(parts.skin, skinMat, () => skins[(Math.random() * skins.length) | 0]);
  }

  // camera flashes in the stands (one Points draw call, only lit while the crowd goes wild)
  const FLASH_N = Math.min(160, people.length);
  const flashPos = new Float32Array(FLASH_N * 3), flashCol = new Float32Array(FLASH_N * 3), flashLife = new Float32Array(FLASH_N);
  for (let i = 0; i < FLASH_N; i++) {
    const p = people[(Math.random() * people.length) | 0];
    flashPos.set([p.x + (Math.random() - 0.5) * 0.3, p.y + 1.25, p.z], i * 3);
  }
  const flashGeo = new THREE.BufferGeometry();
  flashGeo.setAttribute('position', new THREE.BufferAttribute(flashPos, 3));
  flashGeo.setAttribute('color', new THREE.BufferAttribute(flashCol, 3));
  const flashes = new THREE.Points(flashGeo, new THREE.PointsMaterial({
    size: 0.9, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: canvasTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }),
  }));
  flashes.frustumCulled = false;
  flashes.visible = false;
  scene.add(flashes);

  // ---------------------------------------------------------------- roof, lights, banners, jumbotrons
  const shell = new THREE.Mesh(new THREE.BoxGeometry(110, 34, 110), new THREE.MeshLambertMaterial({ color: 0x2a3244, side: THREE.BackSide }));
  shell.position.set(0, 16, 12);
  scene.add(shell);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const trussMat = new THREE.MeshLambertMaterial({ color: 0x3a4256 });
  for (const x of [-9, -3, 3, 9]) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 40), trussMat);
    truss.position.set(x, 27, 8); scene.add(truss);
    for (let z = -10; z <= 26; z += 4) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), lampMat);
      lamp.position.set(x, 26.6, z); scene.add(lamp);
    }
  }

  // championship + retired-number banners above the end stands
  const banners = [
    ['EVANS', 'CHAMPIONS', '2024', TEAM], ['EVANS', 'CHAMPIONS', '2025', TEAM], ['3-POINT', 'KINGS', '2026', RED],
    ['#23', 'JACK', '', GOLD], ['#7', 'DUNK', 'KING', GOLD], ['EVANS', 'CHAMPIONS', '2023', TEAM],
  ];
  banners.forEach(([a, b, yr, bg], i) => {
    const tex = canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = bg === GOLD ? TEAM : GOLD; g.fillRect(0, h - 26, w, 26); g.fillRect(0, 0, w, 10);
      g.fillStyle = bg === GOLD ? '#0b1f6b' : '#fff'; g.textAlign = 'center';
      g.font = '34px "Lilita One", Impact, sans-serif'; g.fillText(a, w / 2, 70);
      g.font = '22px "Lilita One", Impact, sans-serif'; g.fillText(b, w / 2, 120);
      g.font = '40px "Lilita One", Impact, sans-serif'; g.fillText(yr, w / 2, 180);
      g.beginPath(); g.moveTo(0, h - 26); g.lineTo(w / 2, h); g.lineTo(w, h - 26); g.fill();
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 4.4), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    m.position.set(-8.75 + i * 3.5, 22.5, Z_END - 15);
    scene.add(m);
  });

  // jumbotron (shared canvas on the end board and the centre-hung board)
  const jc = document.createElement('canvas');
  jc.width = 1024; jc.height = 512;
  const jg = jc.getContext('2d');
  const jTex = new THREE.CanvasTexture(jc);
  jTex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: jTex, toneMapped: false, fog: false });
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x151a26 });
  const endBoard = new THREE.Group();
  const eb = new THREE.Mesh(new THREE.BoxGeometry(17, 8.8, 0.6), frameMat);
  const es = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), screenMat);
  es.position.z = 0.31;
  endBoard.add(eb, es);
  endBoard.position.set(0, 21, Z_END - lastD + 1.5);
  scene.add(endBoard);
  const hung = new THREE.Group();
  hung.add(new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.4, 7.2), frameMat));
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 3.6), screenMat);
    s.rotation.y = (i * Math.PI) / 2;
    s.position.set(Math.sin(s.rotation.y) * 3.61, 0, Math.cos(s.rotation.y) * 3.61);
    hung.add(s);
  }
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.3, 0.5, 24, 1, true), ledMat);
  ring.position.y = -2.6; hung.add(ring);
  hung.position.set(0, 16, BASELINE_Z + HALF_LEN);
  scene.add(hung);

  let board = { time: '', score: '', name: '', msg: '', title: '3-POINT CONTEST' }, msgT = 0, boardKey = '';
  function drawBoard() {
    const g = jg, w = 1024, h = 512;
    g.fillStyle = '#05070d'; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, 90);
    gr.addColorStop(0, '#2f6bff'); gr.addColorStop(1, '#1638a3');
    g.fillStyle = gr; g.fillRect(0, 0, w, 90);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = GOLD; g.font = '62px "Lilita One", Impact, sans-serif';
    g.fillText(board.title, w / 2, 48);
    if (board.msg) {
      g.fillStyle = '#ffc629'; g.font = '150px "Lilita One", Impact, sans-serif';
      g.fillText(board.msg, w / 2, 290);
      g.fillStyle = '#fff'; g.font = '44px "Lilita One", Impact, sans-serif';
      g.fillText(board.name, w / 2, 440);
    } else {
      const [l1, l2] = board.labels || ['TIME', 'SCORE'];
      g.fillStyle = '#9fb0d9'; g.font = '44px "Nunito", sans-serif';
      g.fillText(l1, w * 0.27, 150); g.fillText(l2, w * 0.73, 150);
      g.fillStyle = '#ff4040'; g.font = '190px "Lilita One", Impact, sans-serif';
      g.fillText(board.time, w * 0.27, 290);
      g.fillStyle = '#fff';
      g.fillText(board.score, w * 0.73, 290);
      g.fillStyle = GOLD; g.font = '50px "Lilita One", Impact, sans-serif';
      g.fillText(board.name, w / 2, 445);
    }
    jTex.needsUpdate = true;
  }
  drawBoard();

  // ---------------------------------------------------------------- per-frame
  let cheerTarget = 0, wildT = 0;
  return {
    Z_END,
    setBoard(patch) {
      Object.assign(board, patch);
      if (patch.msg) msgT = 2.2;
      const key = JSON.stringify(board);
      if (key !== boardKey) { boardKey = key; drawBoard(); }
    },
    cheer(level) { cheerTarget = Math.max(cheerTarget, level); },
    // the crowd goes wild: everyone up, jumping high, arms waving, camera flashes
    wild(seconds) { wildT = Math.max(wildT, seconds); cheerTarget = Math.max(cheerTarget, seconds * 0.6); },
    calm() { wildT = 0; cheerTarget = 0; },
    update(dt, t) {
      uniforms.uTime.value = t;
      cheerTarget = Math.max(0, cheerTarget - dt * 0.55);
      wildT = Math.max(0, wildT - dt);
      const target = Math.min(1, cheerTarget);
      uniforms.uCheer.value += (target - uniforms.uCheer.value) * Math.min(1, dt * 6);
      const wTarget = Math.min(1, wildT / 1.2);
      uniforms.uWild.value += (wTarget - uniforms.uWild.value) * Math.min(1, dt * (wTarget > uniforms.uWild.value ? 8 : 2));
      const wv = uniforms.uWild.value;
      flashes.visible = wv > 0.02 || flashLife.some((l) => l > 0);
      if (flashes.visible) {
        for (let i = 0; i < FLASH_N; i++) {
          if (flashLife[i] > 0) flashLife[i] = Math.max(0, flashLife[i] - dt);
          else if (Math.random() < wv * dt * 2.2) flashLife[i] = 0.12;
          const b = flashLife[i] / 0.12;
          flashCol[i * 3] = flashCol[i * 3 + 1] = b; flashCol[i * 3 + 2] = b * 0.95;
        }
        flashGeo.attributes.color.needsUpdate = true;
      }
      ledTex.offset.x = (t * 0.05) % 1;
      if (msgT > 0) { msgT -= dt; if (msgT <= 0) this.setBoard({ msg: '' }); }
    },
  };
}

// Low-poly person: "clothes" (legs + shirt) and "skin" (head, hair, bare arms).
function personGeometries() {
  const prep = (geo, shade, arm) => {
    geo.deleteAttribute('uv');
    const n = geo.attributes.position.count;
    const color = new Float32Array(n * 3), aArm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = typeof shade === 'function' ? shade(geo.attributes.position, i) : shade;
      color.set([s, s, s], i * 3);
      aArm[i] = arm;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(aArm, 1));
    return geo;
  };
  const clothes = mergeGeometries([
    prep(new THREE.BoxGeometry(0.3, 0.82, 0.2).translate(0, 0.41, 0), 0.28, 0),
    prep(new THREE.BoxGeometry(0.4, 0.56, 0.24).translate(0, 1.1, 0), 1, 0),
  ]);
  const headY = 1.53;
  const skin = mergeGeometries([
    prep(new THREE.SphereGeometry(0.115, 6, 4).translate(0, headY, 0), (p, i) => (p.getY(i) > headY + 0.03 || (p.getY(i) > headY - 0.02 && p.getZ(i) < -0.02) ? 0.22 : 1), 0),
    prep(new THREE.BoxGeometry(0.1, 0.56, 0.1).translate(0.25, 1.08, 0), 1, 1),
    prep(new THREE.BoxGeometry(0.1, 0.56, 0.1).translate(-0.25, 1.08, 0), 1, -1),
  ]);
  return { clothes, skin };
}

function crowdMaterial(uniforms) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uCheer = uniforms.uCheer;
    shader.uniforms.uWild = uniforms.uWild;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform float uCheer; uniform float uWild;
        attribute float aPhase; attribute float aArm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = aPhase * 6.2831;
        float fan = fract(aPhase * 7.13);
        float cheer = clamp(uCheer * (0.45 + 0.75 * fan) + uWild, 0.0, 1.0);
        float w = uWild * (0.7 + 0.3 * fan);
        float bounce = cheer * max(0.0, sin(uTime * (9.0 + 4.0 * w) + ph)) * (0.3 + 0.45 * w) + cheer * (0.25 + 0.08 * w);
        if (abs(aArm) > 0.5) {
          vec3 pivot = vec3(0.25 * aArm, 1.36, 0.0);
          float wave = 0.5 + 0.5 * sin(uTime * 12.0 + ph * 3.0);
          float idle = 0.06 + 0.04 * sin(uTime * 1.7 + ph);
          float a = mix(idle, 2.5 + 0.35 * wave + 0.45 * w * sin(uTime * 15.0 + ph * 2.0), cheer) * aArm;
          vec3 p = transformed - pivot;
          float c = cos(a), s = sin(a);
          p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          transformed = p + pivot;
        }
        transformed.y += bounce;
        transformed.x += sin(uTime * 1.2 + ph) * 0.025;`);
  };
  return mat;
}
