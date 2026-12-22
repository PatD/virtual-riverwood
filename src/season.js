// Yule comes to the village for one week a year: December 20th to 26th by the
// calendar in Clayton, wherever the visitor happens to be.

const CLAYTON = 'America/New_York';

/** The date in Clayton as { year, month, day }. */
export function claytonDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: CLAYTON, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** The year whose Yule it is right now, or null outside December 20th to 26th. */
export function yuleYear(now = new Date()) {
  const { year, month, day } = claytonDate(now);
  return month === 12 && day >= 20 && day <= 26 ? year : null;
}
