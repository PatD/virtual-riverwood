import * as THREE from 'three';
import { mulberry32 } from './data.js';

// Paints the ground: snowfields, slushy cart tracks along the real streets,
// trampled footpaths, frozen ponds and streams, and the muddy market square.
// A second, coarse "blocked" mask records roads, water and buildings so trees
// and props are not planted in the middle of them.

const ROAD_WIDTH = { secondary: 10, primary: 11, tertiary: 9, residential: 7, unclassified: 6, service: 4.5, footway: 1.8, cycleway: 2, path: 1.5, track: 3 };
const SIZE = 4096;
const MASK_RES = 2; // metres per mask cell

export class GroundMap {
  constructor(world) {
    this.world = world;
    this.w = world.maxX - world.minX;
    this.h = world.maxY - world.minY;
    this.canvas = document.createElement('canvas');
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext('2d');
    this.sx = SIZE / this.w;
    this.sy = SIZE / this.h;

    this.maskW = Math.ceil(this.w / MASK_RES);
    this.maskH = Math.ceil(this.h / MASK_RES);
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = this.maskW;
    this.maskCanvas.height = this.maskH;
    this.mctx = this.maskCanvas.getContext('2d');
    this.mctx.fillStyle = '#000';
    this.mctx.fillRect(0, 0, this.maskW, this.maskH);
    this.mask = null;

    this.paintBase();
    this.paintAreas();
    this.paintWater();
    this.paintRoads();
  }

  // layout (x east, y north) -> canvas pixels
  px(x) { return (x - this.world.minX) * this.sx; }
  py(y) { return (this.world.maxY - y) * this.sy; }
  mx(x) { return (x - this.world.minX) / MASK_RES; }
  my(y) { return (this.world.maxY - y) / MASK_RES; }

  path(ctx, pts, close, toX, toY) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(toX(p[0]), toY(p[1])) : ctx.moveTo(toX(p[0]), toY(p[1]))));
    if (close) ctx.closePath();
  }

  stroke(pts, width, color, { alpha = 1, blur = 0, dash = null } = {}) {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.lineWidth = width * this.sx;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (dash) c.setLineDash(dash.map((d) => d * this.sx));
    this.path(c, pts, false, (x) => this.px(x), (y) => this.py(y));
    // Canvas blur filters are very slow on a 4k canvas, so soften edges with a
    // wider, fainter pass underneath instead.
    if (blur) {
      c.globalAlpha = alpha * 0.4;
      c.lineWidth = width * this.sx + blur * 3;
      c.stroke();
      c.globalAlpha = alpha;
      c.lineWidth = width * this.sx;
    }
    c.stroke();
    c.restore();
  }

  fill(pts, color, { alpha = 1, blur = 0 } = {}) {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    this.path(c, pts, true, (x) => this.px(x), (y) => this.py(y));
    if (blur) {
      c.globalAlpha = alpha * 0.4;
      c.strokeStyle = color;
      c.lineWidth = blur * 3;
      c.lineJoin = 'round';
      c.stroke();
      c.globalAlpha = alpha;
    }
    c.fill();
    c.restore();
  }

  block(pts, { close = true, width = 0 } = {}) {
    const m = this.mctx;
    m.save();
    m.fillStyle = m.strokeStyle = '#fff';
    this.path(m, pts, close, (x) => this.mx(x), (y) => this.my(y));
    if (width) { m.lineWidth = width / MASK_RES; m.lineCap = 'round'; m.lineJoin = 'round'; m.stroke(); }
    else m.fill();
    m.restore();
    this.mask = null;
  }

  blockCircle(x, y, r) {
    const m = this.mctx;
    m.fillStyle = '#fff';
    m.beginPath();
    m.arc(this.mx(x), this.my(y), Math.max(r / MASK_RES, 0.6), 0, Math.PI * 2);
    m.fill();
    // Keep the cached mask valid instead of re-reading the whole canvas.
    if (this.mask) {
      const rr = Math.max(r / MASK_RES, 0.6), ci = this.mx(x), cj = this.my(y);
      for (let j = Math.floor(cj - rr); j <= Math.ceil(cj + rr); j++)
        for (let i = Math.floor(ci - rr); i <= Math.ceil(ci + rr); i++)
          if (i >= 0 && j >= 0 && i < this.maskW && j < this.maskH && (i - ci) ** 2 + (j - cj) ** 2 <= rr * rr) this.mask[(j * this.maskW + i) * 4] = 255;
    }
  }

  isBlocked(x, y) {
    if (!this.mask) this.mask = this.mctx.getImageData(0, 0, this.maskW, this.maskH).data;
    const i = Math.floor(this.mx(x)), j = Math.floor(this.my(y));
    if (i < 0 || j < 0 || i >= this.maskW || j >= this.maskH) return true;
    return this.mask[(j * this.maskW + i) * 4] > 100;
  }

  // ---------- painting ----------
  paintBase() {
    const c = this.ctx;
    c.fillStyle = '#f6f8fb';
    c.fillRect(0, 0, SIZE, SIZE);
    const rand = mulberry32(7);
    // Broad drifts: soft blue-grey and warm-white blotches.
    for (let i = 0; i < 1800; i++) {
      const x = rand() * SIZE, y = rand() * SIZE, r = 20 + rand() * 120;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const cool = rand() < 0.55;
      g.addColorStop(0, cool ? 'rgba(196,210,228,0.16)' : 'rgba(255,255,255,0.4)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Fine speckle: tufts of dead grass and stones poking through.
    for (let i = 0; i < 25000; i++) {
      const x = rand() * SIZE, y = rand() * SIZE;
      c.fillStyle = rand() < 0.7 ? 'rgba(150,140,120,0.18)' : 'rgba(110,115,120,0.18)';
      c.fillRect(x, y, 1 + rand() * 1.5, 1 + rand() * 1.5);
    }
  }

  paintAreas() {
    for (const a of this.world.layout.areas) {
      switch (a.k) {
        case 'parking':
          // The market square: trodden mud and straw.
          this.fill(a.pts, '#a39684', { blur: 2 });
          this.fill(a.pts, '#8d8070', { alpha: 0.5, blur: 6 });
          break;
        case 'swimming_pool':
          this.fill(a.pts, '#c3d8e4');
          this.fill(a.pts, '#9fbccd', { alpha: 0.5, blur: 3 });
          this.block(a.pts);
          break;
        case 'playground':
        case 'pitch':
          this.fill(a.pts, '#dcdcd8', { alpha: 0.8, blur: 4 });
          break;
        case 'school':
          this.fill(a.pts, '#e2e3e3', { alpha: 0.6, blur: 8 });
          break;
        default:
          break;
      }
    }
  }

  paintWater() {
    const L = this.world.layout;
    for (const w of L.water) {
      if (w.pts.length < 3) continue;
      this.fill(w.pts, '#a9c3d2');
      this.fill(w.pts, '#7f9fb3', { alpha: 0.45, blur: 10 });
      this.block(w.pts);
    }
    const R = this.world.river;
    if (R) {
      // Wet, dark gravel and rimed stones along the open river; the water mesh covers the rest.
      this.fill(R.polygon(5, 2), '#cdd5d8', { blur: 4 });
      this.fill(R.polygon(2, 2), '#8e9594', { alpha: 0.8, blur: 3 });
      this.fill(R.polygon(0, 2), '#4c5a5e');
      this.block(R.polygon(2, 2));
    }
    for (const w of L.waterways) {
      if (w.t === 'river' && R) continue;
      const width = w.t === 'river' ? 16 : w.t === 'stream' ? 3 : 2;
      this.stroke(w.pts, width + 3, '#d4dee6', { blur: 2 });
      this.stroke(w.pts, width, '#5d7485', { alpha: 0.9 });
      this.stroke(w.pts, width * 0.5, '#8aa5b6', { alpha: 0.6 });
      this.block(w.pts, { close: false, width: width + 2 });
    }
  }

  paintRoads() {
    const roads = this.world.layout.roads;
    const order = ['footway', 'cycleway', 'path', 'service', 'unclassified', 'residential', 'tertiary', 'secondary', 'primary'];
    const sorted = roads.slice().sort((a, b) => order.indexOf(a.t) - order.indexOf(b.t));
    // Pass 1: dirty-snow verges.
    for (const r of sorted) {
      const w = ROAD_WIDTH[r.t] ?? 3;
      if (w < 3) {
        this.stroke(r.pts, w + 1, '#d5d6d6', { blur: 2 });
        this.stroke(r.pts, w, '#c9c6c0', { alpha: 0.8 });
      } else {
        this.stroke(r.pts, w + 2.5, '#d0ccc4', { blur: 3 });
      }
    }
    // Pass 2: churned slush, then wheel ruts, then a packed crown.
    for (const r of sorted) {
      const w = ROAD_WIDTH[r.t] ?? 3;
      if (w < 3) continue;
      this.stroke(r.pts, w, '#b9b0a3');
      this.stroke(r.pts, w * 0.72, '#8c7c68', { alpha: 0.75, blur: 1 });
      this.stroke(r.pts, w * 0.46, '#c4bcb0', { blur: 1 });
      this.stroke(r.pts, w * 0.12, '#a89c8c', { alpha: 0.4 });
      this.block(r.pts, { close: false, width: w });
    }
  }

  texture() {
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    return tex;
  }
}

export { ROAD_WIDTH };
