// The loading bar. Building the village keeps the page too busy to move a bar
// in small steps, so each stage starts one long glide lasting as long as the
// stage is expected to take. The browser carries the glide out by itself, even
// while the page is busy. How fast this device turned out to be is remembered,
// so the next visit's bar keeps better time.

const KEY = 'riverwood.pace';
const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class LoadingBar {
  /**
   * @param {HTMLElement} bar @param {HTMLElement} text
   * @param {{ms:number, says:string}[]} stages in order, with the time each takes at pace 1
   */
  constructor(bar, text, stages, { now = () => performance.now(), store = globalThis.localStorage } = {}) {
    Object.assign(this, { bar, text, stages, now, store });
    this.total = stages.reduce((s, x) => s + x.ms, 0);
    this.at = -1;
    try { this.pace = within(parseFloat(store.getItem(KEY)) || 1, 0.2, 10); } catch { this.pace = 1; }
    this.began = null;
  }

  /** The current stage is over; glide through the next one. Only finish() fills the bar. */
  next() {
    const t = this.now();
    if (this.began === null) this.began = t;
    this.at++;
    const s = this.stages[this.at];
    const done = this.stages.slice(0, this.at).reduce((n, x) => n + x.ms, 0);
    // Once a few stages are in, trust this visit over the last one.
    if (done > this.total * 0.2) this.pace = within((t - this.began) / done, 0.2, 10);
    this.text.textContent = s.says;
    this.bar.style.transition = `transform ${Math.round(s.ms * this.pace * 1.1)}ms cubic-bezier(0.3, 0.5, 0.6, 1)`;
    this.bar.style.transform = `scaleX(${(((done + s.ms) / this.total) * 0.97).toFixed(3)})`;
  }

  /** Everything is ready: fill the bar. */
  finish(says) {
    this.pace = within((this.now() - this.began) / this.total, 0.2, 10);
    try { this.store.setItem(KEY, this.pace.toFixed(2)); } catch { /* private browsing */ }
    this.text.textContent = says;
    this.bar.style.transition = 'transform 0.4s ease-out';
    this.bar.style.transform = 'scaleX(1)';
  }
}
