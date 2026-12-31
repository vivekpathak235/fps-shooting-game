import * as THREE from 'three';
import { clamp, damp, lerp } from './utils.js';
import { audio } from './audio.js';

const RADIUS = 0.36;
const HEIGHT = 1.78;
const EYE = 1.64;
const STEP_UP = 0.44;
const WALK_SPEED = 4.55;
const GRAVITY = 22;
const JUMP_V = 6.3;
const BASE_FOV = 76;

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

    // health: the mission layer owns the score, the player just carries the
    // damage. Protection is a short window after (re)starting so nobody is shot
    // before they can move.
    this.maxHealth = 100;
    this.health = 100;
    this.dead = false;
    this.protectT = 0;

    // camera feel: shake impulse, landing punch, speed-driven FOV
    this.shakeAmp = 0;
    this.shakeT = 0;
    this.fovKick = 0;

    // aiming down sights
    this.weapons = null; // set by main once the weapon system exists
    this.adsT = 0;
    this.baseFov = BASE_FOV;

    // recoil: the kick lands on the real aim so a drag can cancel it; a slice
    // settles back once the player stops shooting and stops dragging
    this.recoilPending = 0;
    this.sinceFire = 9;
    this.sinceLook = 9;
    this.recoilPitchTotal = 0;
    this.recoilYawTotal = 0;

    camera.rotation.order = 'YXZ';
    this.syncCamera(0);
  }

  // Called by the active gun on every shot.
  addRecoil(pitchKick, yawKick, settle = 0) {
    this.pitch = clamp(this.pitch + pitchKick, -1.45, 1.45);
    this.yaw += yawKick;
    this.recoilPitchTotal += pitchKick;
    this.recoilYawTotal += yawKick;
    this.recoilPending = Math.min(0.4, this.recoilPending + settle);
    this.sinceFire = 0;
    this.addShake(0.045 + Math.abs(pitchKick) * 1.6 + Math.abs(yawKick) * 0.8);
  }

  addShake(amount) {
    this.shakeAmp = Math.min(1.5, this.shakeAmp + amount);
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
      if (!this.onGround && this.fallSpeed > 3.4) {
        audio.land();
        this.addShake(Math.min(0.85, this.fallSpeed * 0.1));
      }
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

  get protectedNow() {
    return this.protectT > 0;
  }

  resetHealth(protectFor = 2.5) {
    this.health = this.maxHealth;
    this.dead = false;
    this.protectT = protectFor;
  }

  // returns the damage actually taken, so the caller can score it
  damage(amount, fromPos) {
    if (this.dead || this.protectT > 0) return 0;
    const before = this.health;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) this.dead = true;
    return before - this.health;
  }

  update(dt) {
    if (this.protectT > 0) this.protectT = Math.max(0, this.protectT - dt);
    const look = this.input.consumeLook();
    this.lastLook = look;

    // aim down sights: hold right mouse / Shift on desktop, hold ADS on touch
    const gun = this.weapons ? this.weapons.active : null;
    const reloading = gun ? gun.state.reloading : false;
    const wantAds = this.input.aiming && !reloading;
    this.adsT = damp(this.adsT, wantAds ? 1 : 0, 16, dt);
    if (this.adsT < 0.002) this.adsT = 0;
    if (this.adsT > 0.998) this.adsT = 1;
    const speedNorm = clamp(this.horizontalSpeed / WALK_SPEED, 0, 1);
    const speedFov = this.adsT > 0.05 ? 0 : speedNorm * speedNorm * 3.4;
    const fov = lerp(this.baseFov, gun ? gun.config.adsFov : 60, this.adsT) + speedFov + this.fovKick;
    this.fovKick = damp(this.fovKick, 0, 9, dt);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    const adsSens = lerp(1, this.input.sensitivity.ads, this.adsT);
    const sens = 0.0022 * adsSens;
    if (look.x !== 0 || look.y !== 0) this.sinceLook = 0;
    else this.sinceLook += dt;
    this.yaw -= look.x * sens;
    this.pitch = clamp(this.pitch - look.y * sens, -1.45, 1.45);

    // recoil settle: only once the trigger and the drag are both released, so a
    // compensating drag is never fought by the gun
    this.sinceFire += dt;
    if (this.recoilPending > 0 && this.sinceFire > 0.12 && this.sinceLook > 0.14) {
      const back = Math.min(this.recoilPending, this.recoilPending * 5.5 * dt);
      this.pitch = clamp(this.pitch - back, -1.45, 1.45);
      this.recoilPending -= back;
    }

    const axis = this.input.axis();
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = forward.multiplyScalar(axis.y).add(right.multiplyScalar(axis.x));
    if (wish.lengthSq() > 1) wish.normalize();
    if (this.adsT > 0) wish.multiplyScalar(lerp(1, 0.62, this.adsT));

    if (this.input.consumeJump() && this.onGround) {
      this.vel.y = JUMP_V;
      this.onGround = false;
      this.fallSpeed = 0;
    }

    const steps = clamp(Math.ceil(dt / 0.009), 1, 6);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h, wish);

    // keep inside the map even if a collider is missed
    const bound = this.world.bounds || 90;
    this.pos.x = clamp(this.pos.x, -bound, bound);
    this.pos.z = clamp(this.pos.z, -bound, bound);

    this.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);

    // head bob + footsteps
    const moving = this.horizontalSpeed > 0.6 && this.onGround;
    if (moving) {
      this.bobPhase += dt * (6.2 + this.horizontalSpeed * 0.55);
      this.stepTimer += dt * this.horizontalSpeed;
      if (this.stepTimer > 1.95) {
        this.stepTimer = 0;
        const surf = this.world.surfaceAt ? this.world.surfaceAt(this.pos.x, this.pos.z) : 'grass';
        this.surface = surf;
        audio.step(surf);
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
    this.shakeT += dt || 0;
    this.shakeAmp = damp(this.shakeAmp, 0, 6.5, dt || 0);
    const k = this.shakeAmp;
    const t = this.shakeT;
    const ox = (Math.sin(t * 37.1) * 0.011 + Math.sin(t * 11.7 + 1.3) * 0.007) * k;
    const oy = (Math.sin(t * 29.3 + 1.7) * 0.013 + Math.sin(t * 8.9) * 0.005) * k;
    const roll = Math.sin(t * 23.7 + 0.4) * 0.016 * k;
    const swayX = Math.cos(this.bobPhase) * (this.horizontalSpeed > 0.6 ? 0.012 : 0.003);
    // the true aim, without the shake: bullets and the dot follow this, the
    // picture shakes around it
    if (!this.aimPos) {
      this.aimPos = new THREE.Vector3();
      this.aimQuat = new THREE.Quaternion();
      this._aimEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    }
    this.aimPos.set(
      this.pos.x + swayX * 0.5,
      this.pos.y + EYE + this.bob - this.landDip,
      this.pos.z
    );
    this._aimEuler.set(this.pitch, this.yaw, Math.cos(this.bobPhase) * 0.004, 'YXZ');
    this.aimQuat.setFromEuler(this._aimEuler);
    this.camera.position.set(
      this.pos.x + swayX * 0.5 + ox * 0.35,
      this.pos.y + EYE + this.bob - this.landDip + oy * 0.5,
      this.pos.z
    );
    this.camera.rotation.set(this.pitch + oy, this.yaw + ox, Math.cos(this.bobPhase) * 0.004 + roll, 'YXZ');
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
