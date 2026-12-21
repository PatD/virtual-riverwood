import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshKit, mat4 } from '../src/world/meshkit.js';
import { freeAfterUpload } from '../src/world/memory.js';
import { Interiors } from '../src/world/interiors.js';

describe('mesh kit storage', () => {
  it('keeps every vertex and triangle as its arrays grow', () => {
    const kit = new MeshKit();
    for (let i = 0; i < 200; i++) kit.box('wood', 1, 2, 3, mat4(i * 10, 0, 0), '#ff0000');
    const mesh = kit.build({ wood: new THREE.MeshBasicMaterial() }).children[0];
    const { position, normal, uv, color } = mesh.geometry.attributes;
    expect(position.count).toBe(200 * 20);
    expect([normal.count, uv.count, color.count]).toEqual([4000, 4000, 4000]);
    expect(mesh.geometry.index.count).toBe(200 * 30);
    // The last box is where it was put, facing +X on its first face.
    const first = 199 * 20;
    expect(position.getX(first)).toBeCloseTo(1990.5);
    expect([normal.getX(first), normal.getY(first), normal.getZ(first)]).toEqual([1, 0, 0]);
    expect(mesh.geometry.index.getX(199 * 30)).toBe(first);
    expect(color.getX(first)).toBeCloseTo(1);
  });
});

describe('freeing uploaded data', () => {
  const canvas = () => ({ width: 64, height: 32, getContext() {} });

  it('drops static arrays and canvases only after upload, keeping their sizes', () => {
    const c = canvas(), map = new THREE.CanvasTexture(c);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map }));
    const root = new THREE.Group().add(mesh);
    freeAfterUpload(root, null);
    const pos = mesh.geometry.attributes.position, n = pos.count;
    expect(pos.array.length).toBe(n * 3);
    expect(c.width).toBe(64);
    pos.onUploadCallback();
    map.onUpdate(map);
    expect(pos.array.length).toBe(0);
    expect(pos.count).toBe(n);
    expect(c.width).toBe(0);
    expect(map.image).toEqual({ width: 64, height: 32 });
  });

  it('leaves instanced meshes alone, since their matrices change', () => {
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
    expect(freeAfterUpload(new THREE.Group().add(inst))).toEqual({ geometries: 0, textures: 0 });
  });
});

describe('leaving a building', () => {
  it("frees the room and its signs, but not the textures the village shares", () => {
    const mesh = (own) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture({ width: 4, height: 4 }) }));
      if (own) m.userData.ownPaint = true;
      return m;
    };
    const roofSnow = mesh(false), shopSign = mesh(true), freed = [];
    for (const [name, m] of Object.entries({ roofSnow, shopSign })) {
      m.geometry.addEventListener('dispose', () => freed.push(`${name} shape`));
      m.material.map.addEventListener('dispose', () => freed.push(`${name} texture`));
    }
    const group = new THREE.Group().add(roofSnow, shopSign);
    const room = { room: { group }, scene: new THREE.Scene().add(group), crowd: { draw() {} } };
    Interiors.prototype.leave.call(room);
    expect(freed.sort()).toEqual(['roofSnow shape', 'shopSign shape', 'shopSign texture']);
    expect(room.room).toBe(null);
  });
});
