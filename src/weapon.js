import * as THREE from 'three';
import { clamp, damp, lerp } from './utils.js';
import { audio } from './audio.js';

// ---------------------------------------------------------------------------
// shared art
// ---------------------------------------------------------------------------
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

function gripTexture(base, speck) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? speck : 'rgba(0,0,0,0.5)';
    ctx.fillRect(Math.random() * 64, Math.random() * 64, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 3);
  return t;
}

function makeMats(surfaces = {}, plasticMaps = {}) {
  const tile = (t, r) => {
    if (!t) return null;
    const c = t.clone();
    c.needsUpdate = true;
    c.repeat.set(r, r);
    c.channel = 0;
    return c;
  };
  const metalMap = tile(surfaces.metal && surfaces.metal.map, 3);
  const metalNor = tile(surfaces.metal && surfaces.metal.normal, 3);
  const metalArm = tile(surfaces.metal && surfaces.metal.arm, 3);
  const woodMap = tile(surfaces.wood && surfaces.wood.map, 2);
  const woodNor = tile(surfaces.wood && surfaces.wood.normal, 2);
  const woodArm = tile(surfaces.wood && surfaces.wood.arm, 2);
  const plasticNor = tile(plasticMaps.normal, 5);
  const plasticRough = tile(plasticMaps.rough, 5);

  const pbr = (map, nor, arm, extra = {}) =>
    new THREE.MeshStandardMaterial({
      map,
      normalMap: nor,
      aoMap: arm,
      roughnessMap: arm,
      metalnessMap: arm,
      metalness: 1,
      roughness: 1,
      envMapIntensity: 1.1,
      ...extra,
    });

  const polymer = new THREE.MeshStandardMaterial({
    color: 0x2b2e34,
    roughnessMap: plasticRough,
    normalMap: plasticNor,
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.55,
  });
  polymer.normalScale.set(0.5, 0.5);

  const grip = new THREE.MeshStandardMaterial({
    map: gripTexture('#191a1e', '#2c2f35'),
    roughnessMap: plasticRough,
    normalMap: plasticNor,
    roughness: 1,
    metalness: 0.05,
  });
  grip.normalScale.set(0.6, 0.6);

  return {
    steel: pbr(metalMap, metalNor, metalArm, { color: 0xb4bac2 }),
    steelDark: pbr(metalMap, metalNor, metalArm, { color: 0x787e86 }),
    polymer,
    accent: pbr(metalMap, metalNor, metalArm, { color: 0xd8dde3 }),
    wood: pbr(woodMap, woodNor, woodArm, { color: 0xdcb590 }),
    woodDark: pbr(woodMap, woodNor, woodArm, { color: 0x9c7a58 }),
    glove: new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.96 }),
    sleeve: new THREE.MeshStandardMaterial({ color: 0x3a4038, roughness: 0.96 }),
    grip,
  };
}


// A small red-dot optic: a thin dark ring on a slim riser. No lights, no render
// targets - the glowing dot itself is drawn in screen space by the HUD, so it
// stays a constant few pixels wide and never shrinks with distance.
function buildOptic(M, y, z, size = 1) {
  const g = new THREE.Group();
  g.userData.optic = true;
  // A compact red dot, built the way one looks from behind: a front aperture
  // with a real hole in it, a short tube body running back toward the eye, and
  // two risers bolting it to the rail. The aperture is a flat annulus rather
  // than a torus, so no surface can ever fill the window, and the dot itself is
  // drawn in screen space by the HUD at dead centre.
  const R = 0.0075 * size;          // window radius: about a fifth of the frame at ADS
  const hole = 0.0061 * size;       // true aperture
  const wall = 0.0016 * size;       // tube wall thickness
  const tubeLen = 0.045 * size;     // housing length, back toward the eye
  const matte = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.92, metalness: 0.15 });
  const edge = new THREE.MeshBasicMaterial({ color: 0x0b0d10, side: THREE.DoubleSide });
  // tube body, open at both ends so the aperture stays a hole
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(R + wall, R + wall, tubeLen, 22, 1, true),
    matte
  );
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, y, z + tubeLen / 2);
  g.add(tube);
  // front aperture ring, matte black with a dark inner edge
  const ring = new THREE.Mesh(new THREE.RingGeometry(hole, R + wall, 30, 1), edge);
  ring.position.set(0, y, z + 0.0006);
  ring.userData.reticle = true;
  g.add(ring);
  const bezel = new THREE.Mesh(new THREE.RingGeometry(R + wall, R + wall * 2.1, 30, 1), matte);
  bezel.position.set(0, y, z + 0.0012);
  g.add(bezel);
  // rail clamp plus two risers, front and back, so the sight is bolted down
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.021 * size, 0.007, 0.052 * size), M.steelDark);
  clamp.position.set(0, 0.058, z + 0.02);
  clamp.castShadow = true;
  g.add(clamp);
  const riserH = Math.max(0.008, y - R - wall - 0.0615);
  for (const rz of [z - 0.004, z + tubeLen - 0.006]) {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.013 * size, riserH, 0.013 * size), M.steelDark);
    riser.position.set(0, 0.0615 + riserH / 2, rz);
    riser.castShadow = true;
    g.add(riser);
  }
  g.traverse((o) => { if (o.isMesh) o.userData.optic = true; });
  return { group: g, ring, y, z, radius: R };
}

const OPTIC_Y = 0.096; // height of the red-dot centre above the bore: a normal mount, not a riser

const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CYL = (r1, r2, h, seg = 12) => new THREE.CylinderGeometry(r1, r2, h, seg);

function add(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------------------
// pistol
// ---------------------------------------------------------------------------
function buildPistol(M) {
  const group = new THREE.Group();
  const slide = new THREE.Group();
  group.add(slide);

  add(slide, B(0.03, 0.032, 0.186), M.steel, 0, 0.014, -0.048);
  add(slide, B(0.024, 0.006, 0.18), M.steel, 0, 0.032, -0.048);
  add(slide, B(0.026, 0.026, 0.012), M.steel, 0, 0.012, -0.145, 0.35);
  add(slide, B(0.006, 0.015, 0.042), M.steelDark, 0.014, 0.019, -0.022);
  for (let i = 0; i < 7; i++) add(slide, B(0.032, 0.022, 0.0035), M.steelDark, 0, 0.014, 0.044 - i * 0.0092);
  add(slide, B(0.007, 0.011, 0.009), M.steelDark, -0.011, 0.039, 0.036);
  add(slide, B(0.007, 0.011, 0.009), M.steelDark, 0.011, 0.039, 0.036);
  add(slide, B(0.004, 0.009, 0.006), M.accent, 0, 0.04, -0.132);
  add(slide, CYL(0.011, 0.011, 0.016, 14), M.accent, 0, 0.014, -0.152, Math.PI / 2);
  add(slide, CYL(0.0065, 0.0065, 0.006, 12), M.steelDark, 0, 0.014, -0.161, Math.PI / 2);

  add(group, B(0.027, 0.02, 0.125), M.steelDark, 0, -0.008, -0.04);
  add(group, B(0.024, 0.014, 0.072), M.steelDark, 0, -0.016, -0.1);
  add(group, B(0.018, 0.004, 0.05), M.steelDark, 0, -0.045, -0.043);
  add(group, B(0.018, 0.028, 0.004), M.steelDark, 0, -0.032, -0.066);
  const trigger = add(group, B(0.006, 0.021, 0.007), M.accent, 0, -0.028, -0.026, 0.22);
  add(group, B(0.024, 0.011, 0.032), M.steelDark, 0, 0.002, 0.046, 0.12);
  add(group, B(0.009, 0.015, 0.008), M.steelDark, 0, 0.02, 0.054, -0.25);

  const grip = new THREE.Group();
  grip.position.set(0, -0.026, 0.028);
  grip.rotation.x = 0.24;
  group.add(grip);
  add(grip, B(0.028, 0.098, 0.042), M.grip, 0, -0.049, 0);
  const mag = new THREE.Group();
  mag.position.set(0, -0.1, 0);
  grip.add(mag);
  add(mag, B(0.025, 0.075, 0.034), M.steelDark, 0, 0, 0);
  add(mag, B(0.031, 0.008, 0.042), M.accent, 0, -0.04, 0);

  const handR = new THREE.Group();
  handR.position.set(0.004, -0.05, 0.042);
  handR.rotation.set(0.28, 0.06, 0);
  group.add(handR);
  add(handR, B(0.044, 0.062, 0.05), M.glove, 0.005, -0.014, 0.004);
  for (let i = 0; i < 3; i++) add(handR, B(0.046, 0.016, 0.02), M.glove, -0.002, 0.024 - i * 0.019, -0.026);
  add(handR, new THREE.CylinderGeometry(0.028, 0.038, 0.22, 10), M.sleeve, 0.03, -0.085, 0.12, 1.2, 0.18, 0.12);

  const handL = new THREE.Group();
  handL.position.set(-0.026, -0.062, 0.012);
  handL.rotation.set(0.34, 0.34, 0.24);
  group.add(handL);
  add(handL, B(0.048, 0.058, 0.05), M.glove, 0, 0, 0);
  add(handL, new THREE.CylinderGeometry(0.026, 0.034, 0.2, 10), M.sleeve, -0.075, -0.095, 0.08, 1.3, -0.35, -0.2);

  return {
    group,
    slide,
    mag,
    magRest: mag.position.clone(),
    trigger,
    muzzle: new THREE.Vector3(0, 0.014, -0.163),
    ejectPort: new THREE.Vector3(0.016, 0.026, -0.03),
    basePos: new THREE.Vector3(0.15, -0.112, -0.42),
    baseRot: new THREE.Euler(0.015, -0.055, 0.012),
    adsPos: new THREE.Vector3(0.0, -0.056, -0.4),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    sights: { rearY: 0.0445, rearZ: 0.036, frontY: 0.04, frontZ: -0.132 },
    adsEye: 0.42,
    adsScale: 0.85,
    scale: 0.92,
  };
}

// ---------------------------------------------------------------------------
// AK-47
// ---------------------------------------------------------------------------
function buildAK47(M) {
  const group = new THREE.Group();
  const bolt = new THREE.Group();
  group.add(bolt);

  // receiver
  add(group, B(0.052, 0.075, 0.26), M.steelDark, 0, 0.005, -0.04);
  add(group, B(0.056, 0.022, 0.2), M.steelDark, 0, 0.045, -0.05); // dust cover
  add(group, B(0.012, 0.01, 0.09), M.steel, 0.03, 0.02, -0.02); // charging handle track
  add(bolt, B(0.014, 0.014, 0.035), M.accent, 0.032, 0.03, -0.02); // charging handle

  // handguard + gas tube (wood)
  add(group, B(0.056, 0.055, 0.16), M.wood, 0, 0.03, -0.22);
  add(group, B(0.03, 0.02, 0.17), M.steelDark, 0, 0.046, -0.21); // gas tube, level with the handguard
  add(group, B(0.04, 0.05, 0.05), M.steelDark, 0, 0.03, -0.31); // gas block
  add(group, CYL(0.011, 0.011, 0.3, 12), M.steel, 0, 0.038, -0.31, Math.PI / 2);
  add(group, CYL(0.016, 0.014, 0.05, 12), M.steelDark, 0, 0.038, -0.46, Math.PI / 2); // muzzle brake
  // front sight
  add(group, B(0.026, 0.014, 0.026), M.steelDark, 0, 0.048, -0.4);
  add(group, B(0.005, 0.008, 0.005), M.accent, 0, 0.056, -0.4);

  // rear sight block, at the back of the receiver where a shooter's eye sits
  add(group, B(0.03, 0.012, 0.05), M.steelDark, 0, 0.048, 0.06);
  add(group, B(0.02, 0.008, 0.008), M.accent, 0, 0.054, 0.07);

  // curved magazine (three angled blocks)
  const mag = new THREE.Group();
  mag.position.set(0, -0.04, -0.02);
  group.add(mag);
  add(mag, B(0.042, 0.09, 0.062), M.steelDark, 0, -0.045, 0.005, 0.1);
  add(mag, B(0.04, 0.08, 0.058), M.steelDark, 0, -0.115, 0.03, 0.26);
  add(mag, B(0.038, 0.06, 0.052), M.steelDark, 0, -0.165, 0.072, 0.42);

  // pistol grip (wood) + trigger
  const grip = new THREE.Group();
  grip.position.set(0, -0.045, 0.09);
  grip.rotation.x = 0.3;
  group.add(grip);
  add(grip, B(0.038, 0.11, 0.05), M.woodDark, 0, -0.05, 0);
  add(group, B(0.02, 0.004, 0.05), M.steelDark, 0, -0.04, 0.02);
  const trigger = add(group, B(0.008, 0.022, 0.008), M.accent, 0, -0.03, 0.02, 0.2);

  // stock (wood) - its own group so it can slide out of the sight picture when aiming
  const stock = new THREE.Group();
  stock.userData.stock = true;
  group.add(stock);
  add(stock, B(0.046, 0.07, 0.24), M.wood, 0, 0.0, 0.21);
  add(stock, B(0.05, 0.09, 0.03), M.woodDark, 0, -0.005, 0.33);

  // hands (own group so they can leave the ADS frame)
  const hands = new THREE.Group();
  hands.userData.hands = true;
  group.add(hands);
  const handR = new THREE.Group();
  handR.position.set(0.005, -0.055, 0.1);
  handR.rotation.set(0.3, 0.05, 0);
  hands.add(handR);
  add(handR, B(0.05, 0.07, 0.06), M.glove, 0.004, -0.008, 0);
  add(handR, new THREE.CylinderGeometry(0.03, 0.042, 0.24, 10), M.sleeve, 0.035, -0.09, 0.12, 1.2, 0.2, 0.12);

  const handL = new THREE.Group();
  handL.position.set(-0.012, -0.03, -0.2);
  handL.rotation.set(0.25, 0.2, 0.35);
  hands.add(handL);
  add(handL, B(0.055, 0.06, 0.075), M.glove, 0, 0, 0);
  add(handL, new THREE.CylinderGeometry(0.03, 0.038, 0.24, 10), M.sleeve, -0.09, -0.075, 0.06, 1.35, -0.5, -0.35);

  const optic = buildOptic(M, OPTIC_Y, 0.03, 1.1);
  group.add(optic.group);

  return {
    group,
    stock,
    optic: optic.group,
    reticle: optic.ring,
    slide: bolt,
    mag,
    magRest: mag.position.clone(),
    trigger,
    muzzle: new THREE.Vector3(0, 0.038, -0.485),
    ejectPort: new THREE.Vector3(0.034, 0.034, -0.03),
    basePos: new THREE.Vector3(0.16, -0.15, -0.5),
    baseRot: new THREE.Euler(0.012, -0.05, 0.01),
    adsPos: new THREE.Vector3(0.0, -0.079, -0.4),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    sights: { rearY: OPTIC_Y, rearZ: 0.03, frontY: OPTIC_Y, frontZ: -0.22 },
    adsEye: 0.6,
    adsDistance: 0.5,
    adsScale: 0.85,
    scale: 1,
  };
}

// ---------------------------------------------------------------------------
// M416
// ---------------------------------------------------------------------------
function buildM416(M) {
  const group = new THREE.Group();
  const bolt = new THREE.Group();
  group.add(bolt);

  // upper + lower receiver
  add(group, B(0.05, 0.062, 0.3), M.polymer, 0, 0.02, -0.05);
  add(group, B(0.052, 0.02, 0.16), M.steelDark, 0, 0.052, -0.02); // top rail
  for (let i = 0; i < 6; i++) add(group, B(0.03, 0.006, 0.012), M.steelDark, 0, 0.062, -0.1 + i * 0.028);
  add(bolt, B(0.012, 0.012, 0.03), M.accent, -0.028, 0.036, 0.04); // charging handle
  add(group, B(0.012, 0.02, 0.05), M.steelDark, 0.026, 0.03, -0.03); // ejection port

  // handguard with rails
  add(group, B(0.054, 0.054, 0.2), M.polymer, 0, 0.02, -0.26);
  for (let i = 0; i < 5; i++) add(group, B(0.058, 0.008, 0.012), M.steelDark, 0, 0.05, -0.19 - i * 0.035);
  add(group, CYL(0.0095, 0.0095, 0.16, 12), M.steel, 0, 0.022, -0.4, Math.PI / 2);
  add(group, CYL(0.014, 0.014, 0.05, 12), M.steelDark, 0, 0.022, -0.47, Math.PI / 2); // muzzle device

  // sights
  add(group, B(0.024, 0.014, 0.03), M.steelDark, 0, 0.05, 0.06);
  add(group, B(0.006, 0.008, 0.006), M.accent, 0, 0.058, 0.06);
  add(group, B(0.03, 0.016, 0.03), M.steelDark, 0, 0.05, -0.36);
  add(group, B(0.004, 0.008, 0.004), M.accent, 0, 0.058, -0.36);

  // magazine (straight, slight forward rake)
  const mag = new THREE.Group();
  mag.position.set(0, -0.02, -0.02);
  mag.rotation.x = 0.12;
  group.add(mag);
  add(mag, B(0.042, 0.17, 0.07), M.polymer, 0, -0.085, 0);
  add(mag, B(0.044, 0.012, 0.072), M.steelDark, 0, -0.172, 0);

  // grip + trigger guard
  const grip = new THREE.Group();
  grip.position.set(0, -0.03, 0.075);
  grip.rotation.x = 0.32;
  group.add(grip);
  add(grip, B(0.036, 0.1, 0.048), M.grip, 0, -0.05, 0);
  add(group, B(0.02, 0.005, 0.06), M.steelDark, 0, -0.04, 0.005);
  const trigger = add(group, B(0.007, 0.02, 0.007), M.accent, 0, -0.028, 0.005, 0.2);

  // buffer tube + stock, grouped so it slides out of the sight picture when aiming
  const stock = new THREE.Group();
  stock.userData.stock = true;
  group.add(stock);
  add(stock, CYL(0.018, 0.018, 0.16, 10), M.steelDark, 0, 0.012, 0.19, Math.PI / 2);
  add(stock, B(0.048, 0.075, 0.16), M.polymer, 0, 0.005, 0.3);
  add(stock, B(0.052, 0.09, 0.02), M.polymer, 0, 0.0, 0.38);

  // hands (own group so they can leave the ADS frame)
  const hands = new THREE.Group();
  hands.userData.hands = true;
  group.add(hands);
  const handR = new THREE.Group();
  handR.position.set(0.005, -0.05, 0.08);
  handR.rotation.set(0.3, 0.05, 0);
  hands.add(handR);
  add(handR, B(0.048, 0.068, 0.058), M.glove, 0.004, -0.008, 0);
  add(handR, new THREE.CylinderGeometry(0.029, 0.04, 0.23, 10), M.sleeve, 0.034, -0.088, 0.12, 1.2, 0.2, 0.12);

  const handL = new THREE.Group();
  handL.position.set(-0.01, -0.028, -0.24);
  handL.rotation.set(0.22, 0.18, 0.3);
  hands.add(handL);
  add(handL, B(0.052, 0.058, 0.07), M.glove, 0, 0, 0);
  add(handL, new THREE.CylinderGeometry(0.029, 0.037, 0.23, 10), M.sleeve, -0.085, -0.072, 0.06, 1.35, -0.5, -0.35);

  const optic = buildOptic(M, OPTIC_Y, 0.03, 1.1);
  group.add(optic.group);

  return {
    group,
    stock,
    optic: optic.group,
    reticle: optic.ring,
    slide: bolt,
    mag,
    magRest: mag.position.clone(),
    trigger,
    muzzle: new THREE.Vector3(0, 0.022, -0.495),
    ejectPort: new THREE.Vector3(0.028, 0.03, -0.03),
    basePos: new THREE.Vector3(0.155, -0.145, -0.48),
    baseRot: new THREE.Euler(0.012, -0.05, 0.01),
    adsPos: new THREE.Vector3(0.0, -0.109, -0.44),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    sights: { rearY: OPTIC_Y, rearZ: 0.03, frontY: OPTIC_Y, frontZ: -0.22 },
    adsEye: 0.62,
    adsDistance: 0.5,
    adsScale: 0.85,
    scale: 1,
  };
}

// ---------------------------------------------------------------------------
// weapon definitions
// ---------------------------------------------------------------------------
export const WEAPON_ORDER = ['ak47', 'm416', 'pistol'];

export const WEAPONS = {
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    magSize: 30,
    interval: 0.1, // 600 rpm
    reloadTime: 2.45,
    damage: 2,
    recoilKick: 1.0,
    pitchKick: 0.038,
    yawKick: 0.012,
    // per-shot horizontal drift, scaled by yawKick: the AK walks left and right
    yawPattern: [1, 0.55, -0.35, 1.15, 0.6, -0.5, 0.95, 0.15, 0.7, -0.45, 1.05, 0.35],
    recover: 0.26, // share of the climb the gun settles back once you stop firing
    recoilDamp: 7,
    spread: 0.0058,
    adsSpread: 0.0016,
    adsRecoil: 0.72,
    adsFov: 46,
    flashScale: 1.45,
    sound: 'ak',
    build: buildAK47,
  },
  m416: {
    id: 'm416',
    name: 'M416',
    magSize: 30,
    interval: 0.082, // ~730 rpm
    reloadTime: 2.05,
    damage: 1.5,
    recoilKick: 0.6,
    pitchKick: 0.019,
    yawKick: 0.0045,
    yawPattern: [0.8, -0.5, 0.9, -0.7, 0.6, -0.8, 0.75, -0.45, 0.85, -0.6],
    recover: 0.4,
    recoilDamp: 12,
    spread: 0.0034,
    adsSpread: 0.001,
    adsRecoil: 0.7,
    adsFov: 44,
    flashScale: 1.1,
    sound: 'm416',
    build: buildM416,
  },
  pistol: {
    id: 'pistol',
    name: 'PISTOL',
    magSize: 12,
    interval: 0.13,
    reloadTime: 1.95,
    damage: 1,
    recoilKick: 0.85,
    pitchKick: 0.024,
    yawKick: 0.005,
    yawPattern: [1, -0.8, 0.9, -1.1, 0.7, -0.9],
    recover: 0.45,
    recoilDamp: 9,
    spread: 0.0022,
    adsSpread: 0.0008,
    adsRecoil: 0.8,
    adsFov: 54,
    flashScale: 0.9,
    sound: 'pistol',
    build: buildPistol,
  },
};

class Gun {
  constructor(system, config) {
    this.system = system;
    this.config = config;
    this.model = config.build(system.mats);
    this.model.group.scale.setScalar(this.model.scale || 1);
    this.model.group.position.copy(this.model.basePos);
    this.model.group.rotation.copy(this.model.baseRot);
    this.model.group.visible = false;
    system.scene.add(this.model.group);

    this.state = { mag: config.magSize, reserve: config.reserve ?? 150, reloading: false, reloadT: 0 };
    this.cooldown = 0;
    this.recoil = 0;
    this.flashT = 0;
    this.autoReloadT = 0;
    this.bobPhase = 0;
    this.xScale = 1;
    this.zOffset = 0;
    this.yOffset = 0;
    this.xOffset = 0;
    this.scaleMul = 1;

    // muzzle flash for this weapon
    const flashMat = new THREE.MeshBasicMaterial({
      map: system.flashTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95,
    });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), flashMat);
    this.flash.position.copy(this.model.muzzle);
    this.flash.visible = false;
    this.model.group.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffcf7a, 0, 3.2, 2);
    this.flashLight.position.copy(this.model.muzzle);
    this.model.group.add(this.flashLight);
  }

  get visible() {
    return this.model.group.visible;
  }

  setVisible(v) {
    this.model.group.visible = v;
    if (!v) {
      this.flash.visible = false;
      this.flashLight.intensity = 0;
      this.state.reloading = false;
      this.recoil = 0;
    }
  }

  startReload() {
    if (this.state.reloading) return false;
    if (this.state.mag >= this.config.magSize) return false;
    if (this.state.reserve <= 0) return false;
    this.state.reloading = true;
    this.state.reloadT = 0;
    this.magOut = false;
    this.magIn = false;
    this.racked = false;
    audio.magOut(this.config.sound);
    if (this.system.hooks.onReload) this.system.hooks.onReload(true);
    return true;
  }

  finishReload() {
    // a real reserve: the reload only refills what is left in the pouches
    const need = this.config.magSize - this.state.mag;
    const take = Math.max(0, Math.min(need, this.state.reserve));
    this.state.mag += take;
    this.state.reserve -= take;
    this.state.reloading = false;
    this.system.emitAmmo();
    if (this.system.hooks.onReload) this.system.hooks.onReload(false);
  }

  fire(camera, player) {
    if (this.state.reloading) return false;
    if (this.cooldown > 0) return false;
    if (this.state.mag <= 0) {
      this.cooldown = 0.3;
      audio.empty();
      this.autoReloadT = 0.25;
      return false;
    }
    this.cooldown = this.config.interval;
    this.state.mag--;
    this.system.shots++;
    this.system.emitAmmo();

    const ads = this.system.adsT; // 0 = hip fire, 1 = fully aimed
    const cfg = this.config;

    // feel: visual kick, camera kick, flash, sound
    this.recoil = Math.min(1.6, this.recoil + cfg.recoilKick);
    this.flashT = 0.055;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    const sc = cfg.flashScale * (0.85 + Math.random() * 0.4) * (1 - 0.6 * ads);
    this.flash.scale.set(sc, sc, sc);
    this.flashLight.intensity = 3.4 * cfg.flashScale;
    audio.shot(cfg.sound);
    this.system.ejectCasing(this);

    if (player) {
      // separate vertical climb and horizontal walk, both scaled down while aiming
      const pattern = cfg.yawPattern;
      const side = pattern[this.system.shots % pattern.length] || 1;
      const recoilMul = 1 - (1 - cfg.adsRecoil) * ads;
      const pitchKick = cfg.pitchKick * recoilMul * (0.92 + Math.random() * 0.16);
      const yawKick = cfg.yawKick * recoilMul * side * (0.8 + Math.random() * 0.4);
      player.addRecoil(pitchKick, yawKick, pitchKick * cfg.recover);
    }

    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3(0, 0, -1);
    if (player && player.aimPos && player.aimQuat) {
      // shake is visual only: the bullet leaves along the true aim
      origin.copy(player.aimPos);
      dir.applyQuaternion(player.aimQuat);
    } else {
      camera.getWorldPosition(origin);
      dir.applyQuaternion(camera.quaternion);
    }
    const spread = cfg.spread + (cfg.adsSpread - cfg.spread) * ads;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();
    this.system.raycaster.set(origin, dir);
    const hits = this.system.raycaster.intersectObjects(this.system.getTargets(), true);
    if (hits.length) {
      const hit = hits[0];
      this.system.hits++;
      const result = this.system.hooks.onHit ? this.system.hooks.onHit(hit, cfg.damage) : undefined;
      if (result !== 'enemy') {
        this.system.spawnImpact(hit.point, hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0), hit.object);
        audio.impact();
      }
    }
    return true;
  }

  update(dt, player, active) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    if (this.state.reloading) {
      this.state.reloadT += dt;
      const t = this.state.reloadT / this.config.reloadTime;
      if (!this.magOut && t > 0.12) {
        this.magOut = true;
        audio.magOut(this.config.sound);
      }
      if (!this.magIn && t > 0.55) {
        this.magIn = true;
        audio.magIn(this.config.sound);
      }
      if (!this.racked && t > 0.78) {
        this.racked = true;
        audio.slide(this.config.sound);
      }
      if (t >= 1) this.finishReload();
    } else if (this.autoReloadT > 0) {
      this.autoReloadT -= dt;
      if (this.autoReloadT <= 0) this.startReload();
    }

    if (!active) return;

    if (this.system.input.firing && player) this.fire(player.camera, player);

    this.recoil = damp(this.recoil, 0, this.config.recoilDamp, dt);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      } else {
        this.flashLight.intensity = 3.4 * this.config.flashScale * (this.flashT / 0.055);
      }
    }
  }

  // Where the model has to sit so the eye looks straight down the sight line.
  // The eye sits on the line through the rear notch and the front post, so both
  // project onto the screen centre whatever the ADS scale is.
  adsAnchor() {
    const m = this.model;
    const s = this.adsScale();
    const sg = m.sights;
    const ze = this.adsEye();
    if (!sg || !ze) return { x: 0, y: m.adsPos.y, z: m.adsPos.z };
    const slope = (sg.rearY - sg.frontY) / (sg.rearZ - sg.frontZ || 1);
    // use the scale the model is actually drawn at, portrait framing included
    const sEff = (m.scale || 1) * this.scaleMul * s;
    // eye distance is fixed in metres so the ring keeps its size on any aspect
    const dist = m.adsDistance || ze * sEff;
    const zeModel = dist / Math.max(1e-3, sEff);
    const ye = sg.rearY + slope * (zeModel - sg.rearZ);
    return { x: 0, y: -ye * sEff, z: -dist };
  }

  adsScale() {
    return this.model.adsScale || 1;
  }

  adsEye() {
    return this.model.adsEye || 0.6;
  }

  // pose for this frame: sway, bob, recoil, reload and the aim-down-sights blend
  applyPose(dt, player, equipT, lookVel) {
    const m = this.model;
    const ads = this.system.adsT;
    const hip = 1 - ads;
    const moving = player && player.horizontalSpeed > 0.6 && player.onGround;
    if (moving) this.bobPhase += dt * (5.6 + player.horizontalSpeed * 0.5);
    const bobX = Math.sin(this.bobPhase) * (moving ? 0.006 : 0.0012) * hip;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * (moving ? 0.005 : 0.0009) * hip;

    let reloadRotX = 0;
    let reloadRotZ = 0;
    let reloadPosY = 0;
    let reloadPosZ = 0;
    let magOffset = 0;
    if (this.state.reloading) {
      const t = clamp(this.state.reloadT / this.config.reloadTime, 0, 1);
      const dip = Math.sin(Math.min(1, t * 1.35) * Math.PI) * 0.9;
      reloadRotX = -dip * 0.42;
      reloadRotZ = dip * 0.3;
      reloadPosY = -dip * 0.05;
      reloadPosZ = dip * 0.03;
      if (t > 0.1 && t < 0.5) magOffset = -((t - 0.1) / 0.4) * 0.16;
      else if (t >= 0.5 && t < 0.72) magOffset = -0.16 + ((t - 0.5) / 0.22) * 0.16;
    }

    const equip = 1 - clamp(equipT / 0.4, 0, 1); // 0 right after a switch, 1 when settled
    const equipDip = (1 - equip) * 0.35;

    // hip anchor carries the portrait framing offsets; the ADS anchor is centred on the sights
    const baseX = m.basePos.x * this.xScale + this.xOffset;
    const baseY = m.basePos.y + this.yOffset;
    const baseZ = m.basePos.z + this.zOffset;
    const kick = hip; // the sight picture must not drift: recoil shows in the world, not the optic
    const aim = this.adsAnchor();

    m.group.position.set(
      lerp(baseX, aim.x, ads) + bobX + lookVel.x * 1.4 * hip,
      lerp(baseY, aim.y, ads) + bobY + reloadPosY - this.recoil * 0.012 * kick - equipDip,
      lerp(baseZ, aim.z, ads) + this.recoil * 0.055 * kick + reloadPosZ
    );
    m.group.rotation.set(
      lerp(m.baseRot.x, m.adsRot.x, ads) + reloadRotX - this.recoil * 0.26 * kick + lookVel.y * 0.6 * hip - equipDip * 0.6,
      lerp(m.baseRot.y, m.adsRot.y, ads) + lookVel.x * 0.9 * hip,
      lerp(m.baseRot.z, m.adsRot.z, ads) + reloadRotZ + bobX * 0.8
    );
    if (m.stock) m.stock.position.z = ads * 0.85;
    if (m.hands) m.hands.visible = ads < 0.55;
    const scl = (m.scale || 1) * this.scaleMul * lerp(1, this.adsScale(), ads);
    if (Math.abs(m.group.scale.x - scl) > 1e-5) m.group.scale.setScalar(scl);
    m.slide.position.z = Math.min(1, this.recoil) * 0.042;
    if (m.trigger) m.trigger.rotation.x = 0.25 + Math.min(1, this.recoil) * 0.35;
    if (m.mag) m.mag.position.y = m.magRest.y + magOffset;
  }
}

export class WeaponSystem {
  constructor(world, input, hooks = {}) {
    this.world = world;
    this.input = input;
    this.hooks = hooks;
    this.getTargets = hooks.getTargets || (() => world.targets);
    this.shots = 0;
    this.hits = 0;
    this.decals = [];
    this.lookVel = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 220;
    this.flashTex = flashTexture();
    this.mats = makeMats(world.surfaces, world.plasticMaps);

    this.scene = new THREE.Scene();
    this.baseFov = 50;
    this.adsFov = 10; // the weapon view narrows with the sights so the sight picture stays readable
    this.camera = new THREE.PerspectiveCamera(this.baseFov, 1, 0.01, 12);
    this.scene.add(this.camera);

    this.guns = {};
    for (const id of WEAPON_ORDER) this.guns[id] = new Gun(this, WEAPONS[id]);
    this.activeId = 'ak47';
    this.guns[this.activeId].setVisible(true);
    this.equipT = 0.4;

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

    // warm golden-hour key on the gun, with a cool rim so the metal reads
    const key = new THREE.DirectionalLight(0xffd7a3, 3.1);
    key.position.set(-0.6, 1.2, 0.8);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ee, 1.25);
    rim.position.set(1.1, 0.35, -0.9);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xbfd6ea, 0x5a4632, 0.85));
    this.scene.add(new THREE.AmbientLight(0xffe8cf, 0.22));

    this._buildSparks();
    this._buildCasings();
    this.emitAmmo();
    this.emitWeapon();
  }

  // 0 = hip fire, 1 = fully aimed. Driven from the player each frame.
  get adsT() {
    return this._adsT || 0;
  }

  get active() {
    return this.guns[this.activeId];
  }

  get state() {
    return this.active.state;
  }

  // fresh pouches at the start of a mission
  refill() {
    for (const g of Object.values(this.guns)) {
      g.state.mag = g.config.magSize;
      g.state.reserve = g.config.reserve ?? 150;
      g.state.reloading = false;
    }
    this.emitAmmo();
  }

  emitAmmo() {
    if (this.hooks.onAmmo) {
      this.hooks.onAmmo({
        mag: this.active.state.mag,
        reserve: this.active.state.reserve,
        name: this.active.config.name,
        id: this.activeId,
      });
    }
  }

  emitWeapon() {
    if (this.hooks.onWeapon) this.hooks.onWeapon(this.activeId, this.active.config.name);
  }

  switchTo(id) {
    if (!this.guns[id] || id === this.activeId) return false;
    this.active.setVisible(false);
    this.activeId = id;
    this.active.setVisible(true);
    this.equipT = 0.4;
    audio.slide(this.guns[id].config.sound);
    this.emitAmmo();
    this.emitWeapon();
    if (this.hooks.onReload) this.hooks.onReload(false);
    return true;
  }

  cycle(dir = 1) {
    const i = WEAPON_ORDER.indexOf(this.activeId);
    const next = WEAPON_ORDER[(i + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length];
    return this.switchTo(next);
  }

  startReload() {
    return this.active.startReload();
  }

  setAspect(a) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    // On a portrait phone the gun is pulled back, dropped a little and scaled
    // down so it stops sitting on top of the JUMP and FIRE buttons.
    const portrait = a < 1.05;
    for (const id of WEAPON_ORDER) {
      const g = this.guns[id];
      g.xScale = clamp(a / 1.7, portrait ? 0.26 : 0.52, 1.05);
      g.zOffset = portrait ? -0.34 : 0;
      g.yOffset = portrait ? -0.03 : 0;
      g.xOffset = portrait ? 0.075 : 0;
      g.scaleMul = portrait ? 0.74 : 1;
      g.model.group.scale.setScalar((g.model.scale || 1) * g.scaleMul);
    }
  }

  setEnvironment(env) {
    this.scene.environment = env || null;
    this.scene.environmentIntensity = 1.0;
  }

  _buildCasings() {
    const N = 8;
    this.casingGeo = new THREE.BoxGeometry(0.011, 0.011, 0.03);
    this.casingMat = new THREE.MeshStandardMaterial({ color: 0xc9a02a, metalness: 0.9, roughness: 0.32 });
    this.casings = new THREE.InstancedMesh(this.casingGeo, this.casingMat, N);
    this.casings.frustumCulled = false;
    this.casings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.casings);
    this._casingDummy = new THREE.Object3D();
    this._casingDummy.scale.setScalar(0.0001);
    this._casingDummy.updateMatrix();
    for (let i = 0; i < N; i++) this.casings.setMatrixAt(i, this._casingDummy.matrix);
    this.casings.instanceMatrix.needsUpdate = true;
    this.casingList = [];
    for (let i = 0; i < N; i++) this.casingList.push({ life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3() });
    this.casingNext = 0;
  }

  // A spent case leaves the ejection port on every shot.
  ejectCasing(gun) {
    const c = this.casingList[this.casingNext];
    this.casingNext = (this.casingNext + 1) % this.casingList.length;
    const group = gun.model.group;
    group.updateMatrixWorld();
    c.pos.copy(gun.model.ejectPort || new THREE.Vector3(0.03, 0.03, -0.03));
    group.localToWorld(c.pos);
    c.vel.set(0.9 + Math.random() * 0.5, 0.7 + Math.random() * 0.4, 0.25 + Math.random() * 0.35);
    c.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    c.spin.set(9 + Math.random() * 8, 6 + Math.random() * 8, 4 + Math.random() * 6);
    c.life = 0.75;
  }

  _updateCasings(dt) {
    let live = false;
    const d = this._casingDummy;
    for (let i = 0; i < this.casingList.length; i++) {
      const c = this.casingList[i];
      if (c.life <= 0) {
        d.scale.setScalar(0.0001);
        d.position.set(0, -10, 0);
        d.updateMatrix();
        this.casings.setMatrixAt(i, d.matrix);
        continue;
      }
      live = true;
      c.life -= dt;
      c.vel.y -= 7.5 * dt;
      c.pos.addScaledVector(c.vel, dt);
      c.rot.x += c.spin.x * dt;
      c.rot.y += c.spin.y * dt;
      c.rot.z += c.spin.z * dt;
      d.position.copy(c.pos);
      d.rotation.copy(c.rot);
      d.scale.setScalar(Math.min(1, c.life * 3));
      d.updateMatrix();
      this.casings.setMatrixAt(i, d.matrix);
    }
    if (live || this._casingWasLive) this.casings.instanceMatrix.needsUpdate = true;
    this._casingWasLive = live;
  }

  _buildSparks() {
    const N = 12;
    this.sparkGeo = new THREE.BufferGeometry();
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

  spawnImpact(point, normal, object) {
    this.sparks.visible = true;
    this.sparkLife = 0.45;
    const worldNormal = normal.clone();
    if (object && object.matrixWorld) worldNormal.transformDirection(object.matrixWorld);
    for (let i = 0; i < this.sparkVel.length; i++) {
      this.sparkPositions[i * 3] = point.x;
      this.sparkPositions[i * 3 + 1] = point.y;
      this.sparkPositions[i * 3 + 2] = point.z;
      const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2)
        .normalize()
        .multiplyScalar(1.2 + Math.random() * 2.4);
      v.addScaledVector(worldNormal, 1.4);
      this.sparkVel[i].copy(v);
    }
    this.sparkGeo.attributes.position.needsUpdate = true;

    const decal = new THREE.Mesh(this.decalGeo, this.decalMat);
    decal.position.copy(point).addScaledVector(worldNormal, 0.012);
    decal.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), worldNormal);
    decal.rotateZ(Math.random() * Math.PI);
    const s = 0.8 + Math.random() * 0.5;
    decal.scale.set(s, s, s);
    this.world.scene.add(decal);
    this.decals.push(decal);
    if (this.decals.length > 60) this.world.scene.remove(this.decals.shift());
  }

  update(dt, player) {
    if (this.equipT > 0) this.equipT = Math.max(0, this.equipT - dt);
    this._adsT = player && typeof player.adsT === 'number' ? player.adsT : 0;
    const wfov = lerp(this.baseFov, this.adsFov, this._adsT);
    if (Math.abs(this.camera.fov - wfov) > 0.01) {
      this.camera.fov = wfov;
      this.camera.updateProjectionMatrix();
    }
    this._updateCasings(dt);

    // weapon switching: 1/2/3 select, Q cycles (desktop), SWAP button (touch)
    const k = this.input.keys;
    if (k.has('Digit1')) {
      k.delete('Digit1');
      this.switchTo('ak47');
    }
    if (k.has('Digit2')) {
      k.delete('Digit2');
      this.switchTo('m416');
    }
    if (k.has('Digit3')) {
      k.delete('Digit3');
      this.switchTo('pistol');
    }
    if (k.has('KeyQ')) {
      k.delete('KeyQ');
      this.cycle(1);
    }
    if (this.input.consumeWeaponSwap()) this.cycle(1);
    if (this.input.consumeReload()) this.startReload();

    // shared look sway
    const look = player ? player.lastLook : { x: 0, y: 0 };
    this.lookVel.set(
      damp(this.lookVel.x, clamp((look?.x || 0) * 0.00035, -0.02, 0.02), 8, dt),
      damp(this.lookVel.y, clamp((look?.y || 0) * 0.00035, -0.02, 0.02), 8, dt)
    );

    for (const id of WEAPON_ORDER) {
      const gun = this.guns[id];
      const active = id === this.activeId;
      gun.update(dt, player, active);
      if (active) gun.applyPose(dt, player, this.equipT, this.lookVel);
    }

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

  debugState() {
    return {
      active: this.activeId,
      shots: this.shots,
      hits: this.hits,
      mag: this.active.state.mag,
      reloading: this.active.state.reloading,
      adsT: this.adsT,
      guns: WEAPON_ORDER.reduce((acc, id) => {
        acc[id] = { mag: this.guns[id].state.mag, magSize: WEAPONS[id].magSize, reloading: this.guns[id].state.reloading, visible: this.guns[id].visible };
        return acc;
      }, {}),
    };
  }
}
