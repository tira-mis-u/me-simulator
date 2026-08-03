import * as THREE from 'three';
import { mat, box, makeInteractive } from './helpers.js';

export let strip = new THREE.Group();
export let stripSwitch = null, stripLED = null;

export function createPowerStrip(scene, DESK, ROOM, pc) {
  strip.position.set(DESK.x + 0.7, 0.035, -ROOM.d / 2 + 0.28);
  strip.add(box(0.5, 0.07, 0.14, mat(0xe8e4dc, { roughness: 0.6 })));

  const sockM = mat(0x2c2f35);
  for (let i = 0; i < 3; i++) {
    strip.add(box(0.08, 0.012, 0.08, sockM, -0.14 + i * 0.14, 0.04, 0, false));
  }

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
    wallPt
  ]);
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

  return { strip, stripSwitch, stripLED };
}
