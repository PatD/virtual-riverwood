// Netlify's free plan pins its own badge to the bottom right corner of the
// page. The badge stays; the clock and the touch buttons move up out of its
// way, by setting --badge to the height it takes up (0 when there is none).

const SELECTOR = '#nl-badge-frame';

/** Height in pixels to keep clear at the bottom of the window for a badge with this box. */
export function badgeClearance(rect, viewW, viewH) {
  if (!rect || rect.width < 8 || rect.height < 8) return 0;
  // Only a badge in the bottom right quarter is in the way of anything.
  if (rect.left + rect.width / 2 < viewW / 2 || rect.top + rect.height / 2 < viewH / 2) return 0;
  return Math.max(0, Math.min(viewH / 3, Math.ceil(viewH - rect.top)));
}

export function makeRoomForBadge(root = document.documentElement) {
  let frame = null, sizes = null, last = -1;
  const measure = () => {
    const shown = frame?.isConnected && getComputedStyle(frame).display !== 'none';
    const h = shown ? badgeClearance(frame.getBoundingClientRect(), window.innerWidth, window.innerHeight) : 0;
    if (h !== last) { last = h; root.style.setProperty('--badge', `${h}px`); }
  };
  const look = () => {
    const f = document.querySelector(SELECTOR);
    if (f !== frame) {
      frame = f;
      sizes?.disconnect();
      if (f) { sizes = new ResizeObserver(measure); sizes.observe(f); f.addEventListener('load', measure); }
    }
    measure();
  };
  // The badge is added to <body> by a script of theirs, some time after load.
  new MutationObserver(look).observe(document.body, { childList: true, attributes: true, subtree: false });
  window.addEventListener('resize', measure);
  window.addEventListener('load', look);
  look();
  // It may slide or fade in; look again a few times after that.
  for (const ms of [1000, 3000, 8000]) setTimeout(look, ms);
}
