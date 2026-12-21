// Pure geometry for building shapes, shared by the bake script and the tests.

const r1 = (v) => Math.round(v * 10) / 10;

/** Is (x, y) inside polygon poly ([[x, y], ...])? */
export function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Break a footprint (local ring) into up to `max` rectangles, largest first:
 * rasterise at `cell` metres, then repeatedly take the largest all-filled
 * rectangle. Stops when what's left is a sliver.
 */
export function wingsOf(ring, w, d, { cell = 0.5, max = 4, minArea = 9, minSide = 2.4, holes = [], rest = 0.06 } = {}) {
  const nx = Math.max(1, Math.round(w / cell)), nz = Math.max(1, Math.round(d / cell));
  const cx = w / nx, cz = d / nz;
  const inside = (x, z) => inPoly(x, z, ring) && !holes.some((h) => inPoly(x, z, h));
  const grid = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++)
      grid[j * nx + i] = inside(-w / 2 + (i + 0.5) * cx, -d / 2 + (j + 0.5) * cz) ? 1 : 0;
  const total = grid.reduce((s, v) => s + v, 0);
  const wings = [];
  let left = total;
  while (wings.length < max && left > 0) {
    // Largest rectangle of ones (histogram method).
    const hgt = new Int32Array(nx);
    let best = null;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) hgt[i] = grid[j * nx + i] ? hgt[i] + 1 : 0;
      const stack = [];
      for (let i = 0; i <= nx; i++) {
        const h = i < nx ? hgt[i] : 0;
        let start = i;
        while (stack.length && stack.at(-1)[1] >= h) {
          const [s, sh] = stack.pop();
          const area = sh * (i - s);
          if (sh > 0 && (!best || area > best.area)) best = { area, i0: s, i1: i, j0: j - sh + 1, j1: j + 1 };
          start = s;
        }
        stack.push([start, h]);
      }
    }
    if (!best) break;
    const ww = (best.i1 - best.i0) * cx, dd = (best.j1 - best.j0) * cz;
    if (ww * dd < minArea || Math.min(ww, dd) < minSide) break;
    wings.push([r1(-w / 2 + ((best.i0 + best.i1) / 2) * cx), r1(-d / 2 + ((best.j0 + best.j1) / 2) * cz), r1(ww), r1(dd)]);
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) grid[j * nx + i] = 0;
    left -= best.area;
    if (left < total * rest) break;
  }
  return wings;
}

/** Least-squares fit of z = H - k f; returns RMS residual and slope k. */
export function fit(zs, fs2) {
  const n = zs.length;
  let sf = 0, sz = 0, sff = 0, sfz = 0;
  for (let i = 0; i < n; i++) { sf += fs2[i]; sz += zs[i]; sff += fs2[i] * fs2[i]; sfz += fs2[i] * zs[i]; }
  const den = n * sff - sf * sf;
  const slope = den > 1e-9 ? (n * sfz - sf * sz) / den : 0; // z = A + slope f
  const A = (sz - slope * sf) / n;
  let e = 0;
  for (let i = 0; i < n; i++) e += (zs[i] - A - slope * fs2[i]) ** 2;
  return { rms: Math.sqrt(e / n), k: -slope };
}

/** Roof form of a block w x d (local frame) from its roof points (local x, z, height). */
export function roofForm(pts, w, d) {
  if (pts.length < 20) return null;
  const zs = pts.map((p) => p[2]);
  const flat = fit(zs, pts.map(() => 0));
  const gable = fit(zs, pts.map(([x, z]) => Math.abs(z)));
  const hip = fit(zs, pts.map(([x, z]) => Math.max(Math.abs(z), Math.abs(x) - (w - d) / 2)));
  // Ridge running across the short side (common on narrow townhouses).
  const across = fit(zs, pts.map(([x]) => Math.abs(x)));
  if (gable.k < 0.12 && hip.k < 0.12 && across.k < 0.12) return 'flat';
  const best = Math.min(gable.rms, hip.rms, across.rms);
  if (flat.rms < best * 1.05) return 'flat';
  if (across.rms === best && across.rms < gable.rms * 0.85) return 'across';
  return hip.rms < gable.rms * 0.88 ? 'hip' : 'gable';
}

/**
 * Like wingsOf, but each block may turn to its own angle: for buildings whose
 * wings fan out (schools), every step tries the footprint's main wall
 * directions and keeps the largest rectangle found. Returns
 * [x, z, w, d, turn] in the local frame, `turn` radians from local x.
 */
export function blocksOf(ring, { cell = 1, max = 20, minArea = 50, minSide = 4, holes = [], rest = 0.03, angles = null } = {}) {
  // Main wall directions (mod 90°), longest walls first.
  if (!angles) {
    const votes = new Map();
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t = Math.atan2(b[1] - a[1], b[0] - a[0]) % (Math.PI / 2);
      if (t < 0) t += Math.PI / 2;
      const k = Math.round(t / 0.035) % Math.round(Math.PI / 2 / 0.035);
      votes.set(k, (votes.get(k) || 0) + L);
    }
    angles = [...votes.entries()].sort((p, q) => q[1] - p[1]).slice(0, 5).map(([k]) => k * 0.035);
  }
  const blocks = [];
  const taken = (x, z) => blocks.some(([bx, bz, bw, bd, bt]) => {
    const c = Math.cos(bt), s = Math.sin(bt), u = (x - bx) * c + (z - bz) * s, v = -(x - bx) * s + (z - bz) * c;
    return Math.abs(u) < bw / 2 - 0.01 && Math.abs(v) < bd / 2 - 0.01;
  });
  const inside = (x, z) => inPoly(x, z, ring) && !holes.some((h) => inPoly(x, z, h)) && !taken(x, z);
  let total = 0;
  for (let step = 0; step < max; step++) {
    let best = null;
    for (const t of angles) {
      const c = Math.cos(t), s = Math.sin(t);
      // The footprint in a frame turned by t: u along t, v across.
      const rot = ring.map(([x, z]) => [x * c + z * s, -x * s + z * c]);
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const [u, v] of rot) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const nx = Math.ceil((u1 - u0) / cell), nz = Math.ceil((v1 - v0) / cell);
      const grid = new Uint8Array(nx * nz);
      let filled = 0;
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const u = u0 + (i + 0.5) * cell, v = v0 + (j + 0.5) * cell;
          if (inside(u * c - v * s, u * s + v * c)) { grid[j * nx + i] = 1; filled++; }
        }
      if (step === 0 && t === angles[0]) total = filled * cell * cell;
      const hgt = new Int32Array(nx);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) hgt[i] = grid[j * nx + i] ? hgt[i] + 1 : 0;
        const stack = [];
        for (let i = 0; i <= nx; i++) {
          const h = i < nx ? hgt[i] : 0;
          let start = i;
          while (stack.length && stack.at(-1)[1] >= h) {
            const [s0, sh] = stack.pop();
            const w = (i - s0) * cell, d = sh * cell;
            if (sh > 0 && Math.min(w, d) >= minSide && (!best || w * d > best.area)) {
              const cu = u0 + ((s0 + i) / 2) * cell, cv = v0 + (j + 1 - sh / 2) * cell;
              best = { area: w * d, x: cu * c - cv * s, z: cu * s + cv * c, w, d, t };
            }
            start = s0;
          }
          stack.push([start, h]);
        }
      }
    }
    if (!best || best.area < minArea) break;
    blocks.push([r1(best.x), r1(best.z), r1(best.w), r1(best.d), Math.round(best.t * 1000) / 1000]);
    const covered = blocks.reduce((s, b) => s + b[2] * b[3], 0);
    if (total && covered > total * (1 - rest)) break;
  }
  return blocks;
}
