import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { add, bare, beam, box, cable, drum, materials, monogram, softDot, weld, type Rover, type V3 } from "../kit";

/*
 * The team's own rover, modelled from its CAD: four wheels on two side rails,
 * a square-tube frame carrying the arm, the electronics box behind it and a
 * carbon hoop at the back. Added to it: a camera and a stack light on the
 * hoop, a lidar at the front, and the monogram on the box.
 */

const WHEEL_RADIUS = 0.15;
const WHEEL_WIDTH = 0.155;
const WHEEL_X = 0.47;
const WHEEL_Z = 0.465;
/** The side rails, which pivot on the box. */
const RAIL_Z = 0.325;
const RAIL_Y = 0.4;
const TUBE = 0.05;
/** The electronics box: behind the arm's frame, between the rails. */
const BOX = { back: -0.47, front: 0.03, bottom: 0.33, top: 0.6, half: 0.255 };
/** Top of the arm's frame, and how far forward it reaches. */
const DECK = 0.545;
const NOSE = 0.45;
const HOOP = { x: -0.5, z: 0.235, top: 1.08 };

function finishes() {
  const physical = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);
  return {
    ...materials(),
    alloy: physical({ color: 0xc4c7cb, roughness: 0.4, metalness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    shell: physical({ color: 0x33363c, roughness: 0.42, metalness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    lid: physical({ color: 0x4a4e55, roughness: 0.4, metalness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    carbon: physical({ color: 0x17181b, roughness: 0.32, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 }),
    red: physical({ color: 0xb8321a, roughness: 0.42, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    rubber: physical({ color: 0x26272a, roughness: 0.68, metalness: 0.15 }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.85, 0.12) }),
  };
}
type Finishes = ReturnType<typeof finishes>;

/** Square tube, open at both ends like the real extrusion. */
function tube(parent: THREE.Object3D, from: V3, to: V3, m: Finishes, size = TUBE) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const length = a.distanceTo(b);
  for (const part of [
    add(parent, box(length, size, size, 0.004), m.alloy),
    add(parent, box(length + 0.002, size * 0.76, size * 0.76, 0.002), m.dark),
  ]) {
    part.position.copy(a).add(b).multiplyScalar(0.5);
    part.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize());
  }
}

/** A round tube from one point to another. */
function pole(parent: THREE.Object3D, from: V3, to: V3, radius: number, material: THREE.Material, endRadius = radius) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mesh = add(parent, new THREE.CylinderGeometry(endRadius, radius, a.distanceTo(b), 32), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

/** One wheel's parts, shared by all four: a chunky tyre on a flat alloy disc. */
function wheelParts() {
  const R = WHEEL_RADIUS;
  const w = WHEEL_WIDTH / 2;
  const core = new THREE.LatheGeometry(
    [[R * 0.6, -w + 0.012], [R * 0.64, -w], [R - 0.022, -w], [R - 0.01, -w + 0.012], [R - 0.01, w - 0.012], [R - 0.022, w], [R * 0.64, w], [R * 0.6, w - 0.012], [R * 0.6, -w + 0.012]].map(
      ([x, y]) => new THREE.Vector2(x, y),
    ),
    80,
  );
  core.rotateX(Math.PI / 2);
  const treads = [bare(core)];
  // Zigzag blocks right across, wrapping a little over each shoulder.
  const COUNT = 26;
  const ACROSS = 4;
  const block = WHEEL_WIDTH / ACROSS;
  for (let i = 0; i < COUNT; i++) {
    for (let k = 0; k < ACROSS; k++) {
      const bar = new THREE.BoxGeometry(0.0165, 0.016, block * 1.16);
      bar.rotateY((k % 2 ? 1 : -1) * 0.5);
      bar.translate(0, R - 0.008, (k + 0.5) * block - w);
      bar.rotateZ((i / COUNT) * Math.PI * 2);
      treads.push(bare(bar));
    }
    for (const side of [-1, 1]) {
      const lug = new THREE.BoxGeometry(0.0165, 0.03, 0.007);
      lug.translate(side * 0.009, R - 0.02, side * w);
      lug.rotateZ((i / COUNT) * Math.PI * 2);
      treads.push(bare(lug));
    }
  }
  const disc = drum(R * 0.62, WHEEL_WIDTH - 0.026, "z", 64);
  const bolts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    for (const [radius, size] of [[R * 0.5, 0.004], [0.021, 0.0032]]) {
      const g = drum(size, WHEEL_WIDTH - 0.018, "z", 10);
      g.translate(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      bolts.push(bare(g));
    }
  }
  return { tyre: mergeGeometries(treads)!, disc: bare(disc), hub: bare(drum(0.031, WHEEL_WIDTH - 0.02)), bolts: mergeGeometries(bolts)! };
}

function buildWheels(root: THREE.Group, m: Finishes) {
  const parts = wheelParts();
  const wheels: { roll: THREE.Group; side: number }[] = [];
  for (const s of [-1, 1]) {
    const z = s * RAIL_Z;
    tube(root, [-0.53, RAIL_Y, z], [0.53, RAIL_Y, z], m);
    // Where the rail pivots on the box.
    add(root, drum(0.026, 0.1), m.metal, [-0.02, RAIL_Y, s * (RAIL_Z - 0.04)]);
    add(root, drum(0.044, 0.012, "z", 8), m.alloy, [-0.02, RAIL_Y, s * (RAIL_Z + 0.029)]);
    add(root, drum(0.028, 0.02), m.frame, [-0.02, RAIL_Y, s * (RAIL_Z + 0.032)]);
    add(root, drum(0.008, 0.026, "z", 6), m.metal, [-0.02, RAIL_Y, s * (RAIL_Z + 0.034)]);

    for (const x of [WHEEL_X, -WHEEL_X]) {
      // Clamp on the end of the rail, and the plate from it down to the motor.
      add(root, box(0.105, 0.007, 0.115, 0.003), m.alloy, [x, RAIL_Y + 0.029, s * (RAIL_Z + 0.03)]);
      add(root, box(0.105, 0.085, 0.007, 0.003), m.alloy, [x, RAIL_Y - 0.006, s * (RAIL_Z - 0.029)]);
      add(root, box(0.105, 0.075, 0.007, 0.003), m.alloy, [x, RAIL_Y - 0.006, s * (RAIL_Z + 0.029)]);
      tube(root, [x - 0.054, RAIL_Y, s * (RAIL_Z + 0.056)], [x + 0.054, RAIL_Y, s * (RAIL_Z + 0.056)], m, 0.046);
      const plate = new THREE.Shape();
      plate.moveTo(-0.05, RAIL_Y);
      plate.lineTo(-0.044, WHEEL_RADIUS);
      plate.absarc(0, WHEEL_RADIUS, 0.05, Math.PI, 0, false);
      plate.lineTo(0.05, RAIL_Y);
      const g = new THREE.ExtrudeGeometry(plate, { depth: 0.008, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1, curveSegments: 20 });
      add(root, g, m.alloy, [x, 0, s * (RAIL_Z + 0.031) - 0.004]);
      for (const dx of [-0.034, 0.034]) for (const dy of [-0.024, 0.016]) add(root, drum(0.004, 0.012, "z", 8), m.metal, [x + dx, RAIL_Y + dy, s * (RAIL_Z - 0.031)]);
      add(root, drum(0.041, 0.075), m.frame, [x, WHEEL_RADIUS, s * (RAIL_Z - 0.012)]);
      add(root, drum(0.043, 0.012), m.alloy, [x, WHEEL_RADIUS, s * (RAIL_Z + 0.018)]);
      cable(root, [[x, WHEEL_RADIUS + 0.02, s * (RAIL_Z - 0.05)], [x * 0.93, 0.26, s * (RAIL_Z - 0.055)], [x * 0.86, 0.345, s * (RAIL_Z - 0.03)], [x * 0.76, 0.385, s * RAIL_Z]], 0.005, m.dark);

      const roll = new THREE.Group();
      roll.position.set(x, WHEEL_RADIUS, s * WHEEL_Z);
      root.add(roll);
      add(roll, parts.tyre, m.rubber);
      add(roll, parts.disc, m.alloy);
      add(roll, parts.hub, m.frame);
      add(roll, parts.bolts, m.metal);
      wheels.push({ roll, side: s });
    }
  }
  return wheels;
}

function buildBox(root: THREE.Group, m: Finishes) {
  const { back, front, bottom, top, half } = BOX;
  const middle = (back + front) / 2;
  add(root, box(front - back, top - bottom, half * 2, 0.008), m.shell, [middle, (top + bottom) / 2, 0]);
  // Lid with its front corners cut, and the hatch in it.
  const corners: [number, number][] = [[back - 0.012, -half - 0.01], [front - 0.05, -half - 0.01], [front + 0.012, -half + 0.055], [front + 0.012, half - 0.055], [front - 0.05, half + 0.01], [back - 0.012, half + 0.01]];
  const lid = new THREE.ExtrudeGeometry(new THREE.Shape(corners.map(([x, z]) => new THREE.Vector2(x, z))), { depth: 0.01, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 });
  lid.rotateX(Math.PI / 2);
  add(root, lid, m.lid, [0, top + 0.013, 0]);
  add(root, box(0.17, 0.005, 0.2, 0.002), m.shell, [middle + 0.02, top + 0.016, 0]);
  for (const x of [back + 0.015, middle, front - 0.07]) for (const s of [-1, 1]) add(root, drum(0.0045, 0.006, "y", 10), m.metal, [x, top + 0.017, s * (half - 0.012)]);

  // Lit a little from within, so it still reads on the shaded side.
  const badge = new THREE.MeshPhysicalMaterial({ map: monogram("#f4f1ec"), transparent: true, emissive: 0xf4f1ec, emissiveIntensity: 0.32, roughness: 0.4, clearcoat: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const mark = (w: number, at: V3, turn: number) => {
    const mesh = add(root, new THREE.PlaneGeometry(w, w / 2), badge, at);
    mesh.rotation.y = turn;
    mesh.castShadow = false;
  };
  for (const s of [-1, 1]) {
    const face = s * half;
    mark(0.25, [-0.12, 0.517, face + s * 0.002], s < 0 ? Math.PI : 0);
    add(root, box(front - back - 0.02, 0.008, 0.006, 0.003), m.orange, [middle, 0.443, face]);
    // The fan, and the seam between the two side panels.
    add(root, drum(0.052, 0.008), m.dark, [-0.35, 0.518, face]);
    add(root, new THREE.TorusGeometry(0.05, 0.0035, 8, 40), m.frame, [-0.35, 0.518, face + s * 0.004]);
    for (let i = 0; i < 7; i++) {
      const blade = add(root, box(0.036, 0.013, 0.003, 0.001), m.frame, [-0.35 + Math.cos((i * Math.PI * 2) / 7) * 0.026, 0.518 + Math.sin((i * Math.PI * 2) / 7) * 0.026, face + s * 0.004]);
      blade.rotation.z = (i * Math.PI * 2) / 7 + 0.4;
    }
    add(root, drum(0.012, 0.012), m.frame, [-0.35, 0.518, face + s * 0.002]);
    add(root, box(0.003, 0.15, 0.003, 0.001), m.dark, [-0.262, 0.518, face]);
    for (const x of [back + 0.016, -0.246, front - 0.016]) for (const y of [0.462, 0.582]) add(root, drum(0.004, 0.006, "z", 10), m.metal, [x, y, face]);
  }
  mark(0.25, [back - 0.002, 0.505, 0], -Math.PI / 2);
}

/** The square-tube frame ahead of the box, which the arm stands on. */
function buildFrame(root: THREE.Group, m: Finishes) {
  const back = BOX.front + 0.01;
  const side = 0.235;
  for (const s of [-1, 1]) {
    tube(root, [back, DECK, s * side], [NOSE - 0.043, DECK, s * side], m, 0.042);
    tube(root, [back + 0.022, DECK - 0.02, s * side], [back + 0.022, 0.37, s * side], m, 0.042);
  }
  tube(root, [NOSE - 0.02, DECK, -side - 0.02], [NOSE - 0.02, DECK, side + 0.02], m, 0.042);
  tube(root, [back + 0.022, DECK, -side], [back + 0.022, DECK, side], m, 0.04);
  tube(root, [0.2, 0.385, -RAIL_Z], [0.2, 0.385, RAIL_Z], m, 0.036);
  tube(root, [-0.505, RAIL_Y, -RAIL_Z], [-0.505, RAIL_Y, RAIL_Z], m, 0.036);
  for (const z of [-0.2, -0.07, 0.07, 0.2]) {
    tube(root, [back, 0.372, z], [0.3, 0.372, z], m, 0.034);
    tube(root, [0.27, 0.38, z], [NOSE - 0.03, DECK - 0.022, z], m, 0.032);
  }
  add(root, box(0.2, 0.008, 0.25, 0.003), m.lid, [0.24, DECK + 0.024, 0.02]);
  for (const s of [-1, 1]) tube(root, [0.24 + s * 0.08, DECK, -side], [0.24 + s * 0.08, DECK, side], m, 0.034);
}

/** The lidar, on a stub at the front: its head goes round and round. */
function buildLidar(root: THREE.Group, m: Finishes) {
  const at: V3 = [NOSE - 0.022, DECK + 0.02, -0.165];
  add(root, box(0.09, 0.008, 0.09, 0.004), m.alloy, [at[0], at[1] + 0.004, at[2]]);
  add(root, drum(0.021, 0.05, "y"), m.frame, [at[0], at[1] + 0.03, at[2]]);
  add(root, drum(0.05, 0.026, "y", 56), m.alloy, [at[0], at[1] + 0.066, at[2]]);
  cable(root, [[at[0] - 0.04, at[1] + 0.062, at[2]], [at[0] - 0.085, at[1] + 0.05, at[2] - 0.01], [at[0] - 0.1, at[1] + 0.01, at[2] - 0.03], [at[0] - 0.16, at[1] - 0.005, at[2] - 0.05]], 0.004, m.dark);
  const head = new THREE.Group();
  head.position.set(at[0], at[1] + 0.103, at[2]);
  root.add(head);
  add(head, drum(0.047, 0.05, "y", 56), m.glass);
  // The windows it looks through, so the turning shows.
  for (const s of [-1, 1]) {
    add(head, box(0.006, 0.03, 0.036, 0.002), m.lid, [s * 0.0448, 0, 0]);
    add(head, box(0.003, 0.005, 0.02, 0.001), m.orange, [s * 0.0485, 0, 0]);
  }
  add(root, drum(0.05, 0.016, "y", 56), m.alloy, [at[0], at[1] + 0.135, at[2]]);
  add(root, drum(0.0505, 0.004, "y", 56), m.orange, [at[0], at[1] + 0.0775, at[2]]);
  return head;
}

/** The carbon hoop at the back, with a camera on its bar and a stack light on one corner. */
function buildHoop(root: THREE.Group, m: Finishes) {
  const { x, z, top } = HOOP;
  const carbon = (from: V3, to: V3) => beam(root, from, to, 0.034, 0.034, m.carbon);
  for (const s of [-1, 1]) {
    carbon([x, 0.6, s * z], [x, top, s * z]);
    add(root, box(0.052, 0.17, 0.05, 0.006), m.alloy, [x, 0.6, s * z]);
    add(root, box(0.07, 0.05, 0.062, 0.006), m.alloy, [x + 0.012, 0.52, s * z]);
    // Corner brackets: a cap on the post, and a cheek along each tube.
    add(root, box(0.05, 0.1, 0.052, 0.006), m.alloy, [x, top - 0.025, s * z]);
    add(root, box(0.048, 0.05, 0.1, 0.006), m.alloy, [x, top, s * (z - 0.03)]);
    for (const dy of [-0.055, 0.005]) add(root, drum(0.004, 0.054, "x", 8), m.metal, [x, top + dy, s * z]);
    for (const dy of [-0.05, 0, 0.05]) add(root, drum(0.004, 0.056, "x", 8), m.metal, [x, 0.61 + dy, s * z]);
  }
  carbon([x, top, -z], [x, top, z]);

  // Camera: a small gimballed head on the bracket in the middle of the bar.
  add(root, box(0.05, 0.05, 0.075, 0.006), m.alloy, [x, top, 0]);
  add(root, box(0.11, 0.008, 0.1, 0.004), m.alloy, [x + 0.035, top + 0.029, 0]);
  const pan = new THREE.Group();
  pan.position.set(x + 0.045, top + 0.045, 0);
  root.add(pan);
  add(pan, drum(0.027, 0.024, "y"), m.frame);
  for (const s of [-1, 1]) add(pan, box(0.026, 0.062, 0.007, 0.003), m.frame, [0, 0.038, s * 0.047]);
  const tilt = new THREE.Group();
  tilt.position.y = 0.055;
  pan.add(tilt);
  add(tilt, box(0.082, 0.062, 0.082, 0.012), m.paint);
  add(tilt, box(0.01, 0.05, 0.07, 0.004), m.glass, [0.039, 0, 0]);
  add(tilt, drum(0.022, 0.034, "x"), m.frame, [0.054, 0, 0]);
  add(tilt, new THREE.SphereGeometry(0.0165, 28, 18), m.glass, [0.063, 0, 0]);
  add(tilt, new THREE.TorusGeometry(0.0195, 0.002, 8, 36), m.metal, [0.0715, 0, 0]).rotation.y = Math.PI / 2;
  add(tilt, box(0.06, 0.006, 0.07, 0.003), m.orange, [-0.006, 0.032, 0]);
  cable(root, [[x + 0.02, top + 0.04, 0.02], [x - 0.03, top + 0.05, 0.05], [x - 0.028, top + 0.01, 0.12], [x - 0.024, top - 0.03, z - 0.02]], 0.004, m.dark);

  // Stack light: yellow over red over green.
  const foot: V3 = [x, top + 0.025, -z];
  add(root, drum(0.026, 0.012, "y"), m.alloy, [foot[0], foot[1] + 0.006, foot[2]]);
  add(root, drum(0.011, 0.07, "y"), m.metal, [foot[0], foot[1] + 0.045, foot[2]]);
  add(root, drum(0.031, 0.022, "y"), m.frame, [foot[0], foot[1] + 0.088, foot[2]]);
  const dot = softDot();
  const lights = [0x00b82e, 0xf0140c, 0xffa200].map((hex, i) => {
    const y = foot[1] + 0.124 + i * 0.055;
    const colour = new THREE.Color(hex);
    const lens = new THREE.MeshPhysicalMaterial({ color: colour.clone().multiplyScalar(0.55), emissive: colour, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
    add(root, drum(0.0295, 0.047, "y", 48), lens, [foot[0], y, foot[2]]).castShadow = false;
    add(root, drum(0.031, 0.009, "y", 48), m.frame, [foot[0], y + 0.0275, foot[2]]);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: colour, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(foot[0], y, foot[2]);
    glow.scale.setScalar(0.24);
    root.add(glow);
    return { lens, glow: glow.material };
  });
  add(root, drum(0.031, 0.014, "y"), m.frame, [foot[0], foot[1] + 0.27, foot[2]]);
  return { pan, tilt, lights };
}

/** One of the arm's red drive housings: eight-sided, open-faced, its board showing. */
function housing(parent: THREE.Object3D, size: number, length: number, m: Finishes) {
  add(parent, drum(size, length, "z", 8), m.red).rotation.z = Math.PI / 8;
  for (const s of [-1, 1]) {
    const face = (s * length) / 2;
    add(parent, box(size * 1.16, size * 1.02, 0.008, 0.004), m.dark, [0, 0, face]);
    add(parent, box(size * 0.9, size * 0.26, 0.007, 0.002), m.frame, [0, size * 0.22, face + s * 0.003]);
    add(parent, box(size * 0.36, size * 0.3, 0.01, 0.002), m.metal, [-size * 0.24, -size * 0.2, face + s * 0.002]);
    add(parent, box(size * 0.3, size * 0.2, 0.01, 0.002), m.frame, [size * 0.24, -size * 0.2, face + s * 0.002]);
    add(parent, box(size * 0.7, 0.0035, 0.003, 0.001), m.led, [0, size * 0.03, face + s * 0.006]).castShadow = false;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      add(parent, drum(0.0036, 0.008, "z", 8), m.metal, [Math.cos(a) * size * 0.8, Math.sin(a) * size * 0.8, face]);
    }
  }
}

function buildArm(root: THREE.Group, m: Finishes) {
  const UPPER = 0.4;
  const FORE = 0.35;
  const turret = new THREE.Group();
  turret.position.set(0.24, DECK + 0.028, 0.02);
  root.add(turret);
  add(turret, drum(0.062, 0.014, "y"), m.metal, [0, 0.006, 0]);
  add(turret, drum(0.05, 0.03, "y"), m.alloy, [0, 0.026, 0]);
  add(turret, drum(0.056, 0.01, "y"), m.frame, [0, 0.042, 0]);

  const shoulder = new THREE.Group();
  shoulder.position.y = 0.098;
  turret.add(shoulder);
  // The housing stays level while the arm swings from it.
  const base = new THREE.Group();
  base.position.copy(shoulder.position);
  turret.add(base);
  housing(base, 0.066, 0.1, m);
  pole(shoulder, [0.05, 0, 0], [0.13, 0, 0], 0.043, m.alloy, 0.03);
  add(shoulder, drum(0.032, 0.022, "x"), m.alloy, [0.137, 0, 0]);
  pole(shoulder, [0.12, 0, 0], [UPPER - 0.04, 0, 0], 0.0235, m.carbon);

  const elbow = new THREE.Group();
  elbow.position.x = UPPER;
  shoulder.add(elbow);
  const drive = new THREE.Group();
  drive.position.x = UPPER;
  drive.rotation.z = 0.25;
  shoulder.add(drive);
  housing(drive, 0.06, 0.09, m);

  // The forearm hangs beside the elbow's housing, not from its middle.
  const out = 0.085;
  add(elbow, drum(0.036, 0.05), m.carbon, [0, 0, out - 0.022]);
  add(elbow, drum(0.041, 0.05), m.alloy, [0, 0, out + 0.012]);
  pole(elbow, [0.012, 0, out], [0.09, 0, out], 0.037, m.alloy, 0.029);
  pole(elbow, [-0.034, 0, out], [-0.062, 0, out], 0.024, m.carbon);
  pole(elbow, [0.06, 0, out], [FORE - 0.02, 0, out], 0.0225, m.carbon);

  const wrist = new THREE.Group();
  wrist.position.set(FORE, 0, out);
  elbow.add(wrist);
  add(wrist, drum(0.032, 0.076), m.frame);
  for (const s of [-1, 1]) add(wrist, drum(0.02, 0.008), m.metal, [0, 0, s * 0.039]);
  add(wrist, box(0.05, 0.046, 0.05, 0.008), m.frame, [0.035, 0, 0]);
  const hand = new THREE.Group();
  hand.position.x = 0.062;
  wrist.add(hand);
  add(hand, drum(0.031, 0.05, "x"), m.carbon, [0.018, 0, 0]);
  add(hand, drum(0.035, 0.02, "x"), m.alloy, [0.05, 0, 0]);
  add(hand, box(0.022, 0.12, 0.044, 0.006), m.frame, [0.07, 0, 0]);
  add(hand, box(0.006, 0.108, 0.018, 0.002), m.metal, [0.083, 0, 0]);
  const fingers = [-1, 1].map((s) => {
    const finger = new THREE.Group();
    finger.position.x = 0.086;
    hand.add(finger);
    add(finger, box(0.018, 0.026, 0.04, 0.005), m.alloy, [0.004, 0, 0]);
    beam(finger, [0.01, 0, 0], [0.05, s * 0.011, 0], 0.021, 0.03, m.rubber);
    beam(finger, [0.047, s * 0.011, 0], [0.098, -s * 0.004, 0], 0.015, 0.026, m.rubber);
    return { finger, s };
  });
  return { turret, shoulder, elbow, wrist, hand, fingers };
}

export function buildRover(): Rover {
  const m = finishes();
  const root = new THREE.Group();
  buildBox(root, m);
  buildFrame(root, m);
  const wheels = buildWheels(root, m);
  const hoop = buildHoop(root, m);
  const lidar = buildLidar(root, m);
  const arm = buildArm(root, m);
  weld(root);

  return {
    root,
    headlamps: [],
    tracks: [{ radius: Math.hypot(WHEEL_X, WHEEL_Z), half: 0.1 }],
    setHeading(radians) {
      root.rotation.y = radians;
      // Its wheels don't steer: like the real one it turns by driving its two sides against each other.
      for (const { roll, side } of wheels) roll.rotation.z = (-radians * side * WHEEL_Z) / WHEEL_RADIUS;
    },
    pose(t, look) {
      hoop.pan.rotation.y = Math.sin(t * 0.37) * 0.22 - look.x * 0.7;
      hoop.tilt.rotation.z = -0.1 + Math.sin(t * 0.53 + 1) * 0.05 - look.y * 0.3;
      hoop.lights.forEach(({ lens, glow }, i) => {
        // Each brightens in turn, and none ever goes out.
        const level = 0.45 + 0.55 * Math.max(0, Math.cos(t * 1.1 - (i * Math.PI * 2) / 3)) ** 2;
        lens.emissiveIntensity = 1.25 * level;
        glow.opacity = 0.42 * level;
      });
      lidar.rotation.y = -t * 7;
      arm.turret.rotation.y = -0.18 + Math.sin(t * 0.29) * 0.16;
      const shoulder = 1.2 + Math.sin(t * 0.41) * 0.05;
      const elbow = -2.2 + Math.sin(t * 0.41 + 0.8) * 0.08;
      arm.shoulder.rotation.z = shoulder;
      arm.elbow.rotation.z = elbow;
      arm.wrist.rotation.z = -0.42 + Math.sin(t * 0.5 + 2) * 0.1;
      arm.hand.rotation.x = 0.5 + Math.sin(t * 0.33) * 0.5;
      const apart = 0.024 + Math.max(0, Math.sin(t * 0.6)) * 0.018;
      for (const { finger, s } of arm.fingers) finger.position.y = s * apart;
    },
  };
}
