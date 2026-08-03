import * as THREE from 'three';
import { mat, box, cyl, makeInteractive } from './helpers.js';

export let router = new THREE.Group();
export let routerLEDpwr = null, routerLEDnet = null;

export const ethGroup = new THREE.Group();
export const ethPlug = new THREE.Group();
export let ethMesh = null;

export function createRouter(scene, DESK, pc) {
  router.position.set(DESK.x - 1.0, DESK.y + 0.03, DESK.z - 0.25);
  router.rotation.y = 0.35;

  router.add(box(0.34, 0.05, 0.22, mat(0xeceae5, { roughness: 0.65 })));
  router.add(box(0.32, 0.012, 0.2, mat(0xf2f0eb, { roughness: 0.5 }), 0, 0.031, 0, false));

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

  // Ethernet cable setup
  scene.add(ethGroup);
  ethPlug.add(box(0.05, 0.035, 0.07, mat(0xd8b23a, { roughness: 0.5 })));
  scene.add(ethPlug);
  makeInteractive(ethPlug, 'ethernet');

  return { router, routerLEDpwr, routerLEDnet, ethGroup, ethPlug };
}

export function routerWorldPort() { return router.localToWorld(new THREE.Vector3(0.15, 0.02, 0.1)); }
export function pcWorldPort(pc) { return pc.localToWorld(new THREE.Vector3(0, 0.35, -0.30)); }

export function rebuildEthernet(plugged, pc) {
  if (ethMesh) { ethGroup.remove(ethMesh); ethMesh.geometry.dispose(); }
  const a = routerWorldPort();
  const b = plugged ? pcWorldPort(pc) : pc.localToWorld(new THREE.Vector3(-0.05, 0.02, -0.42));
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
