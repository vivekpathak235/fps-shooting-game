import { clamp } from './utils.js';

// Keyboard + mouse (desktop) and stick + drag (touch) in one place.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.lookX = 0;
    this.lookY = 0;
    this.firing = false;
    this.jumpQueued = false;
    this.reloadQueued = false;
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
    this._bind();
  }

  _bind() {
    const c = this.canvas;

    addEventListener('keydown', (e) => {
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'ShiftLeft'].includes(e.code)) e.preventDefault();
      if (this.keys.has(e.code)) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jumpQueued = true;
      if (e.code === 'KeyR') this.reloadQueued = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    c.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.firing = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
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
      this._lookPointer = e.pointerId;
      this._lastLook = { x: e.clientX, y: e.clientY };
      c.setPointerCapture?.(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._lookPointer) return;
      const dx = e.clientX - this._lastLook.x;
      const dy = e.clientY - this._lastLook.y;
      this._lastLook = { x: e.clientX, y: e.clientY };
      this.lookX += dx * 1.35;
      this.lookY += dy * 1.35;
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
    const fire = document.getElementById('btnFire');
    if (fire) {
      fire.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.firing = true;
        fire.classList.add('on');
      });
      const stop = () => {
        this.firing = false;
        fire.classList.remove('on');
      };
      fire.addEventListener('pointerup', stop);
      fire.addEventListener('pointercancel', stop);
      fire.addEventListener('pointerleave', stop);
    }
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
  }

  lock() {
    if (this.isTouch) return;
    this.canvas.requestPointerLock?.();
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
