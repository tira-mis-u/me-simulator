import * as THREE from 'three';
import { createRoom, ROOM, createFurniture, DESK, createBed, createLamp, createClock, createPCSetup, pc, createBoxesAndDecorations, createPowerStrip, createRouter, createPhone } from '../objects/index.js';

document.getElementById('loadmsg').classList.add('hidden');

export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
export const quality = { max: Math.min(devicePixelRatio, 1.75), pr: Math.min(devicePixelRatio, 1.5), ema: 16, slow: 0, mode: 'auto' };
renderer.setPixelRatio(quality.pr);

export function adaptQuality(frameMs, dt) {
  if (quality.mode !== 'auto') return;
  quality.ema += (frameMs - quality.ema) * 0.05;
  if (quality.ema > 25) quality.slow += dt; else quality.slow = 0;
  if (quality.slow > 3 && quality.pr > 0.75) {
    quality.pr = Math.max(0.75, +(quality.pr - 0.25).toFixed(2));
    renderer.setPixelRatio(quality.pr);
    quality.slow = -6;
  }
}
window.__Q = quality;
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

let shadowFrames = 4;
export function dirtyShadows(n = 2) { if (n > shadowFrames) shadowFrames = n; }
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.getElementById('c').appendChild(renderer.domElement);

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 30);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// BUILD ROOM & ALL OBJECTS
createRoom(scene);
createFurniture(scene, ROOM);
createBed(scene, ROOM);
createLamp(scene, DESK);
createClock(scene, ROOM);
createPCSetup(scene, DESK);
createBoxesAndDecorations(scene, ROOM, DESK);
createPowerStrip(scene, DESK, ROOM, pc);
createRouter(scene, DESK, pc);
createPhone(scene, DESK);
