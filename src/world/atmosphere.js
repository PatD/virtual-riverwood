import * as THREE from 'three';

// Sky, light, fog and falling snow, all driven by a time of day (0–24 h) and a
// weather state (cloud cover, snowfall, wind, fog) that can come from live
// conditions in Clayton. Winter at 35.7° N: sunrise ~7:20, sunset ~17:10.

const KEYS = [
  // hour, sky top, sky horizon, fog, sun colour, sun intensity, ambient intensity
  [0, '#070b14', '#1a2234', '#1a222c', '#8fa5c8', 0.25, 0.6],
  [6.4, '#101a2e', '#3c3f58', '#323a46', '#8d9fbf', 0.25, 0.62],
  [7.6, '#4f6688', '#f0a87c', '#9a948f', '#ffb27a', 0.9, 0.65],
  [9.5, '#6f8fb6', '#cfd8e2', '#b4bcc6', '#ffe4c4', 1.7, 0.9],
  [13, '#7a9cc4', '#d6dee6', '#bcc4cc', '#fff1de', 2.0, 1.0],
  [15.6, '#6d8bb2', '#e6c7a8', '#b3b6b8', '#ffd2a0', 1.6, 0.85],
  [16.9, '#435a82', '#f29a62', '#8f8784', '#ff9a5c', 0.9, 0.75],
  [17.8, '#1a2440', '#6e5470', '#3f4350', '#9f8fb0', 0.3, 0.62],
  [19, '#0a1020', '#1f2638', '#1c242e', '#8fa5c8', 0.25, 0.6],
  [24, '#070b14', '#1a2234', '#1a222c', '#8fa5c8', 0.25, 0.6],
];

function sampleKeys(hour) {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1][0] <= hour) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = THREE.MathUtils.smoothstep(hour, a[0], b[0]);
  const c = (k) => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t);
  return { top: c(1), horizon: c(2), fog: c(3), sun: c(4), sunI: a[5] + (b[5] - a[5]) * t, ambI: a[6] + (b[6] - a[6]) * t };
}

const NOISE_GLSL = /* glsl */ `
  float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
  float fbm(vec2 p){ float v = 0.0; float a = 0.5; mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for(int i=0;i<5;i++){ v += a*vnoise(p); p = r * p * 2.02 + 3.1; a *= 0.5; } return v; }
  float fbm3(vec2 p){ float v = 0.0; float a = 0.5; for(int i=0;i<3;i++){ v += a*vnoise(p); p *= 2.1; a *= 0.5; } return v; }
`;

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hour = 15.25;
    this.baseFog = 0.0055;
    this.extraFog = 0; // added near the fog wall
    this.fogScale = 1; // thinned high above the village, so a raven can see the ground
    this.shadowFocus = null; // where shadows are centred, if not on the camera
    // Weather: the classic look until live conditions (if any) arrive.
    this.weather = { clouds: 0.55, snow: 0.45, windDir: new THREE.Vector2(0.8, -0.3), windSpeed: 12, fog: 0 };
    this.target = { ...this.weather, windDir: this.weather.windDir.clone() };
    this.time = 0;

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
    this.buildEnvironment();
    this.update(0, new THREE.Vector3());
  }

  /** Ease toward new weather over a few seconds. */
  setWeather(w) {
    this.target = {
      clouds: w.clouds ?? this.target.clouds,
      snow: w.snow ?? this.target.snow,
      windSpeed: w.windSpeed ?? this.target.windSpeed,
      windDir: w.windDir ? w.windDir.clone() : this.target.windDir,
      fog: w.fog ?? this.target.fog,
    };
  }

  /**
   * Image-based light: a small stand-in sky (gradient, cloud grey, a sun glow
   * and bright snow underfoot) is prefiltered into an environment map. Every
   * standard material then picks up soft sky light from above, cold bounce
   * from the snow below and a faint sheen toward the sun, which a hemisphere
   * light alone cannot do. Re-baked only when the light has changed enough.
   */
  buildEnvironment() {
    this.envUniforms = {
      top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, ground: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() },
    };
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
      uniforms: this.envUniforms, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunColor;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          vec3 sky = mix(horizon, top, pow(max(d.y, 0.0), 0.5));
          vec3 col = d.y >= 0.0 ? sky : mix(horizon, ground, smoothstep(0.0, -0.25, d.y));
          col += sunColor * pow(max(dot(d, sunDir), 0.0), 24.0) * 1.5;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })));
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envKey = null;
    this.scene.environmentIntensity = 0.55;
  }

  updateEnvironment(k, sunDir, overcast, night) {
    const key = [this.hour.toFixed(1), overcast.toFixed(1)].join();
    if (key === this.envKey || !this.renderer) return;
    this.envKey = key;
    const u = this.envUniforms;
    const grey = new THREE.Color(0xa4acb6).multiplyScalar(1 - night * 0.85);
    u.top.value.copy(k.top).lerp(grey, overcast * 0.7).multiplyScalar(k.ambI);
    u.horizon.value.copy(k.horizon).lerp(grey, overcast * 0.5).multiplyScalar(k.ambI);
    // Snow throws back what falls on it: sun plus sky, blue-white
    u.ground.value.setRGB(0.78, 0.82, 0.9).multiplyScalar(k.ambI * 0.55 + k.sunI * (1 - overcast * 0.8) * 0.25);
    u.sunDir.value.copy(sunDir);
    u.sunColor.value.copy(k.sun).multiplyScalar(night > 0.9 ? 0 : (1 - overcast * 0.85));
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 50);
    this.envTarget?.dispose();
    this.envTarget = rt;
    this.scene.environment = rt.texture;
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(1500, 48, 24);
    this.skyUniforms = {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      glow: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
      moonDir: { value: new THREE.Vector3(-0.35, 0.62, 0.7).normalize() },
      night: { value: 0 },
      time: { value: 0 },
      clouds: { value: 0.5 },
      wind: { value: new THREE.Vector2(1, 0) },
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
        uniform vec3 top; uniform vec3 horizon; uniform vec3 glow; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 moonDir;
        uniform float night; uniform float time; uniform float clouds; uniform vec2 wind;
        varying vec3 vDir;
        ${NOISE_GLSL}
        float hash3(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }

        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          float hp = max(h, 0.0);
          float sd = max(dot(d, sunDir), 0.0);
          float day = 1.0 - night;

          // --- base gradient, with a deeper blue overhead on clear days
          vec3 col = mix(horizon, top, pow(hp, 0.45));
          col = mix(col, top * vec3(0.8, 0.9, 1.15), smoothstep(0.35, 1.0, hp) * (1.0 - clouds) * day * 0.6);

          // --- sunrise / sunset: a warm band low on the sun's side, rose and violet above it
          float lowSun = smoothstep(0.4, 0.0, sunDir.y) * smoothstep(-0.25, 0.0, sunDir.y);
          float band = pow(1.0 - hp, 5.0);
          float side = 0.3 + 0.7 * pow(sd, 2.0);
          col += glow * band * side * lowSun * 1.1;
          col += vec3(0.55, 0.32, 0.55) * pow(1.0 - hp, 2.0) * smoothstep(0.6, 1.0, 1.0 - hp) * lowSun * 0.18;
          // The pinkish "belt" opposite the sun
          float anti = max(dot(d, -sunDir), 0.0);
          col += vec3(0.45, 0.3, 0.45) * pow(anti, 3.0) * band * lowSun * 0.25;

          // --- sun disc and halo, dimmed by cloud
          float sunVis = 1.0 - clouds * 0.75;
          col += sunColor * (pow(sd, 1200.0) * 4.0 + pow(sd, 60.0) * 0.35 + pow(sd, 8.0) * 0.12) * sunVis * day;

          // --- night: stars, moon, aurora
          float starMask = 0.0, auroraAmt = 0.0; vec3 aur = vec3(0.0);
          if (night > 0.05) {
            vec3 sp = floor(d * 380.0);
            float s = hash3(sp);
            float tw = 0.6 + 0.4 * sin(time * (2.0 + s * 5.0) + s * 40.0);
            starMask = step(0.9975, s) * smoothstep(0.05, 0.35, h) * tw;
            float big = step(0.99965, hash3(floor(d * 140.0)));
            starMask += big * smoothstep(0.05, 0.3, h) * 1.5;
            // Moon
            float md = dot(d, moonDir);
            float disc = smoothstep(0.99955, 0.99975, md);
            float crater = 0.85 + 0.15 * vnoise((d.xz - moonDir.xz) * 900.0);
            col += vec3(0.92, 0.94, 1.0) * disc * crater * night * 1.4;
            col += vec3(0.5, 0.6, 0.8) * pow(max(md, 0.0), 300.0) * 0.35 * night;
            col += vec3(0.25, 0.32, 0.45) * pow(max(md, 0.0), 12.0) * 0.12 * night;
            // Aurora: layered curtains drifting slowly across the northern sky (-Z)
            float north = smoothstep(0.2, -0.6, d.z);
            if (h > 0.02 && north > 0.0) {
              for (int i = 0; i < 6; i++) {
                float fi = float(i);
                float layerH = 0.25 + fi * 0.06;
                vec2 p = d.xz / (h + layerH) ;
                float n = fbm3(vec2(p.x * 1.4 + time * 0.015 + fi * 0.13, p.y * 0.35 - time * 0.01));
                float curtain = smoothstep(0.52, 0.72, n) * smoothstep(0.85, 0.55, n);
                vec3 c = mix(vec3(0.1, 0.95, 0.55), vec3(0.55, 0.25, 0.85), fi / 5.0);
                aur += c * curtain * (1.0 - fi / 7.0);
              }
              auroraAmt = north * smoothstep(0.02, 0.2, h) * smoothstep(1.0, 0.4, h);
            }
          }

          // --- clouds, projected onto a dome above the village
          float cl = 0.0;
          if (h > -0.02) {
            vec2 uv = d.xz / (hp + 0.1) * 0.9;
            vec2 drift = wind * time * 0.0025;
            vec2 q = vec2(fbm(uv + drift), fbm(uv + drift + vec2(5.2, 1.3)));
            float n = fbm(uv * 1.3 + q * 0.9 + drift * 1.6);
            float thresh = mix(0.72, 0.18, clouds);
            float dens = smoothstep(thresh, thresh + 0.35, n);
            cl = smoothstep(thresh - 0.05, thresh + 0.18, n) * smoothstep(-0.02, 0.18, h);
            // Light: bright, sun-tinted tops; grey-blue bellies; silver edges near the sun
            vec3 belly = mix(mix(vec3(0.45, 0.48, 0.55), horizon * 0.8, 0.5), vec3(0.09, 0.11, 0.16), night);
            vec3 lit = mix(vec3(1.0), sunColor, 0.55) * (0.85 + pow(sd, 6.0) * 0.8) * mix(1.0, 0.12, night);
            lit = mix(lit, glow * 1.2 + vec3(0.2), lowSun * 0.6);
            vec3 ccol = mix(lit, belly, dens * 0.75 + clouds * 0.25);
            ccol += sunColor * pow(sd, 10.0) * (1.0 - dens) * 0.9 * day;
            // Moonlit edges
            ccol += vec3(0.25, 0.3, 0.4) * pow(max(dot(d, moonDir), 0.0), 8.0) * (1.0 - dens) * night * 0.5;
            col = mix(col, ccol, cl);
            // Heavy overcast flattens everything into a soft grey lid
            col = mix(col, belly * 1.15, clouds * clouds * 0.55 * smoothstep(0.0, 0.25, h));
          }
          float clear = 1.0 - cl;
          col += vec3(starMask) * clear * (1.0 - clouds * 0.8) * night;
          col += aur * auroraAmt * clear * (1.0 - clouds) * night * 0.55;

          // Below the horizon: fog
          col = mix(col, horizon, smoothstep(0.03, -0.05, h));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    // Drawn after everything solid (it sits at the far plane), so the clouds
    // are only worked out for pixels where sky shows.
    this.sky.renderOrder = 1000;
    this.scene.add(this.sky);
  }

  buildSnow() {
    // Up to a moderate fall only part of the first 12,000 flakes are drawn;
    // heavier snow adds the rest, and bigger flakes with them (see update).
    const N = 36000;
    this.snowN = 12000;
    this.snowExtra = N - this.snowN;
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
      heavy: { value: 0 },
      drift: { value: new THREE.Vector2(0.35, 0) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.snowUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float seed; uniform float time; uniform vec3 origin; uniform float box; uniform float heavy; uniform vec2 drift;
        varying float vAlpha;
        void main(){
          vec3 p = position;
          float fall = 0.9 + seed * 0.7;
          p.y = mod(p.y - time * fall, 30.0);
          p.x += sin(time * (0.4 + seed) + seed * 40.0) * 0.8 + time * drift.x;
          p.z += cos(time * (0.3 + seed * 0.8) + seed * 17.0) * 0.6 + time * drift.y;
          // Wrap the flakes in a box that follows the camera.
          p.x = mod(p.x - origin.x + box * 0.5, box) - box * 0.5 + origin.x;
          p.z = mod(p.z - origin.z + box * 0.5, box) - box * 0.5 + origin.z;
          p.y += origin.y - 8.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = clamp((0.5 + seed * 0.9) * 26.0 * (1.0 + heavy) / max(d, 0.5), 1.0 + heavy, 6.0 + 5.0 * heavy);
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
    this.time += dt;
    // Ease the weather toward its target
    const w = this.weather, tg = this.target, e = 1 - Math.exp(-dt * 0.4);
    w.clouds += (tg.clouds - w.clouds) * e;
    w.snow += (tg.snow - w.snow) * e;
    w.fog += (tg.fog - w.fog) * e;
    w.windSpeed += (tg.windSpeed - w.windSpeed) * e;
    w.windDir.lerp(tg.windDir, e).normalize();

    const k = sampleKeys(this.hour);
    // Sun path: low in the southern sky.
    const dayT = (this.hour - 7.3) / (17.2 - 7.3);
    const elev = Math.sin(Math.PI * THREE.MathUtils.clamp(dayT, -0.15, 1.15)) * 0.55;
    const az = Math.PI * (0.25 + 0.5 * dayT); // east -> south -> west
    // Scene: +X east, -Z north, so the winter sun stays on the +Z (south) side.
    const sunDir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.max(elev, -0.2), Math.sin(az) * Math.cos(elev)).normalize();

    const night = this.darkness;
    const overcast = w.clouds;
    const lightDir = night > 0.85 ? new THREE.Vector3(0.3, 0.8, 0.4).normalize() : sunDir.clone().setY(Math.max(sunDir.y, 0.12)).normalize();
    const focus = this.shadowFocus || camPos;
    this.sun.position.copy(focus).addScaledVector(lightDir, 150);
    this.sun.target.position.copy(focus);
    // Snap the shadow camera to texels to stop shimmering.
    const texel = 140 / 2048;
    this.sun.target.position.x = Math.round(this.sun.target.position.x / texel) * texel;
    this.sun.target.position.z = Math.round(this.sun.target.position.z / texel) * texel;
    this.sun.color.copy(k.sun).lerp(new THREE.Color(0xdde4ec), overcast * 0.6);
    // Clouds soften direct sun and lift the ambient fill a little
    this.sun.intensity = k.sunI * (1 - overcast * 0.8);
    // The environment map now carries most of the sky fill; the hemisphere light just tops it up.
    this.hemi.intensity = k.ambI * (1 + overcast * 0.25) * 0.55;
    this.updateEnvironment(k, sunDir, overcast, night);
    this.hemi.color.copy(k.horizon).lerp(new THREE.Color(night > 0.5 ? 0x8aa0c8 : 0xffffff), 0.4 + night * 0.3);
    this.hemi.groundColor.copy(k.fog).lerp(new THREE.Color(0x6a7890), night * 0.6).multiplyScalar(0.8);

    // Clear skies read bluer, overcast skies greyer
    const grey = new THREE.Color(0x9aa3ad).multiplyScalar(1 - night * 0.85);
    this.skyUniforms.top.value.copy(k.top).lerp(grey, overcast * 0.7);
    this.skyUniforms.glow.value.copy(k.horizon).multiply(new THREE.Color(1.0, 0.75, 0.6)).multiplyScalar(1 - overcast * 0.6);
    this.skyUniforms.sunDir.value.copy(sunDir);
    this.skyUniforms.sunColor.value.copy(k.sun).multiplyScalar(night > 0.9 ? 0 : 1);
    this.skyUniforms.night.value = night;
    this.skyUniforms.time.value = this.time;
    this.skyUniforms.clouds.value = overcast;
    this.skyUniforms.wind.value.copy(w.windDir).multiplyScalar(0.5 + w.windSpeed / 12);
    this.sky.position.copy(camPos);

    const fogCol = k.fog.clone().lerp(grey.clone().lerp(new THREE.Color(0xcfd5db), 1 - night), overcast * 0.25)
      .lerp(new THREE.Color(0xd8dde2), Math.min((this.extraFog + w.fog) * 30, 0.6) * (1 - night * 0.7));
    this.scene.fog.color.copy(fogCol);
    // Snowfall and fog both thicken the air
    this.scene.fog.density = (this.baseFog * (0.75 + overcast * 0.25 + w.snow * 0.35) + w.fog) * this.fogScale + this.extraFog;
    this.scene.background.copy(fogCol);
    // The horizon melts into the fog
    this.skyUniforms.horizon.value.copy(fogCol).lerp(k.horizon, 0.3 * (1 - overcast * 0.5));

    this.snowUniforms.time.value += dt;
    this.snowUniforms.origin.value.copy(camPos);
    this.snowUniforms.brightness.value = 0.55 + 0.45 * (1 - night);
    const drift = 0.15 + w.windSpeed / 25;
    this.snowUniforms.drift.value.set(w.windDir.x * drift, w.windDir.y * drift);
    const amount = THREE.MathUtils.clamp(w.snow, 0, 1), heavy = THREE.MathUtils.smoothstep(amount, 0.5, 1);
    this.snow.geometry.setDrawRange(0, Math.floor(this.snowN * amount + this.snowExtra * heavy));
    this.snowUniforms.heavy.value = heavy;
    this.snow.visible = w.snow > 0.01;
  }
}
