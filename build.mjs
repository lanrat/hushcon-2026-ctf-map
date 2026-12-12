#!/usr/bin/env node
// Builds map3d/index.html: one self-contained page with the four level files
// and three.js inlined. Usage:
//   npm install          (once; fetches three + esbuild into map3d/node_modules)
//   node build.mjs [levelDir]     levelDir defaults to ../site
// Reads text_l1_level.json .. text_l4_level.json (the game's level JSON for
// floors 1-4) from levelDir. Only layout fields are embedded; per-player
// stickers are dropped.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const levelDir = path.resolve(process.argv[2] ?? path.join(here, '..', 'site'));
const FILES = [1, 2, 3, 4].map((n) => `text_l${n}_level.json`);
const KEEP = ['slug', 'name', 'scene_style', 'grid', 'cell_size', 'spawn', 'respawn', 'arrival', 'entities', 'decor', 'security'];

const levels = FILES.map((f) => {
  const p = path.join(levelDir, f);
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  const out = {};
  for (const k of KEEP) if (k in d) out[k] = d[k];
  if (out.cell_size !== undefined && out.cell_size !== 3) console.warn(`${f}: cell_size ${out.cell_size}, viewer assumes 3`);
  return out;
});

const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
const data = {
  built: `Built ${stamp} UTC`,
  levels,
};

const js = (await build({
  entryPoints: [path.join(here, 'src', 'viewer.js')],
  bundle: true, format: 'iife', minify: true, write: false, target: 'es2020',
  legalComments: 'inline',
})).outputFiles[0].text;

const css = fs.readFileSync(path.join(here, 'src', 'style.css'), 'utf8');
const tpl = fs.readFileSync(path.join(here, 'src', 'template.html'), 'utf8');
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const html = tpl
  .replace('/*__CSS__*/', () => css)
  .replace('/*__DATA__*/', () => JSON.stringify(data).replace(/</g, '\\u003c'))
  .replace('/*__JS__*/', () => safe(js));

const outPath = path.join(here, 'index.html');
fs.writeFileSync(outPath, html);
console.log(`wrote ${outPath} (${(html.length / 1024).toFixed(0)} KiB) from ${levelDir}`);
