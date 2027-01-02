/**
 * Makes side.webp, the team's rover from the side with nothing behind it, for
 * the Overview's route of milestones. Run it again after changing the model:
 *
 *   npx -y -p playwright -p esbuild -p sharp node scripts/rover-side.mjs
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { buildSync } = require("esbuild");
const sharp = require("sharp");

const root = fileURLToPath(new URL("..", import.meta.url));
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export * as THREE from "three";
      export { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
      export { buildRover } from "./src/components/rover/team/model";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "side",
});

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
await page.setContent("<style>*{margin:0;background:transparent}canvas{display:block}</style>");
await page.addScriptTag({ content: outputFiles[0].text });
await page.evaluate(() => {
  const { THREE, RoomEnvironment, buildRover } = window.side;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true;
  renderer.setSize(1400, 1200);
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  const rover = buildRover();
  rover.setHeading(-0.34);
  rover.pose(0, { x: 0, y: 0 });
  scene.add(rover.root);
  const sun = new THREE.DirectionalLight(0xffd3a6, 4.2);
  sun.position.set(3.2, 3.4, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
  const rim = new THREE.DirectionalLight(0x9db9ff, 2.6);
  rim.position.set(-3.4, 2.2, -2.6);
  scene.add(sun, rim);
  const camera = new THREE.PerspectiveCamera(24, 1400 / 1200, 0.1, 30);
  camera.position.set(0, 0.95, 5.4);
  camera.lookAt(0, 0.6, 0);
  renderer.render(scene, camera);
});
const png = await page.locator("canvas").screenshot({ omitBackground: true, timeout: 120_000 });
await browser.close();
const { size, width, height } = await sharp(await sharp(png).trim().toBuffer())
  .resize({ width: 480 })
  .webp({ quality: 74, alphaQuality: 80, effort: 6 })
  .toFile(`${root}src/components/rover/team/side.webp`);
console.log(`side.webp: ${width} x ${height}, ${Math.round(size / 1024)} KB`);
