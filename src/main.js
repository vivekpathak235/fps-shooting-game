import * as THREE from 'three';
import { createWorld } from './world.js';
import { Player } from './player.js';
import { Pistol, MAG_SIZE, RESERVE } from './weapon.js';
import { Input } from './input.js';
import { Enemies } from './enemies.js';
import { audio } from './audio.js';

const canvas = document.getElementById('game');
const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('start');
const loadFill = document.getElementById('loadfill');
const errBox = document.getElementById('err');
const ammoEl = document.getElementById('ammo');
const ammoMagEl = document.getElementById('ammoMag');
const ammoResEl = document.getElementById('ammoRes');
const fpsEl = document.getElementById('fps');
const reloadEl = document.getElementById('reload');
const hintEl = document.getElementById('hint');
const crosshair = document.getElementById('crosshair');
const hitmark = document.getElementById('hitmark');

const errors = [];
window.addEventListener('error', (e) => {
  errors.push(String(e.message));
  if (errBox) errBox.textContent = errors.slice(-4).join('\n');
});
window.addEventListener('unhandledrejection', (e) => {
  errors.push(String(e.reason));
  if (errBox) errBox.textContent = errors.slice(-4).join('\n');
});

const isMobile =
  (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  'ontouchstart' in window ||
  new URLSearchParams(location.search).has('touch');

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !isMobile,
  powerPreference: 'high-performance',
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.autoClear = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.06, 420);
camera.rotation.order = 'YXZ';

const input = new Input(canvas);
if (input.isTouch) document.body.classList.add('touch');

let world;
let player;
let pistol;
let enemies;
let running = false;
let ready = false;

let fpsAccum = 0;
let fpsFrames = 0;
let fpsValue = 0;
let hudTimer = 0;
let hitmarkT = 0;
let spreadPx = 5;

function updateAmmo(mag) {
  ammoMagEl.textContent = String(mag);
  ammoResEl.textContent = '∞';
  ammoEl.classList.toggle('low', mag <= 3);
}

function setReloading(on) {
  reloadEl.classList.toggle('on', on);
}

function onHit(hit) {
  hitmarkT = 0.09;
  hitmark.classList.add('on');
  crosshair.classList.add('hit');
  return enemies && enemies.tryHit(hit) ? 'enemy' : undefined;
}

async function main() {
  world = await createWorld(renderer, scene, (p) => {
    loadFill.style.width = `${Math.round(p * 100)}%`;
  });

  player = new Player(camera, world, input);
  enemies = new Enemies(world, scene, { maxAlive: isMobile ? 5 : 8 });
  pistol = new Pistol(world, input, {
    onAmmo: updateAmmo,
    onReload: setReloading,
    onHit,
    getTargets: () => world.targets.concat(enemies.targets),
  });
  pistol.setEnvironment(scene.environment);
  pistol.setAspect(window.innerWidth / window.innerHeight);

  // quality trim for phones
  if (isMobile) {
    world.sun.shadow.mapSize.set(1024, 1024);
    world.sun.shadow.map?.dispose();
    world.sun.shadow.map = null;
  }

  updateAmmo(MAG_SIZE, RESERVE);
  ready = true;
  startBtn.disabled = false;
  startBtn.textContent = input.isTouch ? 'Tap to play' : 'Click to play';

  requestAnimationFrame(loop);

  // expose a small debug surface for automated checks
  window.__fps = {
    get ready() {
      return ready;
    },
    state() {
      return {
        pos: player.pos.toArray(),
        camPos: camera.position.toArray(),
        yaw: player.yaw,
        pitch: player.pitch,
        onGround: player.onGround,
        speed: player.horizontalSpeed,
        mag: pistol.state.mag,
        reserve: pistol.state.reserve,
        reloading: pistol.state.reloading,
        shots: pistol.shots,
        hits: pistol.hits,
        fps: fpsValue,
        colliders: world.colliders.length,
        targets: world.targets.length,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        enemies: enemies ? enemies.state() : null,
        errors: errors.slice(),
      };
    },
    setPos(x, z, y) {
      player.teleport(x, z, y);
    },
    look(yaw, pitch) {
      player.lookAt(yaw, pitch);
    },
    key(code, down) {
      if (down) input.keys.add(code);
      else input.keys.delete(code);
      if (code === 'Space' && down) input.jumpQueued = true;
      if (code === 'KeyR' && down) input.reloadQueued = true;
    },
    fire() {
      input.firing = true;
    },
    stopFire() {
      input.firing = false;
    },
    reload() {
      pistol.startReload();
    },
    simulate(seconds, step = 1 / 60) {
      const n = Math.max(1, Math.round(seconds / step));
      for (let i = 0; i < n; i++) {
        if (player) player.update(step);
        if (pistol) pistol.update(step, player);
        if (enemies) enemies.update(step, player);
      }
      return {
        shots: pistol ? pistol.shots : 0,
        mag: pistol ? pistol.state.mag : 0,
        pos: player ? player.pos.toArray() : null,
        yaw: player ? player.yaw : 0,
        pitch: player ? player.pitch : 0,
        firing: input.firing,
        firePointer: input._firePointer,
        lookPointer: input._lookPointer,
      };
    },
    advance(seconds, step = 1 / 60) {
      const n = Math.max(1, Math.round(seconds / step));
      for (let i = 0; i < n; i++) {
        if (player) player.update(step);
        if (pistol) pistol.update(step, player);
        if (enemies) enemies.update(step, player);
      }
      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(pistol.scene, pistol.camera);
      updateHud(step);
    },
    renderOnce() {
      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(pistol.scene, pistol.camera);
    },
    THREE,
    get scene() {
      return scene;
    },
    get camera() {
      return camera;
    },
    get player() {
      return player;
    },
    get pistol() {
      return pistol;
    },
    get renderer() {
      return renderer;
    },
    get world() {
      return world;
    },
    get enemies() {
      return enemies;
    },
    get input() {
      return input;
    },
    setSensitivity(v) {
      return input.setSensitivity(v);
    },
    getSensitivity() {
      return input.getSensitivity();
    },
  };
}

function updateHud(dt) {
  if (pistol) {
    const movingSpread = Math.min(1, player.horizontalSpeed / player.walkSpeed);
    const target = 5 + movingSpread * 7 + Math.min(1, pistol.recoil) * 7 + (player.onGround ? 0 : 6);
    spreadPx += (target - spreadPx) * Math.min(1, dt * 14);
    crosshair.style.setProperty('--spread', `${spreadPx.toFixed(1)}px`);
  }
  if (hitmarkT > 0) {
    hitmarkT -= dt;
    if (hitmarkT <= 0) {
      hitmark.classList.remove('on');
      crosshair.classList.remove('hit');
    }
  }
  hudTimer += dt;
  if (hudTimer > 0.35) {
    hudTimer = 0;
    fpsValue = Math.round(fpsAccum / Math.max(1, fpsFrames));
    fpsEl.textContent = `${fpsValue} FPS`;
    fpsAccum = 0;
    fpsFrames = 0;
  }
}

let lastTime = performance.now();
function loop(now) {
  const raw = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(0.05, Math.max(0.0001, raw));
  fpsAccum += 1 / Math.max(0.0001, raw);
  fpsFrames++;

  if (running && player) {
    player.update(dt);
    pistol.update(dt, player);
    enemies.update(dt, player);
    world.update(dt, player.pos);
  }
  updateHud(dt);

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(pistol.scene, pistol.camera);
  requestAnimationFrame(loop);
}

function start() {
  audio.init();
  overlay.classList.add('hide');
  running = true;
  if (enemies && !enemies.started) enemies.start(player);
  if (!input.isTouch) input.lock();
  setTimeout(() => hintEl.classList.add('hide'), 7000);
}

startBtn.addEventListener('click', (e) => {
  e.preventDefault();
  start();
});

canvas.addEventListener('click', () => {
  if (!running) start();
});

input.onLockChange = (locked) => {
  if (!locked && !input.isTouch) {
    running = false;
    overlay.classList.remove('hide');
    startBtn.textContent = 'Click to resume';
  }
};

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2));
  renderer.setSize(w, h, false);
  if (pistol) pistol.setAspect(w / h);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) running = false;
});

main().catch((e) => {
  errors.push(String(e && e.stack ? e.stack : e));
  if (errBox) errBox.textContent = String(e && e.message ? e.message : e);
  console.error(e);
});
