// Design probe: builds the road network against the real terrain function and
// prints what it produces, without a browser. Terrain maths mirrors
// src/world.js (rawHeight + pads) and src/regions.js.
import { makeNoise2D, fbm, smoothstep, lerp } from '../src/utils.js';
import { reliefAt } from '../src/regions.js';
import { RoadNetwork } from '../src/roads.js';

const noise = makeNoise2D(20261229);
const noiseB = makeNoise2D(777);

function rawHeight(x, z) {
  let h = fbm(noise, x * 0.011 + 4.2, z * 0.011 + 7.7, 4) * 8.5;
  h += fbm(noiseB, x * 0.05, z * 0.05, 3) * 1.15;
  const r = Math.hypot(x * 0.85, z * 0.95);
  h += smoothstep(138, 205, r) * 34;
  h += reliefAt(x, z);
  return h;
}

const pads = [
  { x: 0, z: 38, r: 15 },
  { x: -18, z: -16, r: 17 },
  { x: 22, z: -24, r: 19 },
  { x: 15, z: 22, r: 13 },
  { x: -32, z: 12, r: 11 },
  { x: 18, z: 74, r: 24 },
  { x: 78, z: -6, r: 26 },
  { x: -72, z: -66, r: 20 },
  { x: -84, z: 46, r: 16 },
  { x: 60, z: 62, r: 18 },
  { x: 0, z: -70, r: 16 },
];
for (const p of pads) p.h = rawHeight(p.x, p.z);

function baseAt(x, z) {
  let h = rawHeight(x, z);
  for (const p of pads) {
    const d = Math.hypot(x - p.x, z - p.z);
    const w = 1 - smoothstep(p.r * 0.5, p.r, d);
    h = lerp(h, p.h, w * 0.94);
  }
  return h;
}

const net = new RoadNetwork({ baseHeightAt: baseAt, detailExtent: 200 });
const st = net.stats();
console.log('routes', st.count, 'total length', st.totalLength, 'bridges', st.bridges);
for (const r of st.routes) {
  console.log(
    `${r.id.padEnd(20)} ${r.kind.padEnd(8)} len ${String(r.length).padStart(5)}m  fill ${String(r.cutFill.fill).padStart(6)}  cut ${String(r.cutFill.cut).padStart(6)}  bridges ${r.bridges.length}` +
      (r.bridges.length ? ' ' + JSON.stringify(r.bridges) : '')
  );
}

// steepness of the ground along each route, to see where it is a mountain
for (const route of net.routes) {
  let worst = 0;
  let worstAt = null;
  for (let i = 1; i < route.base.length; i++) {
    const g = Math.abs(route.base[i] - route.base[i - 1]) / 5;
    if (g > worst) {
      worst = g;
      worstAt = route.samples[i];
    }
  }
  const minY = Math.min(...route.y);
  const maxY = Math.max(...route.y);
  console.log(
    `${route.id.padEnd(20)} road ${minY.toFixed(0)}..${maxY.toFixed(0)}m  ground slope max ${(worst * 100).toFixed(0)}% at ${worstAt.map((v) => v.toFixed(0))}`
  );
}

// --- ASCII terrain map -----------------------------------------------------
const R = 1400, N = 56;
const chars = ' .:-=+*#%@';
let rows = [];
for (let j = N; j >= 0; j--) {
  let row = '';
  for (let i = 0; i <= N; i++) {
    const x = -R + (2 * R * i) / N;
    const z = -R + (2 * R * j) / N;
    const h = baseAt(x, z);
    const gx = (baseAt(x + 5, z) - baseAt(x - 5, z)) / 10;
    const gz = (baseAt(x, z + 5) - baseAt(x, z - 5)) / 10;
    const slope = Math.hypot(gx, gz);
    if (Math.abs(x) <= 200 && Math.abs(z) <= 200) { row += 'M'; continue; }
    if (slope > 0.9) { row += '^'; continue; }
    const b = Math.min(chars.length - 1, Math.max(0, Math.round((h + 20) / 26)));
    row += chars[b];
  }
  rows.push(row);
}
console.log('\nterrain map  x -1400..1400 (left to right), z 1400..-1400 (top to bottom)');
console.log('   ' + Array.from({length: N+1}, (_, i) => (i % 7 === 0 ? String.fromCharCode(97 + (i/7)%26) : ' ')).join(''));
rows.forEach((r, k) => console.log(String(k).padStart(3), r));

// steep fraction of the finished road
for (const route of net.routes) {
  let steep = 0, worst = 0;
  for (let i = 1; i < route.y.length; i++) {
    const g = Math.abs(route.y[i] - route.y[i - 1]) / 5;
    if (g > 0.16) steep++;
    if (g > worst) worst = g;
  }
  console.log(`${route.id.padEnd(20)} road slope: worst ${(worst * 100).toFixed(0)}%  >16% on ${((steep / route.y.length) * 100).toFixed(1)}% of samples`);
}

// gully finder: where would a short bridge look right?
console.log('\nbest gully crossings per route (chord 60-100 m, dip depth vs chord):');
for (const route of net.routes) {
  let best = null;
  for (let i = 0; i + 12 < route.samples.length; i += 1) {
    for (const w of [12, 14, 16, 18]) {
      if (i + w >= route.samples.length) continue;
      const a = route.samples[i], b = route.samples[i + w];
      const ha = route.base[i], hb = route.base[i + w];
      const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (span < 55 || span > 105) continue;
      let minH = Infinity, minAt = null;
      for (let k = i + 1; k < i + w; k++) {
        if (route.base[k] < minH) { minH = route.base[k]; minAt = route.samples[k]; }
      }
      const chord = (ha + hb) / 2;
      const dip = chord - minH;
      if (!best || dip > best.dip) best = { dip, span, minAt, chord, i, w };
    }
  }
  if (best) console.log(`  ${route.id.padEnd(20)} dip ${best.dip.toFixed(1)} m over ${best.span.toFixed(0)} m at ${best.minAt.map(v=>v.toFixed(0))} (chord ${best.chord.toFixed(0)} m)`);
}
