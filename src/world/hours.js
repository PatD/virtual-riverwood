// Opening hours for each kind of business. Closing hours past 24 run past
// midnight (the tavern keeps going until 2 AM).

const HOURS = {
  tavern: [11, 26], market: [7, 22], bakery: [6, 15], sweets: [12, 21], apothecary: [9, 20],
  healer: [8, 17], vet: [8, 18], bath: [9, 19], wash: [7, 19], store: [6, 23], counting: [9, 17],
  post: [9, 17], dance: [15, 22], nursery: [7, 18], weaver: [9, 17], hall: [8, 16],
};

export function hoursFor(theme) {
  return HOURS[theme] || [9, 18];
}

export function isOpen(theme, hour) {
  const [o, c] = hoursFor(theme);
  const h = ((hour % 24) + 24) % 24;
  return c > 24 ? h >= o || h < c - 24 : h >= o && h < c;
}

/** "8 AM", "12 PM", "2 AM". */
export function formatHour(h) {
  const x = Math.floor(((h % 24) + 24) % 24);
  return `${x % 12 || 12} ${x < 12 ? 'AM' : 'PM'}`;
}

/** Open if any business behind this door is open. sections: [{ theme }]. */
export function doorOpen(sections, hour) {
  return !sections?.length || sections.some((s) => isOpen(s.theme, hour));
}

/** When the next business behind this door opens, as an hour. */
export function nextOpening(sections, hour) {
  let best = null, bestWait = Infinity;
  for (const s of sections || []) {
    const [o] = hoursFor(s.theme);
    const wait = (o - hour + 24) % 24;
    if (wait < bestWait) { bestWait = wait; best = o; }
  }
  return best;
}
