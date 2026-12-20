import * as THREE from 'three';

// Sky, light, fog and falling snow, all driven by a time of day (0–24 h).
// Winter at 35.7° N: the sun rises around 7:20 and sets around 17:10.

const KEYS = [
  // hour, sky top, sky horizon, fog, sun colour, sun intensity, ambient intensity
  [0, '#0b1018', '#1d2633', '#1a222c', '#8fa5c8', 0.25, 0.6],
  [6.4, '#141c2a', '#3a4352', '#323a46', '#8d9fbf', 0.25, 0.62],
  [7.6, '#5d6f86', '#d6a98a', '#9a948f', '#ffb27a', 0.9, 0.65],
  [9.5, '#7d93ab', '#c9d2db', '#b4bcc6', '#ffe4c4', 1.7, 0.9],
  [13, '#8aa0b8', '#d2d9e0', '#bcc4cc', '#fff1de', 2.0, 1.0],
  [15.6, '#7a8ea6', '#d8c8b8', '#b3b6b8', '#ffd2a0', 1.6, 0.85],
  [16.9, '#4f5d75', '#e0a079', '#8f8784', '#ff9a5c', 0.9, 0.75],
  [17.8, '#1f2738', '#5b5260', '#3f4350', '#9f8fb0', 0.3, 0.62],
  [19, '#0d131d', '#222b38', '#1c242e', '#8fa5c8', 0.25, 0.6],
  [24, '#0b1018', '#1d2633', '#1a222c', '#8fa5c8', 0.25, 0.6],
];

function sampleKeys(hour) {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1][0] <= hour) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = THREE.MathUtils.smoothstep(hour, a[0], b[0]);
  const c = (k) => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t);
  return { top: c(1), horizon: c(2), fog: c(3), sun: c(4), sunI: a[5] + (b[5] - a[5]) * t, ambI: a[6] + (b[6] - a[6]) * t };
}

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hour = 15.25;
    this.baseFog = 0.0055;
    this.extraFog = 0; // added near the fog wall

    scene.fog = new THREE.FogExp2(0xbcc4cc, this.baseFog);
    scene.background = new THREE.Color(0xbcc4cc);

    this.hemi = new THREE.HemisphereLight(0xdfe8f2, 0x8a8a8f, 0.9);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff1de, 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -70; s.right = 70; s.top = 70; s.bottom = -70; s.near = 1; s.far = 400;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);

    this.buildSky();
    this.buildSnow();
    this.update(0, new THREE.Vector3());
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(1500, 32, 16);
    this.skyUniforms = {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
      night: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; uniform float night;
        varying vec3 vDir;
        float hash(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 col = mix(horizon, top, pow(max(h, 0.0), 0.55));
          float s = max(dot(vDir, sunDir), 0.0);
          col += sunColor * (pow(s, 600.0) * 1.4 + pow(s, 12.0) * 0.18);
          // A few stars through gaps in the cloud at night.
          float star = step(0.9992, hash(floor(vDir * 420.0))) * smoothstep(0.1, 0.4, h) * night;
          col += vec3(star) * 0.8;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
  }

  buildSnow() {
    const N = 9000;
    this.snowBox = 60;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.snowBox;
      pos[i * 3 + 1] = Math.random() * 30;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.snowBox;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.snowUniforms = {
      time: { value: 0 },
      origin: { value: new THREE.Vector3() },
      box: { value: this.snowBox },
      brightness: { value: 1 },
      fogColor: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.snowUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float seed; uniform float time; uniform vec3 origin; uniform float box;
        varying float vAlpha;
        void main(){
          vec3 p = position;
          float fall = 0.9 + seed * 0.7;
          p.y = mod(p.y - time * fall, 30.0);
          p.x += sin(time * (0.4 + seed) + seed * 40.0) * 0.8 + time * 0.35;
          p.z += cos(time * (0.3 + seed * 0.8) + seed * 17.0) * 0.6;
          // Wrap the flakes in a box that follows the camera.
          p.x = mod(p.x - origin.x + box * 0.5, box) - box * 0.5 + origin.x;
          p.z = mod(p.z - origin.z + box * 0.5, box) - box * 0.5 + origin.z;
          p.y += origin.y - 8.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = clamp((0.5 + seed * 0.9) * 26.0 / max(d, 0.5), 1.0, 6.0);
          vAlpha = smoothstep(0.5, 2.5, d) * (1.0 - smoothstep(18.0, 30.0, d));
        }`,
      fragmentShader: /* glsl */ `
        uniform float brightness; varying float vAlpha;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.1, length(c)) * vAlpha * 0.9;
          gl_FragColor = vec4(vec3(brightness), a);
        }`,
    });
    this.snow = new THREE.Points(geo, mat);
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  /** 0 at noon … 1 at deep night. */
  get darkness() {
    const h = this.hour;
    if (h > 8 && h < 16.5) return 0;
    if (h >= 16.5 && h <= 18.2) return (h - 16.5) / 1.7;
    if (h >= 6.4 && h <= 8) return 1 - (h - 6.4) / 1.6;
    return 1;
  }

  update(dt, camPos) {
    const k = sampleKeys(this.hour);
    // Sun path: low in the southern sky.
    const dayT = (this.hour - 7.3) / (17.2 - 7.3);
    const elev = Math.sin(Math.PI * THREE.MathUtils.clamp(dayT, -0.15, 1.15)) * 0.55;
    const az = Math.PI * (0.25 + 0.5 * dayT); // east -> south -> west
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.max(elev, -0.2), Math.sin(az) * Math.cos(elev)).normalize();
    // Scene: +X east, -Z north, so the winter sun stays on the +Z (south) side.
    const sunDir = dir;

    const night = this.darkness;
    const lightDir = night > 0.85 ? new THREE.Vector3(0.3, 0.8, 0.4).normalize() : sunDir.clone().setY(Math.max(sunDir.y, 0.12)).normalize();
    this.sun.position.copy(camPos).addScaledVector(lightDir, 150);
    this.sun.target.position.copy(camPos);
    // Snap the shadow camera to texels to stop shimmering.
    const texel = 140 / 2048;
    this.sun.target.position.x = Math.round(this.sun.target.position.x / texel) * texel;
    this.sun.target.position.z = Math.round(this.sun.target.position.z / texel) * texel;
    this.sun.color.copy(k.sun);
    this.sun.intensity = k.sunI;
    this.hemi.intensity = k.ambI;
    this.hemi.color.copy(k.horizon).lerp(new THREE.Color(night > 0.5 ? 0x8aa0c8 : 0xffffff), 0.4 + night * 0.3);
    this.hemi.groundColor.copy(k.fog).lerp(new THREE.Color(0x6a7890), night * 0.6).multiplyScalar(0.8);

    this.skyUniforms.top.value.copy(k.top);
    this.skyUniforms.sunDir.value.copy(sunDir);
    this.skyUniforms.sunColor.value.copy(k.sun).multiplyScalar(night > 0.9 ? 0 : 1);
    this.skyUniforms.night.value = night;
    this.sky.position.copy(camPos);

    const fogCol = k.fog.clone().lerp(new THREE.Color(0xd8dde2), Math.min(this.extraFog * 30, 0.6) * (1 - night * 0.7));
    this.scene.fog.color.copy(fogCol);
    this.scene.fog.density = this.baseFog + this.extraFog;
    this.scene.background.copy(fogCol);
    // The horizon melts into the fog; the sunset tint shows as glow around the sun.
    this.skyUniforms.horizon.value.copy(fogCol).lerp(k.horizon, 0.25);

    this.snowUniforms.time.value += dt;
    this.snowUniforms.origin.value.copy(camPos);
    this.snowUniforms.brightness.value = 0.55 + 0.45 * (1 - night);
  }
}
