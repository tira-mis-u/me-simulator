import * as THREE from 'three';
import { addCollider, box, cyl, makeInteractive, mat } from './helpers.js';
import { hangArt, landscapePrint } from './room-art.js';

export function furnishUpstairs(scene, blockers, layout) {
  const porcelain = mat(0xf1f0e9);
  const chrome = mat(0xa4afb2, { metalness: 0.72, roughness: 0.31 });
  const drain = mat(0x51666a);
  const wood = mat(0x886246);
  const linen = mat(0x4d716c);
  const cushion = mat(0x6b9288);
  const rubber = mat(0x303c40);
  const foliage = [mat(0x477848), mat(0x64914b), mat(0x386655)];
  const ovalGeometry = new THREE.SphereGeometry(1, 12, 8);

  let group = scene;
  function placeFurniture(x, z, xDirection = 1, zDirection = -1) {
    group = new THREE.Group();
    group.position.set(x, 0, z);
    group.scale.set(xDirection, 1, zDirection);
    scene.add(group);
  }

  function piece(w, h, d, material, x, y, z) {
    const mesh = box(w, h, d, material, x, y, z, false);
    group.add(mesh);
    return mesh;
  }

  function round(r1, r2, h, material, x, y, z) {
    const mesh = cyl(r1, r2, h, material, x, y, z, 16);
    mesh.castShadow = false;
    group.add(mesh);
    return mesh;
  }

  function oval(x, y, z, sx, sy, sz, material) {
    const mesh = new THREE.Mesh(ovalGeometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    group.add(mesh);
    return mesh;
  }

  function footprint(x, z, width, depth) {
    x = group.position.x + x * group.scale.x;
    z = group.position.z + z * group.scale.z;
    addCollider(x - width / 2, x + width / 2, z - depth / 2, z + depth / 2);
  }

  // Bathroom
  placeFurniture(0, layout.bathEnd - 5.8);
  piece(1.04, 0.055, 0.91, porcelain, -2.61, 0.0275, -5.25);
  for (const [x, z] of [[-3.12, -4.8], [-2.09, -4.8], [-2.09, -5.7]]) {
    piece(0.027, 1.92, 0.028, chrome, x, 0.99, z);
  }
  const glass = mat(0xbbe0db, { transparent: true, opacity: 0.24, depthWrite: false });
  piece(0.64, 1.83, 0.018, glass, -2.8, 0.96, -4.8);
  piece(0.018, 1.83, 0.9, glass, -2.09, 0.96, -5.25);
  footprint(-2.8, -4.8, 0.64, 0.028);
  footprint(-2.09, -5.25, 0.028, 0.9);
  round(0.037, 0.037, 0.012, drain, -2.63, 0.06, -5.35);
  piece(0.03, 0.73, 0.04, chrome, -2.65, 1.6, -5.7);
  piece(0.045, 0.038, 0.18, chrome, -2.65, 1.98, -5.63);
  round(0.075, 0.075, 0.028, chrome, -2.65, 1.96, -5.54);

  piece(0.41, 0.53, 0.18, porcelain, -1, 0.49, -5.57);
  oval(-1, 0.25, -5.25, 0.20, 0.21, 0.27, porcelain);
  oval(-1, 0.414, -5.22, 0.204, 0.042, 0.255, porcelain);
  round(0.025, 0.025, 0.01, chrome, -1, 0.762, -5.57);
  footprint(-1, -5.36, 0.44, 0.62);
  const bathPaper = new THREE.Group();
  const paper = mat(0xf5f1e9);
  const roll = cyl(0.065, 0.065, 0.115, paper, 0, 0, 0, 20);
  roll.rotation.x = Math.PI / 2;
  roll.castShadow = false;
  bathPaper.add(roll);
  for (const side of [-1, 1]) {
    const core = cyl(0.021, 0.021, 0.005, wood, 0, 0, side * 0.058, 16);
    core.rotation.x = Math.PI / 2;
    core.castShadow = false;
    bathPaper.add(core);
  }
  bathPaper.add(box(0.004, 0.074, 0.108, paper, -0.059, -0.041, 0, false));
  scene.add(makeInteractive(bathPaper, 'bathPaper'));
  const dispenser = new THREE.Group();
  dispenser.position.set(-0.56, 0.91, layout.bathEnd - 0.63);
  dispenser.add(box(0.23, 0.36, 0.29, mat(0xcba983), 0.09, 0.08, 0, false));
  for (const z of [-0.144, 0.144]) dispenser.add(box(0.22, 0.38, 0.025, wood, -0.058, 0.075, z, false));
  dispenser.add(box(0.32, 0.033, 0.31, wood, -0.025, 0.27, 0, false));
  dispenser.add(box(0.31, 0.031, 0.31, wood, -0.025, -0.114, 0, false));
  for (const y of [-0.046, 0.091]) {
    const stored = bathPaper.clone();
    delete stored.userData.id;
    stored.position.set(-0.068, y, 0);
    dispenser.add(stored);
  }
  scene.add(makeInteractive(dispenser, 'paperDispenser'));
  const paperDrops = new THREE.Group();
  scene.add(paperDrops);

  placeFurniture(0, layout.bathStart - 3);
  piece(0.59, 0.73, 0.48, wood, -0.81, 0.405, -3.33);
  piece(0.62, 0.075, 0.51, porcelain, -0.81, 0.8, -3.33);
  oval(-0.81, 0.844, -3.35, 0.205, 0.039, 0.141, porcelain);
  oval(-0.81, 0.873, -3.35, 0.168, 0.009, 0.105, mat(0xd8e3dd));
  piece(0.028, 0.136, 0.027, chrome, -0.81, 0.89, -3.51);
  piece(0.028, 0.028, 0.09, chrome, -0.81, 0.95, -3.48);
  piece(0.51, 0.62, 0.022, chrome, -0.81, 1.47, -3.071);
  piece(0.465, 0.57, 0.014, mat(0xb4c8c7, { roughness: 0.19, metalness: 0.48 }), -0.81, 1.47, -3.084);
  footprint(-0.81, -3.33, 0.63, 0.52);

  // Sitting room
  const sofaCenter = -2.63;
  group = new THREE.Group();
  group.position.set(sofaCenter - 3.32, 0, layout.hallEnd + 8.42);
  group.rotation.y = -Math.PI / 2;
  scene.add(group);
  piece(0.83, 0.25, 1.84, linen, -7.96, 0.24, -3.32);
  piece(0.19, 0.68, 1.84, linen, -8.26, 0.57, -3.32);
  for (const z of [-4.16, -2.48]) piece(0.8, 0.38, 0.17, linen, -7.98, 0.49, z);
  for (const z of [-3.7, -2.94]) {
    piece(0.61, 0.135, 0.735, cushion, -7.92, 0.438, z);
    piece(0.14, 0.44, 0.735, cushion, -8.12, 0.68, z);
  }
  addCollider(sofaCenter - 0.93, sofaCenter + 0.93, layout.hallEnd + 0.06, layout.hallEnd + 0.91);

  const fur = mat(0xb17b4e), muzzle = mat(0xe0b383);
  oval(-7.91, 0.64, -3.71, 0.112, 0.145, 0.105, fur);
  oval(-7.9, 0.81, -3.71, 0.115, 0.111, 0.115, fur);
  for (const side of [-1, 1]) {
    oval(-7.93, 0.89, -3.71 + side * 0.084, 0.056, 0.051, 0.048, fur);
    oval(-7.88, 0.65, -3.71 + side * 0.108, 0.057, 0.085, 0.049, fur);
    oval(-7.8, 0.545, -3.71 + side * 0.064, 0.066, 0.061, 0.055, fur);
    oval(-7.796, 0.835, -3.71 + side * 0.043, 0.012, 0.012, 0.012, rubber);
  }
  oval(-7.798, 0.784, -3.71, 0.044, 0.044, 0.062, muzzle);
  oval(-7.757, 0.805, -3.71, 0.016, 0.013, 0.021, rubber);

  piece(1.22, 0.009, 1.7, mat(0x9b6860), -6.95, 0.006, -3.31);
  hangArt(scene, sofaCenter, 1.82, layout.hallEnd + 0.079, 0, 1.65, 0.91, landscapePrint());
  group = scene;
  const bookColors = [mat(0x32536d), mat(0xb67451), mat(0x789167), mat(0xbc9e68)];
  const shelfX = layout.hallX + 0.26;
  const shelfZ = layout.hallEnd + 1.76;
  piece(0.035, 1.39, 0.91, wood, shelfX - 0.15, 0.7, shelfZ);
  for (const z of [shelfZ - 0.45, shelfZ + 0.45]) piece(0.32, 1.4, 0.045, wood, shelfX, 0.7, z);
  for (let shelf = 0; shelf < 4; shelf++) {
    const y = 0.08 + shelf * 0.43;
    piece(0.33, 0.042, 0.93, wood, shelfX, y, shelfZ);
    if (shelf === 3) continue;
    for (let book = 0; book < 6; book++) {
      const h = 0.21 + (book * 3 % 5) * 0.024;
      piece(0.21, h, 0.10, bookColors[(book + shelf) % 4], shelfX, y + 0.022 + h / 2, shelfZ - 0.34 + book * 0.129);
    }
  }
  footprint(shelfX, shelfZ, 0.33, 0.94);
  const wardrobeZ = shelfZ + 1.2;
  const wardrobeX = layout.hallX + 0.32;
  const wardrobeWood = mat(0xa27956);
  piece(0.51, 1.98, 1.07, wood, wardrobeX, 1.01, wardrobeZ);
  piece(0.5, 0.08, 1.02, wood, wardrobeX, 0.05, wardrobeZ);
  for (const side of [-1, 1]) {
    piece(0.038, 1.91, 0.514, wardrobeWood, wardrobeX + 0.27, 1.02, wardrobeZ + side * 0.262);
    piece(0.035, 0.14, 0.023, rubber, wardrobeX + 0.30, 1.07, wardrobeZ + side * 0.065);
  }
  footprint(wardrobeX, wardrobeZ, 0.6, 1.08);

  // Balcony guard rails sit on the solid perimeter plinths.
  for (const [axis, line, start, end] of layout.rails) {
    const alongX = axis === 'x';
    const span = end - start;
    const center = (start + end) / 2;
    blockers.push(piece(alongX ? span : 0.062, 0.065, alongX ? 0.062 : span, rubber,
      alongX ? center : line, 1.07, alongX ? line : center));
    const count = Math.ceil(span / 0.19);
    for (let i = 0; i <= count; i++) {
      const at = start + span * i / count;
      piece(0.028, 0.71, 0.028, rubber, alongX ? at : line, 0.705, alongX ? line : at);
    }
  }

  placeFurniture(0, layout.sittingEnd - 5);
  const planter = mat(0x9b7860);
  const soil = mat(0x514434);
  const flowers = [mat(0xc97574), mat(0xe4bc73), mat(0xd2bcce)];
  // Group low planting along the railing so the center remains a path.
  for (const [x, z, w, d, count] of [
    [-4.9, -8.51, 1.8, 0.56, 5],
    [-2.83, -8.51, 1.83, 0.56, 6],
    [-0.78, -8.51, 1.8, 0.56, 5],
    [0.01, -7.0, 0.57, 1.93, 6],
  ]) {
    piece(w, 0.32, d, planter, x, 0.20, z);
    piece(w - 0.08, 0.018, d - 0.08, soil, x, 0.369, z);
    for (const side of [-1, 1]) {
      piece(w, 0.055, 0.04, wood, x, 0.38, z + side * (d / 2 - 0.02));
      piece(0.04, 0.055, d, wood, x + side * (w / 2 - 0.02), 0.38, z);
      piece(w * 0.88, 0.08, 0.045, wood, x, 0.04, z + side * d * 0.36);
    }
    footprint(x, z, w, d);
    for (let i = 0; i < count; i++) {
      const fraction = (i + 0.55) / count - 0.5;
      const alongX = w > d;
      const px = x + (alongX ? fraction * w : (i % 2 - 0.5) * 0.17);
      const pz = z + (alongX ? (i % 2 - 0.5) * 0.17 : fraction * d);
      const height = 0.105 + (i * 3 % 5) * 0.025;
      for (let leaf = 0; leaf < 6; leaf++) {
        const angle = leaf * Math.PI / 3 + i;
        const blade = oval(px + Math.cos(angle) * 0.085, 0.43 + height / 2,
          pz + Math.sin(angle) * 0.085, 0.047 + (i % 2) * 0.02, height, 0.027, foliage[(i + leaf) % 3]);
        blade.rotation.set(Math.sin(angle) * 0.94, angle, -Math.cos(angle) * 0.91);
      }
      if (i % 3 === 1) {
        round(0.007, 0.009, height + 0.22, foliage[0], px, 0.47 + height / 2, pz);
        for (let petal = 0; petal < 5; petal++) {
          const angle = petal * Math.PI * 2 / 5;
          oval(px + Math.cos(angle) * 0.034, 0.59 + height, pz + Math.sin(angle) * 0.034,
            0.031, 0.018, 0.030, flowers[i % 3]);
        }
        oval(px, 0.601 + height, pz, 0.023, 0.016, 0.023, flowers[1]);
      }
    }
  }

  const enamel = mat(0xe0e3de);
  piece(1.02, 0.72, 0.43, enamel, -7.98, 0.63, -5.285);
  footprint(-7.98, -5.285, 1.02, 0.43);
  const fanCover = round(0.265, 0.265, 0.018, rubber, -8.09, 0.63, -5.506);
  fanCover.rotation.x = Math.PI / 2;
  for (let i = -5; i <= 5; i++) {
    const y = i * 0.044;
    piece(2 * Math.sqrt(0.25 ** 2 - y ** 2), 0.014, 0.012, enamel, -8.09, 0.63 + y, -5.52);
  }
  piece(0.023, 1.67, 0.023, chrome, -8.2, 0.835, -5.75);
  piece(0.023, 1.67, 0.023, chrome, -8.2, 0.835, -7.75);
  piece(0.012, 0.012, 2, chrome, -8.2, 1.67, -6.75);
  piece(0.025, 0.57, 0.58, mat(0xd3b79b), -8.2, 1.39, -6.18);
  piece(0.025, 0.45, 0.63, mat(0x729499), -8.2, 1.445, -7.04);
  for (const [x, z, color] of [[-7.92, -6.63, 0x6c9c9d], [-7.77, -7.1, 0xdeb26f]]) {
    const plastic = mat(color);
    round(0.195, 0.158, 0.027, plastic, x, 0.028, z);
    const side = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.154, 0.155, 20, 1, true),
      mat(color, { side: THREE.DoubleSide }));
    side.position.set(x, 0.097, z);
    group.add(side);
    footprint(x, z, 0.38, 0.38);
  }

  // Laundry
  placeFurniture(0, layout.laundryStart + 10.95, 1, 1);
  const washerX = -8.08;
  piece(0.66, 0.88, 0.65, enamel, washerX, 0.44, -10.48);
  for (const [r, depth, z, material] of [
    [0.232, 0.041, -10.135, rubber], [0.186, 0.026, -10.108, chrome], [0.149, 0.024, -10.089, drain],
  ]) {
    const rim = round(r, r, depth, material, washerX, 0.416, z);
    rim.rotation.x = Math.PI / 2;
  }
  piece(0.19, 0.046, 0.014, rubber, washerX - 0.16, 0.796, -10.147);
  const dial = round(0.042, 0.042, 0.022, chrome, washerX + 0.14, 0.797, -10.143);
  dial.rotation.x = Math.PI / 2;
  const cabinet = mat(0x8a9b8d);
  const oak = mat(0xb69774);
  piece(1.47, 0.84, 0.57, cabinet, -6.96, 0.46, -10.57);
  piece(2.28, 0.064, 0.70, oak, -7.36, 0.94, -10.49);
  footprint(-7.36, -10.49, 2.28, 0.70);
  for (const x of [-7.45, -6.96, -6.47]) {
    piece(0.454, 0.76, 0.027, cabinet, x, 0.47, -10.271);
    piece(0.14, 0.021, 0.036, rubber, x, 0.76, -10.242);
  }
  piece(1.97, 0.055, 0.29, oak, -7.27, 1.56, -10.73);
  for (const [x, color, h] of [[-7.62, 0x8fa5bd, 0.27], [-7.39, 0xd0ac81, 0.21]]) {
    piece(0.13, h, 0.102, mat(color), x, 1.59 + h / 2, -10.71);
  }
  for (const [y, color] of [[1.62, 0xd1c5ad], [1.68, 0x9daead], [1.74, 0xd1c5ad]]) {
    piece(0.32, 0.06, 0.19, mat(color), -6.77, y, -10.68);
  }
  round(0.23, 0.19, 0.46, mat(0xad8a63), -8.13, 0.23, -9.23);
  round(0.21, 0.21, 0.04, mat(0xd8c3a2), -8.13, 0.46, -9.23);
  footprint(-8.13, -9.23, 0.46, 0.46);
  return { bathPaper, paperDrops };
}
