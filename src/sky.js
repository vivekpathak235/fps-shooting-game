import * as THREE from 'three';

// The sky, with everything below the horizon clamped to the fog colour.
//
// The world used to draw the HDRI as the scene background, which meant the
// texture's lower half was visible wherever the ground stopped: a milky sea
// above the hills from any summit, and a hard step where the fogged ground met
// the sky. A separate haze band was tried and proved to draw almost nothing
// (35 pixels in a 40,000-pixel sample), so the fix belongs here, in the sky
// itself.
//
// One sphere, inside the far plane, drawn first with no depth test. Above the
// horizon it is the HDRI; at and below the horizon it is exactly the colour
// the ground has already faded to, so the join cannot be seen. Opaque, so no
// blending order can go wrong.

const VERT = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = `
  uniform sampler2D uMap;
  uniform vec3 uFog;
  uniform float uHorizon;
  uniform float uIntensity;
  uniform float uHasMap;
  uniform vec3 uFogMul;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float e = d.y;
    vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(e, -1.0, 1.0)) * 0.31830989 + 0.5);
    vec3 sky = texture2D(uMap, uv).rgb * uIntensity;
    // below the horizon: the fog colour the ground fades into; above it: sky,
    // reached over a short band so there is a gradient, not a step
    float t = smoothstep(0.0, uHorizon, e);
    vec3 clampCol = uFog * uFogMul;
    vec3 col = mix(clampCol, sky, t);
    col = mix(clampCol, col, uHasMap);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSky(texture, opts = {}) {
  const uniforms = {
    uMap: { value: texture || null },
    uFog: { value: new THREE.Color(opts.fogColor == null ? 0xd7c1a0 : opts.fogColor) },
    // sine of the elevation where the sky is fully itself: 0.05 is about 3
    // degrees above the horizon, wide enough to read as haze, narrow enough
    // not to wash the sky
    uHorizon: { value: opts.horizon == null ? 0.14 : opts.horizon },
    uIntensity: { value: opts.intensity == null ? 0.92 : opts.intensity },
    uHasMap: { value: texture ? 1 : 0 },
    // Calibrated against the colour the terrain actually reaches where it
    // stops, measured from frames rather than assumed: the fog colour straight
    // through the shader came out (215,204,183) where the fogged ground is
    // (214,192,159). These multipliers land it at (214,192,158).
    uFogMul: { value: new THREE.Vector3(0.97, 0.79, 0.65) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  mesh.matrixAutoUpdate = false;

  return {
    mesh,
    setFog(hex) {
      uniforms.uFog.value.setHex(hex);
    },
    setHorizon(v) {
      uniforms.uHorizon.value = v;
    },
    setClampMul(r, g, b) {
      uniforms.uFogMul.value.set(r, g, b);
    },
    // radius stays inside the far plane; the sphere follows the camera so the
    // player never walks up to its edge
    update(camera, far) {
      const r = Math.max(120, (far || camera.far) * 0.92);
      mesh.scale.setScalar(r);
      mesh.position.copy(camera.position);
      mesh.updateMatrix();
    },
    stats() {
      return { radius: Math.round(mesh.scale.x), horizon: uniforms.uHorizon.value, intensity: uniforms.uIntensity.value, hasMap: !!texture, mul: uniforms.uFogMul.value.toArray() };
    },
  };
}
