import * as THREE from 'three';

// What can be skipped this frame without changing the picture: lights whose
// reach is out of view, and shadow casters whose shadow falls out of view.

const _m = new THREE.Matrix4();
const _s = new THREE.Sphere();

/** The camera's view volume, for this frame. */
export function viewFrustum(camera, out = new THREE.Frustum()) {
  camera.updateMatrixWorld();
  return out.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}

/** Can a light at `p` reaching `distance` metres touch anything in view? */
export function lightInView(frustum, p, distance) {
  _s.center.copy(p); _s.radius = distance;
  return frustum.intersectsSphere(_s);
}

// Every count of lights needs its own version of each shader, so only a few
// counts are used, and each only once its shaders are ready (see Effects.prepareLights).
export const LIGHT_STEPS = [0, 2, 4, 8];
export const lightStep = (n, ready = LIGHT_STEPS) => LIGHT_STEPS.find((s) => s >= n && ready.includes(s)) ?? LIGHT_STEPS.at(-1);

/**
 * Could the shadow of a bounding sphere fall in view? The sphere is swept
 * along the light until it is well under the ground; it can be skipped only
 * if the whole sweep lies outside one side of the view.
 * @param {THREE.Vector3} dir unit vector pointing from the sun to the ground
 */
export function shadowInView(frustum, sphere, dir) {
  const c = sphere.center, r = sphere.radius;
  const reach = Math.min(400, (2 * r + 40) / Math.max(0.05, -dir.y));
  for (const { normal: n, constant } of frustum.planes) {
    const start = n.dot(c) + constant;
    if (start < -r && start + n.dot(dir) * reach < -r) return false;
  }
  return true;
}
