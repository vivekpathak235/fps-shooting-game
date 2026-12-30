// Combat locations: the places worth fighting over.
//
// Each one is placed by hand on the road network rather than scattered, so a
// player following a road runs into them in a sensible order: a checkpoint on
// the way out of the valley, a watchtower over the crags track, a camp in the
// forest, a settlement on the plains highway, a bunker on the alpine approach,
// ruins on the ridgeline road, a depot and an abandoned convoy.
//
// Every site is open on at least two sides - the road side plus a flank - and
// every site has cover that reads at eye level: sandbag nests, jersey
// barriers, crates, rubble, walls you can put your back to.
//
// Geometry is built through the world's own box() helper, so colliders,
// raycast targets and the static batching pass all keep working.

import * as THREE from 'three';

// x, z is the site origin; rotY turns the whole site. pad is the radius of
// flat ground levelled under it, so nothing is built on a slope.
export const SITES = [
  { id: 'checkpoint-valley', name: 'Valley Checkpoint', kind: 'checkpoint', x: 46, z: 190, rotY: 0.06, pad: 34 },
  { id: 'checkpoint-forest', name: 'Blackpine Checkpoint', kind: 'checkpoint', x: -236, z: -200, rotY: 0.6, pad: 32 },
  { id: 'watchtower-crags', name: 'Crags Watchtower', kind: 'watchtower', x: -376, z: 108, rotY: -0.4, pad: 30 },
  { id: 'camp-forest', name: 'Blackpine Camp', kind: 'camp', x: -366, z: -292, rotY: 0.9, pad: 34 },
  { id: 'settlement-plains', name: 'Plains Settlement', kind: 'settlement', x: 374, z: 660, rotY: 0.3, pad: 38 },
  { id: 'bunker-alpine', name: 'Alpine Bunker', kind: 'bunker', x: 276, z: -292, rotY: -0.5, pad: 32 },
  { id: 'ruins-ridge', name: 'Ridgeline Ruins', kind: 'ruins', x: 596, z: 252, rotY: 0.7, pad: 34 },
  { id: 'depot-ridge', name: 'Ridge Depot', kind: 'depot', x: 326, z: 122, rotY: -0.35, pad: 34 },
  { id: 'convoy-crags', name: 'Abandoned Convoy', kind: 'convoy', x: -212, z: 84, rotY: 0.5, pad: 32 },
  { id: 'rolled-plains', name: 'Rolled Truck', kind: 'rolled', x: 104, z: 128, rotY: 1.1, pad: 28 },
];

export function buildSites(ctx) {
  const { box, M } = ctx;
  const out = [];

  for (const site of SITES) {
    const y = ctx.ground(site.x, site.z);
    // turn the site so its front (local +z) faces the road the player arrives on
    const near = ctx.nearestRoad ? ctx.nearestRoad(site.x, site.z) : null;
    const face = near
      ? Math.atan2(near.x - site.x, near.z - site.z) + (site.faceOffset || 0)
      : site.rotY;
    const c = Math.cos(face);
    const s = Math.sin(face);
    // local -> world, with the site's own rotation baked into each piece
    const add = (lx, ly, lz, w, h, d, mat, opts = {}) => {
      const wx = site.x + lx * c + lz * s;
      const wz = site.z - lx * s + lz * c;
      const { under, ...rest } = opts;
      const mesh = box(w, h, d, wx, y + ly, wz, mat, { ...rest, rotY: (opts.rotY || 0) + face });
      // A roof slab's underside shares the top's material, and a down-facing face
      // gets almost no light, so it reads as a hole in the model. Give the bottom
      // face (group 3 of a box) its own constant-term material: local to roofs,
      // no change to the hemisphere light or any other surface.
      if (under && mesh) {
        const u = mat === M.metal ? M.metalUnder : mat === M.concrete ? M.concreteUnder : M.roofUnder;
        if (u) mesh.material = [mat, mat, mat, u, mat, mat];
      }
      return mesh;
    };
    const at = (lx, lz) => ({ x: site.x + lx * c + lz * s, z: site.z - lx * s + lz * c });

    const builders = { checkpoint, watchtower, camp, settlement, bunker, ruins, depot, convoy, rolled };
    const build = builders[site.kind];
    const road = ctx.nearestRoad ? ctx.nearestRoad(site.x, site.z) : null;
    if (build) build({ add, at, y, M, box, road, ground: ctx.ground, site });

    out.push({ ...site, y: +y.toFixed(1) });
  }
  return out;
}

// --- shared pieces ---------------------------------------------------------

// A stack of sandbags: three courses, each course inset, so it reads as a
// filled bag wall instead of a box.
function sandbagWall(add, M, lx, lz, len, rotY = 0, h = 1.05) {
  const bag = 0.62;
  const rows = Math.max(2, Math.round(h / 0.3));
  const n = Math.max(2, Math.round(len / bag));
  for (let r = 0; r < rows; r++) {
    const yy = 0.15 + r * 0.3;
    const inset = r * 0.06;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * bag;
      const jitter = ((i * 37 + r * 17) % 7) / 7 - 0.5;
      add(
        lx + Math.cos(rotY) * off + Math.sin(rotY) * (jitter * 0.1 - inset * 0.3),
        yy,
        lz - Math.sin(rotY) * off + Math.cos(rotY) * (jitter * 0.1 - inset * 0.3),
        bag * 1.02,
        0.3,
        bag * 0.62,
        M.sandbag,
        { rotY: rotY + jitter * 0.08, collide: r === 0, shadow: r > 0, tile: 1.1 }
      );
    }
  }
}

// Jersey barrier: a heavy concrete base with a narrower top, the shape you can
// crouch behind.
function barrier(add, M, lx, lz, rotY = 0) {
  add(lx, 0.28, lz, 2.4, 0.56, 0.8, M.concrete, { rotY, tile: 1.6 });
  add(lx, 0.72, lz, 2.2, 0.34, 0.5, M.concrete, { rotY, tile: 1.6, collide: false });
}

// A crate you can shoot over and hide behind.
function crate(add, M, lx, lz, size = 0.9, rotY = 0) {
  add(lx, size / 2 + 0.02, lz, size, size, size, M.wood, { rotY, tile: 1 });
}

function barrel(add, M, lx, lz, rotY = 0) {
  add(lx, 0.45, lz, 0.6, 0.9, 0.6, M.metalDark, { rotY, tile: 1.2 });
  add(lx, 0.92, lz, 0.52, 0.06, 0.52, M.metal, { rotY, tile: 1, collide: false, shadow: false });
}

function ladder(add, M, lx, lz, h, rotY = 0) {
  const rungs = Math.max(3, Math.round(h / 0.4));
  for (let i = 0; i < rungs; i++) {
    add(lx, 0.2 + i * (h / rungs), lz, 0.7, 0.06, 0.06, M.metalDark, { rotY, collide: false, shadow: false });
  }
  for (const side of [-1, 1]) {
    const ox = Math.cos(rotY) * side * 0.34;
    const oz = -Math.sin(rotY) * side * 0.34;
    add(lx + ox, h / 2, lz + oz, 0.06, h, 0.06, M.metalDark, { rotY, collide: false, shadow: false });
  }
}

// --- sites -----------------------------------------------------------------

function checkpoint({ add, M, box, road, ground }) {
  // gate hut, set back from the road on the east side
  const hw = 4.2;
  const hd = 3.4;
  const hh = 2.9;
  const hx = 4.6;
  add(hx, 0.1, 0, hw + 0.5, 0.2, hd + 0.5, M.concrete, { collide: false, tile: 3, shadow: false });
  add(hx, hh / 2, -hd / 2, hw, hh, 0.28, M.concrete, { tile: 2.2 });
  add(hx, hh / 2, hd / 2, hw, hh, 0.28, M.concrete, { tile: 2.2 });
  add(hx - hw / 2, hh / 2, 0, 0.28, hh, hd, M.concrete, { tile: 2.2 });
  add(hx + hw / 2, hh / 2, 0, 0.28, hh, hd, M.concrete, { tile: 2.2 });
  add(hx, hh + 0.14, 0, hw + 0.6, 0.28, hd + 0.6, M.concrete, { tile: 3, collide: false });
  // door, window and sign on the road-facing side, so it reads as a manned post
  add(hx - 1.1, 1.85, hd / 2 + 0.02, 1.6, 0.95, 0.1, M.glass, { collide: false, shadow: false });
  add(hx + 1.1, 1.05, hd / 2 + 0.02, 1.0, 2.1, 0.12, M.metalDark, { collide: false, shadow: false });
  add(hx + 1.1, 2.18, hd / 2 + 0.05, 1.2, 0.12, 0.1, M.metalDark, { collide: false, shadow: false });
  add(hx + 1.1, 0.03, hd / 2 + 0.55, 1.6, 0.06, 1.0, M.concrete, { collide: false, shadow: false, tile: 1.6 });
  // sign board on two posts beside the door, facing the road
  add(hx - 0.2, 2.55, hd / 2 + 0.9, 2.2, 0.6, 0.1, M.wood, { collide: false, shadow: false, tile: 1.2 });
  add(hx - 1.2, 1.75, hd / 2 + 0.9, 0.08, 1.5, 0.08, M.metalDark, { collide: false, shadow: false });
  add(hx + 0.8, 1.75, hd / 2 + 0.9, 0.08, 1.5, 0.08, M.metalDark, { collide: false, shadow: false });
  // the gate stands on the road itself, not at the site origin: a post at the
  // shoulder, a beam hinged on it across the carriageway at waist height, and
  // a counterweight on the short end
  if (road) {
    const gy = ground(road.x, road.z);
    const px = -road.dir[1];
    const pz = road.dir[0];
    const yaw = Math.atan2(-road.dir[0], -road.dir[1]);
    const half = road.width * 0.5;
    box(0.3, 1.9, 0.3, road.x + px * (half + 1.1), gy + 0.95, road.z + pz * (half + 1.1), M.metalDark, { tile: 1 });
    box(0.46, 0.18, 0.46, road.x + px * (half + 1.1), gy + 1.9, road.z + pz * (half + 1.1), M.metal, { collide: false, shadow: false });
    box(road.width + 2.4, 0.16, 0.16, road.x + px * 0.2, gy + 1.26, road.z + pz * 0.2, M.metal, { rotY: yaw, collide: false, shadow: false, tile: 1.4 });
    box(1.5, 0.32, 0.26, road.x - px * (half + 0.4), gy + 1.26, road.z - pz * (half + 0.4), M.metalDark, { rotY: yaw, collide: false, shadow: false });
  }
  // barriers staggered along the road so vehicles slow but can pass
  barrier(add, M, -5.0, 2.6, 0.05);
  barrier(add, M, -1.2, 2.8, 0.02);
  barrier(add, M, 3.2, -2.9, 0.02);
  // sandbag nests covering both approaches
  sandbagWall(add, M, -8.5, -3.2, 3.2, 0.2, 1.15);
  sandbagWall(add, M, 1.0, -4.4, 2.6, -0.3, 1.0);
  sandbagWall(add, M, 8.8, 3.4, 2.4, 0.1, 0.9);
  crate(add, M, 7.6, -3.0, 0.9);
  crate(add, M, 8.5, -2.2, 0.8, 0.4);
  barrel(add, M, -7.4, 1.2);
  // a light pole so the place reads from the road
  add(-9.5, 2.6, 4.6, 0.14, 5.2, 0.14, M.metalDark, { collide: false });
  add(-9.5, 5.2, 4.6, 0.7, 0.12, 0.5, M.metal, { collide: false, shadow: false });
}

function watchtower({ add, M }) {
  const leg = 0.34;
  const half = 1.9;
  const top = 7.4;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      add(sx * half, top / 2, sz * half, leg, top, leg, M.woodDark, { tile: 1.4 });
    }
  }
  // cross bracing
  for (let i = 0; i < 3; i++) {
    const yy = 1.2 + i * 2.2;
    add(0, yy, -half, half * 2, 0.16, 0.16, M.woodDark, { collide: false, shadow: false, tile: 1.4 });
    add(0, yy, half, half * 2, 0.16, 0.16, M.woodDark, { collide: false, shadow: false, tile: 1.4 });
    add(-half, yy, 0, 0.16, 0.16, half * 2, M.woodDark, { collide: false, shadow: false, tile: 1.4 });
    add(half, yy, 0, 0.16, 0.16, half * 2, M.woodDark, { collide: false, shadow: false, tile: 1.4 });
  }
  // three decks with railings
  for (const dy of [2.4, 4.9, top]) {
    add(0, dy, 0, half * 2 + 0.5, 0.2, half * 2 + 0.5, M.wood, { tile: 1.6 });
    for (const [px, pz, pw, pd] of [
      [0, half + 0.2, half * 2 + 0.5, 0.12],
      [0, -half - 0.2, half * 2 + 0.5, 0.12],
      [half + 0.2, 0, 0.12, half * 2 + 0.5],
      [-half - 0.2, 0, 0.12, half * 2 + 0.5],
    ]) {
      add(px, dy + 0.55, pz, pw, 0.9, pd, M.wood, { collide: false, shadow: false, tile: 1.4 });
    }
  }
  // roof
  add(0, top + 2.4, 0, half * 2 + 0.9, 0.16, half * 2 + 0.9, M.metal, { collide: false, tile: 2 , under: true });
  for (const sx of [-1, 1]) add(sx * (half + 0.2), top + 1.5, 0, 0.14, 1.9, 0.14, M.metalDark, { collide: false, shadow: false });
  // ladder up the outside
  ladder(add, M, -half - 0.35, 0, top, Math.PI / 2);
  // cover at the base
  sandbagWall(add, M, 3.4, 2.0, 3.0, 0.15, 1.05);
  crate(add, M, -3.4, 2.6, 0.9);
  crate(add, M, -3.1, 1.6, 0.7, 0.5);
  barrel(add, M, 3.2, -2.6);
}

function camp({ add, M }) {
  // three tents in a rough arc, open sides facing the track
  const tents = [
    [-5.2, 1.5, 2.2],
    [4.6, 2.4, 2.0],
    [0.2, -5.4, 1.9],
  ];
  for (const [tx, tz, size] of tents) {
    // an A-frame: two panels meeting at a ridge that runs along the site's x
    const h = size * 0.62;
    const half = size / 2;
    const slope = Math.atan2(h, half);
    const len = size * 1.3;
    const panel = half * 1.02;
    // tilt about the tent's own ridge first, then yaw: YXZ keeps the two
    // panels meeting at a ridge instead of crossing into an X
    const pa = add(tx, h / 2, tz - half / 2, len, 0.12, panel, M.woodDark, { rotX: -slope, tile: 1.6 , under: true });
    const pb = add(tx, h / 2, tz + half / 2, len, 0.12, panel, M.woodDark, { rotX: slope, tile: 1.6 , under: true });
    if (pa) pa.rotation.order = 'YXZ';
    if (pb) pb.rotation.order = 'YXZ';
    // back wall and a bed roll inside
    add(tx - len / 2 + 0.1, h / 3, tz, 0.14, h * 0.66, size * 0.8, M.woodDark, { collide: false, tile: 1.4 });
    add(tx + 0.4, 0.22, tz + 0.2, 1.6, 0.28, 0.7, M.wood, { collide: false, shadow: false, tile: 1.2 });
  }
  // fire ring of stones, with logs around it
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add(Math.cos(a) * 1.05, 0.16, Math.sin(a) * 1.05, 0.42, 0.32, 0.42, M.rockLow, { rotY: a, tile: 0.8 });
  }
  add(0, 0.12, 0, 0.9, 0.14, 0.9, M.dirt, { collide: false, shadow: false, tile: 1 });
  add(1.9, 0.3, 0.4, 1.8, 0.34, 0.34, M.wood, { rotY: 0.4, tile: 1.2 });
  add(-1.7, 0.3, -0.6, 1.6, 0.32, 0.32, M.wood, { rotY: -0.3, tile: 1.2 });
  // supply crates and a fuel barrel, stacked as cover
  crate(add, M, 6.2, -1.8, 1.0, 0.2);
  crate(add, M, 6.2, -1.8, 0.9, 0.5);
  add(6.2, 1.35, -1.8, 0.85, 0.85, 0.85, M.wood, { rotY: 0.9, tile: 1 });
  crate(add, M, 5.4, -2.9, 0.8, -0.3);
  barrel(add, M, -6.6, -2.2);
  barrel(add, M, -6.2, -3.0, 0.6);
  // a low sandbag wall on the open side
  sandbagWall(add, M, 0.5, 5.6, 3.4, 0.05, 1.0);
}

function settlement({ add, M }) {
  // four huts around a small square, each with a door and a window, gaps
  // between them so the square can be entered from any side
  const huts = [
    [-8.6, -1.0, 0],
    [7.2, -2.2, 0],
    [-1.4, 8.8, 0],
    [2.2, -9.2, 0],
  ];
  for (const [hx, hz, ry] of huts) {
    const w = 4.6;
    const d = 3.8;
    const h = 2.7;
    add(hx, 0.08, hz, w + 0.4, 0.16, d + 0.4, M.concrete, { rotY: ry, collide: false, shadow: false, tile: 3 });
    add(hx, h / 2, hz - d / 2, w, h, 0.24, M.concrete, { rotY: ry, tile: 2.2 });
    add(hx, h / 2, hz + d / 2, w, h, 0.24, M.concrete, { rotY: ry, tile: 2.2 });
    add(hx - w / 2, h / 2, hz, 0.24, h, d, M.concrete, { rotY: ry, tile: 2.2 });
    add(hx + w / 2, h / 2, hz, 0.24, h, d, M.concrete, { rotY: ry, tile: 2.2 });
    // pitched roof
    const ra = add(hx, h + 0.42, hz - d * 0.23, w + 0.7, 0.14, d * 0.56, M.woodDark, { rotX: 0.42, tile: 1.8 , under: true });
    const rb = add(hx, h + 0.42, hz + d * 0.23, w + 0.7, 0.14, d * 0.56, M.woodDark, { rotX: -0.42, tile: 1.8 , under: true });
    if (ra) ra.rotation.order = 'YXZ';
    if (rb) rb.rotation.order = 'YXZ';
    // ridge cap closes the seam so no slab can read as detached
    add(hx, h + 0.86, hz, w + 0.8, 0.16, 0.36, M.woodDark, { collide: false, shadow: false, tile: 1.4 , under: true });
    // window, doorway and a crate on the road-facing side
    add(hx - 1.1, 1.7, hz + d / 2 + 0.16, 1.0, 0.8, 0.08, M.glass, { rotY: ry, collide: false, shadow: false });
    add(hx + 1.0, 1.0, hz + d / 2 + 0.16, 1.1, 2.0, 0.1, M.woodDark, { rotY: ry, collide: false, shadow: false });
    add(hx + 1.0, 0.04, hz + d / 2 + 0.7, 1.4, 0.08, 0.9, M.wood, { rotY: ry, collide: false, shadow: false, tile: 1.4 });
    crate(add, M, hx + 1.9, hz + d / 2 + 0.8, 0.8, ry);
  }
  // well in the middle: stone ring, posts, roof
  add(0, 0.45, 0, 1.5, 0.9, 1.5, M.concrete, { tile: 1.6 });
  add(0, 0.92, 0, 1.7, 0.14, 1.7, M.concrete, { collide: false, tile: 1.6 });
  for (const sx of [-1, 1]) add(sx * 0.75, 1.9, 0, 0.14, 1.9, 0.14, M.woodDark, { collide: false });
  add(0, 2.85, 0, 2.0, 0.12, 1.4, M.woodDark, { collide: false, tile: 1.6 , under: true });
  // fence line along the road side, with a gap for the square
  for (let i = 0; i < 6; i++) {
    add(-12 + i * 2.2, 0.6, 11.5, 0.14, 1.2, 0.14, M.woodDark, { collide: false, tile: 1.2 });
  }
  add(-6.5, 0.9, 11.5, 10.4, 0.1, 0.1, M.wood, { collide: false, shadow: false, tile: 1.2 });
  add(-6.5, 0.5, 11.5, 10.4, 0.1, 0.1, M.wood, { collide: false, shadow: false, tile: 1.2 });
  sandbagWall(add, M, 10.5, 5.0, 2.8, -0.4, 1.0);
  barrel(add, M, -10.5, -6.0);
  barrel(add, M, -9.6, -6.6, 0.5);
}

function bunker({ add, M }) {
  const w = 7.0;
  const d = 5.4;
  const h = 2.6;
  const t = 0.5;
  add(0, 0.1, 0, w + 0.8, 0.2, d + 0.8, M.concrete, { collide: false, tile: 3, shadow: false });
  // back and sides, low and thick
  add(0, h / 2, -d / 2, w, h, t, M.concrete, { tile: 2.4 });
  add(-w / 2, h / 2, 0, t, h, d, M.concrete, { tile: 2.4 });
  add(w / 2, h / 2, 0, t, h, d, M.concrete, { tile: 2.4 });
  // front wall split by a firing slit at chest height
  add(-2.1, h / 2, d / 2, w / 2 - 1.4, h, t, M.concrete, { tile: 2.4 });
  add(2.1, h / 2, d / 2, w / 2 - 1.4, h, t, M.concrete, { tile: 2.4 });
  add(0, 1.05, d / 2, 3.0, 0.9, t, M.concrete, { tile: 2.4 });
  add(0, 2.28, d / 2, 3.0, 0.62, t, M.concrete, { tile: 2.4 });
  // roof slab, thicker at the front
  add(0, h + 0.35, 0, w + 1.0, 0.7, d + 0.8, M.concrete, { tile: 3 , under: true });
  // entrance tunnel at the back, open
  add(0, 1.0, -d / 2 - 1.6, 2.0, 2.0, 0.3, M.concrete, { collide: false, tile: 2.4 });
  for (const sx of [-1, 1]) add(sx * 1.4, 1.0, -d / 2 - 1.6, 0.3, 2.0, 3.2, M.concrete, { tile: 2.4 });
  add(0, 2.15, -d / 2 - 1.6, 3.1, 0.3, 3.4, M.concrete, { tile: 2.4 });
  // sandbags on the roof and around the slit
  sandbagWall(add, M, -3.4, d / 2 + 0.6, 2.6, 0.0, 0.9);
  sandbagWall(add, M, 3.4, d / 2 + 0.6, 2.6, 0.0, 0.9);
  add(0, h + 0.95, -1.2, 4.0, 0.6, 0.7, M.sandbag, { collide: false, shadow: false, tile: 1.2 });
  crate(add, M, -4.8, 2.6, 0.85);
}

function ruins({ add, M }) {
  // broken walls of a roofless building, heights varied so the skyline reads
  // as damage rather than a box
  const walls = [
    [-6.0, 0, 0.36, 9.0, [2.2, 1.1, 0.7]],
    [6.0, 0, 0.36, 9.0, [0.8, 1.6, 2.4]],
    [0, -6.4, 0.36, 8.0, [1.4, 2.6, 0.6]],
    [0, 6.4, 0.36, 8.0, [0.9, 0.5, 1.9]],
  ];
  // north and south walls run along x, east and west along z
  for (const [cx, cz, t, len, hs] of walls) {
    const alongX = len > t && Math.abs(cx) <= Math.abs(cz);
    let cursor = -len / 2;
    for (const h of hs) {
      const seg = len / hs.length;
      if (h > 0.05) {
        if (alongX) add(cx + cursor + seg / 2, h / 2, cz, seg * 0.96, h, t, M.concrete, { tile: 2.2 });
        else add(cx, h / 2, cz + cursor + seg / 2, t, h, seg * 0.96, M.concrete, { tile: 2.2 });
      }
      cursor += seg;
    }
  }
  // a standing arch fragment
  for (const sx of [-1, 1]) add(8.6, 1.6, -4.2 + sx * 1.6, 0.5, 3.2, 0.5, M.concrete, { tile: 2.2 });
  add(8.6, 3.35, -4.2, 0.5, 0.5, 3.6, M.concrete, { tile: 2.2 });
  // rubble piles as cover
  for (const [rx, rz, rs] of [
    [-2.4, 1.8, 1.5],
    [2.8, -2.6, 1.2],
    [5.2, 3.4, 1.0],
    [-6.8, -3.2, 0.9],
  ]) {
    add(rx, rs * 0.22, rz, rs * 1.6, rs * 0.5, rs * 1.4, M.rockLow, { rotY: rx * 0.3, tile: 1.2 });
    add(rx + 0.6, rs * 0.55, rz - 0.3, rs * 0.7, rs * 0.6, rs * 0.7, M.rockLow, { rotY: rz * 0.2, tile: 1.2 });
  }
  // half-buried column and a fallen slab
  add(-8.4, 0.9, 3.6, 0.7, 1.8, 0.7, M.concrete, { rotZ: 0.1, tile: 2 });
  add(1.2, 0.3, 4.6, 3.2, 0.3, 1.8, M.concrete, { rotY: 0.4, rotZ: 0.08, tile: 2 });
  sandbagWall(add, M, -3.0, -4.6, 2.4, 0.1, 0.9);
}

function depot({ add, M }) {
  // a long store shed beside the road, roller door open, loading dock in front
  const w = 14;
  const d = 9;
  const h = 4.2;
  add(0, 0.12, 0, w + 0.8, 0.24, d + 0.8, M.concrete, { collide: false, tile: 3, shadow: false });
  add(0, h / 2, -d / 2, w, h, 0.4, M.concrete, { tile: 2.6 });
  add(-w / 2, h / 2, 0, 0.4, h, d, M.concrete, { tile: 2.6 });
  add(w / 2, h / 2, 0, 0.4, h, d, M.concrete, { tile: 2.6 });
  // front wall with a wide open doorway
  const doorW = 5.0;
  const sideW = (w - doorW) / 2;
  add(-(doorW / 2 + sideW / 2), h / 2, d / 2, sideW, h, 0.4, M.concrete, { tile: 2.6 });
  add(doorW / 2 + sideW / 2, h / 2, d / 2, sideW, h, 0.4, M.concrete, { tile: 2.6 });
  add(0, h - 0.6, d / 2, doorW, 1.2, 0.4, M.concrete, { tile: 2.6 });
  // roller door: a steel frame round the opening, the drum rolled up at the
  // top, and the shutter hanging below it in horizontal slats - without the
  // slats and the frame it read as a metal bar across a hole
  const fr = 0.22;
  add(-doorW / 2 - fr / 2, h / 2, d / 2 + 0.24, fr, h, 0.26, M.metalDark, { tile: 1.2 });
  add(doorW / 2 + fr / 2, h / 2, d / 2 + 0.24, fr, h, 0.26, M.metalDark, { tile: 1.2 });
  add(0, h - 0.12, d / 2 + 0.24, doorW + fr * 2, 0.24, 0.28, M.metalDark, { tile: 1.2 });
  add(0, h - 0.42, d / 2 + 0.3, doorW - 0.34, 0.5, 0.44, M.metal, { collide: false, tile: 1.4 });
  // alternating tones so the slats read as ribs at a distance rather than one
  // flat panel
  for (let i = 0; i < 6; i++) {
    add(0, h - 0.74 - i * 0.22, d / 2 + 0.3 + (i % 2 ? 0.02 : 0), doorW - 0.6, 0.17, 0.14, i % 2 ? M.metalDark : M.metal, { collide: false, tile: 1.0, shadow: false });
  }
  // roof
  add(0, h + 0.18, 0, w + 1.0, 0.36, d + 1.0, M.metal, { collide: false, tile: 3 , under: true });
  // loading dock
  add(0, 0.6, d / 2 + 2.2, w - 2, 1.2, 3.0, M.concrete, { tile: 2.4 });
  add(0, 0.05, d / 2 + 3.9, 3.2, 0.3, 1.2, M.concrete, { collide: false, tile: 2 });
  // the inside: a lighter floor and back wall so the doorway is a room rather
  // than a void, and a pallet stack just inside the opening to catch the light
  add(0, 0.26, -0.4, w - 1.2, 0.08, d - 1.2, M.interior, { collide: false, tile: 2.4, shadow: false });
  add(0, h / 2 - 0.1, -d / 2 + 0.34, w - 0.9, h - 0.4, 0.18, M.interior, { collide: false, tile: 2.2, shadow: false });
  for (let i = 0; i < 3; i++) {
    add(-1.5, 0.36 + i * 0.4, 1.4, 1.5, 0.16, 1.1, M.wood, { collide: false, rotY: 0.1 + i * 0.03, tile: 1.2, shadow: false });
  }
  add(-1.5, 1.35, 1.4, 1.1, 0.9, 0.9, M.woodDark, { collide: false, rotY: 0.2, tile: 1.2, shadow: false });

  // pallets and crates inside and out
  for (const [cx, cz, cs] of [
    [-4.2, -1.8, 1.0],
    [-2.9, -1.6, 0.85],
    [3.6, -2.4, 1.05],
    [4.4, -1.2, 0.8],
    [-5.6, 1.6, 0.9],
  ]) {
    crate(add, M, cx, cz, cs, cx * 0.2);
  }
  add(0, 0.9, -3.2, 2.4, 0.8, 1.6, M.wood, { rotY: 0.2, tile: 1.4 });
  // forklift-sized box and a couple of barrels outside
  add(6.4, 0.75, 5.4, 1.8, 1.5, 1.2, M.metalDark, { rotY: 0.4, tile: 1.6 });
  barrel(add, M, -6.8, 5.6);
  barrel(add, M, -6.2, 6.4, 0.4);
  sandbagWall(add, M, 7.8, -3.4, 2.6, 0.2, 1.0);
}

function truck(add, M, lx, lz, rotY, flipped = false) {
  const body = flipped ? { rotZ: 1.55 } : {};
  // chassis + cab + bed
  add(lx, 0.95, lz, 2.2, 0.7, 5.6, M.metalDark, { rotY, ...body, tile: 1.8 });
  add(lx, 1.75, lz - 1.6, 2.1, 1.5, 2.0, M.woodDark, { rotY, ...body, tile: 1.6 });
  add(lx, 1.65, lz + 1.5, 2.2, 1.2, 2.6, M.metalDark, { rotY, ...body, tile: 1.8 });
  add(lx, 1.55, lz - 1.62, 1.6, 0.6, 0.1, M.glass, { rotY, ...body, collide: false, shadow: false });
  // wheels
  for (const [wx, wz] of [
    [-1.05, -1.7],
    [1.05, -1.7],
    [-1.05, 1.8],
    [1.05, 1.8],
  ]) {
    add(lx + wx, 0.45, lz + wz, 0.3, 0.9, 0.9, M.metalDark, { rotY, ...body, collide: false, tile: 1.2 });
  }
}

function convoy({ add, M }) {
  // two trucks stopped nose to tail on the shoulder, one across the road
  truck(add, M, -1.0, -3.0, 0.08);
  truck(add, M, 1.6, 4.2, 1.75);
  // cargo spilled between them as cover
  crate(add, M, -1.4, 1.0, 1.0, 0.3);
  crate(add, M, -0.6, 1.9, 0.8, -0.2);
  add(-1.0, 1.35, 1.0, 0.9, 0.8, 0.9, M.wood, { rotY: 0.7, tile: 1 });
  barrel(add, M, 2.6, -1.2);
  barrel(add, M, 3.1, -2.0, 0.7);
  sandbagWall(add, M, -3.6, 2.6, 2.6, 0.3, 0.9);
  // a burnt-out car, low cover
  add(-4.4, 0.55, -1.4, 1.8, 0.9, 3.6, M.metalDark, { rotY: 0.5, tile: 1.6 });
  add(-4.4, 1.15, -1.9, 1.6, 0.5, 1.6, M.metalDark, { rotY: 0.5, collide: false, shadow: false, tile: 1.4 });
}

function rolled({ add, M }) {
  // a truck on its side in the ditch: length along the road so the player sees
  // the flank, wheels toward the road, roof and underside on top
  const len = 5.8;
  add(0, 1.15, 0, 2.4, 2.3, len, M.metalDark, { tile: 1.8 });
  add(0, 1.05, -2.1, 2.3, 2.0, 2.2, M.woodDark, { tile: 1.6 });
  add(1.18, 1.75, -2.1, 0.08, 0.7, 1.5, M.glass, { collide: false, shadow: false });
  // wheels on the road-facing flank, one pair at each end
  for (const wz of [-1.8, 1.7]) {
    add(1.28, 0.95, wz, 0.34, 0.95, 0.95, M.metalDark, { collide: false, shadow: false, tile: 1.2 });
    add(-1.28, 0.95, wz, 0.34, 0.95, 0.95, M.metalDark, { collide: false, shadow: false, tile: 1.2 });
  }
  // roof and underside on top, with an axle across
  add(0, 2.38, 0, 2.2, 0.22, len - 0.4, M.metalDark, { collide: false, shadow: false, tile: 1.6 });
  add(0, 2.58, 0, 2.4, 0.3, 0.3, M.metalDark, { collide: false, shadow: false, tile: 1.2 });
  // spilled load around it
  crate(add, M, 2.2, 2.4, 0.9, 0.4);
  crate(add, M, 3.0, 1.4, 0.7, -0.3);
  crate(add, M, -2.6, 2.2, 0.8, 0.9);
  barrel(add, M, 2.0, -2.0);
  sandbagWall(add, M, -2.4, -2.4, 2.2, 0.2, 0.85);
}
