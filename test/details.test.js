import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshKit, mat4 } from '../src/world/meshkit.js';
import { Details, DETAIL_RANGE, cullDetails } from '../src/world/details.js';

const mats = { wood: new THREE.MeshBasicMaterial() };

describe('shared small shapes', () => {
  const details = new Details();
  const kit = new MeshKit(details);
  const log = (x) => kit.cylinder('wood', 0.1, 0.1, 0.5, 5, mat4(x, 1, 0), '#804020', { detail: 'log' });
  for (const x of [1, 2, 3, 950]) log(x);
  kit.cylinder('wood', 0.1, 0.1, 0.5, 5, mat4(0, 0, 0), '#804020'); // an ordinary one stays in the kit
  const group = details.build(mats);

  it('models a shape once and places it per cell', () => {
    expect(details.count).toBe(4);
    expect(group.children.map((o) => o.count).sort()).toEqual([1, 3]);
    expect(group.children[0].geometry).toBe(group.children[1].geometry);
    const m = new THREE.Matrix4();
    group.children[0].getMatrixAt(1, m);
    expect([m.elements[12], m.elements[13]]).toEqual([2, 1]);
    expect(kit.build(mats).children[0].geometry.attributes.position.count).toBe(17);
  });

  it('hides cells beyond range, sooner from high up, later on fine screens', () => {
    const [near, far] = group.children;
    cullDetails(group, 0, 0);
    expect([near.visible, far.visible]).toEqual([true, false]);
    cullDetails(group, 0, 0, DETAIL_RANGE.log + 1);
    expect(near.visible).toBe(false);
    cullDetails(group, 0, 0, DETAIL_RANGE.log + 1, 2);
    expect(near.visible).toBe(true);
  });

  it('falls back to an ordinary shape where nothing collects details', () => {
    const plain = new MeshKit();
    plain.cylinder('wood', 0.1, 0.1, 0.5, 5, mat4(0, 0, 0), '#804020', { detail: 'log' });
    expect(plain.bucket('wood').count).toBe(17);
  });
});

describe('compact vertices', () => {
  it('keeps colours and normals close to what was asked for', () => {
    const kit = new MeshKit();
    kit.box('wood', 1, 1, 1, mat4(0, 0, 0, 0.7), '#2a1c10');
    const { color, normal } = kit.build(mats).children[0].geometry.attributes;
    const c = new THREE.Color('#2a1c10');
    expect(color.getX(0)).toBeCloseTo(c.r, 4);
    expect(color.getZ(0)).toBeCloseTo(c.b, 4);
    expect(color.getW(0)).toBe(1);
    expect(normal.getX(0)).toBeCloseTo(Math.cos(0.7), 2);
  });
});
