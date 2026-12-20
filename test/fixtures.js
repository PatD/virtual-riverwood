import { readFileSync } from 'node:fs';
import { WorldData } from '../src/world/data.js';

/** A tiny flat 100 m square world, for tests that need exact numbers. */
export function squareWorld(opts = { exaggeration: 1, hills: 0 }) {
  const cols = 26, rows = 26;
  const layout = {
    terrain: { minX: -50, minY: -50, step: 4, cols, rows, unit: 0.01 },
    boundary: [[-40, -40], [40, -40], [40, 40], [-40, 40]],
    roads: [
      { n: 'Long Street', t: 'residential', pts: [[-40, 0], [0, 0], [40, 0]] },
      { n: 'Cross Lane', t: 'residential', pts: [[0, -40], [0, 0]] },
      { n: 'Little Path', t: 'footway', pts: [[0, 0], [0, 40]] },
    ],
  };
  // A ramp rising 1 m (100 cm) per grid column, eastward.
  const heights = new Uint16Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) heights[j * cols + i] = i * 100;
  return new WorldData(layout, heights, opts);
}

/** The real baked Riverwood data, loaded the same way the browser does. */
export function riverwood() {
  const dir = new URL('../public/data/', import.meta.url);
  const layout = JSON.parse(readFileSync(new URL('riverwood.json', dir), 'utf8'));
  const buf = readFileSync(new URL(layout.terrain.file, dir));
  const heights = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  return new WorldData(layout, heights);
}
