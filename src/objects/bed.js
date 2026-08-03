import * as THREE from 'three';
import { mat, box, makeInteractive, addCollider } from './helpers.js';

export let BED_POS = new THREE.Vector3();
export let bed = new THREE.Group();
export let bedOutlet = new THREE.Group();

export function createBed(scene, ROOM) {
  BED_POS.set(ROOM.w / 2 - 0.83, 0, ROOM.d / 2 - 1.17);

  // ---- Giường ngủ ----
  bed.position.copy(BED_POS);
  const frameM = mat(0x6b4f33, { roughness: 0.7 });
  bed.add(box(1.5, 0.12, 2.15, frameM, 0, 0.24, 0));
  [[-0.7, -1.0], [0.7, -1.0], [-0.7, 1.0], [0.7, 1.0]].forEach(([dx, dz]) =>
    bed.add(box(0.07, 0.2, 0.07, frameM, dx, 0.1, dz))
  );
  bed.add(box(1.5, 0.55, 0.06, frameM, 0, 0.55, 1.08));
  bed.add(box(1.42, 0.16, 2.0, mat(0xe8e2d4, { roughness: 0.9 }), 0, 0.38, -0.02));
  bed.add(box(1.44, 0.06, 1.3, mat(0x4a6d8c, { roughness: 0.95 }), 0, 0.47, -0.36));

  const pillow = box(0.55, 0.09, 0.3, mat(0xf2eee2, { roughness: 0.95 }), -0.36, 0.5, 0.78);
  pillow.rotation.z = 0.03;
  bed.add(pillow);
  const pillow2 = box(0.55, 0.09, 0.3, mat(0xf2eee2, { roughness: 0.95 }), 0.36, 0.5, 0.78);
  pillow2.rotation.z = -0.02;
  bed.add(pillow2);
  scene.add(bed);
  makeInteractive(bed, 'bed');
  addCollider(BED_POS.x - 0.78, ROOM.w / 2, BED_POS.z - 1.15, ROOM.d / 2);

  // ---- Bàn đầu giường (Nightstand) + Ổ cắm tường (Bed Outlet) ----
  const ns = new THREE.Group();
  ns.position.set(BED_POS.x - 1.0, 0, ROOM.d / 2 - 0.32);
  const nsM = mat(0x7a5a3a, { roughness: 0.7 });
  ns.add(box(0.45, 0.04, 0.4, nsM, 0, 0.45, 0));
  ns.add(box(0.4, 0.32, 0.36, mat(0x8a6845), 0, 0.27, 0));
  ns.add(box(0.12, 0.02, 0.02, mat(0x3a3f47), 0, 0.31, 0.19));
  [[-0.19, -0.16], [0.19, -0.16], [-0.19, 0.16], [0.19, 0.16]].forEach(([dx, dz]) =>
    ns.add(box(0.04, 0.11, 0.04, nsM, dx, 0.055, dz))
  );
  scene.add(ns);
  addCollider(ns.position.x - 0.25, ns.position.x + 0.25, ROOM.d / 2 - 0.55, ROOM.d / 2);

  bedOutlet.position.set(BED_POS.x - 1.0, 0.65, ROOM.d / 2 - 0.075);
  bedOutlet.rotation.y = Math.PI;
  bedOutlet.add(box(0.1, 0.14, 0.03, mat(0xf0ede6, { roughness: 0.5 })));
  const holeM = new THREE.MeshBasicMaterial({ color: 0x1a1c20 });
  [[-0.02, 0.03], [0.02, 0.03], [-0.02, -0.03], [0.02, -0.03]].forEach(([hx, hy]) => {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.006, 8), holeM);
    hole.position.set(hx, hy, 0.016);
    bedOutlet.add(hole);
  });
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

  return { bed, BED_POS, bedOutlet };
}
