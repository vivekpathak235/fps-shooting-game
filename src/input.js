import { clamp } from './utils.js';

// Keyboard + mouse (desktop) and stick + drag (touch) in one place.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.lookX = 0;
    this.lookY = 0;
    this.firing = false;
    this.aiming = false;
    this.jumpQueued = false;
    this.reloadQueued = false;
    this.swapQueued = false;
    this.move = { x: 0, y: 0 }; // touch stick, -1..1
    this.locked = false;
    this.enabled = false;
    this.isTouch =
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      'ontouchstart' in window ||
      new URLSearchParams(location.search).has('touch');
    this.onLockChange = null;
    this._lookPointer = null;
    this._stickPointer = null;
    this._stickCenter = { x: 0, y: 0 };
    this._firePointer = null;
    this._adsPointer = null;
    this._fireLast = { x: 0, y: 0 };
    this.fireHeld = false;
    this.fireDragDistance = 0;
    this.LOOK_BASE = 1.35; // pixels -> camera movement
    // look = hip-fire look speed, ads = multiplier applied while aiming
    this.sensitivity = { look: 1, ads: 0.65 };
    try {
      const saved = parseFloat(localStorage.getItem('fps.lookSensitivity'));
      if (Number.isFinite(saved) && saved > 0) this.sensitivity.look = clamp(saved, 0.2, 3);
      const savedAds = parseFloat(localStorage.getItem('fps.adsSensitivity'));
      if (Number.isFinite(savedAds) && savedAds > 0) this.sensitivity.ads = clamp(savedAds, 0.2, 1.5);
    } catch (_) {}
    this._bind();
  }

  _addLook(dx, dy) {
    const s = this.LOOK_BASE * this.sensitivity.look;
    this.lookX += dx * s;
    this.lookY += dy * s;
  }

  setSensitivity(value) {
    const v = clamp(Number(value) || 1, 0.2, 3);
    this.sensitivity.look = v;
    try {
      localStorage.setItem('fps.lookSensitivity', String(v));
    } catch (_) {}
    return v;
  }

  getSensitivity() {
    return this.sensitivity.look;
  }

  setAdsSensitivity(value) {
    const v = clamp(Number(value) || 0.65, 0.2, 1.5);
    this.sensitivity.ads = v;
    try {
      localStorage.setItem('fps.adsSensitivity', String(v));
    } catch (_) {}
    return v;
  }

  getAdsSensitivity() {
    return this.sensitivity.ads;
  }

  _bind() {
    const c = this.canvas;

    addEventListener('keydown', (e) => {
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'ShiftLeft'].includes(e.code)) e.preventDefault();
      if (this.keys.has(e.code)) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jumpQueued = true;
      if (e.code === 'KeyR') this.reloadQueued = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.aiming = true;
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.aiming = false;
    });
    addEventListener('blur', () => this.keys.clear());

    c.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.firing = true;
      if (e.button === 2) this.aiming = true; // right mouse holds the sights
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.aiming = false;
    });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookX += e.movementX || 0;
      this.lookY += e.movementY || 0;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === c;
      if (!this.locked) this.firing = false;
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---- touch look (drag anywhere on the canvas) ----
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      if (this._lookPointer !== null) return;
      if (e.pointerId === this._firePointer) return; // the trigger finger owns its own drag
      this._lookPointer = e.pointerId;
      this._lastLook = { x: e.clientX, y: e.clientY };
      c.setPointerCapture?.(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._lookPointer) return;
      const dx = e.clientX - this._lastLook.x;
      const dy = e.clientY - this._lastLook.y;
      this._lastLook = { x: e.clientX, y: e.clientY };
      this._addLook(dx, dy);
    });
    const endLook = (e) => {
      if (e.pointerId === this._lookPointer) this._lookPointer = null;
    };
    c.addEventListener('pointerup', endLook);
    c.addEventListener('pointercancel', endLook);

    // ---- touch stick ----
    const stick = document.getElementById('stick');
    const knob = document.getElementById('knob');
    if (stick && knob) {
      const setKnob = (dx, dy) => {
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
      };
      stick.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._stickPointer = e.pointerId;
        const r = stick.getBoundingClientRect();
        this._stickCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        this._stickRadius = r.width / 2 - 18;
        stick.setPointerCapture?.(e.pointerId);
      });
      stick.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this._stickPointer) return;
        let dx = e.clientX - this._stickCenter.x;
        let dy = e.clientY - this._stickCenter.y;
        const len = Math.hypot(dx, dy);
        const max = this._stickRadius || 48;
        if (len > max) {
          dx = (dx / len) * max;
          dy = (dy / len) * max;
        }
        setKnob(dx, dy);
        this.move.x = clamp(dx / max, -1, 1);
        this.move.y = clamp(-dy / max, -1, 1);
      });
      const endStick = (e) => {
        if (e.pointerId !== this._stickPointer) return;
        this._stickPointer = null;
        this.move.x = 0;
        this.move.y = 0;
        setKnob(0, 0);
      };
      stick.addEventListener('pointerup', endStick);
      stick.addEventListener('pointercancel', endStick);
    }

    // ---- touch buttons ----
    // FIRE is hold-to-shoot and drag-to-aim at the same time, like BGMI / Free Fire.
    // The finger that presses it is tracked by id on window, so it keeps aiming
    // after it leaves the button and is never treated as a second look drag.
    const fire = document.getElementById('btnFire');
    if (fire) {
      fire.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this._firePointer !== null) return;
        this._firePointer = e.pointerId;
        this._fireLast = { x: e.clientX, y: e.clientY };
        this.firing = true;
        this.fireHeld = true;
        this.fireDragDistance = 0;
        fire.classList.add('on');
        try {
          fire.setPointerCapture(e.pointerId);
        } catch (_) {}
      });
    }
    addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this._firePointer) return;
        const dx = e.clientX - this._fireLast.x;
        const dy = e.clientY - this._fireLast.y;
        this._fireLast = { x: e.clientX, y: e.clientY };
        this.fireDragDistance += Math.hypot(dx, dy);
        this._addLook(dx, dy);
        this.firing = true; // dragging never interrupts the burst
      },
      { passive: false }
    );
    const endFire = (e) => {
      if (e.pointerId !== this._firePointer) return;
      this._firePointer = null;
      this.firing = false;
      this.fireHeld = false;
      if (fire) fire.classList.remove('on');
    };
    addEventListener('pointerup', endFire);
    addEventListener('pointercancel', endFire);
    addEventListener('blur', () => {
      this._firePointer = null;
      this.firing = false;
      this.fireHeld = false;
      this.aiming = false;
      if (fire) fire.classList.remove('on');
      const adsBtn = document.getElementById('btnAds');
      if (adsBtn) adsBtn.classList.remove('on');
    });
    const reload = document.getElementById('btnReload');
    if (reload) reload.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.reloadQueued = true;
    });
    const jump = document.getElementById('btnJump');
    if (jump) jump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.jumpQueued = true;
    });
    const ads = document.getElementById('btnAds');
    if (ads) {
      ads.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._adsPointer = e.pointerId;
        this.aiming = true;
        ads.classList.add('on');
        try {
          ads.setPointerCapture(e.pointerId);
        } catch (_) {}
      });
      const endAds = (e) => {
        if (!e || this._adsPointer === null || e.pointerId !== this._adsPointer) return;
        this._adsPointer = null;
        this.aiming = false;
        ads.classList.remove('on');
      };
      ads.addEventListener('pointerup', endAds);
      ads.addEventListener('pointercancel', endAds);
      addEventListener('pointerup', endAds);
      addEventListener('pointercancel', endAds);
    }
    const swap = document.getElementById('btnSwap');
    if (swap) swap.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.swapQueued = true;
    });

    // stop pull-to-refresh, pinch zoom and iOS double-tap zoom while playing
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    document.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length > 1) e.preventDefault();
      },
      { passive: false }
    );
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  }

  lock() {
    if (this.isTouch) return;
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  consumeLook() {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }

  consumeJump() {
    const j = this.jumpQueued;
    this.jumpQueued = false;
    return j;
  }

  consumeReload() {
    const r = this.reloadQueued;
    this.reloadQueued = false;
    return r;
  }

  consumeWeaponSwap() {
    const s = this.swapQueued;
    this.swapQueued = false;
    return s;
  }

  axis() {
    const k = this.keys;
    let x = 0;
    let y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (this.isTouch) {
      x += this.move.x;
      y += this.move.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }
}
