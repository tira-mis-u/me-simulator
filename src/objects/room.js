import * as THREE from 'three';
import { mat, box, cyl, makeInteractive, addCollider } from './helpers.js';
import { createHallway } from './hallway.js';
import { hangArt, pandaPrint, wovenRug } from './room-art.js';

export const ROOM = { w: 6.4, d: 6.0, h: 3.0 };

export let ambient = null;
export let hemi = null;
export let sun = null;

export function createRoom(scene) {
  // ---- FLOOR & WALLS ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d),
    mat(0xf3e7c9, { roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const lines = new THREE.Group();
  for (let i = -3; i <= 3; i++)
    lines.add(box(ROOM.w, 0.002, 0.02, mat(0xe0d1a8), 0, 0.001, i * 0.8, false));
  scene.add(lines);

  const wallM = mat(0xb9c0bd, { roughness: 0.95 });
  const backWall = box(ROOM.w, ROOM.h, 0.12, wallM, 0, ROOM.h / 2, -ROOM.d / 2, false);
  scene.add(backWall);
  const frontWall = box(ROOM.w, ROOM.h, 0.12, wallM, 0, ROOM.h / 2, ROOM.d / 2, false);
  scene.add(frontWall);
  const hallway = createHallway(scene, ROOM, wallM);
  hallway.blockers.push(backWall, frontWall);
  for (const z of [-ROOM.d / 2, ROOM.d / 2]) {
    addCollider(-ROOM.w / 2, ROOM.w / 2, z - 0.06, z + 0.06);
  }

  const rw = mat(0xb2bab6, { roughness: 0.95 });
  scene.add(box(0.12, ROOM.h, 1.3, rw, ROOM.w / 2, ROOM.h / 2, -2.35, false));
  scene.add(box(0.12, ROOM.h, 3.9, rw, ROOM.w / 2, ROOM.h / 2, 1.05, false));
  scene.add(box(0.12, 1.25, 0.8, rw, ROOM.w / 2, 0.625, -1.3, false));
  scene.add(box(0.12, 0.85, 0.8, rw, ROOM.w / 2, 2.575, -1.3, false));

  // Ceiling
  scene.add(box(ROOM.w, 0.1, ROOM.d, mat(0xd8dcda), 0, ROOM.h + 0.05, 0, false));
  const beamM = mat(0xc7ccc9);
  for (let i = -2; i <= 2; i++)
    scene.add(box(0.08, 0.04, ROOM.d, beamM, i * 1.3, ROOM.h - 0.02, 0, false));

  // ---- POSTERS ----
  const frameM2 = mat(0x2e2e30, { roughness: 0.5 });
  const poster1 = new THREE.Group();
  poster1.position.set(-ROOM.w / 2 + 0.08, 1.65, 0.72);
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
  poster2.position.set(-ROOM.w / 2 + 0.08, 1.65, 1.29);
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
  hangArt(scene, -ROOM.w / 2 + 0.08, 1.65, 1.87, Math.PI / 2, 0.44, 0.51, pandaPrint());

  // ---- CONTACT SHADOWS ----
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
  contactShadow(0, -2.35, 3.0, 1.5, 0.9);
  contactShadow(ROOM.w / 2 - 0.83, ROOM.d / 2 - 1.17, 2.0, 2.6, 0.9);
  contactShadow(-2.3, -ROOM.d / 2 + 0.25, 1.5, 0.75, 0.85);
  contactShadow(-2.2, ROOM.d / 2 - 0.35, 1.6, 0.9, 0.85);
  contactShadow(1.55, -2.25, 0.75, 0.95, 0.8);
  contactShadow(ROOM.w / 2 - 1.83, ROOM.d / 2 - 0.32, 0.7, 0.6, 0.7);
  window.__contactBlobs = contactBlobs;

  // ---- RUG ----
  wovenRug(scene);

  // ---- LIGHTING ----
  ambient = new THREE.AmbientLight(0xffffff, 0.32);
  scene.add(ambient);
  hemi = new THREE.HemisphereLight(0xbcd3ec, 0x6b5a45, 0.42);
  scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff2dd, 1.9);
  sun.position.set(4.5, 3.4, -2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -3.4; sun.shadow.camera.right = 3.4;
  sun.shadow.camera.top = 3.4; sun.shadow.camera.bottom = -3.4;
  sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 13;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.015;
  scene.add(sun);

  return hallway;
}
