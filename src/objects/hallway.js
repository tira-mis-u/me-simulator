import * as THREE from 'three';
import { addCollider, box, cyl, makeInteractive, mat } from './helpers.js';
import { furnishUpstairs } from './upstairs-furniture.js';

const DOOR_WIDTH = 1.08;
const DOOR_HEIGHT = 2.12;
const WALL = 0.12;
const LEAF_EDGE = 0.035;

export function createHallway(parent, room, studyWall) {
  const scene = new THREE.Group();
  parent.add(scene);
  const studyX = -room.w / 2;
  const studyBack = -room.d / 2;
  const studyFront = room.d / 2;
  const hallX = studyX - 2.55;
  const hallEnd = 8;
  const bathStart = studyFront;
  const bathEnd = bathStart + 3.6;
  const sittingRight = 0.45;
  const sittingEnd = hallEnd + 4.35;
  const balconyEnd = sittingEnd + 3.95;
  const laundryStart = sittingEnd - 2.8;
  const hallCenter = (hallX + studyX) / 2;
  const outerX = -8.6;
  const bathX = -0.35;
  const blockers = [];
  const doors = [];
  const studyPanels = [];
  const hallwayWall = mat(0xd8d2c8);
  const tileWall = mat(0xd9e4df);
  const outdoorWall = mat(0xc6bab0);
  const trim = mat(0x624735);
  const metal = mat(0x363533, { metalness: 0.65 });
  const floor = mat(0xc9c0b0);
  const fixture = new THREE.MeshBasicMaterial({ color: 0xffeed5 });

  function fixed(mesh) {
    blockers.push(mesh);
    scene.add(mesh);
  }

  function surface(x1, x2, z1, z2, y, thickness, material) {
    fixed(box(x2 - x1, thickness, z2 - z1, material, (x1 + x2) / 2, y, (z1 + z2) / 2, false));
  }

  function interior(x1, x2, z1, z2, material) {
    surface(x1, x2, z1, z2, -0.04, 0.08, material);
    surface(x1, x2, z1, z2, room.h + 0.055, 0.11, hallwayWall);
  }

  function light(x, z, intensity, color = 0xffe4bd) {
    const shade = box(0.52, 0.036, 0.24, fixture, x, room.h - 0.035, z, false, false);
    scene.add(shade);
    const lamp = new THREE.PointLight(color, intensity, 4, 2);
    lamp.position.set(x, room.h - 0.19, z);
    scene.add(lamp);
    return { lamp, shade };
  }

  // A wall runs along x at z = line or along z at x = line.
  function wall(axis, line, from, to, material, opening, height = room.h) {
    const alongX = axis === 'x';
    function panel(start, end, bottom, top) {
      const span = end - start;
      const center = (start + end) / 2;
      const mesh = box(alongX ? span : WALL, top - bottom, alongX ? WALL : span, material,
        alongX ? center : line, (bottom + top) / 2, alongX ? line : center, false);
      fixed(mesh);
      if (material === studyWall) {
        studyPanels.push(mesh);
        // Give the hallway its own wall face so it cannot receive shadows from the study.
        scene.add(box(0.012, top - bottom, span, hallwayWall, line - WALL / 2,
          (bottom + top) / 2, center, false));
      }
      if (bottom === 0) {
        if (alongX) addCollider(start, end, line - WALL / 2, line + WALL / 2);
        else addCollider(line - WALL / 2, line + WALL / 2, start, end);
      }
    }

    if (!opening) {
      panel(from, to, 0, height);
      return;
    }

    const { hinge, double = false } = opening;
    const width = double ? 1.78 : DOOR_WIDTH;
    const end = hinge + width;
    panel(from, hinge, 0, height);
    panel(end, to, 0, height);
    panel(hinge, end, DOOR_HEIGHT, height);

    const base = alongX ? Math.PI / 2 : 0;
    const frame = new THREE.Group();
    frame.position.set(alongX ? hinge : line, 0, alongX ? line : hinge);
    frame.rotation.y = base;
    for (const z of [0, width]) frame.add(box(0.22, DOOR_HEIGHT, 0.046, trim, 0, DOOR_HEIGHT / 2, z));
    frame.add(box(0.22, 0.055, width + 0.045, trim, 0, DOOR_HEIGHT, width / 2));
    scene.add(frame);

    const leafWidth = double ? width / 2 : width;
    createLeaf(frame.position, base, opening.swing, leafWidth, opening, double);
    if (double) {
      const second = frame.position.clone();
      second.x += width;
      createLeaf(second, base + Math.PI, -opening.swing, leafWidth, opening);
    }
  }

  function createLeaf(position, base, swing, width, { id, color, inset }, meetingStrip = false) {
    const leaf = new THREE.Group();
    leaf.position.copy(position);
    leaf.rotation.y = base;
    leaf.add(box(0.048, DOOR_HEIGHT - 0.044, width - 0.042, mat(color), 0, DOOR_HEIGHT / 2, width / 2));
    leaf.add(box(0.054, 1.62, width - 0.22, mat(inset), 0, 1.07, width / 2));
    if (meetingStrip) leaf.add(box(0.063, DOOR_HEIGHT - 0.044, 0.055, mat(color), 0, DOOR_HEIGHT / 2, width, false));
    for (const side of [-1, 1]) {
      leaf.add(box(0.024, 0.11, 0.061, metal, side * 0.036, 1.01, width - 0.13));
      leaf.add(box(0.09, 0.026, 0.115, metal, side * 0.065, 1.02, width - 0.17));
    }
    scene.add(makeInteractive(leaf, id));

    const collider = addCollider(0, 0, 0, 0);
    const x = leaf.position.x;
    const z = leaf.position.z;
    function bounds(angle) {
      const tipX = x + Math.sin(angle) * width;
      const tipZ = z + Math.cos(angle) * width;
      return {
        minX: Math.min(x, tipX) - LEAF_EDGE, maxX: Math.max(x, tipX) + LEAF_EDGE,
        minZ: Math.min(z, tipZ) - LEAF_EDGE, maxZ: Math.max(z, tipZ) + LEAF_EDGE,
      };
    }
    const openAngle = base + swing * Math.PI / 2;
    const closed = bounds(base);
    const opened = bounds(openAngle);
    const sweep = {
      minX: Math.min(closed.minX, opened.minX), maxX: Math.max(closed.maxX, opened.maxX),
      minZ: Math.min(closed.minZ, opened.minZ), maxZ: Math.max(closed.maxZ, opened.maxZ),
    };
    Object.assign(collider, closed);
    doors.push({
      id, leaf,
      canMove(p, r) {
        return !near(p, r, sweep);
      },
      update(dt, open, p, r) {
        const goal = open ? openAngle : base;
        const previous = leaf.rotation.y;
        if (previous === goal || (!open && near(p, r, sweep))) return false;
        let next = THREE.MathUtils.lerp(previous, goal, Math.min(1, dt * 9));
        if (Math.abs(next - goal) < 0.002) next = goal;
        const nextBounds = bounds(next);
        if (near(p, r, nextBounds)) return false;
        leaf.rotation.y = next;
        Object.assign(collider, nextBounds);
        return true;
      },
    });
  }

  function near(p, r, b) {
    const x = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
    const z = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
    return (p.x - x) ** 2 + (p.z - z) ** 2 < r ** 2 - 1e-6;
  }

  interior(hallX, studyX, studyBack, hallEnd, floor);
  wall('z', studyX, studyBack, studyFront, studyWall,
    { id: 'roomDoor', hinge: -1.07, swing: 1, color: 0x957052, inset: 0x8b6548 });
  wall('z', hallX, studyBack, hallEnd, hallwayWall);
  wall('x', studyBack, hallX, studyX, hallwayWall);
  wall('z', studyX, bathStart, bathEnd, hallwayWall,
    { id: 'bathroomDoor', hinge: bathStart + 0.13, swing: 1, color: 0xc2b6a3, inset: 0xcfc6b5 });
  wall('z', studyX, bathEnd, hallEnd, hallwayWall);
  wall('x', hallEnd, hallX, sittingRight, hallwayWall,
    { id: 'sittingDoor', hinge: hallCenter - DOOR_WIDTH / 2, swing: -1, color: 0xa27958, inset: 0x986d50 });
  light(hallCenter, -0.9, 5);
  light(hallCenter, 2.65, 5);
  light(hallCenter, 6.45, 5);

  interior(studyX, bathX, bathStart, bathEnd, mat(0xb7c7c4));
  wall('x', bathEnd, studyX, bathX, tileWall);
  wall('z', bathX, bathStart, bathEnd, tileWall);
  light(-1.75, (bathStart + bathEnd) / 2, 7, 0xf0f7ff);

  interior(hallX, sittingRight, hallEnd, sittingEnd, mat(0xb99a7c));
  wall('z', hallX, hallEnd, sittingEnd, hallwayWall);
  wall('z', sittingRight, hallEnd, sittingEnd, hallwayWall);
  const windowLeft = -2.65;
  const windowRight = -0.52;
  const windowWidth = windowRight - windowLeft;
  const windowCenter = (windowLeft + windowRight) / 2;
  wall('x', sittingEnd, hallX, windowLeft, outdoorWall,
    { id: 'balconyDoor', hinge: -4.77, swing: -1, double: true, color: 0x7b9296, inset: 0x92a9ab });
  wall('x', sittingEnd, windowRight, sittingRight, outdoorWall);
  wall('x', sittingEnd, windowLeft, windowRight, outdoorWall, null, 0.9);
  fixed(box(windowWidth, 0.76, WALL, outdoorWall, windowCenter, 2.62, sittingEnd, false));
  const glass = mat(0xb6d7de, { transparent: true, opacity: 0.24, depthWrite: false });
  fixed(box(windowWidth, 1.34, 0.024, glass, windowCenter, 1.57, sittingEnd, false));
  for (const x of [windowLeft, windowCenter, windowRight]) fixed(box(0.055, 1.4, 0.15, trim, x, 1.57, sittingEnd, false));
  for (const y of [0.9, 2.24]) fixed(box(windowWidth, 0.055, 0.2, trim, windowCenter, y, sittingEnd, false));
  scene.add(box(windowWidth + 0.27, 0.03, 0.03, metal, windowCenter, 2.42, sittingEnd - 0.14, false));
  const curtains = mat(0xbb9279);
  const curtainPanels = [-1, 1].map(side => {
    const panel = new THREE.Group();
    panel.position.set(side < 0 ? windowLeft - 0.10 : windowRight + 0.10, 1.59, sittingEnd - 0.17);
    panel.scale.x = -side;
    for (let pleat = 0; pleat < 6; pleat++) {
      panel.add(box(0.092, 1.63, 0.065, curtains, 0.046 + pleat * 0.078, 0, -(pleat % 2) * 0.026, false));
    }
    scene.add(makeInteractive(panel, 'sittingCurtains'));
    return panel;
  });
  const curtainCenter = new THREE.Vector3(windowCenter, 1.59, sittingEnd - 0.17);
  const sittingShade = box(0.96, 0.054, 0.05, fixture.clone(), hallCenter, 2.33, hallEnd + 0.136, false, false);
  scene.add(box(1.01, 0.08, 0.08, metal, hallCenter, 2.33, hallEnd + 0.09, false), sittingShade);
  const sittingLamp = new THREE.PointLight(0xffeed5, 10, 6, 2);
  sittingLamp.position.set(hallCenter, 2.28, hallEnd + 0.48);
  scene.add(sittingLamp);
  const fan = new THREE.Group();
  fan.position.set(-2.55, room.h - 0.08, hallEnd + 2.05);
  const green = mat(0x3b8551);
  fan.add(cyl(0.085, 0.065, 0.22, green, 0, -0.10, 0));
  const fanRotor = new THREE.Group();
  fanRotor.position.y = -0.24;
  fanRotor.add(cyl(0.125, 0.11, 0.13, green, 0, 0, 0));
  for (let blade = 0; blade < 3; blade++) {
    const arm = new THREE.Group();
    arm.rotation.y = blade * Math.PI * 2 / 3;
    arm.add(box(0.68, 0.027, 0.145, green, 0.43, 0, 0, false));
    fanRotor.add(arm);
  }
  fan.add(fanRotor);
  scene.add(makeInteractive(fan, 'sittingFan'));
  const lightSwitch = new THREE.Group();
  lightSwitch.position.set(-3.74, 1.56, hallEnd + WALL / 2);
  lightSwitch.add(box(0.115, 0.155, 0.018, mat(0xe0dcd1), 0, 0, 0.013));
  const rocker = box(0.055, 0.082, 0.023, mat(0xa39e91), 0, 0, 0.032);
  lightSwitch.add(rocker);
  scene.add(makeInteractive(lightSwitch, 'sittingLightSwitch'));

  surface(outerX, sittingRight, sittingEnd, balconyEnd, -0.1, 0.2, mat(0xcac9bb));
  scene.add(box(sittingRight - outerX, 2.9, 0.16, outdoorWall,
    (outerX + sittingRight) / 2, -1.65, sittingEnd - 0.1, false));
  scene.add(box(70, 0.15, 70, mat(0x6c7856), -4, -3.23, 9, false));
  const overhangEnd = balconyEnd - 0.22;
  surface(outerX - 0.09, sittingRight + 0.09, sittingEnd, overhangEnd, room.h + 0.045, 0.24, outdoorWall);
  surface(outerX - 0.09, sittingRight + 0.09, overhangEnd - 0.12, overhangEnd,
    room.h + 0.29, 0.42, outdoorWall);
  surface(outerX, sittingRight, sittingEnd - 0.11, sittingEnd + 0.11,
    room.h + 0.92, 1.74, outdoorWall);
  const balconyShades = [];
  for (const x of [-5.28, -0.24]) {
    const z = sittingEnd + 0.07;
    scene.add(box(0.24, 0.32, 0.13, metal, x, 2.45, z + 0.12, false));
    const lens = box(0.19, 0.25, 0.08, fixture.clone(), x, 2.45, z + 0.19, false, false);
    scene.add(lens);
    const lamp = new THREE.PointLight(0xffdeb4, 5, 4);
    lamp.position.set(x, 2.39, z + 0.42);
    scene.add(lamp);
    balconyShades.push({ lens, lamp });
  }
  const rails = [
    ['z', outerX, sittingEnd, balconyEnd],
    ['z', sittingRight, sittingEnd, balconyEnd],
    ['x', balconyEnd, outerX, sittingRight],
  ];
  for (const [axis, line, from, to] of rails) wall(axis, line, from, to, outdoorWall, null, 0.36);

  interior(outerX, hallX, laundryStart, sittingEnd, mat(0xc0c8c4));
  wall('x', sittingEnd, outerX, hallX, outdoorWall,
    { id: 'laundryDoor', hinge: -6.66, swing: 1, color: 0x96a098, inset: 0xaeb6a9 });
  wall('x', laundryStart, outerX, hallX, hallwayWall);
  wall('z', outerX, laundryStart, sittingEnd, hallwayWall);
  light(-7.1, (laundryStart + sittingEnd) / 2, 7, 0xf0f7ff);

  const { bathPaper, paperDrops } = furnishUpstairs(scene, blockers, {
    bathStart, bathEnd, hallX, hallEnd, sittingRight, sittingEnd, laundryStart, rails,
  });
  scene.traverse(object => {
    if (object.isMesh) object.receiveShadow = false;
  });
  for (const panel of studyPanels) panel.receiveShadow = true;

  return {
    doors, blockers, fanRotor, curtainPanels, curtainCenter, bathPaper, paperDrops,
    minX: outerX, minZ: studyBack, maxZ: balconyEnd,
    syncLights(sittingOn, night) {
      sittingLamp.visible = sittingOn;
      sittingShade.material.color.setHex(sittingOn ? 0xffeed5 : 0xaaa59b);
      rocker.rotation.x = sittingOn ? -0.17 : 0.17;
      rocker.updateMatrix();
      for (const { lens, lamp } of balconyShades) {
        lamp.visible = night;
        lens.material.color.setHex(night ? 0xffdc99 : 0xc6bdb0);
      }
    },
  };
}
