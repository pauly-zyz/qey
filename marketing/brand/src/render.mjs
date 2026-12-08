/* global document, window */
// Renders the QKEY DEX Screener logo + banner (PNG stills and looping GIFs).
// Usage: node marketing/brand/src/render.mjs [outDir]   (needs Playwright + ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(here, ".."));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(join(here, "brand.html")).href);
await page.evaluate(() => document.fonts.ready);

async function frame(kind, t, size, file) {
  const url = await page.evaluate(([k, tt, sz]) => window.render(k, tt, sz), [kind, t, size]);
  writeFileSync(file, Buffer.from(url.split(",")[1], "base64"));
}

async function gif(kind, size, period, fps, file, colors = 256) {
  const dir = mkdtempSync(join(tmpdir(), `qkey-${kind}-`));
  const n = Math.round(period * fps);
  for (let i = 0; i < n; i++)
    await frame(kind, (i / n) * period, size, join(dir, `f${String(i).padStart(4, "0")}.png`));
  const pal = join(dir, "palette.png");
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(fps),
    "-i",
    join(dir, "f%04d.png"),
    "-vf",
    `palettegen=max_colors=${colors}:stats_mode=full`,
    pal,
  ]);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(fps),
    "-i",
    join(dir, "f%04d.png"),
    "-i",
    pal,
    "-lavfi",
    "paletteuse=dither=sierra2_4a",
    "-loop",
    "0",
    file,
  ]);
  rmSync(dir, { recursive: true, force: true });
}

await frame("logo", 0.55, 1000, join(out, "qkey-logo.png"));
await frame("banner", 2.05, 1500, join(out, "qkey-banner.png"));
await gif("logo", 500, 3, 20, join(out, "qkey-logo.gif"));
await gif("banner", 1500, 6, 15, join(out, "qkey-banner.gif"));
await browser.close();

for (const f of ["qkey-logo.png", "qkey-logo.gif", "qkey-banner.png", "qkey-banner.gif"]) {
  console.log(f, (statSync(join(out, f)).size / 1024 / 1024).toFixed(2), "MB");
}
