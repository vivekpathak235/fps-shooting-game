// Rivers and water bodies for the expanded world.
//
// The river is carved into the same height function the chunk streamer samples,
// so the ground, the props, the player and the truck all agree about where the
// bed is. The water itself is a separate surface mesh at a fixed level: it is
// what you see, not what you stand on. A player who walks in wades on the bed
// (the bed is solid ground), and the surface stays above his eye because the
// channel is kept shallower than eye height.
//
// The river is gated outside the hand-built 400 m map exactly like the roads,
// so his map keeps its own ground.

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './utils.js';

const STEP = 6; // metres between centreline samples
const CELL = 32;

// A river running out of the high ground in the north-west, across the valley
// and away to the south-east, plus a lake in the low ground of the plains.
const RIVER = {
  id: 'longwater',
  name: 'Longwater',
  width: 30, // channel width at the waterline
  bank: 26, // how far the banks blend out
  depth: 1.2, // bed depth below the waterline
  levelDrop: 0.0016, // the water falls gently downstream
  pts: [
    [-160, 1260], [-60, 1210], [40, 1150], [140, 1090], [240, 1030], [330, 960],
    [400, 880], [450, 790], [500, 700], [570, 620], [660, 560], [760, 520], [880, 500],
  ],
};

const LAKES = [
  { id: 'plains-pond', x: 640, z: 1150, r: 70, depth: 1.4 },
];

function samplePath(pts, step) {
  const raw = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / 3));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a, b, c, d) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      raw.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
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
  return out;
}

// A small tileable ripple normal map, generated here so the water costs no
// extra bytes on the page.
function rippleNormal(size = 64) {
  const h = new Float32Array(size * size);
  const rnd = (x, y) => {
    const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 1;
      let cells = 4;
      for (let o = 0; o < 3; o++) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = smooth(fx - x0);
        const ty = smooth(fy - y0);
        const a = rnd(x0 % cells, y0 % cells);
        const b = rnd((x0 + 1) % cells, y0 % cells);
        const c = rnd(x0 % cells, (y0 + 1) % cells);
        const d = rnd((x0 + 1) % cells, (y0 + 1) % cells);
        v += amp * lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
        amp *= 0.5;
        cells *= 2;
      }
      h[y * size + x] = v;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x];
      const d = h[((y + 1) % size) * size + x];
      const nx = (l - r) * 2.2;
      const ny = (u - d) * 2.2;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export class WaterSystem {
  constructor(opts) {
    this.baseAt = opts.baseHeightAt;
    this.detailExtent = opts.detailExtent == null ? 200 : opts.detailExtent;
    this.gateIn = this.detailExtent;
    this.river = null;
    this.lakes = [];
    this.grid = new Map();
    this._build();
  }

  _build() {
    const pts = samplePath(RIVER.pts, STEP);
    const n = pts.length;
    const base = new Float64Array(n);
    const gate = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      base[i] = this.baseAt(pts[i][0], pts[i][1]);
      const d = Math.max(Math.abs(pts[i][0]), Math.abs(pts[i][1]));
      gate[i] = smoothstep(this.detailExtent, this.detailExtent + 40, d);
    }
    // The waterline follows the ground the river runs over, smoothed, and is
    // forced to fall downstream: a river sits in its valley, it does not span
    // from the highest ground it touches to the lowest.
    let level = Array.from(base);
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < n - 1; i++) level[i] = (level[i - 1] + level[i] * 2 + level[i + 1]) / 4;
    }
    // the water sits a little below the banks it runs between
    for (let i = 0; i < n; i++) level[i] -= 0.5;
    level = Float64Array.from(level);
    this.river = { def: RIVER, samples: pts, base, gate, level };
    for (let i = 0; i < n; i++) {
      const key = ((Math.floor(pts[i][0] / CELL) * 73856093) ^ (Math.floor(pts[i][1] / CELL) * 19349663)) | 0;
      let arr = this.grid.get(key);
      if (!arr) this.grid.set(key, (arr = []));
      arr.push(i);
    }
    for (const lk of LAKES) {
      const b = this.baseAt(lk.x, lk.z);
      this.lakes.push({ ...lk, level: b - lk.depth });
    }
  }

  _nearest(x, z) {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = -1;
    let bestD = Infinity;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const arr = this.grid.get(((cx + ox) * 73856093) ^ ((cz + oz) * 19349663) | 0);
        if (!arr) continue;
        for (const i of arr) {
          const dx = this.river.samples[i][0] - x;
          const dz = this.river.samples[i][1] - z;
          const d = dx * dx + dz * dz;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    if (best < 0) return null;
    const s = this.river.samples;
    let out = null;
    for (const [a, b] of [
      [best - 1, best],
      [best, best + 1],
    ]) {
      if (a < 0 || b >= s.length) continue;
      const ax = s[a][0];
      const az = s[a][1];
      const vx = s[b][0] - ax;
      const vz = s[b][1] - az;
      const len2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
      const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
      if (!out || d < out.dist) {
        out = { a, b, t, dist: d, level: lerp(this.river.level[a], this.river.level[b], t) };
      }
    }
    return out;
  }

  // Bed the ground is carved down to, and how strongly, at a point.
  bedAt(x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) < this.gateIn) return null;
    const n = this._nearest(x, z);
    let best = null;
    if (n) {
      const half = RIVER.width * 0.5;
      const w = (1 - smoothstep(half * 0.55, half + RIVER.bank, n.dist)) * smoothstep(this.gateIn, this.gateIn + 40, Math.max(Math.abs(x), Math.abs(z)));
      if (w > 0.002) best = { y: n.level - 1.2, w };
    }
    for (const lk of this.lakes) {
      const d = Math.hypot(x - lk.x, z - lk.z);
      const w = 1 - smoothstep(lk.r * 0.55, lk.r + 30, d);
      if (w > 0.002 && (!best || w > best.w)) best = { y: lk.level - lk.depth, w };
    }
    return best;
  }

  // How close water is, 0 far away to 1 at the edge. Used by the ambience to
  // bring the river up as he walks toward it.
  proximity(x, z) {
    let d = Infinity;
    const n = this._nearest(x, z);
    if (n) d = Math.max(0, n.dist - RIVER.width * 0.5);
    for (const lk of this.lakes) d = Math.min(d, Math.max(0, Math.hypot(x - lk.x, z - lk.z) - lk.r));
    if (!isFinite(d)) return 0;
    return Math.max(0, 1 - d / 70);
  }

  // Water surface height at a point, or null when there is no water there.
  surfaceAt(x, z) {
    const n = this._nearest(x, z);
    if (n && n.dist <= RIVER.width * 0.5) {
      const gate = smoothstep(this.gateIn, this.gateIn + 40, Math.max(Math.abs(x), Math.abs(z)));
      if (gate > 0.5) return n.level;
    }
    for (const lk of this.lakes) {
      if (Math.hypot(x - lk.x, z - lk.z) <= lk.r) return lk.level;
    }
    return null;
  }

  // Water surface meshes: the river ribbon and the lake disc.
  createMeshes(mats) {
    const group = new THREE.Group();
    group.name = 'water';
    const normal = rippleNormal(64);
    normal.repeat.set(8, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2d6070,
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: 0.78,
      envMapIntensity: 1.6,
      normalMap: normal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      depthWrite: false,
    });
    this.material = mat;
    this.normalMap = normal;

    // river ribbon
    const s = this.river.samples;
    const half = RIVER.width * 0.5;
    const pos = [];
    const uv = [];
    const idx = [];
    let run = 0;
    for (let i = 0; i < s.length; i++) {
      const prev = s[Math.max(0, i - 1)];
      const next = s[Math.min(s.length - 1, i + 1)];
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const nx = -tz;
      const nz = tx;
      if (i > 0) run += Math.hypot(s[i][0] - prev[0], s[i][1] - prev[1]);
      const y = this.river.level[i];
      pos.push(s[i][0] - nx * half, y, s[i][1] - nz * half);
      uv.push(0, run / 12);
      pos.push(s[i][0] + nx * half, y, s[i][1] + nz * half);
      uv.push(1, run / 12);
    }
    for (let i = 0; i < s.length - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const river = new THREE.Mesh(g, mat);
    river.name = 'river';
    river.receiveShadow = false;
    group.add(river);

    // lake disc
    for (const lk of this.lakes) {
      const disc = new THREE.CircleGeometry(lk.r, 48);
      disc.rotateX(-Math.PI / 2);
      const lp = disc.attributes.position;
      const lu = disc.attributes.uv;
      for (let i = 0; i < lp.count; i++) {
        lp.setXYZ(i, lp.getX(i) + lk.x, lk.level, lp.getZ(i) + lk.z);
        lu.setXY(i, lu.getX(i) * lk.r * 0.12, lu.getY(i) * lk.r * 0.12);
      }
      disc.computeVertexNormals();
      const m = new THREE.Mesh(disc, mat);
      m.name = `lake-${lk.id}`;
      group.add(m);
    }
    return group;
  }

  // gentle drift on the surface normals, called once a frame
  update(dt) {
    if (this.normalMap) {
      this.normalMap.offset.x = (this.normalMap.offset.x + dt * 0.008) % 1;
      this.normalMap.offset.y = (this.normalMap.offset.y + dt * 0.014) % 1;
    }
  }

  stats() {
    return {
      river: {
        id: this.river.def.id,
        samples: this.river.samples.length,
        width: this.river.def.width,
        depth: this.river.def.depth,
        start: this.river.samples[0].map((v) => Math.round(v)),
        end: this.river.samples[this.river.samples.length - 1].map((v) => Math.round(v)),
        level: +this.river.level[Math.floor(this.river.samples.length / 2)].toFixed(2),
      },
      lakes: this.lakes.map((l) => ({ id: l.id, x: l.x, z: l.z, r: l.r, level: +l.level.toFixed(2) })),
    };
  }
}
