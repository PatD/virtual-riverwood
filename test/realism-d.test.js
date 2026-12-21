import { describe, expect, it } from 'vitest';
import { isOpen, formatHour, doorOpen, nextOpening, hoursFor } from '../src/world/hours.js';
import { TOPICS, opening, reply, compass, partOfDay } from '../src/life/dialogue.js';

describe('opening hours', () => {
  it('knows when shops are open, including past midnight', () => {
    expect(isOpen('bakery', 7)).toBe(true);
    expect(isOpen('bakery', 16)).toBe(false);
    expect(isOpen('tavern', 23.5)).toBe(true);
    expect(isOpen('tavern', 1.5)).toBe(true);
    expect(isOpen('tavern', 3)).toBe(false);
    expect(isOpen('unknown', 12)).toBe(true);
    expect(hoursFor('unknown')).toEqual([9, 18]);
  });
  it('formats hours', () => {
    expect(formatHour(0)).toBe('12 AM');
    expect(formatHour(8)).toBe('8 AM');
    expect(formatHour(12)).toBe('12 PM');
    expect(formatHour(26)).toBe('2 AM');
  });
  it('a shared door is open if any business behind it is', () => {
    const s = [{ theme: 'bakery' }, { theme: 'tavern' }];
    expect(doorOpen(s, 20)).toBe(true);
    expect(doorOpen([{ theme: 'bakery' }], 20)).toBe(false);
    expect(nextOpening([{ theme: 'bakery' }, { theme: 'post' }], 20)).toBe(6);
  });
});

describe('dialogue', () => {
  const npc = { seed: 12.3, role: 'villager', street: 'Manning Drive', name: 'Ylva' };
  const ctx = (o = {}) => ({ hour: 10, weather: { snow: 0.2, clouds: 0.5 }, places: [], shop: null, ...o });

  it('offers topics ending in farewell', () => {
    expect(TOPICS.at(-1).id).toBe('bye');
    expect(TOPICS.length).toBeGreaterThanOrEqual(3);
  });
  it('greets differently the second time', () => {
    const first = opening({ ...npc, met: 0 }, ctx());
    const again = opening({ ...npc, met: 1 }, ctx());
    expect(first).not.toEqual(again);
    expect(again).toMatch(/again|Twice|Still/);
  });
  it('talks about the weather it is having', () => {
    expect(reply(npc, 'chat', ctx({ weather: { snow: 0.9 } }))).toMatch(/[Ss]now|digging/);
    expect(reply(npc, 'chat', ctx({ weather: { fog: 0.8 } }))).toMatch(/mist|[Ff]og/);
  });
  it('gives directions to real nearby businesses and says if they are shut', () => {
    const places = [
      { name: 'Food Lion', dx: 0, dy: 300, dist: 300, open: true, opens: '7 AM' },
      { name: 'Brown Bag Bagels', dx: -150, dy: 0, dist: 150, open: false, opens: '6 AM' },
    ];
    const s = reply(npc, 'around', ctx({ places }));
    expect(s).toContain('Food Lion');
    expect(s).toContain('north');
    expect(s).toContain('shut until 6 AM');
  });
  it('answers about their work by role, and shopkeepers give their hours', () => {
    expect(reply({ ...npc, role: 'knight' }, 'work', ctx())).toMatch(/Watch|[Pp]atrol/);
    expect(reply(npc, 'work', ctx({ shop: { title: 'The Bakery', hours: '6 AM to 3 PM' } }))).toContain('6 AM to 3 PM');
  });
  it('compass and part of day', () => {
    expect(compass(0, 1)).toBe('north');
    expect(compass(1, 0)).toBe('east');
    expect(compass(-1, -1)).toBe('south-west');
    expect(partOfDay(6)).toBe('morning');
    expect(partOfDay(22)).toBe('night');
  });
});
