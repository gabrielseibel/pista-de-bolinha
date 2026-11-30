// ar-core.js — núcleo compartilhado dos projetos AR
// WebXR (immersive-ar + hit-test), modo "sem câmera" com sala virtual,
// mapa de superfícies (o que a câmera já enxergou), áudio sintetizado e vibração.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

const UP = new THREE.Vector3(0, 1, 0);
export const CELL = 0.04;            // tamanho da célula do mapa de superfícies (4 cm)
export const TABLE = { w: 1.4, d: 0.8, y: 0.75, t: 0.04 }; // mesa da sala virtual

export function createCore(opts = {}) {
  const {
    canvas, overlay,
    accent = 0x6ee7ff,
    background = 0x1d1b26,
    wall = 0x3a3646, floorTone = '#7d6450', tableTone = 0x8a5a36,
    previewCam = { pos: [0, 1.35, 1.6], target: [0, 0.55, 0] },
  } = opts;

  /* ---------- eventos ---------- */
  const events = {};
  const on = (n, f) => { (events[n] ||= []).push(f); return core; };
  const emit = (n, ...a) => { const l = events[n]; if (l) for (const f of l) f(...a); };

  /* ---------- renderer / cena ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.01, 60);
  scene.add(camera);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x5a5560, 0.7);
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.castShadow = true;
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  const sc = sun.shadow.camera; sc.left = -1.3; sc.right = 1.3; sc.top = 1.3; sc.bottom = -1.3; sc.near = 0.05; sc.far = 6;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004;
  scene.add(hemi, sun, sun.target);
  const focus = new THREE.Vector3(0, 0.75, 0);
  const sunOffset = new THREE.Vector3(0.9, 2.2, 0.6);
  function updateSun() { sun.position.copy(focus).add(sunOffset); sun.target.position.copy(focus); sun.target.updateMatrixWorld(); }

  /* ---------- sala virtual (modo sem câmera) ---------- */
  const room = new THREE.Group();
  scene.add(room);
  const planks = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = floorTone; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 8; r++) {
      const y = r * 64;
      g.fillStyle = `rgba(0,0,0,${0.05 + (r % 3) * 0.035})`; g.fillRect(0, y, 512, 64);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y, 512, 2);
      const off = (r * 173) % 512;
      g.fillRect(off, y, 2, 64); g.fillRect((off + 256) % 512, y, 2, 64);
      for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(255,255,255,.035)'; g.fillRect(0, y + 8 + k * 9, 512, 1); }
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 7);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: planks, roughness: 0.82 }));
  floorMesh.receiveShadow = true; room.add(floorMesh);
  const wallMat = new THREE.MeshStandardMaterial({ color: wall, roughness: 0.95 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(16, 5), wallMat); back.position.set(0, 2.5, -2.6); back.receiveShadow = true; room.add(back);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(16, 5), wallMat); side.position.set(-3.6, 2.5, 0); side.rotation.y = Math.PI / 2; side.receiveShadow = true; room.add(side);
  const tableMat = new THREE.MeshStandardMaterial({ color: tableTone, roughness: 0.55 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(TABLE.w, TABLE.t, TABLE.d), tableMat);
  tableTop.position.y = TABLE.y - TABLE.t / 2; tableTop.castShadow = tableTop.receiveShadow = true; room.add(tableTop);
  const legH = TABLE.y - TABLE.t, legs = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, legH, 0.05), tableMat);
    l.position.set(sx * (TABLE.w / 2 - 0.07), legH / 2, sz * (TABLE.d / 2 - 0.07)); l.castShadow = true; room.add(l); legs.push(l);
  }
  room.visible = false;
  const roomTargets = [floorMesh, tableTop];

  /* ---------- mapa de superfícies ---------- */
  const surfaces = createSurfaces();
  scene.add(surfaces.group);

  /* ---------- retícula ---------- */
  const reticle = new THREE.Group();
  const rMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false });
  reticle.add(new THREE.Mesh(new THREE.RingGeometry(0.03, 0.037, 48).rotateX(-Math.PI / 2), rMat));
  reticle.add(new THREE.Mesh(new THREE.CircleGeometry(0.006, 16).rotateX(-Math.PI / 2), rMat));
  reticle.renderOrder = 20; reticle.traverse(o => (o.renderOrder = 20));
  reticle.visible = false; scene.add(reticle);

  /* ---------- controles do modo sem câmera ---------- */
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.enablePan = false; controls.minDistance = 0.35; controls.maxDistance = 5; controls.maxPolarAngle = 1.5;
  controls.mouseButtons = { LEFT: -1, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: -1, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.enabled = false;

  /* ---------- estado ---------- */
  let mode = null;            // null | 'ar' | 'preview'
  let session = null, refSpace = null, viewerSpace = null, hitSources = [], transientSrc = null, arInput = null;
  const camPos = new THREE.Vector3(), camDir = new THREE.Vector3(0, 0, -1);
  const aim = { ok: false, point: new THREE.Vector3(), normal: UP.clone() };
  const ptr = { active: false, ray: new THREE.Ray(), hit: null, t0: 0, x0: 0, y0: 0, x: 0, y: 0, moved: 0, kind: 'touch' };
  const tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();

  function setRayFromMatrix(ray, arr) {
    tmpM.fromArray(arr);
    ray.origin.setFromMatrixPosition(tmpM);
    ray.direction.set(0, 0, -1).transformDirection(tmpM);
  }
  function screenRay(ray, x, y) {
    raycaster.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -y / innerHeight * 2 + 1), camera);
    ray.copy(raycaster.ray);
  }
  function previewHit(ray) {
    raycaster.ray.copy(ray);
    const hits = raycaster.intersectObjects(roomTargets, false);
    const h = hits[0];
    if (!h || !h.face) return null;
    tmpN.copy(h.face.normal).transformDirection(h.object.matrixWorld);
    if (tmpN.y > 0.7) return { point: h.point.clone(), normal: UP.clone(), y: h.point.y };
    return null;
  }

  /* ---------- AR ---------- */
  const OFFSETS = [null, [0.22, 0], [-0.22, 0], [0, 0.3], [0, -0.3], [0.16, -0.18], [-0.16, -0.18]];
  async function startAR() {
    audio.init();
    if (!navigator.xr) return { ok: false, reason: 'no-xr' };
    try {
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['dom-overlay'],
        domOverlay: overlay ? { root: overlay } : undefined,
      });
    } catch (err) { session = null; return { ok: false, reason: 'denied', err }; }
    mode = 'ar';
    document.body.classList.add('ar');
    room.visible = false; scene.background = null; controls.enabled = false;
    surfaces.reset('ar');
    try {
      renderer.xr.setReferenceSpaceType('local');
      await renderer.xr.setSession(session);
      refSpace = renderer.xr.getReferenceSpace();
      viewerSpace = await session.requestReferenceSpace('viewer');
      hitSources = [];
      for (const o of OFFSETS) {
        try {
          const opt = { space: viewerSpace };
          if (o && typeof XRRay !== 'undefined') opt.offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: o[0], y: o[1], z: -1, w: 0 });
          else if (o) continue;
          hitSources.push(await session.requestHitTestSource(opt));
        } catch (e) { if (!o) throw e; }
      }
    } catch (err) {
      const s = session; session = null;
      try { await s.end(); } catch (_) {}
      leave();
      return { ok: false, reason: 'setup', err };
    }
    transientSrc = null;
    try { transientSrc = await session.requestHitTestSourceForTransientInput({ profile: 'generic-touchscreen' }); } catch (e) { transientSrc = null; }
    session.addEventListener('selectstart', onSelStart);
    session.addEventListener('selectend', onSelEnd);
    session.addEventListener('end', onSessionEnd);
    aim.ok = false;
    emit('enter', 'ar');
    return { ok: true, domOverlay: !!session.domOverlayState };
  }
  function onSelStart(e) {
    if (ptr.active) return;
    arInput = e.inputSource;
    const pose = e.frame && e.frame.getPose(arInput.targetRaySpace, refSpace);
    if (pose) setRayFromMatrix(ptr.ray, pose.transform.matrix);
    else ptr.ray.set(camPos, camDir);
    ptr.active = true; ptr.t0 = performance.now(); ptr.moved = 0; ptr.kind = 'ar';
    ptr.hit = surfaces.raycast(ptr.ray) || (aim.ok ? { point: aim.point.clone(), normal: UP.clone(), y: aim.point.y } : null);
    ptr.startDir = ptr.ray.direction.clone();
    emit('down', ptr);
  }
  function onSelEnd(e) {
    if (!ptr.active || e.inputSource !== arInput) return;
    ptr.active = false; arInput = null;
    emit('up', ptr);
    if (performance.now() - ptr.t0 < 320 && ptr.moved < 0.06) emit('tap', ptr);
  }
  function onSessionEnd() {
    for (const s of hitSources) s.cancel?.();
    transientSrc?.cancel?.();
    hitSources = []; transientSrc = null; session = null; arInput = null; ptr.active = false;
    leave();
  }
  function arFrame(frame) {
    const vp = frame.getViewerPose(refSpace);
    if (vp) { tmpM.fromArray(vp.transform.matrix); camPos.setFromMatrixPosition(tmpM); camDir.set(0, 0, -1).transformDirection(tmpM); }
    aim.ok = false;
    for (let i = 0; i < hitSources.length; i++) {
      const res = frame.getHitTestResults(hitSources[i]);
      if (!res.length) continue;
      const p = res[0].getPose(refSpace); if (!p) continue;
      tmpM.fromArray(p.transform.matrix);
      tmpV.setFromMatrixPosition(tmpM);
      tmpN.setFromMatrixColumn(tmpM, 1).normalize();
      if (tmpN.y < 0.86) continue;
      const cell = surfaces.add(tmpV.x, tmpV.y, tmpV.z);
      if (i === 0) { aim.ok = true; aim.point.set(tmpV.x, cell ? cell.y : tmpV.y, tmpV.z); }
    }
    if (ptr.active && arInput) {
      if (transientSrc) {
        const tr = frame.getHitTestResultsForTransientInput(transientSrc);
        for (const r of tr) {
          if (r.inputSource !== arInput || !r.results.length) continue;
          const p = r.results[0].getPose(refSpace); if (!p) continue;
          tmpM.fromArray(p.transform.matrix); tmpV.setFromMatrixPosition(tmpM); tmpN.setFromMatrixColumn(tmpM, 1);
          if (tmpN.y > 0.86) surfaces.add(tmpV.x, tmpV.y, tmpV.z);
        }
      }
      const pose = frame.getPose(arInput.targetRaySpace, refSpace);
      if (pose) {
        const before = ptr.ray.direction.clone();
        setRayFromMatrix(ptr.ray, pose.transform.matrix);
        ptr.moved += before.angleTo(ptr.ray.direction);
        ptr.hit = surfaces.raycast(ptr.ray);
        emit('move', ptr);
      }
    }
  }

  /* ---------- modo sem câmera ---------- */
  const pointers = new Set();
  function startPreview() {
    audio.init();
    mode = 'preview';
    document.body.classList.remove('ar');
    room.visible = true; scene.background = new THREE.Color(background);
    surfaces.reset('preview');
    camera.position.fromArray(previewCam.pos); controls.target.fromArray(previewCam.target);
    controls.enabled = true; controls.update();
    aim.ok = false;
    emit('enter', 'preview');
    return { ok: true };
  }
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if (mode !== 'preview') return;
    pointers.add(e.pointerId);
    if (pointers.size > 1) { if (ptr.active) { ptr.active = false; emit('cancel', ptr); } return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    screenRay(ptr.ray, e.clientX, e.clientY);
    ptr.hit = previewHit(ptr.ray);
    updateAimFromPtr();
    ptr.active = true; ptr.t0 = performance.now(); ptr.x0 = ptr.x = e.clientX; ptr.y0 = ptr.y = e.clientY; ptr.moved = 0; ptr.kind = e.pointerType;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    emit('down', ptr);
  });
  canvas.addEventListener('pointermove', e => {
    if (mode !== 'preview') return;
    screenRay(ptr.ray, e.clientX, e.clientY);
    ptr.hit = previewHit(ptr.ray);
    if (!ptr.active && e.pointerType === 'mouse') updateAimFromPtr();
    if (ptr.active && pointers.size === 1) {
      updateAimFromPtr();
      ptr.x = e.clientX; ptr.y = e.clientY;
      ptr.moved = Math.hypot(ptr.x - ptr.x0, ptr.y - ptr.y0) / Math.max(innerWidth, innerHeight);
      emit('move', ptr);
    }
  });
  const endPtr = e => {
    pointers.delete(e.pointerId);
    if (mode !== 'preview' || !ptr.active) return;
    ptr.active = false;
    emit('up', ptr);
    if (performance.now() - ptr.t0 < 350 && ptr.moved < 0.02) emit('tap', ptr);
  };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); if (ptr.active) { ptr.active = false; emit('cancel', ptr); } });
  function updateAimFromPtr() {
    if (ptr.hit) { aim.ok = true; aim.point.copy(ptr.hit.point); } else aim.ok = false;
  }

  function leave() {
    const was = mode;
    mode = null; controls.enabled = false; reticle.visible = false; aim.ok = false;
    document.body.classList.remove('ar');
    room.visible = false;
    emit('exit', was);
  }
  function exit() {
    if (session) session.end().catch(() => onSessionEnd());
    else if (mode) leave();
  }

  /* ---------- áudio e vibração ---------- */
  const audio = createAudio();
  let lastBuzz = 0;
  function buzz(ms = 8) {
    const now = performance.now();
    if (now - lastBuzz < 45 || !navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    lastBuzz = now; try { navigator.vibrate(ms); } catch (_) {}
  }

  /* ---------- loop ---------- */
  let last = performance.now();
  const core = {
    THREE, renderer, scene, camera, controls, room, roomTargets, tableTop, legs, floorMesh,
    surfaces, reticle, aim, ptr, camPos, camDir, focus, sun, audio,
    get mode() { return mode; }, get session() { return session; },
    showReticle: true,
    on, emit, startAR, startPreview, exit, buzz,
    screenRay, previewHit,
    rayFromCamera(x = innerWidth / 2, y = innerHeight / 2) {
      const r = new THREE.Ray();
      if (mode === 'ar') r.set(camPos.clone(), camDir.clone()); else screenRay(r, x, y);
      return r;
    },
  };

  renderer.setAnimationLoop((t, frame) => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (mode === 'ar' && frame) arFrame(frame);
    if (mode === 'preview') { controls.update(); camPos.copy(camera.position); camera.getWorldDirection(camDir); }
    if (mode === 'ar') surfaces.tick(camPos.y);
    updateSun();
    if (mode) emit('frame', dt, now / 1000);
    reticle.visible = !!(mode && core.showReticle && aim.ok);
    if (reticle.visible) {
      reticle.position.copy(aim.point); reticle.position.y += 0.002;
      const s = mode === 'ar' ? THREE.MathUtils.clamp(camPos.distanceTo(aim.point) * 0.6, 0.5, 1.6) : 0.9;
      reticle.scale.setScalar(s);
    }
    if (mode) renderer.render(scene, camera);
  });

  addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  overlay?.addEventListener('beforexrselect', e => { if (e.target.closest('button,input,label,.card,.ui,select')) e.preventDefault(); });

  return core;

  /* ======================================================================
     Mapa de superfícies: células de 4 cm criadas a partir do hit-test.
     No modo sem câmera, devolve a geometria da mesa e do chão virtuais.
     ====================================================================== */
  function createSurfaces() {
    const MAX = 6000;
    const group = new THREE.Group();
    const cols = new Map();
    const cells = [];
    const levels = [];            // [{y, n}] alturas agrupadas
    const L = { cell: [], floor: [], reset: [], box: [] };
    let kind = 'none', floorY = null, lastCamY = 1.3, tickN = 0;

    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
    const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0055, 10).rotateX(-Math.PI / 2), dotMat, MAX);
    dots.count = 0; dots.frustumCulled = false; dots.renderOrder = 3;
    dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const shMat = new THREE.ShadowMaterial({ opacity: 0.34, depthWrite: false });
    const catchers = new THREE.InstancedMesh(new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2), shMat, MAX);
    catchers.count = 0; catchers.frustumCulled = false; catchers.receiveShadow = true;
    const floorCatch = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), shMat);
    floorCatch.receiveShadow = true; floorCatch.visible = false;
    group.add(dots, catchers, floorCatch);
    const cA = new THREE.Color(accent), cF = new THREE.Color(0xffffff), m4 = new THREE.Matrix4();

    function isFloorCell(c) { return floorY !== null && Math.abs(c.y - floorY) < 0.05; }
    function paint(c) {
      m4.makeTranslation(c.x, c.y + 0.0015, c.z);
      dots.setMatrixAt(c.i, m4);
      dots.setColorAt(c.i, isFloorCell(c) ? cF : cA);
      dots.instanceMatrix.needsUpdate = true; if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
    }
    function rebuildCatchers() {
      let n = 0;
      for (const c of cells) {
        if (isFloorCell(c)) continue;
        m4.makeTranslation(c.x, c.y + 0.0008, c.z); catchers.setMatrixAt(n++, m4);
      }
      catchers.count = n; catchers.instanceMatrix.needsUpdate = true;
    }
    function recomputeFloor(force) {
      let nf = null;
      const big = levels.filter(l => l.n >= 18).sort((a, b) => a.y - b.y);
      if (big.length >= 2 && big[big.length - 1].y - big[0].y > 0.3) nf = big[0].y;
      else if (big.length) nf = (lastCamY - big[0].y > 0.95) ? big[0].y : big[0].y - 0.72;
      else if (levels.length) {
        const lo = levels.reduce((a, b) => (a.y < b.y ? a : b));
        nf = (lastCamY - lo.y > 0.95) ? lo.y : Math.min(lo.y - 0.72, lastCamY - 1.35);
      } else nf = lastCamY - 1.35;
      if (force || floorY === null || Math.abs(nf - floorY) > 0.01) {
        floorY = nf;
        floorCatch.position.y = floorY + 0.0005; floorCatch.visible = kind === 'ar';
        for (const c of cells) paint(c);
        rebuildCatchers();
        for (const f of L.floor) f(floorY);
      }
    }
    function levelFor(y) {
      for (const l of levels) if (Math.abs(l.y - y) < 0.03) return l;
      const l = { y, n: 0 }; levels.push(l); return l;
    }
    function add(x, y, z) {
      if (kind !== 'ar') return null;
      const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL), key = ix + ',' + iz;
      let col = cols.get(key);
      if (col) for (const c of col) if (Math.abs(c.y - y) < 0.035) return c;
      if (cells.length >= MAX) return null;
      const lv = levelFor(y);
      const yy = Math.abs(lv.y - y) < 0.012 ? lv.y : y;   // agrupa alturas do mesmo plano
      const c = { x: (ix + 0.5) * CELL, y: yy, z: (iz + 0.5) * CELL, i: cells.length };
      if (!col) cols.set(key, col = []);
      col.push(c); cells.push(c); lv.n++;
      dots.count = cells.length; paint(c);
      if (!isFloorCell(c)) { m4.makeTranslation(c.x, c.y + 0.0008, c.z); catchers.setMatrixAt(catchers.count++, m4); catchers.instanceMatrix.needsUpdate = true; }
      for (const f of L.cell) f(c);
      const b = boxOf(c); for (const f of L.box) f(b);
      if (lv.n === 18 || cells.length % 40 === 0) recomputeFloor();
      return c;
    }
    function boxOf(c) { return { c: [c.x, c.y - 0.012, c.z], h: [CELL / 2, 0.012, CELL / 2] }; }
    function fill(cx, cz, hx, hz, y) {          // garante superfície sob uma área (ex.: base de um prédio)
      if (kind !== 'ar') return;
      for (let x = cx - hx; x <= cx + hx + 1e-6; x += CELL * 0.5) for (let z = cz - hz; z <= cz + hz + 1e-6; z += CELL * 0.5) add(x, y, z);
    }
    function heightAt(x, z, fromY = Infinity) {
      if (kind === 'preview') {
        if (Math.abs(x) <= TABLE.w / 2 && Math.abs(z) <= TABLE.d / 2 && fromY >= TABLE.y - 0.02) return TABLE.y;
        return 0;
      }
      const col = cols.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
      let best = -Infinity;
      if (col) for (const c of col) if (c.y <= fromY + 0.02 && c.y > best) best = c.y;
      if (best > -Infinity) return best;
      return floorY ?? -Infinity;
    }
    function raycast(ray) {
      if (kind === 'preview') return previewHit(ray);
      const o = ray.origin, d = ray.direction;
      if (Math.abs(d.y) < 1e-4) return null;
      const ls = [...levels].sort((a, b) => b.y - a.y);
      for (const l of ls) {
        const t = (l.y - o.y) / d.y; if (t <= 0 || t > 8) continue;
        const x = o.x + d.x * t, z = o.z + d.z * t;
        const col = cols.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
        if (col) for (const c of col) if (Math.abs(c.y - l.y) < 0.035) return { point: new THREE.Vector3(x, c.y, z), normal: UP.clone(), y: c.y };
      }
      if (floorY !== null) {
        const t = (floorY - o.y) / d.y;
        if (t > 0 && t < 10) return { point: new THREE.Vector3(o.x + d.x * t, floorY, o.z + d.z * t), normal: UP.clone(), y: floorY, guess: true };
      }
      return null;
    }
    function boxes() {
      if (kind === 'preview') {
        const out = [{ c: [0, TABLE.y - TABLE.t / 2, 0], h: [TABLE.w / 2, TABLE.t / 2, TABLE.d / 2] }];
        for (const l of legs) out.push({ c: [l.position.x, l.position.y, l.position.z], h: [0.025, legH / 2, 0.025] });
        return out;
      }
      return cells.map(boxOf);
    }
    function reset(k) {
      kind = k; cols.clear(); cells.length = 0; levels.length = 0;
      dots.count = 0; catchers.count = 0; floorY = k === 'preview' ? 0 : null; floorCatch.visible = false;
      group.visible = k === 'ar';
      if (k === 'ar') recomputeFloor(true);
      for (const f of L.reset) f(k);
    }
    function tick(camY) {
      lastCamY = camY;
      if (++tickN % 45 === 0) recomputeFloor();
    }
    return {
      group, dots, add, fill, heightAt, raycast, boxes, reset, tick,
      get floorY() { return floorY ?? 0; },
      get count() { return cells.length; },
      get kind() { return kind; },
      levels, cells,
      setDotsVisible(v) { dots.visible = v; },
      setDotsOpacity(o) { dotMat.opacity = o; },
      on(n, f) { L[n].push(f); },
    };
  }
}

/* ======================================================================
   Áudio sintetizado (sem arquivos): cliques, batidas, explosões, sinos.
   ====================================================================== */
export function createAudio() {
  let ctx = null, master = null, noise = null, comp = null;
  const lastAt = {};
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
      master = ctx.createGain(); master.gain.value = 0.9;
      master.connect(comp); comp.connect(ctx.destination);
      const len = ctx.sampleRate;
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (_) { ctx = null; }
  }
  function limited(key, ms) {
    const now = performance.now();
    if (lastAt[key] && now - lastAt[key] < ms) return true;
    lastAt[key] = now; return false;
  }
  function noiseBurst({ freq = 2500, q = 3, vol = 0.3, dur = 0.04, type = 'bandpass', delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = noise; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }
  function tone({ freq = 800, vol = 0.2, dur = 0.08, type = 'sine', slide = 1, delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  return {
    init, get ctx() { return ctx; }, get master() { return master; }, get noise() { return noise; },
    clack(size = 1, vol = 0.35) {          // dominó batendo
      if (!ctx || limited('clack', 14)) return;
      const f = 3400 / Math.sqrt(size) * (0.9 + Math.random() * 0.2);
      noiseBurst({ freq: f, q: 5, vol: vol, dur: 0.035 + 0.02 * size });
      tone({ freq: f * 0.42, vol: vol * 0.45, dur: 0.05 * Math.sqrt(size), type: 'triangle', slide: 0.8 });
    },
    thud(vol = 0.4, freq = 180) {          // pancada surda
      if (!ctx || limited('thud', 25)) return;
      noiseBurst({ freq, q: 1.2, vol, dur: 0.12, type: 'lowpass' });
      tone({ freq: freq * 0.6, vol: vol * 0.6, dur: 0.12, slide: 0.6 });
    },
    crack(vol = 0.35) {                    // bloco se partindo
      if (!ctx || limited('crack', 30)) return;
      noiseBurst({ freq: 1800, q: 0.8, vol, dur: 0.09, type: 'highpass' });
      noiseBurst({ freq: 600, q: 2, vol: vol * 0.7, dur: 0.14, delay: 0.01 });
    },
    boom(vol = 0.9) {
      if (!ctx || limited('boom', 80)) return;
      noiseBurst({ freq: 400, q: 0.7, vol, dur: 0.7, type: 'lowpass' });
      tone({ freq: 90, vol: vol * 0.8, dur: 0.6, slide: 0.35 });
      noiseBurst({ freq: 3000, q: 0.5, vol: vol * 0.25, dur: 0.18, type: 'highpass' });
    },
    pop(vol = 0.35) {                      // disparo
      if (!ctx || limited('pop', 40)) return;
      tone({ freq: 220, vol, dur: 0.12, slide: 0.45, type: 'triangle' });
      noiseBurst({ freq: 900, q: 1, vol: vol * 0.6, dur: 0.08, type: 'lowpass' });
    },
    tick(freq = 2200, vol = 0.25) {        // bolinha de vidro
      if (!ctx || limited('tick', 18)) return;
      tone({ freq: freq * (0.95 + Math.random() * 0.1), vol, dur: 0.05, type: 'sine' });
      tone({ freq: freq * 2.7, vol: vol * 0.3, dur: 0.03, type: 'sine' });
    },
    ding(freq = 1320, vol = 0.3) {
      if (!ctx || limited('ding' + freq, 60)) return;
      tone({ freq, vol, dur: 0.9, type: 'sine' });
      tone({ freq: freq * 2.01, vol: vol * 0.35, dur: 0.6, type: 'sine' });
      tone({ freq: freq * 3.2, vol: vol * 0.12, dur: 0.35, type: 'sine' });
    },
    chime(notes = [0, 4, 7, 12], base = 660, vol = 0.22) {
      if (!ctx) return;
      notes.forEach((n, i) => tone({ freq: base * Math.pow(2, n / 12), vol, dur: 0.5, delay: i * 0.09 }));
    },
    whoosh(vol = 0.2) {
      if (!ctx || limited('whoosh', 60)) return;
      noiseBurst({ freq: 700, q: 0.6, vol, dur: 0.25, type: 'bandpass' });
    },
  };
}
