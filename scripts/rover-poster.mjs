/**
 * Makes the pictures of the 3D rover's first frame that the sign-in page shows
 * while the real one loads: poster.webp, a smaller one for phones, and a tiny
 * one that goes in the page itself. Run it again after changing anything in
 * src/components/rover that the first frame shows, naming the rover's folder
 * (team, or classic for the backup):
 *
 *   npx -y -p playwright -p esbuild -p sharp node scripts/rover-poster.mjs team
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { buildSync } = require("esbuild");
const sharp = require("sharp");

const which = process.argv[2];
if (which !== "team" && which !== "classic") throw new Error("Say which rover: team or classic");
const root = fileURLToPath(new URL("..", import.meta.url));
const { outputFiles } = buildSync({
  stdin: {
    contents: `export { startRover } from "./src/components/rover/scene"; export { buildRover } from "./src/components/rover/${which}/model"; export { POSTER } from "./src/components/rover/framing";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "rover",
});

/** Pixels to a metre. Sharp enough for a large screen, for the moment it shows. */
const UNIT = 420;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
await page.setContent("<style>*{margin:0;background:transparent}</style><div id=host style='position:relative'></div>");
await page.addScriptTag({ content: outputFiles[0].text });
await page.evaluate(async (unit) => {
  const { POSTER, startRover, buildRover } = window.rover;
  const host = document.getElementById("host");
  host.style.width = `${2 * POSTER.halfWidth * unit}px`;
  host.style.height = `${(POSTER.up + POSTER.down) * unit}px`;
  await new Promise((onReady) => {
    // The middle of the picture is below the rover's, by half the difference.
    startRover(host, { still: true, onReady, build: buildRover, frame: () => ({ unit, drop: ((POSTER.up - POSTER.down) / 2) * unit }) });
  });
}, UNIT);
const png = await page.locator("#host").screenshot({ omitBackground: true, timeout: 120_000 });
await browser.close();
const into = `${root}src/components/rover/${which}`;
const at = (width, quality) => sharp(png).resize({ width }).webp({ quality, alphaQuality: 70, effort: 6 });
for (const [file, width, quality] of [["poster.webp", 1920, 62], ["poster-small.webp", 1080, 60]]) {
  const { size } = await at(width, quality).toFile(`${into}/${file}`);
  console.log(`${file}: ${Math.round(size / 1024)} KB`);
}
const preview = await sharp(png).resize({ width: 220 }).webp({ quality: 50, alphaQuality: 50, effort: 6, smartSubsample: true }).toBuffer();
writeFileSync(
  `${into}/preview.ts`,
  `/** Made by scripts/rover-poster.mjs. */\nexport const ROVER_PREVIEW =\n  "data:image/webp;base64,${preview.toString("base64")}";\n`,
);
console.log(`preview.ts: ${preview.length} bytes`);
