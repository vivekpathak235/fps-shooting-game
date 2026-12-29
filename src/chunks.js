import * as THREE from 'three';

// Streamed terrain for the open world.
//
// The hand-built map keeps its own detailed 400 m terrain. Everything outside
// it comes from here, in chunks: the same height function is sampled at the
// same world coordinates, so the ground is continuous across every boundary,
// and only the chunks near the player exist at any moment.
//
// Chunk index k maps to a slab that starts exactly at the detailed map edge
// (200 m), so there is no gap and no overlap with the map he already plays on.

const DROP = 1.2; // skirt depth that hides any crack at a band boundary

export class ChunkTerrain {
  constructor(scene, opts) {
    this.scene = scene;
    this.heightAt = opts.heightAt;
    this.colorAt = opts.colorAt;
    this.material = opts.material;
    this.size = opts.chunkSize || 125;
    this.origin = opts.origin == null ? 200 : opts.origin;
    this.limit = opts.limit || 2000;
    this.detail = this.origin;
    // Bands along each axis: the detailed map is one band, and chunks tile
    // outward from its edge on both sides, so the ring of ground right next to
    // the map is covered without overlapping the map terrain.
    this.bands = [{ min: -this.detail, max: this.detail, detail: true }];
    for (let k = 0; this.detail + k * this.size < this.limit; k++) {
      this.bands.push({ min: this.detail + k * this.size, max: this.detail + (k + 1) * this.size });
      this.bands.push({ min: -this.detail - (k + 1) * this.size, max: -this.detail - k * this.size });
    }
    this.bands.sort((a, b) => a.min - b.min);
    this.radius = opts.radius || 4;
    this.maxBuildsPerUpdate = opts.maxBuildsPerUpdate || 3;

    this.propGeo = opts.propGeo || null;
    this.propMat = opts.propMat || null;
    this.propDirty = true;

    this.group = new THREE.Group();
    this.group.name = 'chunk-terrain';
    scene.add(this.group);
    this.chunks = new Map();
    this.queue = [];
    this.props = [];
    this.stats = { chunks: 0, tris: 0, pending: 0 };
  }

  bandAt(i) {
    return this.bands[Math.max(0, Math.min(this.bands.length - 1, i))];
  }

  indexFor(v) {
    for (let i = 0; i < this.bands.length; i++) {
      const b = this.bands[i];
      if (v >= b.min && v < b.max) return i;
    }
    return v < 0 ? 0 : this.bands.length - 1;
  }

  // one resolution per band, so a chunk is only ever rebuilt when the band
  // changes; distance LOD comes in the performance pass
  segFor(kx, kz) {
    const bx = this.bandAt(kx);
    const bz = this.bandAt(kz);
    const w = bx.max - bx.min;
    const d = bz.max - bz.min;
    return Math.max(4, Math.min(12, Math.round(Math.max(w, d) / 15)));
  }

  buildGeometry(x0, z0, w, d, seg) {
    const stepX = w / seg;
    const stepZ = d / seg;
    const N = seg + 1;
    const pos = new Float32Array(N * N * 3);
    const uvs = new Float32Array(N * N * 2);
    const cols = new Float32Array(N * N * 3);
    const heights = new Float32Array(N * N);

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = x0 + i * stepX;
        const z = z0 + j * stepZ;
        const y = this.heightAt(x, z);
        const v = j * N + i;
        heights[v] = y;
        pos[v * 3] = x;
        pos[v * 3 + 1] = y;
        pos[v * 3 + 2] = z;
        uvs[v * 2] = x / 4.6;
        uvs[v * 2 + 1] = z / 4.6;
        const c = this.colorAt(x, z);
        cols[v * 3] = c[0];
        cols[v * 3 + 1] = c[1];
        cols[v * 3 + 2] = c[2];
      }
    }

    const idx = [];
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * N + i;
        const b = a + 1;
        const c = a + N;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }

    // perimeter skirt, both windings so a flipped normal can never show a hole
    const edge = [];
    for (let i = 0; i < N; i++) edge.push(i);
    for (let j = 1; j < N; j++) edge.push(j * N + seg);
    for (let i = seg - 1; i >= 0; i--) edge.push(seg * N + i);
    for (let j = seg - 1; j >= 1; j--) edge.push(j * N);

    const skirtStart = N * N;
    const total = skirtStart + edge.length;
    const sp = new Float32Array(total * 3);
    const su = new Float32Array(total * 2);
    const sc = new Float32Array(total * 3);
    sp.set(pos);
    su.set(uvs);
    sc.set(cols);
    for (let k = 0; k < edge.length; k++) {
      const v = edge[k];
      const w = skirtStart + k;
      sp[w * 3] = pos[v * 3];
      sp[w * 3 + 1] = heights[v] - DROP;
      sp[w * 3 + 2] = pos[v * 3 + 2];
      su[w * 2] = uvs[v * 2];
      su[w * 2 + 1] = uvs[v * 2 + 1];
      sc[w * 3] = cols[v * 3];
      sc[w * 3 + 1] = cols[v * 3 + 1];
      sc[w * 3 + 2] = cols[v * 3 + 2];
    }
    for (let k = 0; k < edge.length; k++) {
      const a = edge[k];
      const b = edge[(k + 1) % edge.length];
      const a2 = skirtStart + k;
      const b2 = skirtStart + ((k + 1) % edge.length);
      idx.push(a, a2, b, b, a2, b2);
      idx.push(a, b, a2, b, b2, a2);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(su, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  // Props come from the chunks, not from one scene: every chunk seeds its own
  // scatter from its coordinates, and all of it lands in two pooled instanced
  // meshes so the draw-call cost does not grow with the world.
  ensureProps() {
    if (!this.propGeo || !this.propMat || this.props.length) return;
    const rock = new THREE.InstancedMesh(this.propGeo.rock, this.propMat.rock, 5000);
    rock.castShadow = true;
    rock.receiveShadow = true;
    rock.count = 0;
    rock.frustumCulled = false;
    const bush = new THREE.InstancedMesh(this.propGeo.tuft, this.propMat.tuft, 9000);
    bush.castShadow = false;
    bush.receiveShadow = true;
    bush.count = 0;
    bush.frustumCulled = false;
    this.group.add(rock);
    this.group.add(bush);
    this.props = [rock, bush];
    this.rockCap = 5000;
    this.bushCap = 9000;
  }

  rebuildProps() {
    this.ensureProps();
    if (!this.props.length) return;
    const rock = this.props[0];
    const bush = this.props[1];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    let rocks = 0;
    let bushes = 0;
    const order = [...this.chunks.values()].sort((a, b) => a.d - b.d);
    for (const c of order) {
      const bx = this.bandAt(c.kx);
      const bz = this.bandAt(c.kz);
      let seed = ((c.kx + 512) * 73856093) ^ ((c.kz + 512) * 19349663);
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) & 0x7fffffff;
        return seed / 0x7fffffff;
      };
      const area = ((bx.max - bx.min) * (bz.max - bz.min)) / 15625;
      // dense close in, thinner toward the horizon, so the pooled caps always
      // fill with the ground the player is actually standing on
      const cd = Math.hypot((bx.min + bx.max) / 2 - (this._cx || 0), (bz.min + bz.max) / 2 - (this._cz || 0));
      const f = Math.max(0.06, 1.6 - cd / 260);
      const nRocks = Math.round(area * f * (120 + rnd() * 80));
      const nBush = Math.round(area * f * (320 + rnd() * 220));
      for (let i = 0; i < nRocks && rocks < this.rockCap; i++) {
        const x = bx.min + rnd() * (bx.max - bx.min);
        const z = bz.min + rnd() * (bz.max - bz.min);
        const y = this.heightAt(x, z);
        const s2 = 0.45 + rnd() * rnd() * 1.7;
        pos.set(x, y - s2 * 0.34, z);
        q.setFromAxisAngle(up, rnd() * Math.PI * 2);
        sc.set(s2, s2 * (0.6 + rnd() * 0.6), s2 * (0.8 + rnd() * 0.5));
        m.compose(pos, q, sc);
        rock.setMatrixAt(rocks, m);
        col.setHSL(0.08 + rnd() * 0.05, 0.05 + rnd() * 0.1, 0.2 + rnd() * 0.14);
        rock.setColorAt(rocks, col);
        rocks++;
      }
      for (let i = 0; i < nBush && bushes < this.bushCap; i++) {
        const x = bx.min + rnd() * (bx.max - bx.min);
        const z = bz.min + rnd() * (bz.max - bz.min);
        const y = this.heightAt(x, z);
        const s2 = 1.2 + rnd() * 1.4;
        pos.set(x, y + 0.02, z);
        q.setFromAxisAngle(up, rnd() * Math.PI * 2);
        sc.set(s2 * (1.2 + rnd() * 0.5), s2 * (0.45 + rnd() * 0.3), s2 * (1.2 + rnd() * 0.5));
        m.compose(pos, q, sc);
        bush.setMatrixAt(bushes, m);
        col.setHSL(0.23 + rnd() * 0.06, 0.3 + rnd() * 0.2, 0.2 + rnd() * 0.16);
        bush.setColorAt(bushes, col);
        bushes++;
      }
    }
    rock.count = rocks;
    bush.count = bushes;
    rock.instanceMatrix.needsUpdate = true;
    bush.instanceMatrix.needsUpdate = true;
    if (rock.instanceColor) rock.instanceColor.needsUpdate = true;
    if (bush.instanceColor) bush.instanceColor.needsUpdate = true;
    this.stats.rocks = rocks;
    this.stats.bushes = bushes;
  }

  addChunk(kx, kz, distance) {
    const bx = this.bandAt(kx);
    const bz = this.bandAt(kz);
    const w = bx.max - bx.min;
    const d = bz.max - bz.min;
    const seg = this.segFor(kx, kz);
    const x0 = bx.min;
    const z0 = bz.min;
    const geo = this.buildGeometry(x0, z0, w, d, seg);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.name = `chunk_${kx}_${kz}`;
    this.group.add(mesh);
    this.chunks.set(`${kx},${kz}`, { mesh, seg, kx, kz });
    this.propDirty = true;
  }

  removeChunk(key) {
    const c = this.chunks.get(key);
    if (!c) return;
    this.group.remove(c.mesh);
    c.mesh.geometry.dispose();
    this.chunks.delete(key);
    this.propDirty = true;
  }

  update(playerPos) {
    const cx = playerPos.x;
    const cz = playerPos.z;
    const kx0 = this.indexFor(cx);
    const kz0 = this.indexFor(cz);
    const r = this.radius;

    const wanted = new Map();
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const kx = kx0 + dx;
        const kz = kz0 + dz;
        if (kx < 0 || kz < 0 || kx >= this.bands.length || kz >= this.bands.length) continue;
        const bx = this.bandAt(kx);
        const bz = this.bandAt(kz);
        if (bx.detail && bz.detail) continue; // the hand-built map lives here
        if (Math.abs(bx.min) > this.limit || Math.abs(bz.min) > this.limit) continue;
        const mx = (bx.min + bx.max) / 2;
        const mz = (bz.min + bz.max) / 2;
        const d = Math.hypot(mx - cx, mz - cz);
        if (d > (r + 1) * this.size) continue;
        wanted.set(`${kx},${kz}`, { kx, kz, d });
      }
    }

    // unload what fell out of range
    for (const key of [...this.chunks.keys()]) {
      if (!wanted.has(key)) this.removeChunk(key);
    }

    // nearest-first build queue, a couple per frame so nothing hitches
    const missing = [];
    for (const [key, w] of wanted) {
      const have = this.chunks.get(key);
      if (!have) missing.push({ key, ...w });
      else if (have.seg !== this.segFor(w.kx, w.kz)) {
        missing.push({ key, ...w, relod: true });
      }
    }
    missing.sort((a, b) => a.d - b.d);
    let built = 0;
    for (const m of missing) {
      if (built >= this.maxBuildsPerUpdate) break;
      if (m.relod) this.removeChunk(m.key);
      this.addChunk(m.kx, m.kz, m.d);
      built++;
    }
    this.stats.pending = missing.length - built;

    this._cx = cx; this._cz = cz;
    if (this.propDirty) {
      this.propDirty = false;
      this.rebuildProps();
    }

    let tris = 0;
    for (const c of this.chunks.values()) {
      const idx = c.mesh.geometry.getIndex();
      tris += idx ? idx.count / 3 : 0;
    }
    this.stats.chunks = this.chunks.size;
    this.stats.tris = tris;
    return this.stats;
  }
}
