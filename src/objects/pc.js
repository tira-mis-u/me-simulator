import * as THREE from 'three';
import { mat, box, cyl, makeInteractive } from './helpers.js';

export const screenCanvas = document.createElement('canvas');
screenCanvas.width = 512;
screenCanvas.height = 300;
export const sctx = screenCanvas.getContext('2d');
export const screenTex = new THREE.CanvasTexture(screenCanvas);
screenTex.colorSpace = THREE.SRGBColorSpace;

export let monitor = new THREE.Group();
export let screenMesh, screenLight, monLED;

export let keyboard = new THREE.Group();
export let mouse3d = new THREE.Group();

export let pc = new THREE.Group();
export let pcLED, fanBlades, pcButton, ethPortGlow, gpuGlow, rgbStrip;
export const gpuFans = [];

const gpuLabelCanvas = document.createElement('canvas');
gpuLabelCanvas.width = 256;
gpuLabelCanvas.height = 64;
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

export function createPCSetup(scene, DESK) {
  // ---- MONITOR ----
  monitor.position.set(DESK.x, DESK.y + 0.03, DESK.z - 0.18);
  monitor.add(cyl(0.14, 0.17, 0.03, mat(0x24262b), 0, 0.015, 0));
  monitor.add(box(0.05, 0.3, 0.05, mat(0x24262b), 0, 0.17, 0));
  monitor.add(box(1.132, 0.665, 0.045, mat(0x1b1d22, { roughness: 0.4 }), 0, 0.52 - 0.004, 0.02));

  screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.63),
    new THREE.MeshBasicMaterial({ map: screenTex }));
  screenMesh.position.set(0, 0.52 + 0.005, 0.045);
  monitor.add(screenMesh);

  monLED = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12),
    new THREE.MeshBasicMaterial({ color: 0x222222 }));
  monLED.position.set(0.5, 0.23, 0.047);
  monitor.add(monLED);

  screenLight = new THREE.PointLight(0x88aaff, 0, 2.2, 2);
  screenLight.position.set(0, 0.55, 0.35);
  monitor.add(screenLight);

  scene.add(monitor);
  makeInteractive(monitor, 'monitor');

  // ---- KEYBOARD ----
  keyboard.position.set(DESK.x, DESK.y + 0.035, DESK.z + 0.18);
  keyboard.rotation.y = 0;
  keyboard.add(box(0.62, 0.03, 0.2, mat(0x2a2d33, { roughness: 0.5 })));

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

  // ---- MOUSE ----
  mouse3d.position.set(DESK.x + 0.46, DESK.y + 0.03, DESK.z + 0.18);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.006, 0.3),
    mat(0x16181d, { roughness: 0.95 }));
  pad.position.y = -0.025; pad.receiveShadow = true;
  mouse3d.add(pad);
  const padStitch = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.007, 0.285),
    mat(0x23262d, { roughness: 0.9 }));
  padStitch.position.y = -0.0245;
  mouse3d.add(padStitch);
  const mouseBody = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), mat(0x2a2d33, { roughness: 0.4 }));
  mouseBody.scale.set(0.8, 0.5, 1.2); mouseBody.castShadow = true;
  mouse3d.add(mouseBody);
  scene.add(mouse3d);
  makeInteractive(mouse3d, 'mouse');

  // ---- PC TOWER ----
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

  gpuFans.length = 0;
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

  return { monitor, keyboard, mouse3d, pc, screenMesh, screenLight, monLED, pcLED, fanBlades, pcButton, ethPortGlow, gpuGlow, gpuFans, rgbStrip };
}
