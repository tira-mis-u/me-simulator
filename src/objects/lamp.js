import * as THREE from 'three';
import { mat, cyl, makeInteractive } from './helpers.js';

export let lamp = new THREE.Group();
export let lampBulb = null;
export let lampSpot = null;
export let lampHead = null;

export function createLamp(scene, DESK) {
  lamp.position.set(DESK.x + 0.95, DESK.y + 0.03, DESK.z - 0.3);

  const body = mat(0x2b2e33, { roughness: 0.55, metalness: 0.2 });
  const brass = mat(0xb8945a, { roughness: 0.35, metalness: 0.65 });

  lamp.add(cyl(0.1, 0.115, 0.022, body, 0, 0.011, 0));
  lamp.add(cyl(0.045, 0.055, 0.024, brass, 0, 0.034, 0));

  const armLen1 = Math.hypot(0.09, 0.335);
  const arm1 = cyl(0.0095, 0.011, armLen1, body, 0.045, 0.2125, 0);
  arm1.rotation.z = -Math.atan2(0.09, 0.335);
  lamp.add(arm1);

  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 10), brass);
  elbow.position.set(0.09, 0.38, 0);
  elbow.castShadow = true;
  lamp.add(elbow);

  const knob = cyl(0.012, 0.012, 0.034, brass, 0.09, 0.38, 0);
  knob.rotation.x = Math.PI / 2;
  lamp.add(knob);

  const armLen2 = Math.hypot(0.25, 0.3);
  const arm2 = cyl(0.0085, 0.0095, armLen2, body, -0.035, 0.53, 0);
  arm2.rotation.z = Math.atan2(0.25, 0.3);
  lamp.add(arm2);

  const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), brass);
  wrist.position.set(-0.16, 0.68, 0);
  wrist.castShadow = true;
  lamp.add(wrist);

  lampHead = new THREE.Group();
  lampHead.position.set(-0.19, 0.685, 0);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.15, 22, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide }));
  shade.rotation.z = -1.047;
  shade.castShadow = true;
  lampHead.add(shade);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.005, 8, 26), brass);
  rim.rotation.set(0, 0, -1.047);
  rim.rotateX(Math.PI / 2);
  rim.position.set(-0.065, -0.0375, 0);
  lampHead.add(rim);

  lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xfff6da, emissive: 0x000000 }));
  lampBulb.position.set(-0.045, -0.026, 0);
  lampHead.add(lampBulb);
  lamp.add(lampHead);

  lampSpot = new THREE.SpotLight(0xffd9a0, 0, 4.5, 1.15, 0.7, 1.2);
  lampSpot.position.set(-0.21, 0.67, 0);
  lampSpot.castShadow = true;
  lampSpot.shadow.mapSize.set(1024, 1024);
  lampSpot.shadow.bias = -0.0004;
  lampSpot.shadow.normalBias = 0.015;
  lampSpot.shadow.camera.near = 0.15;
  lampSpot.shadow.camera.far = 3.5;
  const tgt = new THREE.Object3D();
  tgt.position.set(-1.2, -0.72, 0.3);
  lamp.add(tgt);
  lampSpot.target = tgt;
  lamp.add(lampSpot);

  scene.add(lamp);
  makeInteractive(lamp, 'lamp');

  return { lamp, lampBulb, lampSpot, lampHead };
}
