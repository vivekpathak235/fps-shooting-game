import * as THREE from 'three';
import { clamp, damp, lerp } from './utils.js';
import { audio } from './audio.js';

const MAG_SIZE = 12;
const RESERVE = 60;
const FIRE_INTERVAL = 0.13;
const RELOAD_TIME = 1.95;

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,235,1)');
  g.addColorStop(0.25, 'rgba(255,220,130,0.95)');
  g.addColorStop(0.55, 'rgba(255,150,40,0.45)');
  g.addColorStop(1, 'rgba(255,120,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  // star spikes
  ctx.strokeStyle = 'rgba(255,240,200,0.85)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(32, 32);
    ctx.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function decalTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(10,9,8,0.95)');
  g.addColorStop(0.45, 'rgba(24,20,16,0.8)');
  g.addColorStop(0.8, 'rgba(50,44,36,0.28)');
  g.addColorStop(1, 'rgba(60,50,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Pistol {
  constructor(world, input, hooks = {}) {
    this.world = world;
    this.input = input;
    this.hooks = hooks;
    this.getTargets = hooks.getTargets || (() => world.targets);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 12);
    this.scene.add(this.camera);

    this.state = { mag: MAG_SIZE, reserve: RESERVE, reloading: false, reloadT: 0 };
    this.lastFire = -99;
    this.cooldown = 0;
    this.recoil = 0;
    this.flashT = 0;
    this.shots = 0;
    this.hits = 0;
    this.autoReloadT = 0;
    this.lookVel = new THREE.Vector2();
    this.prevLook = new THREE.Vector2();
    this.sway = new THREE.Vector2();
    this.bobPhase = 0;

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 220;

    this._buildModel();
    this._buildEffects();
    this.decals = [];
    this.decalMat = new THREE.MeshBasicMaterial({
      map: decalTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      opacity: 0.95,
    });
    this.decalGeo = new THREE.PlaneGeometry(0.16, 0.16);

    // weapon-scene lighting (matches the outdoor key light)
    const key = new THREE.DirectionalLight(0xfff0d8, 2.4);
    key.position.set(-0.6, 1.2, 0.8);
    this.scene.add(key);
    const fill = new THREE.HemisphereLight(0xbfd6ea, 0x3a3630, 0.9);
    this.scene.add(fill);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  }

  setAspect(a) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    this.xScale = clamp(a / 1.7, 0.52, 1.05);
  }

  setEnvironment(env) {
    this.scene.environment = env || null;
    this.scene.environmentIntensity = 1.0;
  }

  _buildModel() {
    const gun = new THREE.Group();
    this.model = gun;
    this.scene.add(gun);

    // stippled grip texture
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gx = gc.getContext('2d');
    gx.fillStyle = '#191a1e';
    gx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 900; i++) {
      gx.fillStyle = Math.random() > 0.5 ? '#2c2f35' : '#101114';
      gx.fillRect(Math.random() * 64, Math.random() * 64, 2, 2);
    }
    const gripTex = new THREE.CanvasTexture(gc);
    gripTex.colorSpace = THREE.SRGBColorSpace;
    gripTex.wrapS = gripTex.wrapT = THREE.RepeatWrapping;
    gripTex.repeat.set(2, 3);

    const slideMat = new THREE.MeshStandardMaterial({ color: 0x41464e, metalness: 0.85, roughness: 0.36 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x232529, metalness: 0.55, roughness: 0.6 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xa4acb6, metalness: 0.9, roughness: 0.26 });
    const gripMat = new THREE.MeshStandardMaterial({ map: gripTex, color: 0xffffff, roughness: 0.95, metalness: 0.1 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.96 });
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x3a4038, roughness: 0.96 });

    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = gun) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      parent.add(m);
      return m;
    };
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

    // ---------------- slide ----------------
    const slide = new THREE.Group();
    gun.add(slide);
    this.slide = slide;
    add(B(0.03, 0.032, 0.186), slideMat, 0, 0.014, -0.048, 0, 0, 0, slide);
    add(B(0.024, 0.006, 0.18), slideMat, 0, 0.032, -0.048, 0, 0, 0, slide);
    // chamfered nose
    add(B(0.026, 0.026, 0.012), slideMat, 0, 0.012, -0.145, 0.35, 0, 0, slide);
    // ejection port
    add(B(0.006, 0.015, 0.042), frameMat, 0.014, 0.019, -0.022, 0, 0, 0, slide);
    // serrations at the rear of the slide
    for (let i = 0; i < 7; i++) {
      add(B(0.032, 0.022, 0.0035), frameMat, 0, 0.014, 0.044 - i * 0.0092, 0, 0, 0, slide);
    }
    // sights
    add(B(0.007, 0.011, 0.009), frameMat, -0.011, 0.039, 0.036, 0, 0, 0, slide);
    add(B(0.007, 0.011, 0.009), frameMat, 0.011, 0.039, 0.036, 0, 0, 0, slide);
    add(B(0.004, 0.009, 0.006), accentMat, 0, 0.04, -0.132, 0, 0, 0, slide);
    // barrel + muzzle crown
    add(new THREE.CylinderGeometry(0.011, 0.011, 0.016, 14), accentMat, 0, 0.014, -0.152, Math.PI / 2, 0, 0, slide);
    add(new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 12), frameMat, 0, 0.014, -0.161, Math.PI / 2, 0, 0, slide);
    this.muzzleZ = -0.163;

    // ---------------- frame ----------------
    add(B(0.027, 0.02, 0.125), frameMat, 0, -0.008, -0.04);
    add(B(0.024, 0.014, 0.072), frameMat, 0, -0.016, -0.1);
    // trigger guard
    add(B(0.018, 0.004, 0.05), frameMat, 0, -0.045, -0.043);
    add(B(0.018, 0.028, 0.004), frameMat, 0, -0.032, -0.066);
    const trigger = add(B(0.006, 0.021, 0.007), accentMat, 0, -0.028, -0.026, 0.22, 0, 0);
    this.trigger = trigger;
    // beavertail + hammer
    add(B(0.024, 0.011, 0.032), frameMat, 0, 0.002, 0.046, 0.12, 0, 0);
    add(B(0.009, 0.015, 0.008), frameMat, 0, 0.02, 0.054, -0.25, 0, 0);
    // takedown pin
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8), accentMat, 0, 0.0, -0.045, 0, 0, Math.PI / 2);

    // ---------------- grip + magazine ----------------
    const grip = new THREE.Group();
    grip.position.set(0, -0.026, 0.028);
    grip.rotation.x = 0.24;
    gun.add(grip);
    add(B(0.028, 0.098, 0.042), gripMat, 0, -0.049, 0, 0, 0, 0, grip);
    add(B(0.032, 0.082, 0.01), gripMat, 0, -0.049, 0.021, 0, 0, 0, grip);
    add(B(0.032, 0.082, 0.01), gripMat, 0, -0.049, -0.021, 0, 0, 0, grip);
    const mag = new THREE.Group();
    mag.position.set(0, -0.1, 0);
    grip.add(mag);
    add(B(0.025, 0.075, 0.034), frameMat, 0, 0.0, 0, 0, 0, 0, mag);
    add(B(0.031, 0.008, 0.042), accentMat, 0, -0.04, 0, 0, 0, 0, mag);
    this.mag = mag;

    // ---------------- hands ----------------
    const handR = new THREE.Group();
    handR.position.set(0.004, -0.05, 0.042);
    handR.rotation.set(0.28, 0.06, 0);
    gun.add(handR);
    add(B(0.044, 0.062, 0.05), gloveMat, 0.005, -0.014, 0.004, 0, 0, 0, handR);
    // fingers wrapping the front of the grip
    for (let i = 0; i < 3; i++) {
      add(B(0.046, 0.016, 0.02), gloveMat, -0.002, 0.024 - i * 0.019, -0.026, 0, 0, 0, handR);
    }
    add(B(0.014, 0.05, 0.02), gloveMat, -0.024, 0.0, -0.012, 0, 0, 0.1, handR);
    // wrist + sleeve running off screen
    add(new THREE.CylinderGeometry(0.028, 0.038, 0.22, 10), sleeveMat, 0.03, -0.085, 0.12, 1.2, 0.18, 0.12, handR);

    const handL = new THREE.Group();
    handL.position.set(-0.026, -0.062, 0.012);
    handL.rotation.set(0.34, 0.34, 0.24);
    gun.add(handL);
    add(B(0.048, 0.058, 0.05), gloveMat, 0, 0, 0, 0, 0, 0, handL);
    for (let i = 0; i < 3; i++) {
      add(B(0.04, 0.014, 0.016), gloveMat, 0.006, 0.018 - i * 0.017, -0.024, 0, 0, 0, handL);
    }
    add(new THREE.CylinderGeometry(0.026, 0.034, 0.2, 10), sleeveMat, -0.075, -0.095, 0.08, 1.3, -0.35, -0.2, handL);

    // resting pose in front of the camera
    gun.position.set(0.15, -0.112, -0.42);
    gun.rotation.set(0.015, -0.055, 0.012);
    this.basePos = gun.position.clone();
    this.baseRot = gun.rotation.clone();
    this.magRest = this.mag.position.clone();
    this.xScale = 1;
  }

  _buildEffects() {
    const flashMat = new THREE.MeshBasicMaterial({
      map: flashTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95,
    });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), flashMat);
    this.flash.position.set(0, 0.014, -0.175);
    this.flash.visible = false;
    this.model.add(this.flash);

    this.flashLight = new THREE.PointLight(0xffcf7a, 0, 3.2, 2);
    this.flashLight.position.set(0, 0.02, -0.18);
    this.model.add(this.flashLight);

    // impact sparks live in the world scene
    this.sparkGeo = new THREE.BufferGeometry();
    const N = 12;
    this.sparkPositions = new Float32Array(N * 3);
    this.sparkVel = [];
    for (let i = 0; i < N; i++) this.sparkVel.push(new THREE.Vector3());
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkMat = new THREE.PointsMaterial({
      color: 0xffd9a0,
      size: 0.045,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    this.sparkLife = 0;
    this.world.scene.add(this.sparks);
  }

  get canFire() {
    return !this.state.reloading && this.state.mag > 0;
  }

  startReload() {
    if (this.state.reloading) return;
    if (this.state.mag >= MAG_SIZE) return;
    this.state.reloading = true;
    this.state.reloadT = 0;
    this.magOut = false;
    this.magIn = false;
    this.racked = false;
    audio.magOut();
    if (this.hooks.onReload) this.hooks.onReload(true);
  }

  finishReload() {
    // reserve ammo is unlimited: the magazine always refills in full
    this.state.mag = MAG_SIZE;
    this.state.reloading = false;
    if (this.hooks.onAmmo) this.hooks.onAmmo(this.state.mag, this.state.reserve);
    if (this.hooks.onReload) this.hooks.onReload(false);
  }

  fire(camera) {
    if (this.state.reloading) return false;
    if (this.cooldown > 0) return false;
    if (this.state.mag <= 0) {
      this.cooldown = 0.3;
      audio.empty();
      this.autoReloadT = 0.25;
      return false;
    }
    this.cooldown = FIRE_INTERVAL;
    this.lastFire = performance.now() / 1000;
    this.state.mag--;
    this.shots++;
    if (this.hooks.onAmmo) this.hooks.onAmmo(this.state.mag, this.state.reserve);

    // recoil + flash + sound
    this.recoil = Math.min(1.25, this.recoil + 0.85);
    this.flashT = 0.055;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    const sc = 0.85 + Math.random() * 0.5;
    this.flash.scale.set(sc, sc, sc);
    this.flashLight.intensity = 3.2;
    audio.shot();

    // ray from the camera centre (crosshair)
    const origin = new THREE.Vector3();
    camera.getWorldPosition(origin);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const spread = 0.0022;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();
    this.raycaster.set(origin, dir);
    const hits = this.raycaster.intersectObjects(this.getTargets(), true);
    if (hits.length) {
      const hit = hits[0];
      this.hits++;
      const result = this.hooks.onHit ? this.hooks.onHit(hit) : undefined;
      if (result !== 'enemy') {
        this.spawnImpact(hit.point, hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0), hit.object);
        audio.impact();
      }
    }
    return true;
  }

  spawnImpact(point, normal, object) {
    // sparks
    this.sparks.visible = true;
    this.sparkLife = 0.45;
    const worldNormal = normal.clone();
    if (object && object.matrixWorld) worldNormal.transformDirection(object.matrixWorld);
    for (let i = 0; i < this.sparkVel.length; i++) {
      this.sparkPositions[i * 3] = point.x;
      this.sparkPositions[i * 3 + 1] = point.y;
      this.sparkPositions[i * 3 + 2] = point.z;
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 2,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(1.2 + Math.random() * 2.4);
      v.addScaledVector(worldNormal, 1.4);
      this.sparkVel[i].copy(v);
    }
    this.sparkGeo.attributes.position.needsUpdate = true;

    // bullet hole decal
    const decal = new THREE.Mesh(this.decalGeo, this.decalMat);
    decal.position.copy(point).addScaledVector(worldNormal, 0.012);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), worldNormal);
    decal.quaternion.copy(q);
    decal.rotateZ(Math.random() * Math.PI);
    const s = 0.8 + Math.random() * 0.5;
    decal.scale.set(s, s, s);
    this.world.scene.add(decal);
    this.decals.push(decal);
    if (this.decals.length > 48) {
      const old = this.decals.shift();
      this.world.scene.remove(old);
    }
  }

  update(dt, player) {
    // frame-rate independent fire rate
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    // ----- reload timeline -----
    if (this.state.reloading) {
      this.state.reloadT += dt;
      const t = this.state.reloadT / RELOAD_TIME;
      if (!this.magOut && t > 0.12) {
        this.magOut = true;
        audio.magOut();
      }
      if (!this.magIn && t > 0.55) {
        this.magIn = true;
        audio.magIn();
      }
      if (!this.racked && t > 0.78) {
        this.racked = true;
        audio.slide();
      }
      if (t >= 1) this.finishReload();
    } else if (this.autoReloadT > 0) {
      this.autoReloadT -= dt;
      if (this.autoReloadT <= 0) this.startReload();
    }
    if (this.input.consumeReload()) this.startReload();

    // ----- firing -----
    if (this.input.firing && player) {
      this.fire(player.camera);
    }

    // ----- recoil decay -----
    this.recoil = damp(this.recoil, 0, 9, dt);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      } else {
        this.flashLight.intensity = 3.2 * (this.flashT / 0.055);
      }
    }

    // ----- weapon sway from looking -----
    const look = player ? player.lastLook : { x: 0, y: 0 };
    this.lookVel.set(
      damp(this.lookVel.x, clamp((look?.x || 0) * 0.00035, -0.02, 0.02), 8, dt),
      damp(this.lookVel.y, clamp((look?.y || 0) * 0.00035, -0.02, 0.02), 8, dt)
    );

    // ----- bob -----
    const moving = player && player.horizontalSpeed > 0.6 && player.onGround;
    if (moving) this.bobPhase += dt * (5.6 + player.horizontalSpeed * 0.5);
    const bobX = Math.sin(this.bobPhase) * (moving ? 0.006 : 0.0012);
    const bobY = Math.abs(Math.cos(this.bobPhase)) * (moving ? 0.005 : 0.0009);

    const gun = this.model;
    const basePos = this.basePos;
    const baseRot = this.baseRot;

    // reload pose
    let reloadRotX = 0;
    let reloadRotZ = 0;
    let reloadPosY = 0;
    let reloadPosZ = 0;
    let magOffset = 0;
    if (this.state.reloading) {
      const t = clamp(this.state.reloadT / RELOAD_TIME, 0, 1);
      const dip = Math.sin(Math.min(1, t * 1.35) * Math.PI) * 0.9;
      reloadRotX = -dip * 0.42;
      reloadRotZ = dip * 0.3;
      reloadPosY = -dip * 0.05;
      reloadPosZ = dip * 0.03;
      if (t > 0.1 && t < 0.5) magOffset = -((t - 0.1) / 0.4) * 0.16;
      else if (t >= 0.5 && t < 0.72) magOffset = -0.16 + ((t - 0.5) / 0.22) * 0.16;
    }

    gun.position.set(
      basePos.x * this.xScale + bobX + this.lookVel.x * 1.4,
      basePos.y + bobY + reloadPosY + this.lookVel.y * 1.1 - this.recoil * 0.012,
      basePos.z + this.recoil * 0.055 + reloadPosZ
    );
    gun.rotation.set(
      baseRot.x + reloadRotX - this.recoil * 0.26 + this.lookVel.y * 0.6,
      baseRot.y + this.lookVel.x * 0.9,
      baseRot.z + reloadRotZ + bobX * 0.8
    );

    // slide cycle + trigger
    const slideBack = Math.min(1, this.recoil) * 0.042;
    this.slide.position.z = slideBack;
    this.trigger.rotation.x = 0.25 + Math.min(1, this.recoil) * 0.35;
    this.mag.position.y = this.magRest.y + magOffset;

    // ----- sparks -----
    if (this.sparkLife > 0) {
      this.sparkLife -= dt;
      const p = this.sparkGeo.attributes.position.array;
      for (let i = 0; i < this.sparkVel.length; i++) {
        const v = this.sparkVel[i];
        p[i * 3] += v.x * dt;
        p[i * 3 + 1] += v.y * dt;
        p[i * 3 + 2] += v.z * dt;
        v.y -= 9.8 * dt;
      }
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkMat.opacity = clamp(this.sparkLife / 0.45, 0, 1);
      if (this.sparkLife <= 0) this.sparks.visible = false;
    }
  }
}

export { MAG_SIZE, RESERVE, RELOAD_TIME };
