import * as THREE from 'three';
import { lightInView } from './viewcull.js';

// Chimney smoke, campfire flames and the warm lights of lanterns and windows.
// Only things near the player are simulated or lit.

const SMOKE_N = 1400;
const PER_CHIMNEY = 22;

export class Effects {
  constructor(scene, village, materials) {
    this.village = village;
    this.materials = materials;
    this.time = 0;
    this.buildSmoke(scene);
    this.buildFlames(scene);
    this.magic = null; // the magician's staff: { x, y, z, color, pulse, distance }
    this.lights = [];
    for (let i = 0; i < 8; i++) {
      const l = new THREE.PointLight(0xffa050, 0, 14, 1.6);
      scene.add(l);
      this.lights.push(l);
    }
  }

  buildSmoke(scene) {
    const geo = new THREE.BufferGeometry();
    this.smokePos = new Float32Array(SMOKE_N * 3);
    this.smokeAge = new Float32Array(SMOKE_N);
    this.smokeSeed = new Float32Array(SMOKE_N);
    for (let i = 0; i < SMOKE_N; i++) { this.smokeAge[i] = 2; this.smokeSeed[i] = Math.random(); }
    geo.setAttribute('position', new THREE.BufferAttribute(this.smokePos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('age', new THREE.BufferAttribute(this.smokeAge, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('seed', new THREE.BufferAttribute(this.smokeSeed, 1));
    this.smokeUniforms = { tint: { value: new THREE.Color(0x9a9ea4) }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.smokeUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float age; attribute float seed;
        varying float vAge; varying float vSeed; varying float vDist;
        void main(){
          vAge = age; vSeed = seed;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (1.2 + age * 5.0) * 300.0 / max(vDist, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 tint; uniform vec3 fogColor; uniform float fogDensity;
        varying float vAge; varying float vSeed; varying float vDist;
        void main(){
          if (vAge >= 1.0) discard;
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c);
          float puff = smoothstep(0.5, 0.0, r);
          float a = puff * smoothstep(0.0, 0.08, vAge) * (1.0 - vAge) * 0.38;
          float fog = 1.0 - exp(-fogDensity * fogDensity * vDist * vDist);
          vec3 col = mix(tint * (0.85 + 0.3 * vSeed), fogColor, fog);
          gl_FragColor = vec4(col, a * (1.0 - fog * 0.8));
        }`,
    });
    this.smoke = new THREE.Points(geo, mat);
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
    this.smokeCursor = 0;
    this.spawnAcc = 0;
  }

  buildFlames(scene) {
    // Each fire gets a few flickering additive sprites; drawn as one Points cloud.
    const fires = this.village.fires;
    const N = fires.length * 6;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N), scale = new Float32Array(N);
    fires.forEach((f, i) => {
      for (let k = 0; k < 6; k++) {
        const j = i * 6 + k;
        pos[j * 3] = f.x + (Math.random() - 0.5) * 0.4;
        pos[j * 3 + 1] = f.y + Math.random() * 0.2;
        pos[j * 3 + 2] = f.z + (Math.random() - 0.5) * 0.4;
        seed[j] = Math.random();
        scale[j] = f.y > 1 ? 0.6 : 1; // braziers are smaller than campfires
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('scale', new THREE.BufferAttribute(scale, 1));
    this.flameUniforms = { time: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.flameUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float seed; attribute float scale; uniform float time; varying float vSeed; varying float vT;
        void main(){
          vSeed = seed;
          float t = fract(time * (0.9 + seed * 0.8) + seed);
          vT = t;
          vec3 p = position + vec3(sin(time * 7.0 + seed * 20.0) * 0.08, t * 0.9 * scale, cos(time * 5.0 + seed * 9.0) * 0.08);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = scale * (1.0 - t * 0.7) * 520.0 / max(-mv.z, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vSeed; varying float vT;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(c * vec2(1.4, 1.0)));
          vec3 col = mix(vec3(1.0, 0.75, 0.35), vec3(0.9, 0.25, 0.05), vT);
          gl_FragColor = vec4(col * a * (1.0 - vT) * 1.3, 1.0);
        }`,
    });
    this.flames = new THREE.Points(geo, mat);
    this.flames.frustumCulled = false;
    scene.add(this.flames);
  }

  /**
   * A great fire: a wide, tall stand of flames around p, burning only while the
   * returned object is visible. Drawn with the campfires' own material.
   */
  blaze(scene, p, { radius = 0.9, height = 1.6, count = 60 } = {}) {
    const pos = new Float32Array(count * 3), seed = new Float32Array(count), scale = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius, up = 1 - r / radius;
      pos.set([p.x + Math.cos(a) * r, p.y + Math.random() * height * (0.2 + 0.8 * up), p.z + Math.sin(a) * r], i * 3);
      seed[i] = Math.random();
      scale[i] = 1.1 + up * 1.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('scale', new THREE.BufferAttribute(scale, 1));
    geo.boundingSphere = new THREE.Sphere(p.clone(), radius + height + 4);
    const pts = new THREE.Points(geo, this.flames.material);
    scene.add(pts);
    return pts;
  }

  update(dt, cam, darkness, fog, weather, frustum = null) {
    this.time += dt;
    this.flameUniforms.time.value = this.time;

    // ---- smoke ----
    const near = [];
    for (const c of this.village.chimneys) {
      const d = (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2;
      if (d < 220 * 220) near.push([d, c]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const active = near.slice(0, Math.floor(SMOKE_N / PER_CHIMNEY)).map((n) => n[1]);
    // Spawn rate so each chimney keeps ~PER_CHIMNEY puffs alive over ~9 s
    const LIFE = 9;
    this.spawnAcc += dt * (active.length * PER_CHIMNEY) / LIFE;
    while (this.spawnAcc >= 1 && active.length) {
      this.spawnAcc -= 1;
      const c = active[Math.floor(Math.random() * active.length)];
      const i = this.smokeCursor;
      this.smokeCursor = (this.smokeCursor + 1) % SMOKE_N;
      this.smokePos[i * 3] = c.x + (Math.random() - 0.5) * 0.3;
      this.smokePos[i * 3 + 1] = c.y;
      this.smokePos[i * 3 + 2] = c.z + (Math.random() - 0.5) * 0.3;
      this.smokeAge[i] = 0;
    }
    const ws = weather ? 0.3 + weather.windSpeed / 15 : 0.6;
    const wind = weather ? [weather.windDir.x * ws, weather.windDir.y * ws] : [0.55, -0.2];
    for (let i = 0; i < SMOKE_N; i++) {
      if (this.smokeAge[i] >= 1) continue;
      const a = (this.smokeAge[i] += dt / LIFE);
      const s = this.smokeSeed[i];
      this.smokePos[i * 3] += (wind[0] * a * 1.6 + Math.sin(this.time * 0.7 + s * 30) * 0.15) * dt;
      this.smokePos[i * 3 + 1] += (1.1 - a * 0.6) * dt;
      this.smokePos[i * 3 + 2] += (wind[1] * a * 1.6 + Math.cos(this.time * 0.5 + s * 17) * 0.15) * dt;
    }
    this.smoke.geometry.attributes.position.needsUpdate = true;
    this.smoke.geometry.attributes.age.needsUpdate = true;
    this.smokeUniforms.fogColor.value.copy(fog.color);
    this.smokeUniforms.fogDensity.value = fog.density;
    this.smokeUniforms.tint.value.setScalar(0.62 - darkness * 0.35);

    // ---- windows and lantern glow ----
    const glow = 0.45 + darkness * 1.6;
    this.materials.glow.color.setRGB(glow, glow * 0.95, glow * 0.9);

    // ---- real lights on the closest fires and (after dusk) lanterns ----
    const cands = [];
    for (const f of this.village.fires) cands.push([(f.x - cam.x) ** 2 + (f.z - cam.z) ** 2, f, 1]);
    if (darkness > 0.2) for (const l of this.village.lights) {
      const d = (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2;
      if (d < 60 * 60) cands.push([d, l, 0.55]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    let used = 0;
    // The magician's staff borrows the first light while he is near.
    const M = this.magic;
    if (M && M.pulse > 0 && (M.x - cam.x) ** 2 + (M.z - cam.z) ** 2 < 80 * 80) {
      const light = this.lights[0];
      light.position.set(M.x, M.y, M.z);
      light.distance = M.distance;
      if (!frustum || lightInView(frustum, light.position, light.distance)) {
        used = 1;
        light.color.copy(M.color);
        light.intensity = M.pulse * (0.4 + darkness * 0.8);
      }
    }
    for (let i = 0; i < this.lights.length && used < this.lights.length; i++) {
      const c = cands[i];
      if (!c || c[0] > 80 * 80) break;
      const light = this.lights[used];
      light.position.copy(c[1]);
      light.position.y += 0.3;
      const great = c[1].great; // the Yule bonfire
      if (great) light.position.y += 1.2;
      light.distance = great ? 32 : c[2] === 1 ? 16 : 11;
      if (frustum && !lightInView(frustum, light.position, light.distance)) continue; // lights nothing you can see
      used++;
      light.color.set(0xffa050);
      const flicker = 0.85 + Math.sin(this.time * 13 + i * 3) * 0.08 + Math.sin(this.time * 29 + i) * 0.06;
      const base = great ? 22 : c[2] === 1 ? 6 : 3.5 * darkness;
      light.intensity = base * flicker * (0.4 + darkness * 0.8);
    }
    for (let i = used; i < this.lights.length; i++) this.lights[i].intensity = 0;
  }
}
