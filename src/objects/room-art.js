import * as THREE from 'three';
import { box, mat } from './helpers.js';

function artwork(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function hangArt(scene, x, y, z, yaw, w, h, texture) {
  const frame = new THREE.Group();
  frame.position.set(x, y, z);
  frame.rotation.y = yaw;
  frame.add(box(w + 0.085, h + 0.085, 0.035, mat(0x523c30), 0, 0, 0, false));
  frame.add(box(w + 0.042, h + 0.042, 0.027, mat(0xe7d8bc), 0, 0, 0.012, false));
  const print = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(0xffffff, { map: texture }));
  print.position.z = 0.029;
  frame.add(print);
  scene.add(frame);
}

export function pandaPrint() {
  return artwork(256, 296, ctx => {
    ctx.fillStyle = '#ebead5';
    ctx.fillRect(0, 0, 256, 296);
    ctx.strokeStyle = '#8aab72';
    ctx.lineWidth = 6;
    for (const x of [29, 58, 213, 230]) {
      ctx.beginPath();
      ctx.moveTo(x - 12, 275);
      ctx.lineTo(x + 9, 28);
      ctx.stroke();
      for (let y = 40; y < 230; y += 37) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 25, y - 12, x + 30, y - 19);
        ctx.stroke();
      }
    }
    function ellipse(color, x, y, a, b, angle = 0) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, a, b, angle, 0, 2 * Math.PI);
      ctx.fill();
    }
    const ink = '#293336';
    ellipse(ink, 128, 192, 51, 58);
    ellipse('#f9f4e7', 128, 194, 36, 40);
    ellipse(ink, 86, 216, 20, 13, -0.4);
    ellipse(ink, 170, 216, 20, 13, 0.4);
    for (const side of [-1, 1]) ellipse(ink, 128 + side * 43, 90, 19, 17);
    ellipse('#faf5eb', 128, 127, 59, 45);
    for (const side of [-1, 1]) {
      ellipse(ink, 128 + side * 22, 127, 13, 18, -side * 0.42);
      ellipse('#faf5eb', 128 + side * 19, 123, 3.1, 3.1);
    }
    ellipse(ink, 128, 140, 8, 5);
  });
}

export function landscapePrint() {
  return artwork(600, 330, ctx => {
    const sky = ctx.createLinearGradient(0, 0, 0, 210);
    sky.addColorStop(0, '#638b9e');
    sky.addColorStop(1, '#fae0b5');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 600, 330);
    ctx.fillStyle = '#f6dfaa';
    ctx.beginPath();
    ctx.arc(440, 94, 34, 0, 2 * Math.PI);
    ctx.fill();
    function silhouette(color, coords) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(...coords[0]);
      for (const point of coords.slice(1)) ctx.lineTo(...point);
      ctx.closePath();
      ctx.fill();
    }
    silhouette('#798b91', [[0, 164], [90, 91], [175, 146], [281, 74], [390, 162], [505, 132], [600, 161], [600, 330], [0, 330]]);
    silhouette('#627e6e', [[0, 188], [120, 129], [217, 194], [355, 146], [495, 184], [600, 150], [600, 330], [0, 330]]);
    silhouette('#486859', [[0, 209], [129, 186], [308, 232], [476, 185], [600, 201], [600, 330], [0, 330]]);
    silhouette('#a2b8aa', [[326, 204], [380, 206], [307, 240], [361, 265], [515, 330], [236, 330], [262, 280], [277, 252]]);
    for (let i = 0; i < 28; i++) {
      const x = i < 16 ? i * 13 : 438 + (i - 16) * 16;
      const y = 275 + i * 23 % 56;
      const h = 18 + i * 19 % 71;
      silhouette(i % 2 ? '#354e43' : '#2a473d', [[x - h * 0.24, y], [x, y - h], [x + h * 0.24, y]]);
    }
  });
}

export function wovenRug(scene) {
  const radius = 1.57;
  const texture = artwork(512, 512, ctx => {
    ctx.fillStyle = '#932c44';
    ctx.fillRect(0, 0, 512, 512);
    for (const [r, color, width] of [[243,'#601e36',15],[224,'#e0a57a',5],[208,'#7c243d',23],[192,'#e0a57a',3],[80,'#da9a72',5],[53,'#742039',12]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, 2 * Math.PI);
      ctx.stroke();
    }
    for (let i = 0; i < 28; i++) {
      const angle = i * 2 * Math.PI / 28;
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate(angle);
      ctx.strokeStyle = '#d7976d';
      ctx.lineWidth = 2.5;
      for (const [d, h] of [[208, 10], [125, 20]]) {
        ctx.beginPath();
        ctx.moveTo(d - h, 0);
        ctx.lineTo(d, h * 0.44);
        ctx.lineTo(d + h, 0);
        ctx.lineTo(d, -h * 0.44);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
    for (let y = 0; y < 512; y += 3) {
      ctx.strokeStyle = y % 2 ? '#ffffff16' : '#27132033';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    for (let x = 0; x < 512; x += 3) {
      ctx.strokeStyle = '#24112122';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
    }
  });
  const rug = new THREE.Mesh(new THREE.CircleGeometry(radius, 96), mat(0xffffff, { map: texture }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.2, 0.008, -0.4);
  rug.receiveShadow = true;
  scene.add(rug);

  const strands = [];
  for (let i = 0; i < 720; i++) {
    const theta = i * 2 * Math.PI / 720;
    const tip = radius + 0.025 + (i * 23 % 17) * 0.0035;
    const tuft = theta + ((i * 7 % 5) - 2) * 0.0018;
    strands.push(Math.cos(theta) * (radius - 0.018), 0.010, Math.sin(theta) * (radius - 0.018),
      Math.cos(tuft) * tip, 0.008 + (i % 7) * 0.001, Math.sin(tuft) * tip);
  }
  const fiber = new THREE.BufferGeometry();
  fiber.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3));
  const fringe = new THREE.LineSegments(fiber, new THREE.LineBasicMaterial({ color: 0xb87566 }));
  fringe.position.set(rug.position.x, 0, rug.position.z);
  scene.add(fringe);
}
