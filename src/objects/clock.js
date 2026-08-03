import * as THREE from 'three';
import { mat, box, makeInteractive } from './helpers.js';
import * as audio from '../engine/audio.js';

export let wallClock = new THREE.Group();
export let clockHourHand, clockMinHand, clockSecHand;
export let clockHourShadow, clockMinShadow, clockSecShadow;

let _lastTickSec = -1;

export function createClock(scene, ROOM) {
  wallClock.position.set(-ROOM.w / 2 + 0.07, 2.25, 0.9);
  wallClock.rotation.y = Math.PI / 2;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 12, 40), mat(0x6d5b45, { roughness: 0.6 }));
  wallClock.add(rim);

  const faceCv = document.createElement('canvas');
  faceCv.width = faceCv.height = 512;
  {
    const c = faceCv.getContext('2d');
    c.fillStyle = '#f6f3ea'; c.beginPath(); c.arc(256, 256, 256, 0, 7); c.fill();
    const vg = c.createRadialGradient(256, 256, 170, 256, 256, 256);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.08)');
    c.fillStyle = vg; c.beginPath(); c.arc(256, 256, 256, 0, 7); c.fill();

    c.fillStyle = '#26292e'; c.font = '600 58px Georgia'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) {
      const a = i / 12 * Math.PI * 2;
      c.fillText(String(i), 256 + Math.sin(a) * 196, 256 - Math.cos(a) * 196);
    }
    c.strokeStyle = '#8b8f96'; c.lineWidth = 2;
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 0) continue;
      const a = i / 60 * Math.PI * 2;
      c.beginPath();
      c.moveTo(256 + Math.sin(a) * 236, 256 - Math.cos(a) * 236);
      c.lineTo(256 + Math.sin(a) * 246, 256 - Math.cos(a) * 246);
      c.stroke();
    }
  }

  const faceTex = new THREE.CanvasTexture(faceCv);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.235, 40),
    new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.85 }));
  face.position.z = 0.004;
  wallClock.add(face);

  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const len = i % 3 === 0 ? 0.022 : 0.014;
    const tick = box(i % 3 === 0 ? 0.010 : 0.005, len, 0.004,
      mat(0x2b2e33), Math.sin(a) * (0.23 - len / 2), Math.cos(a) * (0.23 - len / 2), 0.008, false);
    tick.rotation.z = -a;
    wallClock.add(tick);
  }

  function hand(len, w, col, z, tail, transparent) {
    const g = new THREE.Group();
    g.position.z = z;
    const m = transparent
      ? new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22 })
      : mat(col);
    g.add(box(w, len, 0.003, m, 0, (len - tail) / 2, 0, false));
    wallClock.add(g);
    return g;
  }

  clockHourHand = hand(0.125, 0.013, 0x26292e, 0.012, 0.02);
  clockMinHand  = hand(0.19,  0.009, 0x26292e, 0.016, 0.025);
  clockSecHand  = hand(0.245, 0.0035, 0xc0392b, 0.020, 0.055);

  {
    const cw = new THREE.Mesh(new THREE.CircleGeometry(0.011, 12),
      new THREE.MeshBasicMaterial({ color: 0xc0392b }));
    cw.position.y = -0.042;
    clockSecHand.add(cw);
  }

  clockHourShadow = hand(0.125, 0.013, 0x000000, 0.009, 0.02, true);
  clockMinShadow  = hand(0.19,  0.009, 0x000000, 0.010, 0.025, true);
  clockSecShadow  = hand(0.245, 0.0035, 0x000000, 0.011, 0.055, true);
  [clockHourShadow, clockMinShadow, clockSecShadow].forEach(sh => { sh.position.x = 0.005; sh.position.y = -0.005; });

  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), mat(0x1c1e22, { roughness: 0.3, metalness: 0.4 }));
  cap.position.z = 0.024;
  wallClock.add(cap);

  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 32, 16, 0, Math.PI * 2, 0, 0.78),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.04,
      metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06,
      depthWrite: false, side: THREE.FrontSide,
    })
  );
  glass.rotation.x = Math.PI / 2;
  glass.position.z = -0.285;
  wallClock.add(glass);

  scene.add(wallClock);
  makeInteractive(wallClock, 'clock');

  return { wallClock, clockHourHand, clockMinHand, clockSecHand };
}

export function updateWallClock(playerPos) {
  const now = new Date();
  const sec = now.getSeconds() + now.getMilliseconds() / 1000;
  if (now.getSeconds() !== _lastTickSec) {
    _lastTickSec = now.getSeconds();
    if (playerPos) {
      const d2 = playerPos.distanceTo(wallClock.position);
      if (d2 < 2.2) audio.click(1900, 0.015, 0.12 * (1 - d2 / 2.2));
    }
  }
  const min = now.getMinutes() + sec / 60;
  const hr  = (now.getHours() % 12) + min / 60;
  if (clockSecHand) clockSecHand.rotation.z  = -sec / 60 * Math.PI * 2;
  if (clockMinHand) clockMinHand.rotation.z  = -min / 60 * Math.PI * 2;
  if (clockHourHand) clockHourHand.rotation.z = -hr / 12 * Math.PI * 2;

  if (clockSecShadow) clockSecShadow.rotation.z  = clockSecHand.rotation.z;
  if (clockMinShadow) clockMinShadow.rotation.z  = clockMinHand.rotation.z;
  if (clockHourShadow) clockHourShadow.rotation.z = clockHourHand.rotation.z;
}
