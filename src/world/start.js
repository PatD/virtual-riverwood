// Where a walk through Riverwood begins.

/**
 * Where a walk begins: on the walk round the fountain plaza in the roundabout
 * on Athletic Club Boulevard, facing the fountain. Falls back to the
 * middle of the map if the street is missing.
 */
export function startPose(world, collision = null) {
  const rb = roundabout(world);
  if (!rb) return { x: 0, y: 0, facing: 0 };
  const { c, radius } = rb;
  // Stand on the paved ring walk round the fountain, looking across the pond.
  for (let k = 0; k < 16; k++) {
    const ang = Math.PI * 1.25 + (k * Math.PI * 2) / 16;
    const d = radius > 11 ? (radius - 5) * 0.88 : radius + 7; // on the walk, else on the verge
    const x = c[0] + Math.cos(ang) * d, y = c[1] + Math.sin(ang) * d;
    if (!world.insideBoundary(x, y)) continue;
    if (collision && collision.blocked(x, -y, 0.6)) continue;
    // Facing: scene yaw that looks from (x, y) toward the centre.
    return { x, y, facing: Math.atan2(-(c[0] - x), c[1] - y), center: c, radius };
  }
  return { x: c[0], y: c[1] - radius - 7, facing: 0, center: c, radius };
}


/** The roundabout on Athletic Club Boulevard: its centre and mean radius (to the road's centreline). */
export function roundabout(world) {
  const ring = world.layout.roads.find((r) => /Athletic Club/.test(r.n || '') && r.pts.length > 4 &&
    Math.hypot(r.pts[0][0] - r.pts.at(-1)[0], r.pts[0][1] - r.pts.at(-1)[1]) < 1);
  if (!ring) return null;
  const pts = ring.pts.slice(0, -1);
  const c = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  const radius = pts.reduce((s, p) => s + Math.hypot(p[0] - c[0], p[1] - c[1]), 0) / pts.length;
  return { c, radius };
}
