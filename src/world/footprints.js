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
export function wingsOf(ring, w, d, { cell = 0.5, max = 4, minArea = 9, minSide = 2.4 } = {}) {
  const nx = Math.max(1, Math.round(w / cell)), nz = Math.max(1, Math.round(d / cell));
  const cx = w / nx, cz = d / nz;
  const grid = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++)
      grid[j * nx + i] = inPoly(-w / 2 + (i + 0.5) * cx, -d / 2 + (j + 0.5) * cz, ring) ? 1 : 0;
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
    if (left < total * 0.06) break;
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
