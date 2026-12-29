import * as THREE from 'three';
import { clamp, damp } from './utils.js';
import { audio } from './audio.js';

const RADIUS = 0.36;
const HEIGHT = 1.78;
const EYE = 1.64;
const STEP_UP = 0.44;
const WALK_SPEED = 4.55;
const GRAVITY = 22;
const JUMP_V = 6.3;

export class Player {
  constructor(camera, world, input) {
    this.camera = camera;
    this.world = world;
    this.input = input;

    this.pos = world.spawn.clone();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.05;
    this.onGround = true;
    this.bobPhase = 0;
    this.bob = 0;
    this.landDip = 0;
    this.stepTimer = 0;
    this.radius = RADIUS;
    this.height = HEIGHT;
    this.eyeHeight = EYE;
    this.walkSpeed = WALK_SPEED;
    this.horizontalSpeed = 0;
    this.fallSpeed = 0;
    this.surface = 'grass';

    camera.rotation.order = 'YXZ';
    this.syncCamera(0);
  }

  get eyePosition() {
    return this.camera.position;
  }

  supportHeight() {
    let g = this.world.groundHeightAt(this.pos.x, this.pos.z);
    for (const b of this.world.colliders) {
      if (this.pos.x < b.min.x - 0.05 || this.pos.x > b.max.x + 0.05) continue;
      if (this.pos.z < b.min.z - 0.05 || this.pos.z > b.max.z + 0.05) continue;
      const top = b.max.y;
      if (top <= this.pos.y + STEP_UP + 0.03 && top > g) g = top;
    }
    return g;
  }

  resolveHorizontal() {
    const p = this.pos;
    for (const b of this.world.colliders) {
      // vertical overlap test against the player capsule span
      if (p.y + HEIGHT <= b.min.y + 0.001) continue;
      if (p.y >= b.max.y - 0.001) continue;
      // low ledges are stepped onto rather than blocked
      if (this.onGround && b.max.y - p.y <= STEP_UP) continue;

      const cx = clamp(p.x, b.min.x, b.max.x);
      const cz = clamp(p.z, b.min.z, b.max.z);
      let dx = p.x - cx;
      let dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= RADIUS * RADIUS) continue;

      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        const push = RADIUS - d;
        p.x += (dx / d) * push;
        p.z += (dz / d) * push;
      } else {
        const dl = p.x - b.min.x;
        const dr = b.max.x - p.x;
        const db = p.z - b.min.z;
        const df = b.max.z - p.z;
        const m = Math.min(dl, dr, db, df);
        if (m === dl) p.x = b.min.x - RADIUS;
        else if (m === dr) p.x = b.max.x + RADIUS;
        else if (m === db) p.z = b.min.z - RADIUS;
        else p.z = b.max.z + RADIUS;
      }
    }
  }

  step(h, wish) {
    const lambda = this.onGround ? (wish.lengthSq() > 0.02 ? 16 : 12) : 2.4;
    this.vel.x = damp(this.vel.x, wish.x * WALK_SPEED, lambda, h);
    this.vel.z = damp(this.vel.z, wish.z * WALK_SPEED, lambda, h);

    this.pos.x += this.vel.x * h;
    this.pos.z += this.vel.z * h;
    this.resolveHorizontal();

    this.vel.y = Math.max(-40, this.vel.y - GRAVITY * h);
    this.pos.y += this.vel.y * h;

    const ground = this.supportHeight();
    if (this.pos.y <= ground + 0.0005) {
      if (!this.onGround && this.fallSpeed > 3.4) audio.land();
      this.pos.y = ground;
      if (this.vel.y < 0) this.vel.y = 0;
      this.onGround = true;
      this.fallSpeed = 0;
    } else {
      if (this.onGround) this.fallSpeed = 0;
      this.onGround = false;
      this.fallSpeed = Math.max(this.fallSpeed, -this.vel.y);
    }
  }

  update(dt) {
    const look = this.input.consumeLook();
    this.lastLook = look;
    const sens = 0.0022;
    this.yaw -= look.x * sens;
    this.pitch = clamp(this.pitch - look.y * sens, -1.45, 1.45);

    const axis = this.input.axis();
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = forward.multiplyScalar(axis.y).add(right.multiplyScalar(axis.x));
    if (wish.lengthSq() > 1) wish.normalize();

    if (this.input.consumeJump() && this.onGround) {
      this.vel.y = JUMP_V;
      this.onGround = false;
      this.fallSpeed = 0;
    }

    const steps = clamp(Math.ceil(dt / 0.009), 1, 6);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h, wish);

    // keep inside the map even if a collider is missed
    this.pos.x = clamp(this.pos.x, -90, 90);
    this.pos.z = clamp(this.pos.z, -90, 90);

    this.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);

    // head bob + footsteps
    const moving = this.horizontalSpeed > 0.6 && this.onGround;
    if (moving) {
      this.bobPhase += dt * (6.2 + this.horizontalSpeed * 0.55);
      this.stepTimer += dt * this.horizontalSpeed;
      if (this.stepTimer > 1.95) {
        this.stepTimer = 0;
        audio.step(this.onGround ? 'grass' : 'hard');
      }
    } else {
      this.bobPhase += dt * 0.8;
    }
    const targetBob = moving ? Math.sin(this.bobPhase * 2) * 0.022 : 0;
    this.bob = damp(this.bob, targetBob, 14, dt);
    this.landDip = damp(this.landDip, 0, 9, dt);

    this.syncCamera(dt);
  }

  syncCamera(dt) {
    const swayX = Math.cos(this.bobPhase) * (this.horizontalSpeed > 0.6 ? 0.012 : 0.003);
    this.camera.position.set(
      this.pos.x + swayX * 0.5,
      this.pos.y + EYE + this.bob - this.landDip,
      this.pos.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, Math.cos(this.bobPhase) * 0.004, 'YXZ');
    this.camera.updateMatrixWorld();
  }

  teleport(x, z, y = null) {
    this.pos.set(x, y == null ? this.world.groundHeightAt(x, z) + 0.05 : y, z);
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.syncCamera(0);
  }

  lookAt(yaw, pitch) {
    this.yaw = yaw;
    this.pitch = clamp(pitch, -1.45, 1.45);
    this.syncCamera(0);
  }
}
