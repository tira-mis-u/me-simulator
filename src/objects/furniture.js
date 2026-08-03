import * as THREE from 'three';
import { mat, box, cyl, makeInteractive, addCollider } from './helpers.js';

export const DESK = { x: 0, y: 0.76, z: -2.35 };
export let chair = new THREE.Group();
export const CHAIR_POS = new THREE.Vector3(0, 0, -1.45);

export const win = { group: new THREE.Group(), pane: null, sky: null };
export let wardrobe = new THREE.Group();
export let wdDoorL = null, wdDoorR = null;

export let ceilFan = new THREE.Group();
export let fanRotor = null;

export let ledTube = null, ledLight = null, ledTube2 = null, ledLight2 = null, ledBar = null, ledBar2 = null;

export let ac = new THREE.Group();
export let acFlap = null, acLED = null;

export function createFurniture(scene, ROOM) {
  // ---- WINDOW ----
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

  // ---- DESK ----
  {
    const topM = mat(0xf5e6bE, { roughness: 0.55 });
    const legM = mat(0xfdfbf6, { roughness: 0.4 });
    scene.add(box(2.6, 0.06, 1.1, topM, DESK.x, DESK.y, DESK.z));
    [[-1.22, -0.48], [1.22, -0.48], [-1.22, 0.48], [1.22, 0.48]].forEach(([dx, dz]) =>
      scene.add(box(0.06, 0.73, 0.06, legM, DESK.x + dx, 0.365, DESK.z + dz)));
    addCollider(DESK.x - 1.35, DESK.x + 1.35, DESK.z - 0.6, DESK.z + 0.6);
  }

  // ---- CHAIR ----
  {
    const whiteM = mat(0xfdfbf6, { roughness: 0.4 });
    const seatWoodM = mat(0xd9a94e, { roughness: 0.6 });
    chair.add(box(0.5, 0.06, 0.5, seatWoodM, 0, 0.47, 0));
    chair.add(box(0.5, 0.55, 0.06, whiteM, 0, 0.8, 0.24));
    [[0.21, 0.21], [-0.21, 0.21], [0.21, -0.21], [-0.21, -0.21]].forEach(([dx, dz]) =>
      chair.add(box(0.045, 0.45, 0.045, whiteM, dx, 0.225, dz)));
    chair.add(box(0.42, 0.03, 0.03, whiteM, 0, 0.16, 0.21));
    chair.add(box(0.42, 0.03, 0.03, whiteM, 0, 0.16, -0.21));
    chair.position.copy(CHAIR_POS); chair.rotation.y = 0;
    scene.add(chair);
    makeInteractive(chair, 'chair');
  }

  // ---- WARDROBE ----
  {
    const W = 1.45, H = 2.1, D = 0.55;
    wardrobe.position.set(-2.2, 0, ROOM.d / 2 - 0.34);
    wardrobe.rotation.y = Math.PI;
    const bodyM = mat(0x8a6845, { roughness: 0.65 });
    wardrobe.add(box(W, 0.06, D, bodyM, 0, H - 0.03, 0));
    wardrobe.add(box(W, 0.06, D, bodyM, 0, 0.08, 0));
    wardrobe.add(box(0.05, H, D, bodyM, -W / 2 + 0.025, H / 2, 0));
    wardrobe.add(box(0.05, H, D, bodyM, W / 2 - 0.025, H / 2, 0));
    wardrobe.add(box(W, H, 0.04, mat(0x6b4f33), 0, H / 2, -D / 2 + 0.02, false));
    wardrobe.add(cyl(0.012, 0.012, W - 0.15, mat(0x9aa0a3, { metalness: 0.6, roughness: 0.3 }), 0, H - 0.25, 0).rotateZ(Math.PI / 2));
    const clothCols = [0xc0392b, 0x2f5d8a, 0x3e7d52, 0xc9a13b, 0x6a4a8c];
    clothCols.forEach((cc, i) => {
      const x = -0.4 + i * 0.2;
      wardrobe.add(cyl(0.004, 0.004, 0.1, mat(0x666a70), x, H - 0.3, 0));
      const shirt = box(0.15, 0.5, 0.04, mat(cc, { roughness: 0.9 }), x, H - 0.62, 0);
      shirt.castShadow = false;
      shirt.rotation.y = 0.15 * Math.sin(i * 2);
      wardrobe.add(shirt);
    });
    wardrobe.add(box(W - 0.12, 0.03, D - 0.1, bodyM, 0, 0.55, 0));
    wardrobe.add(box(0.25, 0.1, 0.3, mat(0xd8d3c8), -0.25, 0.62, 0));
    wardrobe.add(box(0.25, 0.14, 0.3, mat(0x4a6d8c), 0.2, 0.64, 0));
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

  // ---- CEILING FAN ----
  {
    ceilFan.position.set(0.4, ROOM.h - 0.02, -0.4);
    const fanMat = mat(0x2f6d45, { roughness: 0.92, metalness: 0 });
    ceilFan.add(cyl(0.05, 0.05, 0.04, fanMat, 0, -0.02, 0));
    ceilFan.add(cyl(0.018, 0.018, 0.22, fanMat, 0, -0.13, 0));
    fanRotor = new THREE.Group();
    fanRotor.position.y = -0.26;
    fanRotor.add(cyl(0.07, 0.07, 0.07, mat(0x257a43, { roughness: 0.92, metalness: 0 }), 0, 0, 0));
    for (let i = 0; i < 3; i++) {
      const blade = box(0.62, 0.015, 0.14,
        mat(0x2e8e4f, { roughness: 0.92, metalness: 0 }), 0.36, -0.01, 0);
      blade.rotation.z = -0.06;
      const holder = new THREE.Group();
      holder.rotation.y = (i / 3) * Math.PI * 2;
      holder.add(blade);
      fanRotor.add(holder);
    }
    ceilFan.add(fanRotor);
    ceilFan.traverse(o => { if (o.isMesh) o.castShadow = false; });
    scene.add(ceilFan);
    makeInteractive(ceilFan, 'fan');
  }

  // ---- WALL LEDS ----
  function makeWallLED(x, y, wallInnerZ, facing, id) {
    const DEPTH = 0.06, EMBED = 0.005;
    const g = new THREE.Group();
    g.position.set(x, y, wallInnerZ + facing * (DEPTH / 2 - EMBED));
    g.add(box(1.9, 0.05, DEPTH, mat(0xd8dcda, { roughness: 0.4 }), 0, 0, 0, false));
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

  // ---- AIR CONDITIONER (AC) ----
  {
    ac.position.set(ROOM.w / 2 - 0.14, 2.72, -1.3);
    ac.rotation.y = -Math.PI / 2;
    ac.add(box(1.35, 0.32, 0.22, mat(0xf2f3f1, { roughness: 0.35 })));
    ac.add(box(1.28, 0.015, 0.18, mat(0xd8dad6), 0, 0.15, 0, false));

    const lc = document.createElement('canvas'); lc.width = 256; lc.height = 48;
    const lctx = lc.getContext('2d');
    lctx.clearRect(0, 0, 256, 48);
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

  return { DESK, CHAIR_POS, chair, win, wardrobe, wdDoorL, wdDoorR, ceilFan, fanRotor, ledBar, ledTube, ledLight, ledBar2, ledTube2, ledLight2, ac, acFlap, acLED };
}
