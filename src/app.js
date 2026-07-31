// ============================================================
// APP — scene, Roblox-style character + camera, interaction.
// All visuals are driven by store state (syncVisuals).
// ============================================================
import * as THREE from 'three';
import { store, loadPersisted } from './core/state.js';
import * as audio from './engine/audio.js';
import * as desktop from './ui/desktop.js';
import * as phoneUI from './ui/phone.js';
import { initDebug, frame as debugFrame, FLAGS } from './utils/debug.js';
import { initIMEWarn, imeWarnFrame } from './utils/imewarn.js';
import { createFPSController } from './utils/fpscontroller.js';

document.getElementById('loadmsg').classList.add('hidden');

// ---------------- renderer / scene / camera ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// ★ ADAPTIVE RESOLUTION (như game thật): sim-side đã đo chỉ 0.05ms/frame,
// vậy khựng trên máy thật = GPU render vượt 16ms. Tự hạ độ phân giải khi
// frame time cao, tự nâng lại khi dư sức — giữ 60fps ưu tiên số 1.
// FIXED (PART 3 root cause #1): bản cũ nâng/hạ pixel ratio hai chiều với
// ngưỡng 22/13.5 — máy chạy quanh 14-21ms sẽ DAO ĐỘNG pr liên tục, mỗi lần
// setPixelRatio = RESIZE CANVAS + realloc render targets = MÀN HÌNH NHÁY.
// Giờ: ONE-WAY DOWNSCALE với hysteresis dài — chỉ hạ khi chậm rõ rệt kéo
// dài, KHÔNG BAO GIỜ tự nâng lại giữa phiên (hết pumping, hết nháy).
const quality = { max: Math.min(devicePixelRatio, 1.75), pr: Math.min(devicePixelRatio, 1.5), ema: 16, slow: 0, mode: 'auto' };
renderer.setPixelRatio(quality.pr);
function adaptQuality(frameMs, dt) {
  if (quality.mode !== 'auto') return;
  quality.ema += (frameMs - quality.ema) * 0.05;
  // đòi hỏi CHẬM LIÊN TỤC 3 giây mới hành động (không phản ứng theo spike)
  if (quality.ema > 25) quality.slow += dt; else quality.slow = 0;
  if (quality.slow > 3 && quality.pr > 0.75) {
    quality.pr = Math.max(0.75, +(quality.pr - 0.25).toFixed(2));
    renderer.setPixelRatio(quality.pr);
    quality.slow = -6;      // khoá 6s trước lần xét tiếp theo
  }
}
window.__Q = quality;
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// ★ ROOT-CAUSE FIX: the scene is 99% static, yet three.js re-rendered
// EVERY shadow map EVERY frame (~500 extra draw calls/pass, 2-3 passes).
// That doubled/tripled CPU draw-call submission and pushed frames past
// vsync → irregular dt → keyboard movement stutter. Shadows now render
// ONLY when something that casts them actually changes.
renderer.shadowMap.autoUpdate = false;
let shadowFrames = 4;                       // render shadows for N frames
function dirtyShadows(n = 2) { if (n > shadowFrames) shadowFrames = n; }
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // filmic light response → softer, realistic
renderer.toneMappingExposure = 1.08;
document.getElementById('c').appendChild(renderer.domElement);

const scene = new THREE.Scene();
// PART 1 — natural human-eye perspective:
// three.js FOV là FOV DỌC. 62° dọc @16:9 ≈ 95° ngang = gần ultra-wide 0.5x
// → góc phòng bị kéo méo. Chuẩn game FPS: HL2/Portal ≈ 75° NGANG ≈ 46-50°
// dọc @16:9; Minecraft mặc định 70 nhưng phòng nhỏ nên hẹp hơn dễ chịu hơn.
// Chọn 50° dọc (≈78° ngang) + far bó sát phòng (30m) + mắt 1.45m.
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 30);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------- helpers ----------------
const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...opts });
function box(w, h, d, m, x = 0, y = 0, z = 0, cast = true, recv = true) {
  const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  g.position.set(x, y, z); g.castShadow = cast; g.receiveShadow = recv;
  return g;
}
function cyl(rt, rb, h, m, x = 0, y = 0, z = 0, seg = 20) {
  const g = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  g.position.set(x, y, z); g.castShadow = true; g.receiveShadow = true;
  return g;
}

// interactive registry
const interactives = [];
function makeInteractive(group, id) {
  group.userData.id = id;
  group.traverse(o => { if (o.isMesh) o.userData.rootId = id; });
  interactives.push(group);
  return group;
}

// collision boxes (XZ footprints) for the character
const colliders = [];
function addCollider(minX, maxX, minZ, maxZ) {
  const c = { minX, maxX, minZ, maxZ };
  colliders.push(c);
  return c;   // keep reference → movable objects update theirs
}

// ---------------- ROOM SHELL ----------------
const ROOM = { w: 6.4, d: 6.0, h: 3.0 };
let plant;   // chậu cây — movable, khai báo ngoài block để MOVABLE/dynamicRoots dùng
{
  // sàn gỗ VÀNG NHẠT (nhạt hơn màu lúa) — theo yêu cầu
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d),
    mat(0xf3e7c9, { roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  const lines = new THREE.Group();
  for (let i = -3; i <= 3; i++)
    lines.add(box(ROOM.w, 0.002, 0.02, mat(0xe0d1a8), 0, 0.001, i * 0.8, false));
  scene.add(lines);

  const wallM = mat(0xb9c0bd, { roughness: 0.95 });
  scene.add(box(ROOM.w, ROOM.h, 0.12, wallM, 0, ROOM.h / 2, -ROOM.d / 2, false));   // back
  scene.add(box(ROOM.w, ROOM.h, 0.12, wallM, 0, ROOM.h / 2, ROOM.d / 2, false));    // front
  scene.add(box(0.12, ROOM.h, ROOM.d, wallM, -ROOM.w / 2, ROOM.h / 2, 0, false));   // left (solid)
  // RIGHT wall with a SMALL window hole (nằm bên PHẢI góc nhìn khi vào phòng)
  // hole: z ∈ (-1.7, -0.9), y ∈ (1.25, 2.15)
  const rw = mat(0xb2bab6, { roughness: 0.95 });
  scene.add(box(0.12, ROOM.h, 1.3, rw, ROOM.w / 2, ROOM.h / 2, -2.35, false));
  scene.add(box(0.12, ROOM.h, 3.9, rw, ROOM.w / 2, ROOM.h / 2, 1.05, false));
  scene.add(box(0.12, 1.25, 0.8, rw, ROOM.w / 2, 0.625, -1.3, false));
  scene.add(box(0.12, 0.85, 0.8, rw, ROOM.w / 2, 2.575, -1.3, false));
  // ceiling with simple panel detail (visible when sleeping!)
  scene.add(box(ROOM.w, 0.1, ROOM.d, mat(0xd8dcda), 0, ROOM.h + 0.05, 0, false));
  const beamM = mat(0xc7ccc9);
  for (let i = -2; i <= 2; i++)
    scene.add(box(0.08, 0.04, ROOM.d, beamM, i * 1.3, ROOM.h - 0.02, 0, false));
  // rug
  // ---- potted plant (left-back corner) — DI CHUYỂN ĐƯỢC (giữ + kéo như ghế) ----
  plant = new THREE.Group();
  plant.position.set(-ROOM.w / 2 + 0.45, 0, 1.0);
  const pot = cyl(0.14, 0.11, 0.26, mat(0xa8593a, { roughness: 0.8 }), 0, 0.13, 0);
  plant.add(pot);
  plant.add(cyl(0.12, 0.12, 0.02, mat(0x4a3728), 0, 0.27, 0));
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.5 + (i % 3) * 0.14, 6),
      mat(0x3e7d4f, { roughness: 0.85 }));
    const a = (i / 7) * Math.PI * 2;
    leaf.position.set(Math.cos(a) * 0.06, 0.52 + (i % 3) * 0.06, Math.sin(a) * 0.06);
    leaf.rotation.set(Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35);
    leaf.castShadow = true;
    plant.add(leaf);
  }
  scene.add(plant);
  makeInteractive(plant, 'plant');

  // ---- wall art: two simple framed posters (left wall, now solid) ----
  const frameM2 = mat(0x2e2e30, { roughness: 0.5 });
  const poster1 = new THREE.Group();
  poster1.position.set(-ROOM.w / 2 + 0.08, 1.75, -0.9);
  poster1.rotation.y = Math.PI / 2;
  poster1.add(box(0.5, 0.68, 0.03, frameM2));
  const art1 = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.62),
    new THREE.MeshStandardMaterial({ color: 0xd8e4ec, roughness: 0.9 }));
  art1.position.z = 0.018;
  const artC1 = document.createElement('canvas'); artC1.width = 128; artC1.height = 176;
  const a1c = artC1.getContext('2d');
  a1c.fillStyle = '#dfe8ee'; a1c.fillRect(0, 0, 128, 176);
  a1c.fillStyle = '#e8a13a'; a1c.beginPath(); a1c.arc(64, 60, 28, 0, 7); a1c.fill();
  a1c.fillStyle = '#3e6d8c'; a1c.fillRect(0, 110, 128, 66);
  a1c.fillStyle = '#2e5d7c'; a1c.beginPath();
  a1c.moveTo(0, 110); a1c.lineTo(45, 70); a1c.lineTo(90, 110); a1c.closePath(); a1c.fill();
  const art1tex = new THREE.CanvasTexture(artC1); art1tex.colorSpace = THREE.SRGBColorSpace;
  art1.material.map = art1tex;
  poster1.add(art1);
  scene.add(poster1);

  const poster2 = new THREE.Group();
  poster2.position.set(-ROOM.w / 2 + 0.08, 1.65, 0.05);
  poster2.rotation.y = Math.PI / 2;
  poster2.add(box(0.38, 0.5, 0.03, frameM2));
  const artC2 = document.createElement('canvas'); artC2.width = 96; artC2.height = 128;
  const a2c = artC2.getContext('2d');
  a2c.fillStyle = '#f4efe4'; a2c.fillRect(0, 0, 96, 128);
  a2c.strokeStyle = '#3e7d52'; a2c.lineWidth = 4;
  a2c.beginPath(); a2c.moveTo(48, 100); a2c.quadraticCurveTo(38, 60, 48, 30);
  a2c.quadraticCurveTo(62, 55, 52, 78); a2c.stroke();
  const art2tex = new THREE.CanvasTexture(artC2); art2tex.colorSpace = THREE.SRGBColorSpace;
  const art2 = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.44),
    new THREE.MeshStandardMaterial({ map: art2tex, roughness: 0.9 }));
  art2.position.z = 0.018;
  poster2.add(art2);
  scene.add(poster2);

  // ---- CONTACT SHADOWS (grounding): radial-gradient AO blobs dưới chân
  // nội thất — chi phí ~0, loại bỏ cảm giác đồ vật "bay" khỏi sàn ----
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = aoCanvas.height = 128;
  {
    const c = aoCanvas.getContext('2d');
    const grad = c.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.42)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grad; c.fillRect(0, 0, 128, 128);
  }
  const aoTex = new THREE.CanvasTexture(aoCanvas);
  const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false });
  const contactBlobs = [];
  function contactShadow(x, z, sx, sz, opacity = 1) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), aoMat.clone());
    m.material.opacity = opacity;
    m.rotation.x = -Math.PI / 2;
    m.scale.set(sx, sz, 1);
    m.position.set(x, 0.012, z);
    m.renderOrder = 1;
    scene.add(m);
    contactBlobs.push(m);
    return m;
  }
  contactShadow(0, -2.35, 3.0, 1.5, 0.9);                       // desk
  contactShadow(ROOM.w / 2 - 0.83, ROOM.d / 2 - 1.17, 2.0, 2.6, 0.9);  // bed
  contactShadow(-2.3, -ROOM.d / 2 + 0.25, 1.5, 0.75, 0.85);     // bookshelf
  contactShadow(-2.2, ROOM.d / 2 - 0.35, 1.6, 0.9, 0.85);       // wardrobe
  contactShadow(1.55, -2.25, 0.75, 0.95, 0.8);                  // PC case
  contactShadow(ROOM.w / 2 - 1.83, ROOM.d / 2 - 0.32, 0.7, 0.6, 0.7);  // nightstand
  window.__contactBlobs = contactBlobs;

  // thảm tròn màu HỒNG ĐỎ QUẢ MẬN — theo yêu cầu
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.15, 32), mat(0xb03050, { roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.2, 0.005, -0.4); rug.receiveShadow = true;
  scene.add(rug);
}

// ---------------- WINDOW (right wall, small) ----------------
const win = { group: new THREE.Group(), pane: null, sky: null };
{
  const g = win.group;
  g.position.set(ROOM.w / 2 - 0.06, 1.7, -1.3);
  const frameM = mat(0x6d5b45);
  g.add(box(0.08, 0.98, 0.08, frameM, 0, 0, -0.42));
  g.add(box(0.08, 0.98, 0.08, frameM, 0, 0, 0.42));
  g.add(box(0.08, 0.08, 0.9, frameM, 0, 0.49, 0));
  g.add(box(0.08, 0.08, 0.9, frameM, 0, -0.49, 0));
  win.sky = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.92),
    new THREE.MeshBasicMaterial({ color: 0x9fd0f0 }));
  win.sky.rotation.y = -Math.PI / 2; win.sky.position.x = 0.10;
  g.add(win.sky);
  win.pane = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.9),
    new THREE.MeshStandardMaterial({ color: 0xcfe8f5, transparent: true, opacity: 0.28, roughness: 0.15 }));
  glass.rotation.y = -Math.PI / 2;
  win.pane.add(glass);
  win.pane.add(box(0.05, 0.94, 0.05, frameM, -0.02, 0, -0.37));
  win.pane.add(box(0.05, 0.94, 0.05, frameM, -0.02, 0, 0.37));
  win.pane.add(box(0.05, 0.05, 0.76, frameM, -0.02, 0.45, 0));
  win.pane.add(box(0.05, 0.05, 0.76, frameM, -0.02, -0.45, 0));
  g.add(win.pane);
  scene.add(g);
  makeInteractive(g, 'window');
}

// ---------------- DESK ----------------
// Màu TRẮNG-VÀNG (mặt kem vàng ấm + chân trắng) — cố ý KHÁC router (0xECEAE5
// trắng mờ lạnh) và KHÁC tường (0xb9c0bd xám xanh) theo yêu cầu.
const DESK = { x: 0, y: 0.76, z: -2.35 };
{
  const topM = mat(0xf5e6bE, { roughness: 0.55 });   // mặt bàn kem-vàng
  const legM = mat(0xfdfbf6, { roughness: 0.4 });    // chân trắng ấm
  scene.add(box(2.6, 0.06, 1.1, topM, DESK.x, DESK.y, DESK.z));
  [[-1.22, -0.48], [1.22, -0.48], [-1.22, 0.48], [1.22, 0.48]].forEach(([dx, dz]) =>
    scene.add(box(0.06, 0.73, 0.06, legM, DESK.x + dx, 0.365, DESK.z + dz)));
  addCollider(DESK.x - 1.35, DESK.x + 1.35, DESK.z - 0.6, DESK.z + 0.6);
}

// ---------------- CHAIR (sittable) ----------------
// GHẾ 4 CHÂN: mặt ngồi gỗ VÀNG, chân + lưng + mọi thứ còn lại TRẮNG — theo yêu cầu.
const chair = new THREE.Group();
const CHAIR_POS = new THREE.Vector3(0, 0, -1.45);  // đúng trục monitor+keyboard (DESK.x=0)
{
  const whiteM = mat(0xfdfbf6, { roughness: 0.4 });         // trắng ấm
  const seatWoodM = mat(0xd9a94e, { roughness: 0.6 });      // gỗ vàng
  chair.add(box(0.5, 0.06, 0.5, seatWoodM, 0, 0.47, 0));    // mặt ngồi gỗ vàng
  chair.add(box(0.5, 0.55, 0.06, whiteM, 0, 0.8, 0.24));    // lưng trắng
  // 4 CHÂN THẲNG màu trắng (bỏ trụ giữa kiểu ghế xoay)
  [[0.21, 0.21], [-0.21, 0.21], [0.21, -0.21], [-0.21, -0.21]].forEach(([dx, dz]) =>
    chair.add(box(0.045, 0.45, 0.045, whiteM, dx, 0.225, dz)));
  // thanh giằng ngang giữa các chân (ghế gỗ 4 chân thật)
  chair.add(box(0.42, 0.03, 0.03, whiteM, 0, 0.16, 0.21));
  chair.add(box(0.42, 0.03, 0.03, whiteM, 0, 0.16, -0.21));
  chair.position.copy(CHAIR_POS); chair.rotation.y = 0;
  scene.add(chair);
  makeInteractive(chair, 'chair');
}

// ---------------- BOOKSHELF (back wall, left) ----------------
const shelf = new THREE.Group();
{
  const woodM = mat(0x7a5a3a, { roughness: 0.75 });
  const W = 1.1, H = 1.9, D = 0.3;
  shelf.position.set(-2.3, 0, -ROOM.d / 2 + 0.22);
  shelf.add(box(0.04, H, D, woodM, -W / 2, H / 2, 0));
  shelf.add(box(0.04, H, D, woodM, W / 2, H / 2, 0));
  shelf.add(box(W, 0.04, D, woodM, 0, H, 0));
  shelf.add(box(W, 0.04, D, woodM, 0, 0.05, 0));
  shelf.add(box(W, H, 0.03, mat(0x5f4630), 0, H / 2, -D / 2, false));
  [0.5, 0.95, 1.4].forEach(y => shelf.add(box(W - 0.06, 0.035, D - 0.04, woodM, 0, y, 0)));
  // ---- SÁCH: ~50 mesh → 1 InstancedMesh với màu per-instance
  // (probe đo hướng 180-225° tốn 175-212 draw call — sách là phần lớn) ----
  const palette = [0x8c3030, 0x2f5d8a, 0xc9a13b, 0x3e7d52, 0x6a4a8c, 0xb46236, 0x365b6d, 0x94443c];
  const bookSlots = [];
  [0.07, 0.52, 0.97, 1.42].forEach((y, ri) => {
    let x = -W / 2 + 0.09, i = 0;
    while (x < W / 2 - 0.12) {
      const bw = 0.045 + Math.abs(Math.sin(ri * 7 + i * 3)) * 0.03;
      const bh = 0.26 + Math.abs(Math.sin(ri * 5 + i * 2.3)) * 0.1;
      bookSlots.push({ x: x + bw / 2, y: y + bh / 2 + 0.02, bw, bh,
        rot: (i % 5 === 4) ? -0.08 : 0, col: palette[(ri * 3 + i) % palette.length] });
      x += bw + 0.008; i++;
    }
  });
  const bookGeo = new THREE.BoxGeometry(1, 1, 1);
  const bookInst = new THREE.InstancedMesh(bookGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.7 }), bookSlots.length);
  const _bm = new THREE.Matrix4(), _bq = new THREE.Quaternion(), _bs = new THREE.Vector3();
  const _bz = new THREE.Vector3(0, 0, 1), _bp = new THREE.Vector3();
  bookSlots.forEach((b, idx) => {
    _bq.setFromAxisAngle(_bz, b.rot);
    _bp.set(b.x, b.y, 0); _bs.set(b.bw, b.bh, 0.2);
    _bm.compose(_bp, _bq, _bs);
    bookInst.setMatrixAt(idx, _bm);
    bookInst.setColorAt(idx, new THREE.Color(b.col));
  });
  bookInst.instanceMatrix.needsUpdate = true;
  if (bookInst.instanceColor) bookInst.instanceColor.needsUpdate = true;
  bookInst.castShadow = false;
  shelf.add(bookInst);
  scene.add(shelf);
  makeInteractive(shelf, 'shelf');
  addCollider(-2.3 - 0.65, -2.3 + 0.65, -ROOM.d / 2, -ROOM.d / 2 + 0.45);
  // SEAL POCKET (nghi phạm #1b): khe kệ sách↔bàn chỉ rộng 0.30m — hẹp hơn
  // đường kính người chơi (0.48m). Đi vào là bị nêm: chỉ lùi được, cảm giác
  // "phím chết một phần". Lấp khe bằng collider vô hình — không thể chui vào.
  addCollider(-1.65, -1.35, -ROOM.d / 2, -1.75);
}

// ---------------- BED (right wall — headboard PRESSED against front wall) ----------------
const bed = new THREE.Group();
// giường RỘNG hơn (1.5m — cỡ queen), cạnh phải sát tường
const BED_POS = new THREE.Vector3(ROOM.w / 2 - 0.83, 0, ROOM.d / 2 - 1.17);
{
  bed.position.copy(BED_POS);
  const frameM = mat(0x6b4f33, { roughness: 0.7 });
  bed.add(box(1.5, 0.12, 2.15, frameM, 0, 0.24, 0));
  [[-0.7, -1.0], [0.7, -1.0], [-0.7, 1.0], [0.7, 1.0]].forEach(([dx, dz]) =>
    bed.add(box(0.07, 0.2, 0.07, frameM, dx, 0.1, dz)));
  // headboard at +z end, flush with front wall
  bed.add(box(1.5, 0.55, 0.06, frameM, 0, 0.55, 1.08));
  bed.add(box(1.42, 0.16, 2.0, mat(0xe8e2d4, { roughness: 0.9 }), 0, 0.38, -0.02));
  // blanket covers the foot end (-z)
  bed.add(box(1.44, 0.06, 1.3, mat(0x4a6d8c, { roughness: 0.95 }), 0, 0.47, -0.36));
  // 2 gối cho giường rộng
  const pillow = box(0.55, 0.09, 0.3, mat(0xf2eee2, { roughness: 0.95 }), -0.36, 0.5, 0.78);
  pillow.rotation.z = 0.03;
  bed.add(pillow);
  const pillow2 = box(0.55, 0.09, 0.3, mat(0xf2eee2, { roughness: 0.95 }), 0.36, 0.5, 0.78);
  pillow2.rotation.z = -0.02;
  bed.add(pillow2);
  scene.add(bed);
  makeInteractive(bed, 'bed');
  addCollider(BED_POS.x - 0.78, ROOM.w / 2, BED_POS.z - 1.15, ROOM.d / 2);
}

// ---------------- BEDSIDE: wall outlet + nightstand ----------------
const bedOutlet = new THREE.Group();
{
  // small nightstand next to the bed
  const ns = new THREE.Group();
  ns.position.set(BED_POS.x - 1.0, 0, ROOM.d / 2 - 0.32);
  const nsM = mat(0x7a5a3a, { roughness: 0.7 });
  ns.add(box(0.45, 0.04, 0.4, nsM, 0, 0.45, 0));
  ns.add(box(0.4, 0.32, 0.36, mat(0x8a6845), 0, 0.27, 0));
  ns.add(box(0.12, 0.02, 0.02, mat(0x3a3f47), 0, 0.31, 0.19));
  [[-0.19, -0.16], [0.19, -0.16], [-0.19, 0.16], [0.19, 0.16]].forEach(([dx, dz]) =>
    ns.add(box(0.04, 0.11, 0.04, nsM, dx, 0.055, dz)));
  scene.add(ns);
  addCollider(ns.position.x - 0.25, ns.position.x + 0.25, ROOM.d / 2 - 0.55, ROOM.d / 2);

  // wall outlet next to the bed (front wall, above nightstand)
  bedOutlet.position.set(BED_POS.x - 1.0, 0.65, ROOM.d / 2 - 0.075);
  bedOutlet.rotation.y = Math.PI;
  bedOutlet.add(box(0.1, 0.14, 0.03, mat(0xf0ede6, { roughness: 0.5 })));
  const holeM = new THREE.MeshBasicMaterial({ color: 0x1a1c20 });
  [[-0.02, 0.03], [0.02, 0.03], [-0.02, -0.03], [0.02, -0.03]].forEach(([hx, hy]) => {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.006, 8), holeM);
    hole.position.set(hx, hy, 0.016);
    bedOutlet.add(hole);
  });
  // charger plugged in with cable to nightstand
  bedOutlet.add(box(0.045, 0.05, 0.04, mat(0xe8e8e8, { roughness: 0.4 }), 0, 0.03, 0.035));
  scene.add(bedOutlet);
  makeInteractive(bedOutlet, 'bedoutlet');
  const cordM = mat(0x2a2d33);
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(BED_POS.x - 1.0, 0.66, ROOM.d / 2 - 0.12),
    new THREE.Vector3(BED_POS.x - 1.05, 0.5, ROOM.d / 2 - 0.22),
    new THREE.Vector3(BED_POS.x - 1.0, 0.48, ROOM.d / 2 - 0.3),
  ]);
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 12, 0.005, 6), cordM));
}

// ---------------- WARDROBE (front wall, left — openable) ----------------
const wardrobe = new THREE.Group();
let wdDoorL, wdDoorR;
{
  const W = 1.45, H = 2.1, D = 0.55;
  wardrobe.position.set(-2.2, 0, ROOM.d / 2 - 0.34);
  wardrobe.rotation.y = Math.PI; // doors face into the room
  const bodyM = mat(0x8a6845, { roughness: 0.65 });
  // carcass
  wardrobe.add(box(W, 0.06, D, bodyM, 0, H - 0.03, 0));
  wardrobe.add(box(W, 0.06, D, bodyM, 0, 0.08, 0));
  wardrobe.add(box(0.05, H, D, bodyM, -W / 2 + 0.025, H / 2, 0));
  wardrobe.add(box(0.05, H, D, bodyM, W / 2 - 0.025, H / 2, 0));
  wardrobe.add(box(W, H, 0.04, mat(0x6b4f33), 0, H / 2, -D / 2 + 0.02, false));
  // interior: rail + hanging clothes (visible when open)
  wardrobe.add(cyl(0.012, 0.012, W - 0.15, mat(0x9aa0a3, { metalness: 0.6, roughness: 0.3 }), 0, H - 0.25, 0).rotateZ(Math.PI / 2));
  const clothCols = [0xc0392b, 0x2f5d8a, 0x3e7d52, 0xc9a13b, 0x6a4a8c];
  clothCols.forEach((cc, i) => {
    const x = -0.4 + i * 0.2;
    wardrobe.add(cyl(0.004, 0.004, 0.1, mat(0x666a70), x, H - 0.3, 0));
    const shirt = box(0.15, 0.5, 0.04, mat(cc, { roughness: 0.9 }), x, H - 0.62, 0);
    shirt.castShadow = false;   // áo nằm trong tủ — shadow vô ích
    shirt.rotation.y = 0.15 * Math.sin(i * 2);
    wardrobe.add(shirt);
  });
  // shelf with folded clothes at bottom
  wardrobe.add(box(W - 0.12, 0.03, D - 0.1, bodyM, 0, 0.55, 0));
  wardrobe.add(box(0.25, 0.1, 0.3, mat(0xd8d3c8), -0.25, 0.62, 0));
  wardrobe.add(box(0.25, 0.14, 0.3, mat(0x4a6d8c), 0.2, 0.64, 0));
  // doors (pivot at outer edges)
  const doorM = mat(0x9a7a52, { roughness: 0.6 });
  wdDoorL = new THREE.Group();
  wdDoorL.position.set(-W / 2 + 0.03, 0, D / 2 - 0.02);
  wdDoorL.add(box(W / 2 - 0.04, H - 0.16, 0.04, doorM, (W / 2 - 0.04) / 2, H / 2, 0));
  wdDoorL.add(cyl(0.012, 0.012, 0.12, mat(0x3a3f47), W / 2 - 0.1, H / 2, 0.035));
  wardrobe.add(wdDoorL);
  wdDoorR = new THREE.Group();
  wdDoorR.position.set(W / 2 - 0.03, 0, D / 2 - 0.02);
  wdDoorR.add(box(W / 2 - 0.04, H - 0.16, 0.04, doorM, -(W / 2 - 0.04) / 2, H / 2, 0));
  wdDoorR.add(cyl(0.012, 0.012, 0.12, mat(0x3a3f47), -(W / 2 - 0.1), H / 2, 0.035));
  wardrobe.add(wdDoorR);
  scene.add(wardrobe);
  makeInteractive(wardrobe, 'wardrobe');
  addCollider(-2.2 - 0.78, -2.2 + 0.78, ROOM.d / 2 - 0.65, ROOM.d / 2);
}

// ---------------- TOY BOX (near rug — openable) ----------------
const toybox = new THREE.Group();
let tbLid, toysGroup;
{
  toybox.position.set(-0.95, 0, 2.5);   // cạnh tủ quần áo (tủ đã rộng hơn)
  toybox.rotation.y = 0;   // đặt ngay ngắn cạnh tủ
  const boxM = mat(0xc9762b, { roughness: 0.7 });
  toybox.add(box(0.6, 0.05, 0.4, boxM, 0, 0.025, 0));
  toybox.add(box(0.6, 0.3, 0.04, boxM, 0, 0.2, -0.18));
  toybox.add(box(0.6, 0.3, 0.04, boxM, 0, 0.2, 0.18));
  toybox.add(box(0.04, 0.3, 0.36, boxM, -0.28, 0.2, 0));
  toybox.add(box(0.04, 0.3, 0.36, boxM, 0.28, 0.2, 0));
  // toys inside (visible when lid open)
  toysGroup = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 10), mat(0xc0392b));
  ball.position.set(-0.12, 0.14, 0.02); ball.castShadow = true;
  const blockA = box(0.09, 0.09, 0.09, mat(0x2f5d8a), 0.08, 0.12, -0.06);
  blockA.rotation.y = 0.5;
  const blockB = box(0.08, 0.08, 0.08, mat(0x3e7d52), 0.16, 0.11, 0.08);
  const duck = new THREE.Group();
  duck.add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mat(0xf2c94c)));
  const duckHead = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), mat(0xf2c94c));
  duckHead.position.set(0.04, 0.05, 0); duck.add(duckHead);
  duck.position.set(-0.02, 0.12, 0.1);
  toysGroup.add(ball, blockA, blockB, duck);
  toysGroup.traverse(o => { if (o.isMesh) o.castShadow = false; });  // đồ chơi trong hộp kín
  toybox.add(toysGroup);
  // PART 7: hinge on the WALL side (+z local — front wall is behind the box)
  // so the lid swings TOWARD THE WALL when opened, like a real toy chest
  tbLid = new THREE.Group();
  tbLid.position.set(0, 0.35, 0.2);                  // hinge line at wall edge
  tbLid.add(box(0.64, 0.04, 0.44, mat(0xb56620, { roughness: 0.6 }), 0, 0.02, -0.2));
  toybox.add(tbLid);
  scene.add(toybox);
  makeInteractive(toybox, 'toybox');
}
const toyboxCol = addCollider(-1.45, -0.75, 1.35, 1.85);
function refreshToyboxCol() {
  toyboxCol.minX = toybox.position.x - 0.38; toyboxCol.maxX = toybox.position.x + 0.38;
  toyboxCol.minZ = toybox.position.z - 0.3;  toyboxCol.maxZ = toybox.position.z + 0.3;
}
refreshToyboxCol();

// ---------------- CEILING FAN (green, 3 blades) ----------------
const ceilFan = new THREE.Group();
let fanRotor;
{
  ceilFan.position.set(0.4, ROOM.h - 0.02, -0.4);
  // ARTIFACT FIX: hub sáng rực = specular highlight GGX của MẶT TRỜI trên
  // vật liệu roughness 0.4-0.55. Sun (4.5,3.4,-2.2) chiếu chéo đúng góc
  // phản xạ về camera ở giữa phòng → hotspot ngay tâm quạt. Fix vật liệu:
  // sơn mờ hoàn toàn (roughness 0.92, metalness 0) → hết đốm, không đổi đèn.
  const fanMat = mat(0x2f6d45, { roughness: 0.92, metalness: 0 });
  ceilFan.add(cyl(0.05, 0.05, 0.04, fanMat, 0, -0.02, 0));
  ceilFan.add(cyl(0.018, 0.018, 0.22, fanMat, 0, -0.13, 0));
  fanRotor = new THREE.Group();
  fanRotor.position.y = -0.26;
  fanRotor.add(cyl(0.07, 0.07, 0.07, mat(0x257a43, { roughness: 0.92, metalness: 0 }), 0, 0, 0));
  for (let i = 0; i < 3; i++) {
    // matte painted metal — fully diffuse, no specular hotspot
    const blade = box(0.62, 0.015, 0.14,
      mat(0x2e8e4f, { roughness: 0.92, metalness: 0 }), 0.36, -0.01, 0);
    blade.rotation.z = -0.06;
    const holder = new THREE.Group();
    holder.rotation.y = (i / 3) * Math.PI * 2;
    holder.add(blade);
    fanRotor.add(holder);
  }
  ceilFan.add(fanRotor);
  // ceiling fan must NOT cast shadows — sun is low, it smeared blade
  // shadows across the wall which looked broken
  ceilFan.traverse(o => { if (o.isMesh) o.castShadow = false; });
  scene.add(ceilFan);
  makeInteractive(ceilFan, 'fan');
}

// ---------------- WALL LED — MỘT cơ chế lắp đặt duy nhất ----------------
// ROOT CAUSE cũ: 2 LED dùng 2 cách attach khác nhau (một cái rotation.y=π +
// offset tay, một cái không xoay + offset khác) → pivot/origin lệch nhau.
// FIX: factory duy nhất — anchor TÍNH TỪ MẶT TƯỜNG: rear face = wallInner
// ngập EMBED 5mm (công thức, không phải số chỉnh mắt). Không rotation;
// mirror bằng dấu facing. Thêm tấm ốp suốt chiều dài → không hở đoạn nào.
let ledTube, ledLight, ledTube2, ledLight2, ledBar, ledBar2;
function makeWallLED(x, y, wallInnerZ, facing, id) {
  const DEPTH = 0.06, EMBED = 0.005;
  const g = new THREE.Group();
  // rear face = zCenter - facing*DEPTH/2 = wallInnerZ - facing*EMBED (ngập tường)
  g.position.set(x, y, wallInnerZ + facing * (DEPTH / 2 - EMBED));
  // castShadow=false: thanh ốp sát tường mà đổ bóng nghiêng theo mặt trời sẽ
  // tạo vệt lệch dưới đèn → nhìn như đèn LƠ LỬNG khỏi tường (bug user báo).
  g.add(box(1.9, 0.05, DEPTH, mat(0xd8dcda, { roughness: 0.4 }), 0, 0, 0, false));
  // tấm ốp nhôm CHẠY SUỐT chiều dài, áp mặt tường — khoảng cách đồng đều
  g.add(box(1.86, 0.062, 0.012, mat(0x9aa0a3, { roughness: 0.5 }),
    0, 0, -facing * (DEPTH / 2 - 0.006), false));
  const tube = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.03, 0.032),
    new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0x000000, roughness: 0.4 }));
  tube.position.set(0, -0.012, facing * 0.018);
  g.add(tube);
  const light = new THREE.PointLight(0xfff2dc, 0, 5.0, 1.0);
  light.position.set(0, -0.5, facing * 1.3);
  light.castShadow = false;
  g.add(light);
  scene.add(g);
  makeInteractive(g, id);
  return { group: g, tube, light };
}
{
  const bedLED = makeWallLED(0.95, 2.62, ROOM.d / 2 - 0.06, -1, 'ledbar');
  ledBar = bedLED.group; ledTube = bedLED.tube; ledLight = bedLED.light;
  const deskLED = makeWallLED(DESK.x, 2.55, -ROOM.d / 2 + 0.06, +1, 'ledbar2');
  ledBar2 = deskLED.group; ledTube2 = deskLED.tube; ledLight2 = deskLED.light;
}

// ---------------- AC — Mitsubishi (right wall, ABOVE THE WINDOW) ----------------
const ac = new THREE.Group();
let acFlap, acLED;
{
  // window is at right wall, z=-1.3, top ≈ 2.15 → AC sits just above it
  ac.position.set(ROOM.w / 2 - 0.14, 2.72, -1.3);   // cao hẳn trên mép cửa sổ (mép trên cửa ~2.19)
  ac.rotation.y = -Math.PI / 2;   // face into the room
  // thân máy DÀI hơn (1.35m) — đúng tỉ lệ điều hòa treo tường thật
  ac.add(box(1.35, 0.32, 0.22, mat(0xf2f3f1, { roughness: 0.35 })));
  ac.add(box(1.28, 0.015, 0.18, mat(0xd8dad6), 0, 0.15, 0, false));
  // label vẽ trên nền TRONG SUỐT + material nhận sáng như thân máy → đồng bộ màu
  const lc = document.createElement('canvas'); lc.width = 256; lc.height = 48;
  const lctx = lc.getContext('2d');
  lctx.clearRect(0, 0, 256, 48);                      // transparent background
  lctx.fillStyle = '#c8102e'; lctx.font = 'bold 20px Arial'; lctx.textAlign = 'center';
  lctx.fillText('▲ MITSUBISHI', 128, 22);
  lctx.fillStyle = '#5a6068'; lctx.font = '13px Arial';
  lctx.fillText('ELECTRIC — Inverter', 128, 41);
  const acLabelTex = new THREE.CanvasTexture(lc);
  acLabelTex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.09),
    new THREE.MeshStandardMaterial({ map: acLabelTex, transparent: true, roughness: 0.35 }));
  label.position.set(0, 0.02, 0.112);
  ac.add(label);
  acFlap = box(1.26, 0.015, 0.1, mat(0xe4e6e2), 0, -0.145, 0.06);
  ac.add(acFlap);
  acLED = new THREE.Mesh(new THREE.CircleGeometry(0.009, 10),
    new THREE.MeshBasicMaterial({ color: 0x222222 }));
  acLED.position.set(0.58, -0.1, 0.112);
  ac.add(acLED);
  scene.add(ac);
  makeInteractive(ac, 'ac');
}

// ---------------- MONITOR ----------------
const screenCanvas = document.createElement('canvas');
screenCanvas.width = 512; screenCanvas.height = 300;
const sctx = screenCanvas.getContext('2d');
const screenTex = new THREE.CanvasTexture(screenCanvas);
screenTex.colorSpace = THREE.SRGBColorSpace;

const monitor = new THREE.Group();
let screenMesh, screenLight, monLED;
{
  const g = monitor;
  g.position.set(DESK.x, DESK.y + 0.03, DESK.z - 0.18);   // chính giữa bàn
  g.add(cyl(0.14, 0.17, 0.03, mat(0x24262b), 0, 0.015, 0));
  g.add(box(0.05, 0.3, 0.05, mat(0x24262b), 0, 0.17, 0));
  // monitor 27" hiện đại near-borderless: panel 16:9, bezel ~6mm 3 cạnh, cằm dưới ~14mm
  g.add(box(1.132, 0.665, 0.045, mat(0x1b1d22, { roughness: 0.4 }), 0, 0.52 - 0.004, 0.02));
  screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.63),
    new THREE.MeshBasicMaterial({ map: screenTex }));
  screenMesh.position.set(0, 0.52 + 0.005, 0.045);
  g.add(screenMesh);
  monLED = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12),
    new THREE.MeshBasicMaterial({ color: 0x222222 }));
  monLED.position.set(0.5, 0.23, 0.047); g.add(monLED);
  screenLight = new THREE.PointLight(0x88aaff, 0, 2.2, 2);
  screenLight.position.set(0, 0.55, 0.35); g.add(screenLight);
  scene.add(g);
  makeInteractive(g, 'monitor');
}

// ---------------- PEN HOLDER (hộp trụ xanh dương đựng bút — trên bàn) ----------------
{
  const ph = new THREE.Group();
  ph.position.set(DESK.x - 0.72, DESK.y + 0.03, DESK.z - 0.28);
  // thân trụ xanh dương, rỗng miệng (vành trong tối)
  ph.add(cyl(0.055, 0.055, 0.13, mat(0x2f6fd6, { roughness: 0.45 }), 0, 0.065, 0));
  const inner = cyl(0.047, 0.047, 0.012, mat(0x1a2636, { roughness: 0.9 }), 0, 0.125, 0);
  inner.castShadow = false;
  ph.add(inner);
  // bút + đồ dùng học tập cắm trong hộp (bút chì vàng, bút bi xanh/đỏ, kéo, thước)
  const pens = [
    [0.02, 0.01, 0.19, 0xf2c744, 0.12],     // bút chì vàng
    [-0.018, 0.015, 0.17, 0x3556c9, -0.09], // bút bi xanh
    [0.005, -0.02, 0.165, 0xc93535, 0.07],  // bút bi đỏ
    [-0.012, -0.012, 0.185, 0x3aa655, -0.14], // bút xanh lá
  ];
  for (const [px, pz, h, col, tilt] of pens) {
    const pen = cyl(0.0045, 0.0045, h, mat(col, { roughness: 0.5 }), px, 0.06 + h / 2, pz, 8);
    pen.rotation.z = tilt; pen.rotation.x = tilt * 0.6;
    ph.add(pen);
  }
  // thước kẻ nhô lên
  const ruler = box(0.025, 0.16, 0.004, mat(0xe8dfc8, { roughness: 0.7 }), 0.025, 0.13, -0.015);
  ruler.rotation.z = -0.18;
  ph.add(ruler);
  scene.add(ph);
}

// ---------------- KEYBOARD + MOUSE ----------------
const keyboard = new THREE.Group();
{
  // CHÍNH GIỮA — cùng trục x với monitor và ghế (đều = DESK.x)
  keyboard.position.set(DESK.x, DESK.y + 0.035, DESK.z + 0.18);
  keyboard.rotation.y = 0;
  keyboard.add(box(0.62, 0.03, 0.2, mat(0x2a2d33, { roughness: 0.5 })));
  // ---- PHÍM: 48 mesh → 1 InstancedMesh (1 draw call thay vì 48) ----
  const keyM = mat(0x43474f, { roughness: 0.4 });
  const keyGeo = new THREE.BoxGeometry(0.036, 0.012, 0.036);
  const keysInst = new THREE.InstancedMesh(keyGeo, keyM, 48);
  const _km = new THREE.Matrix4();
  let ki = 0;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 12; c++) {
    _km.setPosition(-0.2585 + c * 0.047, 0.02, -0.069 + r * 0.046);
    keysInst.setMatrixAt(ki++, _km);
  }
  keysInst.instanceMatrix.needsUpdate = true;
  keysInst.castShadow = false;
  keyboard.add(keysInst);
  scene.add(keyboard);
  makeInteractive(keyboard, 'keyboard');
}
const mouse3d = new THREE.Group();
{
  mouse3d.position.set(DESK.x + 0.46, DESK.y + 0.03, DESK.z + 0.18);
  // LÓT CHUỘT — tấm cao su đen bo góc dưới chuột
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.006, 0.3),
    mat(0x16181d, { roughness: 0.95 }));
  pad.position.y = -0.025; pad.receiveShadow = true;
  mouse3d.add(pad);
  const padStitch = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.007, 0.285),
    mat(0x23262d, { roughness: 0.9 }));
  padStitch.position.y = -0.0245;
  mouse3d.add(padStitch);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), mat(0x2a2d33, { roughness: 0.4 }));
  body.scale.set(0.8, 0.5, 1.2); body.castShadow = true;
  mouse3d.add(body);
  scene.add(mouse3d);
  makeInteractive(mouse3d, 'mouse');
}

// ---------------- PC CASE — RTX 5070 Ti build ----------------
const pc = new THREE.Group();
let pcLED, fanBlades, pcButton, ethPortGlow, gpuGlow, gpuFans = [], rgbStrip;
const gpuLabelCanvas = document.createElement('canvas');
gpuLabelCanvas.width = 256; gpuLabelCanvas.height = 64;
{
  const glc = gpuLabelCanvas.getContext('2d');
  glc.fillStyle = '#0c0e12'; glc.fillRect(0, 0, 256, 64);
  glc.fillStyle = '#76b900'; glc.font = 'bold 26px Arial'; glc.textAlign = 'center';
  glc.fillText('GEFORCE RTX', 128, 27);
  glc.fillStyle = '#e8edf4'; glc.font = 'bold 24px Arial';
  glc.fillText('5070 Ti', 128, 54);
}
const gpuLabelTex = new THREE.CanvasTexture(gpuLabelCanvas);
gpuLabelTex.colorSpace = THREE.SRGBColorSpace;
{
  pc.position.set(DESK.x + 1.55, 0, DESK.z + 0.1);
  pc.add(box(0.28, 0.66, 0.58, mat(0x1d2026, { roughness: 0.45, metalness: 0.25 }), 0, 0.33, 0));
  const glassSide = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x0d1117, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.3 }));
  glassSide.rotation.y = Math.PI / 2; glassSide.position.set(0.142, 0.35, 0);
  pc.add(glassSide);
  pc.add(box(0.015, 0.4, 0.4, mat(0x14401f, { roughness: 0.6 }), 0.06, 0.4, -0.02));
  pc.add(box(0.10, 0.05, 0.34, mat(0x2b2e35, { roughness: 0.35, metalness: 0.4 }), 0.08, 0.30, 0.02));
  const gpuLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.045),
    new THREE.MeshBasicMaterial({ map: gpuLabelTex }));
  gpuLabel.rotation.y = Math.PI / 2;
  gpuLabel.position.set(0.133, 0.30, 0.02);
  pc.add(gpuLabel);
  for (let k = 0; k < 2; k++) {
    const gf = new THREE.Group();
    gf.position.set(0.132, 0.265, -0.08 + k * 0.19);
    gf.rotation.y = Math.PI / 2;
    gf.add(new THREE.Mesh(new THREE.RingGeometry(0.032, 0.037, 20),
      new THREE.MeshBasicMaterial({ color: 0x3a3f47, side: THREE.DoubleSide })));
    const blades = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.028),
        new THREE.MeshBasicMaterial({ color: 0x6b7280, side: THREE.DoubleSide }));
      b.position.y = 0.017;
      const p = new THREE.Group(); p.add(b); p.rotation.z = (i / 5) * Math.PI * 2;
      blades.add(p);
    }
    gf.add(blades);
    gpuFans.push(blades);
    pc.add(gf);
  }
  gpuGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.008),
    new THREE.MeshBasicMaterial({ color: 0x111111 }));
  gpuGlow.rotation.y = Math.PI / 2; gpuGlow.position.set(0.134, 0.328, 0.02);
  pc.add(gpuGlow);
  pc.add(box(0.24, 0.62, 0.02, mat(0x15171c), 0, 0.33, 0.293));
  rgbStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.5),
    new THREE.MeshBasicMaterial({ color: 0x111111 }));
  rgbStrip.position.set(-0.1, 0.33, 0.304); pc.add(rgbStrip);
  const fanG = new THREE.Group();
  fanG.position.set(0.02, 0.24, 0.305);
  fanG.add(new THREE.Mesh(new THREE.RingGeometry(0.085, 0.095, 24),
    new THREE.MeshBasicMaterial({ color: 0x555a63, side: THREE.DoubleSide })));
  fanBlades = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 0.075),
      new THREE.MeshBasicMaterial({ color: 0x7d838d, side: THREE.DoubleSide }));
    b.position.y = 0.045;
    const p = new THREE.Group(); p.add(b); p.rotation.z = (i / 5) * Math.PI * 2;
    fanBlades.add(p);
  }
  fanG.add(fanBlades);
  pc.add(fanG);
  pcButton = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 16),
    mat(0x3d424b, { roughness: 0.3 }));
  pcButton.rotation.x = Math.PI / 2; pcButton.position.set(0.02, 0.56, 0.30);
  pc.add(pcButton);
  pcLED = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12),
    new THREE.MeshBasicMaterial({ color: 0x222222 }));
  pcLED.position.set(0.075, 0.56, 0.305); pc.add(pcLED);
  ethPortGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.025),
    new THREE.MeshBasicMaterial({ color: 0x111111 }));
  ethPortGlow.rotation.y = Math.PI; ethPortGlow.position.set(0, 0.35, -0.291);
  pc.add(ethPortGlow);
  scene.add(pc);
  makeInteractive(pc, 'pc');
}

// ---------------- ROUTER ----------------
const router = new THREE.Group();
let routerLEDpwr, routerLEDnet;
{
  router.position.set(DESK.x - 1.0, DESK.y + 0.03, DESK.z - 0.25);
  router.rotation.y = 0.35;
  // PART 2 — matte white body (TP-Link/Xiaomi style): off-white, not #FFF,
  // subtle roughness variation between body / top plate / antennas
  router.add(box(0.34, 0.05, 0.22, mat(0xeceae5, { roughness: 0.65 })));
  router.add(box(0.32, 0.012, 0.2, mat(0xf2f0eb, { roughness: 0.5 }), 0, 0.031, 0, false)); // glossier top plate
  const antM = mat(0xe8e6e1, { roughness: 0.55 });
  const a1 = cyl(0.008, 0.008, 0.18, antM, -0.12, 0.11, -0.08); a1.rotation.x = -0.25; router.add(a1);
  const a2 = cyl(0.008, 0.008, 0.18, antM, 0.12, 0.11, -0.08); a2.rotation.x = -0.25; router.add(a2);
  routerLEDpwr = new THREE.Mesh(new THREE.CircleGeometry(0.009, 10),
    new THREE.MeshBasicMaterial({ color: 0x222222 }));
  routerLEDpwr.rotation.x = -Math.PI / 2; routerLEDpwr.position.set(-0.1, 0.038, 0.06);
  router.add(routerLEDpwr);
  routerLEDnet = routerLEDpwr.clone();
  routerLEDnet.material = new THREE.MeshBasicMaterial({ color: 0x222222 });
  routerLEDnet.position.set(-0.05, 0.038, 0.06);
  router.add(routerLEDnet);
  scene.add(router);
  makeInteractive(router, 'router');
}

// ---------------- ETHERNET CABLE ----------------
const ethGroup = new THREE.Group();
scene.add(ethGroup);
const ethPlug = new THREE.Group();
{
  ethPlug.add(box(0.05, 0.035, 0.07, mat(0xd8b23a, { roughness: 0.5 })));
  scene.add(ethPlug);
  makeInteractive(ethPlug, 'ethernet');
}
function routerWorldPort() { return router.localToWorld(new THREE.Vector3(0.15, 0.02, 0.1)); }
function pcWorldPort() { return pc.localToWorld(new THREE.Vector3(0, 0.35, -0.30)); }
let ethMesh = null;
function rebuildEthernet(plugged) {
  if (ethMesh) { ethGroup.remove(ethMesh); ethMesh.geometry.dispose(); }
  const a = routerWorldPort();
  const b = plugged ? pcWorldPort() : pc.localToWorld(new THREE.Vector3(-0.05, 0.02, -0.42));
  const mid1 = new THREE.Vector3((a.x + b.x) / 2 - 0.2, 0.55, (a.z + b.z) / 2 - 0.35);
  const mid2 = new THREE.Vector3(b.x - 0.35, plugged ? b.y * 0.55 : 0.12, b.z - 0.15);
  const curve = new THREE.CatmullRomCurve3([a, mid1, mid2, b]);
  ethMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.009, 8),
    mat(0xd8b23a, { roughness: 0.6 }));
  ethMesh.castShadow = true;
  ethGroup.add(ethMesh);
  ethPlug.position.copy(b);
  if (plugged) { ethPlug.rotation.set(0, 0, 0); ethPlug.position.z += 0.03; }
  else { ethPlug.rotation.set(Math.PI / 2, 0, 0.4); ethPlug.position.y = 0.02; }
}

// ---------------- POWER STRIP + cords ----------------
const strip = new THREE.Group();
let stripSwitch, stripLED;
{
  strip.position.set(DESK.x + 0.7, 0.035, -ROOM.d / 2 + 0.28);
  strip.add(box(0.5, 0.07, 0.14, mat(0xe8e4dc, { roughness: 0.6 })));
  const sockM = mat(0x2c2f35);
  for (let i = 0; i < 3; i++) strip.add(box(0.08, 0.012, 0.08, sockM, -0.14 + i * 0.14, 0.04, 0, false));
  stripSwitch = box(0.07, 0.03, 0.05, mat(0xc0392b, { roughness: 0.4 }), 0.19, 0.05, 0);
  strip.add(stripSwitch);
  stripLED = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10),
    new THREE.MeshBasicMaterial({ color: 0x220000 }));
  stripLED.rotation.x = -Math.PI / 2; stripLED.position.set(0.19, 0.052, 0.04);
  strip.add(stripLED);
  scene.add(strip);
  makeInteractive(strip, 'strip');

  const wallPt = new THREE.Vector3(strip.position.x + 0.5, 0.25, -ROOM.d / 2 + 0.06);
  const c0 = new THREE.CatmullRomCurve3([
    strip.position.clone().add(new THREE.Vector3(0.25, 0, 0)),
    new THREE.Vector3(strip.position.x + 0.45, 0.03, strip.position.z - 0.05),
    wallPt]);
  const cordM = mat(0x1c1e22);
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(c0, 16, 0.008, 6), cordM));
  scene.add(box(0.09, 0.13, 0.03, mat(0xf0ede6), wallPt.x, 0.26, -ROOM.d / 2 + 0.065, false));

  const targets = [
    pc.position.clone().add(new THREE.Vector3(0, 0.1, -0.28)),
    new THREE.Vector3(DESK.x - 0.05, DESK.y - 0.02, DESK.z - 0.5),
    new THREE.Vector3(DESK.x + 0.95, DESK.y - 0.02, DESK.z - 0.5),
  ];
  targets.forEach((t, i) => {
    const s0 = strip.position.clone().add(new THREE.Vector3(-0.14 + i * 0.14, 0.05, 0));
    const mid = new THREE.Vector3((s0.x + t.x) / 2, 0.02, (s0.z + t.z) / 2 + 0.2);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([s0, mid, t]), 20, 0.007, 6), cordM));
  });
}

// ---------------- DESK LAMP ----------------
const lamp = new THREE.Group();
let lampBulb, lampSpot, lampHead;
{
  lamp.position.set(DESK.x + 0.95, DESK.y + 0.03, DESK.z - 0.3);
  // ---- modern architect lamp: matte charcoal + brass, ARTICULATED arm ----
  // silhouette chữ Z thanh mảnh: tay dưới ngả SAU, tay trên vươn LÊN TRƯỚC,
  // đầu đèn gần NẰM NGANG (chỉ chúc 30°) → dáng "ngẩng", không cúi gằm.
  const body = mat(0x2b2e33, { roughness: 0.55, metalness: 0.2 });
  const brass = mat(0xb8945a, { roughness: 0.35, metalness: 0.65 });
  // weighted base, two tiers
  lamp.add(cyl(0.1, 0.115, 0.022, body, 0, 0.011, 0));
  lamp.add(cyl(0.045, 0.055, 0.024, brass, 0, 0.034, 0));
  // LOWER ARM: base (0,0.045) → elbow (0.09,0.38) — leans BACK
  const armLen1 = Math.hypot(0.09, 0.335);
  const arm1 = cyl(0.0095, 0.011, armLen1, body, 0.045, 0.2125, 0);
  arm1.rotation.z = -Math.atan2(0.09, 0.335);
  lamp.add(arm1);
  // brass elbow joint + tension knob
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 10), brass);
  elbow.position.set(0.09, 0.38, 0); elbow.castShadow = true;
  lamp.add(elbow);
  const knob = cyl(0.012, 0.012, 0.034, brass, 0.09, 0.38, 0);
  knob.rotation.x = Math.PI / 2;
  lamp.add(knob);
  // UPPER ARM: elbow (0.09,0.38) → head (-0.16,0.68) — reaches UP & FORWARD
  const armLen2 = Math.hypot(0.25, 0.3);
  const arm2 = cyl(0.0085, 0.0095, armLen2, body, -0.035, 0.53, 0);
  arm2.rotation.z = Math.atan2(0.25, 0.3);
  lamp.add(arm2);
  // brass wrist joint
  const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), brass);
  wrist.position.set(-0.16, 0.68, 0); wrist.castShadow = true;
  lamp.add(wrist);
  // HEAD at apex (~1.47m world): cone shade axis chỉ chúc 30° dưới ngang —
  // miệng đèn hướng về giữa bàn, silhouette rõ ràng NGẨNG LÊN
  lampHead = new THREE.Group();
  lampHead.position.set(-0.19, 0.685, 0);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.15, 22, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide }));
  shade.rotation.z = -1.047;   // mouth: 60° khỏi thẳng đứng = chỉ 30° dưới ngang
  shade.castShadow = true;
  lampHead.add(shade);
  // brass ring at the mouth (đồng trục với chao)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.005, 8, 26), brass);
  rim.rotation.z = -1.047; rim.rotation.x = 0;
  // torus mặc định nằm trong mặt XY quanh trục Z — cần trục = trục chao:
  rim.rotation.set(0, 0, -1.047);
  rim.rotateX(Math.PI / 2);
  rim.position.set(-0.065, -0.0375, 0);
  lampHead.add(rim);
  lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xfff6da, emissive: 0x000000 }));
  lampBulb.position.set(-0.045, -0.026, 0);
  lampHead.add(lampBulb);
  lamp.add(lampHead);
  // spotlight từ trên cao rọi xuống trung tâm bàn — sáng CẢ bàn học
  // đèn bàn: penumbra cao + radius → bóng CỤC BỘ mềm trên mặt bàn,
  // shadow camera near/far bó trong tầm bàn để không "xuyên" đi xa
  lampSpot = new THREE.SpotLight(0xffd9a0, 0, 4.5, 1.15, 0.7, 1.2);
  lampSpot.position.set(-0.21, 0.67, 0);
  lampSpot.castShadow = true;
  lampSpot.shadow.mapSize.set(1024, 1024);
  lampSpot.shadow.bias = -0.0004;
  lampSpot.shadow.normalBias = 0.015;
  lampSpot.shadow.camera.near = 0.15;
  lampSpot.shadow.camera.far = 3.5;
  const tgt = new THREE.Object3D(); tgt.position.set(-1.2, -0.72, 0.3);
  lamp.add(tgt); lampSpot.target = tgt;
  lamp.add(lampSpot);
  scene.add(lamp);
  makeInteractive(lamp, 'lamp');
}

// ---------------- PHONE ----------------
const phone = new THREE.Group();
let phoneScreenMesh;
{
  phone.position.set(DESK.x + 1.05, DESK.y + 0.04, DESK.z + 0.18);
  phone.rotation.y = -0.4;
  phone.add(box(0.075, 0.012, 0.15, mat(0x14161a, { roughness: 0.3 })));
  phoneScreenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.135),
    new THREE.MeshBasicMaterial({ color: 0x05070c }));
  phoneScreenMesh.rotation.x = -Math.PI / 2; phoneScreenMesh.position.y = 0.0065;
  phone.add(phoneScreenMesh);
  scene.add(phone);
  makeInteractive(phone, 'phone');
}

// ---------------- BOOK ----------------
const book = new THREE.Group();
let bookOpen = false, bookPage = 0;
const bookPages = [
  ['CHƯƠNG 1', 'Căn phòng là một\nhệ thống.\n\nMỗi đồ vật có\ntrạng thái riêng.'],
  ['CHƯƠNG 2', 'Điện đi từ tường\n→ ổ cắm\n→ thiết bị.\n\nNgắt một mắt xích,\ncả chuỗi dừng lại.'],
  ['CHƯƠNG 3', 'Mạng cũng vậy:\nRouter → cáp → PC.\nRouter → Wi-Fi → điện thoại.'],
  ['KẾT', 'Hành động của bạn\nlàm thế giới nhỏ này\nthay đổi thật sự.\n\n(hết)'],
];
const pageCanvasL = document.createElement('canvas'); pageCanvasL.width = 256; pageCanvasL.height = 256;
const pageCanvasR = document.createElement('canvas'); pageCanvasR.width = 256; pageCanvasR.height = 256;
const pageTexL = new THREE.CanvasTexture(pageCanvasL);
const pageTexR = new THREE.CanvasTexture(pageCanvasR);
let coverL, coverR, pageL, pageR;
{
  book.position.set(DESK.x - 0.85, DESK.y + 0.05, DESK.z + 0.25);
  book.rotation.y = 0.3;
  const covM = mat(0x8c3030, { roughness: 0.6 });
  coverL = box(0.16, 0.015, 0.24, covM, -0.08, 0, 0);
  coverR = box(0.16, 0.015, 0.24, covM, 0.08, 0, 0);
  const paper = mat(0xf3ecd9, { roughness: 0.9 });
  book.add(box(0.15, 0.03, 0.23, paper, 0, 0.012, 0));
  pageL = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.23),
    new THREE.MeshStandardMaterial({ map: pageTexL, roughness: 0.9 }));
  pageL.rotation.x = -Math.PI / 2; pageL.position.set(-0.078, 0.031, 0); pageL.visible = false;
  pageR = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.23),
    new THREE.MeshStandardMaterial({ map: pageTexR, roughness: 0.9 }));
  pageR.rotation.x = -Math.PI / 2; pageR.position.set(0.078, 0.031, 0); pageR.visible = false;
  book.add(coverL, coverR, pageL, pageR);
  scene.add(box(0.17, 0.03, 0.25, mat(0x2f5d8a), DESK.x - 1.12, DESK.y + 0.045, DESK.z + 0.28));
  scene.add(box(0.16, 0.03, 0.23, mat(0xc9a13b), DESK.x - 1.12, DESK.y + 0.075, DESK.z + 0.27));
  scene.add(book);
  makeInteractive(book, 'book');
}
function drawPage(cv, title, text) {
  const c = cv.getContext('2d');
  c.fillStyle = '#f3ecd9'; c.fillRect(0, 0, 256, 256);
  c.fillStyle = '#6b5d49';
  c.font = 'bold 22px Georgia'; c.fillText(title, 22, 42);
  c.font = '17px Georgia';
  text.split('\n').forEach((ln, i) => c.fillText(ln, 22, 78 + i * 24));
}
function updateBookVisual() {
  if (bookOpen) {
    coverL.position.set(-0.155, 0.008, 0); coverR.position.set(0.155, 0.008, 0);
    pageL.visible = pageR.visible = true;
    const p = bookPages, li = bookPage * 2, ri = bookPage * 2 + 1;
    drawPage(pageCanvasL, p[li] ? p[li][0] : '', p[li] ? p[li][1] : '');
    drawPage(pageCanvasR, p[ri] ? p[ri][0] : '', p[ri] ? p[ri][1] : '(trang trống)');
    pageTexL.needsUpdate = true; pageTexR.needsUpdate = true;
  } else {
    coverL.position.set(-0.08, 0, 0); coverR.position.set(0.08, 0, 0);
    pageL.visible = pageR.visible = false;
  }
}
updateBookVisual();

// (vở vẽ 3D đã bỏ — Paint và IDE giờ là app trong Windows 11)
let paintOpenFlag = false;   // giữ biến để các check overlay không đổi
function closePaint() {}

// ---------------- WALL CLOCK (left wall — real system time) ----------------
const wallClock = new THREE.Group();
let clockHourHand, clockMinHand, clockSecHand;
let clockHourShadow, clockMinShadow, clockSecShadow;
{
  wallClock.position.set(-ROOM.w / 2 + 0.07, 2.25, 0.9);   // treo CAO hơn (yêu cầu user)
  wallClock.rotation.y = Math.PI / 2;          // face into the room
  // khung gỗ + mặt trắng
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 12, 40), mat(0x6d5b45, { roughness: 0.6 }));
  wallClock.add(rim);
  const faceCv = document.createElement('canvas'); faceCv.width = faceCv.height = 512;
  {
    const c = faceCv.getContext('2d');
    c.fillStyle = '#f6f3ea'; c.beginPath(); c.arc(256, 256, 256, 0, 7); c.fill();
    // vignette nhẹ quanh viền (mặt đồng hồ thật hơi tối dần ra mép)
    const vg = c.createRadialGradient(256, 256, 170, 256, 256, 256);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.08)');
    c.fillStyle = vg; c.beginPath(); c.arc(256, 256, 256, 0, 7); c.fill();
    // SỐ 1-12 ở bán kính ~0.78R (tỷ lệ đồng hồ thật; trước đây 0.69R quá sát tâm)
    c.fillStyle = '#26292e'; c.font = '600 58px Georgia'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) {
      const a = i / 12 * Math.PI * 2;
      c.fillText(String(i), 256 + Math.sin(a) * 196, 256 - Math.cos(a) * 196);
    }
    // vạch phút mảnh (60 vạch, vạch 5-phút đậm hơn vẽ bằng mesh riêng)
    c.strokeStyle = '#8b8f96'; c.lineWidth = 2;
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 0) continue;
      const a = i / 60 * Math.PI * 2;
      c.beginPath();
      c.moveTo(256 + Math.sin(a) * 236, 256 - Math.cos(a) * 236);
      c.lineTo(256 + Math.sin(a) * 246, 256 - Math.cos(a) * 246);
      c.stroke();
    }
  }
  const faceTex = new THREE.CanvasTexture(faceCv); faceTex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.235, 40),
    new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.85 }));
  face.position.z = 0.004; wallClock.add(face);
  // 12 vạch giờ — ĐẨY RA SÁT MÉP (r=0.219, dài ≤0.022) để KHÔNG đè lên số
  // (số nằm ở bán kính ~0.18; vạch cũ r=0.2 dài 0.045 phủ 0.178–0.222 → đè số)
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const len = i % 3 === 0 ? 0.022 : 0.014;
    const tick = box(i % 3 === 0 ? 0.010 : 0.005, len, 0.004,
      mat(0x2b2e33), Math.sin(a) * (0.23 - len / 2), Math.cos(a) * (0.23 - len / 2), 0.008, false);
    tick.rotation.z = -a;
    wallClock.add(tick);
  }
  // kim: pivot ĐÚNG TÂM — thân kim + đuôi ngắn phía sau tâm (như đồng hồ thật)
  function hand(len, w, col, z, tail, transparent) {
    const g = new THREE.Group();
    g.position.z = z;
    const m = transparent
      ? new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22 })
      : mat(col);
    g.add(box(w, len, 0.003, m, 0, (len - tail) / 2, 0, false));   // mesh lệch để pivot = tâm
    wallClock.add(g);
    return g;
  }
  // tỷ lệ đồng hồ thật: kim giờ ~0.52R, kim phút ~0.8R, kim giây ~0.88R (R=0.235)
  clockHourHand = hand(0.125, 0.013, 0x26292e, 0.012, 0.02);
  clockMinHand  = hand(0.19,  0.009, 0x26292e, 0.016, 0.025);
  clockSecHand  = hand(0.245, 0.0035, 0xc0392b, 0.020, 0.055);   // đuôi dài + đối trọng
  // đối trọng kim giây (tròn, phía sau tâm)
  {
    const cw = new THREE.Mesh(new THREE.CircleGeometry(0.011, 12),
      new THREE.MeshBasicMaterial({ color: 0xc0392b }));
    cw.position.y = -0.042; clockSecHand.add(cw);
  }
  // BÓNG KIM — hướng bóng CỐ ĐỊNH theo nguồn sáng phòng (không xoay theo kim):
  // 3 bản sao tối mờ, offset (+x,−y) trong không gian mặt đồng hồ, góc sync mỗi frame
  clockHourShadow = hand(0.125, 0.013, 0x000000, 0.009, 0.02, true);
  clockMinShadow  = hand(0.19,  0.009, 0x000000, 0.010, 0.025, true);
  clockSecShadow  = hand(0.245, 0.0035, 0x000000, 0.011, 0.055, true);
  [clockHourShadow, clockMinShadow, clockSecShadow].forEach(sh => { sh.position.x = 0.005; sh.position.y = -0.005; });
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), mat(0x1c1e22, { roughness: 0.3, metalness: 0.4 }));
  cap.position.z = 0.024; wallClock.add(cap);
  // KÍNH — chỏm cầu mỏng bóng loáng, bắt highlight từ đèn phòng (phản chiếu thật
  // theo ánh sáng scene, không decal fake)
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 32, 16, 0, Math.PI * 2, 0, 0.78),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.04,
      metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06,
      depthWrite: false, side: THREE.FrontSide,
    }));
  glass.rotation.x = Math.PI / 2;
  glass.position.z = -0.285;      // chỏm cầu nhô ra ~0.055 trước mặt số
  wallClock.add(glass);
  scene.add(wallClock);
}
// cập nhật kim theo Date() thật — gọi từ tick (không texture fake)
let _lastTickSec = -1;
function updateWallClock() {
  const now = new Date();
  const sec = now.getSeconds() + now.getMilliseconds() / 1000;
  // tick sound: chỉ nghe khi ĐỨNG GẦN, âm lượng giảm theo khoảng cách
  if (now.getSeconds() !== _lastTickSec) {
    _lastTickSec = now.getSeconds();
    const d2 = player.pos.distanceTo(wallClock.position);
    if (d2 < 2.2) audio.click(1900, 0.015, 0.12 * (1 - d2 / 2.2));
  }
  const min = now.getMinutes() + sec / 60;
  const hr  = (now.getHours() % 12) + min / 60;
  clockSecHand.rotation.z  = -sec / 60 * Math.PI * 2;   // TRÔI liên tục theo ms — không giật bậc
  clockMinHand.rotation.z  = -min / 60 * Math.PI * 2;   // trôi liên tục (không nhảy phút)
  clockHourHand.rotation.z = -hr / 12 * Math.PI * 2;    // trôi liên tục
  // bóng kim theo cùng góc (offset vị trí cố định — hướng sáng phòng không đổi)
  clockSecShadow.rotation.z  = clockSecHand.rotation.z;
  clockMinShadow.rotation.z  = clockMinHand.rotation.z;
  clockHourShadow.rotation.z = clockHourHand.rotation.z;
}

// ---------------- LIGHTS ----------------
const ambient = new THREE.AmbientLight(0xffffff, 0.32);
scene.add(ambient);
const hemi = new THREE.HemisphereLight(0xbcd3ec, 0x6b5a45, 0.42);   // sky/ground bounce
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2dd, 1.9);
sun.position.set(4.5, 3.4, -2.2);   // sunlight comes from the RIGHT wall window
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);               // one clean shadow source
sun.shadow.camera.left = -3.4; sun.shadow.camera.right = 3.4;   // frustum bó sát phòng → px/m cao hơn
sun.shadow.camera.top = 3.4; sun.shadow.camera.bottom = -3.4;
sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 13;
sun.shadow.bias = -0.0002;          // giảm |bias| → bóng bám sát chân vật (bớt peter-panning)
sun.shadow.normalBias = 0.015;
// LƯU Ý (sửa nhận định sai trước đây): shadow.radius KHÔNG có tác dụng với
// PCFSoftShadowMap (three.js docs). Độ mềm đến từ chính PCFSoft kernel.
scene.add(sun);
// room fill light — NO shadow casting (a shadow-casting point light here
// smeared fan blades onto the walls — looked wrong)
// fill light — DỜI KHỎI vị trí quạt trần (trước đây nằm ngay dưới bầu quạt
// (0.4,2.6,-0.4) làm bầu + cánh quạt sáng rực như bóng đèn)
// (ceilLight point-light ma đã xóa — nó tạo đốm tròn trên trần ban đêm
// dù không có fixture nào. Fill chuyển vào hemi bên dưới: không vị trí điểm
// → không thể tạo hotspot.)

// ============================================================
// PLAYER — pure FIRST PERSON. You are the camera; the mouse
// rotates YOUR view around yourself (you = center of the compass).
// ============================================================
const player = {
  pos: new THREE.Vector3(0.8, 0, 0.4),
  
  vy: 0,
  grounded: true,
};
const cam = {
  yaw: Math.PI * 0.9,      // your view direction
  pitch: 0.06,             // -1.5 (straight up / ceiling) … 1.5 (straight down)
  sens: 1,
};
const EYE = 1.45;
let pose = 'free';         // free | sitting | sleeping
let poseAnim = null;
const sleepFade = document.createElement('div');
sleepFade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity 1.1s;z-index:28';
document.body.appendChild(sleepFade);

// ---- NEW CONTROLLER (controller.js) — input + movement + camera, per spec ----
const ctrl = createFPSController({
  camera, cam, player, collide, EYE,
  isUIOpen: () => desktop.isOpen() || phoneUI.isOpen() || paintOpenFlag,
  getPose: () => pose,
  hasPoseAnim: () => !!poseAnim,
});
const keys = ctrl.keys;   // existing references (Shift for drag etc.) keep working
ctrl.syncFromCam();       // initial orientation from cam.yaw/pitch
// FIX (audit-verified): setInterval 250ms từng gọi ctrl.clearKeys() khi
// overlay mở → xóa phím ĐANG GIỮ VẬT LÝ → OS repeat chỉ hồi sinh phím cuối
// → phím giữ trước đó chết ("A stops working"). ĐÃ XÓA interval đó.
// Thay bằng: KHÔNG xóa state — chỉ CHẶN TIÊU THỤ. ctrl.update() vốn không
// chạy khi UI mở?  Không — nó chạy, nên chặn tại nguồn: fpscontroller đọc
// keys nhưng movement bị treo qua isUIOpen() trong chính update loop của
// app (pose vẫn free). Giải pháp tối thiểu đúng audit: bọc movementKeyHeld
// tiêu thụ trong tick — nhưng KHÔNG đổi controller. Cách sạch nhất không
// đụng controller: khi UI mở, keydown mới đã bị isUIOpen() chặn sẵn;
// phím giữ từ trước vẫn nằm trong state và sẽ được keyup NHẢ ĐÚNG lúc
// user thả tay (keyup không bị chặn ở đâu cả — audit #7). Movement khi
// UI mở vô hại vì con trỏ đang ở overlay; nếu user vẫn giữ W thì đi
// trong phòng phía sau — hành vi giống hệt Minecraft khi mở chat khi
// đang giữ phím trước đó. KHÔNG interval, KHÔNG clear, state luôn khớp
// bàn phím vật lý.


// ============================================================
// MOUSE LOOK — two modes, both with correct signs:
//  • POINTER LOCK (click empty space to enter, Esc to exit):
//    true FPS — physical mouse LEFT always looks LEFT. Crosshair UI.
//  • DRAG fallback (button held): "grab the world" — the scene follows
//    the hand, which is what drag gestures must do (Street View rule).
//    The old code used the FPS sign for DRAGGING → felt reversed.
// ============================================================
const MOVABLE = { chair: true, toybox: true, plant: true };
let dragging = false, downPos = null;
let locked = false;
let cursorX = 0, cursorY = 0, cursorDirty = false;  // hover raycast throttled to tick

// crosshair (visible only in pointer-lock mode)
const crosshair = document.createElement('div');
crosshair.style.cssText = 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;' +
  'border-radius:50%;background:rgba(255,255,255,.9);box-shadow:0 0 4px rgba(0,0,0,.8);z-index:24;display:none;pointer-events:none';
document.body.appendChild(crosshair);

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  crosshair.style.display = locked ? 'block' : 'none';
  renderer.domElement.style.cursor = locked ? 'none' : 'default';
  if (locked) { dragging = false; downPos = null; toast('🎯 Chế độ FPS — Esc để thả chuột'); }
});
document.addEventListener('mousemove', e => {
  if (!locked) return;
  // TRUE FPS convention: raw movementX/Y → controller, applied same frame
  ctrl.addLook(e.movementX || 0, e.movementY || 0);
});
function exitLock() { if (locked) document.exitPointerLock(); }
let grabbing = null;              // { id, group, offset } while dragging an object
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const planeHit = new THREE.Vector3();

renderer.domElement.addEventListener('pointerdown', e => {
  if (locked) {
    // pointer-lock: click = interact with whatever the crosshair is on
    audio.unlock();
    const res = pick({ clientX: innerWidth / 2, clientY: innerHeight / 2 });
    if (res) handleClick(res.group.userData.id, res);
    return;
  }
  downPos = [e.clientX, e.clientY];
  // PROBE-CAUGHT BUG: setPointerCapture can throw NotFoundError (stale/
  // synthetic pointer id). Uncaught, it ABORTS this handler before
  // `dragging = true`, leaving input in a broken half-state.
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (_) {}
  // grab movable object?
  const res = pick(e);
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
  if (grabbing) {
    if (!(e.buttons & 1)) { grabbing = null; renderer.domElement.style.cursor = 'default'; return; }
    const p = rayToFloor(e);
    if (p) {
      const g = grabbing.group;
      const np = p.add(grabbing.offset);
      // keep inside room with margin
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
    // DRAG = grab the world: scene follows the hand → INVERTED vs FPS sign
    ctrl.addLook(-(e.movementX ?? 0), -(e.movementY ?? 0));
    // DOM writes chỉ 1 LẦN khi bắt đầu kéo (không phải mỗi event!)
    if (hovered) { setEmissive(hovered, false); hovered = null; tip.classList.add('hidden'); }
    if (lastCursor !== 'grabbing') { renderer.domElement.style.cursor = 'grabbing'; lastCursor = 'grabbing'; }
    return;
  }
  // not dragging: just remember cursor — hover raycast runs throttled in tick
  cursorX = e.clientX; cursorY = e.clientY; cursorDirty = true;
});
renderer.domElement.addEventListener('pointercancel', () => {
  dragging = false; downPos = null; grabbing = null;
});
renderer.domElement.addEventListener('pointerup', e => {
  if (grabbing) {
    const wasMoved = grabbing.moved;
    const id = grabbing.id;
    grabbing = null;
    renderer.domElement.style.cursor = 'default';
    downPos = null;
    if (!wasMoved) {           // simple click on the object → interact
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
  if (moved > 6 || e.button === 2) return;
  audio.unlock();
  const res = pick(e);
  if (res) {
    document.getElementById('hints').classList.add('faded');
    handleClick(res.group.userData.id, res);
    return;
  }
  // clicked EMPTY SPACE → enter pointer-lock FPS mode (like clicking into Minecraft)
  if (pose === 'free' && !desktop.isOpen() && !phoneUI.isOpen() && !paintOpenFlag)
    renderer.domElement.requestPointerLock();
});
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
// ---------------- wheel = FOV zoom, both directions, all browsers ----------------
// ROOT CAUSE của "chỉ zoom in được": e.deltaY có ĐƠN VỊ KHÁC NHAU theo
// deltaMode (0=pixel ≈±100/nấc Chrome; 1=line ≈±3/nấc Firefox). Nhân hệ số
// cố định 0.04 → trên line-mode mỗi nấc chỉ đổi 0.12° (không nhìn thấy),
// còn pixel-mode hoạt động → cảm giác "một chiều chạy, chiều kia không".
// Fix: chuẩn hóa theo deltaMode về "nấc", + zoom mượt qua target-FOV.
let fovTarget = 50;
renderer.domElement.addEventListener('wheel', e => {
  e.preventDefault();
  const step = e.deltaMode === 1 ? e.deltaY / 3        // lines → notches
             : e.deltaMode === 2 ? e.deltaY            // pages
             : e.deltaY / 100;                          // pixels → notches
  fovTarget = THREE.MathUtils.clamp(fovTarget + step * 3, 42, 60);  // hẹp: không bao giờ tới vùng fish-eye
}, { passive: false });

// collision: circle vs AABBs + walls — ITERATIVE resolve.
// FIX (nghi phạm #1): bản cũ resolve từng collider MỘT LƯỢT — ở góc giao
// 2 collider, hai cú push-out NGƯỢC CHIỀU đánh nhau trong cùng frame →
// player "kẹt túi": chỉ 1 hướng còn nhích, gần đứng yên, đổi phím mới thoát
// (đúng triệu chứng: chuột sống, phím chết một phần, hồi ngẫu nhiên).
// Giờ: lặp tối đa 4 vòng đến khi ổn định → góc luôn hội tụ về 1 vị trí
// hợp lệ, trượt dọc mặt collider mượt như FPS chuẩn.
let collisionHits = 0;   // debug: how many colliders corrected us this frame
function collide(p, r = 0.24) {
  if (!FLAGS.collision) return;
  collisionHits = 0;
  p.x = THREE.MathUtils.clamp(p.x, -ROOM.w / 2 + 0.12 + r, ROOM.w / 2 - 0.12 - r);
  p.z = THREE.MathUtils.clamp(p.z, -ROOM.d / 2 + 0.12 + r, ROOM.d / 2 - 0.12 - r);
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
    // giữ trong tường sau mỗi vòng (push-out có thể đẩy xuyên biên)
    p.x = THREE.MathUtils.clamp(p.x, -ROOM.w / 2 + 0.12 + r, ROOM.w / 2 - 0.12 - r);
    p.z = THREE.MathUtils.clamp(p.z, -ROOM.d / 2 + 0.12 + r, ROOM.d / 2 - 0.12 - r);
    if (!corrected) break;   // ổn định — thoát sớm
  }
}

// (movement moved to controller.js)

// Pose camera (sitting / sleeping / animations). Free-mode camera is fully
// owned by controller.js — this only runs for non-free states.
const _sleepDir = new THREE.Vector3(), _sleepTgt = new THREE.Vector3();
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
  if (pose === 'sleeping') {
    // KHÔNG override: camera giữ đúng transform mà animation "đầu chạm gối"
    // để lại (nhìn lên trần). Model giường đổi thì keyframe đổi — camera
    // luôn đúng theo animation, không phụ thuộc preset ở đây.
    return;
  }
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
  poseAnim = { camFrom: camera.position.clone(), camTo: toPos.clone(), qFrom, qTo, t: 0, dur, onDone };
}

function sitDown() {
  if (pose !== 'free') return;
  pose = 'sitting';
  cam.yaw = Math.PI;      // face the desk
  cam.pitch = 0.12;
  const eye = new THREE.Vector3(CHAIR_POS.x, 1.15, CHAIR_POS.z - 0.05);
  const look = new THREE.Vector3(DESK.x, DESK.y + 0.5, DESK.z - 0.18);
  animatePoseCam(eye, look, 0.9, () =>
    toast('🪑 Đã ngồi vào bàn — Esc để đứng dậy'));
}
// ═══ SLEEP SEQUENCE — nằm xuống THẬT: đi tới giường → ngồi mép → ngả đầu
// lên gối → nhìn trần. Không preset-cut, không teleport: camera là "đầu"
// của người chơi, di chuyển qua chuỗi keyframe nối tiếp với easing.
function runPoseSeq(steps, onDone) {
  let i = 0;
  const next = () => {
    if (i >= steps.length) { if (onDone) onDone(); return; }
    const s = steps[i++];
    animatePoseCam(s.pos, s.look, s.dur, next);
  };
  next();
}
function goToSleep() {
  if (pose !== 'free') return;
  pose = 'sleeping';
  // các mốc THẬT trên giường (mặt nệm y≈0.46, gối tại z=BED_POS.z+0.78)
  const bedsideX = BED_POS.x - 1.05;                    // đứng cạnh mép giường
  const sitZ = BED_POS.z + 0.35;
  const stand  = { pos: new THREE.Vector3(bedsideX, player.pos.y + EYE, sitZ),
                   look: new THREE.Vector3(BED_POS.x, 0.6, BED_POS.z + 0.5), dur: 0 };
  // 1) ĐI BỘ tới cạnh giường (tốc độ ~ tốc độ đi thật, nhìn về giường)
  const walkDur = Math.max(0.4, camera.position.distanceTo(stand.pos) / 2.4);
  // 2) NGỒI xuống mép giường (hạ đầu xuống độ cao ngồi 0.95)
  const sit = { pos: new THREE.Vector3(BED_POS.x - 0.45, 0.95, sitZ),
                look: new THREE.Vector3(BED_POS.x - 0.45, 0.9, sitZ - 1.2), dur: 0.8 };
  // 3) NGẢ NGƯỜI — đầu di chuyển theo cung về GỐI, mắt xoay dần lên trần
  const recline = { pos: new THREE.Vector3(BED_POS.x - 0.36, 0.72, BED_POS.z + 0.62),
                    look: new THREE.Vector3(BED_POS.x - 0.3, 2.0, BED_POS.z + 0.1), dur: 0.9 };
  // 4) ĐẦU CHẠM GỐI — nhìn thẳng lên trần (thấy quạt trần)
  const onPillow = { pos: new THREE.Vector3(BED_POS.x - 0.36, 0.58, BED_POS.z + 0.75),
                     look: new THREE.Vector3(BED_POS.x - 0.36, 3.0, BED_POS.z + 0.55), dur: 0.7 };
  runPoseSeq([
    { pos: stand.pos, look: stand.look, dur: walkDur },
    sit, recline, onPillow,
  ], () => {
    sleepFade.style.opacity = '1';
    setTimeout(() => {
      if (pose !== 'sleeping') return;
      store.set(s => { s.time = s.time === 'day' ? 'night' : 'day'; });
      const t = store.get().time;
      setTimeout(() => {
        if (pose !== 'sleeping') return;
        sleepFade.style.opacity = '0';
        toast(t === 'night'
          ? '😴 Bạn ngủ một giấc… giờ là ban đêm. Esc để dậy.'
          : '🌅 Bạn ngủ tới sáng. Esc để dậy.');
      }, 900);
    }, 1300);
  });
}
// WAKE SEQUENCE — ngồi dậy → xoay chân xuống → đứng lên → trả điều khiển
let waking = false;
function wakeUp() {
  if (pose !== 'sleeping' || waking) return;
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
    waking = false;
    player.pos.set(bedsideX, 0, BED_POS.z + 0.3);   // = đúng nơi vừa đứng dậy (không teleport)
    // KHÔNG ghi đè hướng nhìn: đọc yaw/pitch TỪ CHÍNH quaternion cuối animation
    // → frame đầu của free-look trùng khít frame cuối của animation (zero snap).
    handoffCameraToController();
  });
}
// Trả quyền camera cho controller mà KHÔNG đổi hướng nhìn: yaw/pitch được
// suy ra từ quaternion hiện tại (YXZ) thay vì preset thủ công.
const _handoffEuler = new THREE.Euler(0, 0, 0, 'YXZ');
function handoffCameraToController() {
  _handoffEuler.setFromQuaternion(camera.quaternion);
  cam.yaw = _handoffEuler.y - Math.PI;
  cam.pitch = -_handoffEuler.x;
  ctrl.syncFromCam();          // rebuild cùng giá trị — chỉ triệt tiêu roll dư
}
function standUp() {
  if (pose === 'sleeping') { wakeUp(); return; }   // dậy có animation, không cut
  if (pose === 'sitting') {
    // ĐỨNG DẬY CÓ ANIMATION (không cut): đẩy ghế ra → nhổm người lên
    if (poseAnim) return;                          // đang trong animation ngồi
    const upPos = new THREE.Vector3(CHAIR_POS.x, EYE, CHAIR_POS.z + 0.75);
    const look  = new THREE.Vector3(DESK.x, DESK.y + 0.5, DESK.z - 0.18);
    animatePoseCam(upPos, look, 0.7, () => {
      pose = 'free';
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

// ============================================================
// OBJECT META
// ============================================================
const META = {
  lamp:    { name: 'Đèn bàn',    hint: (s, d) => !d.powered.lamp ? 'không có điện — bật ổ cắm trước' : (s.lamp.on ? 'click để tắt' : 'click để bật') },
  pc:      { name: 'PC — RTX 5070 Ti', hint: (s, d) => !d.powered.pc ? 'không có điện — bật ổ cắm trước' : ({ OFF: 'click nút nguồn để bật', BOOTING: 'đang khởi động…', ON: 'click để tắt máy', SHUTTING_DOWN: 'đang tắt…' }[s.pc.power]) },
  monitor: { name: 'Màn hình',   hint: (s, d) => d.screen === 'DESKTOP' ? 'click để sử dụng Windows 11' : d.screen === 'NOSIGNAL' ? 'không có tín hiệu — PC đang tắt' : d.screen === 'DARK' ? 'màn hình không có điện' : 'đang xử lý…' },
  keyboard:{ name: 'Bàn phím',   hint: (s, d) => d.pcOn ? 'click để dùng máy tính' : 'PC đang tắt' },
  mouse:   { name: 'Chuột',      hint: (s, d) => d.pcOn ? 'click để dùng máy tính' : 'PC đang tắt' },
  router:  { name: 'Router',     hint: s => s.router.on ? 'click để tắt (cả phòng mất mạng)' : 'click để bật Wi-Fi & mạng dây' },
  ethernet:{ name: 'Dây Ethernet', hint: s => s.ethernet.plugged ? 'click để rút khỏi PC' : 'click để cắm lại vào PC' },
  strip:   { name: 'Ổ điện',     hint: s => s.strip.on ? 'click để ngắt điện toàn bộ bàn' : 'click để cấp điện (PC, màn hình, đèn)' },
  phone:   { name: 'Điện thoại', hint: () => 'click để cầm lên' },
  book:    { name: 'Quyển sách', hint: () => bookOpen ? 'click nửa trái/phải để lật trang · Esc để gấp' : 'click để mở sách' },
  window:  { name: 'Cửa sổ',     hint: s => s.window.open ? 'click để đóng' : 'click để mở' },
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

// ============================================================
// PICK / HOVER
// ============================================================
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
  // subtle highlight — must NOT look like the object emits light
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
  ptr.x = (e.clientX / innerWidth) * 2 - 1;
  ptr.y = -(e.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(interactives, true);
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.id) o = o.parent;
    if (o) return { group: o, point: h.point };
  }
  return null;
}
// hover raycast — runs at most ~15×/s from tick, NEVER per mouse event
let hoverTimer = 0;
let lastTipHTML = '', lastCursor = '';
const movementKeyHeld = () => ctrl.movementKeyHeld();
function updateHover(t) {
  if (!FLAGS.hover) { tip.classList.add('hidden'); return; }
  if (dragging || grabbing) return;
  // ƯU TIÊN DI CHUYỂN: đang giữ phím đi thì KHÔNG raycast, không đụng DOM
  if (movementKeyHeld()) { if (!tip.classList.contains('hidden')) tip.classList.add('hidden'); return; }
  if (!locked && !cursorDirty) return;
  if (t - hoverTimer < 0.1) return;        // throttle 10 Hz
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
  // chỉ ghi DOM khi GIÁ TRỊ THAY ĐỔI — ghi trùng lặp mỗi tick gây style
  // invalidation liên tục, chính là nguồn giật mới xuất hiện
  const wantCursor = locked ? 'none' : (hovered ? 'pointer' : 'default');
  if (wantCursor !== lastCursor) { renderer.domElement.style.cursor = wantCursor; lastCursor = wantCursor; }
  if (hovered) {
    const m = META[hovered.userData.id];
    const s = store.get(), d = store.derived();
    const html = `<b>${m.name}</b><br><small>${m.hint(s, d)}</small>`;
    if (html !== lastTipHTML) { tip.innerHTML = html; lastTipHTML = html; }
    tip.style.left = px + 'px';
    tip.style.top = py + 'px';
    tip.classList.remove('hidden');
  } else { tip.classList.add('hidden'); lastTipHTML = ''; }
}

// ---------------- click actions ----------------
let bootTimer = null, shutTimer = null;
function handleClick(id, res) {
  const s = store.get(), d = store.derived();
  switch (id) {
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
        clearTimeout(bootTimer);
        bootTimer = setTimeout(() => {
          if (store.get().pc.power === 'BOOTING') {
            store.set(st => { st.pc.power = 'ON'; });
            audio.bootBeep();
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
      if (d.screen === 'DESKTOP') { if (id === 'keyboard') audio.keyTap(); desktop.open(); }
      else if (d.screen === 'DARK') toast('Màn hình không có điện.');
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
      audio.click();
      phoneUI.open();
      break;
    case 'book': {
      if (!bookOpen) { bookOpen = true; bookPage = 0; audio.pageFlip(); }
      else {
        const local = book.worldToLocal(res.point.clone());
        if (local.x < 0) { if (bookPage > 0) { bookPage--; audio.pageFlip(); } }
        else { if ((bookPage + 1) * 2 < bookPages.length) { bookPage++; audio.pageFlip(); } else { bookOpen = false; audio.pageFlip(); } }
      }
      updateBookVisual();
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
  if (e.key !== 'Escape') return;
  // ADR-31 bug 12: khi màn hình PC đang mở, Esc THUỘC VỀ Windows (đóng popup /
  // cửa sổ đang focus xử lý). Input service đã stopPropagation cho các trường
  // hợp đó; nếu nó KHÔNG nuốt (desktop trống) thì mới là "rời màn hình".
  if (e.defaultPrevented) return;
  if (desktop.isOpen()) { if (desktop.escapeOwned()) return; desktop.close(); }
  else if (phoneUI.isOpen()) phoneUI.close();
  else if (paintOpenFlag) closePaint();
  else if (bookOpen) { bookOpen = false; updateBookVisual(); audio.pageFlip(); }
  else if (pose !== 'free') standUp();
});

// ============================================================
// SYNC VISUALS — the ONLY place 3D reacts to state
// ============================================================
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
  if (d.screen !== lastScreenMode) { drawScreen(d.screen, 0); lastScreenMode = d.screen; }
  screenLight.intensity = (d.screen === 'DESKTOP' || d.screen === 'BOOTING') ? (s.time === 'night' ? 0.9 : 0.35) : 0;
  screenLight.visible = screenLight.intensity > 0;
  monLED.material.color.setHex(d.monitorLive ? (d.screen === 'DESKTOP' ? 0x39d353 : 0xe8b93a) : 0x222222);
  routerLEDpwr.material.color.setHex(s.router.on ? 0x39d353 : 0x1a1a1a);
  ethPortGlow.material.color.setHex(s.ethernet.plugged && s.router.on ? 0x1f6e35 : 0x111111);
  rebuildEthernet(s.ethernet.plugged);
  winTargetZ = s.window.open ? 0.8 : 0;
  const night = s.time === 'night';
  win.sky.material.color.setHex(night ? 0x0b1330 : 0x9fd0f0);
  sun.intensity = night ? 0.06 : 1.6;
  sun.color.setHex(night ? 0x4a5d8a : 0xfff2dd);
  ambient.intensity = night ? 0.14 : 0.55;
  hemi.intensity = night ? 0.22 : 0.42;   // fill thay ceilLight ma
  scene.background = new THREE.Color(night ? 0x05070d : 0x18202b);
  document.getElementById('btnTime').textContent = night ? '☀️' : '🌙';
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
syncVisuals();
dirtyShadows(4);

// ---- freeze matrices of purely static objects (walls, floor, furniture
// shells…). three.js otherwise recomputes ~600 world matrices EVERY frame.
// Anything that moves/animates keeps auto-update on.
{
  const dynamicRoots = new Set([
    chair, toybox, plant, book, ethPlug, ethGroup, win.pane, acFlap,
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

let lastNotifCount = 0;
store.subscribe(() => {
  const n = store.get().notifications.length;
  if (n > lastNotifCount) audio.notifPing();
  lastNotifCount = n;
});

// ============================================================
// HUD
// ============================================================
document.getElementById('btnTime').onclick = () => {
  audio.click();
  store.set(s => { s.time = s.time === 'day' ? 'night' : 'day'; });
};
document.getElementById('btnReset').onclick = () => {
  audio.click();
  clearTimeout(bootTimer); clearTimeout(shutTimer);
  bookOpen = false; bookPage = 0; updateBookVisual();
  desktop.close(); phoneUI.close();
  pose = 'free'; poseAnim = null; sleepFade.style.opacity = '0';
  player.pos.set(0.8, 0, 0.4); player.vy = 0; player.grounded = true;
  cam.yaw = Math.PI * 0.9; cam.pitch = 0.06;
  ctrl.syncFromCam();
  camera.fov = 50; fovTarget = 50; camera.updateProjectionMatrix();
  chair.position.set(0, 0, -1.45); CHAIR_POS.copy(chair.position);
  toybox.position.set(-0.95, 0, 2.5); refreshToyboxCol();
  closePaint();
  store.reset();
  toast('↺ Căn phòng đã được đặt lại.');
};
const gearPanel = document.getElementById('gearPanel');
document.getElementById('btnGear').onclick = () => gearPanel.classList.toggle('hidden');
document.getElementById('rngVol').oninput = e => audio.setVolume(parseFloat(e.target.value));
document.getElementById('rngSens').oninput = e => { cam.sens = parseFloat(e.target.value); };
setTimeout(() => document.getElementById('hints').classList.add('faded'), 16000);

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
  // ═══ ROOT-CAUSE FIX (in-game "movement barely advances") ═══
  // Cap cũ 50ms VỨT BỎ thời gian thật: frame 200ms chỉ được tính 50ms →
  // tốc độ hiệu dụng còn 25% (đo được: 0.7 m/s thay vì 2.8). Trên máy/
  // khoảnh khắc GPU nặng → "đi mãi không tiến" TRONG GAME, không cần blur.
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
  _moveDelta = Math.hypot(player.pos.x - _prevPos.x, player.pos.z - _prevPos.z);
  imeWarnFrame(dt);   // IME heuristic (UI-only, O(1), không đụng controller)

  // pose camera only runs when NOT in free mode
  if (pose !== 'free' || poseAnim) updatePoseCamera(dt);
  ph.player = performance.now() - m0; m0 = performance.now();

  updateHover(t);
  ph.hover = performance.now() - m0; m0 = performance.now();

  // smooth FOV zoom toward wheel target
  if (FLAGS.fovZoom && Math.abs(camera.fov - fovTarget) > 0.05) {
    camera.fov += (fovTarget - camera.fov) * (1 - Math.exp(-12 * dt));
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
    if (desktop.isOpen() || phoneUI.isOpen() || paintOpenFlag) return;   // ADR-31 bug 13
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
  isUIOpen: () => desktop.isOpen() || phoneUI.isOpen() || paintOpenFlag,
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
window.__CAM = camera; window.__SETYAW = y => { cam.yaw = y; };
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
loadPersisted();   // nạp filesystem đã lưu từ IndexedDB (async, merge khi xong)
