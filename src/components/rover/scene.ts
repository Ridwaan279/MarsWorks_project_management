import * as THREE from "three";
import { frameIn, type Frame } from "./framing";
import { buildRover } from "./model";

/** The mean and spread of the three circles the wheels run along. */
const TRACKS = [
  { radius: 0.49, half: 0.075 },
  { radius: Math.hypot(0.53, 0.49), half: 0.1 },
];
const GROUND_RADIUS = 3.4;
/** Radians a second: a full turn in about half a minute. */
const TURN_SPEED = 0.2;
/** How far the camera stands from the rover, once it has moved in. */
const DISTANCE = 5;
/** How much further back it starts. */
const OPENING = 1.1;

/** Repeatable noise, so the ground is the same ground on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return (
    (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v
  );
}
const ridges = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.3 + 7, y * 2.3) * 0.28 + noise(x * 5.1, y * 5.1 + 3) * 0.17;

/** How deep the wheels have pressed the ground at a point, 0 to 1. */
function pressed(r: number) {
  let depth = 0;
  for (const t of TRACKS) depth = Math.max(depth, 1 - THREE.MathUtils.smoothstep(Math.abs(r - t.radius), t.half * 0.82, t.half * 1.15));
  return depth;
}

/** Grit, as a repeating height map: what makes dust look like dust up close. */
function grit() {
  const size = 512;
  const next = random(3);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#777";
  c.fillRect(0, 0, size, size);
  for (let i = 0; i < 26000; i++) {
    const r = 0.5 + next() ** 5 * 5;
    const tone = Math.floor(70 + next() * 150);
    const x = next() * size;
    const y = next() * size;
    c.fillStyle = `rgba(${tone},${tone},${tone},${0.25 + next() * 0.4})`;
    // Drawn again across each edge, so the tiles join up.
    for (const dx of x < 6 ? [0, size] : x > size - 6 ? [0, -size] : [0]) {
      for (const dy of y < 6 ? [0, size] : y > size - 6 ? [0, -size] : [0]) {
        c.beginPath();
        c.arc(x + dx, y + dy, r, 0, 7);
        c.fill();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/**
 * A patch of Mars: rolling dust with the wheels' own circles pressed into it,
 * tread marks and all, thinning to nothing at the edge so it needs no horizon.
 */
function buildGround() {
  const around = 720;
  const rings = 150;
  const positions: number[] = [];
  const colours: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const light = new THREE.Color(0x8c4a2b);
  const dark = new THREE.Color(0x3d1c10);
  const colour = new THREE.Color();
  for (let i = 0; i <= rings; i++) {
    // Closer rings near the rover, where the tracks need the detail.
    const f = i / rings;
    const r = f < 0.62 ? (f / 0.62) * 1.05 : 1.05 + ((f - 0.62) / 0.38) ** 1.6 * (GROUND_RADIUS - 1.05);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const track = pressed(r);
      const tread = Math.max(0, Math.sin(a * 120 + r * 26)) ** 3 * track;
      const roll = (ridges(x * 1.7 + 20, z * 1.7 + 20) - 0.5) * 0.13 * THREE.MathUtils.smoothstep(r, 0.75, 2);
      const grain = (ridges(x * 13, z * 13) - 0.5) * 0.017 * (1 - track * 0.85);
      positions.push(x, roll + grain - track * 0.008 + tread * 0.006, z);
      uvs.push(x * 1.1, z * 1.1);
      const tone = THREE.MathUtils.clamp(ridges(x * 3 + 5, z * 3) * 1.25 - 0.12 - track * 0.22 + tread * 0.12, 0, 1);
      colour.copy(dark).lerp(light, tone);
      const edge = 1 - THREE.MathUtils.smoothstep(r + (ridges(x * 2, z * 2 + 9) - 0.5) * 0.9, 1.35, GROUND_RADIUS * 0.94);
      colours.push(colour.r, colour.g, colour.b, i === rings ? 0 : edge);
    }
  }
  const row = around + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * row + j;
      index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 1, bumpMap: grit(), bumpScale: 2.2, envMapIntensity: 0.35 }));
  ground.receiveShadow = true;
  return ground;
}

function buildRocks() {
  const next = random(11);
  const shape = new THREE.IcosahedronGeometry(1, 2);
  const p = shape.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(0.7 + ridges(v.x * 1.4 + 9, v.y * 1.4 + v.z * 2) * 0.6);
    p.setXYZ(i, v.x, v.y * 0.66, v.z);
  }
  shape.computeVertexNormals();
  const COUNT = 74;
  const rocks = new THREE.InstancedMesh(shape, new THREE.MeshStandardMaterial({ color: 0x6b3822, roughness: 0.95, flatShading: true }), COUNT);
  const place = new THREE.Object3D();
  for (let i = 0; i < COUNT; i++) {
    // Clear of the wheels and of the arm's reach.
    const r = 1.0 + next() ** 1.4 * 1.15;
    const a = next() * Math.PI * 2;
    const size = 0.008 + next() ** 4 * 0.075;
    place.position.set(Math.cos(a) * r, size * 0.2, Math.sin(a) * r);
    place.rotation.set(next() * 0.6, next() * 6.3, next() * 0.6);
    place.scale.setScalar(size);
    place.updateMatrix();
    rocks.setMatrixAt(i, place.matrix);
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  return rocks;
}

/** A soft round sprite, for dust and the glow of a lamp. */
function softDot() {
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

/** The studio the metal and glass reflect: dark, with one big warm soft
 *  light overhead and a cool strip behind. */
function reflections(renderer: THREE.WebGLRenderer) {
  const studio = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0c0d11, side: THREE.BackSide }));
  studio.add(room);
  const panel = (w: number, h: number, colour: number, power: number, at: [number, number, number]) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
  };
  panel(7, 3.4, 0xfff0e0, 5, [-3, 6.5, 3]);
  panel(1.2, 6, 0xffc79a, 6, [-7, 1.5, 2]);
  panel(1, 7, 0x9fc0ff, 7, [6.5, 2, -4]);
  panel(9, 0.5, 0xffffff, 5, [0, 2.6, -8]);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0x3a1a0d }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.5;
  studio.add(ground);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(studio, 0.025).texture;
  generator.dispose();
  studio.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  return texture;
}

/** The light a headlamp throws through the dust. */
function lampBeam() {
  const geometry = new THREE.CylinderGeometry(0.02, 0.3, 1.25, 40, 1, true);
  geometry.translate(0, -0.625, 0);
  geometry.rotateZ(Math.PI / 2);
  return new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying float d; varying float rim;
        void main() {
          d = position.x / 1.25;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          rim = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz)));
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `varying float d; varying float rim;
        void main() {
          float a = pow(1.0 - d, 2.2) * pow(rim, 1.8) * 0.17;
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.68) * a, a);
        }`,
    }),
  );
}

/**
 * Draws the turning rover into `host`, and returns a function that stops it
 * and frees everything. `onReady` runs once the first frame is on screen.
 *
 * That first frame is also the picture in rover-poster.webp, which the page
 * shows while this loads. Change anything it shows (the rover, the ground, the
 * light, the opening pose) and the picture has to be made again: see
 * scripts/rover-poster.mjs.
 */
export function startRover(
  host: HTMLElement,
  { still, onReady, frame: frameFor = frameIn }: { still: boolean; onReady: () => void; frame?: (w: number, h: number) => Frame },
): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y;cursor:grab";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.environment = reflections(renderer);
  scene.environmentIntensity = 0.55;

  const rover = buildRover();
  scene.add(rover.root, buildGround(), buildRocks());

  // A low sun from the left, and a cool light behind to lift the outline.
  const sun = new THREE.DirectionalLight(0xffd3a6, 4.4);
  sun.position.set(-3.9, 2.7, 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.008;
  Object.assign(sun.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 1, far: 10 });
  const rim = new THREE.DirectionalLight(0x9db9ff, 3.2);
  rim.position.set(3.4, 2.2, -3.6);
  scene.add(sun, rim, new THREE.HemisphereLight(0x8a93a8, 0x5a2a18, 0.3));

  const dot = softDot();
  for (const side of [-1, 1]) {
    const beam = lampBeam();
    beam.position.set(0.49, 0.53, side * 0.135);
    beam.rotation.z = -0.24;
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color: 0xffdcb0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    glow.position.set(0.5, 0.53, side * 0.135);
    glow.scale.setScalar(0.17);
    rover.root.add(beam, glow);
  }
  const headlight = new THREE.SpotLight(0xffe2bd, 14, 3, 0.5, 0.75, 1.6);
  headlight.position.set(0.5, 0.53, 0);
  headlight.target.position.set(1.7, 0, 0);
  rover.root.add(headlight, headlight.target);

  const next = random(5);
  const DUST = 150;
  const motes = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) motes.set([(next() - 0.5) * 4.4, next() * 2, (next() - 0.5) * 3], i * 3);
  const dust = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(motes, 3)),
    new THREE.PointsMaterial({ map: dot, color: 0xffb98a, size: 0.026, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  scene.add(dust);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const aim = new THREE.Vector3(0, 0.62, 0);
  function fit() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    // The camera never moves to suit the shape of the page; it only sees more
    // or less around the same view. That is what lets a flat picture stand in
    // for it exactly, at any size.
    const { unit, drop } = frameFor(w, h);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / unit / (DISTANCE * OPENING)));
    camera.aspect = w / h;
    camera.setViewOffset(w, h, 0, -drop, w, h);
  }

  // Opens on its face, turned into the sun.
  let heading = 3.7;
  // Starts from rest, so it takes over from the picture without a jolt.
  let spin = 0;
  let dragging = false;
  let lastX = 0;
  const look = { x: 0, y: 0 };
  const lookTo = { x: 0, y: 0 };
  let time = 0;

  function draw(dt: number) {
    time += dt;
    if (!dragging) {
      // Let go mid-spin and it settles back to its own pace.
      spin += ((still ? 0 : TURN_SPEED) - spin) * Math.min(1, dt * 1.4);
      heading += spin * dt;
    }
    const ease = Math.min(1, dt * 3);
    look.x += (lookTo.x - look.x) * ease;
    look.y += (lookTo.y - look.y) * ease;
    rover.setHeading(heading);
    rover.pose(time, look);
    // Opens a little further back and higher, and moves in.
    const arrive = still ? 0 : THREE.MathUtils.smootherstep(time, 0, 4.5);
    const far = DISTANCE * (OPENING - (OPENING - 1) * arrive);
    const lift = 0.17 + (1 - arrive) * 0.14 - look.y * 0.02;
    camera.position.set(aim.x + look.x * 0.16, aim.y + far * Math.sin(lift), far * Math.cos(lift));
    camera.lookAt(aim);
    dust.rotation.y = time * 0.012;
    dust.position.y = Math.sin(time * 0.16) * 0.05;
    renderer.render(scene, camera);
  }

  let frame = 0;
  let last = 0;
  let slow = 0;
  let visible = true;
  let ready = false;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const gap = last ? now - last : 16;
    last = now;
    draw(Math.min(gap, 60) / 1000);
    // A machine that can't keep up gets fewer pixels rather than fewer frames.
    slow = gap > 30 && gap < 500 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 24 && ratio > 0.75) {
      ratio = Math.max(0.75, ratio * 0.75);
      renderer.setPixelRatio(ratio);
      fit();
      slow = 0;
    }
  }
  function run() {
    const want = ready && visible && !document.hidden && !still;
    if (want && !frame) {
      last = 0;
      frame = requestAnimationFrame(tick);
    } else if (!want && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  const stop = new AbortController();
  const on = { signal: stop.signal };
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    spin = 0;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  }, on);
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const turn = (e.clientX - lastX) * 0.009;
    lastX = e.clientX;
    heading += turn;
    spin = THREE.MathUtils.clamp(spin * 0.7 + turn * 14, -4, 4);
    if (still) draw(0);
  }, on);
  const release = () => {
    dragging = false;
    canvas.style.cursor = "grab";
  };
  canvas.addEventListener("pointerup", release, on);
  canvas.addEventListener("pointercancel", release, on);
  // Its camera head follows the pointer around the page.
  if (!still) {
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      lookTo.x = (e.clientX / window.innerWidth) * 2 - 1;
      lookTo.y = (e.clientY / window.innerHeight) * 2 - 1;
    }, on);
  }
  document.addEventListener("visibilitychange", run, on);
  const resized = new ResizeObserver(() => {
    fit();
    if (ready && !frame) draw(0);
  });
  resized.observe(host);
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  seen.observe(host);

  fit();
  // Shaders are built in the background, so the page stays responsive.
  const begin = () => {
    if (stop.signal.aborted) return;
    ready = true;
    draw(0);
    onReady();
    run();
  };
  renderer.compileAsync(scene, camera).then(begin, begin);

  return () => {
    stop.abort();
    resized.disconnect();
    seen.disconnect();
    cancelAnimationFrame(frame);
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        for (const m of [o.material].flat() as (THREE.Material & { map?: THREE.Texture | null; bumpMap?: THREE.Texture | null })[]) {
          m.map?.dispose();
          m.bumpMap?.dispose();
          m.dispose();
        }
      }
    });
    scene.environment?.dispose();
    renderer.dispose();
    canvas.remove();
  };
}
