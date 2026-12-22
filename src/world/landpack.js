// The terrain and the trees, arranged so they squeeze small. Neighbouring
// heights are nearly equal, so each is stored as its difference from what the
// three before it suggest; trees are stored a column at a time. Everything is
// whole numbers, so unpacking gives back exactly what went in.
//
// Layout: uint32 heights, uint32 tree bytes, then the heights' low bytes, their
// high bytes, and the trees' six byte columns.

const TREE = 6; // bytes per tree, see decodeTrees in data.js

/** @param {Uint16Array} heights @param {number} cols @param {Uint8Array} trees */
export function packLand(heights, cols, trees) {
  const n = heights.length, count = trees.length / TREE, out = new Uint8Array(8 + n * 2 + trees.length);
  const head = new DataView(out.buffer);
  head.setUint32(0, n, true); head.setUint32(4, trees.length, true);
  for (let k = 0; k < n; k++) {
    const d = ((heights[k] - guess(heights, k, cols)) << 16) >> 16, z = ((d << 1) ^ (d >> 31)) & 0xffff; // small either way: 0, -1, 1, -2...
    out[8 + k] = z & 255; out[8 + n + k] = z >> 8;
  }
  for (let c = 0; c < TREE; c++) for (let i = 0; i < count; i++) out[8 + n * 2 + c * count + i] = trees[i * TREE + c];
  return out;
}

/** Undo packLand. Returns { heights: Uint16Array, trees: ArrayBuffer }. */
export function unpackLand(bytes, cols) {
  const head = new DataView(bytes.buffer, bytes.byteOffset);
  const n = head.getUint32(0, true), size = head.getUint32(4, true), count = size / TREE;
  const heights = new Uint16Array(n), trees = new Uint8Array(size);
  for (let k = 0; k < n; k++) {
    const z = bytes[8 + k] | (bytes[8 + n + k] << 8);
    heights[k] = guess(heights, k, cols) + ((z >> 1) ^ -(z & 1));
  }
  for (let c = 0; c < TREE; c++) for (let i = 0; i < count; i++) trees[i * TREE + c] = bytes[8 + n * 2 + c * count + i];
  return { heights, trees: trees.buffer };
}

/** What the heights to the west, south and south-west suggest for the k-th one. */
function guess(h, k, cols) {
  const i = k % cols;
  if (k < cols) return i ? h[k - 1] : 0;
  return i ? h[k - 1] + h[k - cols] - h[k - cols - 1] : h[k - cols];
}

/** Undo gzip, in browsers old and new. */
export async function gunzip(buffer) {
  if (globalThis.DecompressionStream) {
    const s = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js');
  return gunzipSync(new Uint8Array(buffer));
}
