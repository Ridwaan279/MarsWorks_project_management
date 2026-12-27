import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { wheelTurn } from "./pivot";

/*
 * The rover, built from code rather than loaded: six wheels on a
 * rocker-bogie, a camera mast, and an arm at the front. Units are metres,
 * x is forward, y is up, and it stands on y = 0.
 */

const WHEEL_RADIUS = 0.165;
const WHEEL_WIDTH = 0.15;
/** Middle of each wheel, one side; the other side mirrors it. */
const WHEEL_X = [0.53, 0, -0.53];
const WHEEL_Z = 0.49;
/** The plane the suspension arms lie in. */
const LINK_Z = 0.33;
const BODY_HALF = 0.21;

export interface Rover {
  root: THREE.Group;
  /** Turn it on the spot to this heading; the wheels follow. */
  setHeading(radians: number): void;
  /** Idle life in the arm and mast. `look` is where the camera head aims, -1 to 1 each way. */
  pose(seconds: number, look: { x: number; y: number }): void;
}

type V3 = [number, number, number];

function materials() {
  const physical = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);
  return {
    paint: physical({ color: 0xe9e6e1, roughness: 0.42, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.22 }),
    orange: physical({ color: 0xf0600c, roughness: 0.34, metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
    frame: physical({ color: 0x2a2c30, roughness: 0.38, metalness: 0.85 }),
    metal: physical({ color: 0xb9bdc3, roughness: 0.26, metalness: 1 }),
    tyre: physical({ color: 0x3a3c40, roughness: 0.52, metalness: 0.75 }),
    dark: physical({ color: 0x101113, roughness: 0.6, metalness: 0.3 }),
    glass: physical({ color: 0x05070c, roughness: 0.06, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.03 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.93, 0.82).multiplyScalar(4) }),
  };
}
type Materials = ReturnType<typeof materials>;

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: V3 = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const box = (w: number, h: number, d: number, r = 0.008) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

/** A cylinder with its edges taken off, lying along x, y or z. */
function drum(radius: number, length: number, axis: "x" | "y" | "z" = "z", segments = 40) {
  const c = Math.min(radius, length) * 0.14;
  const h = length / 2;
  const g = new THREE.LatheGeometry(
    [[0, -h], [radius - c, -h], [radius, -h + c], [radius, h - c], [radius - c, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)),
    segments,
  );
  // Lathes smooth across a corner; flat-shading each band keeps edges crisp.
  const crisp = g.toNonIndexed();
  crisp.computeVertexNormals();
  g.dispose();
  if (axis === "z") crisp.rotateX(Math.PI / 2);
  if (axis === "x") crisp.rotateZ(Math.PI / 2);
  return crisp;
}

/** A rounded beam from one point to another. */
function beam(parent: THREE.Object3D, from: V3, to: V3, height: number, depth: number, material: THREE.Material) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mesh = add(parent, box(a.distanceTo(b), height, depth, Math.min(height, depth) * 0.3), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize());
  return mesh;
}

function cable(parent: THREE.Object3D, points: V3[], radius: number, material: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  add(parent, new THREE.TubeGeometry(curve, 36, radius, 8), material);
}

/** A joint: a dark drum with an orange ring and a bright bolt on each face. */
function joint(parent: THREE.Object3D, at: V3, radius: number, length: number, m: Materials) {
  add(parent, drum(radius, length), m.frame, at);
  for (const side of [-1, 1]) {
    add(parent, new THREE.TorusGeometry(radius * 0.72, radius * 0.1, 10, 36), m.orange, [at[0], at[1], at[2] + (side * length) / 2]);
    add(parent, drum(radius * 0.34, 0.012), m.metal, [at[0], at[1], at[2] + side * (length / 2 + 0.003)]);
  }
}

const bare = (g: THREE.BufferGeometry) => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute("uv");
  return flat;
};

/** One wheel's parts, shared by all six: a crowned skin with raised treads,
 *  sprung spokes like the ones on the real Mars rovers, and a hub. */
function wheelParts() {
  const R = WHEEL_RADIUS;
  const w = WHEEL_WIDTH / 2;
  const skin = new THREE.LatheGeometry(
    [[R - 0.02, -w], [R - 0.008, -w], [R - 0.004, -w * 0.8], [R - 0.001, 0], [R - 0.004, w * 0.8], [R - 0.008, w], [R - 0.02, w], [R - 0.016, 0], [R - 0.02, -w]].map(
      ([x, y]) => new THREE.Vector2(x, y),
    ),
    96,
  );
  skin.rotateX(Math.PI / 2);
  const treads: THREE.BufferGeometry[] = [bare(skin)];
  const COUNT = 28;
  for (let i = 0; i < COUNT; i++) {
    for (const side of [-1, 1]) {
      const bar = new THREE.BoxGeometry(0.009, 0.013, w * 1.02);
      bar.rotateY(side * 0.34);
      bar.translate(side * 0, R + 0.0005, (side * w) / 2);
      bar.rotateZ((i / COUNT) * Math.PI * 2);
      treads.push(bare(bar));
    }
  }

  const spokes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    // Bowed, so each reads as a spring rather than a stick.
    const curve = new THREE.QuadraticBezierCurve(new THREE.Vector2(0.03, 0), new THREE.Vector2(R * 0.62, R * 0.44), new THREE.Vector2(R - 0.014, 0.012));
    const line = curve.getPoints(14);
    const outline = new THREE.Shape();
    const edge = (sign: number) =>
      line.map((p, k) => {
        const t = curve.getTangent(k / (line.length - 1));
        const half = 0.0058 - 0.002 * Math.sin((k / (line.length - 1)) * Math.PI);
        return new THREE.Vector2(p.x - sign * t.y * half, p.y + sign * t.x * half);
      });
    outline.setFromPoints([...edge(1), ...edge(-1).reverse()]);
    const g = new THREE.ExtrudeGeometry(outline, { depth: 0.072, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1 });
    g.translate(0, 0, -0.012);
    g.rotateZ((i / 8) * Math.PI * 2);
    spokes.push(bare(g));
  }

  const rims = [-1, 1].map((side) => {
    const g = new THREE.TorusGeometry(R - 0.016, 0.0045, 8, 80);
    g.translate(0, 0, side * (w - 0.002));
    return bare(g);
  });
  const hub = drum(0.042, 0.1);
  const cap = drum(0.026, 0.118);
  const bolts = Array.from({ length: 6 }, (_, i) => {
    const g = drum(0.0045, 0.108, "z", 10);
    g.translate(Math.cos((i * Math.PI) / 3) * 0.034, Math.sin((i * Math.PI) / 3) * 0.034, 0);
    return bare(g);
  });
  return {
    tyre: mergeGeometries(treads)!,
    metal: mergeGeometries([...spokes, ...rims, ...bolts])!,
    hub: bare(hub),
    cap: bare(cap),
  };
}

/** The MarsWorks monogram, as on the emblem, for the rover's flanks. */
function monogram(colour: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext("2d")!;
  c.translate(512 - 226 * 2.05, 256 - 256 * 2.05);
  c.scale(2.05, 2.05);
  c.strokeStyle = colour;
  c.lineWidth = 24;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.stroke(new Path2D("M65 335V177L161 272 257 178M193 335 285 241 382 335V178"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Solar cells: dark blue-black tiles with fine silver lines. */
function solarCells() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 640;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#7d8590";
  c.fillRect(0, 0, 1024, 640);
  const columns = 8;
  const rows = 5;
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      c.fillStyle = (i + j) % 2 ? "#0b1230" : "#0d1638";
      c.beginPath();
      c.roundRect(i * 128 + 3, j * 128 + 3, 122, 122, 14);
      c.fill();
      c.fillStyle = "rgba(170,185,210,.35)";
      for (let k = 1; k < 4; k++) c.fillRect(i * 128 + k * 32, j * 128 + 3, 1.5, 122);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function buildBody(root: THREE.Group, m: Materials) {
  // Extruded from its side view: a raked nose and tail, and a flat deck.
  const side = new THREE.Shape(
    ([[-0.4, 0.47], [-0.45, 0.53], [-0.43, 0.63], [-0.36, 0.665], [0.24, 0.665], [0.43, 0.585], [0.45, 0.53], [0.4, 0.47]] as const).map(
      ([x, y]) => new THREE.Vector2(x, y),
    ),
  );
  const width = BODY_HALF * 2;
  const shell = new THREE.ExtrudeGeometry(side, { depth: width - 0.03, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 4 });
  shell.translate(0, 0, -(width - 0.03) / 2);
  add(root, shell, m.paint);
  add(root, box(0.74, 0.05, 0.34, 0.012), m.dark, [0, 0.445, 0]);

  const badge = new THREE.MeshPhysicalMaterial({ map: monogram("#f4f1ec"), transparent: true, roughness: 0.4, clearcoat: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const s of [-1, 1]) {
    // A dark equipment panel along each flank, its monogram, and an orange line.
    add(root, box(0.5, 0.112, 0.01, 0.005), m.frame, [-0.09, 0.572, s * (BODY_HALF + 0.002)]);
    const mark = add(root, new THREE.PlaneGeometry(0.17, 0.085), badge, [-0.21, 0.572, s * (BODY_HALF + 0.0085)]);
    mark.castShadow = false;
    if (s < 0) mark.rotation.y = Math.PI;
    for (let i = 0; i < 5; i++) add(root, box(0.007, 0.066, 0.008, 0.003), m.dark, [0.03 + i * 0.021, 0.572, s * (BODY_HALF + 0.008)]);
    add(root, box(0.62, 0.012, 0.008, 0.004), m.orange, [-0.06, 0.497, s * (BODY_HALF + 0.002)]);
    for (const x of [-0.325, 0.145]) for (const y of [0.53, 0.614]) add(root, drum(0.005, 0.014, "z", 12), m.metal, [x, y, s * (BODY_HALF + 0.004)]);
  }

  // Deck: solar array on a slim tray, with a grab rail either side.
  add(root, box(0.44, 0.016, 0.35, 0.006), m.frame, [-0.115, 0.69, 0]);
  const cells = new THREE.MeshPhysicalMaterial({ map: solarCells(), roughness: 0.22, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
  const array = add(root, new THREE.PlaneGeometry(0.42, 0.33), cells, [-0.115, 0.6985, 0]);
  array.rotation.x = -Math.PI / 2;

  // Nose: two headlamps in a dark visor.
  const nose = new THREE.Group();
  nose.position.set(0.355, 0.63, 0);
  nose.rotation.z = -0.4;
  root.add(nose);
  add(nose, box(0.13, 0.012, 0.33, 0.005), m.glass, [0, 0.01, 0]);
  add(root, box(0.03, 0.062, 0.36, 0.01), m.dark, [0.452, 0.53, 0]);
  for (const s of [-1, 1]) {
    add(root, drum(0.024, 0.03, "x"), m.frame, [0.468, 0.53, s * 0.135]);
    const lamp = add(root, drum(0.0165, 0.006, "x"), m.lamp, [0.4845, 0.53, s * 0.135]);
    lamp.castShadow = false;
  }

  // Tail: radiator fins and a whip aerial.
  for (let i = 0; i < 9; i++) add(root, box(0.03, 0.085, 0.006, 0.002), m.frame, [-0.462, 0.555, -0.14 + i * 0.035]);
  add(root, drum(0.017, 0.05, "y"), m.frame, [-0.385, 0.695, 0.15]);
  const whip = add(root, new THREE.CylinderGeometry(0.0016, 0.0045, 0.62, 10), m.dark, [-0.4, 1.02, 0.15]);
  whip.rotation.z = 0.05;
  add(root, new THREE.SphereGeometry(0.008, 16, 12), m.orange, [-0.4155, 1.33, 0.15]);
  // Flat high-gain antenna on a gimbal.
  add(root, drum(0.018, 0.09, "y"), m.frame, [-0.385, 0.71, -0.13]);
  const dish = add(root, box(0.15, 0.013, 0.15, 0.006), m.paint, [-0.385, 0.785, -0.13]);
  dish.rotation.set(0.42, 0.3, 0.38);
  add(dish, box(0.128, 0.004, 0.128, 0.002), m.orange, [0, 0.0075, 0]);
}

function buildSuspension(root: THREE.Group, m: Materials) {
  const parts = wheelParts();
  const wheels: { steer: THREE.Group; roll: THREE.Group; x: number; z: number }[] = [];
  for (const s of [-1, 1]) {
    const z = s * LINK_Z;
    const pivot: V3 = [0.09, 0.5, z];
    const bogie: V3 = [-0.25, 0.4, z];
    // Rocker: up over the body's pivot, forward to the front wheel, back to the bogie.
    beam(root, pivot, [0.37, 0.485, z], 0.05, 0.034, m.frame);
    beam(root, [0.37, 0.485, z], [0.53, 0.415, z], 0.044, 0.034, m.frame);
    beam(root, pivot, bogie, 0.05, 0.034, m.frame);
    // Bogie: down to the middle wheel, back to the rear one.
    beam(root, bogie, [0, WHEEL_RADIUS + 0.01, z], 0.042, 0.03, m.frame);
    beam(root, bogie, [-0.53, 0.415, z], 0.042, 0.03, m.frame);
    add(root, drum(0.026, 0.15), m.metal, [pivot[0], pivot[1], s * 0.265]);
    joint(root, pivot, 0.048, 0.056, m);
    joint(root, bogie, 0.036, 0.052, m);
    cable(root, [[0.16, 0.52, s * 0.22], [0.24, 0.53, s * 0.3], [0.38, 0.52, z], [0.5, 0.455, s * 0.4]], 0.006, m.dark);

    for (const x of WHEEL_X) {
      const steer = new THREE.Group();
      steer.position.set(x, 0, s * WHEEL_Z);
      root.add(steer);
      if (x !== 0) {
        beam(root, [x, 0.415, z - s * 0.012], [x, 0.415, s * WHEEL_Z], 0.036, 0.042, m.frame);
        // Steering motor above the wheel, and the fork that holds it.
        add(steer, drum(0.034, 0.1, "y"), m.paint, [0, 0.43, 0]);
        add(steer, drum(0.0355, 0.014, "y"), m.orange, [0, 0.452, 0]);
        add(steer, drum(0.022, 0.03, "y"), m.metal, [0, 0.49, 0]);
        beam(steer, [0, 0.372, 0.01 * s], [0, 0.372, -s * 0.108], 0.026, 0.05, m.frame);
        beam(steer, [0, 0.38, -s * 0.104], [0, WHEEL_RADIUS - 0.02, -s * 0.104], 0.05, 0.02, m.frame);
      } else {
        beam(steer, [0, WHEEL_RADIUS, -s * 0.165], [0, WHEEL_RADIUS, -s * 0.05], 0.05, 0.05, m.frame);
      }
      add(steer, drum(0.038, 0.05), m.frame, [0, WHEEL_RADIUS, -s * 0.098]);
      const roll = new THREE.Group();
      roll.position.y = WHEEL_RADIUS;
      steer.add(roll);
      add(roll, parts.tyre, m.tyre);
      add(roll, parts.metal, m.metal);
      add(roll, parts.hub, m.frame);
      add(roll, parts.cap, m.orange);
      wheels.push({ steer, roll, x, z: s * WHEEL_Z });
    }
  }
  return wheels;
}

function buildMast(root: THREE.Group, m: Materials) {
  const base: V3 = [0.2, 0.67, -0.12];
  add(root, drum(0.042, 0.036, "y"), m.frame, [base[0], base[1] + 0.012, base[2]]);
  add(root, drum(0.018, 0.4, "y"), m.frame, [base[0], base[1] + 0.22, base[2]]);
  for (const y of [0.1, 0.39]) add(root, drum(0.024, 0.024, "y"), m.metal, [base[0], base[1] + y, base[2]]);
  add(root, drum(0.0205, 0.012, "y"), m.orange, [base[0], base[1] + 0.35, base[2]]);
  cable(root, [[0.12, 0.69, -0.13], [0.155, 0.76, -0.15], [0.178, 0.9, -0.13], [0.18, 1.05, -0.122]], 0.0045, m.dark);

  const pan = new THREE.Group();
  pan.position.set(base[0], base[1] + 0.43, base[2]);
  root.add(pan);
  add(pan, drum(0.028, 0.034, "y"), m.frame, [0, 0, 0]);
  for (const s of [-1, 1]) add(pan, box(0.036, 0.075, 0.012, 0.005), m.frame, [0, 0.045, s * 0.052]);
  const tilt = new THREE.Group();
  tilt.position.y = 0.075;
  pan.add(tilt);
  add(tilt, box(0.105, 0.088, 0.225, 0.02), m.paint);
  add(tilt, box(0.02, 0.07, 0.205, 0.008), m.glass, [0.049, 0, 0]);
  for (const s of [-1, 1]) {
    add(tilt, drum(0.026, 0.028, "x"), m.frame, [0.064, 0.002, s * 0.06]);
    add(tilt, new THREE.SphereGeometry(0.0195, 28, 18), m.glass, [0.069, 0.002, s * 0.06]);
    add(tilt, new THREE.TorusGeometry(0.0225, 0.0022, 8, 36), m.metal, [0.0785, 0.002, s * 0.06]).rotation.y = Math.PI / 2;
  }
  add(tilt, drum(0.009, 0.01, "x"), m.lamp, [0.06, 0.004, 0]).castShadow = false;
  add(tilt, box(0.08, 0.008, 0.2, 0.004), m.orange, [-0.008, 0.045, 0]);
  return { pan, tilt };
}

function buildArm(root: THREE.Group, m: Materials) {
  const turret = new THREE.Group();
  turret.position.set(0.36, 0.665, 0.1);
  root.add(turret);
  add(turret, drum(0.05, 0.05, "y"), m.frame);
  add(turret, drum(0.0515, 0.012, "y"), m.orange, [0, 0.008, 0]);

  const link = (parent: THREE.Object3D, at: V3, length: number, thick: number) => {
    const group = new THREE.Group();
    group.position.set(...at);
    parent.add(group);
    joint(group, [0, 0, 0], thick * 0.86, thick * 1.7, m);
    // Two thin side plates and a white cover: a boxed arm, not a pole.
    for (const s of [-1, 1]) beam(group, [0, 0, s * thick * 0.52], [length, 0, s * thick * 0.52], thick * 0.86, 0.008, m.frame);
    beam(group, [thick * 1.1, 0, 0], [length - thick * 1.1, 0, 0], thick * 0.98, thick * 0.8, m.paint);
    return group;
  };
  const shoulder = link(turret, [0, 0.062, 0], 0.32, 0.05);
  const elbow = link(shoulder, [0.32, 0, 0], 0.28, 0.042);
  const wrist = new THREE.Group();
  wrist.position.x = 0.28;
  elbow.add(wrist);
  joint(wrist, [0, 0, 0], 0.032, 0.066, m);
  add(wrist, drum(0.026, 0.07, "x"), m.metal, [0.05, 0, 0]);
  const hand = new THREE.Group();
  hand.position.x = 0.09;
  wrist.add(hand);
  add(hand, box(0.03, 0.062, 0.05, 0.008), m.frame);
  const fingers = [-1, 1].map((s) => {
    const finger = new THREE.Group();
    finger.position.set(0.012, s * 0.02, 0);
    hand.add(finger);
    beam(finger, [0, 0, 0], [0.045, s * 0.018, 0], 0.013, 0.028, m.metal);
    beam(finger, [0.045, s * 0.018, 0], [0.098, 0, 0], 0.012, 0.026, m.orange);
    return { finger, s };
  });
  return { turret, shoulder, elbow, wrist, hand, fingers };
}

/**
 * Joins the parts that never move against each other into one mesh per
 * material: some two hundred pieces become a few dozen, which is most of the
 * work of drawing them.
 */
function weld(group: THREE.Object3D) {
  const batches = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of [...group.children]) {
    if (child instanceof THREE.Mesh && child.children.length === 0 && !child.material.map && child.castShadow) {
      batches.set(child.material, [...(batches.get(child.material) ?? []), child]);
    } else weld(child);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh) => {
      mesh.updateMatrix();
      group.remove(mesh);
      const part = bare(mesh.geometry.clone()).applyMatrix4(mesh.matrix);
      mesh.geometry.dispose();
      return part;
    });
    add(group, mergeGeometries(parts)!, material);
    parts.forEach((part) => part.dispose());
  }
}

export function buildRover(): Rover {
  const m = materials();
  const root = new THREE.Group();
  buildBody(root, m);
  const wheels = buildSuspension(root, m);
  const mast = buildMast(root, m);
  const arm = buildArm(root, m);
  weld(root);
  const turns = wheels.map((w) => wheelTurn(w.x, w.z));
  wheels.forEach((w, i) => (w.steer.rotation.y = turns[i].steer));

  return {
    root,
    setHeading(radians) {
      root.rotation.y = radians;
      // Rolling forward turns a wheel clockwise about its axle, seen from the right.
      wheels.forEach((w, i) => (w.roll.rotation.z = (-radians * turns[i].rollPerRadian) / WHEEL_RADIUS));
    },
    pose(t, look) {
      mast.pan.rotation.y = Math.sin(t * 0.37) * 0.22 - look.x * 0.7;
      mast.tilt.rotation.z = -0.08 + Math.sin(t * 0.53 + 1) * 0.05 - look.y * 0.3;
      arm.turret.rotation.y = Math.sin(t * 0.29) * 0.16;
      arm.shoulder.rotation.z = 1.02 + Math.sin(t * 0.41) * 0.06;
      arm.elbow.rotation.z = -1.42 + Math.sin(t * 0.41 + 0.8) * 0.09;
      arm.wrist.rotation.z = -0.32 + Math.sin(t * 0.5 + 2) * 0.12;
      arm.hand.rotation.x = Math.sin(t * 0.33) * 0.5;
      const grip = 0.1 + Math.max(0, Math.sin(t * 0.6)) * 0.22;
      for (const { finger, s } of arm.fingers) finger.rotation.z = s * grip;
    },
  };
}
