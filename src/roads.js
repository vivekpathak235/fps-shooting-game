// Roads, trails and bridges for the expanded world.
//
// A road cannot be painted onto the streamed terrain: chunk vertices out there
// are about 12 m apart, so a 9 m road falls between them and disappears. So
// every route here is two things at once:
//
//   1. a levelled bed in the height field, which the chunk streamer samples, so
//      the drawn ground, the player and the truck all follow the road, and
//   2. its own draped surface mesh laid on top of that bed, so the road reads
//      as asphalt or dirt instead of a tint on grass.
//
// The bed is a smoothed, grade-limited version of the ground along the
// centreline. Inside the hand-built map (|x|,|z| < 200) the bed does nothing at
// all: those 400 m are his map, and a route only starts levelling ground past
// its edge. Where the bed would have to stand far above the ground it crosses,
// the route goes over a bridge instead: the bed is switched off for that span,
// the ground stays in the ravine, and a deck with piers and rails is built.
//
// Everything is deterministic: the same routes and the same height function
// always give the same road.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from './utils.js';

const STEP = 5; // metres between centreline samples
const CELL = 24; // spatial hash cell size for bed lookups

// Route table. Each route leaves from an existing dirt road inside the map and
// runs out to a region. Points are [x, z]; the first point is where it joins
// the map's own road network, the last is where it ends.
export const ROUTES = [
  {
    id: 'valley',
    name: 'Long Valley Road',
    kind: 'asphalt',
    width: 9,
    maxGrade: 0.1,
    blur: 10,
    cut: 6,
    shoulder: 24,
    pts: [
      [16, 74], [26, 128], [30, 190], [20, 262], [6, 336], [-4, 414],
      [-4, 494], [14, 578], [44, 662], [78, 748], [106, 838], [128, 924], [140, 1000],
    ],
  },
  {
    id: 'ridge',
    name: 'East Ridgeline Road',
    kind: 'asphalt',
    width: 9,
    maxGrade: 0.15,
    blur: 10,
    cut: 7,
    shoulder: 26,
    pts: [
      [78, -6], [160, 20], [250, 60], [340, 110], [430, 160], [520, 205],
      [610, 240], [690, 265], [750, 280],
    ],
  },
  {
    id: 'rocky',
    name: 'Crags Track',
    kind: 'dirt',
    width: 7.5,
    maxGrade: 0.16,
    blur: 8,
    cut: 6,
    shoulder: 22,
    // the track drops into a valley and crosses it on a viaduct
    bridges: [
      [
        [-650, 310],
        [-755, 325],
      ],
    ],
    pts: [
      [-84, 44], [-150, 58], [-220, 76], [-290, 96], [-360, 116], [-430, 138],
      [-500, 160], [-570, 186], [-630, 210], [-690, 226], [-678, 264], [-662, 292],
      [-650, 310], [-756, 325], [-800, 312], [-852, 296], [-900, 280],
    ],
  },
  {
    id: 'forest',
    name: 'Blackpine Track',
    kind: 'dirt',
    width: 7,
    maxGrade: 0.16,
    blur: 8,
    cut: 6,
    shoulder: 22,
    pts: [
      [-70, -64], [-126, -98], [-186, -142], [-250, -196], [-314, -250], [-380, -304],
      [-444, -356], [-506, -410], [-560, -472], [-596, -548], [-618, -632], [-630, -720], [-640, -840],
    ],
  },
  {
    id: 'plain',
    name: 'South Plains Highway',
    kind: 'asphalt',
    width: 9,
    maxGrade: 0.1,
    blur: 10,
    cut: 6,
    shoulder: 24,
    // the highway crosses the Longwater on a deck
    bridges: [
      [
        [436, 754],
        [512, 856],
      ],
    ],
    pts: [
      [58, 62], [104, 128], [148, 208], [190, 296], [236, 388], [286, 482],
      [338, 576], [392, 670], [448, 764], [506, 858], [566, 952], [628, 1046],
      [694, 1138], [762, 1216], [830, 1272], [860, 1280],
    ],
  },
  {
    id: 'alpine',
    name: 'Alpine Approach',
    kind: 'asphalt',
    width: 8.5,
    maxGrade: 0.15,
    blur: 10,
    cut: 7,
    shoulder: 24,
    pts: [
      [0, -70], [56, -134], [120, -196], [190, -252], [262, -302], [334, -348],
      [400, -388], [458, -424], [510, -462],
    ],
  },
  // Trails: narrow, follow the ground far more closely, and take steeper
  // grades. They are for reaching a spot on foot, not for driving through.
  {
    id: 'trail-forest-rocky',
    name: 'Ridge Trail',
    kind: 'dirt',
    width: 2.6,
    trail: true,
    maxGrade: 0.42,
    blur: 4,
    cut: 4,
    shoulder: 8,
    bed: 0.55,
    pts: [
      [-640, -840], [-700, -760], [-740, -660], [-760, -560], [-742, -460], [-700, -370],
      [-660, -280], [-640, -180], [-660, -80], [-690, 30], [-690, 130], [-690, 226],
    ],
  },
  {
    id: 'trail-valley-plain',
    name: 'Valley Trail',
    kind: 'dirt',
    width: 2.6,
    trail: true,
    maxGrade: 0.42,
    blur: 4,
    cut: 4,
    shoulder: 8,
    bed: 0.55,
    pts: [
      [140, 1000], [220, 1040], [310, 1080], [400, 1120], [490, 1160], [580, 1200],
      [670, 1236], [760, 1262], [860, 1280],
    ],
  },
  {
    id: 'trail-alpine',
    name: 'Summit Trail',
    kind: 'dirt',
    width: 2.6,
    trail: true,
    maxGrade: 0.45,
    blur: 4,
    cut: 4,
    shoulder: 8,
    bed: 0.55,
    pts: [
      [510, -462], [560, -530], [610, -600], [660, -660], [720, -720], [790, -780],
      [850, -830], [900, -890],
    ],
  },
  {
    id: 'trail-ridge',
    name: 'Ridgeline Trail',
    kind: 'dirt',
    width: 2.6,
    trail: true,
    maxGrade: 0.45,
    blur: 4,
    cut: 4,
    shoulder: 8,
    bed: 0.55,
    pts: [
      [750, 280], [810, 300], [880, 320], [950, 340], [1020, 360], [1090, 390], [1160, 420], [1180, 430],
    ],
  },
];

// --- path sampling ---------------------------------------------------------

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

// Uniform Catmull-Rom through the control points, resampled at `step` metres so
// every route has evenly spaced samples for grade limiting and for the grid.
function samplePath(pts, step) {
  const raw = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / 2));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      raw.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  raw.push([pts[pts.length - 1][0], pts[pts.length - 1][1]]);

  const out = [raw[0]];
  let acc = 0;
  for (let i = 1; i < raw.length; i++) {
    const d = Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
    if (d < 1e-6) continue;
    acc += d;
    while (acc >= step) {
      const over = acc - step;
      const t = 1 - over / d;
      out.push([lerp(raw[i - 1][0], raw[i][0], t), lerp(raw[i - 1][1], raw[i][1], t)]);
      acc = over;
    }
  }
  const last = raw[raw.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > 0.4) out.push(last);
  return out;
}

function boxBlur(a, radius, passes) {
  let cur = a.slice();
  for (let p = 0; p < passes; p++) {
    const next = new Array(cur.length);
    for (let i = 0; i < cur.length; i++) {
      let s = 0;
      let n = 0;
      for (let k = -radius; k <= radius; k++) {
        s += cur[clamp(i + k, 0, cur.length - 1)];
        n++;
      }
      next[i] = s / n;
    }
    cur = next;
  }
  return cur;
}

function gradeLimit(a, ds, maxGrade, passes) {
  const y = a.slice();
  const lim = maxGrade * ds;
  for (let p = 0; p < passes; p++) {
    for (let i = 1; i < y.length; i++) y[i] = clamp(y[i], y[i - 1] - lim, y[i - 1] + lim);
    for (let i = y.length - 2; i >= 0; i--) y[i] = clamp(y[i], y[i + 1] - lim, y[i + 1] + lim);
  }
  return y;
}

function nearestSample(pts, x, z) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = (pts[i][0] - x) ** 2 + (pts[i][1] - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// --- network ---------------------------------------------------------------

export class RoadNetwork {
  constructor(opts) {
    this.baseAt = opts.baseHeightAt;
    this.detailExtent = opts.detailExtent == null ? 200 : opts.detailExtent;
    this.detailSurfaceAt = opts.detailSurfaceAt || null;
    this.gateIn = this.detailExtent;
    this.routes = [];
    this.grid = new Map();
    this._build();
  }

  _build() {
    // global sample arrays for the spatial hash
    const gx = [];
    const gz = [];
    const gy = [];
    const gm = []; // 1 where the bed may level the ground, 0 over a bridge
    const gri = [];
    const gsi = [];

    for (const def of ROUTES) {
      const pts = samplePath(def.pts, STEP);
      const n = pts.length;
      const base = new Float64Array(n);
      const gate = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        base[i] = this.baseAt(pts[i][0], pts[i][1]);
        const d = Math.max(Math.abs(pts[i][0]), Math.abs(pts[i][1]));
        gate[i] = smoothstep(this.detailExtent, this.detailExtent + 30, d);
      }

      // Smooth the ground into a road profile, then hold it within `cut`
      // metres of the real ground: a road may cut into a hillside or run on an
      // embankment, but it never becomes a canyon or a wall.
      let smooth = boxBlur(Array.from(base), def.blur, 3);
      smooth = gradeLimit(smooth, STEP, def.maxGrade, 3);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) smooth[i] = clamp(smooth[i], base[i] - def.cut, base[i] + def.cut);
        smooth = boxBlur(smooth, 2, 1);
      }
      for (let i = 0; i < n; i++) smooth[i] = clamp(smooth[i], base[i] - def.cut, base[i] + def.cut);

      const y = new Float64Array(n);
      for (let i = 0; i < n; i++) y[i] = lerp(base[i], smooth[i], gate[i]);

      // Bridge spans the terrain asks for: ground far below the bed means the
      // bed would be a wall of earth, so the route flies over it instead.
      const spans = [];
      if (!def.trail) {
        let run = null;
        for (let i = 0; i < n; i++) {
          const clear = y[i] - base[i];
          if (gate[i] > 0.6 && clear > 4.5) {
            if (!run) run = { i0: i, i1: i, max: clear };
            else {
              run.i1 = i;
              run.max = Math.max(run.max, clear);
            }
          } else if (run) {
            if ((run.i1 - run.i0) * STEP >= 15 && run.max > 5) spans.push(run);
            run = null;
          }
        }
        if (run && (run.i1 - run.i0) * STEP >= 15 && run.max > 5) spans.push(run);
      }

      // Spans the route design asks for: a viaduct across a valley. The deck is
      // the straight chord between its abutments and the ground below is left
      // exactly as it is, so it reads as a bridge over a gap rather than a bank
      // of earth across it.
      if (def.bridges) {
        for (const [pa, pb] of def.bridges) {
          const i0 = nearestSample(pts, pa[0], pa[1]);
          const i1 = nearestSample(pts, pb[0], pb[1]);
          if (i1 - i0 < 3) continue;
          let maxClear = 0;
          for (let i = i0; i <= i1; i++) {
            y[i] = lerp(y[i0], y[i1], (i - i0) / (i1 - i0));
            maxClear = Math.max(maxClear, y[i] - base[i]);
          }
          // an explicit span owns its stretch: drop any auto span that overlaps
          for (let k = spans.length - 1; k >= 0; k--) {
            if (spans[k].i1 >= i0 - 2 && spans[k].i0 <= i1 + 2) spans.splice(k, 1);
          }
          spans.push({ i0, i1, max: maxClear, explicit: true });
        }
      }
      spans.sort((a, b) => a.i0 - b.i0);

      const mask = new Float64Array(n).fill(def.bed == null ? 1 : def.bed);
      const ramp = 7; // 35 m of embankment either side of a span
      for (const s of spans) {
        for (let i = Math.max(0, s.i0); i <= Math.min(n - 1, s.i1); i++) mask[i] = 0;
        for (let i = Math.max(0, s.i0 - ramp); i < s.i0; i++) {
          mask[i] = Math.min(mask[i], (i - (s.i0 - ramp)) / ramp);
        }
        for (let i = s.i1 + 1; i <= Math.min(n - 1, s.i1 + ramp); i++) {
          mask[i] = Math.min(mask[i], 1 - (i - s.i1) / ramp);
        }
      }

      const route = {
        def,
        id: def.id,
        name: def.name,
        kind: def.kind,
        width: def.width,
        trail: !!def.trail,
        shoulder: def.shoulder,
        samples: pts,
        base,
        gate,
        y,
        mask,
        spans,
        spanMask: (() => {
          const m = new Float64Array(n);
          for (const sp of spans) for (let i = sp.i0; i <= sp.i1 && i < n; i++) m[i] = 1;
          return m;
        })(),
        length: (n - 1) * STEP,
        index: this.routes.length,
      };
      // surface height used by the mesh: the drawn detail map inside the hand
      // built area, the levelled bed outside it
      route.surfaceY = (i) => {
        const p = pts[i];
        if (this.detailSurfaceAt && Math.max(Math.abs(p[0]), Math.abs(p[1])) <= this.detailExtent) {
          return this.detailSurfaceAt(p[0], p[1]);
        }
        return y[i];
      };
      this.routes.push(route);

      for (let i = 0; i < n; i++) {
        const key = ((Math.floor(pts[i][0] / CELL) * 73856093) ^ (Math.floor(pts[i][1] / CELL) * 19349663)) | 0;
        let arr = this.grid.get(key);
        if (!arr) this.grid.set(key, (arr = []));
        arr.push(gx.length);
        gx.push(pts[i][0]);
        gz.push(pts[i][1]);
        gy.push(y[i]);
        gm.push(mask[i]);
        gri.push(route.index);
        gsi.push(i);
      }
    }

    this.gx = gx;
    this.gz = gz;
    this.gy = gy;
    this.gm = gm;
    this.gri = gri;
    this.gsi = gsi;
  }

  // Nearest point on any route to (x, z): route, the two samples either side of
  // it, the fraction between them, the distance and the bed values there.
  _nearest(x, z) {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = -1;
    let bestD2 = Infinity;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const arr = this.grid.get(((cx + ox) * 73856093) ^ ((cz + oz) * 19349663) | 0);
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const g = arr[k];
          const dx = this.gx[g] - x;
          const dz = this.gz[g] - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = g;
          }
        }
      }
    }
    if (best < 0) return null;
    const route = this.routes[this.gri[best]];
    const si = this.gsi[best];
    const n = route.samples.length;

    let out = null;
    for (const [a, b] of [
      [si - 1, si],
      [si, si + 1],
    ]) {
      if (a < 0 || b >= n) continue;
      const ax = route.samples[a][0];
      const az = route.samples[a][1];
      const bx = route.samples[b][0];
      const bz = route.samples[b][1];
      const vx = bx - ax;
      const vz = bz - az;
      const len2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
      const px = ax + vx * t;
      const pz = az + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (!out || d < out.dist) {
        out = {
          route,
          a,
          b,
          t,
          dist: d,
          y: lerp(route.y[a], route.y[b], t),
          mask: lerp(route.mask[a], route.mask[b], t),
        };
      }
    }
    return out;
  }

  // Ground level the road asks for at (x, z), and how strongly.
  bedAt(x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) < this.gateIn) return null;
    const n = this._nearest(x, z);
    if (!n) return null;
    const half = n.route.width * 0.5;
    const w = n.mask * (1 - smoothstep(half * 0.92, half + n.route.shoulder, n.dist));
    if (w <= 0.002) return null;
    return { y: n.y, w };
  }

  // Height of a bridge deck at (x, z), when the point is on one. The deck is
  // not part of the ground, so the player and the truck need it separately or
  // they would drop into the ravine through the road they can see.
  deckAt(x, z) {
    const n = this._nearest(x, z);
    if (!n) return null;
    const r = n.route;
    if (!r.spanMask[n.a] && !r.spanMask[n.b]) return null;
    if (n.dist > r.width * 0.5) return null;
    return n.y;
  }

  // Nearest road point to (x, z), with the road's direction there: used to
  // stand things like a checkpoint gate on the road itself.
  nearestRoad(x, z) {
    const n = this._nearest(x, z);
    if (!n) return null;
    const r = n.route;
    const a = r.samples[n.a];
    const b = r.samples[n.b];
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    return { x: a[0] + (b[0] - a[0]) * n.t, z: a[1] + (b[1] - a[1]) * n.t, y: n.y, dir: [dx, dz], width: r.width, route: r.id };
  }

  // Is (x, z) close enough to a road that scatter should keep off it?
  nearRoad(x, z, margin = 2) {
    const n = this._nearest(x, z);
    if (!n) return false;
    return n.dist <= n.route.width * 0.5 + margin;
  }

  // Is (x, z) on a road surface? Used for footsteps and grip.
  surfaceAt(x, z) {
    const n = this._nearest(x, z);
    if (!n) return null;
    if (n.dist > n.route.width * 0.5 + 0.5) return null;
    return { kind: n.route.kind, id: n.route.id, y: n.y, dist: n.dist };
  }

  stats() {
    const routes = this.routes.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      width: r.width,
      length: Math.round(r.length),
      maxGrade: Number(r.def.maxGrade.toFixed(3)),
      bridges: r.spans.map((s) => ({
        start: [Math.round(r.samples[s.i0][0]), Math.round(r.samples[s.i0][1])],
        end: [Math.round(r.samples[s.i1][0]), Math.round(r.samples[s.i1][1])],
        length: Math.round((s.i1 - s.i0) * STEP),
        clearance: Number(s.max.toFixed(1)),
      })),
      cutFill: (() => {
        let lo = 0;
        let hi = 0;
        for (let i = 0; i < r.y.length; i++) {
          const d = r.y[i] - r.base[i];
          if (d < lo) lo = d;
          if (d > hi) hi = d;
        }
        return { fill: Number(hi.toFixed(1)), cut: Number(lo.toFixed(1)) };
      })(),
    }));
    return {
      count: routes.length,
      totalLength: routes.reduce((s, r) => s + r.length, 0),
      bridges: routes.reduce((s, r) => s + r.bridges.length, 0),
      routes,
    };
  }
}

// --- meshes ----------------------------------------------------------------

const CORNERS = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];
const FACES = [
  [0, 1, 2, 3], // -z
  [5, 4, 7, 6], // +z
  [4, 0, 3, 7], // -x
  [1, 5, 6, 2], // +x
  [3, 2, 6, 7], // +y
  [4, 5, 1, 0], // -y
];

function boxGeometry(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const faces = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faces[f];
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, (uv.getX(idx) * su) / tile, (uv.getY(idx) * sv) / tile);
    }
  }
  uv.needsUpdate = true;
  return g;
}

// One ribbon section per 5 m of route. Sections over a bridge span are built
// separately so they can take the deck material instead of the road's own.
function ribbonGeometry(route, wantSpan) {
  const n = route.samples.length;
  const half = route.width * 0.5;
  const pos = [];
  const uv = [];
  const idx = [];
  let s = 0;
  for (let i = 0; i < n - 1; i++) {
    const p = route.samples[i];
    const next = route.samples[i + 1];
    const prev = route.samples[Math.max(0, i - 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const nx = -tz;
    const nz = tx;
    if (i > 0) s += Math.hypot(p[0] - route.samples[i - 1][0], p[1] - route.samples[i - 1][1]);
    const span = route.spanMask[i] > 0.5 && route.spanMask[i + 1] > 0.5;
    if (span !== wantSpan) continue;
    const base = pos.length / 3;
    const v = s / 6;
    for (const [q, vv] of [
      [p, v],
      [next, v + 5 / 6],
    ]) {
      const y = route.surfaceY(q === p ? i : i + 1) + 0.14;
      pos.push(q[0] - nx * (half + 0.7), y - 0.45, q[1] - nz * (half + 0.7));
      uv.push(0, vv);
      pos.push(q[0] - nx * half, y, q[1] - nz * half);
      uv.push(0.06, vv);
      pos.push(q[0] + nx * half, y, q[1] + nz * half);
      uv.push(0.94, vv);
      pos.push(q[0] + nx * (half + 0.7), y - 0.45, q[1] + nz * (half + 0.7));
      uv.push(1, vv);
    }
    for (let k = 0; k < 3; k++) {
      const a0 = base + k;
      const b0 = base + k + 1;
      const a1 = base + 4 + k;
      const b1 = base + 4 + k + 1;
      // wound so the face normal points up: (left_i, right_i, left_i+1)
      idx.push(a0, b0, a1, b0, b1, a1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Bridge decks are part of the road ribbon; this builds what holds them up:
// a solid deck slab under the surface, a continuous parapet rail on both
// sides, and piers down to the ground in the ravine.
function bridgeParts(route) {
  const parts = [];
  const half = route.width * 0.5;
  const n = route.samples.length;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);

  for (const span of route.spans) {
    const i0 = Math.max(0, span.i0);
    const i1 = Math.min(n - 1, span.i1);

    for (let i = i0; i < i1; i++) {
      const a = route.samples[i];
      const b = route.samples[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const nx = -(b[1] - a[1]) / (len || 1);
      const nz = (b[0] - a[0]) / (len || 1);
      const yMid = (route.y[i] + route.y[i + 1]) / 2;
      const cx = (a[0] + b[0]) / 2;
      const cz = (a[1] + b[1]) / 2;

      // deck slab: a solid edge under the road surface, wide enough to hide
      // the shoulder drop and to read as a bridge from the side
      {
        const g = boxGeometry(route.width + 1.5, 0.85, len + 0.06, 2.4);
        m.compose(new THREE.Vector3(cx, yMid - 0.48, cz), q.setFromAxisAngle(up, yaw), one);
        g.applyMatrix4(m);
        parts.push(g);
      }

      // parapet: a top rail and a mid rail, continuous along the span
      for (const side of [-1, 1]) {
        for (const [h, th] of [
          [1.06, 0.15],
          [0.62, 0.1],
        ]) {
          const g = boxGeometry(th, th, len + 0.12, 1.2);
          m.compose(
            new THREE.Vector3(cx + nx * (half + 0.5) * side, yMid + h, cz + nz * (half + 0.5) * side),
            q.setFromAxisAngle(up, yaw),
            one
          );
          g.applyMatrix4(m);
          parts.push(g);
        }
      }

      // posts every other segment, tied into the rails
      if ((i - i0) % 2 === 0) {
        for (const side of [-1, 1]) {
          const g = boxGeometry(0.18, 1.12, 0.18, 1.2);
          m.compose(
            new THREE.Vector3(a[0] + nx * (half + 0.5) * side, yMid + 0.55, a[1] + nz * (half + 0.5) * side),
            q.setFromAxisAngle(up, yaw),
            one
          );
          g.applyMatrix4(m);
          parts.push(g);
        }
      }
    }

    // piers: one every 20 m where there is ground below to stand on
    for (let i = i0 + 2; i <= i1 - 2; i += 4) {
      const a = route.samples[i];
      const b = route.samples[Math.min(n - 1, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const ground = route.base[i];
      const deck = route.y[i];
      const h = deck - ground;
      if (h < 2.5) continue;
      const g = boxGeometry(1.6, h + 0.6, 1.6, 2.4);
      m.compose(new THREE.Vector3(a[0], ground + (h + 0.6) / 2 - 0.3, a[1]), q.setFromAxisAngle(up, 0), one);
      g.applyMatrix4(m);
      parts.push(g);
      // cross-head under the deck so the deck does not float on one leg
      const head = boxGeometry(route.width + 1.4, 0.5, 1.7, 2);
      m.compose(new THREE.Vector3(a[0], deck - 0.85, a[1]), q.setFromAxisAngle(up, yaw + Math.PI / 2), one);
      head.applyMatrix4(m);
      parts.push(head);
    }
  }
  return parts;
}

export function createRoadMeshes(net, mats) {
  const group = new THREE.Group();
  group.name = 'roads';

  const byKind = new Map();
  const add = (key, geo) => {
    if (!geo.attributes.position.count) return;
    if (!byKind.has(key)) byKind.set(key, []);
    byKind.get(key).push(geo);
  };
  for (const route of net.routes) {
    const key = route.kind === 'asphalt' ? 'asphalt' : 'dirt';
    add(key, ribbonGeometry(route, false));
    // the stretch over a bridge is a built deck, not road surface
    add('deck', ribbonGeometry(route, true));
  }
  for (const [key, geos] of byKind) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = `road-${key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.material.polygonOffset = true;
    mesh.material.polygonOffsetFactor = -2;
    mesh.material.polygonOffsetUnits = -2;
    group.add(mesh);
  }

  const structure = [];
  for (const route of net.routes) structure.push(...bridgeParts(route));
  if (structure.length) {
    const merged = mergeGeometries(structure, false);
    if (merged) {
      const mesh = new THREE.Mesh(merged, mats.concrete);
      mesh.name = 'bridges';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  return group;
}

// Solid barriers along every bridge parapet, so the player and the truck
// cannot walk or drive off the edge of a span.
export function roadColliders(net) {
  const out = [];
  for (const route of net.routes) {
    const n = route.samples.length;
    for (const span of route.spans) {
      const i0 = Math.max(0, span.i0);
      const i1 = Math.min(n - 1, span.i1);
      for (let i = i0; i < i1; i++) {
        const a = route.samples[i];
        const b = route.samples[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / len;
        const nz = (b[0] - a[0]) / len;
        const yMid = (route.y[i] + route.y[i + 1]) / 2;
        for (const side of [-1, 1]) {
          const half = route.width * 0.5;
          const p1x = a[0] + nx * half * side;
          const p1z = a[1] + nz * half * side;
          const p2x = b[0] + nx * half * side;
          const p2z = b[1] + nz * half * side;
          out.push(
            new THREE.Box3(
              new THREE.Vector3(Math.min(p1x, p2x) - 0.3, yMid - 0.4, Math.min(p1z, p2z) - 0.3),
              new THREE.Vector3(Math.max(p1x, p2x) + 0.3, yMid + 1.25, Math.max(p1z, p2z) + 0.3)
            )
          );
        }
      }
    }
  }
  return out;
}
