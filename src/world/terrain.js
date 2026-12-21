import * as THREE from 'three';
import { SURFACE_STEP as MESH_STEP } from './data.js';

// The snowy ground: a heightfield mesh draped with the painted ground map, plus
// a little shader work so snow sparkles and drifts read up close.


export function buildTerrain(world, groundTexture, snowNormal = null) {
  const t = world.t;
  const cols = Math.floor((t.cols - 1) / MESH_STEP) + 1;
  const rows = Math.floor((t.rows - 1) / MESH_STEP) + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  const W = world.maxX - world.minX, H = world.maxY - world.minY;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = world.minX + i * MESH_STEP * t.step;
      const y = world.minY + j * MESH_STEP * t.step;
      const k = j * cols + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = world.heights[j * MESH_STEP * t.cols + i * MESH_STEP];
      pos[k * 3 + 2] = -y;
      uv[k * 2] = (x - world.minX) / W;
      uv[k * 2 + 1] = (y - world.minY) / H;
    }
  const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let n = 0;
  for (let j = 0; j < rows - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      idx[n++] = a; idx[n++] = b; idx[n++] = c;
      idx[n++] = b; idx[n++] = d; idx[n++] = c;
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  groundTexture.flipY = true;
  const mat = new THREE.MeshStandardMaterial({ map: groundTexture, roughness: 0.92, metalness: 0 });
  if (snowNormal) {
    // Fine wind-packed relief in the snow, tiled every 2.5 m over the whole map.
    const n = snowNormal.clone();
    n.repeat.set(W / 2.5, H / 2.5);
    n.needsUpdate = true;
    mat.normalMap = n;
    mat.normalScale.set(0.7, 0.7);
  }
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPos;
        float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
          return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
        float fbm(vec2 p){ float v = 0.0; float a = 0.5; for(int i=0;i<4;i++){ v += a*vnoise(p); p *= 2.03; a *= 0.5; } return v; }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec2 wp = vWorldPos.xz;
          float drift = fbm(wp * 0.06);
          float grain = vnoise(wp * 1.7);
          float snowiness = smoothstep(0.75, 0.92, diffuseColor.r); // only modulate pale (snowy) ground
          diffuseColor.rgb *= mix(1.0, 0.93 + 0.1 * drift + 0.04 * grain, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.94, 0.97, 1.03), snowiness * (1.0 - drift));
          // Sparkle: tiny glints that shimmer as you move.
          float g = hash12(floor(wp * 9.0) + floor(cameraPosition.xz * 0.6));
          diffuseColor.rgb += snowiness * step(0.9975, g) * 0.5;
        }`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
