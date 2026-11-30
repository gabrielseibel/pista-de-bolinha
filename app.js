// Pista de Bolinha — trilho de bolinhas de gude em AR, da mesa até o chão.
// A bolinha rola presa ao trilho (física 1D ao longo da curva, com inclinação nas curvas
// e decolagem em lombadas), depois vira corpo livre que quica nas superfícies reais.
import * as THREE from 'three';
import { createCore } from './ar-core.js';

const $ = id => document.getElementById(id);
const UP = new THREE.Vector3(0, 1, 0);
const G = 9.81;
const rand = (a, b) => a + Math.random() * (b - a);

const core = createCore({
  canvas: $('c'), overlay: $('hud'), accent: 0x5ef2c2,
  background: 0x0f2c35, wall: 0x1e4b57, floorTone: '#7a6250', tableTone: 0x8a5634,
  previewCam: { pos: [0.45, 1.3, 1.75], target: [-0.05, 0.45, 0.3] },
});

/* ---------- parâmetros ---------- */
const R = 0.0175;          // raio interno do trilho
const r = 0.0105;          // raio da bolinha (2,1 cm de diâmetro)
const ROLL = 5 / 7;        // esfera maciça rolando
const SUB = 1 / 240;
const MAXM = 40;

/* ---------- pista ---------- */
const way = [];            // {base: Vector3, elev}
let track = null;          // {pos[], T[], N[], S[], K[], len, ds, end}
const trackGroup = new THREE.Group(); core.scene.add(trackGroup);
const chanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05, side: THREE.DoubleSide });
const postMat = new THREE.MeshStandardMaterial({ color: 0x2b3b42, roughness: 0.6, metalness: 0.3 });
const wayMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });

function wp(i) { return way[i].base.clone().addScaledVector(UP, way[i].elev); }

function rebuild() {
  trackGroup.clear();
  track = null;
  // marcadores dos pontos
  for (let i = 0; i < way.length; i++) {
    const p = wp(i);
    const m = new THREE.Mesh(new THREE.SphereGeometry(i === 0 ? 0.008 : 0.005, 12, 8), wayMat);
    m.position.copy(p); trackGroup.add(m);
    if (way.length < 2) addPost(p, way[i].base.y);
  }
  if (way.length < 2) { updateUI(); return; }
  const pts = way.map((_, i) => wp(i));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  const len = curve.getLength();
  const n = Math.max(8, Math.ceil(len / 0.004));
  const P = curve.getSpacedPoints(n);
  const ds = len / n;
  const T = [], N = [], S = [], K = [];
  let prevSide = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i <= n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n, i + 1)];
    const t = b.clone().sub(a).normalize(); T.push(t);
    let side = t.clone().cross(UP);
    if (side.lengthSq() < 1e-4) side.copy(prevSide); else side.normalize();
    prevSide = side;
    S.push(side); N.push(side.clone().cross(t).normalize());
  }
  for (let i = 0; i <= n; i++) {
    const a = T[Math.max(0, i - 1)], b = T[Math.min(n, i + 1)];
    K.push(b.clone().sub(a).divideScalar(ds * (Math.min(n, i + 1) - Math.max(0, i - 1)) || 1));
  }
  track = { pos: P, T, N, S, K, len, ds, n, endElev: way[way.length - 1].elev };
  buildChannel(track);
  // apoios: em cada ponto e a cada ~22 cm
  let acc = 0;
  for (let i = 0; i <= n; i++) {
    acc += ds;
    if (i === 0 || i === n || acc > 0.22) {
      acc = 0;
      const p = P[i].clone().addScaledVector(N[i], -R - 0.002);
      const g = core.surfaces.heightAt(p.x, p.z, p.y - 0.005);
      if (p.y - g > 0.012 && isFinite(g)) addPost(p, g);
    }
  }
  // funil de largada
  const f = new THREE.Mesh(new THREE.CylinderGeometry(0.028, R + 0.002, 0.035, 24, 1, true), chanMat2);
  f.position.copy(P[0]).addScaledVector(UP, 0.02); trackGroup.add(f);
  updateUI();
}
const chanMat2 = new THREE.MeshStandardMaterial({ color: 0xff7a59, roughness: 0.4, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
function addPost(top, groundY) {
  const h = top.y - groundY; if (h < 0.01) return;
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, h, 8), postMat);
  c.position.set(top.x, groundY + h / 2, top.z); c.castShadow = true; trackGroup.add(c);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.004, 16), postMat);
  foot.position.set(top.x, groundY + 0.002, top.z); foot.castShadow = foot.receiveShadow = true; trackGroup.add(foot);
}
function buildChannel(tk) {
  const SEG = 14, A0 = -1.75, A1 = 1.75;       // perfil em U (radianos a partir do fundo)
  const pos = [], colr = [], idx = [];
  const c = new THREE.Color();
  for (let i = 0; i <= tk.n; i++) {
    c.setHSL((0.02 + (i / tk.n) * 0.42) % 1, 0.85, 0.6);
    for (let k = 0; k <= SEG; k++) {
      const a = A0 + (A1 - A0) * k / SEG;
      const v = tk.pos[i].clone().addScaledVector(tk.S[i], Math.sin(a) * R).addScaledVector(tk.N[i], -Math.cos(a) * R);
      pos.push(v.x, v.y, v.z);
      const shade = 0.75 + 0.25 * Math.cos(a);
      colr.push(c.r * shade, c.g * shade, c.b * shade);
    }
  }
  for (let i = 0; i < tk.n; i++) for (let k = 0; k < SEG; k++) {
    const a = i * (SEG + 1) + k, b = a + SEG + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, chanMat); m.castShadow = true; m.receiveShadow = true;
  trackGroup.add(m);
}
function sampleAt(s) {
  const tk = track; const f = THREE.MathUtils.clamp(s / tk.ds, 0, tk.n);
  const i = Math.min(tk.n - 1, Math.floor(f)), u = f - i;
  return { i: u < 0.5 ? i : i + 1, pos: tk.pos[i].clone().lerp(tk.pos[i + 1], u) };
}

/* ---------- pote ---------- */
const JAR = { r: 0.042, h: 0.075 };
let jar = null;
const jarGroup = new THREE.Group(); core.scene.add(jarGroup);
function placeJar(p) {
  jarGroup.clear();
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfe9f2, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r, JAR.r * 0.92, JAR.h, 36, 1, true), glass);
  body.position.set(p.x, p.y + JAR.h / 2, p.z);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(JAR.r, 0.0025, 8, 40), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, transparent: true, opacity: 0.8 }));
  rim.rotation.x = Math.PI / 2; rim.position.set(p.x, p.y + JAR.h, p.z);
  const base = new THREE.Mesh(new THREE.CircleGeometry(JAR.r * 0.92, 32).rotateX(-Math.PI / 2), glass);
  base.position.set(p.x, p.y + 0.003, p.z);
  jarGroup.add(body, rim, base);
  jar = { pos: p.clone(), count: 0 };
  if (core.mode === 'ar') core.surfaces.fill(p.x, p.z, 0.06, 0.06, p.y);
  updateUI();
}

/* ---------- bolinhas ---------- */
const marbleGeo = new THREE.SphereGeometry(r, 24, 16);
const swirl = (() => {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 64);
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 7;
  for (let k = 0; k < 3; k++) { g.beginPath(); for (let x = 0; x <= 128; x += 4) g.lineTo(x, 32 + Math.sin(x / 128 * Math.PI * 2 * 2 + k * 2) * 20); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const COLORS = [0xff7a59, 0x5ef2c2, 0xffd166, 0x6ea8ff, 0xff5fa2, 0xb388ff, 0x7cff6b, 0xffffff];
const marbleMats = COLORS.map(c => new THREE.MeshPhysicalMaterial({ color: c, map: swirl, roughness: 0.08, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.05 }));
const marbles = [];
let colorI = 0, dropQueue = 0, dropT = 0;

function spawn() {
  if (!track) return false;
  for (const m of marbles) if (m.mode === 'track' && m.s < 2.5 * r) return false;   // espera a largada liberar
  if (marbles.length >= MAXM) { const o = marbles.shift(); core.scene.remove(o.mesh); }
  const mesh = new THREE.Mesh(marbleGeo, marbleMats[colorI++ % marbleMats.length]);
  mesh.castShadow = true; core.scene.add(mesh);
  const m = { mesh, mode: 'track', s: 0.01, v: 0.15, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rest: 0, phi: 0, inJar: false, asleep: false };
  marbles.push(m);
  core.audio.tick(2600, 0.15);
  updateUI();
  return true;
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), qx = new THREE.Quaternion();
function stepTrack(m, dt) {
  const tk = track;
  const { i } = sampleAt(m.s);
  const T = tk.T[i], N = tk.N[i], S = tk.S[i], K = tk.K[i];
  const ny = Math.max(0.05, N.y);
  let a = -ROLL * G * T.y;
  a -= Math.sign(m.v) * (0.012 * G * ny + 0.02 * m.v * m.v * K.length());
  a -= 0.12 * m.v * Math.abs(m.v);
  m.v += a * dt;
  m.s += m.v * dt;
  // inclinação lateral nas curvas (a bolinha sobe a parede)
  const lat = m.v * m.v * K.dot(S);
  const target = Math.atan2(-lat, G * ny);
  m.phi += (target - m.phi) * Math.min(1, dt * 25);
  // decolagem: lombada rápida demais ou curva fechada demais
  const crest = -K.dot(N) * m.v * m.v;
  if (crest > G * ny * 1.05 || Math.abs(m.phi) > 1.45) return launch(m, T, 'fly');
  if (m.s < 0) { m.s = 0; m.v = -m.v * 0.3; core.audio.tick(1900, 0.08); }
  if (m.s >= tk.len) return launch(m, tk.T[tk.n], 'end');
  // posição na calha
  const p = sampleAt(m.s);
  const ph = m.phi;
  m.pos.copy(p.pos).addScaledVector(tk.N[p.i], -Math.cos(ph) * (R - r)).addScaledVector(tk.S[p.i], Math.sin(ph) * (R - r));
  // giro visual
  qx.setFromAxisAngle(tk.S[p.i], -(m.v * dt) / r); m.mesh.quaternion.premultiply(qx);
}
function launch(m, T, why) {
  m.mode = 'free';
  m.vel.copy(T).multiplyScalar(m.v);
  if (why === 'fly' && !m.silent) core.audio.whoosh(0.15);
}
function stepFree(m, dt) {
  if (m.asleep) return;
  m.vel.y -= G * dt;
  m.vel.multiplyScalar(1 - 0.08 * dt);
  m.pos.addScaledVector(m.vel, dt);
  // pote
  if (jar) jarCollide(m);
  // chão / mesa
  const g = core.surfaces.heightAt(m.pos.x, m.pos.z, m.pos.y - r + 0.012);
  if (isFinite(g) && m.pos.y - r < g) {
    m.pos.y = g + r;
    if (m.vel.y < -0.25) { const imp = -m.vel.y; m.vel.y = imp * 0.42; core.audio.tick(1500 + Math.random() * 400, Math.min(0.25, imp * 0.08)); }
    else m.vel.y = 0;
    const f = Math.exp(-1.6 * dt); m.vel.x *= f; m.vel.z *= f;
    if (m.vel.lengthSq() < 0.0004) { m.rest += dt; if (m.rest > 1.2) { m.asleep = true; m.vel.set(0, 0, 0); } } else m.rest = 0;
  }
  // giro visual
  const sp = Math.hypot(m.vel.x, m.vel.z);
  if (sp > 1e-4) { tmp.set(m.vel.z, 0, -m.vel.x).normalize(); qx.setFromAxisAngle(tmp, (sp * dt) / r); m.mesh.quaternion.premultiply(qx); }
  if (m.pos.y < core.surfaces.floorY - 1.5) m.dead = true;
}
function jarCollide(m) {
  const j = jar.pos, top = j.y + JAR.h;
  if (m.pos.y - r > top + 0.002) { m.aboveJar = Math.hypot(m.pos.x - j.x, m.pos.z - j.z) < JAR.r; return; }
  const dx = m.pos.x - j.x, dz = m.pos.z - j.z, d = Math.hypot(dx, dz) || 1e-6;
  const nx = dx / d, nz = dz / d;
  if (d < JAR.r) {                     // dentro
    if (m.aboveJar && !m.inJar) { m.inJar = true; jar.count++; core.audio.ding(1568, 0.3); core.audio.chime([0, 7, 12], 784, 0.12); core.buzz(30); banner(jar.count === 1 ? 'Na mosca!' : `+1 no pote`); updateUI(); }
    if (d > JAR.r - r) { m.pos.x = j.x + nx * (JAR.r - r); m.pos.z = j.z + nz * (JAR.r - r); const vn = m.vel.x * nx + m.vel.z * nz; if (vn > 0) { m.vel.x -= 1.6 * vn * nx; m.vel.z -= 1.6 * vn * nz; core.audio.tick(2400, Math.min(0.2, vn * 0.2)); } }
    if (m.pos.y - r < j.y + 0.004) { m.pos.y = j.y + 0.004 + r; if (m.vel.y < -0.2) { m.vel.y *= -0.35; core.audio.tick(2800, 0.12); } else m.vel.y = 0; m.vel.x *= 0.96; m.vel.z *= 0.96; }
  } else if (d < JAR.r + r) {          // por fora
    m.pos.x = j.x + nx * (JAR.r + r); m.pos.z = j.z + nz * (JAR.r + r);
    const vn = m.vel.x * nx + m.vel.z * nz; if (vn < 0) { m.vel.x -= 1.6 * vn * nx; m.vel.z -= 1.6 * vn * nz; core.audio.tick(2400, Math.min(0.2, -vn * 0.2)); }
  }
  m.aboveJar = false;
}
function collideMarbles() {
  // no trilho: colisão 1D
  const on = marbles.filter(m => m.mode === 'track').sort((a, b) => a.s - b.s);
  for (let k = 0; k + 1 < on.length; k++) {
    const a = on[k], b = on[k + 1];
    const gap = b.s - a.s;
    if (gap < 2 * r) {
      const mid = (a.s + b.s) / 2; a.s = mid - r; b.s = mid + r;
      if (a.v > b.v) { const va = a.v, vb = b.v; a.v = vb * 0.95 + va * 0.05; b.v = va * 0.95 + vb * 0.05; core.audio.tick(3000, Math.min(0.25, (va - vb) * 0.25)); }
    }
  }
  // livres: esferas
  const fr = marbles.filter(m => m.mode === 'free');
  for (let i = 0; i < fr.length; i++) for (let j = i + 1; j < fr.length; j++) {
    const a = fr[i], b = fr[j];
    tmp.subVectors(b.pos, a.pos); const d = tmp.length();
    if (d >= 2 * r || d < 1e-6) continue;
    tmp.divideScalar(d);
    const push = (2 * r - d) / 2;
    a.pos.addScaledVector(tmp, -push); b.pos.addScaledVector(tmp, push);
    const rel = tmp2.subVectors(a.vel, b.vel).dot(tmp);
    if (rel > 0) {
      a.vel.addScaledVector(tmp, -rel * 0.92); b.vel.addScaledVector(tmp, rel * 0.92);
      a.asleep = b.asleep = false; a.rest = b.rest = 0;
      if (rel > 0.05) core.audio.tick(3200, Math.min(0.25, rel * 0.2));
    }
  }
}

/* ---------- previsão do pouso (para posicionar o pote) ---------- */
function predictLanding() {
  if (!track) return null;
  const m = { s: 0.01, v: 0.15, phi: 0, mode: 'track', pos: new THREE.Vector3(), vel: new THREE.Vector3(), mesh: new THREE.Object3D(), silent: true };
  let t = 0;
  while (m.mode === 'track' && t < 30) { stepTrack(m, SUB); t += SUB; if (Math.abs(m.v) < 1e-3 && t > 3) return null; }
  if (m.mode !== 'free') return null;
  const startY = m.pos.y;
  for (let k = 0; k < 2400; k++) {
    m.vel.y -= G * SUB; m.vel.multiplyScalar(1 - 0.08 * SUB); m.pos.addScaledVector(m.vel, SUB);
    const g = core.surfaces.heightAt(m.pos.x, m.pos.z, m.pos.y);
    if (m.vel.y < 0 && m.pos.y - r <= g + JAR.h * 0.75) {
      if (startY - g < JAR.h + 0.02) return null;          // saída baixa demais para cair num pote
      return new THREE.Vector3(m.pos.x - m.vel.x * 0.004, g, m.pos.z - m.vel.z * 0.004);
    }
  }
  return null;
}

/* ---------- construção da pista ---------- */
let placingJar = false;
function addPoint(at) {
  const elev = +$('h').value / 100;
  if (way.length) {
    const prev = way[way.length - 1];
    if (prev.base.distanceTo(at) < 0.03 && Math.abs(prev.elev - elev) < 0.02) return;
  }
  if (core.mode === 'ar') core.surfaces.fill(at.x, at.z, 0.02, 0.02, at.y);
  way.push({ base: at.clone(), elev });
  rebuild();
  core.audio.tick(1200 + way.length * 60, 0.15); core.buzz(8);
  if (way.length === 1) hint('Agora coloque o próximo ponto, mais baixo. A pista liga os pontos.', 5000);
  else if (way.length === 2) hint('Toque em Soltar para mandar uma bolinha. Continue colocando pontos para alongar a pista.', 5000);
  // altura sugerida para o próximo: um pouco mais baixo
  const nh = Math.max(0, Math.round(elev * 100 - 4));
  $('h').value = nh; $('hv').textContent = nh + ' cm';
}
core.on('tap', p => {
  if (!core.mode) return;
  const at = core.mode === 'ar' ? (core.aim.ok ? core.aim.point.clone() : null) : (p.hit ? p.hit.point.clone() : null);
  if (!at) return hint(core.mode === 'ar' ? 'Aponte para uma superfície até aparecer o círculo.' : 'Clique na mesa ou no chão.', 2500);
  if (placingJar) { placingJar = false; $('jar').setAttribute('aria-pressed', false); placeJar(at); hint('', 0); return; }
  addPoint(at);
});

function spiral() {
  let c = core.aim.ok ? core.aim.point.clone() : null;
  if (!c && core.mode === 'preview') c = new THREE.Vector3(0, 0.75, 0);
  if (!c) return hint('Aponte para a mesa ou o chão até aparecer o círculo.', 2500);
  clearTrack();
  const rad = 0.12, turns = 2.25, top = 0.46, bottom = 0.17, steps = Math.round(turns * 8);
  if (core.mode === 'ar') core.surfaces.fill(c.x, c.z, rad + 0.05, rad + 0.05, c.y);
  const a0 = Math.atan2(core.camPos.x - c.x, core.camPos.z - c.z) + Math.PI / 2;
  for (let k = 0; k <= steps; k++) {
    const a = a0 + k / steps * turns * Math.PI * 2;
    const base = new THREE.Vector3(c.x + Math.sin(a) * rad, c.y, c.z + Math.cos(a) * rad);
    way.push({ base, elev: top - (top - bottom) * k / steps });
  }
  // saída reta para fora
  const aE = a0 + turns * Math.PI * 2;
  const tan = new THREE.Vector3(Math.cos(aE), 0, -Math.sin(aE));
  const last = way[way.length - 1].base;
  way.push({ base: last.clone().addScaledVector(tan, 0.12), elev: 0.14 });
  rebuild();
  autoJar();
  core.audio.chime([0, 4, 7], 523, 0.12);
}
function autoJar() {
  const p = predictLanding();
  if (p) { placeJar(p); return true; }
  return false;
}
function clearTrack() { way.length = 0; rebuild(); for (const m of marbles) core.scene.remove(m.mesh); marbles.length = 0; jarGroup.clear(); jar = null; updateUI(); }

/* demo pronta para o modo sem câmera */
function demoTrack() {
  clearTrack();
  const T = 0.75;
  const pts = [
    [-0.55, T, -0.22, 0.32], [-0.2, T, -0.27, 0.27], [0.22, T, -0.18, 0.22], [0.5, T, 0.05, 0.17],
    [0.32, T, 0.3, 0.11], [0.02, 0, 0.78, 0.47], [-0.32, 0, 0.92, 0.33], [-0.58, 0, 0.68, 0.22], [-0.38, 0, 0.5, 0.15],
  ];
  for (const p of pts) way.push({ base: new THREE.Vector3(p[0], p[1], p[2]), elev: p[3] });
  rebuild();
  autoJar();
}

/* ---------- som de rolagem contínuo ---------- */
let rollGain = null, rollFilter = null;
function ensureRoll() {
  const A = core.audio; if (rollGain || !A.ctx) return;
  const src = A.ctx.createBufferSource(); src.buffer = A.noise; src.loop = true;
  rollFilter = A.ctx.createBiquadFilter(); rollFilter.type = 'bandpass'; rollFilter.frequency.value = 500; rollFilter.Q.value = 0.8;
  rollGain = A.ctx.createGain(); rollGain.gain.value = 0;
  src.connect(rollFilter); rollFilter.connect(rollGain); rollGain.connect(A.master); src.start();
}

/* ---------- loop ---------- */
const ghostLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 }));
ghostLine.frustumCulled = false; core.scene.add(ghostLine);
const ghostDot = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), new THREE.MeshBasicMaterial({ color: 0x5ef2c2 }));
core.scene.add(ghostDot);

core.on('frame', (dt) => {
  // fila do ×10
  if (dropQueue > 0) { dropT -= dt; if (dropT <= 0 && spawn()) { dropQueue--; dropT = 0.22; } }
  const steps = Math.ceil(dt / SUB);
  const h = dt / steps;
  for (let k = 0; k < steps; k++) {
    for (const m of marbles) { if (m.mode === 'track' && track) stepTrack(m, h); else if (m.mode === 'track') m.mode = 'free'; else stepFree(m, h); }
    collideMarbles();
  }
  let speed = 0;
  for (let i = marbles.length - 1; i >= 0; i--) {
    const m = marbles[i];
    if (m.dead) { core.scene.remove(m.mesh); marbles.splice(i, 1); continue; }
    m.mesh.position.copy(m.pos);
    if (m.mode === 'track') speed += Math.abs(m.v);
  }
  ensureRoll();
  if (rollGain) {
    rollGain.gain.setTargetAtTime(Math.min(0.22, speed * 0.06), core.audio.ctx.currentTime, 0.05);
    rollFilter.frequency.setTargetAtTime(300 + Math.min(1500, speed * 350), core.audio.ctx.currentTime, 0.05);
  }
  // prévia do próximo trecho
  const show = core.aim.ok && !placingJar;
  ghostLine.visible = ghostDot.visible = show;
  if (show) {
    const elev = +$('h').value / 100;
    const top = core.aim.point.clone().addScaledVector(UP, elev);
    const a = ghostLine.geometry.attributes.position;
    const from = way.length ? wp(way.length - 1) : top;
    a.setXYZ(0, from.x, from.y, from.z); a.setXYZ(1, top.x, top.y, top.z); a.setXYZ(2, core.aim.point.x, core.aim.point.y, core.aim.point.z);
    a.needsUpdate = true; ghostDot.position.copy(top);
  }
  if (core.mode === 'ar' && !scanned && core.surfaces.count > 30) { scanned = true; hint('Escolha a altura e toque para colocar o primeiro ponto (o mais alto).', 6000); }
  if (core.mode === 'ar' && core.aim.ok && way.length === 0) core.focus.lerp(core.aim.point, 0.05);
  if (way.length) core.focus.lerp(way[Math.floor(way.length / 2)].base, 0.03);
});
let scanned = false;

/* ---------- interface ---------- */
let hintTimer = 0;
function hint(s, ms = 0) {
  clearTimeout(hintTimer);
  $('hintText').textContent = s; $('hint').classList.toggle('off', !s);
  if (s && ms) hintTimer = setTimeout(() => $('hint').classList.add('off'), ms);
}
function banner(s) { const b = $('banner'); b.textContent = s; b.classList.add('show'); setTimeout(() => b.classList.remove('show'), 1300); }
function updateUI() {
  $('nBalls').textContent = marbles.length;
  $('nJar').textContent = jar ? jar.count : 0;
  $('drop').disabled = $('rain').disabled = !track;
  $('undo').disabled = !way.length; $('clear').disabled = !way.length && !jar;
}
$('h').oninput = () => { $('hv').textContent = $('h').value + ' cm'; };
$('drop').onclick = () => { if (!spawn()) dropQueue++; };
$('rain').onclick = () => { dropQueue += 10; };
$('undo').onclick = () => { way.pop(); rebuild(); };
$('clear').onclick = () => { clearTrack(); $('h').value = 25; $('hv').textContent = '25 cm'; };
$('spiral').onclick = spiral;
$('jar').onclick = () => {
  if (track && autoJar()) { hint('Pote colocado onde a bolinha deve cair. Toque em Pote de novo para escolher o lugar você mesmo.', 4000); placingJar = false; return; }
  placingJar = !placingJar; $('jar').setAttribute('aria-pressed', placingJar);
  hint(placingJar ? 'Toque onde quer o pote.' : '', 2500);
};
$('exit').onclick = () => core.exit();

core.on('enter', mode => {
  clearTrack(); scanned = false; dropQueue = 0;
  $('start').hidden = true; $('hud').hidden = false;
  if (mode === 'preview') {
    demoTrack();
    core.focus.set(0, 0.4, 0.3);
    hint('Toque em Soltar ou ×10. Para montar a sua: Limpar e clique na mesa e no chão. Botão direito (ou dois dedos) gira a câmera.', 9000);
  } else {
    hint('Aponte para a mesa e o chão e mova o celular devagar até aparecerem pontinhos.');
  }
});
core.on('exit', () => { clearTrack(); $('hud').hidden = true; $('start').hidden = false; });

$('go').onclick = async () => {
  const r = await core.startAR();
  if (!r.ok) note('Não deu para abrir o AR neste aparelho. Confira se o Google Play Services para AR está instalado.', true);
};
$('demo').onclick = () => core.startPreview();
function note(s, warn) { $('note').textContent = s; $('note').classList.toggle('warn', !!warn); }
if (!window.isSecureContext) note('Abra esta página por um endereço https para usar o AR.', true);
else if (!navigator.xr) note('Este navegador não tem WebXR. Use o Chrome em um Android compatível com ARCore, ou teste sem câmera.', true);
else navigator.xr.isSessionSupported('immersive-ar').then(ok => {
  $('go').disabled = !ok;
  if (!ok) note('Este aparelho não suporta AR no navegador. Use o Chrome em um Android com ARCore, ou teste sem câmera.', true);
}).catch(() => {});

window.__pista = { core, way, marbles, get track() { return track; }, get jar() { return jar; }, spawn, predictLanding, spiral, demoTrack };
