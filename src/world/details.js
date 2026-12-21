import * as THREE from 'three';
import { MeshKit } from './meshkit.js';

// Small shapes that repeat by the ten thousand (log ends, icicles, firewood).
// Each distinct shape is modelled once and drawn many times, in square cells
// that are skipped once the shapes are a pixel or two wide.

const CELL = 100; // metres

/** How far away each kind stays visible, in metres, on a screen 1080 pixels tall. */
export const DETAIL_RANGE = { icicle: 130, log: 230, firewood: 260 };

export class Details {
  constructor() {
    this.shapes = new Map(); // shape key -> { kind, mat, args, cells }
    this.count = 0;
  }

  /** Same arguments as MeshKit.cylinder. */
  add(kind, mat, args, m, color) {
    const key = [kind, mat, ...args.slice(0, 4), args[4]?.caps ?? true].join();
    let shape = this.shapes.get(key);
    if (!shape) this.shapes.set(key, (shape = { kind, mat, args, cells: new Map() }));
    const cell = `${Math.floor(m.elements[12] / CELL)},${Math.floor(m.elements[14] / CELL)}`;
    let list = shape.cells.get(cell);
    if (!list) shape.cells.set(cell, (list = { m: [], c: [] }));
    for (const v of m.elements) list.m.push(v);
    const { r, g, b } = _c.set(color);
    list.c.push(r, g, b);
    this.count++;
  }

  build(materials) {
    const group = new THREE.Group();
    group.name = 'details';
    for (const { kind, mat, args, cells } of this.shapes.values()) {
      const kit = new MeshKit();
      kit.cylinder(mat, ...args.slice(0, 4), new THREE.Matrix4(), '#ffffff', args[4]);
      const { geometry } = kit.build(materials).children[0];
      for (const { m, c } of cells.values()) {
        const mesh = new THREE.InstancedMesh(geometry, materials[mat], m.length / 16);
        mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(m), 16);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c), 3);
        mesh.computeBoundingSphere();
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.userData.range = DETAIL_RANGE[kind];
        group.add(mesh);
      }
    }
    this.shapes.clear();
    return group;
  }
}

const _c = new THREE.Color();

/**
 * Show the cells near enough to make out.
 * @param {number} altitude metres above the ground (a raven's distance counts too)
 * @param {number} sharpness screen height / 1080: finer screens show details further off
 */
export function cullDetails(group, x, z, altitude = 0, sharpness = 1) {
  const k = Math.min(2, Math.max(1, sharpness));
  for (const o of group.children) {
    const { center, radius } = o.boundingSphere;
    o.visible = Math.hypot(Math.max(0, Math.hypot(center.x - x, center.z - z) - radius), altitude) < o.userData.range * k;
  }
}
