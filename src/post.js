import * as THREE from 'three';

// One cheap full-screen pass that gives the reel's "post-processing" layer:
// bloom, a warm-highlight / cool-shadow grade, vignette, film grain and a
// short directional blur for fast movement. Everything happens in a single
// draw call so a phone can afford it.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uTime;
uniform float uBloom;
uniform float uVignette;
uniform float uContrast;
uniform float uSaturation;
uniform float uWarm;
uniform float uGrain;
uniform float uBlur;
uniform vec2 uBlurDir;
varying vec2 vUv;

vec3 scene(vec2 uv) { return texture2D(tScene, uv).rgb; }

void main() {
  vec2 uv = vUv;
  vec3 col;

  if (uBlur > 0.001) {
    col = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < 5; i++) {
      float t = float(i) / 4.0 - 0.5;
      float w = 1.0 - abs(t) * 0.75;
      col += scene(uv + uBlurDir * t * uBlur * 0.035) * w;
      total += w;
    }
    col /= total;
  } else {
    col = scene(uv);
  }

  if (uBloom > 0.001) {
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec2 o = vec2(cos(a), sin(a)) * uTexel * 7.0;
      vec3 s = scene(uv + o);
      float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
      glow += s * smoothstep(0.62, 1.05, l);
    }
    col += (glow / 8.0) * uBloom;
  }

  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 shadowTint = vec3(0.90, 0.97, 1.12);
  vec3 highTint = vec3(1.0 + uWarm, 1.0 + uWarm * 0.35, 1.0 - uWarm * 0.55);
  col *= mix(shadowTint, highTint, smoothstep(0.04, 0.72, l));
  col = (col - 0.5) * uContrast + 0.5;
  l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);

  vec2 d = uv - 0.5;
  float vig = smoothstep(0.86, 0.20, length(d) * 1.30);
  col *= mix(1.0, vig, uVignette);

  float n = fract(sin(dot(uv * vec2(1234.5, 987.6) + uTime, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * uGrain;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <colorspace_fragment>
}
`;

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.blur = 0;
    this.blurDir = new THREE.Vector2(0, 1);
    this.time = 0;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = new THREE.WebGLRenderTarget(Math.max(2, size.x), Math.max(2, size.y), {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.target.texture.colorSpace = THREE.LinearSRGBColorSpace;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        uTexel: { value: new THREE.Vector2(1 / size.x, 1 / size.y) },
        uTime: { value: 0 },
        uBloom: { value: 0.42 },
        uVignette: { value: 0.34 },
        uContrast: { value: 1.04 },
        uSaturation: { value: 1.12 },
        uWarm: { value: 0.05 },
        uGrain: { value: 0.016 },
        uBlur: { value: 0 },
        uBlurDir: { value: new THREE.Vector2(0, 1) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(width, height) {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(Math.max(2, size.x), Math.max(2, size.y));
    this.material.uniforms.uTexel.value.set(1 / Math.max(2, size.x), 1 / Math.max(2, size.y));
  }

  // speed: 0..1 how hard the frame should smear, dir: screen-space direction
  setMotion(speed, dirX, dirY) {
    this.blur = speed;
    if (dirX || dirY) this.blurDir.set(dirX, dirY).normalize();
  }

  render(mainScene, camera, overlayScene, overlayCamera, dt) {
    const r = this.renderer;
    this.time += dt || 0;
    this.material.uniforms.uTime.value = this.time;
    this.material.uniforms.uBlur.value = this.enabled ? this.blur : 0;
    this.material.uniforms.uBlurDir.value.copy(this.blurDir);

    if (!this.enabled) {
      r.setRenderTarget(null);
      r.clear();
      r.render(mainScene, camera);
      r.clearDepth();
      if (overlayScene) r.render(overlayScene, overlayCamera);
      return;
    }

    r.setRenderTarget(this.target);
    r.clear();
    r.render(mainScene, camera);
    r.clearDepth();
    if (overlayScene) r.render(overlayScene, overlayCamera);
    r.setRenderTarget(null);
    r.clear();
    r.render(this.scene, this.camera);
  }
}
