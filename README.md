# Hushcon CTF 2026: 3D map viewer

`index.html` is one self-contained page (level data, three.js r171 and the viewer code all
inlined). Open it straight from disk; it makes no network requests.

## Regenerate

```sh
cd map3d
npm install              # once: three, esbuild (and playwright, only for shoot.mjs)
node build.mjs           # reads ../site/text_l{1..4}_level.json, writes index.html
node build.mjs /other/dir   # same, reading the four level files from another folder
```

Source: `src/viewer.js` (scene and UI), `src/config.js` (tile legend, colours, link table,
decor sizes), `src/style.css`, `src/template.html`. `build.mjs` drops `stickers` and
inlines everything else the viewer needs. Floor alignment is recomputed from the link
entities on every load, so a changed map re-aligns itself as long as the six link
entity ids still exist.

The level files are not in this repo. They are the game's level JSON for floors 1–4
(`text_l1_level.json` … `text_l4_level.json`); the built `index.html` already contains
their layout fields.

`node shoot.mjs` takes check screenshots into `shots/` (headless Chromium via Playwright,
`npx playwright install chromium` first). `node shoot-mobile.mjs [url]` runs the phone
checks (iPhone-sized portrait and landscape): drawers, tap to select, list jump, one-finger
orbit and pinch zoom.

## Phones

Below 900 px wide the 3D view fills the screen. **Floors** and **Entities** open as
drawers. Tapping a marker, prop or tile shows its details in a bottom sheet, or in a side
panel on a landscape phone. One finger orbits, two fingers pan and pinch-zoom.

## Floor alignment

Floors are stacked in number order (F1 at the bottom). Each floor is slid by whole cells
so that the cell of its link entity is directly above the cell of the matching entity on
the floor below. With a chain of one link per floor pair, all three can be vertical at
once.

| Floor | Offset x, z (m) | In cells | Aligned on |
|---|---|---|---|
| F1 `l1_alley` | 0, 0 | 0, 0 | reference |
| F2 `l2_arrival` | -12, -24 | -4, -8 | `door_l2_elevator` (c13 r29) over F1 `door_elevator` (c9 r21) |
| F3 `l3_arrival` | +15, -21 | +5, -7 | `door_level3` (c10 r0) over F2 `door_level3` (c19 r1) |
| F4 `l4_arrival` | +3, -39 | +1, -13 | `door_freight` (c20 r35) over F3 `door_freight` (c16 r29) |

dx/dz are ignored for alignment. The only link entity that has one is F1 `door_elevator`
(dx -0.12), so that shaft leans by 12 cm. World coordinates shown in the viewer are in
F1's frame (game x/z plus the floor's offset). Vertical gap defaults to 22 m (slider 0–45).

## Taken from the level data

Grid and tile roles, cell size and centres, all entity positions (col/row/dx/dz/y), decor
positions and offsets, camera zones, combat zone, guards with facing, spawn/respawn with yaw.

## Read from the game's browser client

- Tile legend (`hl`), blocking set (`gl`), floor heights (`yl`: road/asphalt 0, sidewalk
  0.15, dock/interior 1.2), steps as four 0.3 m risers toward the adjacent dock tile (`wl`),
  door height = highest 4-neighbour (`Tl`).
- Glass with interior directly north is walkable in its north 72%; the pane fills the
  south 28% (`Tl`). The viewer draws it that way: F1 lobby front (r23), the F3 glass-room
  south wall, the F4 mantrap (r28) and the F4 row-8 glass.
- Entity height = `y` (default door 1.55, terminal 1.15, else 0.35) + floor height at the
  cell (`b_`/`v_`).
- Player forward vector = (sin yaw, -cos yaw), so yaw 0 faces north (−z). Used for spawn arrows.
- Decor footprints for 30 of the 64 decor kinds in the levels, from the client's collision tables (`Rg`, `qV`): lamp,
  newsbox, mailbox, hydrant, trashcan, meter, pallets, rack, cnc_machine, rocket_lathe,
  storage_shelf, supply_stack, janitor_sink, janitor_rack, breakroom_couch, mini_fridge,
  coffee_table, lab_bench, gpu_rack, oscilloscope, solder_station, lab_coat_rack,
  drink_crate, freight_cage, dc_rack, san_array, chiller_unit, guard_station,
  seedbox_rack, noc_monitor_wall (and dumpster, which no level places as decor). These are
  collision boxes, drawn unrotated, as the client uses them.
- Street-level tower walls are 6 m tall in the client; the street's perimeter brick is
  14–22 m.

## Approximated or guessed

- Wall height: 2.2 m above the 1.2 m floor by default (slider), not the client's 6 m, so
  you can see into rooms from above. No ceilings.
- Solid/tower cells that do not touch walkable space are drawn as a dark slab ("solid
  mass") rather than full-height walls.
- Prop heights for every kind, plus the footprint and mounting height of the 34 kinds the
  client tables don't cover (sec_camera, whiteboard, office_desk, cubicle_*, ceiling_panel,
  cable_tray, mantrap_frame, security_cage and so on; see `DECOR` in `src/config.js`,
  `src: 'guess'`). These are rotated a quarter turn when offset on dx only, as the client
  does for props (`Ld`).
- Door panels: a 0.35 m slab across the cell, along whichever wall the door sits in.
- Cars and the van: one box per run of `c`/`v` cells, inset 0.35 m per side, 70% opaque.
  The whole cell blocks movement in the game.
- Ceiling-level props (ceiling_panel, fluorescent_strip, cable_tray) are hidden by default.

## Level data that looked odd

- Markers drawn at a wall face (the panel says so): F2 `prop_shiba_portrait` (c22 r29) is
  on a `#` tile, and its dx -1.2 still lands inside that cell. The F2 whiteboards (c15
  r7/11/14/17) are decor on `#` cells. Wall-hung things, but the wall box would hide them.
- Door entities not on `D` tiles: F1 `door_lobby` is on glass (c5 r23) and F1
  `door_dist_exit` is on an interior tile (c5 r13).
- `D` tiles with no door entity (plain doorways, no lock data): F3 c11 r4, c15 r9, c6 r12,
  c22 r12, c6 r21, c15 r21; F4 c11 r8, c20 r8, c28 r8, c9 r15, c20 r23, c13 r32, c27 r32.
- F1 `door_elevator` is an `inspect` entity, not a door, on an interior tile against the
  lobby's east tower wall. F1 has no elevator cab cells. F2's cab is c10–12 r28–30 (F2
  spawn is inside it) with the door at c13.
- Offsets that move a point into the next cell: F1 `prop_elevator_up` (into r20), F2
  elevator buttons (into c10).
- The F1 van entities (`prop_van`, `pickup_lockpick`) are on `v` tiles; dz 1.2 puts the van
  container at its rear doors.
- The client marks the F3→F4 freight ride as "up" while in-game text says it "drops
  toward the datacenter floors". Floors are stacked by number regardless.

## Viewer hooks

`window.__map` exposes `topView(i)`, `resetView()`, `select()`, `focusEntity()`,
`setView()` and the state, for `shoot.mjs`. Keys: 1–4 top view of a floor, 0/r all floors,
Esc clears the selection.
