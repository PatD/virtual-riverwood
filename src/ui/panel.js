// One parchment panel for everything that needs reading or choosing: settings,
// the journal, a finished photograph, a carved story. Only one is open at a time.

/** Make an element: el('p', { className: 'x', textContent: 'y' }, child, child). */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') || k === 'role' || k === 'for') node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

export class Panel {
  constructor(root) {
    this.root = root;
    this.open = false;
    this.name = null;
    this.onOpen = () => {};
    this.onClose = () => {}; // (name) once it has gone
    this.sheet = el('div', { className: 'sheet', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 });
    root.append(this.sheet);
    // A click on the dark surround closes it, like clicking away from a page.
    root.addEventListener('click', (e) => { if (e.target === root) this.close(); });
    // Keys typed in here (arrows on a slider, letters) aren't meant for the walk.
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
      if (e.key === 'Tab') this.keepFocus(e);
    });
  }

  /**
   * @param {string} name which panel this is
   * @param {string} title its heading
   * @param {(Node|null)[]} content
   * @param {{closeLabel?: string, onClose?: () => void}} [o]
   */
  show(name, title, content, { closeLabel = 'Done', onClose = null } = {}) {
    const fresh = !this.open;
    this.name = name;
    this.after = onClose;
    this.sheet.className = `sheet ${name}`;
    this.sheet.setAttribute('aria-label', title);
    const done = el('button', { type: 'button', className: 'done', textContent: closeLabel });
    done.addEventListener('click', () => this.close());
    this.sheet.replaceChildren(el('h2', { textContent: title }), el('div', { className: 'body' }, ...content), el('div', { className: 'foot' }, done));
    this.sheet.scrollTop = 0;
    this.root.hidden = false;
    if (fresh) { this.open = true; this.back = document.activeElement; this.onOpen(name); }
    this.sheet.focus({ preventScroll: true });
  }

  close() {
    if (!this.open) return;
    const { name, after } = this;
    this.open = false;
    this.name = null;
    this.root.hidden = true;
    this.back?.focus?.({ preventScroll: true });
    after?.();
    this.onClose(name);
  }

  keepFocus(e) {
    const all = [...this.sheet.querySelectorAll('button, input, a[href], summary')].filter((n) => !n.disabled && n.offsetParent);
    if (!all.length) return;
    const first = all[0], last = all.at(-1), at = document.activeElement;
    if (e.shiftKey && (at === first || at === this.sheet)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  }
}
