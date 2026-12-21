// Draws Riverwood's streets, homes and water onto a 2D canvas. Shared by the
// parchment map (M) and the minimap so both read the same way.

export const INK = {
  water: 'rgba(70, 100, 120, 0.5)',
  stream: 'rgba(70, 100, 120, 0.65)',
  street: 'rgba(80, 60, 40, 0.78)',
  path: 'rgba(90, 70, 50, 0.38)',
  house: 'rgba(60, 45, 30, 0.82)',
  mist: 'rgba(120, 110, 95, 0.28)',
  border: 'rgba(90, 60, 40, 0.9)',
};

/** Bounding box of the playable area (the fog-wall outline). */
export function boundaryBox(world) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of world.boundary) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  return { minX, maxX, minY, maxY };
}

/**
 * @param {CanvasRenderingContext2D} g
 * @param {object} world
 * @param {(x:number)=>number} X layout x -> canvas x
 * @param {(y:number)=>number} Y layout y -> canvas y
 * @param {number} s pixels per metre
 * @param {object} ink colours (defaults to parchment ink)
 */
export function drawLayers(g, world, X, Y, s, ink = INK) {
  const L = world.layout, b = world.boundary;
  const line = (pts, close) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
    if (close) g.closePath();
  };
  // Mist beyond the border
  g.beginPath();
  g.rect(-1e5, -1e5, 2e5, 2e5);
  b.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
  g.closePath();
  g.fillStyle = ink.mist;
  g.fill('evenodd');

  for (const w of L.water) { line(w.pts, true); g.fillStyle = ink.water; g.fill(); }
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (world.river) { line(world.river.polygon(0, 2), true); g.fillStyle = ink.water; g.fill(); }
  for (const w of L.waterways) { if (w.t === 'river' && world.river) continue; line(w.pts); g.strokeStyle = ink.stream; g.lineWidth = Math.max(1, 3 * s); g.stroke(); }
  for (const r of L.roads) {
    const foot = r.t === 'footway' || r.t === 'cycleway' || r.t === 'path';
    line(r.pts);
    g.strokeStyle = foot ? ink.path : ink.street;
    g.lineWidth = foot ? Math.max(0.8, 1.5 * s) : Math.max(1.6, (r.t === 'secondary' ? 9 : 6) * s);
    g.setLineDash(foot ? [2, 3] : []);
    g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = ink.house;
  const blocks = L.buildings.flatMap((bd) => (bd.parts?.length ? bd.parts.map(([x, z, w, d, turn = 0]) => {
    const ca = Math.cos(bd.a), sa = Math.sin(bd.a);
    return { c: [bd.c[0] + ca * x + sa * z, bd.c[1] + sa * x - ca * z], w, d, a: bd.a - turn };
  }) : [bd]));
  for (const bd of blocks) {
    g.save();
    g.translate(X(bd.c[0]), Y(bd.c[1]));
    g.rotate(-bd.a);
    g.fillRect((-bd.w / 2) * s, (-bd.d / 2) * s, Math.max(bd.w * s, 1), Math.max(bd.d * s, 1));
    g.restore();
  }
  line(b, true);
  g.strokeStyle = ink.border;
  g.lineWidth = 2;
  g.setLineDash([6, 4]);
  g.stroke();
  g.setLineDash([]);
}

/** A waystone glyph: an upright stone with a glowing notch. */
export function drawWaystone(g, x, y, size, { active = false } = {}) {
  g.save();
  g.translate(x, y);
  // Every stone gives off a faint ember glow; the one under the cursor blazes.
  const r = size * (active ? 1.9 : 1.15);
  const halo = g.createRadialGradient(0, -size * 0.1, 0, 0, -size * 0.1, r);
  halo.addColorStop(0, active ? 'rgba(255, 190, 110, 0.85)' : 'rgba(240, 170, 90, 0.5)');
  halo.addColorStop(1, 'rgba(224, 164, 88, 0)');
  g.fillStyle = halo;
  g.beginPath(); g.arc(0, -size * 0.1, r, 0, Math.PI * 2); g.fill();
  g.beginPath();
  g.moveTo(-size * 0.42, size * 0.5);
  g.lineTo(-size * 0.32, -size * 0.55);
  g.lineTo(0, -size * 0.75);
  g.lineTo(size * 0.38, -size * 0.45);
  g.lineTo(size * 0.42, size * 0.5);
  g.closePath();
  g.fillStyle = active ? '#5a4a3c' : '#3d3732';
  g.strokeStyle = active ? '#ffc27a' : '#1f1a16';
  g.lineWidth = active ? 1.6 : 1.2;
  g.fill();
  g.stroke();
  g.fillStyle = active ? '#ffd29a' : '#f0b062';
  g.fillRect(-size * 0.07, -size * 0.48, size * 0.14, size * 0.78);
  g.fillRect(-size * 0.22, -size * 0.12, size * 0.44, size * 0.1);
  g.restore();
}

/** Player arrow, pointing up when rotation is 0. */
export function drawPlayer(g, x, y, rot, size = 11) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, -size); g.lineTo(size * 0.64, size * 0.72); g.lineTo(0, size * 0.36); g.lineTo(-size * 0.64, size * 0.72);
  g.closePath();
  g.fillStyle = '#8a2a1a';
  g.strokeStyle = '#f1e6cf';
  g.lineWidth = 1.5;
  g.fill();
  g.stroke();
  g.restore();
}
