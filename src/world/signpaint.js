import { mulberry32 } from './rand.js';

// Painting the street signs' shared sheet of weathered, carved timber, pixel by
// pixel. Only numbers go in and out, so it can run on a spare processor core
// (see painter.js). The layout and the lettering come from streetsigns.js.

export const PAD = 6;
export const POST_CELL = [128, 1024]; // weathered vertical-grain timber for posts and board edges

function noise1(seed) {
  const r = mulberry32(seed), v = Array.from({ length: 257 }, () => r());
  return (t) => { const i = Math.floor(t) & 255, f = t - Math.floor(t), u = f * f * (3 - 2 * f); return v[i] * (1 - u) + v[i + 1] * u; };
}

/**
 * @param {object} o
 * @param {number} o.W @param {number} o.H sheet size
 * @param {Map<string, {x:number, y:number, w:number, h:number}>} o.cells the boards on it
 * @param {{name:string, lift:number}[]} o.panels boards of paler wood
 * @param {Uint8ClampedArray} o.cut how deep each pixel is carved (RGBA, red counts)
 * @returns {{col, normal, rough}} RGBA pixels
 */
export function signPixels({ W, H, cells, panels, cut }) {
  const h = new Float32Array(W * H).fill(0.8);
  const col = new Uint8ClampedArray(W * H * 4);
  const grainN = noise1(11), crackR = mulberry32(5), mossN = noise1(23), tone = noise1(31);
  // Paint timber everywhere (cells, the post cell and the padding, so mipmaps bleed wood, not black).
  // Board grain runs along x; the post cell's grain runs along y.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const post = x < POST_CELL[0] + PAD && y < POST_CELL[1] + PAD;
    const along = post ? y : x, across = post ? x * 3 : y * 3;
    const ring = grainN(across * 0.09 + grainN(along * 0.004 + across * 0.01) * 6);
    const streak = grainN(across * 0.6 + 50 + along * 0.002);
    const i = y * W + x;
    h[i] = 0.78 + ring * 0.09 - streak * 0.06;
    // Silvered, sun-bleached grey-brown with darker late wood and old water stains.
    const t = tone(x * 0.004 + y * 0.003), stain = tone(x * 0.013 + 90 + y * 0.021) * tone(y * 0.011 + 40 + x * 0.007);
    const k = (0.68 + ring * 0.36 - streak * 0.18) * (1 - Math.max(0, stain - 0.3) * 0.7);
    const grey = 0.35 + t * 0.4; // how far the sun has silvered it
    col[i * 4] = (120 * (1 - grey) + 128 * grey) * k; col[i * 4 + 1] = (96 * (1 - grey) + 122 * grey) * k; col[i * 4 + 2] = (72 * (1 - grey) + 112 * grey) * k; col[i * 4 + 3] = 255;
  }
  for (const { name, lift } of panels) {
    const c = cells.get(name);
    for (let y = c.y - PAD; y < c.y + c.h + PAD; y++) for (let i = (y * W + c.x - PAD) * 4; i < (y * W + c.x + c.w + PAD) * 4; i++) if (i % 4 < 3) col[i] *= lift;
  }
  // Checks and splits along the grain.
  const crack = (x0, y0, len, horizontal, wMax) => {
    for (let s = 0; s < len; s++) {
      const x = Math.round(horizontal ? x0 + s : x0 + Math.sin(s * 0.05) * 1.5), y = Math.round(horizontal ? y0 + Math.sin(s * 0.05) * 1.5 : y0 + s);
      const taper = Math.sin((s / len) * Math.PI);
      for (let d = 0; d < Math.max(1, wMax * taper); d++) {
        const i = horizontal ? (y + d) * W + x : y * W + x + d;
        if (i < 0 || i >= W * H) continue;
        h[i] = 0.35; col[i * 4] *= 0.4; col[i * 4 + 1] *= 0.4; col[i * 4 + 2] *= 0.4;
      }
    }
  };
  for (let k = 0; k < 14; k++) crack(crackR() * POST_CELL[0], crackR() * POST_CELL[1], 80 + crackR() * 300, false, 2);
  for (const c of cells.values()) {
    for (let k = 0; k < 2 + Math.floor(crackR() * 3); k++) {
      const len = 40 + crackR() * c.w * 0.5;
      const edge = crackR() < 0.5;
      crack(edge ? c.x + (crackR() < 0.5 ? 0 : c.w - len) : c.x + crackR() * (c.w - len), c.y + 4 + crackR() * (c.h - 8), len, true, 2.5);
    }
  }
  // Carve the letters: lower the wood, darken the grooves with old grime, and
  // leave a faint pale wear on the lips where hands and weather rubbed them.
  for (let i = 0; i < W * H; i++) {
    const v = cut[i * 4] / 255;
    if (!v) continue;
    h[i] -= v * 0.62;
    const dark = 1 - v * 0.72;
    col[i * 4] *= dark; col[i * 4 + 1] *= dark * 0.97; col[i * 4 + 2] *= dark * 0.94;
  }
  // Rounded, worn board edges; lichen and damp creeping up from the bottom edge.
  for (const c of cells.values()) {
    const r = mulberry32(c.x * 7 + c.y);
    for (let y = c.y - PAD; y < c.y + c.h + PAD; y++) for (let x = c.x - PAD; x < c.x + c.w + PAD; x++) {
      const i = y * W + x;
      const e = Math.min(x - c.x, c.x + c.w - 1 - x, y - c.y, c.y + c.h - 1 - y);
      if (e < 6) h[i] -= (6 - Math.max(0, e)) * 0.04;
      const fromBottom = (c.y + c.h - y) / c.h;
      const m = mossN(x * 0.05 + y * 0.09) * (1 - fromBottom) - 0.62;
      if (m > 0) { const k = Math.min(1, m * 4); col[i * 4] *= 1 - k * 0.35; col[i * 4 + 1] *= 1 - k * 0.12; col[i * 4 + 2] *= 1 - k * 0.45; }
    }
    // Nail heads at each end, holding the board to its bracket.
    for (const nx of [c.x + 22, c.x + c.w - 22]) {
      const ny = c.y + c.h / 2 + (r() - 0.5) * 8;
      for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
        const d = Math.hypot(x, y);
        if (d > 5.5) continue;
        const i = (Math.round(ny) + y) * W + Math.round(nx) + x;
        h[i] = 0.85 + (1 - d / 5.5) * 0.08;
        col[i * 4] = 52 + d * 3; col[i * 4 + 1] = 40 + d * 2; col[i * 4 + 2] = 32 + d * 2; // rusted iron
      }
      // A rust tear running down from the nail.
      for (let y = 6; y < 30; y++) { const i = (Math.round(ny) + y) * W + Math.round(nx); col[i * 4] *= 0.8; col[i * 4 + 1] *= 0.7; col[i * 4 + 2] *= 0.62; }
    }
    // Dents and gouges from long years by the road.
    for (let k = 0; k < 10; k++) {
      const cx = c.x + r() * c.w, cy = c.y + r() * c.h, rr = 1.5 + r() * 3.5;
      for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) {
        if (x * x + y * y > rr * rr) continue;
        const i = Math.round(cy + y) * W + Math.round(cx + x);
        if (i >= 0 && i < W * H) h[i] -= 0.08;
      }
    }
  }
  // The slope of the wood as a normal map, and its roughness.
  const n = new Uint8ClampedArray(W * H * 4), ro = new Uint8ClampedArray(W * H * 4);
  const at = (x, y) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  const S = 3.2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    const nx = -dx * S, ny = dy * S, l = Math.hypot(nx, ny, 1), i = (y * W + x) * 4;
    n[i] = (nx / l * 0.5 + 0.5) * 255; n[i + 1] = (ny / l * 0.5 + 0.5) * 255; n[i + 2] = (1 / l * 0.5 + 0.5) * 255; n[i + 3] = 255;
    const rv = Math.min(1, 0.82 + (0.8 - h[y * W + x]) * 0.5) * 255;
    ro[i] = ro[i + 1] = ro[i + 2] = rv; ro[i + 3] = 255;
  }
  return { col, normal: n, rough: ro };
}
