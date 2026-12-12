// Static tables for the viewer. Everything marked "client" was read from the
// game's own browser client; everything marked "guess" is the viewer's
// own estimate. See README.md for the full list.

export const CELL = 3.0;

// Tile legend (client: object `hl`).
export const ROLE = {
  '#': 'solid', T: 'tower', L: 'glass', W: 'window', c: 'car', v: 'van',
  '.': 'asphalt', '=': 'road', _: 'sidewalk', '^': 'steps', ',': 'dock',
  D: 'door', I: 'interior',
};

// Roles that block movement (client: set `gl`).
export const BLOCKING = new Set(['solid', 'tower', 'glass', 'window', 'car', 'van']);

// Walkable surface heights (client: object `yl`; steps ramp to 1.2 = `vl`).
export const BASE_H = { asphalt: 0, road: 0, sidewalk: 0.15, dock: 1.2, interior: 1.2 };
export const DOCK_H = 1.2;

// 4-neighbour order the client uses (`Cl`).
export const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Default interaction height when an entity has no `y` (client: `v_`).
export function defaultEntityY(e) {
  return e.type === 'door' ? 1.55 : e.type === 'terminal' ? 1.15 : 0.35;
}

// How floors connect. `lower` is on floor n, `upper` on floor n+1.
export const LINKS = [
  { kind: 'elevator', label: 'Main lobby elevator', color: 0x38bdf8,
    lower: { floor: 1, id: 'door_elevator' }, upper: { floor: 2, id: 'door_l2_elevator' } },
  { kind: 'stairwell', label: 'Stairwell', color: 0xfacc15,
    lower: { floor: 2, id: 'door_level3' }, upper: { floor: 3, id: 'door_level3' } },
  { kind: 'freight', label: 'Freight elevator', color: 0xe879f9,
    lower: { floor: 3, id: 'door_freight' }, upper: { floor: 4, id: 'door_freight' } },
];

export const ENTITY_COLORS = {
  door: 0xff9f1c,
  inspect: 0x4cc9f0,
  pickup: 0xffd60a,
  container: 0xc77dff,
  terminal: 0x06d6a0,
  workstation: 0x3a86ff,
  workstation_off: 0x64748b,
};

// Per scene style: [interior floor, solid wall, fill (deep solid mass)]
export const STYLE = {
  street:     { interior: 0xb7b0a2, solid: 0x6b6f78, tower: 0x7c8797 },
  corporate:  { interior: 0xc9bfa6, solid: 0x8a8274, tower: 0x8a8274 },
  lab:        { interior: 0xd3dae0, solid: 0x8c97a3, tower: 0x8c97a3 },
  datacenter: { interior: 0x8794a6, solid: 0x4d5868, tower: 0x4d5868 },
};

export const TILE_COLORS = {
  asphalt: 0x3d4047,
  road: 0x26282d,
  sidewalk: 0x9c9b93,
  dock: 0xb39a52,
  steps: 0xc9a63f,
  doorFloor: 0xd98b2b,
  doorPanel: 0xff9f1c,
  glass: 0x67d4ff,
  window: 0xa9d8ff,
  fill: 0x1c2027,
  car: 0xb5303a,
  van: 0xe7e5e4,
};

// Decor sizes. hx/hz are half-extents in metres, h is height, y is the base
// height above the floor (for wall- or ceiling-mounted things).
// src: 'client' = collision footprint from the client (tables `Rg`, `qV`);
//      'guess'  = picked by the viewer.
// wall: true = thin thing mounted against a wall; rotated like the client
// does (`Ld`): an offset on dx only means it hangs on an east/west wall.
export const DECOR = {
  // --- footprints from the client collision tables ---
  lamp:            { hx: .15, hz: .15, h: 4.2, src: 'client', cat: 'street' },
  newsbox:         { hx: .27, hz: .25, h: 1.1, src: 'client', cat: 'street' },
  mailbox:         { hx: .30, hz: .28, h: 1.2, src: 'client', cat: 'street' },
  hydrant:         { hx: .20, hz: .20, h: .8, src: 'client', cat: 'street' },
  trashcan:        { hx: .30, hz: .30, h: .98, src: 'client', cat: 'street' },
  meter:           { hx: .08, hz: .08, h: 1.3, src: 'client', cat: 'street' },
  dumpster:        { hx: .90, hz: .50, h: 1.3, src: 'client', cat: 'street' },
  pallets:         { hx: .60, hz: .60, h: .5, src: 'client', cat: 'storage' },
  rack:            { hx: 1.35, hz: .60, h: 2.6, src: 'client', cat: 'storage' },
  cnc_machine:     { hx: .90, hz: .90, h: 1.8, src: 'client', cat: 'machine' },
  rocket_lathe:    { hx: .85, hz: 1.25, h: 1.5, src: 'client', cat: 'machine' },
  storage_shelf:   { hx: .45, hz: .55, h: 2.0, src: 'client', cat: 'storage' },
  supply_stack:    { hx: .55, hz: .45, h: 1.2, src: 'client', cat: 'storage' },
  janitor_sink:    { hx: .45, hz: .50, h: .9, src: 'client', cat: 'furniture' },
  janitor_rack:    { hx: .65, hz: .35, h: 1.6, src: 'client', cat: 'storage' },
  breakroom_couch: { hx: 1.10, hz: .50, h: .85, src: 'client', cat: 'furniture' },
  mini_fridge:     { hx: .38, hz: .38, h: .9, src: 'client', cat: 'furniture' },
  coffee_table:    { hx: .65, hz: .40, h: .45, src: 'client', cat: 'furniture' },
  lab_bench:       { hx: 1.02, hz: .45, h: .95, src: 'client', cat: 'furniture' },
  gpu_rack:        { hx: .50, hz: .52, h: 2.0, src: 'client', cat: 'tech' },
  oscilloscope:    { hx: .38, hz: .30, h: .35, y: .95, src: 'client', cat: 'tech' },
  solder_station:  { hx: .36, hz: .28, h: .3, y: .95, src: 'client', cat: 'tech' },
  lab_coat_rack:   { hx: .30, hz: .32, h: 1.8, src: 'client', cat: 'furniture' },
  drink_crate:     { hx: .55, hz: .42, h: .6, src: 'client', cat: 'storage' },
  freight_cage:    { hx: 1.12, hz: .98, h: 2.4, src: 'client', cat: 'storage' },
  dc_rack:         { hx: .58, hz: .58, h: 2.2, src: 'client', cat: 'tech' },
  san_array:       { hx: .72, hz: .55, h: 2.0, src: 'client', cat: 'tech' },
  chiller_unit:    { hx: .95, hz: .85, h: 2.0, src: 'client', cat: 'machine' },
  guard_station:   { hx: .95, hz: .50, h: 1.1, src: 'client', cat: 'furniture' },
  seedbox_rack:    { hx: .62, hz: .55, h: 2.0, src: 'client', cat: 'tech' },
  noc_monitor_wall:{ hx: 1.20, hz: .22, h: 1.8, y: .6, src: 'client', cat: 'tech', wall: true },

  // --- viewer estimates ---
  sec_camera:        { hx: .18, hz: .18, h: .25, y: 3.0, src: 'guess', cat: 'security' },
  sign_dock:         { hx: .70, hz: .06, h: .6, y: 2.2, src: 'guess', cat: 'sign', wall: true },
  beerocracy_poster: { hx: .45, hz: .04, h: .7, y: 1.0, src: 'guess', cat: 'sign', wall: true },
  hacker_monitor:    { hx: .30, hz: .20, h: .4, y: .8, src: 'guess', cat: 'tech', wall: true },
  elevator_surround: { hx: 1.40, hz: .15, h: 3.0, src: 'guess', cat: 'structure', wall: true },
  lobby_bench:       { hx: 1.00, hz: .30, h: .45, src: 'guess', cat: 'furniture' },
  lobby_plant:       { hx: .30, hz: .30, h: 1.4, src: 'guess', cat: 'plant' },
  ceiling_panel:     { hx: 1.20, hz: 1.20, h: .05, y: 3.6, src: 'guess', cat: 'ceiling' },
  fluorescent_strip: { hx: 1.20, hz: .12, h: .06, y: 3.5, src: 'guess', cat: 'ceiling' },
  hallway_bulletin:  { hx: .70, hz: .05, h: .9, y: 1.1, src: 'guess', cat: 'sign', wall: true },
  water_cooler:      { hx: .20, hz: .20, h: 1.2, src: 'guess', cat: 'furniture' },
  breakroom_counter: { hx: 1.30, hz: .35, h: .9, src: 'guess', cat: 'furniture' },
  breakroom_microwave:{ hx: .30, hz: .22, h: .3, y: .9, src: 'guess', cat: 'furniture' },
  breakroom_chair:   { hx: .25, hz: .25, h: .85, src: 'guess', cat: 'furniture' },
  office_desk:       { hx: 1.00, hz: .45, h: .75, src: 'guess', cat: 'furniture' },
  office_chair:      { hx: .30, hz: .30, h: .9, src: 'guess', cat: 'furniture' },
  whiteboard:        { hx: .90, hz: .05, h: 1.1, y: .9, src: 'guess', cat: 'sign', wall: true },
  west_window:       { hx: 1.40, hz: .08, h: 2.2, y: .6, src: 'guess', cat: 'structure', wall: true },
  seattle_skyline:   { hx: 1.20, hz: .05, h: 1.0, y: 1.2, src: 'guess', cat: 'sign', wall: true },
  cubicle_partition: { hx: 1.40, hz: .05, h: 1.3, src: 'guess', cat: 'furniture' },
  cubicle_desk:      { hx: .80, hz: .40, h: .75, src: 'guess', cat: 'furniture' },
  cubicle_monitor:   { hx: .30, hz: .08, h: .35, y: .75, src: 'guess', cat: 'tech' },
  cubicle_chair:     { hx: .30, hz: .30, h: .9, src: 'guess', cat: 'furniture' },
  concrete_stair:    { hx: 1.40, hz: 1.40, h: .4, src: 'guess', cat: 'structure' },
  iron_rail:         { hx: .05, hz: 1.40, h: 1.0, src: 'guess', cat: 'structure' },
  emergency_light:   { hx: .25, hz: .08, h: .12, y: 2.8, src: 'guess', cat: 'security', wall: true },
  cable_tray:        { hx: 1.30, hz: .20, h: .08, y: 3.2, src: 'guess', cat: 'ceiling' },
  antistatic_mat:    { hx: 1.10, hz: .70, h: .02, src: 'guess', cat: 'floor' },
  pegboard:          { hx: .90, hz: .04, h: 1.2, y: .9, src: 'guess', cat: 'sign', wall: true },
  status_led_strip:  { hx: 1.20, hz: .05, h: .06, y: 2.4, src: 'guess', cat: 'tech' },
  cooling_pipe:      { hx: .15, hz: 1.30, h: .3, y: 2.8, src: 'guess', cat: 'machine' },
  security_cage:     { hx: .10, hz: 1.40, h: 2.6, src: 'guess', cat: 'security' },
  mantrap_frame:     { hx: 1.40, hz: .12, h: 2.6, src: 'guess', cat: 'security' },
  dc_signage:        { hx: .70, hz: .05, h: .4, y: 2.4, src: 'guess', cat: 'sign' },
};
export const DECOR_FALLBACK = { hx: .4, hz: .4, h: .8, src: 'guess', cat: 'other' };

export const DECOR_CAT_COLORS = {
  street: 0x94a3b8, storage: 0xa16207, machine: 0x7c3aed, furniture: 0x9a7b5a,
  tech: 0x1e3a8a, security: 0xdc2626, sign: 0xf472b6, structure: 0x9ca3af,
  plant: 0x16a34a, ceiling: 0xe5e7eb, floor: 0x0f766e, other: 0x78716c,
};
// Categories hidden unless "ceiling fixtures" is on (they sit above head height).
export const CEILING_CATS = new Set(['ceiling']);
