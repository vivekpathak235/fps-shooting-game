import * as THREE from 'three';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Streamed terrain for the open world.
//
// The hand-built map keeps its own detailed 400 m terrain. Everything outside
// it comes from here, in chunks: the same height function is sampled at the
// same world coordinates, so the ground is continuous across every boundary,
// and only the chunks near the player exist at any moment.
//
// Chunk index k maps to a slab that starts exactly at the detailed map edge
// (200 m), so there is no gap and no overlap with the map he already plays on.

const DROP = 4; // skirt depth that hides any crack at a band boundary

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
    // quality knobs: how many instanced props are worth a matrix, and how far
    // out a tree or a trunk still reads as itself
    this.caps = opts.caps || { rock: 5000, bush: 9000, tree: 2600 };
    this.treeFar = opts.treeFar || 340;
    // where fallen trunks put their colliders; the boxes are marked so they can
    // be swapped out whenever the props are rebuilt
    this.colliderSink = opts.colliders || null;
    this.trunkFar = opts.trunkFar || 165;

    this.propGeo = opts.propGeo || null;
    this.propMat = opts.propMat || null;
    this.treeDensity = opts.treeDensity || null;
    this.roadAt = opts.roadAt || null;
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

  // Height of the drawn surface at a point. The mesh is a coarse grid, so on
  // a steep slope it sits well below the analytic height; props placed with
  // the analytic value floated in mid-air. This reproduces the same grid and
  // the same diagonal split the index buffer uses.
  surfaceAt(x, z) {
    const kx = this.indexFor(x);
    const kz = this.indexFor(z);
    const bx = this.bandAt(kx);
    const bz = this.bandAt(kz);
    const seg = this.segFor(kx, kz);
    const stepX = (bx.max - bx.min) / seg;
    const stepZ = (bz.max - bz.min) / seg;
    const i = Math.max(0, Math.min(seg - 1, Math.floor((x - bx.min) / stepX)));
    const j = Math.max(0, Math.min(seg - 1, Math.floor((z - bz.min) / stepZ)));
    const x0 = bx.min + i * stepX;
    const z0 = bz.min + j * stepZ;
    const h00 = this.heightAt(x0, z0);
    const h10 = this.heightAt(x0 + stepX, z0);
    const h01 = this.heightAt(x0, z0 + stepZ);
    const h11 = this.heightAt(x0 + stepX, z0 + stepZ);
    const tx = (x - x0) / stepX;
    const tz = (z - z0) / stepZ;
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  // Ground clutter is only worth drawing while it reads as an object: past a
  // couple of hundred metres a rock is a dark speck on hazy ground, so it
  // shrinks with distance and disappears before it turns into noise.
  nearFactor(x, z) {
    const d = Math.hypot(x - (this._cx || 0), z - (this._cz || 0));
    return clamp01((320 - d) / 150);
  }

  // one resolution per band, so a chunk is only ever rebuilt when the band
  // changes; distance LOD comes in the performance pass
  segFor(kx, kz) {
    const bx = this.bandAt(kx);
    const bz = this.bandAt(kz);
    const w = bx.max - bx.min;
    const d = bz.max - bz.min;
    return Math.max(4, Math.min(16, Math.round(Math.max(w, d) / 12)));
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
    // The skirt hangs below the ground to close cracks at band boundaries, so
    // it has to shade like the ground it hangs from. Its own faces point
    // sideways, which made it a black line along every chunk edge; copying the
    // edge vertex normals onto the skirt fixes that at the source.
    {
      const nrm = geo.attributes.normal;
      for (let k = 0; k < edge.length; k++) {
        const v = edge[k];
        const w = skirtStart + k;
        nrm.setXYZ(w, nrm.getX(v), nrm.getY(v), nrm.getZ(v));
      }
      nrm.needsUpdate = true;
    }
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
    // conifers for the far world: trunk and foliage share one matrix per
    // tree, so a forest costs two draw calls no matter how many trees it has
    const pine = new THREE.InstancedMesh(this.propGeo.pine, this.propMat.pine, 2600);
    pine.castShadow = true;
    pine.receiveShadow = false;
    pine.count = 0;
    pine.frustumCulled = false;
    const trunk = new THREE.InstancedMesh(this.propGeo.trunk, this.propMat.bark, 2600);
    trunk.castShadow = true;
    trunk.receiveShadow = false;
    trunk.count = 0;
    trunk.frustumCulled = false;
    // fallen trees and stumps: two more instanced pools, so the forest floor
    // costs two draw calls however much of it there is
    const log = new THREE.InstancedMesh(this.propGeo.log, this.propMat.log, 700);
    log.castShadow = true;
    log.receiveShadow = true;
    log.count = 0;
    log.frustumCulled = false;
    const stump = new THREE.InstancedMesh(this.propGeo.stump, this.propMat.stump, 900);
    stump.castShadow = true;
    stump.receiveShadow = true;
    stump.count = 0;
    stump.frustumCulled = false;
    this.group.add(rock);
    this.group.add(bush);
    this.group.add(pine);
    this.group.add(trunk);
    this.group.add(log);
    this.group.add(stump);
    this.props = [rock, bush, pine, trunk, log, stump];
    // the pools stay at full size; quality only limits how much of them is
    // filled, so changing quality never reallocates a buffer
    this.rockCap = 5000;
    this.bushCap = 9000;
    this.treeCap = 2600;
  }

  setQuality(q) {
    if (!q) return;
    if (q.radius) this.radius = q.radius;
    if (q.caps) this.caps = q.caps;
    if (q.treeFar) this.treeFar = q.treeFar;
    if (q.trunkFar) this.trunkFar = q.trunkFar;
    this.propDirty = true;
  }

  rebuildProps() {
    this.ensureProps();
    if (!this.props.length) return;
    const rockCap = Math.min(this.rockCap, this.caps.rock);
    const bushCap = Math.min(this.bushCap, this.caps.bush);
    const treeCap = Math.min(this.treeCap, this.caps.tree);
    const rock = this.props[0];
    const bush = this.props[1];
    const pine = this.props[2];
    const trunk = this.props[3];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    let rocks = 0;
    let bushes = 0;
    let trees = 0;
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
      const f = Math.max(0, 1.5 - cd / 220);
      const nRocks = Math.round(area * f * (120 + rnd() * 80));
      const nBush = Math.round(area * f * (320 + rnd() * 220));
      for (let i = 0; i < nRocks && rocks < rockCap; i++) {
        const x = bx.min + rnd() * (bx.max - bx.min);
        const z = bz.min + rnd() * (bz.max - bz.min);
        const near = this.nearFactor(x, z);
        if (near <= 0) continue;
        if (this.roadAt && this.roadAt(x, z)) continue;
        const y = this.surfaceAt(x, z);
        const s2 = (0.75 + rnd() * rnd() * 1.7) * (0.45 + 0.55 * near);
        pos.set(x, y - s2 * 0.34, z);
        q.setFromAxisAngle(up, rnd() * Math.PI * 2);
        sc.set(s2, s2 * (0.6 + rnd() * 0.6), s2 * (0.8 + rnd() * 0.5));
        m.compose(pos, q, sc);
        rock.setMatrixAt(rocks, m);
        col.setHSL(0.08 + rnd() * 0.05, 0.05 + rnd() * 0.1, 0.34 + rnd() * 0.16);
        rock.setColorAt(rocks, col);
        rocks++;
      }
      for (let i = 0; i < nBush && bushes < bushCap; i++) {
        const x = bx.min + rnd() * (bx.max - bx.min);
        const z = bz.min + rnd() * (bz.max - bz.min);
        const near = this.nearFactor(x, z);
        if (near <= 0) continue;
        if (this.roadAt && this.roadAt(x, z)) continue;
        const y = this.surfaceAt(x, z);
        const s2 = (1.2 + rnd() * 1.4) * (0.45 + 0.55 * near);
        pos.set(x, y + 0.02, z);
        q.setFromAxisAngle(up, rnd() * Math.PI * 2);
        sc.set(s2 * (1.2 + rnd() * 0.5), s2 * (0.45 + rnd() * 0.3), s2 * (1.2 + rnd() * 0.5));
        m.compose(pos, q, sc);
        bush.setMatrixAt(bushes, m);
        col.setHSL(0.23 + rnd() * 0.06, 0.3 + rnd() * 0.2, 0.28 + rnd() * 0.16);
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

    // trees, second pass so they are not competing with the ground scatter
    if (this.treeDensity && this.props[2]) {
      let trunks = 0;
      for (const c of order) {
        if (trees >= treeCap) break;
        const bx = this.bandAt(c.kx);
        const bz = this.bandAt(c.kz);
        const cx = (bx.min + bx.max) / 2;
        const cz = (bz.min + bz.max) / 2;
        const cd = Math.hypot(cx - (this._cx || 0), cz - (this._cz || 0));
        if (cd > this.treeFar) continue; // beyond the fog, a forest is not worth a matrix
        let seed = ((c.kx + 91) * 83492791) ^ ((c.kz + 173) * 2971215073);
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) & 0x7fffffff;
          return seed / 0x7fffffff;
        };
        const area = ((bx.max - bx.min) * (bz.max - bz.min)) / 15625;
        const f = Math.max(0.15, 1.5 - cd / 300);
        const n = Math.round(area * f * 90);
        for (let i = 0; i < n && trees < treeCap; i++) {
          const x = bx.min + rnd() * (bx.max - bx.min);
          const z = bz.min + rnd() * (bz.max - bz.min);
          if (this.roadAt && this.roadAt(x, z)) continue;
          const y = this.surfaceAt(x, z);
          const dx = this.surfaceAt(x + 2, z) - this.surfaceAt(x - 2, z);
          const dz = this.surfaceAt(x, z + 2) - this.surfaceAt(x, z - 2);
          const slope = Math.hypot(dx, dz) / 4;
          const d = this.treeDensity(x, z, y, slope);
          if (rnd() > d) continue;
          const s2 = 0.75 + rnd() * 0.85;
          pos.set(x, y - 0.15, z);
          q.setFromAxisAngle(up, rnd() * Math.PI * 2);
          sc.set(s2 * (0.85 + rnd() * 0.3), s2, s2 * (0.85 + rnd() * 0.3));
          m.compose(pos, q, sc);
          pine.setMatrixAt(trees, m);
          // a trunk is 80 triangles and reads as nothing past a short distance,
          // so only the near trees pay for one
          if (Math.hypot(x - (this._cx || 0), z - (this._cz || 0)) < this.trunkFar) {
            trunk.setMatrixAt(trunks, m);
            trunks++;
          }
          col.setHSL(0.27 + rnd() * 0.05, 0.28 + rnd() * 0.18, 0.17 + rnd() * 0.1);
          pine.setColorAt(trees, col);
          trees++;
        }
      }
      pine.count = trees;
      trunk.count = trunks;
      pine.instanceMatrix.needsUpdate = true;
      trunk.instanceMatrix.needsUpdate = true;
      if (pine.instanceColor) pine.instanceColor.needsUpdate = true;
    }
    // fallen trees and stumps: only in and around the forest, only near the
    // player, and never on a road
    const log = this.props[4];
    const stump = this.props[5];
    let logs = 0;
    let stumps = 0;
    // drop the boxes the previous rebuild added, so walking away and back does
    // not stack them up
    if (this.colliderSink) {
      for (let i = this.colliderSink.length - 1; i >= 0; i--) {
        if (this.colliderSink[i]._log) this.colliderSink.splice(i, 1);
      }
    }
    if (log && stump && this.treeDensity) {
      for (const c of order) {
        const bx = this.bandAt(c.kx);
        const bz = this.bandAt(c.kz);
        const cx = (bx.min + bx.max) / 2;
        const cz = (bz.min + bz.max) / 2;
        const cd = Math.hypot(cx - (this._cx || 0), cz - (this._cz || 0));
        if (cd > 240) continue;
        let seed = ((c.kx + 211) * 2654435761) ^ ((c.kz + 389) * 40503);
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) & 0x7fffffff;
          return seed / 0x7fffffff;
        };
        const area = ((bx.max - bx.min) * (bz.max - bz.min)) / 15625;
        const f = Math.max(0.2, 1.4 - cd / 220);
        const n = Math.round(area * f * 48);
        for (let i = 0; i < n && logs < 700; i++) {
          const x = bx.min + rnd() * (bx.max - bx.min);
          const z = bz.min + rnd() * (bz.max - bz.min);
          if (this.roadAt && this.roadAt(x, z)) continue;
          const y = this.surfaceAt(x, z);
          const dx = this.surfaceAt(x + 2, z) - this.surfaceAt(x - 2, z);
          const dz = this.surfaceAt(x, z + 2) - this.surfaceAt(x, z - 2);
          const slope = Math.hypot(dx, dz) / 4;
          const d = this.treeDensity(x, z, y, slope);
          if (rnd() > d * 1.6) continue;
          const len = 3.0 + rnd() * 5.0;
          const yaw = rnd() * Math.PI * 2;
          pos.set(x, y - 0.06, z);
          q.setFromEuler(new THREE.Euler(0, yaw, (rnd() - 0.5) * 0.14, 'YXZ'));
          sc.set(len, 0.7 + rnd() * 0.5, 0.7 + rnd() * 0.5);
          m.compose(pos, q, sc);
          log.setMatrixAt(logs, m);
          // a warm bark tone: the vertex tint darkens the underside, this keeps
          // the sunlit top from going to black
          col.setHSL(0.09 + rnd() * 0.04, 0.2 + rnd() * 0.12, 0.44 + rnd() * 0.12);
          log.setColorAt(logs, col);
          logs++;
          // A trunk this thick is solid. The collision world is axis-aligned
          // boxes, so one box round a diagonal trunk would block a rectangle of
          // empty air; instead the trunk is covered by a few short boxes along
          // its own direction, each small enough that the empty margin is under
          // half a metre.
          if (this.colliderSink) {
            const segs = Math.max(3, Math.min(8, Math.round(len / 1.2)));
            const seg = len / segs;
            const dx = Math.cos(yaw);
            const dz = -Math.sin(yaw);
            for (let sIdx = 0; sIdx < segs; sIdx++) {
              const t = -len / 2 + seg * (sIdx + 0.5);
              const bx = x + dx * t;
              const bz = z + dz * t;
              const h = seg * 0.5 + 0.35;
              const box = new THREE.Box3(
                new THREE.Vector3(bx - h, y - 0.3, bz - h),
                new THREE.Vector3(bx + h, y + 1.05, bz + h)
              );
              box._log = true;
              this.colliderSink.push(box);
            }
          }
          // a stump where the tree came down, sometimes
          if (rnd() < 0.5 && stumps < 900) {
            pos.set(x + (rnd() - 0.5) * 2, y - 0.05, z + (rnd() - 0.5) * 2);
            q.setFromAxisAngle(up, rnd() * Math.PI * 2);
            sc.set(0.8 + rnd() * 0.6, 0.6 + rnd() * 0.7, 0.8 + rnd() * 0.6);
            m.compose(pos, q, sc);
            stump.setMatrixAt(stumps, m);
            col.setHSL(0.1 + rnd() * 0.03, 0.18 + rnd() * 0.1, 0.2 + rnd() * 0.1);
            stump.setColorAt(stumps, col);
            stumps++;
          }
        }
      }
    }
    if (log && stump) {
      log.count = logs;
      stump.count = stumps;
      log.instanceMatrix.needsUpdate = true;
      stump.instanceMatrix.needsUpdate = true;
      if (log.instanceColor) log.instanceColor.needsUpdate = true;
      if (stump.instanceColor) stump.instanceColor.needsUpdate = true;
    }
    this.stats.logs = logs;
    this.stats.stumps = stumps;

    this.stats.rocks = rocks;
    this.stats.bushes = bushes;
    this.stats.trees = trees;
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
    // the streamed ground always sits outside the sun's shadow frustum, so
    // sampling the shadow map there only produced black speckle on the far
    // hillsides; the near map keeps its shadows
    mesh.receiveShadow = false;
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
