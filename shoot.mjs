#!/usr/bin/env node
// Opens index.html from disk in headless Chromium and saves screenshots to
// map3d/shots/. Used to check the page; not needed to view it.
//   node shoot.mjs [scale]     scale = deviceScaleFactor, default 1
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(require.resolve('playwright', { paths: [process.cwd(), '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'shots');
fs.mkdirSync(out, { recursive: true });
const scale = +(process.argv[2] ?? 1);

const browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: scale });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) errors.push('NETWORK REQUEST: ' + r.url()); });

await page.goto(pathToFileURL(path.join(here, 'index.html')).href);
await page.waitForFunction(() => window.__map);
const settle = () => page.waitForTimeout(900);
const shot = async (name) => { await settle(); await page.screenshot({ path: path.join(out, name + '.png') }); console.log('shot', name); };

await page.evaluate(() => window.__map.resetView(true));
await shot('00_overview');

const gap0 = await page.evaluate(() => window.__map.state.gap);
await page.evaluate(() => { const m = window.__map; m.state.gap = 36; m.applyGap(); m.resetView(true); });
await shot('01_overview_exploded');
await page.evaluate((g) => { const m = window.__map; m.state.gap = g; m.applyGap(); }, gap0);

for (let i = 0; i < 4; i++) {
  await page.evaluate((i) => { window.__map.topView(i, true); }, i);
  await shot(`1${i + 1}_top_F${i + 1}`);
}
// Top views with the cell grid and labels on, for checking against the grids.
await page.evaluate(() => { const m = window.__map; m.state.show.grid = true; m.state.show.labels = true; m.applyVisibility(); });
for (let i = 0; i < 4; i++) {
  await page.evaluate((i) => { window.__map.topView(i, true); }, i);
  await shot(`2${i + 1}_top_grid_F${i + 1}`);
}
await page.evaluate(() => { const m = window.__map; m.state.show.grid = false; m.state.show.labels = false; m.applyVisibility(); });

// Close-ups of the floor links and a few checkpoints.
const spots = [['30_F1_lobby_elevator', 0, 'door_elevator'], ['31_F2_stairwell', 1, 'door_stairwell'],
               ['32_F3_freight', 2, 'door_freight'], ['33_F4_mantrap', 3, 'door_biometric'],
               ['34_F2_shiba_wall_marker', 1, 'prop_shiba_portrait'], ['35_F1_van', 0, 'prop_van']];
for (const [name, f, id] of spots) {
  await page.evaluate(([f, id]) => {
    const m = window.__map;
    m.F_ALL.forEach((F, j) => { F.visible = j === f; });
    m.applyVisibility();
    const rec = m.F_ALL[f].ents.find((r) => r.e.id === id);
    m.select(rec);
    m.F_ALL[f].g.updateMatrixWorld(true);
    const p = rec.head.getWorldPosition(new (m.camera.position.constructor)());
    m.setView([p.x, p.y, p.z], [p.x + 10, p.y + 26, p.z + 18]);
  }, [f, id]);
  await shot(name);
}

await page.evaluate(() => { const m = window.__map; m.F_ALL.forEach((F) => { F.visible = true; }); m.applyVisibility(); m.select(null); m.resetView(true); });
// Hover test: move the mouse over the canvas centre and read the status line.
const box = await page.locator('#view canvas').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await settle();
console.log('hover status:', await page.locator('#status').innerText());
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await settle();
console.log('click selects:', (await page.locator('#info h3').innerText().catch(() => '(nothing)')).trim());
await page.fill('#search', 'mantrap');
await page.locator('#list .item').first().click();
await page.waitForTimeout(1200);
console.log('list click selects:', (await page.locator('#info h3').innerText()).trim(), '| list items shown:', await page.locator('#list .item').count());
await page.screenshot({ path: path.join(out, '40_list_jump.png') });

console.log(errors.length ? 'console/network issues:\n  ' + errors.join('\n  ') : 'no console errors, no network requests');
await browser.close();
