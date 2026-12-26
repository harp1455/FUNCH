// Draws the Android app icon and the start screen's picture from the layer files in tools/icon/src
// (tools/icon/outputs.mjs LAYERS: background, foreground and monochrome, the three layers of an
// adaptive icon; each 1024 x 1024, an SVG or a PNG or WebP picture) and writes them as PNG under
// android/app/src/main/res, one per screen density. The start screen shows the icon (background
// and foreground) in a circle (design 2026-12-26 §3.2; how to change the icon:
// docs/handoff/10-app-icon.md).
//
//   npm run icon                       # every picture in tools/icon/outputs.mjs, 30 files
//   npm run icon -- --out .scratch/icon   # somewhere else, to look before replacing the real ones
//
// Options: --out <folder> (default android/app/src/main/res), --browser <exe> (else the one the
// e2e checks use: PAGE_SHOT_BROWSER, what .claude/scripts/page-shot.sh finds, or Playwright's own
// Chromium).
//
// The browser draws the layers at each size, so there is no image library to install. CI has no
// browser step: run this by hand after changing a layer and commit the PNGs it writes.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { ALPHA_LAYERS, DENSITIES, ICON_OUTPUTS, LAYERS, outputPath, pixels } from './outputs.mjs';
import { layerProblem, layerType } from './layerFile.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const out = resolve(ROOT, opt('out', 'android/app/src/main/res'));

/** A launcher shows this much of a layer's side, from its middle (72 of 108 dp). */
const SHOWN = 2 / 3;
/** The corner of the 'rounded' cut, as a share of the side. */
const ROUNDED = 1 / 6;

/** The layer files as addresses a page can draw (a file:// picture would also do; this needs no folder access). */
const layers = Object.fromEntries(Object.entries(LAYERS).map(([name, file]) => {
  const bytes = readFileSync(resolve(HERE, 'src', file));
  const problem = layerProblem(file, bytes, { alpha: ALPHA_LAYERS.includes(name) });
  if (problem) throw new Error(problem);
  return [name, `data:${layerType(file)};base64,${bytes.toString('base64')}`];
}));

/** The browser playwright.config.ts would take; undefined: Playwright's own. */
function findBrowser() {
  const script = '.claude/scripts/page-shot.sh';
  if (process.env.PAGE_SHOT_BROWSER || process.platform === 'win32' || !existsSync(resolve(ROOT, script))) return process.env.PAGE_SHOT_BROWSER || undefined;
  const r = spawnSync('bash', [script, '--which'], { cwd: ROOT, encoding: 'utf8' });
  return (r.status === 0 && r.stdout.trim()) || undefined;
}

/** The page that shows `output` at `size` px: its layers stacked, whole or cut to the middle two thirds. */
function pageOf(output, size) {
  const whole = output.view === 'layer';
  const side = whole ? size : size / SHOWN, at = whole ? 0 : -(side - size) / 2;
  const corner = output.shape === 'circle' ? '50%' : output.shape === 'rounded' ? `${size * ROUNDED}px` : '0';
  const imgs = output.layers.map(l => `<img src="${layers[l]}" style="left:${at}px;top:${at}px;width:${side}px;height:${side}px">`).join('');
  return `<!doctype html><style>html,body{margin:0;background:transparent}`
    + `#out{position:relative;overflow:hidden;width:${size}px;height:${size}px;border-radius:${corner}}`
    + `#out img{position:absolute;display:block}</style><div id="out">${imgs}</div>`;
}

console.log(`into ${out}`);
const largest = Math.max(...ICON_OUTPUTS.flatMap(o => DENSITIES.map(d => pixels(o, d))));
const browser = await chromium.launch({ executablePath: opt('browser', findBrowser()) });
try {
  const context = await browser.newContext({ viewport: { width: largest, height: largest }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  for (const output of ICON_OUTPUTS) {
    for (const density of DENSITIES) {
      const size = pixels(output, density), file = resolve(out, outputPath(output, density));
      await page.setContent(pageOf(output, size));
      await page.evaluate(() => Promise.all([...document.images].map(i => i.decode())));
      // Outside the drawn shape the picture stays see-through.
      const png = await page.locator('#out').screenshot({ omitBackground: true, type: 'png' });
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, png);
      console.log(`${outputPath(output, density)}  ${size}x${size}`);
    }
  }
} finally {
  await browser.close();
}
