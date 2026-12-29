import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { clamp, lerp, smoothstep, makeNoise2D, fbm, mulberry32 } from './utils.js';

const BASE = import.meta.env.BASE_URL || './';
const MAP = 240;
const SEG = 200;
const HALF = MAP / 2;
const BOUND = 92; // playable half-extent: the invisible wall sits just outside it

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
    grass: mat('grass', { vertexColors: true, roughness: 1 }),
    dirt: mat('dirt', { roughness: 1 }),
    rock: mat('rock', { roughness: 0.95 }),
    wood: mat('wood', { roughness: 0.85 }),
    woodDark: mat('wood', { roughness: 0.9, color: 0x9a8f84 }),
    concrete: mat('concrete', { roughness: 0.92 }),
    metal: mat('metal', { metalness: 1, roughness: 1, color: 0xa8adb4 }),
    metalDark: mat('metal', { metalness: 1, roughness: 1, color: 0x6f747b }),
    bark: new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95 }),
    pine: new THREE.MeshStandardMaterial({ color: 0x2c4a2e, roughness: 0.95, flatShading: true }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x3e6134, roughness: 0.95, flatShading: true }),
    rockLow: new THREE.MeshStandardMaterial({ color: 0x6a6860, roughness: 0.95, flatShading: true }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x2a3d47,
      metalness: 0.35,
      roughness: 0.05,
      envMapIntensity: 2.2,
      transparent: true,
      opacity: 0.92,
    }),
    sandbag: new THREE.MeshStandardMaterial({ map: tex.dirt.map || null, color: 0x8a8168, roughness: 1 }),
    grassTuft: new THREE.MeshLambertMaterial({ color: 0x5f7d45, side: THREE.DoubleSide }),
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
  };

  // -------------------------------------------------------------------------
  // terrain
  // -------------------------------------------------------------------------
  const noise = makeNoise2D(20261229);
  const noiseB = makeNoise2D(777);

  function rawHeight(x, z) {
    let h = fbm(noise, x * 0.011 + 4.2, z * 0.011 + 7.7, 4) * 8.5;
    h += fbm(noiseB, x * 0.05, z * 0.05, 3) * 1.15;
    const r = Math.hypot(x * 0.85, z * 0.95);
    h += smoothstep(64, 112, r) * 30;
    return h;
  }

  const pads = [
    { x: 0, z: 38, r: 15 }, // spawn yard
    { x: -18, z: -16, r: 17 }, // outpost
    { x: 22, z: -24, r: 19 }, // warehouse
    { x: 15, z: 22, r: 13 }, // cabin
    { x: -32, z: 12, r: 11 }, // tower
  ];
  for (const p of pads) p.h = rawHeight(p.x, p.z);

  function heightAt(x, z) {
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
      heights[j * (SEG + 1) + i] = heightAt(-HALF + i * step, -HALF + j * step);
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
      const n = fbm(noiseB, x * 0.06, z * 0.06, 3);
      const n2 = fbm(noise, x * 0.02 + 3.1, z * 0.02 + 8.4, 3);
      const shade = clamp(0.92 + n * 0.14, 0.72, 1.08);
      const dry = clamp(0.5 + n2 * 0.9, 0, 1) * 0.2;
      cols.push(shade * (0.82 + dry * 0.55), shade * (0.97 + dry * 0.12), shade * (0.78 - dry * 0.02));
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
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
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
  for (let i = 0; i < 900 && pinePositions.length < 150; i++) {
    const x = (rnd() - 0.5) * 200;
    const z = (rnd() - 0.5) * 200;
    const r = Math.hypot(x * 0.9, z);
    if (r < 46) {
      if (!isFree(x, z, 4) || rnd() > 0.22) continue;
    }
    if (!isFree(x, z, 2.5)) continue;
    pinePositions.push([x, z, 0.8 + rnd() * 0.9, rnd() * Math.PI * 2]);
  }
  for (let i = 0; i < 900 && decPositions.length < 70; i++) {
    const x = (rnd() - 0.5) * 190;
    const z = (rnd() - 0.5) * 190;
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

  instanceTrees(pinePositions, trunkGeo, pineGeo, M.bark, M.pine, 0.3);
  instanceTrees(decPositions, decTrunk, leafGeo, M.bark, M.leaf, 0.32);

  // rocks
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
  const rocks = [];
  for (let i = 0; i < 900 && rocks.length < 70; i++) {
    const x = (rnd() - 0.5) * 205;
    const z = (rnd() - 0.5) * 205;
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
    g.setIndex(idxs);
    return g;
  })();
  const tuftCount = 2600;
  const tuft = new THREE.InstancedMesh(bladeGeo, M.grassTuft, tuftCount);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < tuftCount * 3 && placed < tuftCount; i++) {
      const x = (rnd() - 0.5) * 150;
      const z = (rnd() - 0.5) * 150;
      if (Math.hypot(x, z) > 78) continue;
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
  // sky, light, fog
  // -------------------------------------------------------------------------
  if (hdri) {
    scene.background = hdri;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const env = pmrem.fromEquirectangular(hdri).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.72;
    pmrem.dispose();
  } else {
    scene.background = new THREE.Color(0x9db6c9);
  }
  scene.fog = new THREE.FogExp2(0xb6c6d2, 0.0058);

  const sunDir = new THREE.Vector3(-0.42, 0.72, -0.55).normalize();
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.25);
  sun.position.copy(sunDir.clone().multiplyScalar(80));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -42;
  sun.shadow.camera.right = 42;
  sun.shadow.camera.top = 42;
  sun.shadow.camera.bottom = -42;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xbcd6ea, 0x4a4636, 0.28);
  scene.add(hemi);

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
  function groundHeightAt(x, z) {
    return terrainY(x, z);
  }

  const spawn = new THREE.Vector3(0, terrainY(0, 38) + 0.1, 38);

  function update(dt, playerPos) {
    // keep the shadow frustum around the player, snapped to reduce shimmer
    const sx = Math.round(playerPos.x / 2) * 2;
    const sz = Math.round(playerPos.z / 2) * 2;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx + sunDir.x * 80, sunDir.y * 80, sz + sunDir.z * 80);
    sun.target.updateMatrixWorld();
  }

  return {
    scene,
    bounds: BOUND,
    surfaces: tex,
    plasticMaps: { normal: M.plastic.normalMap, rough: M.plastic.roughnessMap },
    terrainY,
    groundHeightAt,
    colliders,
    targets,
    spawn,
    update,
    sun,
    pads,
    info: { outpost: outpostInfo, warehouse: warehouseInfo, cabin: cabinInfo },
  };
}
