// ============================================================
// imports + renderer + scene + room build — part of app.js
// ============================================================
// ============================================================
// APP — scene, Roblox-style character + camera, interaction.
// All visuals are driven by store state (syncVisuals).
// ============================================================
import * as THREE from 'three';
import { store, loadPersisted, restoreDraftBackup } from './core/state.js';
import * as audio from './engine/audio.js';
import * as desktop from './ui/desktop.js';
import * as phoneUI from './ui/phone.js';
import { initDebug, frame as debugFrame, FLAGS } from './utils/debug.js';
import { initIMEWarn, imeWarnFrame } from './utils/imewarn.js';
import { createFPSController } from './utils/fpscontroller.js';

// Modular Object Modules
import {
  mat, box, cyl, interactives, colliders, makeInteractive, addCollider,
  createRoom, ROOM, ambient, hemi, sun,
  createFurniture, DESK, CHAIR_POS, chair, win, wardrobe, wdDoorL, wdDoorR, ceilFan, fanRotor, ledTube, ledLight, ledTube2, ledLight2, ledBar, ledBar2, ac, acFlap, acLED,
  createBed, BED_POS, bed, bedOutlet,
  createLamp, lamp, lampBulb, lampSpot, lampHead,
  createClock, wallClock, clockHourHand, clockMinHand, clockSecHand, clockHourShadow, clockMinShadow, clockSecShadow, updateWallClock,
  createPCSetup, pc, monitor, keyboard, mouse3d, screenMesh, screenLight, monLED, pcLED, fanBlades, pcButton, ethPortGlow, gpuGlow, gpuFans, rgbStrip, screenCanvas, sctx, screenTex,
  createBoxesAndDecorations, plant, shelf, toybox, tbLid, toysGroup, toyboxCol, book, bookOpen, bookPage, bookPages, pageCanvasL, pageCanvasR, pageTexL, pageTexR, coverL, coverR, pageL, pageR, refreshToyboxCol, updateBookVisual,
  createPowerStrip, strip, stripSwitch, stripLED,
  createRouter, router, routerLEDpwr, routerLEDnet, ethGroup, ethPlug, rebuildEthernet,
  createPhone, phone, phoneScreenMesh
} from './objects/index.js';

// ---------------- renderer / scene / camera ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });

const quality = { max: Math.min(devicePixelRatio, 1.75), pr: Math.min(devicePixelRatio, 1.5), ema: 16, slow: 0, mode: 'auto' };
renderer.setPixelRatio(quality.pr);
function adaptQuality(frameMs, dt) {
  if (quality.mode !== 'auto') return;
  quality.ema += (frameMs - quality.ema) * 0.05;
  if (quality.ema > 25) quality.slow += dt; else quality.slow = 0;
  if (quality.slow > 3 && quality.pr > 0.75) {
    quality.pr = Math.max(0.75, +(quality.pr - 0.25).toFixed(2));
    renderer.setPixelRatio(quality.pr);
    quality.slow = -6;
  }
}
window.__Q = quality;
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

renderer.shadowMap.autoUpdate = false;
let shadowFrames = 4;
function dirtyShadows(n = 2) { if (n > shadowFrames) shadowFrames = n; }
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.getElementById('c').appendChild(renderer.domElement);
renderer.domElement.tabIndex = -1;
renderer.domElement.setAttribute('aria-label', 'Căn phòng 3D');

const scene = new THREE.Scene();
const DEFAULT_FOV = 60;
const camera = new THREE.PerspectiveCamera(DEFAULT_FOV, innerWidth / innerHeight, 0.05, 30);
function viewFov(base) {
  const scale = Math.max(1, 1.09 / camera.aspect);
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(base / 2)) * scale));
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = viewFov(fovTarget);
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------- BUILD ROOM & ALL OBJECTS ----------------
const hallway = createRoom(scene);
createFurniture(scene, ROOM);
createBed(scene, ROOM);
createLamp(scene, DESK);
createClock(scene, ROOM);
createPCSetup(scene, DESK);
createBoxesAndDecorations(scene, ROOM, DESK);
createPowerStrip(scene, DESK, ROOM, pc);
createRouter(scene, DESK, pc);
createPhone(scene, DESK);
const plantStart = plant.position.clone();

// ---------------- PLAYER & CAMERA CONTROLLER ----------------
const player = {
  pos: new THREE.Vector3(0.8, 0, 0.7),
  vy: 0,
  grounded: true,
};
const spawn = player.pos.clone();
const spawnYaw = Math.PI * 1.052, spawnPitch = 0.25;
const cam = { yaw: spawnYaw, pitch: spawnPitch, sens: 1 };
const EYE = 1.45;
let pose = 'free';
let poseAnim = null;
const sleepFade = document.createElement('div');
sleepFade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity 1.1s;z-index:28';
document.body.appendChild(sleepFade);
const resetRoom = document.getElementById('resetRoom');
const gearPanel = document.getElementById('gearPanel');
const btnStand = document.getElementById('btnStand');
const btnDropPaper = document.getElementById('btnDropPaper');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const isDeviceOpen = () => desktop.isOpen() || phoneUI.isOpen();

const ctrl = createFPSController({
  camera, cam, player, collide, EYE,
  isUIOpen: () => isDeviceOpen() || resetRoom.open || gearPanel.contains(document.activeElement),
  getPose: () => pose,
  hasPoseAnim: () => !!poseAnim,
});
const keys = ctrl.keys;
ctrl.syncFromCam();
document.querySelectorAll('#touchMove [data-move]').forEach(button => {
  button.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    renderer.domElement.focus({ preventScroll: true });
    button.setPointerCapture(e.pointerId);
    ctrl.setKey(button.dataset.move, true);
  };
  button.onlostpointercapture = () => ctrl.setKey(button.dataset.move, false);
});

// ---------------- MOUSE LOOK ----------------
const MOVABLE = { chair: true, toybox: true, plant: true };
let dragging = false, downPos = null;
let activePointer = null, lookMoved = false;
let locked = false;
let cursorX = 0, cursorY = 0, cursorDirty = false;
const btnLook = document.getElementById('btnLook');

const crosshair = document.createElement('div');
crosshair.id = 'roomCrosshair';
crosshair.style.cssText = 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;' +
  'border-radius:50%;background:rgba(255,255,255,.9);box-shadow:0 0 4px rgba(0,0,0,.8);z-index:24;display:none;pointer-events:none';
document.body.appendChild(crosshair);

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  btnLook.setAttribute('aria-pressed', String(locked));
  crosshair.style.display = locked ? 'block' : 'none';
  lastCursor = renderer.domElement.style.cursor = locked ? 'none' : 'default';
  cursorDirty = true;
  if (locked) toast('Chuột đã khóa. Nhấn Esc để thả chuột.');
});
btnLook.hidden = !renderer.domElement.requestPointerLock;
btnLook.onclick = () => {
  if (locked) { exitLock(); return; }
  if (pose !== 'free') return;
  closeGear();
  renderer.domElement.focus({ preventScroll: true });
  renderer.domElement.requestPointerLock()?.catch(() => {});
};
document.addEventListener('pointerlockerror', () => toast('Không khóa được chuột. Kéo để nhìn quanh.'));
document.addEventListener('mousemove', e => {
  if (!locked || isDeviceOpen()) return;
  ctrl.addLook(e.movementX || 0, e.movementY || 0);
});
function exitLock() { if (locked) document.exitPointerLock(); }
let grabbing = null;
let curtainDrag = null;
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const planeHit = new THREE.Vector3();

renderer.domElement.addEventListener('pointerdown', e => {
  if ((e.button !== 0 && e.button !== 2) || activePointer !== null) return;
  renderer.domElement.focus({ preventScroll: true });
  closeGear();
  if (locked) {
    if (e.button !== 0) return;
    audio.unlock();
    const res = pick({ clientX: innerWidth / 2, clientY: innerHeight / 2 });
    if (res) handleClick(res.group.userData.id, res);
    else dropPaper();
    return;
  }
  activePointer = e.pointerId;
  lookMoved = false;
  downPos = [e.clientX, e.clientY];
  cursorX = e.clientX; cursorY = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (_) {}
  const res = pick(e);
  if (res?.group.userData.id === 'sittingCurtains' && pose === 'free' && e.button === 0) {
    const anchor = res.group.position.clone().project(camera);
    const center = hallway.curtainCenter.clone().project(camera);
    const span = (center.x - anchor.x) * innerWidth / 2;
    curtainDrag = { span, offset: 0, start: Math.abs(res.group.scale.x) };
    clearHover();
    renderer.domElement.style.cursor = 'grabbing';
    return;
  }
  if (res && MOVABLE[res.group.userData.id] && pose === 'free' && e.button === 0) {
    grabbing = {
      id: res.group.userData.id,
      group: res.group,
      moved: false,
      offset: res.group.position.clone().sub(
        rayToFloor(e) || res.group.position.clone()),
    };
    renderer.domElement.style.cursor = 'grabbing';
    return;
  }
  dragging = true;
});

function rayToFloor(e) {
  ptr.x = (e.clientX / innerWidth) * 2 - 1;
  ptr.y = -(e.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ptr, camera);
  return ray.ray.intersectPlane(floorPlane, planeHit) ? planeHit.clone() : null;
}

renderer.domElement.addEventListener('pointermove', e => {
  if (activePointer !== null && activePointer !== e.pointerId) return;
  if (curtainDrag) {
    curtainDrag.offset = e.clientX - downPos[0];
    return;
  }
  if (grabbing) {
    if (!(e.buttons & 1)) { grabbing = null; renderer.domElement.style.cursor = 'default'; return; }
    const p = rayToFloor(e);
    if (p) {
      const g = grabbing.group;
      const np = p.add(grabbing.offset);
      np.x = THREE.MathUtils.clamp(np.x, -ROOM.w / 2 + 0.45, ROOM.w / 2 - 0.45);
      np.z = THREE.MathUtils.clamp(np.z, -ROOM.d / 2 + 0.45, ROOM.d / 2 - 0.45);
      if (np.distanceTo(g.position) > 0.005) grabbing.moved = true;
      g.position.x = np.x; g.position.z = np.z;
      if (grabbing.id === 'toybox') refreshToyboxCol();
    }
    return;
  }
  if (dragging && !(e.buttons & 3)) { dragging = false; downPos = null; }
  if (dragging && downPos) {
    lookMoved ||= Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 6;
    if (lookMoved) ctrl.addLook(cursorX - e.clientX, cursorY - e.clientY);
    cursorX = e.clientX; cursorY = e.clientY;
    if (hovered) { setEmissive(hovered, false); hovered = null; tip.classList.add('hidden'); }
    if (lastCursor !== 'grabbing') { renderer.domElement.style.cursor = 'grabbing'; lastCursor = 'grabbing'; }
    return;
  }
  if (e.pointerType !== 'touch') {
    cursorX = e.clientX; cursorY = e.clientY; cursorDirty = true;
  }
});
renderer.domElement.addEventListener('pointerleave', clearHover);
renderer.domElement.addEventListener('lostpointercapture', e => {
  if (activePointer !== e.pointerId) return;
  activePointer = null; dragging = false; downPos = null; grabbing = null;
  curtainDrag = null;
  lastCursor = renderer.domElement.style.cursor = 'default';
});
renderer.domElement.addEventListener('pointerup', e => {
  if (activePointer !== e.pointerId) return;
  activePointer = null;
  lastCursor = renderer.domElement.style.cursor = 'default';
  if (e.pointerType !== 'touch') {
    cursorX = e.clientX; cursorY = e.clientY; cursorDirty = true;
  }
  if (curtainDrag !== null) {
    const slide = e.clientX - downPos[0];
    const direction = Math.sign(curtainDrag.span);
    curtainDrag = null;
    downPos = null;
    audio.unlock();
    if (Math.abs(slide) > 6) setCurtains(slide * direction > 0);
    else setCurtains(!store.get().sittingCurtains.closed);
    return;
  }
  if (grabbing) {
    const wasMoved = grabbing.moved;
    const id = grabbing.id;
    grabbing = null;
    renderer.domElement.style.cursor = 'default';
    downPos = null;
    if (!wasMoved) {
      audio.unlock();
      const res = pick(e);
      if (res) handleClick(res.group.userData.id, res);
    } else {
      audio.click(380, 0.05, 0.15);
      if (id === 'chair') { CHAIR_POS.copy(chair.position); }
    }
    return;
  }
  dragging = false;
  if (!downPos) return;
  const moved = Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]);
  downPos = null;
  if (lookMoved || moved > 6 || e.button !== 0) return;
  audio.unlock();
  const res = pick(e);
  if (res) handleClick(res.group.userData.id, res);
  else dropPaper(e.clientX, e.clientY);
});
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());

let fovTarget = DEFAULT_FOV;
camera.fov = viewFov(fovTarget);
camera.updateProjectionMatrix();
renderer.domElement.addEventListener('wheel', e => {
  e.preventDefault();
  const step = e.deltaMode === 1 ? e.deltaY / 3
             : e.deltaMode === 2 ? e.deltaY
             : e.deltaY / 100;
  fovTarget = THREE.MathUtils.clamp(fovTarget + step * 3, 42, 72);
}, { passive: false });

// Collision check
let collisionHits = 0;
function collide(p, r = 0.24) {
  if (!FLAGS.collision) return;
  collisionHits = 0;
  const contain = () => {
    p.x = THREE.MathUtils.clamp(p.x, hallway.minX + 0.12 + r, ROOM.w / 2 - 0.12 - r);
    p.z = THREE.MathUtils.clamp(p.z, hallway.minZ + 0.12 + r, hallway.maxZ - 0.12 - r);
  };
  contain();
  for (let iter = 0; iter < 4; iter++) {
    let corrected = false;
    for (const c of colliders) {
      const nx = THREE.MathUtils.clamp(p.x, c.minX, c.maxX);
      const nz = THREE.MathUtils.clamp(p.z, c.minZ, c.maxZ);
      const dx = p.x - nx, dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        collisionHits++;
        corrected = true;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          p.x = nx + dx / d * r; p.z = nz + dz / d * r;
        } else {
          const pushL = p.x - c.minX + r, pushR = c.maxX - p.x + r;
          const pushB = p.z - c.minZ + r, pushF = c.maxZ - p.z + r;
          const m = Math.min(pushL, pushR, pushB, pushF);
          if (m === pushL) p.x = c.minX - r;
          else if (m === pushR) p.x = c.maxX + r;
          else if (m === pushB) p.z = c.minZ - r;
          else p.z = c.maxZ + r;
        }
      }
    }
    contain();
    if (!corrected) break;
  }
}

// Pose camera
function updatePoseCamera(dt) {
  if (poseAnim) {
    poseAnim.t += dt;
    const k = Math.min(1, poseAnim.t / poseAnim.dur);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    camera.position.lerpVectors(poseAnim.camFrom, poseAnim.camTo, e);
    camera.quaternion.slerpQuaternions(poseAnim.qFrom, poseAnim.qTo, e);
    if (k >= 1) { const cb = poseAnim.onDone; poseAnim = null; if (cb) cb(); }
    return;
  }
  if (pose === 'sleeping') return;
  if (pose === 'sitting') {
    camera.position.set(CHAIR_POS.x, 1.15, CHAIR_POS.z - 0.05);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(-cam.pitch, cam.yaw + Math.PI, 0);
  }
}

function animatePoseCam(toPos, lookAt, dur, onDone) {
  const qFrom = camera.quaternion.clone();
  const m = new THREE.Matrix4().lookAt(toPos, lookAt, new THREE.Vector3(0, 1, 0));
  const qTo = new THREE.Quaternion().setFromRotationMatrix(m);
  poseAnim = { camFrom: camera.position.clone(), camTo: toPos.clone(), qFrom, qTo, t: 0,
    dur: reducedMotion.matches ? 0 : dur, onDone };
}

function sitDown() {
  if (pose !== 'free') return;
  pose = 'sitting';
  exitLock();
  btnStand.textContent = 'Đứng dậy';
  btnStand.classList.remove('hidden');
  cam.yaw = Math.PI;
  cam.pitch = 0.12;
  const eye = new THREE.Vector3(CHAIR_POS.x, 1.15, CHAIR_POS.z - 0.05);
  const look = new THREE.Vector3(DESK.x, DESK.y + 0.5, DESK.z - 0.18);
  animatePoseCam(eye, look, 0.9, () =>
    toast('🪑 Đã ngồi vào bàn — Esc để đứng dậy'));
}

function runPoseSeq(steps, onDone) {
  let i = 0;
  const next = () => {
    if (i >= steps.length) { if (onDone) onDone(); return; }
    const s = steps[i++];
    animatePoseCam(s.pos, s.look, s.dur, next);
  };
  next();
}

let sleepTimer;
function goToSleep() {
  if (pose !== 'free') return;
  pose = 'sleeping';
  exitLock();
  btnStand.textContent = 'Thức dậy';
  btnStand.classList.remove('hidden');
  const bedsideX = BED_POS.x - 1.05;
  const sitZ = BED_POS.z + 0.35;
  const stand  = { pos: new THREE.Vector3(bedsideX, player.pos.y + EYE, sitZ),
                   look: new THREE.Vector3(BED_POS.x, 0.6, BED_POS.z + 0.5), dur: 0 };
  const walkDur = Math.max(0.4, camera.position.distanceTo(stand.pos) / 2.4);
  const sit = { pos: new THREE.Vector3(BED_POS.x - 0.45, 0.95, sitZ),
                look: new THREE.Vector3(BED_POS.x - 0.45, 0.9, sitZ - 1.2), dur: 0.8 };
  const recline = { pos: new THREE.Vector3(BED_POS.x - 0.36, 0.72, BED_POS.z + 0.62),
                    look: new THREE.Vector3(BED_POS.x - 0.3, 2.0, BED_POS.z + 0.1), dur: 0.9 };
  const onPillow = { pos: new THREE.Vector3(BED_POS.x - 0.36, 0.58, BED_POS.z + 0.75),
                     look: new THREE.Vector3(BED_POS.x - 0.36, 3.0, BED_POS.z + 0.55), dur: 0.7 };
  runPoseSeq([
    { pos: stand.pos, look: stand.look, dur: walkDur },
    sit, recline, onPillow,
  ], () => {
    sleepFade.style.opacity = '1';
    sleepTimer = setTimeout(() => {
      if (pose !== 'sleeping') return;
      store.set(s => { s.time = s.time === 'day' ? 'night' : 'day'; });
      const t = store.get().time;
      sleepTimer = setTimeout(() => {
        if (pose !== 'sleeping') return;
        sleepFade.style.opacity = '0';
        toast(t === 'night'
          ? '😴 Bạn ngủ một giấc… giờ là ban đêm. Esc để dậy.'
          : '🌅 Bạn ngủ tới sáng. Esc để dậy.');
      }, 900);
    }, 1300);
  });
}

let waking = false;
function wakeUp() {
  if (pose !== 'sleeping' || waking) return;
  clearTimeout(sleepTimer);
  waking = true;
  sleepFade.style.opacity = '0';
  const bedsideX = BED_POS.x - 1.05;
  const sitUp  = { pos: new THREE.Vector3(BED_POS.x - 0.4, 0.95, BED_POS.z + 0.45),
                   look: new THREE.Vector3(BED_POS.x - 1.6, 0.8, BED_POS.z + 0.3), dur: 0.8 };
  const swing  = { pos: new THREE.Vector3(BED_POS.x - 0.7, 1.05, BED_POS.z + 0.35),
                   look: new THREE.Vector3(BED_POS.x - 2.2, 0.9, BED_POS.z + 0.2), dur: 0.6 };
  const stand  = { pos: new THREE.Vector3(bedsideX, EYE, BED_POS.z + 0.3),
                   look: new THREE.Vector3(bedsideX - 1.5, EYE - 0.1, BED_POS.z), dur: 0.6 };
  runPoseSeq([sitUp, swing, stand], () => {
    pose = 'free';
    btnStand.classList.add('hidden');
    waking = false;
    player.pos.set(bedsideX, 0, BED_POS.z + 0.3);
    handoffCameraToController();
  });
}

const _handoffEuler = new THREE.Euler(0, 0, 0, 'YXZ');
function handoffCameraToController() {
  _handoffEuler.setFromQuaternion(camera.quaternion);
  cam.yaw = _handoffEuler.y - Math.PI;
  cam.pitch = -_handoffEuler.x;
  ctrl.syncFromCam();
}
function standUp() {
  if (pose === 'sleeping') { wakeUp(); return; }
  if (pose === 'sitting') {
    if (poseAnim) return;
    const upPos = new THREE.Vector3(CHAIR_POS.x, EYE, CHAIR_POS.z + 0.75);
    const look  = new THREE.Vector3(DESK.x, DESK.y + 0.5, DESK.z - 0.18);
    animatePoseCam(upPos, look, 0.7, () => {
      pose = 'free';
      btnStand.classList.add('hidden');
      player.pos.set(CHAIR_POS.x, 0, CHAIR_POS.z + 0.75);
      handoffCameraToController();
    });
    return;
  }
  pose = 'free';
  poseAnim = null;
  sleepFade.style.opacity = '0';
  handoffCameraToController();
}

// ---------------- OBJECT META ----------------
const META = {
  lamp:    { name: 'Đèn bàn',    hint: (s, d) => !d.powered.lamp ? 'không có điện — bật ổ cắm trước' : (s.lamp.on ? 'click để tắt' : 'click để bật') },
  pc:      { name: 'PC — RTX 5070 Ti', hint: (s, d) => !d.powered.pc ? 'không có điện — bật ổ cắm trước' : ({ OFF: 'click nút nguồn để bật', BOOTING: 'đang khởi động…', ON: 'click để tắt máy', SHUTTING_DOWN: 'đang tắt…' }[s.pc.power]) },
  monitor: { name: 'Màn hình',   hint: (s, d) => d.screen === 'DESKTOP' ? 'bấm để dùng máy tính' : d.powered.monitor && s.pc.sleeping ? 'bấm để đánh thức PC' : d.screen === 'NOSIGNAL' ? 'hãy bật thùng PC' : d.screen === 'DARK' ? 'hãy bật ổ điện dưới bàn' : 'đang xử lý…' },
  keyboard:{ name: 'Bàn phím',   hint: (s, d) => d.pcOn ? 'click để dùng máy tính' : 'PC đang tắt' },
  mouse:   { name: 'Chuột',      hint: (s, d) => d.pcOn ? 'click để dùng máy tính' : 'PC đang tắt' },
  router:  { name: 'Router',     hint: s => s.router.on ? 'click để tắt (cả phòng mất mạng)' : 'click để bật Wi-Fi & mạng dây' },
  ethernet:{ name: 'Dây Ethernet', hint: s => s.ethernet.plugged ? 'click để rút khỏi PC' : 'click để cắm lại vào PC' },
  strip:   { name: 'Ổ điện',     hint: s => s.strip.on ? 'click để ngắt điện toàn bộ bàn' : 'click để cấp điện (PC, màn hình, đèn)' },
  phone:   { name: 'Điện thoại', hint: () => 'click để cầm lên' },
  book:    { name: 'Quyển sách', hint: () => bookOpen ? 'click nửa trái/phải để lật trang · Esc để gấp' : 'click để mở sách' },
  window:  { name: 'Cửa sổ',     hint: s => s.window.open ? 'click để đóng' : 'click để mở' },
  roomDoor: { name: 'Cửa phòng học', hint: s => s.roomDoor.open ? 'Bấm để đóng cửa' : 'Bấm để mở ra hành lang tầng 2' },
  bathroomDoor: { name: 'Cửa nhà vệ sinh', hint: s => s.bathroomDoor.open ? 'Bấm để đóng cửa' : 'Bấm để mở cửa' },
  sittingDoor: { name: 'Cửa phòng sofa', hint: s => s.sittingDoor.open ? 'Bấm để đóng cửa' : 'Bấm để mở cửa' },
  sittingLightSwitch: { name: 'Công tắc đèn phòng sofa', hint: s => s.sittingLight.on ? 'Bấm để tắt đèn' : 'Bấm để bật đèn' },
  sittingFan: { name: 'Quạt trần phòng sofa', hint: s => s.sittingFan.on ? 'Bấm để tắt quạt' : 'Bấm để bật quạt' },
  sittingCurtains: { name: 'Rèm cửa sổ', hint: s => s.sittingCurtains.closed ? 'Kéo ra hai bên hoặc bấm để mở' : 'Kéo về giữa hoặc bấm để khép' },
  bathPaper: { name: 'Cuộn giấy vệ sinh', hint: s => s.bathPaper.carried ? 'Ngắm mặt bàn, kệ hoặc sàn rồi nhấn F' : 'Bấm để cầm lên' },
  paperDispenser: { name: 'Hộp giấy vệ sinh', hint: s => s.bathPaper.carried ? 'Bấm để trả cuộn giấy vào hộp' : 'Bấm để lấy một cuộn giấy' },
  balconyDoor: { name: 'Cửa ra ban công', hint: s => s.balconyDoor.open ? 'Bấm để đóng cửa' : 'Bấm để ra ban công' },
  laundryDoor: { name: 'Cửa phòng giặt', hint: s => s.laundryDoor.open ? 'Bấm để đóng cửa' : 'Bấm để mở cửa' },
  chair:   { name: 'Ghế',        hint: () => pose === 'sitting' ? 'đang ngồi · Esc để đứng dậy' : 'click để ngồi · giữ + kéo để di chuyển ghế' },
  plant:   { name: 'Chậu cây',   hint: () => 'giữ + kéo để di chuyển chậu cây' },
  bed:     { name: 'Giường',     hint: () => pose === 'sleeping' ? 'đang ngủ · Esc để dậy' : 'click để lên giường đi ngủ' },
  ac:      { name: 'Điều hòa Mitsubishi', hint: s => s.ac.on ? 'click để tắt' : 'click để bật' },
  shelf:   { name: 'Tủ sách',    hint: () => 'giá sách — quyển đỏ trên bàn đọc được' },
  wardrobe:{ name: 'Tủ quần áo', hint: s => s.wardrobe.open ? 'click để đóng cửa tủ' : 'click để mở cửa tủ' },
  toybox:  { name: 'Hộp đồ chơi', hint: s => (s.toybox.open ? 'click để đậy nắp' : 'click để mở nắp') + ' · giữ + kéo để di chuyển' },
  fan:     { name: 'Quạt trần',  hint: s => s.fan.on ? 'click để tắt quạt' : 'click để bật quạt' },
  ledbar:  { name: 'Đèn LED phòng (trên giường)', hint: s => s.ledbar.on ? 'click để tắt' : 'click để bật — chiếu sáng cả phòng' },
  ledbar2: { name: 'Đèn LED bàn học', hint: s => s.ledbar2.on ? 'click để tắt' : 'click để bật — chiếu sáng bàn học' },
  bedoutlet:{ name: 'Ổ cắm cạnh giường', hint: () => 'ổ điện âm tường — đang cắm sạc điện thoại' },
};

// ---------------- PICK / HOVER ----------------
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
const tip = document.getElementById('tip');
const toastEl = document.getElementById('toast');
let hovered = null, toastTimer = null;

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}
function setEmissive(group, on) {
  group.traverse(o => {
    if (o.isMesh && o.material && o.material.emissive !== undefined) {
      if (on) {
        if (o.userData._e === undefined) o.userData._e = o.material.emissive.getHex();
        o.material.emissive.setHex(0x0d0d08);
      } else if (o.userData._e !== undefined) {
        o.material.emissive.setHex(o.userData._e);
        delete o.userData._e;
      }
    }
  });
}
function pick(e) {
  camera.updateMatrixWorld();
  ptr.x = (e.clientX / innerWidth) * 2 - 1;
  ptr.y = -(e.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(interactives, true);
  if (!hits.length) return null;
  const wallHit = ray.intersectObjects(hallway.blockers, false)[0];
  for (const h of hits) {
    if (wallHit && h.distance > wallHit.distance) break;
    let o = h.object;
    while (o && !o.userData.id) o = o.parent;
    if (o === hallway.bathPaper && !o.visible) continue;
    if (o) return { group: o, point: h.point };
  }
  return null;
}

let hoverTimer = 0;
let lastTipHTML = '', lastCursor = '';
const movementKeyHeld = () => ctrl.movementKeyHeld();
function clearHover() {
  cursorDirty = false;
  if (hovered) { setEmissive(hovered, false); hovered = null; }
  tip.classList.add('hidden');
}
function updateHover(t) {
  if (!FLAGS.hover || isDeviceOpen() || resetRoom.open) { clearHover(); return; }
  if (dragging || grabbing) return;
  if (movementKeyHeld()) { if (!tip.classList.contains('hidden')) tip.classList.add('hidden'); return; }
  if (!locked && !cursorDirty) return;
  if (t - hoverTimer < 0.1) return;
  hoverTimer = t; cursorDirty = false;
  const px = locked ? innerWidth / 2 : cursorX;
  const py = locked ? innerHeight / 2 : cursorY;
  const res = pick({ clientX: px, clientY: py });
  const g = res ? res.group : null;
  if (hovered !== g) {
    if (hovered) setEmissive(hovered, false);
    hovered = g;
    if (hovered) setEmissive(hovered, true);
  }
  const wantCursor = locked ? 'none' : (hovered ? 'pointer' : 'default');
  if (wantCursor !== lastCursor) { renderer.domElement.style.cursor = wantCursor; lastCursor = wantCursor; }
  if (hovered) {
    const m = META[hovered.userData.id];
    const s = store.get(), d = store.derived();
    const html = `<b>${m.name}</b><br><small>${m.hint(s, d)}</small>`;
    if (html !== lastTipHTML) { tip.innerHTML = html; lastTipHTML = html; }
    tip.classList.remove('hidden');
    const left = px + 14 + tip.offsetWidth > innerWidth ? px - 14 - tip.offsetWidth : px + 14;
    const top = py + 14 + tip.offsetHeight > innerHeight ? py - 14 - tip.offsetHeight : py + 14;
    tip.style.left = Math.max(8, left) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  } else { tip.classList.add('hidden'); lastTipHTML = ''; }
}

// ---------------- CLICK ACTIONS ----------------
let bootTimer = null, shutTimer = null;
function setCurtains(closed) {
  if (closed === store.get().sittingCurtains.closed) return;
  audio.click();
  store.set(s => { s.sittingCurtains.closed = closed; });
}

function paperSpots(paper) {
  if (Number.isFinite(paper.x) && Number.isFinite(paper.z)) return [...paper.spots, [paper.x, paper.z]];
  return paper.spots;
}

function dropPaper(clientX = innerWidth / 2, clientY = innerHeight / 2) {
  if (!store.get().bathPaper.carried || isDeviceOpen() || resetRoom.open) return;
  camera.updateMatrixWorld();
  ptr.set(clientX / innerWidth * 2 - 1, 1 - clientY / innerHeight * 2);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObject(scene, true).find(({ object, face }) => {
    if (!object.isMesh || !face) return false;
    for (let parent = object; parent; parent = parent.parent) {
      if (!parent.visible || parent === hallway.bathPaper) return false;
    }
    const material = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
    return material.visible && (material.depthWrite || hallway.blockers.includes(object));
  });
  const normal = hit?.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld));
  if (!hit || hit.distance > 3 || normal.y < 0.85) {
    toast('Ngắm vào mặt bàn, mặt kệ hoặc sàn ở gần để đặt giấy.');
    return;
  }
  const { x, y, z } = hit.point;
  store.set(s => {
    s.bathPaper = { carried: false, x: null, z: null, spots: [...paperSpots(s.bathPaper), [x, z, y]] };
  });
  toast('Đã đặt cuộn giấy xuống.');
}
btnDropPaper.onclick = () => dropPaper();

function handleClick(id, res) {
  const s = store.get(), d = store.derived();
  const door = hallway.doors.find(door => door.id === id);
  if (door) {
    if (hallway.doors.some(part => part.id === id && !part.canMove(player.pos, 0.24))) {
      toast(`Lùi khỏi cánh cửa để ${s[id].open ? 'đóng' : 'mở'}.`);
      return;
    }
    audio.click();
    store.set(st => { st[id].open = !st[id].open; });
    return;
  }
  switch (id) {
    case 'sittingCurtains':
      setCurtains(!s.sittingCurtains.closed);
      break;
    case 'paperDispenser': {
      if (camera.position.distanceTo(res.point) >= 1.85) { toast('Lại gần hộp giấy.'); break; }
      const returning = s.bathPaper.carried;
      store.set(st => { st.bathPaper.carried = !returning; });
      toast(returning ? 'Đã trả cuộn giấy vào hộp.' : 'Đã lấy giấy. Ngắm bề mặt rồi nhấn F để đặt.');
      break;
    }
    case 'bathPaper':
      if (res.group === hallway.bathPaper) dropPaper();
      else if (s.bathPaper.carried) toast('Đặt hoặc trả cuộn đang cầm trước.');
      else if (camera.position.distanceTo(res.point) < 1.85) {
        const index = res.group.userData.paperIndex;
        store.set(st => {
          st.bathPaper = { carried: true, x: null, z: null, spots: paperSpots(st.bathPaper).filter((_, i) => i !== index) };
        });
        toast('Đang cầm cuộn giấy.');
      } else toast('Lại gần cuộn giấy để cầm lên.');
      break;
    case 'sittingLightSwitch':
      audio.switchClick();
      store.set(st => { st.sittingLight.on = !st.sittingLight.on; });
      break;
    case 'sittingFan':
      audio.switchClick();
      store.set(st => { st.sittingFan.on = !st.sittingFan.on; });
      break;
    case 'strip':
      audio.switchClick();
      store.set(st => { st.strip.on = !st.strip.on; });
      toast(store.get().strip.on ? '⚡ Ổ điện: ON — bàn làm việc có điện' : '⚡ Ổ điện: OFF — mọi thiết bị cắm vào đều mất điện');
      break;
    case 'lamp':
      audio.lampClick();
      if (!d.powered.lamp) { toast('Đèn không có điện — bật ổ điện dưới sàn trước.'); break; }
      store.set(st => { st.lamp.on = !st.lamp.on; });
      break;
    case 'pc': {
      if (!d.powered.pc) { toast('PC không có điện — bật ổ điện dưới sàn trước.'); break; }
      const pw = s.pc.power;
      if (pw === 'OFF') {
        audio.switchClick();
        store.set(st => { st.pc.power = 'BOOTING'; });
        toast('Đang khởi động PC…');
        clearTimeout(bootTimer);
        bootTimer = setTimeout(() => {
          if (store.get().pc.power === 'BOOTING') {
            store.set(st => { st.pc.power = 'ON'; });
            audio.bootBeep();
            toast('PC đã sẵn sàng. Chọn màn hình để sử dụng.');
          }
        }, 2300);
      } else if (pw === 'ON') {
        audio.switchClick();
        store.set(st => { st.pc.power = 'SHUTTING_DOWN'; });
        clearTimeout(shutTimer);
        shutTimer = setTimeout(() => {
          if (store.get().pc.power === 'SHUTTING_DOWN') store.set(st => { st.pc.power = 'OFF'; });
        }, 1500);
      }
      break;
    }
    case 'monitor': case 'keyboard': case 'mouse':
      if (d.screen === 'DESKTOP' || (d.powered.monitor && s.pc.sleeping)) {
        exitLock();
        if (id === 'keyboard') audio.keyTap();
        desktop.open();
      }
      else if (d.screen === 'DARK') toast('Màn hình không có điện. Hãy bật ổ điện dưới bàn.');
      else if (d.screen === 'NOSIGNAL') toast('Không có tín hiệu — hãy bật PC (thùng máy bên phải).');
      else toast('Máy đang xử lý, chờ chút…');
      break;
    case 'router':
      audio.switchClick();
      store.set(st => { st.router.on = !st.router.on; });
      toast(store.get().router.on ? '📶 Router: ON — Wi-Fi và mạng dây hoạt động' : '📶 Router: OFF — cả PC lẫn điện thoại mất mạng');
      break;
    case 'ethernet':
      audio.plugSound(!s.ethernet.plugged);
      store.set(st => { st.ethernet.plugged = !st.ethernet.plugged; });
      toast(store.get().ethernet.plugged
        ? '🔌 Đã cắm Ethernet — PC nối lại với router'
        : '🔌 Đã rút Ethernet — PC mất mạng dây (điện thoại vẫn có Wi-Fi)');
      break;
    case 'phone':
      exitLock();
      ctrl.clearKeys();
      audio.click();
      phoneUI.open();
      break;
    case 'book': {
      let isOpened = bookOpen;
      let pageIdx = bookPage;
      if (!isOpened) { isOpened = true; pageIdx = 0; audio.pageFlip(); }
      else {
        const local = book.worldToLocal(res.point.clone());
        if (local.x < 0) { if (pageIdx > 0) { pageIdx--; audio.pageFlip(); } }
        else { if ((pageIdx + 1) * 2 < bookPages.length) { pageIdx++; audio.pageFlip(); } else { isOpened = false; audio.pageFlip(); } }
      }
      updateBookVisual(isOpened, pageIdx);
      break;
    }
    case 'window':
      audio.click(600, 0.05, 0.2);
      store.set(st => { st.window.open = !st.window.open; });
      break;
    case 'chair':
      if (pose === 'sitting') { standUp(); break; }
      if (pose === 'sleeping') break;
      audio.click(700, 0.04, 0.2);
      sitDown();
      break;
    case 'plant':
      audio.click(500, 0.03, 0.15);
      break;
    case 'bed':
      if (pose === 'sleeping') { standUp(); break; }
      if (pose === 'sitting') { toast('Đứng dậy khỏi ghế trước đã (Esc).'); break; }
      audio.click(500, 0.05, 0.18);
      goToSleep();
      break;
    case 'ac':
      audio.switchClick();
      store.set(st => { st.ac.on = !st.ac.on; });
      toast(store.get().ac.on ? '❄️ Điều hòa: ON — 24°C' : '❄️ Điều hòa: OFF');
      break;
    case 'shelf':
      audio.click();
      toast('📚 Tủ sách — quyển sách đỏ trên bàn là quyển đọc được.');
      break;
    case 'wardrobe':
      audio.click(450, 0.06, 0.22);
      store.set(st => { st.wardrobe.open = !st.wardrobe.open; });
      break;
    case 'toybox':
      audio.click(520, 0.05, 0.2);
      store.set(st => { st.toybox.open = !st.toybox.open; });
      toast(store.get().toybox.open ? '🧸 Hộp đồ chơi mở — bóng, xếp hình, vịt cao su' : '🧸 Đã đậy nắp hộp đồ chơi');
      break;
    case 'fan':
      audio.switchClick();
      store.set(st => { st.fan.on = !st.fan.on; });
      break;
    case 'ledbar':
      audio.lampClick();
      store.set(st => { st.ledbar.on = !st.ledbar.on; });
      break;
    case 'ledbar2':
      audio.lampClick();
      store.set(st => { st.ledbar2.on = !st.ledbar2.on; });
      break;
    case 'bedoutlet':
      audio.plugSound(true);
      toast('🔌 Ổ cắm cạnh giường — sạc điện thoại đang cắm vào đây.');
      break;
  }
}

addEventListener('keydown', e => {
  if (e.code === 'KeyF' && !e.defaultPrevented && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey
    && !e.target.closest?.('input,textarea,select,[contenteditable]')) {
    const aimAtCursor = !locked && (cursorX !== 0 || cursorY !== 0)
      && document.elementFromPoint(cursorX, cursorY) === renderer.domElement;
    if (aimAtCursor) dropPaper(cursorX, cursorY);
    else dropPaper();
  }
  if (e.key !== 'Escape') return;
  if (e.defaultPrevented) return;
  if (resetRoom.open || locked) return;
  if (desktop.isOpen()) { if (desktop.escapeOwned()) return; desktop.close(); }
  else if (phoneUI.isOpen()) phoneUI.close();
  else if (!gearPanel.classList.contains('hidden')) { closeGear(); btnGear.focus(); }
  else if (bookOpen) { updateBookVisual(false, 0); audio.pageFlip(); }
  else if (pose !== 'free') standUp();
});

// ---------------- SYNC VISUALS ----------------
let acFlapTarget = 0, winTargetZ = 0, wdTargetAngle = 0, tbLidTarget = 0, fanTargetSpeed = 0, ceilFanSpeed = 0;
function drawScreen(mode, tSec) {
  const c = sctx, W = 512, H = 300;
  c.fillStyle = '#04060a'; c.fillRect(0, 0, W, H);
  if (mode === 'DARK') { screenTex.needsUpdate = true; return; }
  if (mode === 'NOSIGNAL') {
    c.fillStyle = '#0a1626'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#3f5a7d'; c.font = '22px sans-serif'; c.textAlign = 'center';
    c.fillText('KHÔNG CÓ TÍN HIỆU', W / 2, H / 2 - 8);
    c.font = '14px sans-serif';
    c.fillText('(PC đang tắt)', W / 2, H / 2 + 20);
  } else if (mode === 'BOOTING') {
    // Windows 11 boot: logo + spinner dots
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2 - 24, sq = 22, gap = 3;
    c.fillStyle = '#4cc2ff';
    c.fillRect(cx - sq - gap / 2, cy - sq - gap / 2, sq, sq);
    c.fillRect(cx + gap / 2, cy - sq - gap / 2, sq, sq);
    c.fillRect(cx - sq - gap / 2, cy + gap / 2, sq, sq);
    c.fillRect(cx + gap / 2, cy + gap / 2, sq, sq);
    for (let i = 0; i < 6; i++) {
      const a = tSec * 4 + i * 0.55;
      c.fillStyle = `rgba(255,255,255,${0.9 - i * 0.14})`;
      c.beginPath();
      c.arc(cx + Math.sin(a) * 16, cy + 62 + Math.cos(a) * 0, 2.4, 0, Math.PI * 2);
      c.fill();
    }
  } else if (mode === 'SHUTDOWN') {
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#cfd8e3'; c.font = '17px "Segoe UI",sans-serif'; c.textAlign = 'center';
    c.fillText('Shutting down…', W / 2, H / 2);
  } else if (mode === 'DESKTOP') {
    // Win11 bloom wallpaper (approximation)
    const g1 = c.createLinearGradient(0, 0, W, H);
    g1.addColorStop(0, '#0b2f6b'); g1.addColorStop(0.5, '#114488'); g1.addColorStop(1, '#0a2454');
    c.fillStyle = g1; c.fillRect(0, 0, W, H);
    const rad = c.createRadialGradient(W * 0.62, H * 0.4, 10, W * 0.62, H * 0.4, 150);
    rad.addColorStop(0, 'rgba(130,195,255,.6)'); rad.addColorStop(1, 'rgba(130,195,255,0)');
    c.fillStyle = rad; c.fillRect(0, 0, W, H);
    // desktop icons
    c.textAlign = 'center'; c.font = '20px sans-serif';
    c.fillText('🗑️', 34, 40); c.fillText('🌐', 34, 92); c.fillText('📁', 34, 144);
    c.fillStyle = '#e8f0fa'; c.font = '9px "Segoe UI",sans-serif';
    c.fillText('Recycle Bin', 34, 54); c.fillText('Edge', 34, 106); c.fillText('Explorer', 34, 158);
    c.fillStyle = 'rgba(255,255,255,.8)'; c.font = '13px "Segoe UI",sans-serif';
    c.fillText('Click vào màn hình để sử dụng', W / 2, H - 50);
    // Win11 centered taskbar
    c.fillStyle = 'rgba(28,32,38,.92)'; c.fillRect(0, H - 30, W, 30);
    c.font = '15px sans-serif';
    const icons = ['⊞', '🔍', '🌐', '📁', '⬛'];
    const total = icons.length * 26;
    icons.forEach((ic, i) => {
      if (ic === '⊞') { c.fillStyle = '#4cc2ff'; } else c.fillStyle = '#e8edf4';
      c.fillText(ic, W / 2 - total / 2 + 13 + i * 26, H - 9);
    });
    const d = store.derived();
    c.font = '10px "Segoe UI",sans-serif'; c.textAlign = 'right';
    c.fillStyle = d.pcOnline ? '#e8edf4' : '#ffb3ab';
    c.fillText((d.pcOnline ? '🖧  ' : '🖧⃠  ') + (store.get().time === 'day' ? '10:24' : '22:47'), W - 10, H - 12);
  }
  screenTex.needsUpdate = true;
}

let lastScreenMode = null;
function syncVisuals() {
  const s = store.get(), d = store.derived();
  lampSpot.intensity = d.lampLit ? 9.5 : 0;   // đủ mạnh phủ sáng cả vùng máy tính
  // ★ FIX DUY NHẤT THEO ISOLATION (renderer subsystem): đèn intensity=0 vẫn
  // nằm trong shader → per-pixel cost cho 4 đèn tắt. visible=false loại
  // chúng khỏi light loop. Chỉ chạy khi STATE ĐỔI (hàm này là on-demand),
  // không per-frame — đúng nguyên tắc "on-demand" của quy trình.
  lampSpot.visible = d.lampLit;
  lampBulb.material.emissive.setHex(d.lampLit ? 0xffdf9e : 0x000000);
  lampBulb.material.emissiveIntensity = 1.4;
  stripSwitch.material.color.setHex(s.strip.on ? 0x27ae60 : 0xc0392b);
  stripLED.material.color.setHex(s.strip.on ? 0xff5533 : 0x220000);
  pcLED.material.color.setHex(
    s.pc.power === 'ON' ? 0x39d353 :
    s.pc.power === 'BOOTING' || s.pc.power === 'SHUTTING_DOWN' ? 0xe8b93a : 0x222222);
  if (d.screen !== lastScreenMode || d.screen === 'DESKTOP') { drawScreen(d.screen, 0); lastScreenMode = d.screen; }
  screenLight.intensity = (d.screen === 'DESKTOP' || d.screen === 'BOOTING') ? (s.time === 'night' ? 0.9 : 0.35) : 0;
  screenLight.visible = screenLight.intensity > 0;
  monLED.material.color.setHex(d.monitorLive ? (d.screen === 'DESKTOP' ? 0x39d353 : 0xe8b93a) : 0x222222);
  routerLEDpwr.material.color.setHex(s.router.on ? 0x39d353 : 0x1a1a1a);
  ethPortGlow.material.color.setHex(s.ethernet.plugged && s.router.on ? 0x1f6e35 : 0x111111);
  rebuildEthernet(s.ethernet.plugged, pc);
  winTargetZ = s.window.open ? 0.8 : 0;
  const night = s.time === 'night';
  hallway.syncLights(s.sittingLight.on, night);
  btnDropPaper.classList.toggle('hidden', !s.bathPaper.carried);
  hallway.bathPaper.visible = s.bathPaper.carried;
  const spots = paperSpots(s.bathPaper);
  const drops = hallway.paperDrops;
  while (drops.children.length > spots.length) {
    const roll = drops.children.at(-1);
    drops.remove(roll);
    interactives.splice(interactives.indexOf(roll), 1);
  }
  for (const [i, [x, z, y = 0]] of spots.entries()) {
    let roll = drops.children[i];
    if (!roll) {
      roll = makeInteractive(hallway.bathPaper.clone(), 'bathPaper');
      roll.userData.paperIndex = i;
      drops.add(roll);
    }
    roll.visible = true;
    roll.position.set(x, y + 0.081, z);
    roll.rotation.y = 0;
    roll.updateMatrix();
    roll.updateMatrixWorld(true);
  }
  win.sky.material.color.setHex(night ? 0x0b1330 : 0x9fd0f0);
  sun.intensity = night ? 0.06 : 1.6;
  sun.color.setHex(night ? 0x4a5d8a : 0xfff2dd);
  ambient.intensity = night ? 0.14 : 0.55;
  hemi.intensity = night ? 0.22 : 0.42;   // fill thay ceilLight ma
  scene.background = new THREE.Color(night ? 0x05070d : 0x9fd0f0);
  const timeButton = document.getElementById('btnTime');
  timeButton.textContent = night ? '☀️' : '🌙';
  timeButton.title = night ? 'Chuyển sang ban ngày' : 'Chuyển sang ban đêm';
  timeButton.setAttribute('aria-label', timeButton.title);
  phoneScreenMesh.material.color.setHex(s.phone.screenOn ? (d.phoneOnline ? 0x1c3550 : 0x33202a) : 0x05070c);
  acLED.material.color.setHex(s.ac.on ? 0x39d353 : 0x222222);
  acFlapTarget = s.ac.on ? -0.85 : 0;
  // LED bar (wall light)
  ledTube.material.emissive.setHex(s.ledbar.on ? 0xfff3d8 : 0x000000);
  ledTube.material.emissiveIntensity = 1.6;
  ledLight.intensity = s.ledbar.on ? (night ? 3.2 : 1.8) : 0;   // ambient — lights the room
  ledLight.visible = s.ledbar.on;
  ledTube2.material.emissive.setHex(s.ledbar2.on ? 0xfff3d8 : 0x000000);
  ledTube2.material.emissiveIntensity = 1.6;
  ledLight2.intensity = s.ledbar2.on ? (night ? 2.2 : 1.2) : 0; // task light for the desk
  ledLight2.visible = s.ledbar2.on;
  // wardrobe doors / toybox lid targets
  wdTargetAngle = s.wardrobe.open ? 1.9 : 0;
  tbLidTarget = s.toybox.open ? 1.9 : 0;   // positive = swings toward wall (+z hinge)
  fanTargetSpeed = s.fan.on ? 9 : 0;
  const rgbOn = d.pcActive && d.powered.pc;
  gpuGlow.material.color.setHex(rgbOn ? 0x76b900 : 0x111111);
  rgbStrip.material.color.setHex(rgbOn ? 0x3aa0ff : 0x111111);
  audio.setFan(d.pcActive && d.powered.pc);
  audio.setHum(s.router.on);
  audio.setWind(s.window.open);
  audio.setAC(s.ac.on);
}
store.subscribe(syncVisuals);
store.subscribe(() => dirtyShadows(3));   // any state change → refresh shadows
await restoreDraftBackup();
loadPersisted();
audio.audioRehydrate();
dirtyShadows(4);

// ---- freeze matrices of purely static objects (walls, floor, furniture
// shells…). three.js otherwise recomputes ~600 world matrices EVERY frame.
// Anything that moves/animates keeps auto-update on.
{
  const dynamicRoots = new Set([
    chair, toybox, plant, book, ethPlug, ethGroup, win.pane, acFlap,
    ...hallway.doors.map(door => door.leaf), hallway.fanRotor, ...hallway.curtainPanels, hallway.bathPaper,
    fanRotor, fanBlades, wdDoorL, wdDoorR, tbLid, lampHead,
    clockHourHand, clockMinHand, clockSecHand,   // kim đồng hồ PHẢI động
    clockHourShadow, clockMinShadow, clockSecShadow,   // bóng kim cũng xoay
  ]);
  gpuFans.forEach(f => dynamicRoots.add(f));
  scene.updateMatrixWorld(true);            // compute all matrices once
  scene.traverse(o => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  camera.matrixAutoUpdate = true;
  dynamicRoots.forEach(root => {
    root.matrixAutoUpdate = true;
    root.traverse(o => { o.matrixAutoUpdate = true; });
  });
}
// grabbing an object moves it — its matrix flag is already dynamic (chair/toybox)

let lastNotification = store.get().notifications[0];
store.subscribe(() => {
  const latest = store.get().notifications[0];
  if (latest && latest !== lastNotification) audio.notifPing();
  lastNotification = latest;
});

// ============================================================
// HUD
// ============================================================
document.getElementById('btnTime').onclick = () => {
  audio.click();
  store.set(s => { s.time = s.time === 'day' ? 'night' : 'day'; });
};
const btnGear = document.getElementById('btnGear');
const hints = document.getElementById('hints');
const btnHelp = document.getElementById('btnHelp');
btnHelp.onclick = () => {
  const closed = hints.classList.toggle('hidden');
  btnHelp.setAttribute('aria-expanded', String(!closed));
};
function closeGear() {
  gearPanel.classList.add('hidden');
  btnGear.setAttribute('aria-expanded', 'false');
}
const volume = document.getElementById('rngVol');
btnGear.onclick = () => {
  if (!gearPanel.classList.contains('hidden')) { closeGear(); return; }
  ctrl.clearKeys();
  exitLock();
  volume.value = audio.audioGet().effective;
  gearPanel.classList.remove('hidden');
  btnGear.setAttribute('aria-expanded', 'true');
};
document.getElementById('btnReset').onclick = () => {
  ctrl.clearKeys();
  resetRoom.returnValue = '';
  resetRoom.showModal();
};
resetRoom.addEventListener('close', () => {
  if (resetRoom.returnValue !== 'reset') return;
  closeGear();
  renderer.domElement.focus({ preventScroll: true });
  audio.click();
  clearTimeout(bootTimer); clearTimeout(shutTimer);
  clearTimeout(sleepTimer);
  updateBookVisual(false, 0);
  desktop.close(); phoneUI.close();
  pose = 'free'; poseAnim = null; waking = false; sleepFade.style.opacity = '0';
  btnStand.classList.add('hidden');
  player.pos.copy(spawn); player.vy = 0; player.grounded = true;
  cam.yaw = spawnYaw; cam.pitch = spawnPitch;
  ctrl.syncFromCam();
  fovTarget = DEFAULT_FOV; camera.fov = viewFov(fovTarget); camera.updateProjectionMatrix();
  chair.position.set(0, 0, -1.45); CHAIR_POS.copy(chair.position);
  toybox.position.set(-0.95, 0, 2.5); refreshToyboxCol();
  plant.position.copy(plantStart);
  store.reset();
  toast('↺ Căn phòng đã được đặt lại.');
});
btnStand.onclick = standUp;
volume.oninput = () => audio.setVolume(volume.valueAsNumber);
document.getElementById('rngSens').oninput = e => { cam.sens = parseFloat(e.target.value); };

// ============================================================
// TICK
// ============================================================
const clock = new THREE.Clock();
let fanSpeed = 0, bootRedraw = 0;
// Reference controller: updatePlayer(dt) ONCE per rendered frame.
// INSTRUMENTED (Phase 1): per-phase timings feed the F3 debug overlay.
const _prevPos = new THREE.Vector3();
const _velOut = new THREE.Vector3();
let _physSteps = 0;
let _moveDelta = 0;   // quãng đường XZ của frame hiện tại (đọc bởi imewarn)
let _lastRafT = 0;
function tick(rafT) {
  requestAnimationFrame(tick);
  const frameStart = performance.now();
  // ★ dt từ TIMESTAMP CỦA rAF (thời điểm frame được lên lịch, khớp vsync)
  // thay vì Clock.getDelta() (thời điểm JS được chạy — jitter theo load).
  // Đây là chuẩn của mọi engine web: quãng đường/frame đều tăm tắp.
  if (!_lastRafT) _lastRafT = rafT || performance.now();
  // ═══ ROOT-CAUSE FIX (in-game \"movement barely advances\") ═══
  // Cap cũ 50ms VỨT BỎ thời gian thật: frame 200ms chỉ được tính 50ms →
  // tốc độ hiệu dụng còn 25% (đo được: 0.7 m/s thay vì 2.8). Trên máy/
  // khoảnh khắc GPU nặng → \"đi mãi không tiến\" TRONG GAME, không cần blur.
  // Cap mới 250ms: chỉ chống tab-suspend/teleport, KHÔNG cắt frame chậm
  // thông thường — quãng đường/giây luôn đúng 2.8 m/s ở mọi fps.
  const dt = Math.min(((rafT || performance.now()) - _lastRafT) / 1000, 0.25) || 0.0001;
  _lastRafT = rafT || performance.now();
  clock.getDelta();                          // keep clock's elapsedTime fresh
  const t = clock.elapsedTime;
  const s = store.get(), d = store.derived();
  const ph = { player: 0, camera: 0, hover: 0, anim: 0, shadow: 0, render: 0 };
  let m0 = performance.now();

  // ★ SPEC PIPELINE (controller.js): mouse→rotation→keys→move→collide→cam pos
  _prevPos.copy(player.pos);
  ctrl.update(dt); _physSteps++;
  for (const door of hallway.doors) {
    if (door.update(dt, s[door.id].open, player.pos, 0.24)) {
      door.leaf.updateMatrixWorld();
      cursorDirty = true;
      dirtyShadows(1);
    }
  }
  _moveDelta = Math.hypot(player.pos.x - _prevPos.x, player.pos.z - _prevPos.z);
  imeWarnFrame(dt);   // IME heuristic (UI-only, O(1), không đụng controller)

  // pose camera only runs when NOT in free mode
  if (pose !== 'free' || poseAnim) updatePoseCamera(dt);
  if (s.bathPaper.carried) {
    hallway.bathPaper.position.set(0.35, -0.33, -0.72).applyQuaternion(camera.quaternion).add(camera.position);
    hallway.bathPaper.rotation.y = camera.rotation.y;
    hallway.bathPaper.updateMatrixWorld();
  }
  const curtainWidth = curtainDrag && Math.abs(curtainDrag.span) > 6
    ? THREE.MathUtils.clamp(curtainDrag.start + 1.5 * curtainDrag.offset / curtainDrag.span, 1, 2.5)
    : (s.sittingCurtains.closed ? 2.5 : 1);
  for (const panel of hallway.curtainPanels) {
    const width = Math.abs(panel.scale.x);
    const next = THREE.MathUtils.lerp(width, curtainWidth, Math.min(1, dt * 13));
    if (width === curtainWidth) continue;
    panel.scale.x = Math.sign(panel.scale.x) * (Math.abs(next - curtainWidth) < 0.003 ? curtainWidth : next);
    panel.updateMatrixWorld();
    cursorDirty = true;
  }
  ph.player = performance.now() - m0; m0 = performance.now();

  updateHover(t);
  ph.hover = performance.now() - m0; m0 = performance.now();

  // smooth FOV zoom toward wheel target
  const targetFov = viewFov(fovTarget);
  if (FLAGS.fovZoom && Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-12 * dt));
    camera.updateProjectionMatrix();
  }

  if (FLAGS.anims) {
    const targetSpeed = (d.pcActive && d.powered.pc) ? 14 : 0;
    fanSpeed += (targetSpeed - fanSpeed) * Math.min(1, dt * 3);
    fanBlades.rotation.z += fanSpeed * dt;
    gpuFans.forEach(f => { f.rotation.z += fanSpeed * 1.3 * dt; });

    updateWallClock();
  const flapGoal = acFlapTarget + (s.ac.on ? Math.sin(t * 1.4) * 0.06 : 0);
    acFlap.rotation.x += (flapGoal - acFlap.rotation.x) * Math.min(1, dt * 4);

    ceilFanSpeed += (fanTargetSpeed - ceilFanSpeed) * Math.min(1, dt * 1.5);
    fanRotor.rotation.y += ceilFanSpeed * dt;
    if (s.sittingFan.on) hallway.fanRotor.rotation.y += 9 * dt;

    wdDoorL.rotation.y += (-wdTargetAngle - wdDoorL.rotation.y) * Math.min(1, dt * 5);
    wdDoorR.rotation.y += (wdTargetAngle - wdDoorR.rotation.y) * Math.min(1, dt * 5);
    tbLid.rotation.x += (tbLidTarget - tbLid.rotation.x) * Math.min(1, dt * 5);

    if (d.screen === 'BOOTING' && t - bootRedraw > 0.1) { drawScreen('BOOTING', t); bootRedraw = t; }

    if (s.router.on) {
      const blink = (Math.sin(t * 6) > 0.2);
      routerLEDnet.material.color.setHex(blink ? 0x39d353 : 0x0e3317);
    } else routerLEDnet.material.color.setHex(0x1a1a1a);

    win.pane.position.z += (winTargetZ - win.pane.position.z) * Math.min(1, dt * 5);
    if (d.lampLit) lampHead.rotation.z = Math.sin(t * 2.2) * 0.015;
  }
  ph.anim = performance.now() - m0; m0 = performance.now();

  // static shadow maps: only re-render when flagged dirty
  if (shadowFrames > 0) {
    renderer.shadowMap.needsUpdate = true;
    shadowFrames--;
  }
  if (grabbing || Math.abs(wdDoorL.rotation.y + wdTargetAngle) > 0.02 ||
      Math.abs(tbLid.rotation.x - tbLidTarget) > 0.02 ||
      Math.abs(win.pane.position.z - winTargetZ) > 0.02) dirtyShadows(1);

  if (FLAGS.render) renderer.render(scene, camera);
  ph.render = performance.now() - m0;

  // adaptive resolution — dt = khoảng cách frame THẬT (gồm cả GPU/vsync)
  adaptQuality(dt * 1000, dt);

  // ---- feed debug overlay (F3) ----
  _velOut.copy(player.pos).sub(_prevPos).divideScalar(Math.max(dt, 1e-6));
  const cdbg = ctrl.debug();
  debugFrame({
    dt, frameMs: performance.now() - frameStart, phases: ph, physics: _physSteps,
    keys, velocity: _velOut, pos: player.pos, grounded: player.grounded,
    collisions: collisionHits, yaw: cam.yaw, pitch: cam.pitch,
    mdx: cdbg.dx, mdy: cdbg.dy, locked,
    pixelRatio: quality.pr,
  });
}
requestAnimationFrame(tick);   // start with a real rAF timestamp

// ---- eliminate lazy-shader-compile hitches: three.js compiles a material
// the FIRST time it becomes visible — i.e. right after you ROTATE to face
// new objects → one long frame → movement hiccup. Precompile everything.
renderer.compile(scene, camera);
{
  const savedQuat = camera.quaternion.clone();
  const savedPos = camera.position.clone();
  camera.position.set(0, 1.5, 0);
  for (let i = 0; i < 8; i++) {           // render every direction once
    camera.rotation.set(0, (i / 8) * Math.PI * 2, 0);
    renderer.render(scene, camera);
  }
  camera.rotation.set(Math.PI / 2, 0, 0); renderer.render(scene, camera);  // ceiling
  camera.rotation.set(-Math.PI / 2, 0, 0); renderer.render(scene, camera); // floor
  camera.position.copy(savedPos);
  camera.quaternion.copy(savedQuat);
}

// ---- F10: MATERIAL FAST-PATH (renderer-only isolation tool) ----
// Isolation cho thấy chi phí nền của phòng nằm ở per-pixel shading
// (MeshStandardMaterial ~ PBR) chứ không ở subsystem per-frame nào.
// F10 chuyển toàn phòng sang MeshLambertMaterial (rẻ hơn nhiều lần)
// và bấm lại để khôi phục — để test FEEL trên máy thật.
{
  const matCache = new Map();   // standard -> lambert
  let fastPath = false;
  function toLambert(m) {
    if (matCache.has(m)) return matCache.get(m);
    const L = new THREE.MeshLambertMaterial({
      color: m.color?.clone?.() ?? 0xffffff,
      map: m.map || null,
      emissive: m.emissive?.clone?.() ?? 0x000000,
      transparent: m.transparent, opacity: m.opacity,
      side: m.side,
    });
    matCache.set(m, L);
    matCache.set(L, m);          // reverse mapping for restore
    return L;
  }
  addEventListener('keydown', e => {
    if (e.code !== 'F10') return;
    if (isDeviceOpen() || resetRoom.open) return;
    e.preventDefault();
    fastPath = !fastPath;
    scene.traverse(o => {
      if (!o.isMesh || !o.material) return;
      const m = o.material;
      if (fastPath && m.isMeshStandardMaterial) o.material = toLambert(m);
      else if (!fastPath && m.isMeshLambertMaterial && matCache.has(m)) o.material = matCache.get(m);
    });
    dirtyShadows(3);
    console.log(fastPath ? 'F10: LAMBERT FAST-PATH ON (render rẻ hơn nhiều)' : 'F10: PBR STANDARD (mặc định)');
  });
}

// ---- Phase 1: debug instrumentation (F3 overlay · F4 isolation · F5 helpers) ----
initDebug({
  // ADR-31 bug 13: debug F-keys chỉ sống khi KHÔNG ở trong Windows
  isUIOpen: () => isDeviceOpen() || resetRoom.open,
  renderer, scene, sun, lampSpot,
  setContactVisible: v => (window.__contactBlobs || []).forEach(b => { b.visible = v; }),
  audioMute: () => { audio.setFan(false); audio.setHum(false); audio.setWind(false); audio.setAC(false); },
});
// probe hooks (harmless in production)
// IME warning heuristic (UI-only — xem imewarn.js)
initIMEWarn({
  isLocked: () => locked,
  movementKeyHeld: () => ctrl.movementKeyHeld(),
  getDelta: () => _moveDelta,
  getPose: () => pose,
});

window.__SUN = sun; window.__R = renderer;
window.__LAMP = lampSpot; window.__SCENE = scene;
window.__ZERO_LIGHTS = [ledLight, ledLight2, screenLight, lampSpot];
window.__CAM = camera; window.__SETYAW = (yaw, pitch = cam.pitch) => {
  cam.yaw = yaw;
  cam.pitch = pitch;
  ctrl.syncFromCam();
};
window.__DBG_POS = player.pos; window.__DBG_YAW = () => cam.yaw;
window.__KEYS_REF = keys;   // audit hook (read-only)
// ADR-31 bug 15: cửa để shell nhả phím 3D khi vào Windows (focus đổi chủ)
window.__RELEASE_GAME_KEYS = () => ctrl.clearKeys();
// hook đo kim đồng hồ (verify runtime: rotation phải TRÔI liên tục giữa 2 lần đọc)
window.__CLOCKROT = () => ({
  sec: clockSecHand.rotation.z, min: clockMinHand.rotation.z, hr: clockHourHand.rotation.z,
});
// hook verify sleep/wake (đo snap: quaternion trước vs sau handoff)
window.__SLEEP = { goToSleep, wakeUp, getPose: () => pose, hasAnim: () => !!poseAnim };
document.getElementById('loadmsg').classList.add('hidden');
