// Graphics quality for the expanded world.
//
// The build has to run on a 4-6 GB Android phone, so the expensive knobs are
// in one place and can be moved together: how much ground is streamed, how
// many instanced props are worth drawing, the render resolution, shadows, the
// far plane and the post pass. "auto" reads the device hints the browser gives
// and is what a phone gets unless the player overrides it.

export const LEVELS = {
  low: {
    id: 'low',
    label: 'Low',
    chunkRadius: 2,
    caps: { rock: 900, bush: 1800, tree: 450 },
    treeFar: 190,
    trunkFar: 80,
    pixelRatio: 1.0,
    shadows: false,
    far: 300,
    fog: 0.0092,
    post: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    chunkRadius: 3,
    caps: { rock: 2200, bush: 4000, tree: 1200 },
    treeFar: 280,
    trunkFar: 120,
    pixelRatio: 1.25,
    shadows: true,
    far: 380,
    fog: 0.0082,
    post: true,
  },
  high: {
    id: 'high',
    label: 'High',
    chunkRadius: 4,
    caps: { rock: 5000, bush: 9000, tree: 2600 },
    treeFar: 340,
    trunkFar: 165,
    pixelRatio: 1.75,
    shadows: true,
    far: 420,
    fog: 0.0074,
    post: true,
  },
};

export const QUALITY_IDS = ['low', 'medium', 'high'];
const KEY = 'fps.quality';

export function qualityFor(id) {
  return LEVELS[id] || LEVELS.medium;
}

// Device hints only: the browser reports memory in GB (capped at 8) and core
// count. Medium is the floor for the automatic pick, because the step from
// Medium down to Low costs shadows, the post pass and render scale for very
// little saving, and a shadowless flat map is not the build anyone wants to
// open first. Low stays available as an explicit choice, and a device that
// really cannot hold a frame falls back on measured frame time instead.
export function autoQuality(mobile) {
  if (!mobile) return 'high';
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  if (mem <= 2 || cores <= 2) return 'low';
  return 'medium';
}

export function savedQuality() {
  try {
    const v = localStorage.getItem(KEY);
    if (LEVELS[v]) return v;
  } catch (e) {
    /* private mode */
  }
  return null;
}

export function saveQuality(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch (e) {
    /* ignore */
  }
}
