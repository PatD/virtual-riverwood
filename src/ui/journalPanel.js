import { el } from './panel.js';
import { SECTIONS, clockTime } from '../journal.js';

const HEADINGS = { streets: 'Streets walked', shops: 'Shops visited', birds: 'Birds spotted', sights: 'Sights seen', stories: 'Stories read', rides: 'Rides taken' };
// Hints for what is still missing; streets and shops are simply counted.
const HINTS = {
  birds: 'Watch the fences, the ridges and the snow by the doors.',
  sights: 'Stand still, look up, and follow strange lights.',
  stories: 'Look for tall carved boards with a lantern over them.',
  rides: 'Step up to a carriage as it passes, or find the boatman at a jetty.',
};

/** The journal's pages. `again` redraws them after starting afresh. */
export function journalContent(journal, { again }) {
  const pages = [];
  for (const s of SECTIONS) {
    const { found, all } = journal.count(s);
    const have = journal.catalog[s].filter((e) => journal.has(s, e.id));
    const list = have.length ? el('ul', {}, ...have.map((e) => el('li', { textContent: e.label }))) : null;
    const missing = found < all ? el('p', { className: 'missing', textContent: HINTS[s] || (found ? `${all - found} still to find.` : 'None yet.') }) : null;
    const page = el('details', { className: 'page' },
      el('summary', {}, el('span', { textContent: HEADINGS[s] }), el('span', { className: 'tally', textContent: `${found} of ${all}` })),
      list, missing);
    page.open = found > 0 && have.length <= 9;
    pages.push(page);
  }
  const best = journal.ringBest;
  pages.push(el('p', { className: 'best' }, el('span', { textContent: 'Fastest raven ring flight' }), el('span', { className: 'tally', textContent: best === null ? 'Not flown yet' : clockTime(best) })));
  if (!journal.empty) {
    const fresh = el('button', { type: 'button', className: 'quiet', textContent: 'Start a new journal' });
    let sure = false;
    fresh.addEventListener('click', () => {
      if (!sure) { sure = true; fresh.textContent = 'This erases everything above. Press again to do it.'; return; }
      journal.clear();
      again();
    });
    pages.push(fresh);
  }
  return pages;
}
