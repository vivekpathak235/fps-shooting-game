import * as THREE from 'three';

// The horizon.
//
// The streamed ground stops where the chunks stop, and past that the sky was
// simply visible: on the low setting the world ended in a hard straight edge
// about 250 m out. This fills the distance with two cheap pieces:
//
//   - a coarse ring of ground that follows the player, sampled from the same
//     height function as the real terrain, so the hills continue instead of
//     stopping. Its inner edge sits a few metres low and is fully inside the
//     fog, so the seam can never be seen.
//   - a haze band: an open cylinder in the fog colour, opaque at the bottom
//     and transparent at the top, which blends the last of the ground into the
//     sky. Two triangles per column, no texture, no lighting.
//
// Both are one draw call each and never re-render per frame unless the player
// has moved far enough to need the ring rebuilt.

const SEGS = 64;
const RADIAL = 5;

function buildRing(inner, outer, cx, cz, heightAt, colorAt, fog) {
  const n = SEGS + 1;
  const pos = [];
  const col = [];
  const idx = [];
  const c = new THREE.Color();
  const f = new THREE.Color(fog);
  for (let k = 0; k <= RADIAL; k++) {
    const t = k / RADIAL;
    // near rings are close together, far ones wide: the fog hides the coarse
    // part, and the inner edge has to line up with the streamed ground
    const r = inner + (outer - inner) * Math.pow(t, 1.7);
    for (let i = 0; i <= SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      let y = heightAt(cx + x, cz + z);
      // the inner edge drops below the real ground so no crack can open
      if (k === 0) y -= 6;
      if (k === 1) y -= 2.5;
      pos.push(x, y, z);
      c.setRGB(0, 0, 0);
      const tint = colorAt(cx + x, cz + z);
      c.setRGB(tint[0], tint[1], tint[2]);
      // fade toward the fog colour with distance, so the ring ends up the
      // same tan as the air it sits in
      const mix = Math.min(1, Math.pow(t, 0.6) * 1.05);
      c.lerp(f, mix * 0.85);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let k = 0; k < RADIAL; k++) {
    for (let i = 0; i < SEGS; i++) {
      const a = k * n + i;
      const b = a + 1;
      const d = a + n;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function hazeGeometry(radius, bottom, top) {
  const pos = [];
  const idx = [];
  for (let i = 0; i <= SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    pos.push(x, bottom, z, x, top, z);
  }
  for (let i = 0; i < SEGS; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // per-vertex alpha: opaque at the bottom of the band, gone at the top
  const alpha = new Float32Array((SEGS + 1) * 2);
  for (let i = 0; i <= SEGS; i++) {
    alpha[i * 2] = 0.95;
    alpha[i * 2 + 1] = 0;
  }
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setIndex(idx);
  return geo;
}

export function createHorizon(opts) {
  const heightAt = opts.heightAt;
  const colorAt = opts.colorAt;
  const fogColor = opts.fogColor == null ? 0xd7c1a0 : opts.fogColor;
  const outer = opts.outer || 1500;
  const group = new THREE.Group();
  group.name = 'horizon';

  const ringMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  let ring = null;
  let ringInner = 0;
  let ringFar = 0;
  let ringAt = { x: 1e9, z: 1e9 };

  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(fogColor) } },
    vertexShader: `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(uColor, vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });
  let haze = null;
  let hazeFar = 0;
  function setHaze(far) {
    if (haze) {
      group.remove(haze);
      haze.geometry.dispose();
    }
    // the band sits just inside the far plane, so it is always drawn and the
    // cut where the ground stops is the same colour as the air above it
    haze = new THREE.Mesh(hazeGeometry(Math.max(120, far - 20), -60, 190), hazeMat);
    haze.frustumCulled = false;
    haze.renderOrder = -1;
    group.add(haze);
    hazeFar = far;
  }
  setHaze(opts.far || 420);

  function rebuild(inner, far, cx, cz) {
    if (ring) {
      group.remove(ring);
      ring.geometry.dispose();
    }
    ring = new THREE.Mesh(buildRing(inner, Math.max(inner + 60, far), cx, cz, heightAt, colorAt, fogColor), ringMat);
    ring.frustumCulled = false;
    ring.matrixAutoUpdate = false;
    group.add(ring);
    ringInner = inner;
  }

  return {
    group,
    // inner: where the streamed ground currently ends. far: the camera's far
    // plane, which is where the ground would otherwise be cut off.
    update(playerPos, inner, far) {
      const f = far || hazeFar || 420;
      if (Math.abs(f - hazeFar) > 1) setHaze(f);
      const want = Math.max(160, Math.min(Math.round(inner / 40) * 40, f - 90));
      const moved = Math.hypot(playerPos.x - ringAt.x, playerPos.z - ringAt.z);
      if (!ring || want !== ringInner || moved > 60 || Math.abs((ring.userData.far || 0) - f) > 1) {
        ringFar = f - 10;
        ringAt = { x: playerPos.x, z: playerPos.z };
        // the ring is built in the player's frame with heights sampled in world
        // space, so it is only rebuilt when he has walked far enough to matter
        group.position.set(playerPos.x, 0, playerPos.z);
        rebuild(want, ringFar, playerPos.x, playerPos.z);
        ring.userData.far = f;
      }
      haze.position.set(playerPos.x, playerPos.y, playerPos.z);
      group.position.set(playerPos.x, 0, playerPos.z);
    },
    stats() {
      return { inner: ringInner, outer: ringFar, segs: SEGS, radial: RADIAL, tris: SEGS * RADIAL * 2 };
    },
  };
}
