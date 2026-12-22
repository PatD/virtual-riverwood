import { el } from './panel.js';
import { QUALITY, RANGES } from '../settings.js';

let ids = 0;

function slider(settings, name, label, show) {
  const [min, max, step] = RANGES[name];
  const id = `set-${name}-${ids++}`;
  const out = el('output', { textContent: show(settings.get(name)) });
  out.htmlFor = id;
  const input = el('input', { type: 'range', id, min, max, step });
  input.value = settings.get(name);
  input.setAttribute('aria-valuetext', out.textContent);
  input.addEventListener('input', () => {
    settings.set(name, Number(input.value));
    out.textContent = show(settings.get(name));
    input.setAttribute('aria-valuetext', out.textContent);
  });
  return el('div', { className: 'row' }, el('label', { for: id, textContent: label }), input, out);
}

function toggle(label, hint, on, change) {
  const id = `set-toggle-${ids++}`;
  const input = el('input', { type: 'checkbox', id, checked: on });
  input.addEventListener('change', () => change(input.checked));
  return el('div', { className: 'row check' }, input, el('label', { for: id }, label, el('small', { textContent: hint })));
}

/**
 * The settings menu's contents.
 * @param {import('../settings.js').Settings} settings
 * @param {{touch: boolean, baseFov: number, yule: number|null, again: () => void}} o
 *   `yule` is the year whose Yule week it is, or null; `again` redraws the menu.
 */
export function settingsContent(settings, { touch, baseFov, yule, again }) {
  const group = `quality-${ids++}`;
  const quality = el('fieldset', { className: 'choices' }, el('legend', { textContent: 'Picture' }));
  for (const [key, q] of Object.entries(QUALITY)) {
    const input = el('input', { type: 'radio', name: group, value: key, checked: settings.get('quality') === key });
    input.addEventListener('change', () => { if (input.checked) settings.set('quality', key); });
    quality.append(el('label', {}, input, el('span', {}, q.label, el('small', { textContent: q.hint }))));
  }
  const reset = el('button', { type: 'button', className: 'quiet', textContent: 'Put everything back as it was' });
  reset.addEventListener('click', () => { settings.reset(); again(); });
  return [
    slider(settings, 'look', touch ? 'Look speed' : 'Mouse speed', (v) => `${Math.round(v * 100)}%`),
    slider(settings, 'fov', 'Field of view', (v) => `${baseFov + v}°`),
    slider(settings, 'volume', 'Volume', (v) => `${Math.round(v * 100)}%`),
    toggle('Head bob', 'The view sways as you walk', settings.get('bob'), (on) => settings.set('bob', on)),
    yule ? toggle('Yule decorations', 'Wreaths, candles and a bonfire, December 20th to 26th', settings.get('yuleOff') !== yule, (on) => settings.set('yuleOff', on ? 0 : yule)) : null,
    quality,
    reset,
  ];
}
