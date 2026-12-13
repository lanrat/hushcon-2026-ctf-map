// Hushcon CTF 2026: 3D map viewer. Bundled by build.mjs into one HTML file.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import {
  CELL, ROLE, BLOCKING, BASE_H, DOCK_H, N4, LINKS, defaultEntityY,
  ENTITY_COLORS, STYLE, TILE_COLORS, DECOR, DECOR_FALLBACK, DECOR_CAT_COLORS, CEILING_CATS,
} from './config.js';

const DATA = window.__MAP_DATA__;
const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- state
const state = {
  gap: 22,          // vertical distance between floors (m)
  wallH: 2.2,       // wall height above the 1.2 m interior floor level (m)
  wallOpacity: 1,
  show: { entities: true, labels: false, decor: true, ceiling: false, cams: true, combat: true,
          spawn: true, links: true, grid: false, fill: true },
  selected: null,
};

// ---------------------------------------------------------------- level model
function makeLevel(d, idx) {
  const rows = d.grid.length;
  const cols = Math.max(...d.grid.map((r) => r.length));
  const role = (c, r) => (r < 0 || r >= rows || c < 0 || c >= cols) ? 'solid' : (ROLE[d.grid[r][c]] ?? 'solid');
  const ch = (c, r) => (r < 0 || r >= rows || c < 0 || c >= cols) ? ' ' : (d.grid[r][c] ?? ' ');
  // Direction the steps rise toward (client: first 4-neighbour that is dock, else +x).
  const stepsDir = (c, r) => N4.find(([dc, dr]) => role(c + dc, r + dr) === 'dock') ?? [1, 0];
  // Walkable height at a cell centre, as the client computes it (`Tl`).
  const height = (c, r) => {
    const ro = role(c, r);
    if (ro === 'door') return Math.max(0, ...N4.map(([dc, dr]) => BASE_H[role(c + dc, r + dr)] ?? 0));
    if (ro === 'steps') return DOCK_H / 2;
    if (ro === 'glass' && role(c, r - 1) === 'interior') return DOCK_H;
    return BASE_H[ro] ?? 0;
  };
  const byId = new Map(d.entities.map((e) => [e.id, e]));
  return { num: idx + 1, d, rows, cols, role, ch, height, stepsDir, byId,
           style: STYLE[d.scene_style] ?? STYLE.corporate, offset: { x: 0, z: 0 } };
}
const levels = DATA.levels.map(makeLevel);

const cellCentre = (c, r) => ({ x: c * CELL + CELL / 2, z: r * CELL + CELL / 2 });
function entityLocal(L, e) {
  const p = cellCentre(e.col, e.row);
  return { x: p.x + (e.dx ?? 0), y: (e.y ?? defaultEntityY(e)) + L.height(e.col, e.row), z: p.z + (e.dz ?? 0),
           floorY: L.height(e.col, e.row) };
}

// Markers and wall-hung props whose point lies inside a wall cell are drawn
// just outside the wall face (toward their offset, else toward open floor) so
// the wall box does not hide them. Their reported coordinates are unchanged.
const WALLISH = new Set(['solid', 'tower', 'glass', 'window']);
function outsideWall(L, col, row, x, z, dx = 0, dz = 0, margin = 0.45) {
  if (!WALLISH.has(L.role(col, row))) return null;
  const open = (c, r) => !BLOCKING.has(L.role(c, r));
  const prefer = [];
  if (dx) prefer.push([Math.sign(dx), 0]);
  if (dz) prefer.push([0, Math.sign(dz)]);
  const dir = [...prefer, ...N4].find(([a, b]) => open(col + a, row + b));
  if (!dir) return null;
  const [a, b] = dir;
  return {
    x: a ? (a > 0 ? (col + 1) * CELL + margin : col * CELL - margin) : x,
    z: b ? (b > 0 ? (row + 1) * CELL + margin : row * CELL - margin) : z,
    floorY: L.height(col + a, row + b),
  };
}

// Align floors: floor n+1 is slid so the cell of its link entity sits directly
// above the cell of the matching entity on floor n (whole cells; dx/dz ignored).
const alignNotes = [];
for (const link of LINKS) {
  const lo = levels[link.lower.floor - 1], up = levels[link.upper.floor - 1];
  const a = lo?.byId.get(link.lower.id), b = up?.byId.get(link.upper.id);
  if (!a || !b) { alignNotes.push(`link ${link.kind}: entity missing, floor ${link.upper.floor} not aligned`); continue; }
  up.offset = {
    x: lo.offset.x + (a.col - b.col) * CELL,
    z: lo.offset.z + (a.row - b.row) * CELL,
  };
}

// ---------------------------------------------------------------- three setup
const container = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x0e1116);
container.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels';
container.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
camera.position.set(150, 160, 220);
const controls = new OrbitControls(camera, labelRenderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.zoomToCursor = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3f4a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(0.6, 1.4, 0.35);
scene.add(sun);
scene.add(new THREE.AmbientLight(0xffffff, 0.35));

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const pickables = [];
const matCache = new Map();
function lambert(color, extra = {}) {
  const key = color + JSON.stringify(extra);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, ...extra }));
  return matCache.get(key);
}

function cssLabel(text, cls, title) {
  const div = document.createElement('div');
  div.className = 'lbl ' + (cls ?? '');
  div.textContent = text;
  if (title) div.title = title;
  return new CSS2DObject(div);
}

// Instanced boxes from specs {x, y0, y1, z, sx, sz, color, cell}
function instanced(specs, material, userData) {
  const mesh = new THREE.InstancedMesh(unitBox, material, Math.max(1, specs.length));
  mesh.count = specs.length;
  mesh.userData = { ...userData, specs };
  const color = new THREE.Color();
  specs.forEach((s, i) => mesh.setColorAt(i, color.setHex(s.color)));
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  layoutInstanced(mesh);
  return mesh;
}
function layoutInstanced(mesh) {
  const m = new THREE.Matrix4();
  mesh.userData.specs.forEach((s, i) => {
    const y0 = typeof s.y0 === 'function' ? s.y0() : s.y0;
    const y1 = Math.max(y0 + 0.02, typeof s.y1 === 'function' ? s.y1() : s.y1);
    m.makeScale(s.sx, y1 - y0, s.sz).setPosition(s.x, (y0 + y1) / 2, s.z);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.boundingSphere = null;
  mesh.boundingBox = null;
  mesh.computeBoundingSphere();
}

// ---------------------------------------------------------------- floor build
const wallTop = () => DOCK_H + state.wallH;
const wallMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const glassMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.38, depthWrite: false });
const doorMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
const floorMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

function buildTiles(L, g) {
  const floors = [], walls = [], fill = [], glass = [], doors = [];
  const S = L.style;
  const isOpen = (c, r) => !['solid', 'tower'].includes(L.role(c, r));
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    const role = L.role(c, r);
    const { x, z } = cellCentre(c, r);
    const cell = { col: c, row: r, role, ch: L.ch(c, r) };
    const base = { x, z, sx: CELL, sz: CELL, cell };
    switch (role) {
      case 'asphalt': case 'road': case 'car': case 'van':
        floors.push({ ...base, y0: -0.25, y1: 0, color: role === 'road' ? TILE_COLORS.road : TILE_COLORS.asphalt }); break;
      case 'sidewalk':
        floors.push({ ...base, y0: -0.25, y1: 0.15, color: TILE_COLORS.sidewalk }); break;
      case 'dock':
        floors.push({ ...base, y0: -0.25, y1: DOCK_H, color: TILE_COLORS.dock }); break;
      case 'interior':
        floors.push({ ...base, y0: -0.25, y1: DOCK_H, color: S.interior }); break;
      case 'steps': {
        // Four steps rising toward the dock neighbour, as the client builds them.
        const [dx, dz] = L.stepsDir(c, r);
        const run = CELL / 4;
        for (let t = 0; t < 4; t++) {
          const len = CELL - t * run, off = (CELL - len) / 2;
          floors.push({ x: x + dx * off, z: z + dz * off, sx: dx === 0 ? CELL : len, sz: dz === 0 ? CELL : len,
                        y0: -0.25, y1: DOCK_H / 4 * (t + 1), color: TILE_COLORS.steps, cell });
        }
        break;
      }
      case 'door': {
        const h = L.height(c, r);
        floors.push({ ...base, y0: -0.25, y1: h, color: TILE_COLORS.doorFloor });
        // Panel runs along the wall the door sits in.
        const ewBlocked = !isOpen(c - 1, r) && !isOpen(c + 1, r);
        const nsBlocked = !isOpen(c, r - 1) && !isOpen(c, r + 1);
        const alongX = ewBlocked || !nsBlocked;
        doors.push({ x, z, sx: alongX ? CELL : 0.35, sz: alongX ? 0.35 : CELL, y0: h,
                     y1: () => Math.min(wallTop(), h + 2.4), color: TILE_COLORS.doorPanel, cell });
        break;
      }
      case 'glass': {
        if (L.role(c, r - 1) === 'interior') {
          // Client: walkable in the north 72% of the cell, pane in the south 28%.
          const split = r * CELL + 0.72 * CELL;
          floors.push({ x, z: (r * CELL + split) / 2, sx: CELL, sz: 0.72 * CELL, y0: -0.25, y1: DOCK_H, color: S.interior, cell });
          glass.push({ x, z: (split + (r + 1) * CELL) / 2, sx: CELL, sz: 0.28 * CELL, y0: 0, y1: wallTop, color: TILE_COLORS.glass, cell });
        } else {
          glass.push({ ...base, y0: 0, y1: wallTop, color: TILE_COLORS.glass });
        }
        break;
      }
      case 'window':
        glass.push({ ...base, y0: 0, y1: wallTop, color: TILE_COLORS.window }); break;
      case 'solid': case 'tower': {
        let edge = false;
        for (let dr = -1; dr <= 1 && !edge; dr++) for (let dc = -1; dc <= 1; dc++) if (isOpen(c + dc, r + dr)) { edge = true; break; }
        const color = role === 'tower' ? S.tower : S.solid;
        if (edge) walls.push({ ...base, y0: 0, y1: wallTop, color });
        else fill.push({ ...base, y0: 0, y1: DOCK_H + 0.12, color: TILE_COLORS.fill });
        break;
      }
    }
  }
  const ud = { kind: 'tile', level: L };
  const meshes = {
    floor: instanced(floors, floorMat, ud),
    wall: instanced(walls, wallMat, ud),
    fill: instanced(fill, floorMat, ud),
    glass: instanced(glass, glassMat, ud),
    door: instanced(doors, doorMat, ud),
  };
  meshes.glass.renderOrder = 2;
  for (const m of Object.values(meshes)) { g.add(m); pickables.push(m); }

  // Vehicles: one box per 4-connected run of the same tile.
  const seen = new Set();
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    const role = L.role(c, r);
    if ((role !== 'car' && role !== 'van') || seen.has(c + ',' + r)) continue;
    const stack = [[c, r]], cells = [];
    seen.add(c + ',' + r);
    while (stack.length) {
      const [cc, rr] = stack.pop(); cells.push([cc, rr]);
      for (const [dc, dr] of N4) {
        const k = (cc + dc) + ',' + (rr + dr);
        if (!seen.has(k) && L.role(cc + dc, rr + dr) === role) { seen.add(k); stack.push([cc + dc, rr + dr]); }
      }
    }
    const c0 = Math.min(...cells.map((p) => p[0])), c1 = Math.max(...cells.map((p) => p[0]));
    const r0 = Math.min(...cells.map((p) => p[1])), r1 = Math.max(...cells.map((p) => p[1]));
    const h = role === 'van' ? 2.3 : 1.45;
    const box = new THREE.Mesh(unitBox, lambert(role === 'van' ? TILE_COLORS.van : TILE_COLORS.car, { transparent: true, opacity: 0.7, depthWrite: false }));
    box.scale.set((c1 - c0 + 1) * CELL - 0.7, h, (r1 - r0 + 1) * CELL - 0.7);
    box.position.set((c0 + c1 + 1) / 2 * CELL, h / 2 + 0.15, (r0 + r1 + 1) / 2 * CELL);
    box.userData = { kind: 'vehicle', level: L, role, cells, info: `${role} (${cells.length} cell${cells.length > 1 ? 's' : ''}, blocks movement)` };
    g.add(box); pickables.push(box);
  }
  return meshes;
}

// Marker head shapes per entity type.
const HEAD_GEOM = {
  door: new THREE.BoxGeometry(0.75, 0.75, 0.75),
  pickup: new THREE.OctahedronGeometry(0.5),
  container: new THREE.BoxGeometry(0.8, 0.55, 0.8),
  terminal: new THREE.ConeGeometry(0.45, 0.8, 4),
  workstation: new THREE.CylinderGeometry(0.42, 0.42, 0.6, 12),
  inspect: new THREE.SphereGeometry(0.42, 16, 12),
  npc: new THREE.CapsuleGeometry(0.3, 0.6, 4, 10),
};
const stemGeom = new THREE.CylinderGeometry(0.05, 0.05, 1, 6);
const ringGeom = new THREE.RingGeometry(0.55, 0.8, 24).rotateX(-Math.PI / 2);

function entityColor(e) {
  if (e.type === 'workstation' && e.powered === false) return ENTITY_COLORS.workstation_off;
  return ENTITY_COLORS[e.type] ?? 0xffffff;
}

function buildEntities(L, g, labelsGroup) {
  const out = [];
  for (const e of L.d.entities) {
    const p = entityLocal(L, e);
    const moved = outsideWall(L, e.col, e.row, p.x, p.z, e.dx, e.dz);
    if (moved) { p.x = moved.x; p.z = moved.z; p.floorY = moved.floorY; p.movedOut = true; }
    const color = entityColor(e);
    const m = new THREE.Group();
    m.position.set(p.x, 0, p.z);
    const isNpc = e.id.startsWith('npc_');
    const head = new THREE.Mesh(isNpc ? HEAD_GEOM.npc : (HEAD_GEOM[e.type] ?? HEAD_GEOM.inspect),
      new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.45 }));
    head.position.y = p.y;
    const stem = new THREE.Mesh(stemGeom, lambert(color));
    stem.scale.y = Math.max(0.05, p.y - p.floorY);
    stem.position.y = (p.y + p.floorY) / 2;
    const ring = new THREE.Mesh(ringGeom, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    ring.position.y = p.floorY + 0.04;
    m.add(head, stem, ring);
    const rec = { kind: 'entity', level: L, e, group: m, head, local: p };
    head.userData = rec; ring.userData = rec;
    pickables.push(head, ring);
    const lbl = cssLabel(e.name, 'ent');
    lbl.position.set(p.x, p.y + 0.9, p.z);
    labelsGroup.add(lbl);
    rec.label = lbl;
    g.add(m);
    out.push(rec);
  }
  return out;
}

function buildDecor(L, g, gCeil) {
  for (const it of L.d.decor) {
    const spec = DECOR[it.kind] ?? DECOR_FALLBACK;
    const { x: cx, z: cz } = cellCentre(it.col, it.row);
    const dx = it.dx ?? 0, dz = it.dz ?? 0;
    let x = cx + dx, z = cz + dz;
    // Client rotates a prop a quarter turn when it is offset on dx only (`Ld`).
    // Collision footprints from the client are used as-is (axis aligned).
    const turned = spec.src === 'guess' && dz === 0 && dx !== 0;
    const sx = (turned ? spec.hz : spec.hx) * 2, sz = (turned ? spec.hx : spec.hz) * 2;
    let floorY = L.height(it.col, it.row);
    const moved = L.role(it.col, it.row) === 'window' ? null : outsideWall(L, it.col, it.row, x, z, dx, dz, Math.min(sx, sz) / 2 + 0.02);
    if (moved) { x = moved.x; z = moved.z; floorY = moved.floorY; }
    const base = floorY + (spec.y ?? 0);
    const color = DECOR_CAT_COLORS[spec.cat] ?? DECOR_CAT_COLORS.other;
    const ceiling = CEILING_CATS.has(spec.cat);
    const mesh = new THREE.Mesh(unitBox, lambert(color, ceiling ? { transparent: true, opacity: 0.55 } : {}));
    mesh.scale.set(sx, spec.h, sz);
    mesh.position.set(x, base + spec.h / 2, z);
    mesh.userData = { kind: 'decor', level: L, it, spec, movedOut: !!moved };
    (ceiling ? gCeil : g).add(mesh);
    pickables.push(mesh);
  }
}

function rectOverlay(L, z, color, opacity, y) {
  const w = (z.col1 - z.col0 + 1) * CELL, d = (z.row1 - z.row0 + 1) * CELL;
  const grp = new THREE.Group();
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  plane.position.set(z.col0 * CELL + w / 2, y, z.row0 * CELL + d / 2);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.01, d)),
    new THREE.LineBasicMaterial({ color }));
  edges.position.copy(plane.position);
  grp.add(plane, edges);
  plane.renderOrder = 3;
  return { grp, plane };
}

function arrow(color, len = 2.2) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.08, len * 0.6), mat);
  shaft.position.z = -len * 0.3;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.45, len * 0.4, 12).rotateX(-Math.PI / 2), mat);
  tip.position.z = -len * 0.6 - len * 0.2;
  g.add(shaft, tip);
  return g; // points toward -z (north) at rotation 0
}
// Client forward vector for yaw is (sin yaw, -cos yaw); facing letters below.
const FACING_YAW = { n: 0, e: Math.PI / 2, s: Math.PI, w: -Math.PI / 2 };

function buildOverlays(L, F) {
  const sec = L.d.security ?? {};
  for (const z of sec.camera_zones ?? []) {
    const { grp, plane } = rectOverlay(L, z, 0xef4444, 0.22, DOCK_H + 0.06);
    plane.userData = { kind: 'zone', level: L, info: `Camera zone · cols ${z.col0}–${z.col1}, rows ${z.row0}–${z.row1}` };
    pickables.push(plane);
    F.cams.add(grp);
  }
  if (sec.combat_zone) {
    const z = sec.combat_zone;
    const { grp, plane } = rectOverlay(L, z, 0xf97316, 0.35, DOCK_H + 0.1);
    plane.userData = { kind: 'zone', level: L, info: `Combat zone · cols ${z.col0}–${z.col1}, rows ${z.row0}–${z.row1}` };
    pickables.push(plane);
    F.combat.add(grp);
  }
  for (const gd of sec.guards ?? []) {
    const { x, z } = cellCentre(gd.col, gd.row);
    const h = L.height(gd.col, gd.row);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.9, 16), lambert(0xb91c1c));
    body.position.set(x, h + 0.95, z);
    body.userData = { kind: 'guard', level: L, info: `Guard ${gd.id} · col ${gd.col}, row ${gd.row} · facing ${gd.facing}` };
    pickables.push(body);
    const a = arrow(0xff4d4d, 2.6);
    a.position.set(x, h + 0.08, z);
    a.rotation.y = -(FACING_YAW[gd.facing] ?? 0);
    F.combat.add(body, a);
  }
  const spawns = [['spawn', L.d.spawn, 0x22c55e]];
  if (L.d.respawn && (L.d.respawn.x !== L.d.spawn?.x || L.d.respawn.z !== L.d.spawn?.z)) spawns.push(['respawn', L.d.respawn, 0x60a5fa]);
  for (const [name, s, color] of spawns) {
    if (!s) continue;
    const c = Math.floor(s.x / CELL), r = Math.floor(s.z / CELL);
    const h = L.height(c, r);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.05, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    ring.position.set(s.x, h + 0.07, s.z);
    ring.userData = { kind: 'spawn', level: L, info: `${name} · x ${s.x}, z ${s.z} (col ${c}, row ${r}) · yaw ${(s.yaw ?? 0).toFixed(2)}` };
    pickables.push(ring);
    const a = arrow(color, 2.4);
    a.position.set(s.x, h + 0.1, s.z);
    a.rotation.y = -(s.yaw ?? 0); // forward = (sin yaw, -cos yaw)
    const lbl = cssLabel(name, 'spawn');
    lbl.position.set(s.x, h + 1.2, s.z);
    F.spawn.add(ring, a, lbl);
  }
  // Cell grid with column/row numbers every 5 cells.
  const pts = [];
  const y = DOCK_H + 0.03;
  for (let c = 0; c <= L.cols; c++) pts.push(c * CELL, y, 0, c * CELL, y, L.rows * CELL);
  for (let r = 0; r <= L.rows; r++) pts.push(0, y, r * CELL, L.cols * CELL, y, r * CELL);
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  F.grid.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 })));
  for (let c = 0; c < L.cols; c += 5) { const l = cssLabel('c' + c, 'coord'); l.position.set(c * CELL + CELL / 2, y, -1.2); F.grid.add(l); }
  for (let r = 0; r < L.rows; r += 5) { const l = cssLabel('r' + r, 'coord'); l.position.set(-1.6, y, r * CELL + CELL / 2); F.grid.add(l); }
}

const floorsRoot = new THREE.Group();
scene.add(floorsRoot);
const F_ALL = levels.map((L) => {
  const g = new THREE.Group();
  g.name = 'floor' + L.num;
  g.position.set(L.offset.x, 0, L.offset.z);
  const sub = (name) => { const s = new THREE.Group(); s.name = name; g.add(s); return s; };
  const F = { L, g, visible: true, tiles: sub('tiles'), entities: sub('entities'), labels: sub('labels'), decor: sub('decor'),
              ceiling: sub('ceiling'), cams: sub('cams'), combat: sub('combat'), spawn: sub('spawn'), grid: sub('grid') };
  F.meshes = buildTiles(L, F.tiles);
  F.ents = buildEntities(L, F.entities, F.labels);
  buildDecor(L, F.decor, F.ceiling);
  buildOverlays(L, F);
  const title = cssLabel(`F${L.num} · ${L.d.name.replace(/^IcarusXSI Tower\s*[—-]\s*/, '')}`, 'floor');
  title.position.set(L.cols * CELL / 2, DOCK_H + state.wallH + 3, L.rows * CELL + 4);
  g.add(title);
  F.title = title;
  floorsRoot.add(g);
  return F;
});

// North arrow next to floor 1.
const compass = new THREE.Group();
{
  const a = arrow(0xe5e7eb, 6);
  compass.add(a);
  const l = cssLabel('N', 'north');
  l.position.set(0, 0.5, -6.6);
  compass.add(l);
  compass.position.set(-10, 0.2, 6);
  F_ALL[0].g.add(compass);
}

// ---------------------------------------------------------------- connectors
const linksRoot = new THREE.Group();
scene.add(linksRoot);
function entityWorld(F, rec, useFloor = false) {
  const p = rec.local;
  return new THREE.Vector3(p.x, useFloor ? p.floorY : p.y, p.z).applyMatrix4(F.g.matrixWorld);
}
function buildLinks() {
  linksRoot.clear();
  floorsRoot.updateMatrixWorld(true);
  for (const link of LINKS) {
    const Fa = F_ALL[link.lower.floor - 1], Fb = F_ALL[link.upper.floor - 1];
    const ra = Fa?.ents.find((r) => r.e.id === link.lower.id), rb = Fb?.ents.find((r) => r.e.id === link.upper.id);
    if (!ra || !rb) continue;
    const a = entityWorld(Fa, ra, true), b = entityWorld(Fb, rb, true).add(new THREE.Vector3(0, 2.4, 0));
    const dir = b.clone().sub(a);
    const len = Math.max(0.1, dir.length());
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, len, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: link.color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
    tube.position.copy(a).addScaledVector(dir, 0.5);
    tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 8), new THREE.MeshBasicMaterial({ color: link.color }));
    core.position.copy(tube.position); core.quaternion.copy(tube.quaternion);
    const info = `${link.label} · F${link.lower.floor} ${link.lower.id} (c${ra.e.col},r${ra.e.row}) ↔ F${link.upper.floor} ${link.upper.id} (c${rb.e.col},r${rb.e.row})`;
    tube.userData = { kind: 'link', info };
    core.userData = tube.userData;
    const lbl = cssLabel(`${link.label} F${link.lower.floor}↔F${link.upper.floor}`, 'link');
    lbl.element.style.borderColor = hex(link.color);
    lbl.position.copy(tube.position);
    linksRoot.add(tube, core, lbl);
    link.objs = { tube, core, lbl, Fa, Fb };
  }
  pickables.splice(0, pickables.length, ...pickables.filter((o) => o.userData.kind !== 'link'));
  linksRoot.children.forEach((o) => { if (o.isMesh) pickables.push(o); });
}

// ---------------------------------------------------------------- layout updates
function applyGap() {
  F_ALL.forEach((F, i) => { F.g.position.y = i * state.gap; });
  buildLinks();
  applyVisibility();
  if (state.selected) select(state.selected);
}
function applyWalls() {
  for (const F of F_ALL) {
    for (const k of ['wall', 'glass', 'door']) layoutInstanced(F.meshes[k]);
    F.title.position.y = DOCK_H + state.wallH + 3;
  }
  wallMat.opacity = state.wallOpacity;
  wallMat.transparent = state.wallOpacity < 1;
  wallMat.depthWrite = state.wallOpacity >= 1;
  wallMat.needsUpdate = true;
}
function applyVisibility() {
  const s = state.show;
  for (const F of F_ALL) {
    F.g.visible = F.visible;
    F.entities.visible = s.entities;
    F.labels.visible = s.entities && s.labels;
    F.decor.visible = s.decor;
    F.ceiling.visible = s.decor && s.ceiling;
    F.cams.visible = s.cams;
    F.combat.visible = s.combat;
    F.spawn.visible = s.spawn;
    F.grid.visible = s.grid;
    F.meshes.fill.visible = s.fill;
  }
  for (const link of LINKS) {
    if (!link.objs) continue;
    const v = s.links && link.objs.Fa.visible && link.objs.Fb.visible;
    for (const o of [link.objs.tube, link.objs.core, link.objs.lbl]) o.visible = v;
  }
  if (state.selected) {
    const v = F_ALL[state.selected.level.num - 1].visible;
    selRing.visible = v; selLabel.visible = v;
  }
  syncFloorUI();
  renderList();
}

function isShown(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

// ---------------------------------------------------------------- camera
let anim = null;
function flyTo(target, position, ms = 650) {
  anim = { t0: performance.now(), ms, fromT: controls.target.clone(), toT: target.clone(),
           fromP: camera.position.clone(), toP: position.clone() };
}
function visibleBox() {
  const box = new THREE.Box3();
  floorsRoot.updateMatrixWorld(true);
  for (const F of F_ALL) {
    if (!F.visible) continue;
    const { L } = F;
    for (const [x, z] of [[0, 0], [L.cols * CELL, L.rows * CELL]]) {
      box.expandByPoint(new THREE.Vector3(x, 0, z).applyMatrix4(F.g.matrixWorld));
      box.expandByPoint(new THREE.Vector3(x, DOCK_H + state.wallH, z).applyMatrix4(F.g.matrixWorld));
    }
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(60, 10, 100));
  return box;
}
function fitDistance(w, d, h = 0) {
  const vf = THREE.MathUtils.degToRad(camera.fov);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  return Math.max((d + h) / 2 / Math.tan(vf / 2), w / 2 / Math.tan(hf / 2)) * 1.08;
}
// Distance along `dir` from `c` at which every corner of `box` fits inside
// `margin` of the screen, for the current aspect ratio (bisection).
function fitBox(box, c, dir, mx = 0.9, my = mx) {
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
  const probe = camera.clone();
  const fits = (d) => {
    probe.position.copy(c).addScaledVector(dir, d);
    probe.lookAt(c); probe.updateMatrixWorld(); probe.updateProjectionMatrix();
    return corners.every((p) => { const v = p.clone().project(probe); return v.z < 1 && Math.abs(v.x) <= mx && Math.abs(v.y) <= my; });
  };
  let lo = 1, hi = 5000;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
  return hi;
}
function resetView(instant = false) {
  const box = visibleBox();
  const c = box.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(0.55, 0.5, 1.0).normalize();
  // Leave room for the phone toolbar at the top.
  const dist = narrow.matches ? fitBox(box, c, dir, 0.97, 0.8) : fitBox(box, c, dir, 0.9);
  const pos = c.clone().addScaledVector(dir, dist);
  if (instant) { controls.target.copy(c); camera.position.copy(pos); controls.update(); }
  else flyTo(c, pos);
}
function topView(i, instant = false) {
  F_ALL.forEach((F, j) => { F.visible = j === i; });
  applyVisibility();
  const F = F_ALL[i], { L } = F;
  floorsRoot.updateMatrixWorld(true);
  const c = new THREE.Vector3(L.cols * CELL / 2, DOCK_H, L.rows * CELL / 2).applyMatrix4(F.g.matrixWorld);
  const dist = fitDistance(L.cols * CELL + 6, L.rows * CELL + 6);
  const pos = c.clone().add(new THREE.Vector3(0, dist, 0.01));
  if (instant) { controls.target.copy(c); camera.position.copy(pos); controls.update(); }
  else flyTo(c, pos);
}
function focusEntity(rec) {
  const F = F_ALL[rec.level.num - 1];
  if (!F.visible) { F.visible = true; applyVisibility(); }
  floorsRoot.updateMatrixWorld(true);
  const p = entityWorld(F, rec);
  const dir = camera.position.clone().sub(controls.target).normalize();
  if (dir.y < 0.35) { dir.y = 0.6; dir.normalize(); }
  flyTo(p, p.clone().addScaledVector(dir, 28));
}

// ---------------------------------------------------------------- selection & info
const selRing = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.09, 8, 40).rotateX(Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff }));
selRing.visible = false;
scene.add(selRing);
const selLabel = cssLabel('', 'ent sel');
selLabel.visible = false;
scene.add(selLabel);

function kv(obj, skip = []) {
  return '<table>' + Object.entries(obj).filter(([k]) => !skip.includes(k))
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</td></tr>`).join('') + '</table>';
}
function worldXZ(L, x, z) { return `world x ${(x + L.offset.x).toFixed(1)}, z ${(z + L.offset.z).toFixed(1)}`; }

function select(ud) {
  state.selected = ud?.kind === 'entity' ? ud : null;
  const box = $('info');
  $('infosec').classList.toggle('empty', !ud);
  if (!ud) { box.innerHTML = '<p class="muted">Click a marker, prop or tile for details.</p>'; selRing.visible = false; selLabel.visible = false; renderList(); return; }
  const L = ud.level;
  let html = '';
  if (ud.kind === 'entity') {
    const e = ud.e;
    html = `<h3><span class="dot" style="background:${hex(entityColor(e))}"></span>${esc(e.name)}</h3>
      <div class="sub">F${L.num} · ${esc(e.id)} · ${esc(e.type)} · tile '${esc(L.ch(e.col, e.row))}' (${L.role(e.col, e.row)})</div>
      ${kv(e)}<div class="sub">${worldXZ(L, entityLocal(L, e).x, entityLocal(L, e).z)} · height ${ud.local.y.toFixed(2)}</div>
      ${ud.local.movedOut ? '<div class="warn">Its point is inside a wall cell; the marker is drawn at the wall face.</div>' : ''}`;
  } else if (ud.kind === 'decor') {
    const it = ud.it;
    html = `<h3>${esc(it.kind)}</h3><div class="sub">F${L.num} decor · size ${ud.spec.src === 'client' ? 'from client collision table' : 'estimated'} · ${(ud.spec.hx * 2).toFixed(2)} × ${(ud.spec.hz * 2).toFixed(2)} × ${ud.spec.h} m</div>${kv(it)}
      ${ud.movedOut ? '<div class="warn">Placed in a wall cell; drawn at the wall face.</div>' : ''}`;
  } else if (ud.kind === 'tile') {
    const c = ud.cell;
    const here = L.d.entities.filter((e) => e.col === c.col && e.row === c.row);
    const decor = L.d.decor.filter((d) => d.col === c.col && d.row === c.row);
    html = `<h3>F${L.num} · col ${c.col}, row ${c.row}</h3><div class="sub">tile '${esc(c.ch)}' = ${c.role}${BLOCKING.has(c.role) ? ' (blocks)' : ''} · floor height ${L.height(c.col, c.row)}</div>
      <div class="sub">${worldXZ(L, c.col * CELL + 1.5, c.row * CELL + 1.5)}</div>
      ${here.length ? '<div class="sub">Entities: ' + here.map((e) => esc(e.id)).join(', ') + '</div>' : ''}
      ${decor.length ? '<div class="sub">Decor: ' + decor.map((d) => esc(d.kind)).join(', ') + '</div>' : ''}`;
  } else {
    html = `<h3>${esc(ud.kind)}</h3><div class="sub">${esc(ud.info ?? '')}</div>`;
  }
  box.innerHTML = html;
  if (ud.kind === 'entity') {
    const F = F_ALL[L.num - 1];
    floorsRoot.updateMatrixWorld(true);
    selRing.position.copy(entityWorld(F, ud, true)).add(new THREE.Vector3(0, 0.1, 0));
    selRing.visible = true;
    selLabel.element.textContent = ud.e.name;
    selLabel.position.copy(entityWorld(F, ud)).add(new THREE.Vector3(0, 0.9, 0));
    selLabel.visible = true;
  } else { selRing.visible = false; selLabel.visible = false; }
  renderList();
}

function describe(ud, hit) {
  const L = ud.level;
  switch (ud.kind) {
    case 'entity': return `<b>${esc(ud.e.name)}</b><br>${esc(ud.e.id)} · ${esc(ud.e.type)}${ud.e.lock ? ' · lock ' + esc(ud.e.lock) : ''}<br>F${L.num} col ${ud.e.col}, row ${ud.e.row}`;
    case 'decor': return `<b>${esc(ud.it.kind)}</b>${ud.it.variant ? ' (' + esc(ud.it.variant) + ')' : ''}<br>F${L.num} col ${ud.it.col}, row ${ud.it.row}`;
    case 'tile': {
      const s = ud.specs?.[hit.instanceId];
      if (!s) return '';
      return `F${L.num} · col ${s.cell.col}, row ${s.cell.row} · ${s.cell.role} '${esc(s.cell.ch)}'`;
    }
    case 'vehicle': return `F${L.num} · ${esc(ud.info)}`;
    default: return esc(ud.info ?? ud.kind);
  }
}
function udFromHit(hit) {
  const ud = hit.object.userData;
  if (ud.kind === 'tile') {
    const s = ud.specs[hit.instanceId];
    return s ? { kind: 'tile', level: ud.level, cell: s.cell } : null;
  }
  return ud;
}

// ---------------------------------------------------------------- picking
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let hoverDirty = false, lastHover = null, downAt = null;
const tip = $('tip');
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(pickables.filter(isShown), false);
  // Prefer markers and props over the tiles they stand on.
  const pri = (h) => ({ entity: 0, guard: 1, spawn: 1, decor: 2, vehicle: 2, link: 3, zone: 4, tile: 5 }[h.object.userData.kind] ?? 6);
  const near = hits.length ? hits[0].distance : 0;
  const cands = hits.filter((h) => h.distance < near + 2.5);
  cands.sort((a, b) => pri(a) - pri(b) || a.distance - b.distance);
  return cands[0] ?? null;
}
labelRenderer.domElement.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'touch') return; lastHover = ev; hoverDirty = true; });
labelRenderer.domElement.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
labelRenderer.domElement.addEventListener('pointerdown', (ev) => { downAt = [ev.clientX, ev.clientY]; });
labelRenderer.domElement.addEventListener('pointerup', (ev) => {
  if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > (ev.pointerType === 'touch' ? 12 : 4)) return;
  const hit = pick(ev);
  select(hit ? udFromHit(hit) : null);
});
function updateHover() {
  if (!hoverDirty || !lastHover) return;
  hoverDirty = false;
  const hit = pick(lastHover);
  if (!hit) { tip.style.display = 'none'; $('status').textContent = ''; return; }
  const ud = hit.object.userData;
  const text = describe(ud, hit);
  if (ud.kind === 'tile') {
    $('status').innerHTML = text;
    tip.style.display = 'none';
  } else {
    tip.innerHTML = text;
    tip.style.display = 'block';
    tip.style.left = (lastHover.clientX + 14) + 'px';
    tip.style.top = (lastHover.clientY + 14) + 'px';
    $('status').innerHTML = text.replace(/<br>/g, ' · ');
  }
}

// ---------------------------------------------------------------- UI
function syncFloorUI() {
  F_ALL.forEach((F, i) => { const cb = $('fv' + i); if (cb) cb.checked = F.visible; });
}
function buildUI() {
  const fl = $('floors');
  fl.innerHTML = F_ALL.map((F, i) => {
    const L = F.L;
    return `<div class="floorrow">
      <label><input type="checkbox" id="fv${i}" checked> <b>F${L.num}</b> ${esc(L.d.slug)}</label>
      <span class="btns"><button data-top="${i}" title="Show only this floor, from above (key ${L.num})">top</button><button data-solo="${i}" title="Show only this floor">solo</button></span>
      <div class="sub">${L.cols}×${L.rows} · ${esc(L.d.scene_style)} · offset x ${L.offset.x}, z ${L.offset.z}</div>
    </div>`;
  }).join('') + (alignNotes.length ? `<div class="warn">${alignNotes.map(esc).join('<br>')}</div>` : '');
  F_ALL.forEach((F, i) => {
    $('fv' + i).addEventListener('change', (ev) => { F.visible = ev.target.checked; applyVisibility(); });
  });
  fl.querySelectorAll('[data-top]').forEach((b) => b.addEventListener('click', () => { closeDrawers(); topView(+b.dataset.top); }));
  fl.querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => {
    F_ALL.forEach((F, j) => { F.visible = j === +b.dataset.solo; }); applyVisibility();
  }));
  $('allfloors').addEventListener('click', () => { closeDrawers(); F_ALL.forEach((F) => { F.visible = true; }); applyVisibility(); resetView(); });
  $('reset').addEventListener('click', () => { closeDrawers(); resetView(); });

  const slider = (id, key, fmt, apply) => {
    const el = $(id), out = $(id + 'v');
    el.value = state[key]; out.textContent = fmt(state[key]);
    el.addEventListener('input', () => { state[key] = +el.value; out.textContent = fmt(state[key]); apply(); });
  };
  slider('gap', 'gap', (v) => v + ' m', applyGap);
  slider('wallh', 'wallH', (v) => v.toFixed(1) + ' m', applyWalls);
  slider('wallo', 'wallOpacity', (v) => Math.round(v * 100) + '%', applyWalls);

  const toggles = [
    ['entities', 'Entity markers'], ['labels', 'Entity name labels'], ['decor', 'Decor props'],
    ['ceiling', 'Ceiling fixtures / cable trays'], ['cams', 'Camera zones'], ['combat', 'Combat zone + guards (F4)'],
    ['spawn', 'Spawn points'], ['links', 'Floor links'], ['grid', 'Cell grid + coords'], ['fill', 'Solid mass (non-edge #/T)'],
  ];
  $('toggles').innerHTML = toggles.map(([k, t]) => `<label><input type="checkbox" data-k="${k}" ${state.show[k] ? 'checked' : ''}> ${t}</label>`).join('');
  $('toggles').querySelectorAll('input').forEach((cb) => cb.addEventListener('change', () => { state.show[cb.dataset.k] = cb.checked; applyVisibility(); }));

  // Legend
  const sw = (c, t, cls = 'sw') => `<span class="${cls}" style="background:${hex(c)}"></span>${t}`;
  const tiles = [
    [STYLE.street.tower, 'tower wall T'], [STYLE.street.solid, 'solid wall #'], [TILE_COLORS.fill, 'solid mass (not next to a walkable cell)'],
    [TILE_COLORS.glass, 'glass L'], [TILE_COLORS.window, 'window W'], [TILE_COLORS.doorPanel, 'door D'],
    [TILE_COLORS.road, 'road ='], [TILE_COLORS.asphalt, 'asphalt .'], [TILE_COLORS.sidewalk, 'sidewalk _'],
    [TILE_COLORS.dock, 'dock ,'], [TILE_COLORS.steps, 'steps ^'], [TILE_COLORS.car, 'car c'], [TILE_COLORS.van, 'van v'],
    [STYLE.corporate.interior, 'interior I (tint per floor)'],
  ];
  const ents = [['door', 'door'], ['inspect', 'inspect (capsule = NPC)'], ['pickup', 'pickup'], ['container', 'container'],
    ['terminal', 'terminal'], ['workstation', 'workstation'], ['workstation_off', 'workstation, powered off']];
  const ov = [[0xef4444, 'camera zone'], [0xf97316, 'combat zone'], [0xb91c1c, 'guard (arrow = facing)'], [0x22c55e, 'spawn (arrow = yaw)'],
    ...LINKS.map((l) => [l.color, l.label])];
  const cats = Object.entries(DECOR_CAT_COLORS).map(([k, c]) => [c, k]);
  $('legend').innerHTML =
    `<div class="lg"><h4>Tiles</h4>${tiles.map(([c, t]) => `<div>${sw(c, esc(t))}</div>`).join('')}</div>
     <div class="lg"><h4>Entities</h4>${ents.map(([k, t]) => `<div>${sw(ENTITY_COLORS[k], t, 'dot')}</div>`).join('')}</div>
     <div class="lg"><h4>Overlays</h4>${ov.map(([c, t]) => `<div>${sw(c, esc(t))}</div>`).join('')}</div>
     <div class="lg"><h4>Decor</h4><div class="cats">${cats.map(([c, t]) => `<span>${sw(c, t)}</span>`).join(' ')}</div></div>`;

  $('search').addEventListener('input', renderList);
  $('build').textContent = DATA.built;
}

function renderList() {
  const q = $('search').value.trim().toLowerCase();
  const out = [];
  for (const F of F_ALL) {
    const items = F.ents.filter((r) => !q || [r.e.name, r.e.id, r.e.type, r.e.lock ?? ''].some((s) => s.toLowerCase().includes(q)));
    if (!items.length) continue;
    out.push(`<details ${F.visible || q ? 'open' : ''}><summary>F${F.L.num} · ${esc(F.L.d.name.replace(/^IcarusXSI Tower\s*[—-]\s*/, ''))} <span class="muted">(${items.length})</span></summary>
      ${items.map((r) => `<div class="item${state.selected === r ? ' sel' : ''}" data-f="${F.L.num - 1}" data-id="${esc(r.e.id)}">
        <span class="dot" style="background:${hex(entityColor(r.e))}"></span><span class="nm">${esc(r.e.name)}</span>
        <span class="id">${esc(r.e.id)} · c${r.e.col} r${r.e.row}</span></div>`).join('')}</details>`);
  }
  $('list').innerHTML = out.join('') || '<p class="muted">No match.</p>';
  $('list').querySelectorAll('.item').forEach((el) => el.addEventListener('click', () => {
    const rec = F_ALL[+el.dataset.f].ents.find((r) => r.e.id === el.dataset.id);
    closeDrawers(); focusEntity(rec); select(rec);
  }));
}

window.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT') return;
  if (ev.key >= '1' && ev.key <= String(F_ALL.length)) topView(+ev.key - 1);
  else if (ev.key === '0' || ev.key === 'r') { F_ALL.forEach((F) => { F.visible = true; }); applyVisibility(); resetView(); }
  else if (ev.key === 'Escape') select(null);
});

// ---------------------------------------------------------------- loop
function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  renderer.setSize(w, h); labelRenderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(container);

// Phone layout: panels become drawers, the selection becomes a bottom sheet.
const narrow = window.matchMedia('(max-width: 900px)');
function closeDrawers() {
  $('left').classList.remove('open'); $('right').classList.remove('open'); $('scrim').classList.remove('on');
}
function toggleDrawer(id) {
  const el = $(id), open = !el.classList.contains('open');
  closeDrawers();
  if (open) { el.classList.add('open'); $('scrim').classList.add('on'); }
}
function placeInfo() {
  const info = $('infosec');
  if (narrow.matches) { info.classList.add('sheet'); document.body.appendChild(info); }
  else { info.classList.remove('sheet'); $('right').prepend(info); closeDrawers(); }
}
$('mControls').addEventListener('click', () => toggleDrawer('left'));
$('mList').addEventListener('click', () => toggleDrawer('right'));
$('scrim').addEventListener('click', closeDrawers);
$('infoClose').addEventListener('click', () => select(null));
narrow.addEventListener('change', placeInfo);
placeInfo();

function tick(now) {
  if (anim) {
    const t = Math.min(1, (now - anim.t0) / anim.ms), k = t * t * (3 - 2 * t);
    controls.target.lerpVectors(anim.fromT, anim.toT, k);
    camera.position.lerpVectors(anim.fromP, anim.toP, k);
    if (t >= 1) anim = null;
  }
  controls.update();
  if (selRing.visible) selRing.rotation.y = now / 600;
  updateHover();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  requestAnimationFrame(tick);
}

buildUI();
resize();
applyWalls();
applyGap();
select(null);
resetView(true);
requestAnimationFrame(tick);

// Hooks for scripted screenshots (shoot.mjs); harmless otherwise.
window.__map = { topView, resetView, state, applyGap, applyWalls, applyVisibility, F_ALL, levels, camera, controls, select, focusEntity,
  setView(target, pos) { controls.target.set(...target); camera.position.set(...pos); controls.update(); anim = null; } };
