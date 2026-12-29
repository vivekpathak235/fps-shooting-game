import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp } from './utils.js';
import { audio } from './audio.js';

// A four-door expedition SUV with a raycast-style 4x4 drive model.
//
// Physics is a lightweight vehicle solver written against the terrain height
// field the rest of the game already uses: four wheel samples drive a spring
// body, engine torque runs through a 3-speed automatic with 2H / 4H / 4L, and
// lateral grip is surface dependent, so the truck climbs in 4L and slides on
// grass instead of sticking like a train.

const MASS = 2350;
const WHEEL_R = 0.46;
const TRACK = 0.9; // half track
const AXLE = 1.37; // half wheelbase
const RIDE = 0.02; // chassis reference height above the ground
const GRAVITY = 9.81;

const SURFACE = {
  asphalt: { grip: 1.0, roll: 0.32 },
  gravel: { grip: 0.82, roll: 0.55 },
  dirt: { grip: 0.74, roll: 0.62 },
  grass: { grip: 0.66, roll: 0.78 },
  mud: { grip: 0.5, roll: 1.05 },
  water: { grip: 0.44, roll: 1.5 },
};

const MODES = {
  '2H': { name: '2H', accel: 4.4, top: 31, climb: 0.72, label: '2H' },
  '4H': { name: '4H', accel: 5.2, top: 27, climb: 0.86, label: '4H' },
  '4L': { name: '4L', accel: 4.0, top: 12, climb: 1.0, label: '4L' },
};
const MODE_ORDER = ['2H', '4H', '4L'];

const GEARS = [3.35, 1.98, 1.28, 0.94];
const FINAL = 3.9;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: opts.metalness ?? 0.1,
    roughness: opts.roughness ?? 0.8,
    ...opts,
  });
}

export class Vehicle {
  constructor(scene, world, input, camera) {
    this.scene = scene;
    this.world = world;
    this.input = input;
    this.camera = camera;

    this.pos = new THREE.Vector3(6, 0, 46);
    this.pos.y = world.groundHeightAt(this.pos.x, this.pos.z) + RIDE;
    this.yaw = 0.35;
    this.pitch = 0;
    this.roll = 0;
    this.vel = new THREE.Vector3();
    this.velY = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.speed = 0; // signed forward speed, m/s
    this.lateral = 0;
    this.slip = 0;
    this.wheelSpin = [0, 0, 0, 0];
    this.wheelY = [0, 0, 0, 0];

    this.gear = 1;
    this.rpm = 780;
    this.mode = '4H';
    this.handbrake = false;
    this.engineOn = true;
    this.throttle = 0;
    this.brakeInput = 0;
    this.shiftT = 0;

    this.driving = false;
    this.player = null;
    this.cameraMode = 0;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camInit = false;
    this.near = false;
    this.touchThrottle = 0;
    this.touchSteer = 0;
    this.touchBrake = false;

    this._ePrev = false;
    this._cPrev = false;
    this._mPrev = false;

    this.buildModel();
    this.bindUi();
    this.syncModel(0);
  }

  // ---------------------------------------------------------------- model
  buildModel() {
    const root = new THREE.Group();
    root.name = 'suv';

    const paint = mat(0x1d4a3c, { metalness: 0.0, roughness: 0.95, envMapIntensity: 0.1 });
    const trim = mat(0x1a1f24, { metalness: 0.05, roughness: 0.85, envMapIntensity: 0.15 });
    const rubber = mat(0x0d0e10, { metalness: 0.0, roughness: 0.95 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x17262d,
      metalness: 0.05,
      roughness: 0.35,
      transparent: true,
      opacity: 0.82,
      envMapIntensity: 0.22,
    });
    const chrome = mat(0xb9bec4, { metalness: 1.0, roughness: 0.26 });
    const head = new THREE.MeshStandardMaterial({
      color: 0xfdf6e3,
      emissive: 0xffeeb8,
      emissiveIntensity: 0.22,
      roughness: 0.25,
      metalness: 0.1,
    });
    const tail = new THREE.MeshStandardMaterial({
      color: 0x6b0f0b,
      emissive: 0xff2a18,
      emissiveIntensity: 0.3,
      roughness: 0.4,
    });
    const cabin = mat(0x0b0d0f, { metalness: 0.0, roughness: 1.0 });
    this.materials = { paint, trim, rubber, glass, chrome, head, tail, cabin };

    // every static body part is merged per material, so the whole truck body
    // costs six draw calls instead of forty
    const buckets = new Map();
    const add = (key, geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const g = geo.clone();
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(g);
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

    // main tub, bonnet and greenhouse (nose points at -z)
    add('paint', box(1.9, 0.7, 4.5), 0, 1.06, 0);
    // solid engine bay: the body was open here, so the sky showed through a
    // slot between the bonnet's front edge and the nose rail
    add('paint', box(1.86, 0.26, 1.45), 0, 1.42, -1.55);
    add('paint', box(1.86, 0.3, 0.4), 0, 1.42, -1.02);
    // bonnet slopes down toward the nose and ends in a leading edge
    add('paint', box(1.8, 0.16, 1.4), 0, 1.50, -1.56, -0.09);

    add('paint', box(1.74, 0.74, 2.4), 0, 1.56, 0.34);
    add('paint', box(1.8, 0.15, 2.5), 0, 1.99, 0.34);
    // nose built around a real grille opening: corner blocks and rails, so the
    // grille is a recess rather than a detail painted onto a flat panel
    for (const sx of [-1, 1]) add('paint', box(0.34, 0.44, 0.18), sx * 0.78, 1.2, -2.21);
    add('paint', box(1.24, 0.08, 0.18), 0, 1.36, -2.21);
    add('paint', box(1.24, 0.12, 0.18), 0, 0.99, -2.21);
    // bonnet bulge and fender tops
    add('paint', box(0.26, 0.26, 1.44), 0.92, 1.47, -1.52);
    add('paint', box(0.26, 0.26, 1.44), -0.92, 1.47, -1.52);
    // rear door / tailgate
    add('paint', box(1.86, 1.0, 0.18), 0, 1.4, 2.2);

    // black cladding: rocker panels, arch flares, wheel-arch liners
    for (const sx of [-1, 1]) {
      add('trim', box(0.05, 0.1, 3.3), sx * 0.95, 0.76, 0);
      // pressed shoulder over each arch
      add('paint', box(0.06, 0.3, 1.22), sx * 0.965, 1.0, -AXLE);
      add('paint', box(0.06, 0.3, 1.22), sx * 0.965, 1.0, AXLE);
      // side vent behind the front arch
      add('trim', box(0.035, 0.12, 0.3), sx * 0.958, 1.14, -1.02);
      for (let i = 0; i < 2; i++) add('chrome', box(0.045, 0.018, 0.24), sx * 0.962, 1.11 + i * 0.06, -1.02);
      // fuel filler on the left rear flank
      if (sx < 0) add('chrome', new THREE.CylinderGeometry(0.085, 0.085, 0.03, 12), sx * 0.955, 1.1, 1.42, 0, 0, Math.PI / 2);
      add('trim', box(0.16, 0.34, 1.1), sx * 0.97, 1.06, -AXLE);
      add('trim', box(0.16, 0.34, 1.1), sx * 0.97, 1.06, AXLE);
      add('trim', box(0.3, 0.07, 1.9), sx * 0.95, 0.63, 0.05); // side step
      add('trim', box(0.1, 0.24, 1.2), sx * 0.99, 0.72, -AXLE);
      add('trim', box(0.1, 0.24, 1.2), sx * 0.99, 0.72, AXLE);
    }
    // front bumper: bar, step, valance and end caps
    add('trim', box(1.94, 0.24, 0.2), 0, 0.8, -2.34);
    add('trim', box(1.6, 0.1, 0.26), 0, 0.66, -2.36);
    add('trim', box(1.72, 0.14, 0.1), 0, 0.55, -2.32);
    for (const sx of [-1, 1]) {
      add('paint', box(0.1, 0.3, 0.24), sx * 0.93, 0.82, -2.3);
      add('chrome', box(0.1, 0.12, 0.2), sx * 0.42, 0.72, -2.44); // recovery hooks
    }
    // rear bumper
    add('trim', box(1.98, 0.26, 0.24), 0, 0.86, 2.3);
    add('trim', box(1.5, 0.1, 0.3), 0, 0.74, 2.44);

    // grille: a dark recess 12 cm behind the front face, with slats
    add('trim', box(1.16, 0.34, 0.04), 0, 1.21, -2.26);
    for (let i = 0; i < 4; i++) add('paint', box(1.1, 0.035, 0.03), 0, 1.08 + i * 0.085, -2.285);
    add('chrome', box(0.16, 0.09, 0.03), 0, 1.21, -2.305); // badge

    // lights
    for (const sx of [-1, 1]) {
      add('trim', box(0.34, 0.24, 0.03), sx * 0.78, 1.22, -2.30);   // bezel
      add('head', box(0.26, 0.16, 0.02), sx * 0.78, 1.22, -2.322);  // lens
      add('head', box(0.11, 0.08, 0.02), sx * 0.66, 0.72, -2.44);   // fog lamp
      add('tail', box(0.16, 0.34, 0.04), sx * 0.72, 1.3, 2.29);
      add('tail', box(0.1, 0.1, 0.04), sx * 0.58, 1.04, 2.29);
      // mirrors
      add('trim', box(0.12, 0.06, 0.12), sx * 0.98, 1.6, -0.86);
      add('trim', box(0.1, 0.18, 0.3), sx * 1.08, 1.62, -0.86);
      // door handles
      add('trim', box(0.05, 0.07, 0.24), sx * 0.93, 1.47, -0.42);
      add('trim', box(0.05, 0.07, 0.24), sx * 0.93, 1.47, 0.92);
      // snorkel / air intake on the right
    }
    add('trim', box(0.1, 0.8, 0.12), 0.88, 1.62, -1.16);

    // B pillars between the door windows
    for (const sx of [-1, 1]) add('paint', box(0.09, 0.58, 0.12), sx * 0.89, 1.60, 0.26);
    // glass: windscreen, rear screen, four side windows
    add('glass', box(1.66, 0.64, 0.05), 0, 1.60, -0.92, -0.19);
    add('glass', box(1.62, 0.5, 0.05), 0, 1.60, 1.56);
    for (const sx of [-1, 1]) {
      add('glass', box(0.05, 0.5, 0.94), sx * 0.9, 1.60, -0.34);
      add('glass', box(0.05, 0.5, 0.98), sx * 0.9, 1.60, 0.86);
      // window frame rails: a dark line above and below the glass so it reads
      // as a window in a body rather than a tinted hole
      add('trim', box(0.06, 0.05, 2.18), sx * 0.9, 1.87, 0.28);
      add('trim', box(0.06, 0.05, 2.18), sx * 0.9, 1.33, 0.28);
    }

    // roof rack: rails, crossbars, spare can
    for (const sx of [-1, 1]) add('trim', box(0.06, 0.07, 2.3), sx * 0.76, 2.09, 0.34);
    for (let i = 0; i < 3; i++) add('trim', box(1.52, 0.04, 0.06), 0, 2.10, -0.5 + i * 0.86);
    add('trim', box(0.32, 0.12, 0.46), 0.5, 2.17, 0.2);

    // door shut lines, beltline trim and mud flaps: the details that stop the
    // flanks reading as one flat slab
    for (const sx of [-1, 1]) {
      for (const dz of [-0.98, 0.06, 1.1]) {
        add('trim', box(0.012, 0.5, 0.014), sx * 0.952, 1.17, dz);
      }
      // bonnet shut line along each wing
      add('trim', box(0.022, 0.012, 1.34), sx * 0.885, 1.578, -1.56, -0.09);
      add('trim', box(0.018, 0.035, 4.1), sx * 0.952, 1.46, 0.05);
      add('trim', box(0.06, 0.34, 0.24), sx * 0.9, 0.5, -AXLE - 0.5);
      add('trim', box(0.06, 0.34, 0.24), sx * 0.9, 0.5, AXLE + 0.5);
      // rain gutter along the roof edge
      add('trim', box(0.05, 0.05, 2.36), sx * 0.9, 1.93, 0.34);
    }
    // tailgate ribs and a rear wiper
    for (let i = 0; i < 3; i++) add('trim', box(1.7, 0.05, 0.05), 0, 1.02 + i * 0.16, 2.31);
    add('trim', box(0.5, 0.04, 0.05), 0.32, 1.6, 2.31);
    // radio antenna on the front wing
    add('trim', box(0.025, 0.5, 0.025), -0.86, 1.85, -1.9);
    // wheel arch flares: a fat half ring over each wheel, the detail that
    // stops the body reading as a plain box
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add('trim', new THREE.TorusGeometry(0.47, 0.06, 8, 16, Math.PI), sx * 0.955, 0.46, sz * AXLE, 0, Math.PI / 2, 0);
      }
    }
    // interior: a dashboard and two seats, visible through the glass
    add('cabin', box(1.66, 0.34, 0.4), 0, 1.34, -0.72);
    for (const sx of [-1, 1]) {
      add('cabin', box(0.5, 0.42, 0.5), sx * 0.42, 1.24, -0.16);
      add('cabin', box(0.5, 0.5, 0.14), sx * 0.42, 1.62, 0.1);
      add('cabin', box(0.5, 0.42, 0.5), sx * 0.42, 1.24, 0.86);
    }
    // body crease and rear detail so the flanks are not flat panels
    for (const sx of [-1, 1]) {
      add('paint', box(0.06, 0.05, 3.3), sx * 0.95, 1.16, 0.1);
      add('trim', box(0.05, 0.16, 0.5), sx * 0.96, 1.0, 1.72);
    }
    add('trim', box(1.9, 0.16, 0.12), 0, 0.95, 2.33);
    add('chrome', box(0.42, 0.16, 0.05), 0, 0.86, 2.4);
    add('chrome', box(0.1, 0.05, 0.06), 0, 0.72, -2.5);

    // spare wheel on the tailgate
    const spare = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18);
    add('rubber', spare, 0, 1.46, 2.38, Math.PI / 2);
    add('trim', new THREE.CylinderGeometry(0.2, 0.2, 0.05, 14), 0, 1.46, 2.52, Math.PI / 2);
    add('chrome', new THREE.CylinderGeometry(0.07, 0.07, 0.07, 10), 0, 1.46, 2.55, Math.PI / 2);
    for (const sx of [-1, 1]) add('trim', box(0.08, 0.16, 0.07), sx * 0.72, 1.3, 2.35);

    const body = new THREE.Group();
    const matFor = { paint, trim, rubber, glass, chrome, head, tail, cabin };
    for (const [key, list] of buckets) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      for (const g of list) if (g !== geo) g.dispose();
      const mesh = new THREE.Mesh(geo, matFor[key]);
      mesh.castShadow = key !== 'glass';
      mesh.receiveShadow = false; // self-shadow acne speckled the whole body
      body.add(mesh);
    }
    root.add(body);

    // ---- wheels ----
    const tyreGeo = (() => {
      const parts = [];
      const drum = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.40, 22);
      drum.rotateZ(Math.PI / 2);
      parts.push(drum);
      // chunky all-terrain blocks around the tread
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        const lug = new THREE.BoxGeometry(0.42, 0.10, 0.15);
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(0, Math.sin(a) * (WHEEL_R + 0.02), Math.cos(a) * (WHEEL_R + 0.02)),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
          new THREE.Vector3(1, 1, 1)
        );
        lug.applyMatrix4(m);
        parts.push(lug);
      }
      for (const side of [-1, 1]) {
        const ring = new THREE.TorusGeometry(WHEEL_R * 0.94, 0.075, 6, 20);
        ring.rotateY(Math.PI / 2);
        ring.translate(side * 0.2, 0, 0);
        parts.push(ring);
      }
      return mergeGeometries(parts, false);
    })();
    const rimGeo = (() => {
      const parts = [];
      const dish = new THREE.CylinderGeometry(0.29, 0.29, 0.42, 16);
      dish.rotateZ(Math.PI / 2);
      parts.push(dish);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spoke = new THREE.BoxGeometry(0.3, 0.07, 0.2);
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(0, Math.sin(a) * 0.12, Math.cos(a) * 0.12),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
          new THREE.Vector3(1, 1, 1)
        );
        spoke.applyMatrix4(m);
        parts.push(spoke);
      }
      return mergeGeometries(parts, false);
    })();

    this.wheels = [];
    const rimMat = mat(0x15171a, { metalness: 0.1, roughness: 0.72 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const holder = new THREE.Group();
        holder.position.set(sx * TRACK, -RIDE + WHEEL_R, sz * AXLE);
        const spin = new THREE.Group();
        const tyre = new THREE.Mesh(tyreGeo, rubber);
        tyre.castShadow = true;
        tyre.receiveShadow = false;
        const rim = new THREE.Mesh(rimGeo, rimMat);
        rim.castShadow = true;
        spin.add(tyre, rim);
        holder.add(spin);
        root.add(holder);
        this.wheels.push({ holder, spin, front: sz < 0 });
      }
    }

    root.traverse((o) => {
      if (o.isMesh) o.frustumCulled = true;
    });
    this.root = root;
    this.scene.add(root);
  }

  // ------------------------------------------------------------------ ui
  bindUi() {
    this.el = {
      hud: document.getElementById('carHud'),
      speed: document.getElementById('carSpeed'),
      gear: document.getElementById('carGear'),
      rpm: document.getElementById('carRpmFill'),
      mode: document.getElementById('carMode'),
      engine: document.getElementById('carEngine'),
      brake: document.getElementById('carBrake'),
      prompt: document.getElementById('carPrompt'),
      view: document.getElementById('carView'),
    };
    const btn = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    };
    btn('btnDrive', () => { this.toggleQueued = true; });
    btn('btnCam', () => { this.cycleCamera(); });
    btn('btnMode', () => { this.cycleMode(); });
    // plain pedals and arrows, the way an ordinary driving game does it: hold
    // to steer, hold to go, hold to stop. No analog stick while driving.
    const hold = (id, on, off) => {
      const el = document.getElementById(id);
      if (!el) return;
      const start = (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('on');
        on();
      };
      const end = () => {
        el.classList.remove('on');
        off();
      };
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('pointerleave', end);
    };
    hold('btnGas', () => { this.touchThrottle = 1; }, () => { if (this.touchThrottle > 0) this.touchThrottle = 0; });
    hold('btnBrake', () => { this.touchThrottle = -1; }, () => { if (this.touchThrottle < 0) this.touchThrottle = 0; });
    hold('btnLeft', () => { this.touchSteer = -1; }, () => { if (this.touchSteer < 0) this.touchSteer = 0; });
    hold('btnRight', () => { this.touchSteer = 1; }, () => { if (this.touchSteer > 0) this.touchSteer = 0; });
  }

  cycleCamera() {
    this.cameraMode = (this.cameraMode + 1) % 3;
    this.camInit = false;
    if (this.el.view) {
      this.el.view.textContent = ['CHASE', 'CLOSE', 'HOOD'][this.cameraMode];
      this.el.view.classList.add('flash');
      setTimeout(() => this.el.view && this.el.view.classList.remove('flash'), 700);
    }
  }

  cycleMode() {
    const i = MODE_ORDER.indexOf(this.mode);
    this.mode = MODE_ORDER[(i + 1) % MODE_ORDER.length];
    this.gear = 1;
    this.shiftT = 0;
  }

  // ------------------------------------------------------------- geometry
  groundAt(x, z) {
    let g = this.world.groundHeightAt(x, z);
    for (const b of this.world.colliders) {
      if (x < b.min.x - 0.2 || x > b.max.x + 0.2) continue;
      if (z < b.min.z - 0.2 || z > b.max.z + 0.2) continue;
      const top = b.max.y;
      if (top > g && top < this.pos.y + 0.6) g = top;
    }
    return g;
  }

  // ------------------------------------------------------------ driving
  enter(player) {
    this.driving = true;
    this.player = player;
    this.input.aiming = false;
    this.input.firing = false;
    player.vel.set(0, 0, 0);
    this.camInit = false;
    document.body.classList.add('driving');
    if (this.el.prompt) this.el.prompt.classList.remove('on');
    if (this.el.hud) this.el.hud.classList.add('on');
    this.initAudio();
  }

  exit(player) {
    this.driving = false;
    document.body.classList.remove('driving');
    if (this.el.hud) this.el.hud.classList.remove('on');
    // step out on the driver's side, on solid ground
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const left = right.clone().multiplyScalar(-1);
    let spot = this.pos.clone().addScaledVector(left, 1.9);
    const probe = (p) => {
      for (const b of this.world.colliders) {
        if (p.x > b.min.x - 0.4 && p.x < b.max.x + 0.4 && p.z > b.min.z - 0.4 && p.z < b.max.z + 0.4) return false;
      }
      return true;
    };
    if (!probe(spot)) spot = this.pos.clone().addScaledVector(right, 1.9);
    if (!probe(spot)) spot = this.pos.clone().addScaledVector(right.clone().negate(), 0).add(new THREE.Vector3(0, 0, 2.6));
    player.teleport(spot.x, spot.z);
    player.yaw = this.yaw + Math.PI * 0.5;
    player.syncCamera(0);
    this.camInit = false;
    this.vel.set(0, 0, 0);
    this.yawRate = 0;
    this.speed = 0;
    if (this.engGain) this.engGain.gain.value = 0;
  }

  tick(dt, player) {
    const keys = this.input.keys;
    const eDown = keys.has('KeyE') || !!this.toggleQueued;
    const cDown = keys.has('KeyC');
    const mDown = keys.has('KeyF');
    if (eDown && !this._ePrev) {
      if (this.driving) this.exit(player);
      else if (this.near) this.enter(player);
    }
    if (cDown && !this._cPrev && this.driving) this.cycleCamera();
    if (mDown && !this._mPrev && this.driving) this.cycleMode();
    this._ePrev = eDown;
    this._cPrev = cDown;
    this._mPrev = mDown;
    this.toggleQueued = false;

    if (this.driving) {
      this.update(dt);
      this.updateCamera(dt);
      this.updateHud();
    } else {
      this.updateIdle(dt, player);
    }
  }

  updateIdle(dt, player) {
    const d = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    this.near = d < 3.9;
    if (this.el.prompt) this.el.prompt.classList.toggle('on', this.near);
    if (this.engGain) this.engGain.gain.value = 0;
  }

  update(dt) {
    const input = this.input;
    const keys = input.keys;
    const axis = input.axis();
    let throttle = clamp(axis.y + this.touchThrottle, -1, 1);
    let steerIn = clamp(axis.x + this.touchSteer, -1, 1);
    if (!input.isTouch) {
      // keys already come through axis(); keep arrows as an alias
      if (keys.has('ArrowUp')) throttle = 1;
      if (keys.has('ArrowDown')) throttle = -1;
      if (keys.has('ArrowLeft')) steerIn = -1;
      if (keys.has('ArrowRight')) steerIn = 1;
    }
    this.handbrake = keys.has('Space') || this.touchBrake;

    const surfName = this.world.surfaceAt ? this.world.surfaceAt(this.pos.x, this.pos.z) : 'grass';
    const surf = SURFACE[surfName] || SURFACE.grass;
    const mode = MODES[this.mode];

    // forward / right in the car frame
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let vF = this.vel.x * fwd.x + this.vel.z * fwd.z;
    let vR = this.vel.x * right.x + this.vel.z * right.z;

    // ---- engine, gears, torque ----
    this.throttle = throttle;
    let drive = 0;
    if (this.engineOn) {
      const dir = throttle >= 0 ? 1 : -1;
      const vAbs = Math.abs(vF);
      const movingWrongWay = dir * vF < -0.6;
      if (movingWrongWay) {
        drive = dir * 8.2; // brake first, then pull away the other way
        this.brakeInput = 1;
      } else {
        this.brakeInput = 0;
        const torque = mode.accel * (1 - clamp(vAbs / mode.top, 0, 1) * 0.72);
        drive = dir * torque * (this.mode === '4L' ? 1.0 : 1.0);
        // reverse is deliberately short geared
        if (vF < -0.2) drive *= 0.75;
      }
      if (throttle === 0) drive = 0;
    }

    // slope drag: the hill wins when torque runs out
    // slope from the terrain field only: a crate or fence top must never read as a cliff
    const ahead = this.world.groundHeightAt(this.pos.x + fwd.x * 1.6, this.pos.z + fwd.z * 1.6);
    const behind = this.world.groundHeightAt(this.pos.x - fwd.x * 1.6, this.pos.z - fwd.z * 1.6);
    const slope = (ahead - behind) / 3;
    const slopeAccel = -GRAVITY * Math.sin(Math.atan(slope)) * 0.92;

    let accel = drive + slopeAccel;
    if (this.brakeInput === 0 && throttle === 0) {
      accel -= Math.sign(vF) * surf.roll;
    }
    // aero + rolling resistance
    accel -= Math.sign(vF) * 0.0022 * vF * vF;
    if (this.handbrake) accel -= Math.sign(vF) * 6.4;

    // traction ceiling: 4L bites hardest, mud and water let go
    const traction = GRAVITY * mode.climb * surf.grip;
    let wheelspin = false;
    if (Math.abs(accel) > traction) {
      accel = Math.sign(accel) * traction;
      wheelspin = Math.abs(drive) > 1.2;
    }
    this.slip = damp(this.slip, wheelspin ? 1 : 0, 8, dt);

    vF += accel * dt;
    if (Math.abs(vF) < 0.05 && throttle === 0) vF = 0;
    vF = clamp(vF, -8, 34);

    // ---- lateral grip ----
    const gripRate = (this.handbrake ? 1.6 : 7.4) * surf.grip * (this.mode === '4L' ? 1.15 : 1);
    vR *= Math.exp(-gripRate * dt);
    this.lateral = vR;

    // ---- steering and yaw ----
    const speedFactor = 1 - clamp(Math.abs(vF) / 34, 0, 1) * 0.68;
    const maxSteer = 0.62 * speedFactor;
    // positive wheel angle steers left, matching the yaw convention
    this.steer = damp(this.steer, -steerIn * maxSteer, 9, dt);
    const turn = Math.abs(vF) > 0.15 ? (vF / (AXLE * 2)) * Math.tan(this.steer) : 0;
    const slide = clamp(Math.abs(vR) / 6, 0, 1) * 0.5;
    const yawTarget = turn * (1 + slide * 0.8) * (this.handbrake ? 1.25 : 1);
    this.yawRate = damp(this.yawRate, yawTarget, 7.5, dt);
    this.yaw += this.yawRate * dt;

    // ---- integrate ----
    this.vel.x = fwd.x * vF + right.x * vR;
    this.vel.z = fwd.z * vF + right.z * vR;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.speed = vF;

    this.resolveWalls();

    const bound = (this.world.bounds || 2000) - 3;
    this.pos.x = clamp(this.pos.x, -bound, bound);
    this.pos.z = clamp(this.pos.z, -bound, bound);

    // ---- suspension: four wheel samples hold the body up ----
    const gy = [0, 0, 0, 0];
    let idx = 0;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wx = this.pos.x + right.x * sx * TRACK + fwd.x * sz * AXLE;
        const wz = this.pos.z + right.z * sx * TRACK + fwd.z * sz * AXLE;
        gy[idx++] = this.world.groundHeightAt(wx, wz);
      }
    }
    // gy order: FL, FR, RL, RR
    const front = (gy[0] + gy[1]) / 2;
    const rear = (gy[2] + gy[3]) / 2;
    const left = (gy[0] + gy[2]) / 2;
    const rightG = (gy[1] + gy[3]) / 2;
    const avg = (gy[0] + gy[1] + gy[2] + gy[3]) / 4;
    const targetPitch = Math.atan2(front - rear, AXLE * 2);
    const targetRoll = Math.atan2(left - rightG, TRACK * 2);

    const contact = [0, 0, 0, 0].map((_, i) => gy[i] - avg);
    const air = avg < this.pos.y - RIDE - 0.75;
    if (air) {
      this.velY -= GRAVITY * dt;
      this.pos.y += this.velY * dt;
      if (this.pos.y < avg + RIDE) {
        this.pos.y = avg + RIDE;
        this.velY = 0;
      }
    } else {
      const spring = 13.5;
      const dy = avg + RIDE - this.pos.y;
      this.velY += dy * spring * dt - this.velY * 7.2 * dt;
      this.pos.y += this.velY * dt;
      if (this.pos.y < avg + RIDE - 0.35) {
        this.pos.y = avg + RIDE - 0.35;
        this.velY = 0;
      }
      // never drift far off the ground the wheels are reading
      this.pos.y = clamp(this.pos.y, avg + RIDE - 0.5, avg + RIDE + 0.9);
    }
    this.pitch = damp(this.pitch, targetPitch, 9, dt);
    const cornerRoll = clamp(-this.yawRate * Math.abs(vF) * 0.011, -0.055, 0.055);
    this.roll = damp(this.roll, targetRoll + cornerRoll, 8, dt);

    // ---- drivetrain readouts ----
    const vAbs = Math.abs(vF);
    let gear = 1;
    if (vF < -0.3) gear = -1;
    else {
      for (let i = 0; i < GEARS.length; i++) {
        const topOfGear = (mode.top * (i + 1)) / GEARS.length + 1.2;
        if (vAbs < topOfGear) { gear = i + 1; break; }
        gear = GEARS.length;
      }
    }
    this.gear = gear;
    const gearRatio = gear > 0 ? GEARS[gear - 1] : 3.6;
    const wheelRpm = (vAbs / (2 * Math.PI * WHEEL_R)) * 60;
    let targetRpm = clamp(wheelRpm * gearRatio * FINAL * 0.055, 700, 4400);
    if (this.gear === 1 && vAbs < 1.5) targetRpm = 780 + Math.abs(throttle) * 900;
    if (Math.abs(throttle) > 0.05) targetRpm = Math.max(targetRpm, 1100 + Math.abs(throttle) * 700);
    if (wheelspin) targetRpm = Math.min(4400, targetRpm + 900);
    this.rpm = damp(this.rpm, targetRpm, 6, dt);

    // ---- wheel visuals ----
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const targetY = clamp(gy[i] + WHEEL_R - this.pos.y, -RIDE + WHEEL_R - 0.2, -RIDE + WHEEL_R + 0.2);
      w.holder.position.y = damp(w.holder.position.y, targetY, 18, dt);
      w.holder.rotation.y = w.front ? this.steer : 0;
      this.wheelSpin[i] += (vF / WHEEL_R) * dt;
      w.spin.rotation.x = this.wheelSpin[i];
    }

    this.syncModel(dt);
    this.updateEngineSound(throttle, dt);
    if (this.el.brake) this.el.brake.classList.toggle('on', this.handbrake);
  }

  resolveWalls() {
    const R = 1.25;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    for (const b of this.world.colliders) {
      if (this.pos.y + 1.9 <= b.min.y + 0.001) continue;
      if (this.pos.y >= b.max.y - 0.001) continue;
      // sample the chassis corners so a long truck cannot slip through a wall
      for (const off of [-1.3, 0, 1.3]) {
        const px = this.pos.x + fwd.x * off;
        const pz = this.pos.z + fwd.z * off;
        const cx = clamp(px, b.min.x, b.max.x);
        const cz = clamp(pz, b.min.z, b.max.z);
        let dx = px - cx;
        let dz = pz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        let nx = 0;
        let nz = 0;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          nx = dx / d;
          nz = dz / d;
          const push = R - d;
          this.pos.x += nx * push;
          this.pos.z += nz * push;
        } else {
          const dl = px - b.min.x;
          const dr = b.max.x - px;
          const db = pz - b.min.z;
          const df = b.max.z - pz;
          const m = Math.min(dl, dr, db, df);
          if (m === dl) { nx = -1; this.pos.x = b.min.x - R; }
          else if (m === dr) { nx = 1; this.pos.x = b.max.x + R; }
          else if (m === db) { nz = -1; this.pos.z = b.min.z - R; }
          else { nz = 1; this.pos.z = b.max.z + R; }
        }
        const into = this.vel.x * nx + this.vel.z * nz;
        if (into < 0) {
          this.vel.x -= nx * into * 1.35;
          this.vel.z -= nz * into * 1.35;
          this.speed *= 0.45;
        }
      }
    }
  }

  syncModel() {
    this.root.position.copy(this.pos);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.root.updateMatrixWorld();
  }

  // ------------------------------------------------------------- camera
  // A driving camera has to show the road, not the truck. The anchor sits
  // several metres ahead of the nose, the camera rides high and well back, and
  // obstacle handling raises the camera instead of jamming it against the body.
  cameraRig() {
    const modes = [
      { dist: 8.2, height: 3.3, anchor: 7.0, anchorY: 1.35, lookUp: 1.45, fov: 74 }, // chase
      { dist: 6.6, height: 3.1, anchor: 8.0, anchorY: 1.3, lookUp: 1.4, fov: 76 }, // close
      { dist: -1.5, height: 2.36, anchor: 26, anchorY: 1.2, lookUp: 1.5, fov: 78 }, // bonnet
    ];
    return modes[this.cameraMode] || modes[0];
  }

  updateCamera(dt) {
    const cfg = this.cameraRig();
    // a portrait phone sees far less to the sides, so back the boom off or the
    // truck fills the screen the way a wide desktop view never does
    const aspect = this.camera.aspect || 1.7;
    const portrait = aspect < 1 ? clamp(1 + (1 - aspect) * 0.55, 1, 1.3) : 1;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const back = fwd.clone().multiplyScalar(-1);
    const bonnet = this.cameraMode === 2;

    const anchor = new THREE.Vector3(
      this.pos.x + fwd.x * cfg.anchor,
      this.pos.y + cfg.anchorY,
      this.pos.z + fwd.z * cfg.anchor
    );
    const dist = cfg.dist * portrait;
    const height = cfg.height * (portrait > 1 ? 1.08 : 1);
    let desired = new THREE.Vector3(
      this.pos.x + back.x * dist,
      this.pos.y + height,
      this.pos.z + back.z * dist
    );

    if (!bonnet) {
      // walk the camera in along the boom while a wall is in the way, but keep
      // a minimum boom so it can never end up inside the truck; if the boom is
      // still blocked at that length, lift the camera over the obstacle
      const eye = new THREE.Vector3(this.pos.x, this.pos.y + 1.5, this.pos.z);
      const minBoom = 5.6 * portrait;
      let boom = dist;
      let lift = 0;
      for (let i = 0; i < 6; i++) {
        desired.set(
          this.pos.x + back.x * boom,
          this.pos.y + height + lift,
          this.pos.z + back.z * boom
        );
        if (!this.blocked(desired)) break;
        if (boom > minBoom) boom = Math.max(minBoom, boom - 1.2);
        else lift += 0.7;
      }
      // and keep the boom clear of anything between the truck and the camera
      const steps = 4;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const px = eye.x + (desired.x - eye.x) * t;
        const pz = eye.z + (desired.z - eye.z) * t;
        if (this.blocked(new THREE.Vector3(px, desired.y, pz))) {
          desired.lerp(eye, 0.28);
          desired.y += 0.55;
          break;
        }
      }
    }

    // never dip into the terrain
    const gy = this.world.groundHeightAt(desired.x, desired.z) + (bonnet ? 0.75 : 1.35);
    if (desired.y < gy) desired.y = gy;

    if (!this.camInit) {
      this.camPos.copy(desired);
      this.camLook.copy(anchor);
      this.camInit = true;
    } else {
      const posLambda = bonnet ? 26 : 9;
      const lookLambda = bonnet ? 26 : 12;
      this.camPos.x = damp(this.camPos.x, desired.x, posLambda, dt);
      this.camPos.y = damp(this.camPos.y, desired.y, posLambda, dt);
      this.camPos.z = damp(this.camPos.z, desired.z, posLambda, dt);
      this.camLook.x = damp(this.camLook.x, anchor.x, lookLambda, dt);
      this.camLook.y = damp(this.camLook.y, anchor.y, lookLambda, dt);
      this.camLook.z = damp(this.camLook.z, anchor.z, lookLambda, dt);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    // a touch of speed in the lens
    const speedFov = clamp(Math.abs(this.speed) / 30, 0, 1) * 4;
    const targetFov = cfg.fov + speedFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  blocked(p) {
    for (const b of this.world.colliders) {
      if (p.x > b.min.x - 0.45 && p.x < b.max.x + 0.45 &&
          p.z > b.min.z - 0.45 && p.z < b.max.z + 0.45 &&
          p.y < b.max.y + 0.25) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- hud
  updateHud() {
    const kmh = Math.abs(this.speed) * 3.6;
    if (this.el.speed) this.el.speed.textContent = String(Math.round(kmh));
    if (this.el.gear) this.el.gear.textContent = this.gear < 0 ? 'R' : String(this.gear);
    if (this.el.mode) this.el.mode.textContent = this.mode;
    if (this.el.rpm) this.el.rpm.style.width = `${clamp((this.rpm / 4400) * 100, 4, 100)}%`;
    if (this.el.engine) this.el.engine.textContent = this.engineOn ? 'RUN' : 'OFF';
  }

  // -------------------------------------------------------------- audio
  initAudio() {
    if (this.audioReady) return;
    const ctx = audio.ctx;
    if (!ctx) return;
    try {
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      a.type = 'sawtooth';
      b.type = 'square';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 780;
      lp.Q.value = 3;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      a.connect(lp);
      b.connect(lp);
      lp.connect(gain);
      gain.connect(audio.master);
      a.start();
      b.start();
      this.engOsc = a;
      this.engOsc2 = b;
      this.engLp = lp;
      this.engGain = gain;
      this.audioReady = true;
    } catch (_) {
      this.audioReady = false;
    }
  }

  updateEngineSound(throttle, dt) {
    if (!this.engGain || !this.engOsc) return;
    const fire = (this.rpm / 60) * 2; // four cylinders, two firings a revolution
    const t = this.engGain.context.currentTime;
    if (!Number.isFinite(fire) || !Number.isFinite(t)) return;
    this.engOsc.frequency.setTargetAtTime(clamp(fire, 22, 190), t, 0.04);
    this.engOsc2.frequency.setTargetAtTime(clamp(fire * 0.5, 11, 95), t, 0.05);
    this.engLp.frequency.setTargetAtTime(520 + clamp(this.rpm / 4400, 0, 1) * 1500, t, 0.06);
    const target = this.driving ? 0.028 + Math.abs(Number(throttle) || 0) * 0.05 : 0;
    if (!Number.isFinite(target)) return;
    this.engGain.gain.setTargetAtTime(target, t, 0.08);
  }

  // -------------------------------------------------------------- state
  state() {
    return {
      driving: this.driving,
      pos: this.pos.toArray().map((v) => +v.toFixed(2)),
      yaw: +this.yaw.toFixed(3),
      speed: +this.speed.toFixed(2),
      kmh: Math.round(Math.abs(this.speed) * 3.6),
      gear: this.gear,
      rpm: Math.round(this.rpm),
      mode: this.mode,
      handbrake: this.handbrake,
      steer: +this.steer.toFixed(3),
      pitch: +this.pitch.toFixed(3),
      roll: +this.roll.toFixed(3),
      near: this.near,
      cameraMode: this.cameraMode,
      slip: +this.slip.toFixed(2),
    };
  }

  teleport(x, z, yaw = this.yaw) {
    this.pos.set(x, this.world.groundHeightAt(x, z) + RIDE, z);
    this.yaw = yaw;
    this.vel.set(0, 0, 0);
    this.velY = 0;
    this.speed = 0;
    this.yawRate = 0;
    this.camInit = false;
    this.syncModel(0);
  }
}
