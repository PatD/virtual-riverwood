import * as THREE from 'three';

// Raven form: the rules for flying over the village and for coming down
// again, plus the light fish-eye lens the world is seen through while aloft.
// The flight itself lives in player.js; this file keeps the parts that can be
// tested on their own.

export const FEET = 0.3048;
export const CEILING = 3000 * FEET; // highest a raven may climb, in metres above the ground below
export const FLY = 22; // m/s cruising (walking is 4.6, running 9.5)
export const FLY_FAST = 46; // m/s with Shift held
export const CLIMB = 11; // m/s straight up or down with Space or C
export const CLEARANCE = 3.5; // metres the eye keeps above the ground
export const ROOF_CLEARANCE = 2.5; // metres the eye keeps above a roof's ridge and chimneys

/**
 * Lowest the raven's eye may go at (x, z): clear of the ground and of any roof
 * there. `roofAt` returns a building's top or -Infinity.
 */
export function flightFloor(ground, roof) {
  return Math.max(ground + CLEARANCE, roof + ROOF_CLEARANCE);
}

/**
 * Highest the raven's eye may go: the ceiling above the ground below, with a
 * soft band near the top where climbing fades out. Returns { max, thin }
 * where thin runs 0 to 1 through that band.
 */
export function flightCeiling(ground, altitude) {
  const band = 120;
  const thin = THREE.MathUtils.clamp((altitude - (CEILING - band)) / band, 0, 1);
  return { max: ground + CEILING, thin };
}

/**
 * Somewhere safe to land near (x, z), in scene coordinates: on open ground,
 * never on or inside a building or anything else solid, and inside the fog
 * wall. Searches outward in rings, nearest first.
 *
 * @param {number} x
 * @param {number} z
 * @param {object} o
 * @param {(x: number, z: number, r: number) => boolean} o.blocked  true if a circle there overlaps something solid
 * @param {(x: number, z: number) => number} o.roofAt  height of a building's top near there, or -Infinity
 * @param {(x: number, z: number) => boolean} o.inside  true if well inside the fog wall
 * @param {(x: number, z: number) => number} o.groundAt  terrain height
 * @param {(x: number, z: number) => boolean} [o.occupied]  true if a person, animal or cart stands there
 * @param {number} [o.radius]  clear space needed around the landing point
 * @param {number} [o.reach]  how far to search, metres
 * @returns {{ x: number, z: number } | null}
 */
export function findLandingSpot(x, z, { blocked, roofAt, inside, groundAt, occupied = () => false, radius = 1.4, reach = 160 }) {
  const ok = (px, pz) => {
    if (!inside(px, pz)) return false;
    if (roofAt(px, pz) > -Infinity) return false; // under an eave or over a roof
    if (blocked(px, pz, radius)) return false;
    if (occupied(px, pz)) return false;
    // Not on a bank too steep to stand on.
    const g = groundAt(px, pz);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs(groundAt(px + dx, pz + dz) - g) > 1.0) return false;
    return true;
  };
  if (ok(x, z)) return { x, z };
  const step = 1.5;
  for (let r = step; r <= reach; r += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
    const a0 = (r * 0.618) % (Math.PI * 2); // turn each ring a little so the search doesn't line up
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (ok(px, pz)) return { x: px, z: pz };
    }
  }
  return null;
}

/** Smooth 0..1 ease in and out. */
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** How long the glide down takes from a height above the landing spot, seconds. */
export function landingTime(drop, dist) {
  return THREE.MathUtils.clamp(1.1 + Math.sqrt(Math.max(0, drop)) * 0.17 + dist / 60, 1.1, 6);
}

/**
 * The raven's eye: the scene is drawn into an off-screen image, then bent
 * with a gentle barrel distortion (a light fish-eye) and a soft dark edge.
 * The off-screen image is marked so three.js tone-maps and colour-encodes into
 * it exactly as it would onto the screen, so every material looks the same
 * with the lens on as off; the lens pass then copies it unchanged.
 */
export class RavenLens {
  constructor(renderer) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.UnsignedByteType, depthBuffer: true });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    // Same output path as the screen: tone mapping and sRGB encoding in each
    // material's shader, stored as-is (three.js treats XR targets this way).
    // No multisampling: three.js resolves it differently for XR targets and
    // the image comes out black.
    this.target.isXRRenderTarget = true;
    this.uniforms = {
      image: { value: this.target.texture },
      strength: { value: 0 },
      aspect: { value: size.x / size.y },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D image; uniform float strength; uniform float aspect;
        varying vec2 vUv;
        void main() {
          // Barrel distortion: sample further out the further from the centre,
          // normalised so the corners stay put and the middle swells a little.
          vec2 c = vUv - 0.5;
          vec2 a = vec2(c.x * aspect, c.y);
          float r2 = dot(a, a);
          float rMax = 0.25 * (aspect * aspect + 1.0);
          float k = 0.42 * strength;
          vec2 uv = 0.5 + c * (1.0 + k * r2) / (1.0 + k * rMax);
          vec4 col = texture2D(image, uv);
          // A soft dark rim, like peering out past feathers.
          float v = smoothstep(0.35, 1.05, sqrt(r2 / rMax));
          col.rgb *= 1.0 - v * v * 0.42 * strength;
          gl_FragColor = vec4(col.rgb, 1.0);
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(size.x, size.y);
    this.uniforms.aspect.value = size.x / size.y;
  }

  render(scene, camera, strength) {
    const r = this.renderer;
    this.uniforms.strength.value = strength;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.scene, this.camera);
  }
}
