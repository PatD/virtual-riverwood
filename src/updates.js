// Getting a newly published version to people who already have the site cached.
// The service worker serves the saved copy first, so a visit after a merge starts
// on the old version, fetches the new one behind the scenes, and then switches.
// Before a walk begins, that switch is an unnoticed reload. Mid-walk it waits for
// the player, because a reload would send them back to the start.

const CHECK_EVERY = 60 * 60e3; // for tabs and installed apps left open
const LONG_AWAY = 30 * 60e3;   // after this long out of sight, the walk is over
const SETTLE = 2 * 60e3;       // time for a download to finish after coming back

export class Updates {
  /**
   * @param {object} o
   * @param {() => void} o.reload
   * @param {() => void} o.offer  show the "new version" button
   * @param {() => number} [o.now]
   */
  constructor({ reload, offer, now = Date.now }) {
    Object.assign(this, { reload, offer, now });
    this.walking = false;     // true once the player has entered the village
    this.pending = false;     // a new version is installed and waiting for a reload
    this.hiddenAt = null;
    this.freshUntil = -Infinity;
  }

  /** The new version is downloaded and in place. */
  ready() {
    this.pending = true;
    this.apply();
  }

  hidden() { this.hiddenAt = this.now(); }

  shown() {
    if (this.hiddenAt !== null && this.now() - this.hiddenAt >= LONG_AWAY) this.freshUntil = this.now() + SETTLE;
    this.hiddenAt = null;
    if (this.pending) this.apply();
  }

  apply() {
    if (!this.walking || (this.hiddenAt === null && this.now() < this.freshUntil)) this.reload();
    else this.offer();
  }
}

/** Look for a new version whenever the page comes back into view, and hourly. */
export function keepChecking(registration, updates, doc = document) {
  const check = () => { if (navigator.onLine) registration?.update().catch(() => { /* offline, or mid-deploy */ }); };
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) { updates.hidden(); return; }
    updates.shown();
    check();
  });
  setInterval(check, CHECK_EVERY);
}
