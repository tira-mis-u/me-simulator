import * as THREE from 'three';
import { mat, box, cyl, makeInteractive, addCollider } from './helpers.js';

export let plant = new THREE.Group();
export let shelf = new THREE.Group();
export let toybox = new THREE.Group();
export let tbLid = null, toysGroup = null;
export let toyboxCol = null;

export let book = new THREE.Group();
export let bookOpen = false, bookPage = 0;
export const bookPages = [
  ['CHƯƠNG 1', 'Căn phòng là một\nhệ thống.\n\nMỗi đồ vật có\ntrạng thái riêng.'],
  ['CHƯƠNG 2', 'Điện đi từ tường\n→ ổ cắm\n→ thiết bị.\n\nNgắt một mắt xích,\ncả chuỗi dừng lại.'],
  ['CHƯƠNG 3', 'Mạng cũng vậy:\nRouter → cáp → PC.\nRouter → Wi-Fi → điện thoại.'],
  ['KẾT', 'Hành động của bạn\nlàm thế giới nhỏ này\nthay đổi thật sự.\n\n(hết)'],
];
export const pageCanvasL = document.createElement('canvas'); pageCanvasL.width = 256; pageCanvasL.height = 256;
export const pageCanvasR = document.createElement('canvas'); pageCanvasR.width = 256; pageCanvasR.height = 256;
export const pageTexL = new THREE.CanvasTexture(pageCanvasL);
export const pageTexR = new THREE.CanvasTexture(pageCanvasR);
export let coverL, coverR, pageL, pageR;

export function createBoxesAndDecorations(scene, ROOM, DESK) {
  // ---- POTTED PLANT ----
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

  // ---- BOOKSHELF & INSTANCED BOOKS ----
  shelf = new THREE.Group();
  const woodM = mat(0x7a5a3a, { roughness: 0.75 });
  const W = 1.1, H = 1.9, D = 0.3;
  shelf.position.set(-2.3, 0, -ROOM.d / 2 + 0.22);
  shelf.add(box(0.04, H, D, woodM, -W / 2, H / 2, 0));
  shelf.add(box(0.04, H, D, woodM, W / 2, H / 2, 0));
  shelf.add(box(W, 0.04, D, woodM, 0, H, 0));
  shelf.add(box(W, 0.04, D, woodM, 0, 0.05, 0));
  shelf.add(box(W, H, 0.03, mat(0x5f4630), 0, H / 2, -D / 2, false));
  [0.5, 0.95, 1.4].forEach(y => shelf.add(box(W - 0.06, 0.035, D - 0.04, woodM, 0, y, 0)));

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
  addCollider(-1.65, -1.35, -ROOM.d / 2, -1.75);
  const binX = DESK.x - 1.09, binZ = DESK.z + 0.32;
  const binMat = mat(0x5e6866, { side: THREE.DoubleSide });
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.145, 0.31, 24, 1, true), binMat);
  basket.position.set(binX, 0.16, binZ);
  basket.castShadow = true;
  basket.receiveShadow = true;
  scene.add(basket, cyl(0.149, 0.147, 0.02, binMat, binX, 0.018, binZ));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.187, 0.01, 6, 24), binMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(binX, 0.315, binZ);
  scene.add(rim);
  for (const [x, y, z, turn] of [[-0.055, 0.14, 0.03, 0.4], [0.07, 0.2, -0.05, -0.8], [0.025, 0.27, 0.06, 1.1]]) {
    const scrap = new THREE.Mesh(new THREE.IcosahedronGeometry(0.066, 0), mat(0xe7e1d3));
    scrap.position.set(binX + x, y, binZ + z);
    scrap.rotation.set(turn, turn * 0.6, 0.5);
    scene.add(scrap);
  }

  // ---- HỘP ĐỒ CHƠI (TOY BOX) ----
  toybox = new THREE.Group();
  toybox.position.set(-0.95, 0, 2.5);
  toybox.rotation.y = 0;
  const boxM = mat(0xc9762b, { roughness: 0.7 });
  toybox.add(box(0.6, 0.05, 0.4, boxM, 0, 0.025, 0));
  toybox.add(box(0.6, 0.3, 0.04, boxM, 0, 0.2, -0.18));
  toybox.add(box(0.6, 0.3, 0.04, boxM, 0, 0.2, 0.18));
  toybox.add(box(0.04, 0.3, 0.36, boxM, -0.28, 0.2, 0));
  toybox.add(box(0.04, 0.3, 0.36, boxM, 0.28, 0.2, 0));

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
  toysGroup.traverse(o => { if (o.isMesh) o.castShadow = false; });
  toybox.add(toysGroup);

  tbLid = new THREE.Group();
  tbLid.position.set(0, 0.35, 0.2);
  tbLid.add(box(0.64, 0.04, 0.44, mat(0xb56620, { roughness: 0.6 }), 0, 0.02, -0.2));
  toybox.add(tbLid);
  scene.add(toybox);
  makeInteractive(toybox, 'toybox');

  toyboxCol = addCollider(-1.45, -0.75, 1.35, 1.85);

  // ---- PEN HOLDER ----
  const ph = new THREE.Group();
  ph.position.set(DESK.x - 0.72, DESK.y + 0.03, DESK.z - 0.28);
  ph.add(cyl(0.055, 0.055, 0.13, mat(0x2f6fd6, { roughness: 0.45 }), 0, 0.065, 0));
  const inner = cyl(0.047, 0.047, 0.012, mat(0x1a2636, { roughness: 0.9 }), 0, 0.125, 0);
  inner.castShadow = false;
  ph.add(inner);

  const pens = [
    [0.02, 0.01, 0.19, 0xf2c744, 0.12],
    [-0.018, 0.015, 0.17, 0x3556c9, -0.09],
    [0.005, -0.02, 0.165, 0xc93535, 0.07],
    [-0.012, -0.012, 0.185, 0x3aa655, -0.14],
  ];
  for (const [px, pz, h, col, tilt] of pens) {
    const pen = cyl(0.0045, 0.0045, h, mat(col, { roughness: 0.5 }), px, 0.06 + h / 2, pz, 8);
    pen.rotation.z = tilt; pen.rotation.x = tilt * 0.6;
    ph.add(pen);
  }
  const ruler = box(0.025, 0.16, 0.004, mat(0xe8dfc8, { roughness: 0.7 }), 0.025, 0.13, -0.015);
  ruler.rotation.z = -0.18;
  ph.add(ruler);
  scene.add(ph);

  // ---- READABLE BOOK ON DESK ----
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

  updateBookVisual();
  refreshToyboxCol();

  return { plant, shelf, toybox, tbLid, toysGroup, toyboxCol, book, refreshToyboxCol, updateBookVisual };
}

export function refreshToyboxCol() {
  if (!toyboxCol || !toybox) return;
  toyboxCol.minX = toybox.position.x - 0.38; toyboxCol.maxX = toybox.position.x + 0.38;
  toyboxCol.minZ = toybox.position.z - 0.3;  toyboxCol.maxZ = toybox.position.z + 0.3;
}

export function drawPage(cv, title, text) {
  const c = cv.getContext('2d');
  c.fillStyle = '#f3ecd9'; c.fillRect(0, 0, 256, 256);
  c.fillStyle = '#6b5d49';
  c.font = 'bold 22px Georgia'; c.fillText(title, 22, 42);
  c.font = '17px Georgia';
  text.split('\n').forEach((ln, i) => c.fillText(ln, 22, 78 + i * 24));
}

export function updateBookVisual(isOpen = bookOpen, pageIndex = bookPage) {
  bookOpen = isOpen;
  bookPage = pageIndex;
  if (!coverL || !coverR || !pageL || !pageR) return;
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
