// Procedural weapon / world audio. No sample files, so nothing to license and
// nothing extra to download on a phone connection.
export class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.enabled = true;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.noise = this._noiseBuffer(1.0);
  }

  _noiseBuffer(seconds) {
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, Math.floor(sr * seconds), sr);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _now() {
    return this.ctx.currentTime;
  }

  _noiseSource(dur) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 1;
    src._dur = dur;
    return src;
  }

  // Gunshot: sharp crack + body + tail. Profile tunes the character per weapon.
  shot(profile = 'pistol', opts = {}) {
    if (!this.ctx || !this.enabled) return;
    const P = {
      pistol: { crackF: 2400, crackGain: 1.0, crackDecay: 0.09, bodyF: 1600, bodyF2: 280, bodyGain: 0.55, thumpF: 150, thumpF2: 48, thumpGain: 0.5, tail: 0.5, out: 0.9 },
      ak: { crackF: 1500, crackGain: 1.15, crackDecay: 0.13, bodyF: 1100, bodyF2: 190, bodyGain: 0.95, thumpF: 110, thumpF2: 34, thumpGain: 0.95, tail: 0.85, out: 1.05 },
      m416: { crackF: 3000, crackGain: 0.95, crackDecay: 0.07, bodyF: 2100, bodyF2: 420, bodyGain: 0.5, thumpF: 175, thumpF2: 60, thumpGain: 0.42, tail: 0.38, out: 0.85 },
    }[profile] || {};
    const t = this._now();
    const out = this.ctx.createGain();
    out.gain.value = P.out * (opts.volume == null ? 1 : opts.volume);
    if (opts.pan != null && this.ctx.createStereoPanner) {
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, opts.pan));
      out.connect(pan).connect(this.master);
    } else {
      out.connect(this.master);
    }

    // the shot comes back off the ground and the trees a moment later: a
    // low-passed copy, louder in the forest and in the valley than on open
    // rock, which is what makes a place sound like a place
    {
      const space = this.amb ? 0.5 + 0.5 * this.amb.levels.forest + 0.3 * (1 - this.amb.levels.wind) : 0.6;
      const echoGain = Math.min(0.4, 0.16 + 0.22 * space) * P.out;
      const e = this._noiseSource(0.4);
      const elp = this.ctx.createBiquadFilter();
      elp.type = 'lowpass';
      elp.frequency.value = 620 + 260 * Math.random();
      const eg = this.ctx.createGain();
      const et = t + 0.15 + Math.random() * 0.05;
      eg.gain.setValueAtTime(0.0001, et);
      eg.gain.exponentialRampToValueAtTime(echoGain, et + 0.02);
      eg.gain.exponentialRampToValueAtTime(0.0004, et + 0.42);
      e.connect(elp).connect(eg).connect(this.master);
      e.start(et);
      e.stop(et + 0.46);
    }

    // crack
    const n1 = this._noiseSource(0.06);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = P.crackF;
    bp.Q.value = 0.9;
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.exponentialRampToValueAtTime(P.crackGain, t + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.001, t + P.crackDecay);
    n1.connect(bp).connect(g1).connect(out);
    n1.start(t);
    n1.stop(t + 0.12);

    // body
    const n2 = this._noiseSource(0.25);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(P.bodyF, t);
    lp.frequency.exponentialRampToValueAtTime(P.bodyF2, t + 0.22);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(P.bodyGain, t + 0.006);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    n2.connect(lp).connect(g2).connect(out);
    n2.start(t);
    n2.stop(t + 0.3);

    // low thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(P.thumpF, t);
    osc.frequency.exponentialRampToValueAtTime(P.thumpF2, t + 0.14);
    const g3 = this.ctx.createGain();
    g3.gain.setValueAtTime(P.thumpGain, t);
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g3).connect(out);
    osc.start(t);
    osc.stop(t + 0.2);

    // short room tail
    const n3 = this._noiseSource(0.5);
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    const g4 = this.ctx.createGain();
    g4.gain.setValueAtTime(0.0001, t + 0.03);
    g4.gain.exponentialRampToValueAtTime(0.12, t + 0.06);
    g4.gain.exponentialRampToValueAtTime(0.0005, t + P.tail);
    n3.connect(hp).connect(g4).connect(this.master);
    n3.start(t + 0.02);
    n3.stop(t + 0.55);
  }

  _click(freq, dur, gain, type = 'square') {
    if (!this.ctx || !this.enabled) return;
    const t = this._now();
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // Reload stages carry a per-weapon voice: the AK is heavy steel, the M416 is
  // lighter polymer, the pistol is small and quick.
  _reloadVoice(profile = 'pistol') {
    const table = {
      ak: { out: [330, 0.075, 0.26, 150, 0.06, 0.18], in: [215, 0.06, 0.3, 520, 0.05, 0.22], slide: [640, 0.04, 0.2, 240, 0.06, 0.26], delay: [70, 60] },
      m416: { out: [520, 0.05, 0.2, 220, 0.045, 0.14], in: [300, 0.045, 0.24, 760, 0.035, 0.16], slide: [980, 0.03, 0.16, 340, 0.045, 0.2], delay: [48, 42] },
      pistol: { out: [470, 0.045, 0.2, 210, 0.04, 0.13], in: [270, 0.04, 0.22, 700, 0.03, 0.15], slide: [1100, 0.028, 0.15, 330, 0.04, 0.19], delay: [44, 40] },
    };
    return table[profile] || table.pistol;
  }

  magOut(profile) {
    const v = this._reloadVoice(profile);
    this._click(v.out[0], v.out[1], v.out[2]);
    setTimeout(() => this._click(v.out[3], v.out[4], v.out[5]), v.delay[0]);
  }
  magIn(profile) {
    const v = this._reloadVoice(profile);
    this._click(v.in[0], v.in[1], v.in[2]);
    setTimeout(() => this._click(v.in[3], v.in[4], v.in[5]), v.delay[1]);
  }
  slide(profile) {
    const v = this._reloadVoice(profile);
    this._click(v.slide[0], v.slide[1], v.slide[2], 'sawtooth');
    setTimeout(() => this._click(v.slide[3], v.slide[4], v.slide[5]), v.delay[0] + 10);
  }
  empty() {
    this._click(1400, 0.03, 0.14);
  }
  impact() {
    if (!this.ctx || !this.enabled) return;
    const t = this._now();
    const n = this._noiseSource(0.08);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800 + Math.random() * 900;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    n.connect(bp).connect(g).connect(this.master);
    n.start(t);
    n.stop(t + 0.14);
  }
  // Footsteps change with what the boot lands on, like the reel's spatial
  // audio step: grass muffles, gravel and concrete crunch, wood thuds, metal
  // rings and a puddle splashes.
  step(surface = 'grass', opts = {}) {
    if (!this.ctx || !this.enabled) return;
    const key = surface === 'hard' ? 'concrete' : surface;
    const P = {
      grass: { f: 880, type: 'lowpass', gain: 0.05, decay: 0.1, q: 0.7, ring: 0 },
      dirt: { f: 1150, type: 'lowpass', gain: 0.055, decay: 0.11, q: 0.8, ring: 0 },
      gravel: { f: 2700, type: 'bandpass', gain: 0.07, decay: 0.13, q: 0.9, ring: 0 },
      concrete: { f: 2100, type: 'bandpass', gain: 0.085, decay: 0.085, q: 1.1, ring: 0 },
      wood: { f: 430, type: 'lowpass', gain: 0.09, decay: 0.12, q: 0.6, ring: 0 },
      metal: { f: 3300, type: 'bandpass', gain: 0.055, decay: 0.16, q: 3.4, ring: 1 },
      water: { f: 1500, type: 'bandpass', gain: 0.085, decay: 0.2, q: 0.5, ring: 0 },
    }[key] || { f: 900, type: 'lowpass', gain: 0.05, decay: 0.1, q: 0.7, ring: 0 };

    const t = this._now();
    const vol = opts.volume == null ? 1 : opts.volume;
    const out = this.ctx.createGain();
    out.gain.value = vol;
    if (opts.pan != null && this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
      out.connect(panner).connect(this.master);
    } else {
      out.connect(this.master);
    }

    const n = this._noiseSource(0.12);
    const f = this.ctx.createBiquadFilter();
    f.type = P.type;
    f.frequency.value = P.f * (0.9 + Math.random() * 0.2);
    f.Q.value = P.q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(P.gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0004, t + P.decay);
    n.connect(f).connect(g).connect(out);
    n.start(t);
    n.stop(t + P.decay + 0.02);

    // a short pitched body so each surface has its own weight
    const osc = this.ctx.createOscillator();
    osc.type = key === 'metal' ? 'triangle' : 'sine';
    const base = key === 'wood' ? 90 : key === 'metal' ? 520 : key === 'water' ? 300 : 140;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.55, t + P.decay);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(P.gain * (P.ring ? 0.5 : 0.35), t + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0002, t + P.decay * 1.1);
    osc.connect(og).connect(out);
    osc.start(t);
    osc.stop(t + P.decay * 1.2 + 0.02);
  }

  // A footstep somewhere else in the world: quieter and panned by where it is.
  stepAt(x, z, surface, listener) {
    if (!this.ctx || !this.enabled || !listener) return;
    const dx = x - listener.x;
    const dz = z - listener.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 34) return;
    const vol = Math.max(0.05, 0.7 * (1 - dist / 34));
    const pan = Math.max(-0.9, Math.min(0.9, dx / 9));
    this.step(surface, { volume: vol, pan });
  }
  // a shot fired somewhere else: quieter and panned by where it came from, so
  // incoming fire can be located by ear before it is seen
  shotAt(from, listener) {
    if (!this.ctx || !this.enabled || !from || !listener) return;
    const dx = from.x - listener.x;
    const dz = from.z - listener.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 70) return;
    const vol = Math.max(0.08, 0.85 * (1 - dist / 70));
    const pan = Math.max(-0.9, Math.min(0.9, dx / 10));
    this.shot('ak', { volume: vol, pan });
  }
  land() {
    if (!this.ctx || !this.enabled) return;
    const t = this._now();
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.18);
    this.step('hard');
  }

  // -------------------------------------------------------------------------
  // ambience: three long-lived beds (wind, forest air, water) and one-shot
  // birds and insects. The beds are created once and only their gains and
  // filters move, so the steady-state node count never grows however long he
  // plays, and the one-shots are created and stopped like the gunshots.
  // -------------------------------------------------------------------------
  startAmbience() {
    if (!this.ctx || this.amb || !this.enabled) return;
    const ctx = this.ctx;
    const bed = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start();
      return { src, f, g };
    };
    this.amb = {
      wind: bed('lowpass', 480, 0.6),
      forest: bed('bandpass', 1400, 0.7),
      water: bed('bandpass', 850, 0.9),
      nextBird: 2.5,
      nextInsect: 0.8,
      t: 0,
      levels: { wind: 0, forest: 0, water: 0 },
      birds: 0,
      insects: 0,
    };
  }

  // s: { exposure 0..1 (how open and high the ground is), forest 0..1 (tree
  // density here), water 0..1 (how close the river or pond is) }
  updateAmbient(dt, s) {
    if (!this.ctx || !this.amb || !this.enabled) return;
    const a = this.amb;
    const now = this._now();
    a.t += dt;
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const wind = clamp01(0.08 + 0.4 * (s.exposure || 0) - 0.2 * (s.forest || 0));
    const forest = clamp01(0.55 * (s.forest || 0));
    const water = clamp01(0.9 * (s.water || 0));
    // the wind breathes instead of hissing: two slow sines, not a new node
    const gust = 0.75 + 0.25 * Math.sin(a.t * 0.37) * Math.sin(a.t * 0.11 + 1.7);
    a.wind.g.gain.setTargetAtTime(0.0001 + wind * 0.1 * gust, now, 0.5);
    a.wind.f.frequency.setTargetAtTime(320 + 520 * (s.exposure || 0) + 140 * gust, now, 0.6);
    a.forest.g.gain.setTargetAtTime(0.0001 + forest * 0.045, now, 0.7);
    a.water.g.gain.setTargetAtTime(0.0001 + water * 0.095, now, 0.35);
    a.water.f.frequency.setTargetAtTime(700 + 520 * water, now, 0.4);
    a.levels = { wind: +wind.toFixed(2), forest: +forest.toFixed(2), water: +water.toFixed(2) };
    if ((s.forest || 0) > 0.25 && a.t > a.nextBird) {
      this._bird();
      a.birds++;
      a.nextBird = a.t + 2.5 + Math.random() * 6;
    }
    if ((s.forest || 0) > 0.4 && a.t > a.nextInsect) {
      this._insect();
      a.insects++;
      a.nextInsect = a.t + 0.5 + Math.random() * 1.5;
    }
  }

  _bird() {
    const ctx = this.ctx;
    const t = this._now();
    const notes = 2 + Math.floor(Math.random() * 2);
    const out = ctx.createGain();
    out.gain.value = 0.09 + Math.random() * 0.05;
    out.connect(this.master);
    for (let i = 0; i < notes; i++) {
      const at = t + i * (0.11 + Math.random() * 0.07);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const base = 2100 + Math.random() * 1400;
      osc.frequency.setValueAtTime(base, at);
      osc.frequency.exponentialRampToValueAtTime(base * (0.7 + Math.random() * 0.7), at + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.8, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0004, at + 0.1);
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + 0.12);
    }
  }

  _insect() {
    const ctx = this.ctx;
    const t = this._now();
    const n = this._noiseSource(0.09);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 4200 + Math.random() * 2200;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0002, t + 0.08);
    n.connect(bp).connect(g).connect(this.master);
    n.start(t);
    n.stop(t + 0.1);
  }

  ambienceState() {
    if (!this.amb) return null;
    return { levels: this.amb.levels, birds: this.amb.birds, insects: this.amb.insects, muted: !!this.muted, nodes: 9, context: this.ctx ? this.ctx.state : null };
  }

  setMuted(m) {
    this.muted = !!m;
    try {
      localStorage.setItem('fps.muted', this.muted ? '1' : '0');
    } catch (e) {
      /* private mode */
    }
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this._now(), 0.05);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }
}

export const audio = new AudioFX();
