#!/usr/bin/env node
// Phone checks for index.html: drawers, tap-to-select, list jump, touch orbit
// and pinch. Screenshots go to map3d/shots/m*.png.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'shots');
fs.mkdirSync(out, { recursive: true });
const url = process.argv[2] ?? pathToFileURL(path.join(here, 'index.html')).href;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

for (const [tag, dev] of [['portrait', devices['iPhone 13']], ['landscape', devices['iPhone 13 landscape']]]) {
  const ctx = await browser.newContext({ ...dev });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__map);
  await page.waitForTimeout(1200);
  const shot = (n) => page.screenshot({ path: path.join(out, `m_${tag}_${n}.png`) });
  await shot('1_start');

  const settled = (sel) => page.waitForFunction((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }, sel, { timeout: 3000 }).catch(() => {});
  const vis = (sel) => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && getComputedStyle(el).display !== 'none'; });
  check(!(await vis('#left')) && !(await vis('#right')), `${tag}: panels hidden at start`);
  check(!(await vis('#infosec')), `${tag}: no details sheet at start`);

  await page.tap('#mControls'); await settled('#left');
  check(await vis('#left'), `${tag}: Floors drawer opens`);
  await shot('2_floors_drawer');
  await page.tap('[data-top="3"]'); await page.waitForTimeout(1200);
  check(!(await vis('#left')), `${tag}: drawer closes after "top"`);
  await shot('3_top_F4');

  // Tap the F4 mantrap door marker on the canvas.
  const pt = await page.evaluate(() => {
    const m = window.__map, rec = m.F_ALL[3].ents.find((r) => r.e.id === 'door_biometric');
    m.F_ALL[3].g.updateMatrixWorld(true);
    const v = rec.head.getWorldPosition(m.camera.position.clone()).project(m.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  });
  await page.touchscreen.tap(pt.x, pt.y); await page.waitForTimeout(500);
  const h3 = (await page.locator('#info h3').innerText().catch(() => '')).trim();
  check((await vis('#infosec')) && h3.length > 0, `${tag}: tapping the canvas opens the details sheet ("${h3}")`);
  await shot('4_tap_sheet');
  await page.tap('#infoClose'); await page.waitForTimeout(300);
  check(!(await vis('#infosec')), `${tag}: × closes the sheet`);

  await page.tap('#mList'); await settled('#right');
  check(await vis('#right'), `${tag}: Entities drawer opens`);
  await page.fill('#search', 'freight');
  await shot('5_list');
  await page.locator('#list .item').first().tap(); await page.waitForTimeout(1200);
  check(!(await vis('#right')) && (await vis('#infosec')), `${tag}: list tap closes drawer and shows details`);
  await shot('6_list_jump');

  // One-finger drag (orbit) and two-finger pinch, as raw touch events.
  const cdp = await ctx.newCDPSession(page);
  const cam = () => page.evaluate(() => [...window.__map.camera.position.toArray(), ...window.__map.camera.quaternion.toArray()].map((v) => +v.toFixed(3)));
  const dist = () => page.evaluate(() => window.__map.camera.position.distanceTo(window.__map.controls.target));
  const W = dev.viewport.width, H = dev.viewport.height, cx = W / 2, cy = H * 0.3;
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  let before = await cam();
  await touch('touchStart', [[cx - 60, cy]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[cx - 60 + i * 15, cy]]); await page.waitForTimeout(30); }
  await touch('touchEnd', []);
  await page.waitForTimeout(600);
  check(JSON.stringify(before) !== JSON.stringify(await cam()), `${tag}: one-finger drag orbits`);
  const d0 = await dist();
  await touch('touchStart', [[cx - 30, cy], [cx + 30, cy]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[cx - 30 - i * 12, cy], [cx + 30 + i * 12, cy]]); await page.waitForTimeout(30); }
  await touch('touchEnd', []);
  await page.waitForTimeout(600);
  const d1 = await dist();
  check(d1 < d0 * 0.95, `${tag}: pinch out zooms in (${d0.toFixed(1)} → ${d1.toFixed(1)} m)`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight);
  check(!overflow, `${tag}: page does not scroll sideways or vertically`);
  check(errors.length === 0, `${tag}: no console errors ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'all mobile checks passed');
process.exit(failed ? 1 : 0);
