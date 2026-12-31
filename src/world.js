import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { clamp, lerp, smoothstep, makeNoise2D, fbm, mulberry32 } from './utils.js';
import { reliefAt, tintAt, treeDensityAt } from './regions.js';
import { RoadNetwork, createRoadMeshes, roadColliders } from './roads.js';
import { SITES, buildSites } from './sites.js';
import { WaterSystem } from './water.js';

const BASE = import.meta.env.BASE_URL || './';
const MAP = 400;
const SEG = 240;
const HALF = MAP / 2;
const BOUND = 2600; // playable half-extent: the invisible wall sits just outside it
const DETAIL = 200; // half-extent of the hand-built detailed map

// ---------------------------------------------------------------------------
// texture loading
// ---------------------------------------------------------------------------
function loadTexture(loader, url, srgb) {
  return new Promise((resolve) => {
    loader.load(
      url,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 4;
        resolve(t);
      },
      undefined,
      () => resolve(null)
    );
  });
}

// Box geometry whose UVs are scaled to world size, so textures do not stretch.
function makeBoxGeo(w, h, d, tile = 2) {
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

export async function createWorld(renderer, scene, onProgress = () => {}) {
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();
  const mgr = new THREE.LoadingManager();
  mgr.onProgress = (url, loaded, total) => onProgress(loaded / Math.max(1, total));

  const texNames = ['grass', 'dirt', 'rock', 'wood', 'concrete', 'metal'];
  const tex = {};
  const jobs = [];
  for (const name of texNames) {
    tex[name] = {};
    jobs.push(
      loadTexture(loader, `${BASE}textures/${name}_diffuse.jpg`, true).then((t) => {
        tex[name].map = t;
        if (t) t.anisotropy = maxAniso;
      }),
      loadTexture(loader, `${BASE}textures/${name}_nor_gl.jpg`, false).then((t) => (tex[name].normal = t)),
      loadTexture(loader, `${BASE}textures/${name}_arm.jpg`, false).then((t) => (tex[name].arm = t))
    );
  }
  const hdriPromise = new Promise((resolve) => {
    new RGBELoader().load(
      `${BASE}hdri/sky_1k.hdr`,
      (t) => {
        t.mapping = THREE.EquirectangularReflectionMapping;
        resolve(t);
      },
      undefined,
      () => resolve(null)
    );
  });
  const [hdri] = await Promise.all([hdriPromise, Promise.all(jobs)]);
  onProgress(1);

  // -------------------------------------------------------------------------
  // materials
  // -------------------------------------------------------------------------
  // Poly Haven sets ship an ARM map: R = ambient occlusion, G = roughness, B = metalness.
  // One texture drives all three, so a full PBR surface costs three files, not five.
  function mat(name, opts = {}) {
    const t = tex[name];
    const arm = t.arm || null;
    if (arm) arm.channel = 0; // primary UVs (our geometry carries world-scale UVs)
    const m = new THREE.MeshStandardMaterial({
      map: t.map || null,
      normalMap: t.normal || null,
      aoMap: arm,
      roughnessMap: arm,
      metalnessMap: arm,
      metalness: opts.metalness ?? (arm ? 1 : 0),
      roughness: opts.roughness ?? 1,
      color: opts.color ?? 0xffffff,
      vertexColors: !!opts.vertexColors,
      flatShading: !!opts.flat,
      aoMapIntensity: opts.ao ?? 1,
    });
    if (t.normal) {
      const ns = opts.normalScale ?? 1.1;
      m.normalScale.set(ns, ns);
    }
    return m;
  }


  const safeTangents = (g) => {
    if (!g || !g.index || !g.attributes.uv || !g.attributes.normal || !g.attributes.position) return g;
    try {
      g.computeTangents();
    } catch (_) {}
    return g;
  };

  // Tileable normal maps generated in the browser, so the surfaces that have no
  // downloaded normal map still get real relief without adding a single byte to
  // the page weight. Value noise on a wrapped grid, then central differences.
  function makeNormalTexture(size = 128, opts = {}) {
    const { seed = 7, cells = 8, strength = 2.0, stretchX = 1, stretchY = 1, octaves = 3 } = opts;
    const height = new Float32Array(size * size);
    for (let o = 0; o < octaves; o++) {
      const c = Math.max(2, Math.round(cells * Math.pow(2, o)));
      const rnd = mulberry32(seed + o * 131);
      const grid = new Float32Array(c * c);
      for (let i = 0; i < grid.length; i++) grid[i] = rnd();
      const amp = 1 / Math.pow(1.9, o);
      const smooth = (t) => t * t * (3 - 2 * t);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const fx = ((x / size) * stretchX * c) % c;
          const fy = ((y / size) * stretchY * c) % c;
          const x0 = Math.floor(fx) % c;
          const y0 = Math.floor(fy) % c;
          const x1 = (x0 + 1) % c;
          const y1 = (y0 + 1) % c;
          const tx = smooth(fx - Math.floor(fx));
          const ty = smooth(fy - Math.floor(fy));
          const a = grid[y0 * c + x0];
          const b = grid[y0 * c + x1];
          const d = grid[y1 * c + x0];
          const e = grid[y1 * c + x1];
          height[y * size + x] += amp * lerp(lerp(a, b, tx), lerp(d, e, tx), ty);
        }
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const hL = height[y * size + ((x - 1 + size) % size)];
        const hR = height[y * size + ((x + 1) % size)];
        const hU = height[((y - 1 + size) % size) * size + x];
        const hD = height[((y + 1) % size) * size + x];
        const nx = (hL - hR) * strength;
        const ny = (hU - hD) * strength;
        const nz = 1;
        const len = Math.hypot(nx, ny, nz);
        const i = (y * size + x) * 4;
        img.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        img.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        img.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = maxAniso;
    return t;
  }

  // Procedural plastic: roughness variation plus a fine normal, generated at
  // runtime so it costs no download.
  function makePlasticMaps(size = 256) {
    const rnd = mulberry32(9182);
    const grain = new Float32Array(size * size);
    const heights = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) grain[i] = rnd();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let sum = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            sum += grain[((y + oy + size) % size) * size + ((x + ox + size) % size)];
          }
        }
        heights[y * size + x] = sum / 9;
      }
    }
    const mkCanvas = (size) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      return c;
    };
    const normalCanvas = mkCanvas(size);
    const nctx = normalCanvas.getContext('2d');
    const nimg = nctx.createImageData(size, size);
    const strength = 2.2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const hL = heights[y * size + ((x - 1 + size) % size)];
        const hR = heights[y * size + ((x + 1) % size)];
        const hU = heights[((y - 1 + size) % size) * size + x];
        const hD = heights[((y + 1) % size) * size + x];
        const nx = (hL - hR) * strength;
        const ny = (hU - hD) * strength;
        const nz = 1;
        const len = Math.hypot(nx, ny, nz);
        const i = (y * size + x) * 4;
        nimg.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        nimg.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        nimg.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        nimg.data[i + 3] = 255;
      }
    }
    nctx.putImageData(nimg, 0, 0);

    const roughCanvas = mkCanvas(size);
    const rctx = roughCanvas.getContext('2d');
    const rimg = rctx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = Math.round((0.68 + (heights[i] - 0.5) * 0.18) * 255);
      rimg.data[i * 4] = 255;
      rimg.data[i * 4 + 1] = v;
      rimg.data[i * 4 + 2] = 0;
      rimg.data[i * 4 + 3] = 255;
    }
    rctx.putImageData(rimg, 0, 0);

    const mk = (canvas, srgb) => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = maxAniso;
      return t;
    };
    return { normal: mk(normalCanvas, false), rough: mk(roughCanvas, false) };
  }

  const M = {
    grass: mat('grass', { vertexColors: true, roughness: 1, normalScale: 1.35 }),
    dirt: mat('dirt', { roughness: 1 }),
    rock: mat('rock', { roughness: 0.95, normalScale: 1.4 }),
    wood: mat('wood', { roughness: 0.85, normalScale: 1.25 }),
    woodDark: mat('wood', { roughness: 0.9, color: 0x9a8f84, normalScale: 1.2 }),
    concrete: mat('concrete', { roughness: 0.92, normalScale: 1.3 }),
    metal: mat('metal', { metalness: 1, roughness: 1, color: 0xa8adb4, normalScale: 1.25 }),
    metalDark: mat('metal', { metalness: 1, roughness: 1, color: 0x6f747b, normalScale: 1.25 }),
    bark: (() => {
      const n = makeNormalTexture(128, { seed: 11, cells: 7, strength: 3.2, stretchX: 3.2, stretchY: 0.35 });
      const m = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95, normalMap: n });
      m.normalScale.set(1.6, 1.6);
      return m;
    })(),
    pine: (() => {
      const n = makeNormalTexture(128, { seed: 21, cells: 14, strength: 1.9 });
      const m = new THREE.MeshStandardMaterial({ color: 0x2c4a2e, roughness: 0.95, flatShading: true, normalMap: n });
      m.normalScale.set(0.9, 0.9);
      return m;
    })(),
    leaf: (() => {
      const n = makeNormalTexture(128, { seed: 23, cells: 12, strength: 2.1 });
      const m = new THREE.MeshStandardMaterial({ color: 0x3e6134, roughness: 0.95, flatShading: true, normalMap: n });
      m.normalScale.set(1.0, 1.0);
      return m;
    })(),
    rockLow: (() => {
      const n = makeNormalTexture(128, { seed: 31, cells: 5, strength: 2.8 });
      const m = new THREE.MeshStandardMaterial({ color: 0x6a6860, roughness: 0.95, flatShading: true, normalMap: n });
      m.normalScale.set(1.3, 1.3);
      return m;
    })(),
    glass: new THREE.MeshStandardMaterial({
      color: 0x2a3d47,
      metalness: 0.35,
      roughness: 0.05,
      envMapIntensity: 2.2,
      transparent: true,
      opacity: 0.92,
    }),
    sandbag: (() => {
      const n = makeNormalTexture(128, { seed: 41, cells: 18, strength: 1.7, stretchX: 2.6, stretchY: 0.8 });
      n.repeat.set(2, 2);
      const m = new THREE.MeshStandardMaterial({
        map: tex.dirt.map || null,
        color: 0x8a8168,
        roughness: 1,
        normalMap: n,
      });
      m.normalScale.set(1.25, 1.25);
      return m;
    })(),
    grassTuft: (() => {
      const n = makeNormalTexture(64, { seed: 51, cells: 10, strength: 1.6 });
      return new THREE.MeshLambertMaterial({ color: 0x7d9a5c, emissive: 0x1d2614, side: THREE.DoubleSide });
    })(),
    plastic: (() => {
      const pm = makePlasticMaps(256);
      pm.normal.repeat.set(3, 3);
      pm.rough.repeat.set(3, 3);
      const m = new THREE.MeshStandardMaterial({
        color: 0x2a2d33,
        roughnessMap: pm.rough,
        normalMap: pm.normal,
        roughness: 1,
        metalness: 0,
      });
      m.normalScale.set(0.45, 0.45);
      return m;
    })(),
    road: mat('dirt', { roughness: 1, color: 0xcfc6b6 }),
    roof: (() => {
      const m = mat('metal', { metalness: 0.3, roughness: 0.95, color: 0x6a7078 });
      m.roughnessMap = null;
      m.metalnessMap = null;
      m.envMapIntensity = 0.5;
      return m;
    })(),
  };
  // Down-facing roof faces see only the hemisphere's ground colour, which reads
  // as a hole from the ground. Each underside gets its own constant term here so
  // the fix is local to those faces: the hemisphere light and every other
  // surface in the game are untouched.
  for (const [under, from, tint] of [
    ['roofUnder', 'woodDark', 0x6b5847],
    ['metalUnder', 'metal', 0x565b61],
    ['concreteUnder', 'concrete', 0x59544d],
    ['interior', 'road', 0x8b8377],
  ]) {
    const m = M[from].clone();
    m.emissive = new THREE.Color(tint);
    m.emissiveIntensity = 1;
    M[under] = m;
  }

  // -------------------------------------------------------------------------
  // terrain
  // -------------------------------------------------------------------------
  const noise = makeNoise2D(20261229);
  const noiseB = makeNoise2D(777);

  function rawHeight(x, z) {
    let h = fbm(noise, x * 0.011 + 4.2, z * 0.011 + 7.7, 4) * 8.5;
    h += fbm(noiseB, x * 0.05, z * 0.05, 3) * 1.15;
    const r = Math.hypot(x * 0.85, z * 0.95);
    h += smoothstep(138, 205, r) * 34;
    // mountains, ridges and valleys: zero inside the built map, full strength
    // past the ring around it
    h += reliefAt(x, z);
    return h;
  }

  const pads = [
    { x: 0, z: 38, r: 15 }, // spawn yard
    { x: -18, z: -16, r: 17 }, // outpost
    { x: 22, z: -24, r: 19 }, // warehouse
    { x: 15, z: 22, r: 13 }, // cabin
    { x: -32, z: 12, r: 11 }, // tower
    // --- expansion ---
    { x: 18, z: 74, r: 24 }, // north village
    { x: 78, z: -6, r: 26 }, // quarry
    { x: -72, z: -66, r: 20 }, // bunker line
    { x: -84, z: 46, r: 16 }, // radio hill
    { x: 60, z: 62, r: 18 }, // open field
    { x: 0, z: -70, r: 16 }, // south checkpoint
  ];
  // flat ground under every combat location, so nothing is built on a slope
  for (const site of SITES) pads.push({ x: site.x, z: site.z, r: site.pad });
  for (const p of pads) p.h = rawHeight(p.x, p.z);

  function terrainBase(x, z) {
    let h = rawHeight(x, z);
    for (const p of pads) {
      const d = Math.hypot(x - p.x, z - p.z);
      const w = 1 - smoothstep(p.r * 0.5, p.r, d);
      h = lerp(h, p.h, w * 0.94);
    }
    return h;
  }

  const step = MAP / SEG;
  const heights = new Float32Array((SEG + 1) * (SEG + 1));
  for (let j = 0; j <= SEG; j++) {
    for (let i = 0; i <= SEG; i++) {
      heights[j * (SEG + 1) + i] = terrainBase(-HALF + i * step, -HALF + j * step);
    }
  }

  function terrainY(x, z) {
    const fx = (x + HALF) / step;
    const fz = (z + HALF) / step;
    const i = clamp(Math.floor(fx), 0, SEG - 1);
    const j = clamp(Math.floor(fz), 0, SEG - 1);
    const tx = clamp(fx - i, 0, 1);
    const tz = clamp(fz - j, 0, 1);
    const h00 = heights[j * (SEG + 1) + i];
    const h10 = heights[j * (SEG + 1) + i + 1];
    const h01 = heights[(j + 1) * (SEG + 1) + i];
    const h11 = heights[(j + 1) * (SEG + 1) + i + 1];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  // -------------------------------------------------------------------------
  // roads, trails and bridges
  // -------------------------------------------------------------------------
  // Every route is a levelled bed in this height field plus its own surface
  // mesh. The bed does nothing inside the hand-built map: those 400 m keep the
  // ground they already had, and a route only starts levelling past its edge.
  const roads = new RoadNetwork({
    baseHeightAt: terrainBase,
    detailSurfaceAt: terrainY,
    detailExtent: DETAIL,
  });

  function roadsHeightAt(x, z) {
    const b = terrainBase(x, z);
    const bed = roads.bedAt(x, z);
    return bed ? lerp(b, bed.y, bed.w) : b;
  }

  // -------------------------------------------------------------------------
  // water
  // -------------------------------------------------------------------------
  // The river is carved out of the road-levelled ground, so a channel always
  // wins over a road bed: the road has to bridge it, not fill it.
  const water = new WaterSystem({ baseHeightAt: roadsHeightAt, detailExtent: DETAIL });

  function heightAt(x, z) {
    const h = roadsHeightAt(x, z);
    const wb = water.bedAt(x, z);
    return wb ? Math.min(h, lerp(h, wb.y, wb.w)) : h;
  }

  function terrainColorAt(x, z) {
    const n = fbm(noiseB, x * 0.06, z * 0.06, 3);
    const n2 = fbm(noise, x * 0.02 + 3.1, z * 0.02 + 8.4, 3);
    const shade = clamp(0.92 + n * 0.14, 0.72, 1.08);
    const dry = clamp(0.5 + n2 * 0.9, 0, 1) * 0.2;
    const base = [shade * (0.82 + dry * 0.55), shade * (0.97 + dry * 0.12), shade * (0.78 - dry * 0.02)];
    // region tint, and bare rock on the steep and the high ground
    const h = terrainBase(x, z);
    const dx = terrainBase(x + 2, z) - terrainBase(x - 2, z);
    const dz = terrainBase(x, z + 2) - terrainBase(x, z - 2);
    const slope = Math.hypot(dx, dz) / 4;
    const t = tintAt(x, z, h, slope);
    return [base[0] * t[0], base[1] * t[1], base[2] * t[2]];
  }

  const pos = [];
  const uvs = [];
  const cols = [];
  const idx = [];
  for (let j = 0; j <= SEG; j++) {
    for (let i = 0; i <= SEG; i++) {
      const x = -HALF + i * step;
      const z = -HALF + j * step;
      const y = heights[j * (SEG + 1) + i];
      pos.push(x, y, z);
      uvs.push(x / 4.6, z / 4.6);
      const c = terrainColorAt(x, z);
      cols.push(c[0], c[1], c[2]);
    }
  }
  for (let j = 0; j < SEG; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = j * (SEG + 1) + i;
      const b = a + 1;
      const c = a + SEG + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  terrainGeo.setIndex(idx);
  terrainGeo.computeVertexNormals();

  safeTangents(terrainGeo);
  const terrain = new THREE.Mesh(terrainGeo, M.grass);
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  scene.add(terrain);

  const targets = [terrain];
  const colliders = []; // THREE.Box3 list

  function addCollider(box) {
    colliders.push(box);
  }

  // -------------------------------------------------------------------------
  // helper builders
  // -------------------------------------------------------------------------
  const root = new THREE.Group();
  scene.add(root);

  function box(w, h, d, x, y, z, material, opts = {}) {
    const m = new THREE.Mesh(makeBoxGeo(w, h, d, opts.tile ?? 2), material);
    m.position.set(x, y, z);
    if (opts.rotY) m.rotation.y = opts.rotY;
    if (opts.rotX) m.rotation.x = opts.rotX;
    if (opts.rotZ) m.rotation.z = opts.rotZ;
    m.castShadow = opts.shadow !== false;
    m.receiveShadow = true;
    (opts.parent || root).add(m);
    if (opts.collide !== false) {
      m.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(m);
      addCollider(b);
    }
    if (opts.raycast !== false) targets.push(m);
    return m;
  }

  // dirt roads / yards conformed to the terrain
  function groundPatch(points, width, material, yOff = 0.035) {
    const curve = new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(p[0], 0, p[1])),
      false,
      'catmullrom',
      0.5
    );
    const steps = Math.max(24, Math.floor(curve.getLength() / 1.5));
    const positions = [];
    const uv = [];
    const indices = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t);
      const nx = -tan.z;
      const nz = tan.x;
      const halfW = width / 2;
      for (const s of [-1, 1]) {
        const x = p.x + nx * halfW * s;
        const z = p.z + nz * halfW * s;
        positions.push(x, terrainY(x, z) + yOff, z);
        uv.push(s === -1 ? 0 : 1, (t * curve.getLength()) / 4);
      }
    }
    for (let i = 0; i < steps; i++) {
      const a = i * 2;
      // wound so the face normal points up: (left_i, right_i, left_i+1).
      // It was the other way round, which pointed every road and yard face at
      // the ground and front-face culled the whole lot from above.
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.material.polygonOffset = true;
    mesh.material.polygonOffsetFactor = -2;
    mesh.material.polygonOffsetUnits = -2;
    scene.add(mesh);
    return mesh;
  }

  groundPatch(
    [
      [0, 46],
      [0.5, 30],
      [-3, 18],
      [-9, 4],
      [-15, -8],
      [-18, -12],
    ],
    3.6,
    M.road
  );
  groundPatch(
    [
      [0, 26],
      [6, 16],
      [12, 4],
      [17, -8],
      [21, -18],
    ],
    3.2,
    M.road
  );
  groundPatch(
    [
      [-15, -8],
      [-24, 2],
      [-30, 10],
    ],
    2.6,
    M.road
  );
  // --- expansion roads ---
  groundPatch([[0, 46], [2, 56], [8, 66], [16, 74]], 3.4, M.road);
  groundPatch([[34, -24], [50, -18], [66, -12], [78, -6]], 3.4, M.road);
  groundPatch([[-32, 12], [-50, 8], [-66, 24], [-84, 44]], 2.8, M.road);
  groundPatch([[-18, -16], [-32, -34], [-52, -50], [-70, -64]], 2.8, M.road);
  groundPatch([[0, 46], [22, 44], [42, 52], [58, 62]], 3.0, M.road);
  groundPatch([[0, -34], [0, -52], [0, -70]], 3.2, M.road);

  // road surfaces: asphalt, dirt tracks and trails, plus bridge structures
  M.roadAsphalt = mat('concrete', { roughness: 0.96, color: 0x6f7175, normalScale: 0.9 });
  M.roadDirt = mat('dirt', { roughness: 1, color: 0xd8cfbe });
  M.roadAsphalt.side = THREE.DoubleSide;
  M.roadDirt.side = THREE.DoubleSide;
  M.roadDeck = mat('concrete', { roughness: 0.9, color: 0x8d8a84, normalScale: 1.1 });
  M.roadDeck.side = THREE.DoubleSide;
  const roadGroup = createRoadMeshes(roads, {
    asphalt: M.roadAsphalt,
    dirt: M.roadDirt,
    deck: M.roadDeck,
    concrete: M.concrete,
    metalDark: M.metalDark,
  });
  root.add(roadGroup);
  for (const b of roadColliders(roads)) colliders.push(b);
  root.add(water.createMeshes({}));

  // -------------------------------------------------------------------------
  // buildings
  // -------------------------------------------------------------------------
  function outpost(cx, cz) {
    const y0 = terrainY(cx, cz);
    const w = 12;
    const d = 8.4;
    const h = 3.4;
    const t = 0.36;
    const doorW = 1.8;
    const g = new THREE.Group();
    root.add(g);
    const add = (bw, bh, bd, x, y, z, m, o = {}) =>
      box(bw, bh, bd, cx + x, y0 + y, cz + z, m, { ...o, parent: g });

    // floor slab (slightly above terrain so the pad reads as concrete)
    add(w + 0.6, 0.16, d + 0.6, 0, 0.08, 0, M.concrete, { collide: false, tile: 3, shadow: false });

    // front wall (facing +z) with a door gap
    const sideW = (w - doorW) / 2;
    add(sideW, h, t, -(doorW / 2 + sideW / 2), h / 2 + 0.16, d / 2, M.concrete, { tile: 2.4 });
    add(sideW, h, t, doorW / 2 + sideW / 2, h / 2 + 0.16, d / 2, M.concrete, { tile: 2.4 });
    add(doorW, h - 2.25, t, 0, h - (h - 2.25) / 2 + 0.16, d / 2, M.concrete, { tile: 2.4 });

    // back wall
    add(w, h, t, 0, h / 2 + 0.16, -d / 2, M.concrete, { tile: 2.4 });
    // side walls
    add(t, h, d, -w / 2, h / 2 + 0.16, 0, M.concrete, { tile: 2.4 });
    add(t, h, d, w / 2, h / 2 + 0.16, 0, M.concrete, { tile: 2.4 });

    // windows (decorative glass panels set into the wall face)
    const winMat = M.glass;
    for (const wx of [-3.6, 3.6]) {
      const wm = new THREE.Mesh(makeBoxGeo(2.0, 1.1, 0.08, 1), winMat);
      wm.position.set(cx + wx, y0 + 2.0, cz + d / 2 + 0.2);
      g.add(wm);
      const frame = box(2.2, 1.3, 0.1, cx + wx, y0 + 2.0, cz + d / 2 + 0.15, M.metalDark, {
        parent: g,
        collide: false,
        shadow: false,
      });
      frame.scale.set(1, 1, 1);
      // window sill blocks the opening so the player cannot walk through glass
      add(2.2, 0.9, 0.3, wx, 0.9, d / 2 + 0.12, M.concrete, { collide: true, shadow: false });
    }
    // side windows
    for (const wz of [-2, 2]) {
      const wm = new THREE.Mesh(makeBoxGeo(0.08, 1.1, 1.8, 1), winMat);
      wm.position.set(cx - w / 2 - 0.2, y0 + 2.0, cz + wz);
      g.add(wm);
    }

    // roof slab + parapet
    add(w + 0.9, 0.28, d + 0.9, 0, h + 0.3, 0, M.concrete, { collide: false, tile: 3 });
    for (const [px, pz, pw, pd] of [
      [0, (d + 0.9) / 2, w + 0.9, 0.22],
      [0, -(d + 0.9) / 2, w + 0.9, 0.22],
      [(w + 0.9) / 2, 0, 0.22, d + 0.9],
      [-(w + 0.9) / 2, 0, 0.22, d + 0.9],
    ]) {
      add(pw, 0.5, pd, px, h + 0.65, pz, M.concrete, { collide: false, shadow: false });
    }

    // door frame + awning
    for (const sx of [-1, 1]) {
      add(0.14, 2.35, 0.2, sx * (doorW / 2 + 0.07), 1.18, d / 2 + 0.05, M.metalDark, { collide: false, shadow: false });
    }
    add(doorW + 0.4, 0.14, 0.2, 0, 2.4, d / 2 + 0.05, M.metalDark, { collide: false, shadow: false });
    const awning = new THREE.Mesh(makeBoxGeo(3.0, 0.09, 1.1, 1.5), M.metal);
    awning.position.set(cx, y0 + 2.75, cz + d / 2 + 0.55);
    awning.rotation.x = -0.14;
    awning.castShadow = true;
    awning.receiveShadow = true;
    g.add(awning);
    targets.push(awning);
    // roof antenna
    add(0.07, 2.4, 0.07, -4.2, h + 1.5, -2.4, M.metalDark, { collide: false, shadow: false });
    add(1.2, 0.05, 0.05, -4.2, h + 2.5, -2.4, M.metalDark, { collide: false, shadow: false });
    add(0.9, 0.05, 0.05, -4.2, h + 2.2, -2.4, M.metalDark, { collide: false, shadow: false });

    // interior: desk, crates, a hanging light
    add(2.6, 0.08, 1.1, -2.6, 1.0, -2.2, M.wood, { tile: 1 });
    add(0.12, 1.0, 0.12, -3.7, 0.5, -2.2, M.metalDark, { collide: false, shadow: false });
    add(0.12, 1.0, 0.12, -1.5, 0.5, -2.2, M.metalDark, { collide: false, shadow: false });
    add(0.9, 0.9, 0.9, 2.6, 0.62, -2.4, M.wood, { tile: 1 });
    add(0.75, 0.75, 0.75, 2.55, 1.45, -2.35, M.wood, { tile: 1, rotY: 0.3 });
    return { x: cx, z: cz, y: y0, w, d };
  }

  function warehouse(cx, cz) {
    const y0 = terrainY(cx, cz);
    const w = 16;
    const d = 11;
    const h = 5.2;
    const t = 0.3;
    const g = new THREE.Group();
    root.add(g);
    const add = (bw, bh, bd, x, y, z, m, o = {}) =>
      box(bw, bh, bd, cx + x, y0 + y, cz + z, m, { ...o, parent: g });

    add(w + 0.4, 0.18, d + 0.4, 0, 0.09, 0, M.concrete, { collide: false, tile: 3, shadow: false });

    // front (south, +z) with a wide roller-door opening
    const doorW = 4.0;
    const sideW = (w - doorW) / 2;
    add(sideW, h, t, -(doorW / 2 + sideW / 2), h / 2 + 0.18, d / 2, M.wood, { tile: 2.2 });
    add(sideW, h, t, doorW / 2 + sideW / 2, h / 2 + 0.18, d / 2, M.wood, { tile: 2.2 });
    add(doorW, h - 4.0, t, 0, h - (h - 4.0) / 2 + 0.18, d / 2, M.wood, { tile: 2.2 });
    // back + sides
    add(w, h, t, 0, h / 2 + 0.18, -d / 2, M.wood, { tile: 2.2 });
    add(t, h, d, -w / 2, h / 2 + 0.18, 0, M.wood, { tile: 2.2 });
    add(t, h, d, w / 2, h / 2 + 0.18, 0, M.wood, { tile: 2.2 });

    // gable roof out of two metal slabs
    const slope = 0.42;
    const roofLen = Math.hypot(w / 2 + 0.7, (w / 2 + 0.7) * Math.tan(slope));
    for (const s of [-1, 1]) {
      const rm = new THREE.Mesh(makeBoxGeo(roofLen, 0.18, d + 1.4, 2), M.metal);
      rm.position.set(cx + s * (w / 4 + 0.1), y0 + h + 0.2 + (w / 4) * Math.tan(slope), cz);
      rm.rotation.z = -s * slope;
      rm.castShadow = true;
      rm.receiveShadow = true;
      g.add(rm);
      targets.push(rm);
    }
    // gable end triangles (thin boxes stepping up)
    for (let i = 0; i < 5; i++) {
      const ww = w - i * (w / 5);
      add(ww, 0.5, 0.2, 0, h + 0.2 + i * 0.45, d / 2 - 0.05, M.wood, { collide: false, shadow: false });
      add(ww, 0.5, 0.2, 0, h + 0.2 + i * 0.45, -d / 2 + 0.05, M.wood, { collide: false, shadow: false });
    }

    // interior: shelves and crates
    for (let i = 0; i < 3; i++) {
      add(0.12, 2.2, 0.12, -6.5 + i * 6.2, 1.1, -4.2, M.metalDark, { collide: false, shadow: false });
    }
    add(6, 0.12, 0.9, -3.4, 1.6, -4.3, M.wood, { tile: 1, collide: false });
    add(6, 0.12, 0.9, -3.4, 0.9, -4.3, M.wood, { tile: 1, collide: false });
    add(1.0, 1.0, 1.0, 3.2, 0.68, -3.0, M.wood, { tile: 1 });
    add(1.0, 1.0, 1.0, 4.4, 0.68, -3.0, M.wood, { tile: 1 });
    add(0.85, 0.85, 0.85, 3.7, 1.6, -3.0, M.wood, { tile: 1, rotY: 0.4 });
    add(2.0, 0.9, 1.0, 1.0, 0.63, 3.0, M.wood, { tile: 1, rotY: 0.2 });
    return { x: cx, z: cz, y: y0, w, d };
  }

  function cabin(cx, cz) {
    const y0 = terrainY(cx, cz);
    const w = 7.4;
    const d = 6.2;
    const h = 2.9;
    const t = 0.26;
    const doorW = 1.5;
    const g = new THREE.Group();
    root.add(g);
    const add = (bw, bh, bd, x, y, z, m, o = {}) =>
      box(bw, bh, bd, cx + x, y0 + y, cz + z, m, { ...o, parent: g });

    add(w + 0.4, 0.2, d + 0.4, 0, 0.1, 0, M.woodDark, { collide: false, tile: 2.5, shadow: false });
    const sideW = (w - doorW) / 2;
    add(sideW, h, t, -(doorW / 2 + sideW / 2), h / 2 + 0.2, d / 2, M.wood, { tile: 2 });
    add(sideW, h, t, doorW / 2 + sideW / 2, h / 2 + 0.2, d / 2, M.wood, { tile: 2 });
    add(doorW, h - 2.1, t, 0, h - (h - 2.1) / 2 + 0.2, d / 2, M.wood, { tile: 2 });
    add(w, h, t, 0, h / 2 + 0.2, -d / 2, M.wood, { tile: 2 });
    add(t, h, d, -w / 2, h / 2 + 0.2, 0, M.wood, { tile: 2 });
    add(t, h, d, w / 2, h / 2 + 0.2, 0, M.wood, { tile: 2 });

    const slope = 0.5;
    const roofLen = Math.hypot(w / 2 + 0.6, (w / 2 + 0.6) * Math.tan(slope));
    for (const s of [-1, 1]) {
      const rm = new THREE.Mesh(makeBoxGeo(roofLen, 0.16, d + 1.0, 2), M.metalDark);
      rm.position.set(cx + s * (w / 4 + 0.05), y0 + h + 0.18 + (w / 4) * Math.tan(slope), cz);
      rm.rotation.z = -s * slope;
      rm.castShadow = true;
      rm.receiveShadow = true;
      g.add(rm);
      targets.push(rm);
    }
    add(1.6, 0.06, 0.9, 0, 0.95, -2.4, M.wood, { tile: 1, collide: false });
    add(0.1, 0.9, 0.1, -0.7, 0.45, -2.4, M.metalDark, { collide: false, shadow: false });
    add(0.1, 0.9, 0.1, 0.7, 0.45, -2.4, M.metalDark, { collide: false, shadow: false });
    add(0.9, 0.55, 0.9, 2.3, 0.47, -1.6, M.woodDark, { tile: 1 });
    return { x: cx, z: cz, y: y0, w, d };
  }

  function tower(cx, cz) {
    const y0 = terrainY(cx, cz);
    const g = new THREE.Group();
    root.add(g);
    const legH = 5.0;
    const half = 1.7;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        box(0.26, legH, 0.26, cx + sx * half, y0 + legH / 2, cz + sz * half, M.wood, {
          parent: g,
          tile: 1.5,
        });
      }
    }
    // cross braces
    for (const s of [-1, 1]) {
      box(0.12, 0.12, half * 2, cx, y0 + legH * 0.55, cz + s * half, M.wood, {
        parent: g,
        collide: false,
        shadow: false,
        tile: 1.5,
      });
      box(half * 2, 0.12, 0.12, cx + s * half, y0 + legH * 0.55, cz, M.wood, {
        parent: g,
        collide: false,
        shadow: false,
        tile: 1.5,
      });
    }
    box(4.4, 0.22, 4.4, cx, y0 + legH + 0.11, cz, M.woodDark, { parent: g, tile: 2 });
    // railings
    for (const [ox, oz, w, d] of [
      [0, 2.1, 4.4, 0.12],
      [0, -2.1, 4.4, 0.12],
      [2.1, 0, 0.12, 4.4],
      [-2.1, 0, 0.12, 4.4],
    ]) {
      box(w, 1.0, d, cx + ox, y0 + legH + 0.72, cz + oz, M.wood, {
        parent: g,
        collide: false,
        shadow: false,
        tile: 1.5,
      });
    }
    // roof
    box(5.0, 0.16, 5.0, cx, y0 + legH + 2.6, cz, M.metalDark, { parent: g, collide: false });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        box(0.14, 1.6, 0.14, cx + sx * 2.1, y0 + legH + 1.9, cz + sz * 2.1, M.wood, {
          parent: g,
          collide: false,
          shadow: false,
          tile: 1.5,
        });
    return { x: cx, z: cz, y: y0 };
  }

  // fence run
  function fence(x1, z1, x2, z2, gapAt = -1) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(2, Math.round(len / 2.6));
    const dx = (x2 - x1) / n;
    const dz = (z2 - z1) / n;
    const ang = Math.atan2(dx, dz);
    for (let i = 0; i < n; i++) {
      if (gapAt >= 0 && Math.abs(i - gapAt) < 1) continue;
      const px = x1 + dx * (i + 0.5);
      const pz = z1 + dz * (i + 0.5);
      const y0 = terrainY(px, pz);
      box(0.16, 1.5, 0.16, px, y0 + 0.75, pz, M.wood, { tile: 1.2, collide: false, shadow: true });
      for (const yy of [0.55, 1.15]) {
        const rail = new THREE.Mesh(makeBoxGeo(0.08, 0.12, Math.hypot(dx, dz) + 0.1, 1.4), M.wood);
        rail.position.set(px, y0 + yy, pz);
        rail.rotation.y = ang;
        rail.castShadow = true;
        root.add(rail);
        targets.push(rail);
      }
      const b = new THREE.Box3(
        new THREE.Vector3(px - 0.4, y0, pz - 0.4),
        new THREE.Vector3(px + 0.4, y0 + 1.5, pz + 0.4)
      );
      addCollider(b);
    }
  }

  const outpostInfo = outpost(-18, -16);
  const warehouseInfo = warehouse(22, -24);
  const cabinInfo = cabin(15, 22);
  tower(-32, 12);

  fence(-46, 34, -8, 34, 9);
  fence(-46, 34, -46, -34, 6);
  fence(-46, -34, -2, -34, 8);
  fence(34, 30, 34, -40, 9);
  fence(34, 30, 10, 32, 7);

  // sandbag emplacements (cover)
  function sandbags(cx, cz, len, ang = 0) {
    const y0 = terrainY(cx, cz);
    const rows = 2;
    for (let r = 0; r < rows; r++) {
      const n = Math.round(len / 0.52);
      const stagger = r % 2 ? 0.26 : 0;
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * 0.52 + stagger;
        const x = cx + Math.cos(ang) * t;
        const z = cz - Math.sin(ang) * t;
        box(0.5, 0.22, 0.34, x, y0 + 0.11 + r * 0.2, z, M.sandbag, {
          rotY: ang + (Math.random() - 0.5) * 0.18,
          tile: 0.9,
          shadow: true,
          raycast: false,
        });
      }
    }
    const halfL = len / 2;
    const x1 = cx - Math.cos(ang) * halfL;
    const z1 = cz + Math.sin(ang) * halfL;
    const x2 = cx + Math.cos(ang) * halfL;
    const z2 = cz - Math.sin(ang) * halfL;
    const pad = 0.3;
    const b = new THREE.Box3(
      new THREE.Vector3(Math.min(x1, x2) - pad, y0, Math.min(z1, z2) - pad),
      new THREE.Vector3(Math.max(x1, x2) + pad, y0 + 0.62, Math.max(z1, z2) + pad)
    );
    addCollider(b);
  }

  sandbags(-8, -6, 4.5, 0.2);
  sandbags(6, -12, 4.0, -0.35);
  sandbags(28, -6, 5.0, 1.35);
  sandbags(-26, -2, 4.0, 0.9);

  // crates + barrels as cover props
  const props = [];
  function crate(x, z, s = 1, rot = 0) {
    const y0 = terrainY(x, z);
    const m = box(s, s, s, x, y0 + s / 2, z, M.wood, { rotY: rot, tile: 1 });
    props.push(m);
    return m;
  }
  function barrel(x, z, mat = M.metalDark) {
    const y0 = terrainY(x, z);
    const g = new THREE.CylinderGeometry(0.32, 0.32, 0.92, 12);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y0 + 0.46, z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    targets.push(m);
    addCollider(new THREE.Box3(new THREE.Vector3(x - 0.34, y0, z - 0.34), new THREE.Vector3(x + 0.34, y0 + 0.92, z + 0.34)));
    return m;
  }

  crate(28, -16, 1.1, 0.2);
  crate(28.9, -17.2, 0.9, -0.4);
  crate(28.4, -16.6, 0.8, 0.1).position.y += 1.1;
  crate(12, -18, 1.0, 0.5);
  crate(11.2, -17.1, 0.85, -0.2);
  crate(-12, -20, 1.0, 0.3);
  crate(-10, 6, 0.9, -0.5);
  crate(20, 8, 1.0, 0.8);
  barrel(26, -14);
  barrel(26.9, -13.4);
  barrel(27.6, -14.6);
  barrel(-14, -22, M.woodDark);
  barrel(-24, 16);

  // -------------------------------------------------------------------------
  // vegetation
  // -------------------------------------------------------------------------
  const rnd = mulberry32(991);
  const roadPts = [
    [0, 46],
    [0.5, 30],
    [-3, 18],
    [-9, 4],
    [-15, -8],
    [-18, -12],
    [6, 16],
    [12, 4],
    [17, -8],
    [21, -18],
    [-24, 2],
    [-30, 10],
  ];
  function distToRoad(x, z) {
    let best = 1e9;
    for (const p of roadPts) best = Math.min(best, Math.hypot(x - p[0], z - p[1]));
    return best;
  }
  function isFree(x, z, margin = 3) {
    for (const p of pads) if (Math.hypot(x - p.x, z - p.z) < p.r + margin) return false;
    if (distToRoad(x, z) < margin + 2) return false;
    return true;
  }

  // conifer: trunk + 3 cones
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 2.2, 6);
  trunkGeo.translate(0, 1.1, 0);
  const coneGeos = [];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.ConeGeometry(1.55 - i * 0.36, 2.2 - i * 0.3, 7);
    c.translate(0, 2.0 + i * 1.05, 0);
    coneGeos.push(c);
  }
  const pineGeo = mergeGeometries(coneGeos);
  pineGeo.computeVertexNormals();

  const decTrunk = new THREE.CylinderGeometry(0.16, 0.26, 2.6, 6);
  decTrunk.translate(0, 1.3, 0);
  const blobGeos = [];
  for (const [bx, by, bz, r] of [
    [0, 3.4, 0, 1.5],
    [0.9, 3.0, 0.4, 1.0],
    [-0.8, 3.1, -0.5, 0.95],
    [0.1, 4.1, -0.2, 1.0],
  ]) {
    const b = new THREE.IcosahedronGeometry(r, 0);
    b.translate(bx, by, bz);
    blobGeos.push(b);
  }
  const leafGeo = mergeGeometries(blobGeos);
  leafGeo.computeVertexNormals();

  const pinePositions = [];
  const decPositions = [];
  for (let i = 0; i < 2600 && pinePositions.length < 300; i++) {
    const x = (rnd() - 0.5) * 330;
    const z = (rnd() - 0.5) * 330;
    const r = Math.hypot(x * 0.9, z);
    if (r < 46) {
      if (!isFree(x, z, 4) || rnd() > 0.22) continue;
    }
    if (!isFree(x, z, 2.5)) continue;
    pinePositions.push([x, z, 0.8 + rnd() * 0.9, rnd() * Math.PI * 2]);
  }
  for (let i = 0; i < 2200 && decPositions.length < 140; i++) {
    const x = (rnd() - 0.5) * 320;
    const z = (rnd() - 0.5) * 320;
    const r = Math.hypot(x * 0.9, z);
    if (r < 40) {
      if (!isFree(x, z, 5) || rnd() > 0.3) continue;
    }
    if (!isFree(x, z, 3)) continue;
    decPositions.push([x, z, 0.75 + rnd() * 0.7, rnd() * Math.PI * 2]);
  }

  function instanceTrees(list, trunkG, foliageG, trunkMat, folMat, trunkRadius) {
    const trunkMesh = new THREE.InstancedMesh(trunkG, trunkMat, list.length);
    const folMesh = new THREE.InstancedMesh(foliageG, folMat, list.length);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    folMesh.castShadow = true;
    folMesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    list.forEach(([x, z, scale, rot], i) => {
      const y = terrainY(x, z) - 0.15;
      p.set(x, y, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
      s.set(scale, scale * (0.9 + (i % 5) * 0.05), scale);
      m.compose(p, q, s);
      trunkMesh.setMatrixAt(i, m);
      folMesh.setMatrixAt(i, m);
      addCollider(
        new THREE.Box3(
          new THREE.Vector3(x - trunkRadius * scale, y, z - trunkRadius * scale),
          new THREE.Vector3(x + trunkRadius * scale, y + 3 * scale, z + trunkRadius * scale)
        )
      );
    });
    trunkMesh.instanceMatrix.needsUpdate = true;
    folMesh.instanceMatrix.needsUpdate = true;
    root.add(trunkMesh, folMesh);
    targets.push(trunkMesh, folMesh);
    return [trunkMesh, folMesh];
  }

  for (const g of [trunkGeo, pineGeo, decTrunk, leafGeo]) safeTangents(g);
  instanceTrees(pinePositions, trunkGeo, pineGeo, M.bark, M.pine, 0.3);
  instanceTrees(decPositions, decTrunk, leafGeo, M.bark, M.leaf, 0.32);

  // rocks
  // fallen trees and stumps: a log is a lying cylinder with a root plate at one
  // end, a stump is a short cylinder. Both are instanced, so the whole forest
  // floor costs two draw calls.
  const logGeo = (() => {
    const parts = [];
    // a fallen pine is about as thick as the pine was: this one is 0.9 m
    // through, so it reads as a tree that fell rather than a dropped stick
    const trunk = new THREE.CylinderGeometry(0.44, 0.56, 1, 8, 1);
    trunk.rotateZ(Math.PI / 2); // lie it down along x
    trunk.translate(0, 0.5, 0);
    parts.push(trunk);
    // the root plate: the widest, most recognisable part of a windthrown tree
    const plate = new THREE.CircleGeometry(1.15, 10);
    plate.rotateY(Math.PI / 2);
    plate.translate(-0.55, 0.55, 0);
    parts.push(plate);
    const g = mergeGeometries(parts);
    g.computeVertexNormals();
    // the upper faces catch the sun and the underside stays in shadow, the way
    // a lying trunk reads: a vertex tint from the normal's up component
    const nrm = g.attributes.normal;
    const cnt = nrm.count;
    const vc = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      const up = Math.max(0, nrm.getY(i));
      const f = 0.5 + 0.75 * up;
      vc[i * 3] = f;
      vc[i * 3 + 1] = f;
      vc[i * 3 + 2] = f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
    return g;
  })();
  const logMat = M.bark.clone();
  logMat.vertexColors = true;
  const stumpGeo = (() => {
    const g = new THREE.CylinderGeometry(0.34, 0.44, 0.7, 7, 1);
    g.translate(0, 0.35, 0);
    return g;
  })();
  const rockGeo = new THREE.IcosahedronGeometry(1, 0);
  const rp = rockGeo.attributes.position;
  const rn = makeNoise2D(4242);
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i);
    const y = rp.getY(i);
    const z = rp.getZ(i);
    const d = 1 + rn(x * 1.7 + 3, z * 1.7 + 9) * 0.32;
    rp.setXYZ(i, x * d, y * d * 0.78, z * d);
  }
  rockGeo.computeVertexNormals();
  safeTangents(rockGeo);
  const rocks = [];
  for (let i = 0; i < 2400 && rocks.length < 150; i++) {
    const x = (rnd() - 0.5) * 340;
    const z = (rnd() - 0.5) * 340;
    if (!isFree(x, z, 1.5)) continue;
    rocks.push([x, z, 0.5 + rnd() * 1.6, rnd() * Math.PI * 2]);
  }
  const rockMesh = new THREE.InstancedMesh(rockGeo, M.rockLow, rocks.length);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    rocks.forEach(([x, z, sc, rot], i) => {
      const y = terrainY(x, z) - sc * 0.25;
      p.set(x, y, z);
      q.setFromEuler(new THREE.Euler(rot * 0.2, rot, rot * 0.1));
      s.set(sc, sc * 0.85, sc * 1.05);
      m.compose(p, q, s);
      rockMesh.setMatrixAt(i, m);
      if (sc > 0.85) {
        addCollider(
          new THREE.Box3(new THREE.Vector3(x - sc, y, z - sc), new THREE.Vector3(x + sc, y + sc * 0.9, z + sc))
        );
      }
    });
    rockMesh.instanceMatrix.needsUpdate = true;
  }
  root.add(rockMesh);
  targets.push(rockMesh);

  // grass tufts near the play area
  const bladeGeo = (() => {
    const g = new THREE.BufferGeometry();
    const verts = [];
    const norms = [];
    const idxs = [];
    const blades = 5;
    for (let k = 0; k < blades; k++) {
      const a = (k / blades) * Math.PI * 2 + 0.4;
      const rad = 0.045 + (k % 2) * 0.03;
      const cx = Math.cos(a) * rad;
      const cz = Math.sin(a) * rad;
      const w = 0.022;
      const px = Math.cos(a + Math.PI / 2) * w;
      const pz = Math.sin(a + Math.PI / 2) * w;
      const h = 0.16 + (k % 3) * 0.05;
      const base = verts.length / 3;
      verts.push(cx - px, 0, cz - pz, cx + px, 0, cz + pz, cx + Math.cos(a) * 0.03, h, cz + Math.sin(a) * 0.03);
      norms.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      idxs.push(base, base + 1, base + 2);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((verts.length / 3) * 2), 2));
    g.setIndex(idxs);
    safeTangents(g);
    return g;
  })();
  const tuftCount = 4200;
  const tuft = new THREE.InstancedMesh(bladeGeo, M.grassTuft, tuftCount);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < tuftCount * 3 && placed < tuftCount; i++) {
      const x = (rnd() - 0.5) * 260;
      const z = (rnd() - 0.5) * 260;
      if (Math.hypot(x, z) > 140) continue;
      if (distToRoad(x, z) < 2.2) continue;
      p.set(x, terrainY(x, z) + 0.02, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI);
      const sc = 0.55 + rnd() * 0.75;
      s.set(sc, sc * (0.85 + rnd() * 0.6), sc);
      m.compose(p, q, s);
      tuft.setMatrixAt(placed, m);
      col.setHSL(0.25 + rnd() * 0.05, 0.34 + rnd() * 0.16, 0.36 + rnd() * 0.14);
      tuft.setColorAt(placed, col);
      placed++;
    }
    tuft.count = placed;
    tuft.instanceMatrix.needsUpdate = true;
    if (tuft.instanceColor) tuft.instanceColor.needsUpdate = true;
  }
  root.add(tuft);

  // -------------------------------------------------------------------------
  // expanded areas: village, quarry, bunker line, radio hill, open field, checkpoint
  // -------------------------------------------------------------------------
  // A house with a door gap, a gable roof and crates inside. rot is in radians.
  function house(cx, cz, rot, w = 8, d = 6.5, h = 3.0, wall = M.wood, roofMat = M.roof) {
    const y0 = terrainY(cx, cz);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const at = (lx, lz) => [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];
    const put = (bw, bh, bd, lx, ly, lz, m, o = {}) => {
      const [x, z] = at(lx, lz);
      return box(bw, bh, bd, x, y0 + ly, z, m, { rotY: rot, ...o });
    };
    const t = 0.28;
    const doorW = 1.7;
    put(w + 0.4, 0.18, d + 0.4, 0, 0.09, 0, M.concrete, { collide: false, tile: 3, shadow: false });
    const sideW = (w - doorW) / 2;
    put(sideW, h, t, -(doorW / 2 + sideW / 2), h / 2 + 0.18, d / 2, wall, { tile: 2.2 });
    put(sideW, h, t, doorW / 2 + sideW / 2, h / 2 + 0.18, d / 2, wall, { tile: 2.2 });
    put(doorW, h - 2.15, t, 0, h - (h - 2.15) / 2 + 0.18, d / 2, wall, { tile: 2.2 });
    put(w, h, t, 0, h / 2 + 0.18, -d / 2, wall, { tile: 2.2 });
    put(t, h, d, -w / 2, h / 2 + 0.18, 0, wall, { tile: 2.2 });
    put(t, h, d, w / 2, h / 2 + 0.18, 0, wall, { tile: 2.2 });
    const slope = 0.42;
    const rl = Math.hypot(w / 2 + 0.6, (w / 2 + 0.6) * Math.tan(slope));
    for (const sd of [-1, 1]) {
      const rm = new THREE.Mesh(makeBoxGeo(rl, 0.16, d + 1.1, 2), roofMat);
      const [x, z] = at(sd * (w / 4 + 0.1), 0);
      rm.position.set(x, y0 + h + 0.18 + (w / 4) * Math.tan(slope), z);
      rm.rotation.set(0, rot, -sd * slope);
      rm.castShadow = true;
      rm.receiveShadow = true;
      root.add(rm);
      targets.push(rm);
    }
    put(1.8, 0.08, 1.0, -w / 4, 0.95, -d / 4, M.wood, { tile: 1, collide: false });
    put(0.1, 0.9, 0.1, -w / 4 - 0.7, 0.45, -d / 4, M.metalDark, { collide: false, shadow: false });
    put(0.1, 0.9, 0.1, -w / 4 + 0.7, 0.45, -d / 4, M.metalDark, { collide: false, shadow: false });
    return { x: cx, z: cz, y: y0 };
  }

  function shippingContainer(cx, cz, rot, len = 6.0) {
    const y0 = terrainY(cx, cz);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const g = new THREE.Group();
    g.position.set(cx, y0, cz);
    g.rotation.y = rot;
    root.add(g);
    const body = box(2.4, 2.6, len, 0, 1.3, 0, M.metalDark, { parent: g, tile: 2.4 });
    for (let i = 0; i < 6; i++) {
      const rib = new THREE.Mesh(makeBoxGeo(2.46, 2.5, 0.1, 2), M.metal);
      rib.position.set(0, 1.3, -len / 2 + 0.4 + i * (len - 0.8) / 5);
      rib.castShadow = true;
      g.add(rib);
    }
    // world-space collider (the group is rotated)
    body.updateWorldMatrix(true, true);
    return { x: cx, z: cz, y: y0, w: 2.4, d: len, rot };
  }

  function hayBale(x, z, rot = 0) {
    const y0 = terrainY(x, z);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.25, 10), M.sandbag);
    m.position.set(x, y0 + 0.6, z);
    m.rotation.set(0, rot, Math.PI / 2);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    targets.push(m);
    addCollider(new THREE.Box3(new THREE.Vector3(x - 0.7, y0, z - 0.7), new THREE.Vector3(x + 0.7, y0 + 1.2, z + 0.7)));
    return m;
  }

  // --- north village: three houses round a yard, a water tower, low walls ---
  const villageHouses = [
    house(10, 68, 0.18, 8.5, 6.5, 3.1, M.wood),
    house(27, 79, -0.34, 7.5, 6.0, 3.0, M.woodDark),
    house(14, 88, 1.22, 6.5, 5.5, 2.9, M.wood),
  ];
  tower(20, 84);
  sandbags(18, 64, 5.0, 0.1);
  sandbags(8, 76, 4.0, 1.5);
  crate(23, 70, 1.0, 0.3);
  crate(24.1, 70.6, 0.9, -0.2);
  barrel(30, 74);
  fence(4, 60, 4, 92, 4);
  fence(4, 92, 34, 92, 6);

  // --- quarry: gravel bowl, containers, stacked rock, a ramp between levels ---
  groundPatch([[66, -18], [74, -10], [78, -4], [82, 4]], 5.0, M.concrete);
  shippingContainer(74, -12, 0.25, 6.2);
  shippingContainer(80, -8, -0.6, 6.2);
  shippingContainer(76.5, -2, 1.35, 6.2);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const rr = 17 + (i % 3) * 2.5;
    const x = 78 + Math.cos(a) * rr;
    const z = -6 + Math.sin(a) * rr;
    const sc = 2.2 + (i % 4) * 0.6;
    const rock = new THREE.Mesh(rockGeo, M.rockLow);
    rock.position.set(x, terrainY(x, z) - sc * 0.25, z);
    rock.scale.set(sc, sc * 0.85, sc * 1.05);
    rock.rotation.y = a;
    rock.castShadow = true;
    rock.receiveShadow = true;
    root.add(rock);
    targets.push(rock);
    addCollider(new THREE.Box3(new THREE.Vector3(x - sc, terrainY(x, z) - sc * 0.3, z - sc), new THREE.Vector3(x + sc, terrainY(x, z) + sc * 0.7, z + sc)));
  }
  crate(70, -3, 1.1, 0.4);
  crate(69, -2, 0.9, -0.3);
  barrel(83, -12);
  barrel(83.8, -11.2);
  sandbags(72, -18, 5.5, -0.2);

  // --- bunker line: a concrete emplacement with a firing slit, trench bags ---
  (function bunker(cx, cz) {
    const y0 = terrainY(cx, cz);
    const g = new THREE.Group();
    root.add(g);
    const put = (bw, bh, bd, x, y, z, m, o = {}) => box(bw, bh, bd, cx + x, y0 + y, cz + z, m, { ...o, parent: g });
    put(9.0, 0.2, 6.0, 0, 0.1, 0, M.concrete, { collide: false, tile: 3, shadow: false });
    put(9.0, 1.5, 0.5, 0, 0.85, 3.0, M.concrete, { tile: 2.4 }); // front wall (low, firing slit above)
    put(9.0, 0.55, 0.5, 0, 2.35, 3.0, M.concrete, { tile: 2.4 }); // lintel over the slit
    put(0.5, 2.6, 6.0, -4.25, 1.4, 0, M.concrete, { tile: 2.4 });
    put(0.5, 2.6, 6.0, 4.25, 1.4, 0, M.concrete, { tile: 2.4 });
    put(9.0, 2.6, 0.5, 0, 1.4, -3.0, M.concrete, { tile: 2.4 });
    put(10.0, 0.35, 7.0, 0, 2.8, 0, M.concrete, { collide: false, tile: 3 });
    sandbags(cx, cz + 6.2, 8.0, 0);
    sandbags(cx - 7.0, cz + 4.0, 4.5, 1.2);
    sandbags(cx + 7.0, cz + 4.0, 4.5, -1.2);
  })(-72, -66);
  crate(-64, -74, 1.1, 0.2);
  barrel(-80, -72);
  barrel(-80.8, -71.2);
  fence(-58, -56, -88, -56, 8);
  fence(-88, -56, -88, -80, 6);

  // --- radio hill: lattice mast, equipment shack, fenced compound ---
  (function radioHill(cx, cz) {
    const y0 = terrainY(cx, cz);
    const g = new THREE.Group();
    root.add(g);
    const put = (bw, bh, bd, x, y, z, m, o = {}) => box(bw, bh, bd, cx + x, y0 + y, cz + z, m, { ...o, parent: g });
    const H = 16;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(0.18, H, 0.18, sx * 1.4, H / 2, sz * 1.4, M.metalDark, { collide: false, shadow: false });
    for (let i = 1; i < 6; i++) {
      const y = (H / 6) * i;
      const wdt = 2.8 * (1 - i / 7);
      put(wdt, 0.1, 0.1, 0, y, 1.4 - i * 0.06, M.metalDark, { collide: false, shadow: false });
      put(wdt, 0.1, 0.1, 0, y, -1.4 + i * 0.06, M.metalDark, { collide: false, shadow: false });
    }
    put(3.2, 0.25, 3.2, 0, 0.12, 0, M.concrete, { collide: false, tile: 3, shadow: false });
    put(0.16, 3.2, 0.16, 0, H + 1.6, 0, M.metalDark, { collide: false, shadow: false });
    // shack
    put(5.0, 2.7, 4.0, 6.5, 1.45, 1.0, M.concrete, { tile: 2.2 });
    put(5.6, 0.22, 4.6, 6.5, 2.9, 1.0, M.metalDark, { collide: false });
    put(1.4, 2.0, 0.16, 6.5, 1.1, 3.05, M.woodDark, { collide: false });
    // guy anchors
    for (const a of [0.4, 2.5, 4.4]) {
      const ax = Math.cos(a) * 7;
      const az = Math.sin(a) * 7;
      put(0.2, 1.0, 0.2, ax, 0.5, az, M.metalDark, { collide: false, shadow: false });
    }
    sandbags(cx + 1, cz - 8, 4.0, 0.2);
  })(-84, 46);
  fence(-96, 36, -96, 58, 5);
  fence(-96, 58, -72, 58, 5);

  // --- open field: hay bales, a low stone wall, long sight lines ---
  for (const [hx, hz, hr] of [[52, 58, 0.3], [55, 60, 1.1], [58, 57, 0.7], [62, 66, 0.2], [66, 63, 1.4], [48, 66, 0.9]]) hayBale(hx, hz, hr);
  sandbags(60, 52, 6.0, 0.05);
  crate(57, 70, 1.0, 0.3);
  crate(56, 69, 0.9, -0.5);
  fence(44, 74, 72, 74, 7);

  // --- south checkpoint: barriers, a watch platform, sandbag nest ---
  (function checkpoint(cx, cz) {
    const y0 = terrainY(cx, cz);
    const g = new THREE.Group();
    root.add(g);
    const put = (bw, bh, bd, x, y, z, m, o = {}) => box(bw, bh, bd, cx + x, y0 + y, cz + z, m, { ...o, parent: g });
    put(9.0, 0.16, 9.0, 0, 0.08, 0, M.concrete, { collide: false, tile: 3, shadow: false });
    // two barriers leaving a gate
    put(3.2, 0.9, 0.4, -2.6, 0.45, 0, M.metalDark, { tile: 1.5 });
    put(3.2, 0.9, 0.4, 2.6, 0.45, 0, M.metalDark, { tile: 1.5 });
    put(0.35, 1.4, 0.35, -0.9, 0.7, 0, M.wood, { tile: 1 });
    put(0.35, 1.4, 0.35, 0.9, 0.7, 0, M.wood, { tile: 1 });
    put(2.4, 0.14, 0.14, 0, 1.35, 0, M.metal, { collide: false, shadow: false });
    // platform on legs
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(0.22, 3.0, 0.22, sx * 3.2 + 5.5, 1.5, sz * 3.2, M.wood, { tile: 1.4 });
    put(7.0, 0.22, 7.0, 5.5, 3.1, 0, M.woodDark, { tile: 2 });
    for (const [ox, oz, ww, dd] of [[0, 3.4, 7.0, 0.12], [0, -3.4, 7.0, 0.12], [3.4, 0, 0.12, 7.0]]) {
      put(ww, 0.9, dd, 5.5 + ox, 3.6, oz, M.wood, { collide: false, shadow: false, tile: 1.4 });
    }
    sandbags(cx - 6, cz + 2, 5.0, 0.15);
    sandbags(cx + 6, cz - 3, 4.0, 1.4);
  })(0, -70);
  crate(-4, -76, 1.0, 0.4);
  barrel(4, -76);
  fence(-14, -80, -14, -62, 4);

  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // combat locations
  // -------------------------------------------------------------------------
  const sites = buildSites({ box, M, ground: heightAt, nearestRoad: (x, z) => roads.nearestRoad(x, z) });

  // static batching: fold every non-instanced prop into one mesh per material
  // per 48 m cell, so a bigger map does not mean hundreds more draw calls
  // -------------------------------------------------------------------------
  // one merged mesh per material per cell: bigger cells mean fewer draw calls
  // but coarser frustum culling, so this is the knob the perf pass tunes
  const CELL = 400;
  const batchInfo = (() => {
    root.updateMatrixWorld(true);
    const buckets = new Map();
    const originals = [];
    const keepTargets = new Set(targets);
    const tmp = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      const mat = o.material;
      if (!mat || Array.isArray(mat)) return;
      o.getWorldPosition(tmp);
      const cell = `${Math.floor(tmp.x / CELL)},${Math.floor(tmp.z / CELL)}`;
      // raycastable props share a bucket with the rest: a merged mesh is a
      // valid raycast target, so a separate bucket per ray flag only made more
      // draw calls for the same picture
      const ray = keepTargets.has(o);
      const key = `${cell}|${mat.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
      if (!buckets.has(key)) buckets.set(key, { mat, cast: o.castShadow, receive: o.receiveShadow, ray: false, geos: [] });
      if (ray) buckets.get(key).ray = true;
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      for (const name of Object.keys(g.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) {
        const n = g.attributes.position.count;
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
      }
      if (g.index === null) {
        const n = g.attributes.position.count;
        const idx = new Uint32Array(n);
        for (let i = 0; i < n; i++) idx[i] = i;
        g.setIndex(new THREE.BufferAttribute(idx, 1));
      }
      buckets.get(key).geos.push(g);
      originals.push(o);
    });
    for (const o of originals) if (o.parent) o.parent.remove(o);
    const merged = [];
    for (const b of buckets.values()) {
      if (!b.geos.length) continue;
      const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
      if (!geo) continue;
      // tangents let the normal maps read in tangent space after batching
      safeTangents(geo);
      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.receive;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      merged.push(mesh);
      if (b.ray) targets.push(mesh);
    }
    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      if (t !== terrain && !t.isInstancedMesh && !merged.includes(t)) targets.splice(i, 1);
    }
    return { merged: merged.length, removed: originals.length };
  })();

  // -------------------------------------------------------------------------
  // sky, light, fog
  // -------------------------------------------------------------------------
  if (hdri) {
    scene.background = hdri;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const env = pmrem.fromEquirectangular(hdri).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    scene.backgroundIntensity = 0.92;
    pmrem.dispose();
  } else {
    scene.background = new THREE.Color(0x9db6c9);
  }
  // Golden hour. The reel's whole look is a low, warm sun raking across the
  // street, long shadows, and haze in the air rather than a noon sky.
  scene.fog = new THREE.FogExp2(0xd7c1a0, 0.0074);

  const sunDir = new THREE.Vector3(-0.55, 0.34, -0.76).normalize();
  const sun = new THREE.DirectionalLight(0xffc07a, 4.1);
  sun.position.copy(sunDir.clone().multiplyScalar(80));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -58;
  sun.shadow.camera.right = 58;
  sun.shadow.camera.top = 58;
  sun.shadow.camera.bottom = -58;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.0007;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xa6c8ee, 0x7a5f3c, 0.42);
  scene.add(hemi);
  const bounce = new THREE.DirectionalLight(0xffd9a8, 0.16);
  bounce.position.set(sunDir.x * -40, 14, sunDir.z * -40);
  scene.add(bounce);

  // -------------------------------------------------------------------------
  // atmosphere: a wet street through the village, puddles that mirror the sky,
  // light shafts from the low sun and dust drifting in the air
  // -------------------------------------------------------------------------
  groundPatch([[18, 46], [17, 68], [20, 88], [18, 106]], 5.6, M.road);
  fence(2, 52, 2, 102, 3.1);
  fence(35, 52, 35, 102, 3.1);

  const puddles = [];
  const arnd = mulberry32(9137);
  const puddleSpots = [];
  for (let i = 0; i < 22; i++) {
    const z = 50 + i * 2.4 + (arnd() - 0.5) * 1.6;
    const x = 18 + (arnd() - 0.5) * 3.4;
    puddleSpots.push([x, z, 0.5 + arnd() * 0.85, arnd() * Math.PI]);
  }
  for (let i = 0; i < 6; i++) {
    puddleSpots.push([70 + arnd() * 12, -14 + arnd() * 14, 0.6 + arnd() * 0.8, arnd() * Math.PI]);
  }
  {
    const geos = [];
    for (const [x, z, r, rot] of puddleSpots) {
      const g = new THREE.CircleGeometry(r, 12);
      g.rotateX(-Math.PI / 2);
      g.rotateY(rot);
      g.scale(1, 1, 0.65);
      g.translate(x, terrainY(x, z) + 0.045, z);
      geos.push(g);
      puddles.push({ x, z, r });
    }
    const merged = mergeGeometries(geos, false);
    const ac = document.createElement('canvas');
    ac.width = ac.height = 64;
    const ag = ac.getContext('2d');
    const arg = ag.createRadialGradient(32, 32, 4, 32, 32, 32);
    arg.addColorStop(0, 'rgba(255,255,255,1)');
    arg.addColorStop(0.62, 'rgba(255,255,255,0.85)');
    arg.addColorStop(1, 'rgba(255,255,255,0)');
    ag.fillStyle = arg;
    ag.fillRect(0, 0, 64, 64);
    const alphaTex = new THREE.CanvasTexture(ac);
    const water = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        color: 0x5c6b7a,
        metalness: 0.25,
        roughness: 0.16,
        envMapIntensity: 1.1,
        alphaMap: alphaTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    water.receiveShadow = true;
    root.add(water);
  }

  // dust motes: a small point cloud that follows the player
  let dust = null;
  {
    const N = 620;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (arnd() - 0.5) * 34;
      pos[i * 3 + 1] = arnd() * 9;
      pos[i * 3 + 2] = (arnd() - 0.5) * 34;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const c2 = document.createElement('canvas');
    c2.width = c2.height = 32;
    const g3 = c2.getContext('2d');
    const rg = g3.createRadialGradient(16, 16, 0, 16, 16, 16);
    rg.addColorStop(0, 'rgba(255,240,215,0.95)');
    rg.addColorStop(1, 'rgba(255,235,200,0)');
    g3.fillStyle = rg;
    g3.fillRect(0, 0, 32, 32);
    const dustTex = new THREE.CanvasTexture(c2);
    dust = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.055,
        map: dustTex,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
        toneMapped: false,
      })
    );
    dust.frustumCulled = false;
    root.add(dust);
  }

  // invisible boundary so the player cannot leave the map
  const B = BOUND + 2;
  for (const [x, z, w, d] of [
    [0, B, 2 * B, 1],
    [0, -B, 2 * B, 1],
    [B, 0, 1, 2 * B],
    [-B, 0, 1, 2 * B],
  ]) {
    addCollider(
      new THREE.Box3(new THREE.Vector3(x - w / 2, -40, z - d / 2), new THREE.Vector3(x + w / 2, 30, z + d / 2))
    );
  }

  // -------------------------------------------------------------------------
  // public surface
  // -------------------------------------------------------------------------
  // Outside the hand-built map the ground the player walks on has to be the
  // ground they see: the streamed mesh is a coarse grid of the same height
  // function, and on steep ground the drawn triangle can sit well above or
  // below the analytic height. main.js hands this in once the chunk terrain
  // exists, so the player, the enemies and the truck stand on the drawn surface.
  let streamSurfaceAt = null;
  function setStreamSurface(fn) {
    streamSurfaceAt = fn;
  }

  function groundHeightAt(x, z) {
    // a bridge deck is walkable ground even though the terrain below it is not
    const deck = roads.deckAt(x, z);
    if (deck != null) return deck + 0.14;
    if (Math.abs(x) > DETAIL || Math.abs(z) > DETAIL) {
      if (streamSurfaceAt) {
        const s = streamSurfaceAt(x, z);
        if (s != null && Number.isFinite(s)) return s;
      }
      return heightAt(x, z);
    }
    return terrainY(x, z);
  }

  const spawn = new THREE.Vector3(0, terrainY(0, 38) + 0.1, 38);

  function surfaceAt(x, z) {
    if (water.surfaceAt(x, z) != null) return 'water';
    const rd = roads.surfaceAt(x, z);
    if (rd) return rd.kind === 'asphalt' ? 'gravel' : 'dirt';
    for (const p of puddles) {
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz < p.r * p.r * 0.85) return 'water';
    }
    if (Math.abs(x - 18) < 3.4 && z > 46 && z < 106) return 'dirt';
    if (x > 58 && x < 92 && z > -26 && z < 12) return 'gravel';
    return 'grass';
  }

  function update(dt, playerPos) {
    // keep the shadow frustum around the player, snapped to reduce shimmer
    const sx = Math.round(playerPos.x / 2) * 2;
    const sz = Math.round(playerPos.z / 2) * 2;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx + sunDir.x * 80, sunDir.y * 80, sz + sunDir.z * 80);
    sun.target.updateMatrixWorld();

    water.update(dt);
    if (dust) {
      dust.position.set(playerPos.x, 0, playerPos.z);
      const a = dust.geometry.attributes.position;
      const arr = a.array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] += dt * 0.22;
        arr[i] += Math.sin((arr[i + 1] + arr[i]) * 0.6) * dt * 0.12;
        if (arr[i + 1] > 9) arr[i + 1] -= 9;
      }
      a.needsUpdate = true;
    }
  }

  // Returns the nearest point to (x, z) where a player-sized box does not
  // intersect any collider. The input point comes back untouched when it is
  // already clear, so callers never drift; if nothing is free within maxR the
  // original point comes back and a warning is logged, rather than dropping the
  // player somewhere worse. Exported so every spawn and respawn point uses the
  // same rule instead of each rolling its own.
  function freePoint(x, z, opts = {}) {
    const half = opts.half ?? 0.4;
    const height = opts.height ?? 1.7;
    const maxR = opts.maxR ?? 14;
    const probe = new THREE.Box3();
    const clear = (px, pz) => {
      const gy = terrainY(px, pz);
      probe.min.set(px - half, gy + 0.05, pz - half);
      probe.max.set(px + half, gy + height, pz + half);
      for (const b of colliders) if (b.intersectsBox(probe)) return false;
      return true;
    };
    if (clear(x, z)) return { x, z, y: terrainY(x, z) + 0.1, moved: false };
    for (let r = 0.5; r <= maxR; r += 0.5) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (clear(px, pz)) return { x: px, z: pz, y: terrainY(px, pz) + 0.1, moved: true };
      }
    }
    console.warn('[spawn] no free spot within ' + maxR + ' m, keeping the original point');
    return { x, z, y: terrainY(x, z) + 0.1, moved: false };
  }

  // the spawn yard is cleared by convention, not by any rule that stops a prop
  // being placed on it later, so the point is checked rather than assumed
  {
    const p = freePoint(spawn.x, spawn.z);
    if (p.moved) spawn.set(p.x, p.y, p.z);
  }

  return {
    scene,
    bounds: BOUND,
    surfaces: tex,
    plasticMaps: { normal: M.plastic.normalMap, rough: M.plastic.roughnessMap },
    terrainY,
    terrainHeight: heightAt,
    terrainBase,
    roads,
    water,
    sites,
    terrainColorAt,
    treeDensityAt,
    terrainMaterial: M.grass,
    propGeo: { rock: rockGeo, tuft: bladeGeo, pine: pineGeo, trunk: trunkGeo, leaf: leafGeo, log: logGeo, stump: stumpGeo },
    propMat: { rock: M.rockLow, tuft: M.grassTuft, pine: M.pine, bark: M.bark, log: logMat, stump: M.bark },
    detailExtent: DETAIL,
    groundHeightAt,
    setStreamSurface,
    colliders,
    targets,
    spawn,
    freePoint,
    update,
    sun,
    surfaceAt,
    pads,
    info: { outpost: outpostInfo, warehouse: warehouseInfo, cabin: cabinInfo, batched: batchInfo },
  };
}
