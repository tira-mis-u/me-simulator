import * as THREE from 'three';
import { mat, box, makeInteractive } from './helpers.js';

export let phone = new THREE.Group();
export let phoneScreenMesh = null;

export function createPhone(scene, DESK) {
  phone.position.set(DESK.x + 1.05, DESK.y + 0.04, DESK.z + 0.18);
  phone.rotation.y = -0.4;
  phone.add(box(0.075, 0.012, 0.15, mat(0x14161a, { roughness: 0.3 })));

  phoneScreenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.135),
    new THREE.MeshBasicMaterial({ color: 0x05070c }));
  phoneScreenMesh.rotation.x = -Math.PI / 2;
  phoneScreenMesh.position.y = 0.0065;
  phone.add(phoneScreenMesh);

  scene.add(phone);
  makeInteractive(phone, 'phone');

  return { phone, phoneScreenMesh };
}
