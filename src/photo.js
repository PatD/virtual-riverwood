import { el } from './ui/panel.js';

// Photo mode: the display clears away, the wheel zooms, and a click takes a
// picture at a higher resolution than the screen. The picture is laid out as a
// postcard, to save, or to share from a phone. Nothing leaves the device.

export const ZOOM = { min: 1, max: 6 };
const LONG_SIDE = 2560, LONG_SIDE_TOUCH = 1920; // pixels
const MARGIN = 0.05; // of the window, outside the frame (matches .frame in the style sheet)

/** The camera's vertical field of view, zoomed: twice the zoom makes things twice as big. */
export function zoomedFov(fov, zoom) {
  return (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / zoom) * 180) / Math.PI;
}

/** Size to draw a picture at: the window's shape, with a long side of `long` or the screen's own if larger. */
export function shotSize(w, h, long) {
  const k = Math.max(1, long / Math.max(w, h));
  return [Math.round(w * k), Math.round(h * k)];
}

/** A file name that says what and where: "riverwood-payton-drive.jpg". */
export function fileName(place, ext = 'jpg') {
  const slug = (place || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${['riverwood', slug].filter(Boolean).join('-')}.${ext}`;
}

/** The picture set on a postcard: a pale border, and Riverwood's name and the place beneath. */
export function postcard(picture, { place, greeting = '' }) {
  const wide = picture.width >= picture.height;
  const W = wide ? 1800 : 1300, edge = Math.round(W * 0.03);
  const pw = W - edge * 2, ph = Math.round((pw * picture.height) / picture.width);
  const strip = 214, H = edge + ph + strip;
  const c = el('canvas', { width: W, height: H });
  const g = c.getContext('2d');
  g.fillStyle = '#efe8d6';
  g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture, edge, edge, pw, ph);
  g.strokeStyle = 'rgba(60, 42, 24, 0.5)'; g.lineWidth = 2;
  g.strokeRect(edge, edge, pw, ph);

  const top = edge + ph, left = edge + 6;
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = '#33241a';
  g.font = '600 74px Cinzel, serif';
  g.fillText('Riverwood', left, top + 92);
  g.font = 'italic 34px Alegreya, serif';
  g.fillStyle = '#6a5540';
  const line = [place, 'Clayton, North Carolina'].filter(Boolean).join(', ');
  g.fillText(line, left, top + 142, W - edge * 2 - 220);
  // The licence for the map asks for a credit wherever a picture of it goes.
  g.font = '20px Alegreya, serif';
  g.fillText('Map data © OpenStreetMap contributors', left, top + 184);
  if (greeting) {
    g.textAlign = 'right';
    g.fillStyle = '#7a2a1c';
    g.font = 'italic 42px Alegreya, serif';
    g.fillText(greeting, W - edge - 190, top + 88, W * 0.32);
  }
  snowflake(g, W - edge - 78, top + 102, 62);
  return c;
}

function snowflake(g, x, y, r) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = '#7a2a1c'; g.lineWidth = 5; g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(0, -r);
    for (const [at, len] of [[0.45, 0.26], [0.72, 0.18]]) {
      g.moveTo(-r * len, -r * (at + len)); g.lineTo(0, -r * at); g.lineTo(r * len, -r * (at + len));
    }
    g.stroke();
    g.rotate(Math.PI / 3);
  }
  g.restore();
}

export class PhotoMode {
  /**
   * @param {object} o
   * @param {HTMLCanvasElement} o.canvas the game's canvas
   * @param {import('three').WebGLRenderer} o.renderer
   * @param {() => void} o.resized called whenever the drawing size changes
   * @param {import('./ui/panel.js').Panel} o.panel
   * @param {boolean} o.touch
   * @param {() => {place: string, greeting: string}} o.caption
   * @param {() => void} o.onShutter
   */
  constructor({ canvas, renderer, resized, panel, touch, caption, onShutter }) {
    Object.assign(this, { canvas, renderer, resized, panel, touch, caption, onShutter });
    this.root = document.getElementById('photo');
    this.active = false;
    this.zoom = 1;
    this.wanted = false; // a picture is due after the next frame is drawn
    this.root.querySelector('.hint').textContent = 'Click to take the picture. Scroll to zoom. P to put the camera away.';
    window.addEventListener('wheel', (e) => { if (this.active && !panel.open) this.zoomBy(Math.exp(-e.deltaY * 0.0012)); }, { passive: true });
    for (const b of this.root.querySelectorAll('[data-photo]')) {
      const act = { out: () => this.zoomBy(1 / 1.25), in: () => this.zoomBy(1.25), shoot: () => this.shoot(), leave: () => this.leave() }[b.dataset.photo];
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); act(); });
    }
  }

  enter() {
    if (this.active) return;
    this.active = true;
    this.zoom = 1;
    this.root.hidden = false;
    document.body.classList.add('photographing');
  }

  leave() {
    if (!this.active) return;
    this.active = this.wanted = false;
    this.zoom = 1;
    this.root.hidden = true;
    document.body.classList.remove('photographing');
  }

  zoomBy(k) { this.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, this.zoom * k)); }

  /** Keys while the camera is up. Walking still works, so you can step back for a better view. */
  key(code) {
    if (!this.active) return false;
    if (code === 'KeyP' || code === 'Escape') this.leave();
    else if (code === 'Enter') this.shoot();
    else if (code === 'Equal' || code === 'NumpadAdd') this.zoomBy(1.15);
    else if (code === 'Minus' || code === 'NumpadSubtract') this.zoomBy(1 / 1.15);
    return true;
  }

  shoot() { if (this.active) this.wanted = true; }

  /** Called right after each frame; `draw` draws that same frame again at whatever size is set. */
  afterFrame(draw) {
    if (!this.wanted) return;
    this.wanted = false;
    const picture = this.capture(draw);
    this.root.classList.remove('flash');
    void this.root.offsetWidth;
    this.root.classList.add('flash');
    this.onShutter();
    this.develop(picture);
  }

  capture(draw) {
    const r = this.renderer, ratio = r.getPixelRatio();
    const w = window.innerWidth, h = window.innerHeight;
    const now = [Math.round(w * ratio), Math.round(h * ratio)];
    const [W, H] = shotSize(now[0], now[1], this.touch ? LONG_SIDE_TOUCH : LONG_SIDE);
    r.setPixelRatio(1);
    r.setSize(W, H, false);
    this.resized();
    draw();
    // Copy it out before the browser clears the canvas, keeping what was in the frame.
    const cw = Math.round(W * (1 - MARGIN * 2)), ch = Math.round(H * (1 - MARGIN * 2));
    const picture = el('canvas', { width: cw, height: ch });
    picture.getContext('2d').drawImage(this.canvas, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, cw, ch);
    r.setPixelRatio(ratio);
    r.setSize(w, h);
    this.resized();
    draw();
    return picture;
  }

  /** Show the finished postcard, with ways to keep it. */
  develop(picture) {
    const caption = this.caption();
    const card = postcard(picture, caption);
    card.className = 'print';
    card.setAttribute('role', 'img');
    card.setAttribute('aria-label', `Postcard of Riverwood, ${caption.place || 'Clayton'}`);
    const button = (label, cls, fn) => { const b = el('button', { type: 'button', className: cls, textContent: label }); b.addEventListener('click', () => fn(b)); return b; };
    const actions = el('div', { className: 'actions' },
      button('Save postcard', 'main', () => save(card, fileName(caption.place))),
      canShare() ? button('Share', 'main', (b) => share(card, fileName(caption.place), b)) : null,
      button('Save without the caption', 'quiet', () => save(picture, fileName(`${caption.place || ''} plain`))),
      button('Put the camera away', 'quiet', () => { this.leave(); this.panel.close(); }));
    this.panel.show('photo-print', 'Your postcard', [card, actions], { closeLabel: 'Take another' });
  }
}

const toBlob = (canvas) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('empty picture'))), 'image/jpeg', 0.92));

async function save(canvas, name) {
  const url = URL.createObjectURL(await toBlob(canvas));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function canShare() {
  if (typeof navigator === 'undefined' || !navigator.canShare || !window.matchMedia('(pointer: coarse)').matches) return false;
  try { return navigator.canShare({ files: [new File([''], 'x.jpg', { type: 'image/jpeg' })] }); } catch { return false; }
}

async function share(canvas, name, button) {
  try { await navigator.share({ files: [new File([await toBlob(canvas)], name, { type: 'image/jpeg' })], title: 'Riverwood' }); } catch (e) {
    if (e.name !== 'AbortError') button.textContent = 'Sharing did not work. Try Save.';
  }
}
