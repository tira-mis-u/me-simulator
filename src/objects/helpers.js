import * as THREE from 'three';

export const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...opts });

export function box(w, h, d, m, x = 0, y = 0, z = 0, cast = true, recv = true) {
  const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  g.position.set(x, y, z);
  g.castShadow = cast;
  g.receiveShadow = recv;
  return g;
}

export function cyl(rt, rb, h, m, x = 0, y = 0, z = 0, seg = 20) {
  const g = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  g.position.set(x, y, z);
  g.castShadow = true;
  g.receiveShadow = true;
  return g;
}

export const interactives = [];
export function makeInteractive(group, id) {
  group.userData.id = id;
  group.traverse(o => { if (o.isMesh) o.userData.rootId = id; });
  interactives.push(group);
  return group;
}

export const colliders = [];
export function addCollider(minX, maxX, minZ, maxZ) {
  const c = { minX, maxX, minZ, maxZ };
  colliders.push(c);
  return c;
}
