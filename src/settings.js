// What the visitor has chosen in the settings menu, kept between visits.
// Everything starts out as the village has always looked and handled.

const STORE = 'riverwood.settings';

export const DEFAULTS = {
  look: 1, // mouse or thumb speed, as a multiple of the usual
  fov: 0, // degrees added to the usual field of view
  volume: 1,
  bob: true, // the camera's sway while walking
  quality: 'best',
  yuleOff: 0, // the year whose Yule decorations were switched off
};

/** Allowed range and step of each slider. */
export const RANGES = { look: [0.25, 2.5, 0.05], fov: [-15, 25, 1], volume: [0, 1, 0.05] };

/**
 * Picture quality. 'best' is the full look. The others draw fewer pixels
 * (`sharp` scales each side) and hide far things sooner (`reach`); the last
 * also redraws the shadows every other frame.
 */
export const QUALITY = {
  best: { label: 'Best looking', hint: 'The full picture', sharp: 1, reach: 1, shadowEvery: 1 },
  balanced: { label: 'Balanced', hint: 'A little softer, a little smoother', sharp: 0.85, reach: 0.85, shadowEvery: 1 },
  fast: { label: 'Faster', hint: 'Softest picture, smoothest walk', sharp: 0.67, reach: 0.65, shadowEvery: 2 },
};

/** Keep only settings we know, inside their ranges. */
export function clean(raw) {
  const out = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, [lo, hi]] of Object.entries(RANGES)) if (Number.isFinite(raw[k])) out[k] = Math.min(hi, Math.max(lo, raw[k]));
  if (typeof raw.bob === 'boolean') out.bob = raw.bob;
  if (Object.hasOwn(QUALITY, raw.quality)) out.quality = raw.quality;
  if (Number.isInteger(raw.yuleOff)) out.yuleOff = raw.yuleOff;
  return out;
}

export class Settings {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    let raw = null;
    try { raw = JSON.parse(storage.getItem(STORE)); } catch { /* nothing saved, private mode, or damaged */ }
    this.values = clean(raw);
    this.onChange = () => {}; // (name) after a setting changes; null after a reset
  }

  get(name) { return this.values[name]; }

  set(name, value) {
    this.values = clean({ ...this.values, [name]: value });
    this.save();
    this.onChange(name);
  }

  reset() {
    this.values = { ...DEFAULTS };
    this.save();
    this.onChange(null);
  }

  save() {
    try { this.storage.setItem(STORE, JSON.stringify(this.values)); } catch { /* private mode */ }
  }
}
