import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, mulberry32 } from './utils.js';
import { audio } from './audio.js';

const BODY_COLOR = 0x46503c;
const GEAR_COLOR = 0x2c3327;
const SKIN_COLOR = 0xb08b6a;
const VEST_COLOR = 0x6d3a2c;
const LEG_COLOR = 0x39412f;

function coloredBox(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// One body geometry, so each enemy is 3 draw calls (body, two legs).
function buildGeometries() {
  const body = mergeGeometries([
    coloredBox(0.42, 0.6, 0.26, 0, 1.06, 0, BODY_COLOR), // torso
    coloredBox(0.46, 0.26, 0.3, 0, 1.12, 0, VEST_COLOR), // vest
    coloredBox(0.34, 0.2, 0.24, 0, 0.7, 0, GEAR_COLOR), // hips
    coloredBox(0.13, 0.12, 0.13, 0, 1.4, 0, SKIN_COLOR), // neck
    coloredBox(0.22, 0.24, 0.22, 0, 1.57, 0, SKIN_COLOR), // head
    coloredBox(0.25, 0.09, 0.25, 0, 1.67, 0, GEAR_COLOR), // helmet
    coloredBox(0.26, 0.05, 0.06, 0, 1.6, 0.12, GEAR_COLOR), // visor
    coloredBox(0.12, 0.5, 0.13, -0.28, 1.1, 0, BODY_COLOR), // left arm
    coloredBox(0.12, 0.5, 0.13, 0.28, 1.1, 0, BODY_COLOR), // right arm
  ]);
  body.computeVertexNormals();

  const leg = new THREE.BoxGeometry(0.16, 0.78, 0.18);
  leg.translate(0, -0.39, 0);
  const n = leg.attributes.position.count;
  const c = new THREE.Color(LEG_COLOR);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  leg.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return { body, leg };
}

class Enemy {
  constructor(manager, x, z) {
    this.manager = manager;
    this.world = manager.world;
    this.pos = new THREE.Vector3(x, this.world.groundHeightAt(x, z), z);
    this.radius = 0.36;
    this.health = 3;
    this.dead = false;
    this.dying = 0;
    this.flash = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.speed = 1.45 + Math.random() * 0.45;
    this.knock = new THREE.Vector3();

    // combat: they close to a standoff, aim, then fire a short burst. The aim
    // delay is the window the player gets to react.
    this.detectRange = 45;
    this.standoff = 16 + Math.random() * 6;
    this.aimT = -Math.random() * 1.2; // stagger, so a squad does not volley as one
    this.fireGap = Math.random() * 0.8; // seconds before this guard may fire again
    this.fireT = 0;
    this.burstLeft = 0;
    this.burstT = 0;
    this.muzzle = new THREE.Vector3();
    this.aiming = false;

    const g = new THREE.Group();
    this.group = g;

    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.05,
      flatShading: true,
      emissive: 0x000000,
      transparent: false,
    });
    const bodyMesh = new THREE.Mesh(manager.geo.body, this.mat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.userData.enemy = this;
    g.add(bodyMesh);

    this.legs = [];
    for (const sx of [-0.11, 0.11]) {
      const legMesh = new THREE.Mesh(manager.geo.leg, this.mat);
      legMesh.position.set(sx, 0.78, 0);
      legMesh.castShadow = true;
      legMesh.userData.enemy = this;
      g.add(legMesh);
      this.legs.push(legMesh);
    }

    g.position.copy(this.pos);
    this.meshes = [bodyMesh, ...this.legs];
    this.manager.scene.add(g);
    g.updateMatrixWorld(true); // raycasts must see it before the next render
  }

  get alive() {
    return !this.dead;
  }

  // nothing shoots through the landmark, the rocks or the ground: the shot is
  // only taken with a clear line from the muzzle to the player's chest
  hasLineOfSight(player, fresh = false) {
    const fn = this.manager && this.manager.losCheck;
    if (!fn) return true;
    const now = performance.now();
    if (!fresh && this.losAt && now - this.losAt < 220) return this.losSeen !== false;
    this.losAt = now;
    this.losSeen = fn(this.pos, player.pos) !== false;
    return this.losSeen;
  }

  damage(amount, from, headshot = false) {
    if (this.dead) return false;
    this.health -= amount;
    this.flash = 1;
    const push = new THREE.Vector3(this.pos.x - from.x, 0, this.pos.z - from.z);
    if (push.lengthSq() > 0.0001) push.normalize().multiplyScalar(0.55);
    this.knock.add(push);
    if (this.health <= 0) {
      this.die(headshot);
      return true;
    }
    return false;
  }

  die(headshot = false) {
    this.dead = true;
    this.dying = 0;
    this.manager.onKill(this, headshot);
  }

  update(dt, player) {
    if (this.dead) {
      this.dying += dt;
      const t = clamp(this.dying / 1.4, 0, 1);
      this.group.rotation.x = -1.45 * Math.min(1, t * 1.6);
      this.group.position.y = this.pos.y - 0.12 * t;
      this.mat.opacity = 1 - Math.max(0, (t - 0.65) / 0.35);
      this.mat.transparent = this.mat.opacity < 1;
      this.mat.emissive.setRGB(0, 0, 0);
      return t >= 1;
    }

    if (this.fireGap > 0) this.fireGap = Math.max(0, this.fireGap - dt);
    const toPlayer = new THREE.Vector3(player.pos.x - this.pos.x, 0, player.pos.z - this.pos.z);
    const dist = toPlayer.length();
    const engaged = dist <= this.detectRange && this.manager.combatOn && this.hasLineOfSight(player);
    if (engaged) {
      // hold at standoff and shoot; only walk in while still too far
      this.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
      if (dist > this.standoff) {
        const step = toPlayer.clone().normalize().multiplyScalar(this.speed * dt);
        this.pos.x += step.x;
        this.pos.z += step.z;
        this.aiming = false;
      } else {
        this.aiming = true;
        this.aimT += dt;
        if (this.aimT >= 1.1) {
          if (this.burstLeft <= 0) {
            this.burstLeft = 2;
            this.burstT = 0;
          }
          this.burstT -= dt;
          // the trigger is pulled only with a clear line at that instant: a burst
          // must not keep landing after he steps behind cover
          if (this.burstLeft > 0 && this.burstT <= 0 && this.fireGap <= 0 && this.hasLineOfSight(player, true)) {
            this.burstLeft--;
            this.burstT = 0.14;
            this.fireGap = 0.9 + Math.random() * 0.8;
            this.manager.enemyFire(this, player, dist);
          }
          if (this.burstLeft <= 0 && this.burstT <= -1.6) {
            this.aimT = 0; // full re-aim before the next burst
          }
        }
      }
    } else if (!this.hasLineOfSight(player) || (this.home && Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z) > this.leash)) {
      // no line of sight, or too far from the post: hold the position instead of
      // walking round the landmark to find him. Breaking sight has to mean
      // something, otherwise cover is decorative.
      // back to the post: the fight happens at the landmark, not halfway to him.
      // A wanderer spawned without a post has nothing to walk back to and holds
      // where it stands - reading this.home unguarded killed the frame loop a
      // second after start, which is the black screen he saw on 2 Jan.
      if (this.home) {
        const back = new THREE.Vector3(this.home.x - this.pos.x, 0, this.home.z - this.pos.z);
        const d = back.length();
        if (d > 1) {
          back.normalize().multiplyScalar(this.speed * dt);
          this.pos.x += back.x;
          this.pos.z += back.z;
          this.group.rotation.y = Math.atan2(back.x, back.z);
        }
      }
    } else if (dist > 1.6) {
      toPlayer.normalize();
      // slight weave so they do not walk in a perfect line
      const weave = Math.sin(performance.now() * 0.0012 + this.phase) * 0.22;
      const side = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).multiplyScalar(weave);
      const step = toPlayer.add(side).normalize().multiplyScalar(this.speed * dt);
      this.pos.x += step.x;
      this.pos.z += step.z;
      this.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
    }

    // knockback
    if (this.knock.lengthSq() > 0.0001) {
      this.pos.x += this.knock.x * dt * 4;
      this.pos.z += this.knock.z * dt * 4;
      this.knock.multiplyScalar(Math.max(0, 1 - dt * 8));
    }

    this.resolveCollisions();
    // the world is 292 m across now, so the old +/-88 clamp would drag every
    // enemy back into the middle of the map
    const lim = (this.world.bounds || 146) - 6;
    this.pos.x = clamp(this.pos.x, -lim, lim);
    this.pos.z = clamp(this.pos.z, -lim, lim);
    this.pos.y = this.world.groundHeightAt(this.pos.x, this.pos.z);

    // walk cycle
    this.phase += dt * 7.5;
    const swing = Math.sin(this.phase) * 0.55;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.group.position.set(this.pos.x, this.pos.y + Math.abs(Math.sin(this.phase)) * 0.02, this.pos.z);
    this.group.updateMatrixWorld(true);

    // hit flash
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 4);
      this.mat.emissive.setRGB(this.flash * 0.9, this.flash * 0.35, this.flash * 0.3);
    }
    return false;
  }

  resolveCollisions() {
    const p = this.pos;
    for (const b of this.world.colliders) {
      if (p.y + 1.7 <= b.min.y || p.y >= b.max.y - 0.05) continue;
      const cx = clamp(p.x, b.min.x, b.max.x);
      const cz = clamp(p.z, b.min.z, b.max.z);
      let dx = p.x - cx;
      let dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= this.radius * this.radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x += (dx / d) * (this.radius - d);
        p.z += (dz / d) * (this.radius - d);
      } else {
        const dl = p.x - b.min.x;
        const dr = b.max.x - p.x;
        const db = p.z - b.min.z;
        const df = b.max.z - p.z;
        const m = Math.min(dl, dr, db, df);
        if (m === dl) p.x = b.min.x - this.radius;
        else if (m === dr) p.x = b.max.x + this.radius;
        else if (m === db) p.z = b.min.z - this.radius;
        else p.z = b.max.z + this.radius;
      }
    }
  }

  dispose() {
    this.manager.scene.remove(this.group);
    this.mat.dispose();
  }
}

export class Enemies {
  constructor(world, scene, opts = {}) {
    this.world = world;
    this.scene = scene;
    this.geo = buildGeometries();
    this.list = [];
    this.kills = 0;
    this.maxAlive = opts.maxAlive ?? 6;
    this.started = false;
    this.spawnTimer = 0;
    this.ambientTimer = 0;
    this.rng = mulberry32(4242);
    this.targets = [];
    this.onKillSound = true;
    this.combatOn = false;
    this.ambientOn = true; // mission mode turns the wandering spawner off
    this.onPlayerHit = null;
    this.fireLog = [];
    this.debugLog = false;
    this.tracers = [];
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.9, depthWrite: false });
  }

  get aliveCount() {
    return this.list.filter((e) => !e.dead).length;
  }

  // pacing: first enemy alone, then the gap between arrivals shrinks as he kills
  killDelay() {
    return clamp(4.2 - this.kills * 0.35, 1.1, 4.2);
  }
  ambientDelay() {
    return clamp(17 - this.kills * 0.9, 5, 17);
  }

  start(player) {
    this.started = true;
    this.spawn(player);
    this.spawnTimer = this.killDelay();
    this.ambientTimer = this.ambientDelay();
  }

  findSpawnPoint(player, minDist = 20, maxDist = 34) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const a = this.rng() * Math.PI * 2;
      const d = minDist + this.rng() * (maxDist - minDist);
      const x = player.pos.x + Math.cos(a) * d;
      const z = player.pos.z + Math.sin(a) * d;
      const lim = (this.world.bounds || 146) - 8;
      if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
      let blocked = false;
      for (const b of this.world.colliders) {
        if (
          x > b.min.x - 0.8 &&
          x < b.max.x + 0.8 &&
          z > b.min.z - 0.8 &&
          z < b.max.z + 0.8 &&
          b.max.y > this.world.groundHeightAt(x, z) + 0.3
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      return { x, z };
    }
    return null;
  }

  spawn(player) {
    const p = this.findSpawnPoint(player);
    if (!p) return null;
    const e = new Enemy(this, p.x, p.z);
    this.list.push(e);
    this.targets.push(...e.meshes);
    return e;
  }

  spawnAt(x, z) {
    this.started = true;
    const home = { x, z };
    if (this.spawnTimer <= 0) this.spawnTimer = this.killDelay();
    if (this.ambientTimer <= 0) this.ambientTimer = this.ambientDelay();
    const e = new Enemy(this, x, z);
    e.home = home;
    e.leash = 26; // a guard defends its post, it does not hunt across the map
    this.list.push(e);
    this.targets.push(...e.meshes);
    return e;
  }

  // A burst round from an enemy: a visible tracer from their muzzle toward the
  // player, and a chance to hit that falls off with range and rises while the
  // player stands still. Damage is small so a firefight is survivable.
  enemyFire(enemy, player, dist) {
    const from = new THREE.Vector3(enemy.pos.x, enemy.pos.y + 1.35, enemy.pos.z);
    // debug trail: every hostile shot, so cover can be judged from data
    if (this.debugLog) {
      const blocked = this.losCheck ? !this.losCheck({ x: enemy.pos.x, y: enemy.pos.y, z: enemy.pos.z }, { x: player.pos.x, y: player.pos.y, z: player.pos.z }) : false;
      this.fireLog.push({ t: Math.round(performance.now()), dist: Math.round(dist), blocked, ex: Math.round(enemy.pos.x), ez: Math.round(enemy.pos.z), px: Math.round(player.pos.x), pz: Math.round(player.pos.z) });
      if (this.fireLog.length > 300) this.fireLog.shift();
    }
    const to = new THREE.Vector3(player.pos.x, player.pos.y + 1.2, player.pos.z);
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len > 0.01) {
      const geo = new THREE.BoxGeometry(0.035, 0.035, len);
      const m = new THREE.Mesh(geo, this.tracerMat.clone());
      m.position.copy(from).addScaledVector(dir, 0.5);
      m.lookAt(to);
      this.scene.add(m);
      this.tracers.push({ mesh: m, life: 0.11 });
    }
    const moving = player.horizontalSpeed > 1.2;
    // 5% at the edge of the 45 m range, 20% at 20 m, 27% inside 8 m, and
    // a moving player is much harder to hit than one standing still
    const hitChance = Math.min(0.32, Math.max(0.05, 0.32 - dist * 0.006)) * (moving ? 0.55 : 1);
    if (Math.random() < hitChance) {
      if (this.onPlayerHit) this.onPlayerHit(2, from);
    }
    if (this.onShotSound) this.onShotSound(from, player.pos);
  }

  updateTracers(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / 0.11) * 0.9;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  onKill(enemy, headshot = false) {
    this.kills++;
    if (this.onKillCb) this.onKillCb(enemy, headshot);
    this.spawnTimer = Math.min(this.spawnTimer, this.killDelay());
  }

  // returns true when the hit object belongs to an enemy
  tryHit(hit, damage = 1) {
    let obj = hit.object;
    while (obj && !obj.userData.enemy) obj = obj.parent;
    const enemy = obj && obj.userData.enemy;
    if (!enemy || enemy.dead) return false;
    // headshots: the head sits above the shoulders, so the hit height relative
    // to the enemy's feet is enough until the model gets a real head mesh
    const headshot = hit.point.y > enemy.pos.y + 1.42;
    const killed = enemy.damage(damage, hit.point, headshot);
    if (killed) {
      audio.impact();
    } else {
      audio.impact();
    }
    return true;
  }

  update(dt, player) {
    this.updateTracers(dt);
    if (this.started) {
      this.spawnTimer -= dt;
      this.ambientTimer -= dt;
    }
    if (this.ambientOn && this.started && this.aliveCount < this.maxAlive) {
      if (this.spawnTimer <= 0) {
        this.spawn(player);
        this.spawnTimer = this.killDelay();
        this.ambientTimer = this.ambientDelay();
      } else if (this.ambientTimer <= 0) {
        this.spawn(player);
        this.ambientTimer = this.ambientDelay();
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      const finished = e.update(dt, player);
      // positional footsteps, so you can hear where they are coming from
      if (!e.dead && player) {
        e.stepAcc = (e.stepAcc || 0) + dt;
        if (e.stepAcc > 0.54) {
          e.stepAcc = 0;
          const s = this.world.surfaceAt ? this.world.surfaceAt(e.pos.x, e.pos.z) : 'grass';
          audio.stepAt(e.pos.x, e.pos.z, s, player.pos);
        }
      }
      if (finished) {
        this.targets = this.targets.filter((m) => !e.meshes.includes(m));
        e.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  state() {
    return {
      alive: this.aliveCount,
      total: this.list.length,
      kills: this.kills,
      positions: this.list.filter((e) => !e.dead).map((e) => [e.pos.x, e.pos.y, e.pos.z]),
      health: this.list.filter((e) => !e.dead).map((e) => e.health),
      aiming: this.list.filter((e) => !e.dead && e.aiming).length,
      combat: this.combatOn,
    };
  }

  reset() {
    this.combatOn = false;
    for (const t of this.tracers) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); }
    this.tracers = [];
    for (const e of this.list) e.dispose();
    this.list = [];
    this.targets = [];
    this.kills = 0;
    this.started = false;
    this.spawnTimer = 4.2;
    this.ambientTimer = 17;
  }
}
