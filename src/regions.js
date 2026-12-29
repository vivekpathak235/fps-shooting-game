// Geographical regions for the expanded world.
//
// The hand-built map is 400 m across and keeps its own terrain. Everything
// past that is generated from the same height function the chunk streamer
// samples, so the two meet with no seam. This module owns the part of that
// function that makes the far world interesting: mountain ranges, ridges,
// valleys and forest, plus the ground tint and the tree density each region
// asks for.
//
// Every contribution here is gated to start outside the built map, so adding
// or retuning a region can never move a building, a road or the spawn yard.

import { clamp, lerp, smoothstep, makeNoise2D, fbm } from './utils.js';

const nRidge = makeNoise2D(4242);
const nDetail = makeNoise2D(9191);
const nTint = makeNoise2D(31337);

// Built map edge. Relief only starts past GATE_IN so the hand-built area is
// untouched, and is at full strength by GATE_OUT.
const GATE_IN = 250;
const GATE_OUT = 430;

export const REGIONS = [
  { id: 'alpine', name: 'Northern Range', x: 980, z: -980, r: 900, type: 'alpine' },
  { id: 'forest', name: 'Blackpine Forest', x: -640, z: -840, r: 660, type: 'forest' },
  { id: 'rocky', name: 'Western Crags', x: -900, z: 280, r: 680, type: 'rocky' },
  { id: 'valley', name: 'Long Valley', x: 140, z: 1000, r: 760, type: 'valley' },
  { id: 'ridge', name: 'East Ridgeline', x: 1180, z: 430, r: 560, type: 'ridge' },
  { id: 'plain', name: 'South Plains', x: 860, z: 1280, r: 720, type: 'plain' },
];

function weightOf(reg, x, z) {
  const d = Math.hypot(x - reg.x, z - reg.z);
  return 1 - smoothstep(reg.r * 0.4, reg.r, d);
}

// Ridge noise: sharp crests instead of rolling hills. 1 - |fbm| peaks where
// the noise crosses zero, which is what gives a mountain its spine.
function ridge(x, z, scale, seed) {
  const n = fbm(nRidge, x * scale + seed, z * scale, 3);
  return Math.pow(1 - Math.abs(n), 1.7);
}

function reliefOf(type, x, z) {
  switch (type) {
    case 'alpine':
      return ridge(x, z, 0.0034, 11.3) * 250 + fbm(nDetail, x * 0.011, z * 0.011, 3) * 34;
    case 'ridge':
      return ridge(x, z, 0.0029, 4.7) * 175 + fbm(nDetail, x * 0.013, z * 0.013, 3) * 24;
    case 'rocky':
      return ridge(x, z, 0.0052, 21.9) * 110 + fbm(nDetail, x * 0.016, z * 0.016, 4) * 34;
    case 'forest':
      return fbm(nDetail, x * 0.008 + 5.5, z * 0.008, 3) * 26 + 8;
    case 'valley':
      return -16 + fbm(nDetail, x * 0.006 + 2.2, z * 0.006, 3) * 12;
    case 'plain':
      return fbm(nDetail, x * 0.0045 + 8.1, z * 0.0045, 2) * 10 - 5;
    default:
      return 0;
  }
}

// Summed, weighted region relief for a point, already gated so the built map
// and the ring right around it are untouched.
export function reliefAt(x, z) {
  const gate = smoothstep(GATE_IN, GATE_OUT, Math.hypot(x, z));
  if (gate <= 0) return 0;
  let sum = 0;
  let total = 0;
  for (const reg of REGIONS) {
    const w = weightOf(reg, x, z);
    if (w <= 0.001) continue;
    sum += reliefOf(reg.type, x, z) * w;
    total += w;
  }
  if (total <= 0) return 0;
  return (sum / Math.max(1, total)) * gate;
}

// Dominant region at a point, plus its weight, for tint and prop density.
export function regionAt(x, z) {
  let best = null;
  let bestW = 0;
  for (const reg of REGIONS) {
    const w = weightOf(reg, x, z);
    if (w > bestW) {
      bestW = w;
      best = reg;
    }
  }
  return { region: best, weight: bestW };
}

const TINTS = {
  alpine: [0.82, 0.86, 0.88],
  ridge: [0.86, 0.85, 0.82],
  rocky: [0.94, 0.9, 0.82],
  forest: [0.74, 0.92, 0.74],
  valley: [1.06, 1.0, 0.84],
  plain: [1.08, 0.99, 0.8],
};

// Ground tint for a point: region colour, then rock where it is steep or high
// enough to be above the treeline. Returns multipliers on the grass texture.
export function tintAt(x, z, height, slope) {
  const gate = smoothstep(GATE_IN, GATE_OUT, Math.hypot(x, z));
  const { region, weight } = regionAt(x, z);
  let r = 1;
  let g = 1;
  let b = 1;
  if (region && weight > 0.001) {
    const t = TINTS[region.type] || [1, 1, 1];
    const w = weight * gate;
    r = lerp(1, t[0], w);
    g = lerp(1, t[1], w);
    b = lerp(1, t[2], w);
  }
  // bare rock on steep faces and on the high ground
  const rocky = clamp(smoothstep(0.34, 0.7, slope) * 1.0 + smoothstep(90, 170, height) * 1.0, 0, 1) * gate;
  if (rocky > 0) {
    r = lerp(r, 0.63, rocky);
    g = lerp(g, 0.64, rocky);
    b = lerp(b, 0.66, rocky);
  }
  return [r, g, b];
}

// How many trees a point wants: dense in the forest, thinning with altitude
// and slope, sparse in the plains.
const DENSITY = {
  forest: 1.0,
  alpine: 0.42,
  ridge: 0.2,
  rocky: 0.1,
  valley: 0.22,
  plain: 0.05,
};

export function treeDensityAt(x, z, height, slope) {
  const gate = smoothstep(GATE_IN, GATE_OUT, Math.hypot(x, z));
  if (gate <= 0) return 0;
  const { region, weight } = regionAt(x, z);
  const base = region ? (DENSITY[region.type] ?? 0.1) : 0.08;
  // treeline and steep ground stay bare
  const alt = 1 - smoothstep(105, 165, height);
  const steep = 1 - smoothstep(0.5, 0.85, slope);
  const patch = 0.55 + 0.45 * fbm(nTint, x * 0.02, z * 0.02, 2);
  return clamp(base * weight * gate * alt * steep * patch, 0, 1);
}

// Colour a rock or a tree takes in a region, so props do not look pasted on.
export function propTint(x, z) {
  const { region } = regionAt(x, z);
  if (!region) return [1, 1, 1];
  if (region.type === 'forest') return [0.86, 1.0, 0.86];
  if (region.type === 'alpine') return [0.9, 0.96, 0.94];
  if (region.type === 'valley' || region.type === 'plain') return [1.06, 1.0, 0.86];
  return [0.95, 0.94, 0.92];
}
