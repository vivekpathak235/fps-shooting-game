import * as THREE from 'three';

// The horizon.
//
// The streamed ground already reaches the camera's far plane on every quality
// level, so the world was not ending short - it was ending in a hard straight
// edge, because by then the fog is fully saturated: tan ground below, blue sky
// above, a line between them.
//
// A ring of fake distant terrain was tried first and made it worse: it had to
// start inside the streamed ground to fit inside the far plane, and being
// unlit it showed pale patches of its own tint among the fogged hills. The
// honest fix is one piece: a haze band.
//
// It is an open cylinder just inside the far plane, in the fog colour, opaque
// at the bottom and gone at the top. Drawn behind everything with no depth
// write, it puts fog-coloured air where the ground stops and fades it into the
// sky, so there is no line at any far plane. One draw call, 128 triangles, no
// texture, no lighting.

const SEGS = 64;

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
  // per-vertex alpha: solid at the bottom of the band, gone at the top
  const alpha = new Float32Array((SEGS + 1) * 2);
  for (let i = 0; i <= SEGS; i++) {
    alpha[i * 2] = 0.96;
    alpha[i * 2 + 1] = 0;
  }
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

export function createHorizon(opts) {
  const fogColor = opts.fogColor == null ? 0xd7c1a0 : opts.fogColor;
  const group = new THREE.Group();
  group.name = 'horizon';

  const material = new THREE.ShaderMaterial({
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

  let mesh = null;
  let builtFor = 0;
  function build(far) {
    if (mesh) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    // just inside the far plane, so it is always drawn and always covers the
    // place where the ground is cut off
    // deep at the bottom (it is behind the ground, which draws over it) and
    // only a short way above the eye: a haze strip at the horizon, not a wall
    // of fog across half the sky
    mesh = new THREE.Mesh(hazeGeometry(Math.max(120, far - 20), -300, 55), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    group.add(mesh);
    builtFor = far;
  }
  build(opts.far || 420);

  return {
    group,
    update(playerPos, far) {
      const f = far || builtFor;
      if (Math.abs(f - builtFor) > 1) build(f);
      group.position.set(playerPos.x, playerPos.y, playerPos.z);
    },
    stats() {
      return { band: Math.round(builtFor - 20), segs: SEGS, tris: SEGS * 2, draws: 1 };
    },
  };
}
