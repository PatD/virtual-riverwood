import * as THREE from 'three';

// A tiny procedural modelling kit. Shapes are appended into per-material
// buckets with vertex colours and world-scaled UVs (1 UV unit = 1 metre), so a
// whole neighbourhood of houses can be merged into a handful of draw calls
// without textures stretching on long walls.

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _c = new THREE.Color();

/**
 * Vertices and triangles for one material, in typed arrays that grow as shapes
 * arrive. (Plain arrays of numbers cost twice the memory, and a whole village
 * holds nearly ten million vertices.)
 */
class Bucket {
  constructor() {
    this.count = 0; // vertices
    this.indices = 0;
    this.cap = 64;
    this.p = new Float32Array(this.cap * 3);
    this.n = new Float32Array(this.cap * 3);
    this.t = new Float32Array(this.cap * 2);
    this.c = new Float32Array(this.cap * 3);
    this.i = new Uint32Array(96);
  }

  vertex(x, y, z, nx, ny, nz, u, v, col) {
    if (this.count === this.cap) {
      this.cap = Math.ceil(this.cap * 1.6);
      for (const [k, size] of [['p', 3], ['n', 3], ['t', 2], ['c', 3]]) {
        const bigger = new Float32Array(this.cap * size);
        bigger.set(this[k]);
        this[k] = bigger;
      }
    }
    const k = this.count * 3, j = this.count * 2;
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z;
    this.n[k] = nx; this.n[k + 1] = ny; this.n[k + 2] = nz;
    this.t[j] = u; this.t[j + 1] = v;
    this.c[k] = col.r; this.c[k + 1] = col.g; this.c[k + 2] = col.b;
    this.count++;
  }

  index(a) {
    if (this.indices === this.i.length) {
      const bigger = new Uint32Array(Math.ceil(this.i.length * 1.6));
      bigger.set(this.i);
      this.i = bigger;
    }
    this.i[this.indices++] = a;
  }

  triangle(a, b, c) { this.index(a); this.index(b); this.index(c); }

  // The filled part of each array (views, not copies).
  get pos() { return this.p.subarray(0, this.count * 3); }
  get nor() { return this.n.subarray(0, this.count * 3); }
  get uv() { return this.t.subarray(0, this.count * 2); }
  get col() { return this.c.subarray(0, this.count * 3); }
  get idx() { return this.i.subarray(0, this.indices); }
}

export class MeshKit {
  constructor(details = null) { this.buckets = new Map(); this.details = details; }

  bucket(mat) {
    let b = this.buckets.get(mat);
    if (!b) this.buckets.set(mat, (b = new Bucket()));
    return b;
  }

  /** Append a convex planar face given local corner points (Vector3 array, CCW seen from outside). */
  face(mat, pts, uvs, m, color) {
    const b = this.bucket(mat);
    _nm.getNormalMatrix(m);
    // Face normal from the first three points.
    const e1 = pts[1].clone().sub(pts[0]), e2 = pts[2].clone().sub(pts[0]);
    _n.crossVectors(e1, e2).normalize().applyMatrix3(_nm).normalize();
    _c.set(color);
    const start = b.count;
    for (let i = 0; i < pts.length; i++) {
      _v.copy(pts[i]).applyMatrix4(m);
      b.vertex(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, uvs[i][0], uvs[i][1], _c);
    }
    for (let i = 1; i < pts.length - 1; i++) b.triangle(start, start + i, start + i + 1);
  }

  /** Box centred on the origin of matrix m. */
  box(mat, w, h, d, m, color, { skipBottom = true } = {}) {
    const x = w / 2, y = h / 2, z = d / 2;
    const V = (a, b, c) => new THREE.Vector3(a, b, c);
    // +X, -X, +Y, -Y, +Z, -Z
    this.face(mat, [V(x, -y, z), V(x, -y, -z), V(x, y, -z), V(x, y, z)], [[0, 0], [d, 0], [d, h], [0, h]], m, color);
    this.face(mat, [V(-x, -y, -z), V(-x, -y, z), V(-x, y, z), V(-x, y, -z)], [[0, 0], [d, 0], [d, h], [0, h]], m, color);
    this.face(mat, [V(-x, y, z), V(x, y, z), V(x, y, -z), V(-x, y, -z)], [[0, 0], [w, 0], [w, d], [0, d]], m, color);
    if (!skipBottom) this.face(mat, [V(-x, -y, -z), V(x, -y, -z), V(x, -y, z), V(-x, -y, z)], [[0, 0], [w, 0], [w, d], [0, d]], m, color);
    this.face(mat, [V(-x, -y, z), V(x, -y, z), V(x, y, z), V(-x, y, z)], [[0, 0], [w, 0], [w, h], [0, h]], m, color);
    this.face(mat, [V(x, -y, -z), V(-x, -y, -z), V(-x, y, -z), V(x, y, -z)], [[0, 0], [w, 0], [w, h], [0, h]], m, color);
  }

  /** Extrude a 2D polygon (in the XY plane, CCW) along Z by depth, centred on z = 0. */
  extrude(mat, shape, depth, m, color) {
    const z = depth / 2;
    const front = shape.map(([px, py]) => new THREE.Vector3(px, py, z));
    const back = shape.map(([px, py]) => new THREE.Vector3(px, py, -z)).reverse();
    this.face(mat, front, shape.map(([px, py]) => [px, py]), m, color);
    this.face(mat, back, shape.map(([px, py]) => [-px, py]).reverse(), m, color);
    for (let i = 0; i < shape.length; i++) {
      const a = shape[i], b = shape[(i + 1) % shape.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.face(
        mat,
        [new THREE.Vector3(a[0], a[1], z), new THREE.Vector3(a[0], a[1], -z), new THREE.Vector3(b[0], b[1], -z), new THREE.Vector3(b[0], b[1], z)],
        [[0, 0], [depth, 0], [depth, len], [0, len]],
        m,
        color,
      );
    }
  }

  /**
   * Cylinder along Y, base at y = 0. `detail` names a kind of small repeated
   * shape: where the kit has a Details collector it goes there, to be shared.
   */
  cylinder(mat, rTop, rBottom, h, seg, m, color, { caps = true, detail = null } = {}) {
    if (detail && this.details) { this.details.add(detail, mat, [rTop, rBottom, h, seg, { caps }], m, color); return; }
    const b = this.bucket(mat);
    _nm.getNormalMatrix(m);
    _c.set(color);
    const start = b.count;
    const slope = (rBottom - rTop) / h;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (const [r, y] of [[rBottom, 0], [rTop, h]]) {
        _v.set(ca * r, y, sa * r).applyMatrix4(m);
        _n.set(ca, slope, sa).normalize().applyMatrix3(_nm).normalize();
        b.vertex(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, a * Math.max(r, 0.05), y, _c);
      }
    }
    for (let i = 0; i < seg; i++) {
      const a = start + i * 2;
      b.triangle(a, a + 1, a + 2);
      b.triangle(a + 1, a + 3, a + 2);
    }
    if (caps && rTop > 0) {
      const ring = [];
      for (let i = seg - 1; i >= 0; i--) { const a = (i / seg) * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * rTop, h, Math.sin(a) * rTop)); }
      this.face(mat, ring, ring.map((p) => [p.x, p.z]), m, color);
    }
  }

  /**
   * A rough boulder: an icosahedron with every corner pushed in or out, so
   * no two stones match. Radius ~1 before m's scale; `squash` flattens it.
   * Twenty flat-shaded triangles, UVs projected along each face's main axis.
   */
  rock(mat, m, color, rand, { squash = 0.85, jag = 0.3 } = {}) {
    const t = (1 + Math.sqrt(5)) / 2;
    const raw = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    const v = raw.map(([x, y, z]) => {
      const k = (1 - jag / 2 + rand() * jag) / Math.hypot(x, y, z);
      return new THREE.Vector3(x * k, y * k * squash, z * k);
    });
    const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const sx = new THREE.Vector3().setFromMatrixColumn(m, 0).length() || 1;
    for (const f of F) {
      const p = f.map((i) => v[i]);
      const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      const uv = p.map((q) => (ay >= ax && ay >= az ? [q.x * sx, q.z * sx] : ax >= az ? [q.z * sx, q.y * sx] : [q.x * sx, q.y * sx]));
      this.face(mat, p, uv, m, color);
    }
  }

  /**
   * Append any BufferGeometry (positions and normals), placed by m, in one
   * colour. UVs are projected along each vertex's main normal axis, 1 unit = 1 m.
   */
  geometry(mat, geo, m, color) {
    const b = this.bucket(mat);
    _nm.getNormalMatrix(m);
    _c.set(color);
    const p = geo.attributes.position, n = geo.attributes.normal;
    const start = b.count;
    for (let i = 0; i < p.count; i++) {
      _v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m);
      _n.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(_nm).normalize();
      const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
      const [u, v] = ay >= ax && ay >= az ? [_v.x, _v.z] : ax >= az ? [_v.z, _v.y] : [_v.x, _v.y];
      b.vertex(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, u, v, _c);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) b.index(start + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) b.index(start + i);
  }

  /**
   * Build merged meshes, one per material. Normals are stored in 8 bits and
   * colours in 16 (four values each, to stay aligned): 32 bytes a vertex, not 48.
   */
  build(materials, { castShadow = true, receiveShadow = true } = {}) {
    const group = new THREE.Group();
    for (const [name, b] of this.buckets) {
      if (!b.count) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(pack(b.nor, Int8Array, 127, 0), 4, true));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(pack(b.col, Uint16Array, 65535, 1), 4, true));
      geo.setIndex(b.count > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, materials[name]);
      mesh.castShadow = castShadow && name !== 'glow';
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
    }
    return group;
  }
}

/** Triples of numbers (-1..1 or 0..1) as whole numbers, with a fourth value added to each. */
function pack(src, Type, max, fourth) {
  const n = src.length / 3, out = new Type(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, src[i * 3 + k])) * max);
    out[i * 4 + 3] = fourth * max;
  }
  return out;
}

// Matrix helper: translate + yaw (+ optional pitch/roll).
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3(1, 1, 1);
export function mat4(x, y, z, yaw = 0, pitch = 0, roll = 0) {
  _e.set(pitch, yaw, roll, 'YXZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, _s);
}
