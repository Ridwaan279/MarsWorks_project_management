import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
 * What the rovers are built from: the shapes, the finishes, and the MarsWorks
 * monogram. Units are metres, x is forward, y is up, z is to the right.
 */

export interface Rover {
  root: THREE.Group;
  /** Where its headlamps are, if it has any. */
  headlamps: V3[];
  /** The circles its wheels press into the ground, by radius and half width. */
  tracks: { radius: number; half: number }[];
  /** Turn it on the spot to this heading; the wheels follow. */
  setHeading(radians: number): void;
  /** Idle life in the arm and mast. `look` is where the camera head aims, -1 to 1 each way. */
  pose(seconds: number, look: { x: number; y: number }): void;
}

export type V3 = [number, number, number];

export function materials() {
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
export type Materials = ReturnType<typeof materials>;

export function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: V3 = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export const box = (w: number, h: number, d: number, r = 0.008) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

/** A cylinder with its edges taken off, lying along x, y or z. */
export function drum(radius: number, length: number, axis: "x" | "y" | "z" = "z", segments = 40) {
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
export function beam(parent: THREE.Object3D, from: V3, to: V3, height: number, depth: number, material: THREE.Material) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mesh = add(parent, box(a.distanceTo(b), height, depth, Math.min(height, depth) * 0.3), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize());
  return mesh;
}

export function cable(parent: THREE.Object3D, points: V3[], radius: number, material: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  add(parent, new THREE.TubeGeometry(curve, 36, radius, 8), material);
}

export const bare = (g: THREE.BufferGeometry) => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute("uv");
  return flat;
};

/** The MarsWorks monogram, as on the emblem, for the rover's flanks. */
export function monogram(colour: string) {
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

/**
 * Joins the parts that never move against each other into one mesh per
 * material: some two hundred pieces become a few dozen, which is most of the
 * work of drawing them.
 */
export function weld(group: THREE.Object3D) {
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

/** A soft round sprite, for dust and the glow of a lamp. */
export function softDot() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.18, "rgba(255,255,255,.55)");
  g.addColorStop(0.5, "rgba(255,255,255,.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
