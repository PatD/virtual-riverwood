import * as THREE from 'three';

// A tiny procedural modelling kit. Shapes are appended into per-material
// buckets with vertex colours and world-scaled UVs (1 UV unit = 1 metre), so a
// whole neighbourhood of houses can be merged into a handful of draw calls
// without textures stretching on long walls.

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _c = new THREE.Color();

class Bucket {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.count = 0; }
}

export class MeshKit {
  constructor() { this.buckets = new Map(); }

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
      b.pos.push(_v.x, _v.y, _v.z);
      b.nor.push(_n.x, _n.y, _n.z);
      b.uv.push(uvs[i][0], uvs[i][1]);
      b.col.push(_c.r, _c.g, _c.b);
    }
    for (let i = 1; i < pts.length - 1; i++) b.idx.push(start, start + i, start + i + 1);
    b.count += pts.length;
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

  /** Cylinder along Y, base at y = 0. */
  cylinder(mat, rTop, rBottom, h, seg, m, color, { caps = true } = {}) {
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
        b.pos.push(_v.x, _v.y, _v.z);
        b.nor.push(_n.x, _n.y, _n.z);
        b.uv.push(a * Math.max(r, 0.05), y);
        b.col.push(_c.r, _c.g, _c.b);
      }
    }
    for (let i = 0; i < seg; i++) {
      const a = start + i * 2;
      b.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    b.count += (seg + 1) * 2;
    if (caps && rTop > 0) {
      const ring = [];
      for (let i = seg - 1; i >= 0; i--) { const a = (i / seg) * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * rTop, h, Math.sin(a) * rTop)); }
      this.face(mat, ring, ring.map((p) => [p.x, p.z]), m, color);
    }
  }

  /** Build merged meshes, one per material. */
  build(materials, { castShadow = true, receiveShadow = true } = {}) {
    const group = new THREE.Group();
    for (const [name, b] of this.buckets) {
      if (!b.count) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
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

// Matrix helper: translate + yaw (+ optional pitch/roll).
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3(1, 1, 1);
export function mat4(x, y, z, yaw = 0, pitch = 0, roll = 0) {
  _e.set(pitch, yaw, roll, 'YXZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, _s);
}
