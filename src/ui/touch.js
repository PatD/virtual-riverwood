// On-screen controls for phones and tablets. The left side of the screen is a
// floating joystick (it appears under your thumb); the rest is for dragging
// to look around. Buttons on the right: Jump, Map, and Use, which only shows
// when there is something to do and is labelled with what it will do.

/** Is this a touch-first device (phone or tablet)? */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return !!coarse && (navigator.maxTouchPoints || 0) > 0;
}

/**
 * Joystick maths: turn a thumb offset from the stick's centre into movement.
 * Returns { x, y } with x = right and y = forward, length clamped to 1, and a
 * small dead zone so a resting thumb doesn't drift.
 */
export function stickVector(dx, dy, radius, dead = 0.12) {
  const len = Math.hypot(dx, dy);
  if (len < radius * dead) return { x: 0, y: 0 };
  const k = Math.min(len, radius) / len / radius;
  return { x: dx * k, y: -dy * k };
}

const tapOn = (el, fn) => el?.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });

const LOOK_SPEED = 0.0048; // radians per pixel dragged
const STICK_R = 56; // pixels from centre to rim

export class TouchControls {
  constructor(player, { onUse, onMap, onJump, onRaven = () => {}, onMenu = () => {} }) {
    this.player = player;
    this.root = document.getElementById('touch');
    this.stickZone = this.root.querySelector('.stick-zone');
    this.lookZone = this.root.querySelector('.look-zone');
    this.stick = this.root.querySelector('.stick');
    this.knob = this.root.querySelector('.knob');
    this.useBtn = this.root.querySelector('[data-act="use"]');
    this.ravenBtn = this.root.querySelector('[data-act="raven"]');
    this.jumpBtn = this.root.querySelector('[data-act="jump"]');
    this.stickId = null;
    this.lookId = null;
    this.bind(onUse, onMap, onJump);
    tapOn(this.ravenBtn, onRaven);
    tapOn(this.root.querySelector('[data-act="menu"]'), onMenu);
  }

  /** Relabel the buttons for raven form: Land instead of Fly, Flap instead of Jump. */
  setFlying(on) {
    if (this.flying === on) return;
    this.flying = on;
    this.ravenBtn.textContent = on ? 'Land' : 'Fly';
    this.jumpBtn.textContent = on ? 'Flap' : 'Jump';
  }

  show() { this.root.hidden = false; }
  hide() { this.root.hidden = true; this.release(); }

  /** Label the Use button with what it will do, or hide it when there's nothing. */
  setAction(label) {
    if (!label) { this.useBtn.hidden = true; return; }
    this.useBtn.hidden = false;
    if (this.useBtn.textContent !== label) this.useBtn.textContent = label;
  }

  /** Let taps through to the map or a conversation while one is open; a conversation also needs the buttons' room. */
  setThrough(map, talking) {
    const on = map || talking;
    if (this.through === on && this.talking === talking) return;
    Object.assign(this, { through: on, talking });
    this.root.classList.toggle('through', on);
    this.root.classList.toggle('talking', talking);
    if (on) this.release();
  }

  release() {
    this.stickId = this.lookId = null;
    this.player.touchMove.x = this.player.touchMove.y = 0;
    this.stick.classList.remove('on');
  }

  bind(onUse, onMap, onJump) {
    const tap = (el, fn) => el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
    tap(this.root.querySelector('[data-act="jump"]'), onJump);
    tap(this.root.querySelector('[data-act="map"]'), onMap);
    tap(this.useBtn, onUse);

    this.stickZone.addEventListener('pointerdown', (e) => {
      if (this.stickId !== null) return;
      this.stickId = e.pointerId;
      this.origin = [e.clientX, e.clientY];
      this.stick.style.left = `${e.clientX}px`;
      this.stick.style.top = `${e.clientY}px`;
      this.knob.style.transform = 'translate(-50%, -50%)';
      this.stick.classList.add('on');
      this.stickZone.setPointerCapture?.(e.pointerId);
    });
    this.lookZone.addEventListener('pointerdown', (e) => {
      if (this.lookId !== null) return;
      this.lookId = e.pointerId;
      this.last = [e.clientX, e.clientY];
      this.lookZone.setPointerCapture?.(e.pointerId);
    });
    const move = (e) => {
      if (e.pointerId === this.stickId) {
        const dx = e.clientX - this.origin[0], dy = e.clientY - this.origin[1];
        const v = stickVector(dx, dy, STICK_R);
        this.player.touchMove.x = v.x;
        this.player.touchMove.y = v.y;
        const len = Math.min(Math.hypot(dx, dy), STICK_R), a = Math.atan2(dy, dx);
        this.knob.style.transform = `translate(calc(-50% + ${Math.cos(a) * len}px), calc(-50% + ${Math.sin(a) * len}px))`;
      } else if (e.pointerId === this.lookId) {
        this.player.look(e.clientX - this.last[0], e.clientY - this.last[1], LOOK_SPEED);
        this.last = [e.clientX, e.clientY];
      }
    };
    const end = (e) => {
      if (e.pointerId === this.stickId) {
        this.stickId = null;
        this.player.touchMove.x = this.player.touchMove.y = 0;
        this.stick.classList.remove('on');
      } else if (e.pointerId === this.lookId) this.lookId = null;
    };
    for (const z of [this.stickZone, this.lookZone]) {
      z.addEventListener('pointermove', move);
      z.addEventListener('pointerup', end);
      z.addEventListener('pointercancel', end);
    }
    // Stop iOS from scrolling, zooming or showing the callout menu.
    this.root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
