// Keyboard commands and the pause / map / travel states that sit on top of
// walking. Kept apart from main.js so the rules about pointer lock live in
// one place.
//
// Safari notes: keys are matched on `code` with a `key` fallback (some Safari
// builds and keyboard layouts report an empty or unexpected `code`), and the
// handler doesn't depend on pointer lock being held. Opening the map releases
// the pointer so the cursor can click a waystone; closing it asks for the lock
// back, which only succeeds inside a user gesture, so a failed request falls
// back to the pause screen instead of leaving you stuck.

const KEY_ALIASES = {
  KeyE: ['e'], KeyM: ['m'], KeyR: ['r'], KeyT: ['t'], KeyV: ['v'], Escape: ['Escape', 'Esc'],
};

/** Normalise a KeyboardEvent to a `code` string, falling back to `key`. */
export function keyOf(e) {
  if (e.code && e.code !== 'Unidentified') return e.code;
  const k = e.key?.length === 1 ? e.key.toLowerCase() : e.key;
  for (const [code, keys] of Object.entries(KEY_ALIASES)) if (keys.includes(k)) return code;
  if (/^[1-9]$/.test(k)) return `Digit${k}`;
  return k || '';
}

/** Which waystone (0-based) a number key picks, or -1. */
export function digitIndex(code) {
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  return m ? Number(m[1]) - 1 : -1;
}

/**
 * Secret words typed in capitals while walking. `key(k)` takes each key
 * pressed and returns true when that key belongs to a word in progress, so
 * its usual action should be skipped; finishing a word calls its function.
 */
export class TypedWords {
  constructor(words) {
    this.words = words;
    this.typed = '';
  }

  key(k) {
    if (typeof k !== 'string' || k.length !== 1 || !/[A-Z]/.test(k)) {
      if (k !== 'Shift' && k !== 'CapsLock') this.typed = '';
      return false;
    }
    let typed = this.typed + k;
    // Keep the longest tail of what was typed that still starts a word.
    while (typed && !Object.keys(this.words).some((w) => w.startsWith(typed))) typed = typed.slice(1);
    this.typed = typed;
    const done = this.words[typed];
    if (done) { this.typed = ''; done(); return true; }
    return typed.length >= 2;
  }
}

export class Controls {
  /**
   * @param {object} o
   * @param {HTMLCanvasElement} o.canvas
   * @param {import('./player.js').Player} o.player
   * @param {import('./ui/hud.js').HUD} o.hud
   * @param {() => void} o.onPause  show the pause screen
   * @param {Record<string, () => void>} o.actions  extra key actions while walking, by code
   * @param {() => boolean} [o.canOpenMap]  false while the map makes no sense (indoors)
   * @param {Record<string, () => void>} [o.words]  words typed in capitals, such as DRAGON
   */
  constructor({ canvas, player, hud, onPause, actions, canOpenMap = () => true, words = {} }) {
    Object.assign(this, { canvas, player, hud, onPause, actions, canOpenMap });
    this.words = new TypedWords(words);
    this.active = false; // true once the player has entered the village
    this.travelling = false;
    hud.onTravel = (stone) => this.travel(stone);
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('pointerlockchange', () => this.onLockChange());
    document.addEventListener('pointerlockerror', () => { if (this.active && !this.hud.mapOpen) this.onPause(); });
  }

  get paused() {
    return this.active && !this.player.active && !this.hud.mapOpen && !this.travelling;
  }

  onLockChange() {
    if (!this.active || this.player.active || this.hud.mapOpen || this.travelling) return;
    this.onPause();
  }

  onKey(e) {
    if (!this.active || e.repeat) return;
    const code = keyOf(e);
    if (this.hud.mapOpen) {
      if (code === 'KeyM' || code === 'Escape') { e.preventDefault(); this.closeMap(); }
      const i = digitIndex(code);
      if (i >= 0 && i < this.hud.waystones.length) { e.preventDefault(); this.travel(this.hud.waystones[i]); }
      return;
    }
    if (!this.player.active || this.travelling) return;
    // A capital letter that is part of a word being typed (the R in DRAGON)
    // doesn't also fire its key's action.
    if (this.words.key(e.key)) return;
    if (code === 'KeyM') { e.preventDefault(); this.openMap(); return; }
    const act = this.actions[code];
    if (act) { e.preventDefault(); act(); }
  }

  toggleMap() {
    if (this.hud.mapOpen) this.closeMap(); else this.openMap();
  }

  openMap() {
    if (this.travelling) return;
    if (!this.canOpenMap()) { this.hud.flash('Step outside to read the map.', 2); return; }
    this.hud.openMap(this.player);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeMap() {
    this.hud.closeMap();
    this.player.lock(); // a keydown or click counts as the gesture
  }

  travel(stone) {
    if (this.travelling) return;
    this.travelling = true;
    this.hud.closeMap();
    this.player.lock();
    this.hud.whiteout(() => this.player.placeAt(stone.arrive[0], stone.arrive[1], stone.face), stone.name).then(() => {
      this.travelling = false;
      if (!this.player.active) this.onPause();
    });
  }
}
