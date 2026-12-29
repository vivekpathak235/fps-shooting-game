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
  shot(profile = 'pistol') {
    if (!this.ctx || !this.enabled) return;
    const P = {
      pistol: { crackF: 2400, crackGain: 1.0, crackDecay: 0.09, bodyF: 1600, bodyF2: 280, bodyGain: 0.55, thumpF: 150, thumpF2: 48, thumpGain: 0.5, tail: 0.5, out: 0.9 },
      ak: { crackF: 1500, crackGain: 1.15, crackDecay: 0.13, bodyF: 1100, bodyF2: 190, bodyGain: 0.95, thumpF: 110, thumpF2: 34, thumpGain: 0.95, tail: 0.85, out: 1.05 },
      m416: { crackF: 3000, crackGain: 0.95, crackDecay: 0.07, bodyF: 2100, bodyF2: 420, bodyGain: 0.5, thumpF: 175, thumpF2: 60, thumpGain: 0.42, tail: 0.38, out: 0.85 },
    }[profile] || {};
    const t = this._now();
    const out = this.ctx.createGain();
    out.gain.value = P.out;
    out.connect(this.master);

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
  step(surface = 'grass') {
    if (!this.ctx || !this.enabled) return;
    const t = this._now();
    const n = this._noiseSource(0.1);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = surface === 'hard' ? 2200 : 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(surface === 'hard' ? 0.1 : 0.055, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0004, t + 0.11);
    n.connect(f).connect(g).connect(this.master);
    n.start(t);
    n.stop(t + 0.13);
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
}

export const audio = new AudioFX();
