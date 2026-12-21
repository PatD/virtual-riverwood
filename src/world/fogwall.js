import * as THREE from 'three';

// A rolling wall of mist along the edge of Riverwood. Several translucent,
// animated curtains stacked just outside the boundary hide the world's edge;
// the player is held back a few metres inside it (see player.js).

const LAYERS = [
  { inset: 6, alpha: 0.35, height: 26, speed: 0.6 },
  { inset: 0, alpha: 0.55, height: 34, speed: 0.45 },
  { inset: -10, alpha: 0.75, height: 42, speed: 0.35 },
  { inset: -24, alpha: 0.95, height: 55, speed: 0.25 },
];

function offsetRing(poly, inset) {
  // Move each vertex along its averaged inward normal. The boundary is counter-
  // clockwise or clockwise depending on the source, so detect orientation first.
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const sign = area > 0 ? 1 : -1; // CCW -> inward normal is left of the edge
  return poly.map((p, i) => {
    const a = poly[(i - 1 + poly.length) % poly.length], b = poly[(i + 1) % poly.length];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const len = Math.hypot(nx, ny) || 1;
    nx = (nx / len) * sign; ny = (ny / len) * sign;
    return [p[0] + nx * inset, p[1] + ny * inset];
  });
}

function resample(poly, step) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let s = 0; s < n; s++) out.push([a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n]);
  }
  out.push(out[0]);
  return out;
}

export class FogWall {
  constructor(scene, world) {
    this.uniforms = {
      time: { value: 0 },
      color: { value: new THREE.Color(0xd5dbe0) },
      lift: { value: 0 }, // metres the curtains' tops rise, so a raven can't see over them
    };
    this.group = new THREE.Group();
    for (const L of LAYERS) {
      const ring = resample(offsetRing(world.boundary, L.inset), 6);
      const pos = [], uv = [];
      let dist = 0;
      for (let i = 0; i < ring.length; i++) {
        if (i) dist += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
        const h = world.heightAt(ring[i][0], ring[i][1]);
        pos.push(ring[i][0], h - 3, -ring[i][1], ring[i][0], h + L.height, -ring[i][1]);
        uv.push(dist, 0, dist, 1);
      }
      const idx = [];
      for (let i = 0; i < ring.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, alpha: { value: L.alpha }, speed: { value: L.speed } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        vertexShader: /* glsl */ `
          uniform float lift;
          varying vec2 vUv; varying float vDist;
          void main(){ vUv = uv; vec3 p = position; p.y += lift * uv.y; vec4 mv = modelViewMatrix * vec4(p, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `
          uniform float time; uniform vec3 color; uniform float alpha; uniform float speed;
          varying vec2 vUv; varying float vDist;
          float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
          float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
            return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
          float fbm(vec2 p){ float v = 0.0; float a = 0.5; for(int i=0;i<5;i++){ v += a*vnoise(p); p *= 2.1; a *= 0.5; } return v; }
          void main(){
            vec2 p = vec2(vUv.x * 0.045, vUv.y * 2.2);
            float n = fbm(p + vec2(time * speed * 0.08, -time * speed * 0.05));
            n = mix(n, fbm(p * 1.7 - vec2(time * speed * 0.05, 0.0)), 0.5);
            float body = smoothstep(1.0, 0.25, vUv.y) * smoothstep(0.0, 0.06, vUv.y);
            float a = alpha * body * (0.55 + 0.9 * n);
            a *= smoothstep(1.0, 6.0, vDist); // don't paint the lens when standing in it
            gl_FragColor = vec4(color * (0.92 + 0.12 * n), clamp(a, 0.0, 1.0));
          }`,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
    }
    scene.add(this.group);
  }

  /** Raise the curtains' tops by `lift` metres (eased), e.g. above a flying raven. */
  update(dt, fogColor, lift = 0) {
    this.uniforms.time.value += dt;
    const l = this.uniforms.lift;
    l.value += (lift - l.value) * (1 - Math.exp(-dt * (lift > l.value ? 6 : 1.5)));
    this.uniforms.color.value.copy(fogColor).lerp(new THREE.Color(0xffffff), 0.25);
  }
}
