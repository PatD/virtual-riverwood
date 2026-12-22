// The discovery journal: what a visitor has come across, kept between visits
// on their own device. The catalog lists everything there is to find; the
// journal holds the ids found so far.

const STORE = 'riverwood.journal';
export const SECTIONS = ['streets', 'shops', 'birds', 'sights', 'stories', 'rides'];

const STEP_EVERY = 0.4; // seconds between looks at where you are
const STREET_PACES = 25; // metres walked along a street before it counts

export const SIGHTS = {
  fountain: 'The fisherman\'s fountain',
  river: 'The Neuse, running open in midwinter',
  waystones: 'A waystone, humming with old light',
  dragon: 'A frost dragon over the rooftops',
  magician: 'The wandering magician',
  star: 'A star the magician let loose',
  aloft: 'The village from a raven\'s back',
  summit: 'The thin air, half a mile up',
  yule: 'The Yule bonfire',
};

export const BIRDS = { cardinal: 'Cardinal', sparrow: 'Sparrow', jay: 'Blue jay', crow: 'Crow', blackbird: 'Blackbird' };
export const RIDES = { coach: 'By covered coach', wagon: 'On a carter\'s wagon', sleigh: 'By sleigh', boat: 'Down the Neuse by rowboat' };

/** Named streets and paths with at least `least` metres of walking inside the mist. */
export function walkableStreets(world, least = 40) {
  const metres = new Map();
  for (const r of world.layout.roads) {
    if (!r.n) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(L / 10));
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n;
        if (world.boundaryDistance(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f).d > 6) metres.set(r.n, (metres.get(r.n) || 0) + L / n);
      }
    }
  }
  return [...metres].filter(([, m]) => m >= least).map(([n]) => n).sort((a, b) => a.localeCompare(b));
}

export class Journal {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.catalog = Object.fromEntries(SECTIONS.map((s) => [s, []])); // [{ id, label }]
    this.onFound = () => {}; // (section, entry)
    this.clear(false);
    try {
      const raw = JSON.parse(storage.getItem(STORE));
      for (const s of SECTIONS) if (Array.isArray(raw?.[s])) this.found[s] = new Set(raw[s].filter((x) => typeof x === 'string'));
      if (Number.isFinite(raw?.ringBest) && raw.ringBest > 0) this.ringBest = raw.ringBest;
    } catch { /* first visit, private mode, or damaged */ }
  }

  clear(save = true) {
    this.found = Object.fromEntries(SECTIONS.map((s) => [s, new Set()]));
    this.ringBest = null; // seconds
    this.walk = { t: 0, x: null, y: null, street: null, metres: 0 };
    if (save) this.save();
  }

  /** What there is to find in one section: ids with the words to show for them. */
  list(section, entries) {
    this.catalog[section] = entries.map((e) => (typeof e === 'string' ? { id: e, label: e } : e));
  }

  has(section, id) { return this.found[section].has(id); }

  /** Write something down. Returns its entry the first time, null if it is already there or unknown. */
  note(section, id) {
    if (this.found[section].has(id)) return null;
    const entry = this.catalog[section].find((e) => e.id === id);
    if (!entry) return null;
    this.found[section].add(id);
    this.save();
    this.onFound(section, entry);
    return entry;
  }

  /** A finished ring flight. True when it beats the best so far. */
  ringTime(seconds) {
    if (this.ringBest !== null && seconds >= this.ringBest) return false;
    this.ringBest = seconds;
    this.save();
    return true;
  }

  count(section) {
    const all = this.catalog[section];
    return { found: all.filter((e) => this.found[section].has(e.id)).length, all: all.length };
  }

  get empty() { return this.ringBest === null && SECTIONS.every((s) => !this.found[s].size); }

  save() {
    const out = { v: 1, ringBest: this.ringBest };
    for (const s of SECTIONS) out[s] = [...this.found[s]];
    try { this.storage.setItem(STORE, JSON.stringify(out)); } catch { /* private mode */ }
  }

  /**
   * On foot at (x, y): a street goes in once you have walked a little of it.
   * @param {(x: number, y: number) => string|null} streetAt
   */
  onFoot(dt, x, y, streetAt) {
    const w = this.walk;
    if ((w.t += dt) < STEP_EVERY) return;
    w.t = 0;
    const moved = w.x === null ? 0 : Math.hypot(x - w.x, y - w.y);
    w.x = x; w.y = y;
    const street = streetAt(x, y);
    if (street !== w.street) { w.street = street; w.metres = 0; }
    if (!street || moved > 12) return; // a jump by waystone isn't a walk
    w.metres += moved;
    if (w.metres >= STREET_PACES) { this.note('streets', street); w.metres = 0; }
  }

  /** Stop counting until you are back on your feet outdoors. */
  offFoot() { this.walk.x = null; }
}

/** Seconds as m:ss.t */
export function clockTime(s) {
  const t = Math.round(s * 10);
  return `${Math.floor(t / 600)}:${String(Math.floor((t % 600) / 10)).padStart(2, '0')}.${t % 10}`;
}
