import * as THREE from 'three';
import { mulberry32 } from './data.js';

// Procedural, tileable textures painted on canvases at start-up: no image
// downloads, no third-party art. They are mostly greyscale so vertex colours
// can tint each house differently.

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

// Detail level for the painted albedo canvases: 2 on desktop (1024 px tiles for
// the close-up timber, stone and roofs), 1 on phones. Painters keep drawing in
// their own 512/256 px units; the context is scaled so edges come out sharper.
let Q = 1;
function paint(size) {
  const [c, g] = canvas(size * Q);
  g.scale(Q, Q);
  c.detail = Q;
  return [c, g];
}

/** Fine per-pixel grain and pores at full resolution, so the extra pixels carry real detail. */
function grain(c, amount, seed) {
  if (Q === 1) return c;
  const S = c.width, g = c.getContext('2d'), img = g.getImageData(0, 0, S, S), d = img.data, r = mulberry32(seed);
  for (let i = 0; i < S * S; i++) {
    const n = (r() - 0.5) * amount + (r() < 0.004 ? -amount * 2 : 0);
    d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function toTexture(c, metres, colour = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- relief
// Each albedo canvas also yields a height field. From it come a normal map
// (Sobel, wrapping at the edges so it still tiles) and a roughness map
// (crevices rougher and darker, raised faces a little smoother).

function luminance(c) {
  const S = c.width, d = c.getContext('2d').getImageData(0, 0, S, S).data;
  const h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) h[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  return h;
}

/** Normal map canvas from a height field (0..1), `strength` = slope gain. */
export function normalFromHeight(h, S, strength) {
  const [c, g] = canvas(S);
  const img = g.createImageData(S, S), o = img.data;
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    // Canvas y runs down while texture v runs up, so +dy flips.
    let nx = -dx * strength, ny = dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * S + x) * 4;
    o[i] = (nx / l * 0.5 + 0.5) * 255; o[i + 1] = (ny / l * 0.5 + 0.5) * 255; o[i + 2] = (nz / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Roughness map canvas (green channel): base roughness, rougher where the height is low. */
export function roughnessFromHeight(h, S, base, amp) {
  const [c, g] = canvas(S);
  const img = g.createImageData(S, S), o = img.data;
  for (let i = 0; i < S * S; i++) {
    const v = Math.min(1, Math.max(0.05, base + (0.5 - h[i]) * amp)) * 255;
    o[i * 4] = v; o[i * 4 + 1] = v; o[i * 4 + 2] = v; o[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Albedo, normal and roughness textures for one material. */
function surface(c, metres, { strength, rough, roughAmp, height }) {
  const S = c.width, h = height || luminance(c);
  // Slopes are per pixel, so finer canvases need more gain for the same relief.
  const gain = c.detail || 1;
  return {
    map: toTexture(c, metres),
    normalMap: toTexture(normalFromHeight(h, S, strength * gain), metres, false),
    roughnessMap: toTexture(roughnessFromHeight(h, S, rough, roughAmp), metres, false),
  };
}

/** Logs are round: a cosine bulge per course, sunk at the chinking, with grain from the albedo. */
function logHeight(c, n) {
  const S = c.width, lum = luminance(c), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const f = (y % (S / n)) / (S / n);
    const bulge = Math.sin(Math.PI * Math.min(1, f / 0.97));
    for (let x = 0; x < S; x++) h[y * S + x] = bulge * 0.85 + (lum[y * S + x] - 0.4) * 0.25;
  }
  return h;
}

// Draw with wrap-around so the texture tiles seamlessly.
function wrapDraw(size, fn) {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) fn(dx, dy);
}

function logs() {
  const S = 512, [c, g] = paint(S), r = mulberry32(11);
  g.fillStyle = '#7a6a58'; g.fillRect(0, 0, S, S);
  const n = 8; // 8 logs per 2 m tile = 25 cm logs
  const h = S / n;
  for (let i = 0; i < n; i++) {
    const y = i * h;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    // Lighter than before: the normal map now does the rounding, so less is baked in.
    const base = 150 + r() * 35;
    grad.addColorStop(0, `rgb(${base * 0.55},${base * 0.5},${base * 0.43})`);
    grad.addColorStop(0.18, `rgb(${base},${base * 0.87},${base * 0.72})`);
    grad.addColorStop(0.6, `rgb(${base * 0.92},${base * 0.8},${base * 0.66})`);
    grad.addColorStop(1, `rgb(${base * 0.45},${base * 0.4},${base * 0.34})`);
    g.fillStyle = grad; g.fillRect(0, y, S, h);
    // Grain
    for (let k = 0; k < 60; k++) {
      g.strokeStyle = `rgba(40,28,18,${0.08 + r() * 0.12})`;
      g.lineWidth = 1;
      const yy = y + 4 + r() * (h - 8), x0 = r() * S, len = 40 + r() * 200;
      g.beginPath(); g.moveTo(x0, yy); g.bezierCurveTo(x0 + len / 3, yy + r() * 3 - 1.5, x0 + (2 * len) / 3, yy + r() * 3 - 1.5, x0 + len, yy); g.stroke();
    }
    // Knots
    for (let k = 0; k < 2; k++) {
      const x = r() * S, yy = y + h * (0.35 + r() * 0.3);
      g.fillStyle = 'rgba(50,34,22,0.55)';
      g.beginPath(); g.ellipse(x, yy, 6 + r() * 6, 3 + r() * 2, 0, 0, Math.PI * 2); g.fill();
    }
    // Chinking (pale clay) between logs
    g.fillStyle = 'rgba(190,180,160,0.55)'; g.fillRect(0, y + h - 3, S, 3);
  }
  return c;
}

function planks() {
  const S = 256, [c, g] = paint(S), r = mulberry32(5);
  const n = 8, w = S / n;
  for (let i = 0; i < n; i++) {
    const v = 105 + r() * 40;
    g.fillStyle = `rgb(${v},${v * 0.85},${v * 0.68})`;
    g.fillRect(i * w, 0, w, S);
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = `rgba(40,25,15,${0.1 + r() * 0.15})`;
      const x = i * w + 2 + r() * (w - 4);
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + r() * 2 - 1, S); g.stroke();
    }
    g.fillStyle = 'rgba(25,16,10,0.75)'; g.fillRect(i * w, 0, 2, S);
  }
  return c;
}

function stone() {
  const S = 512, [c, g] = paint(S), r = mulberry32(3);
  g.fillStyle = '#5b5b58'; g.fillRect(0, 0, S, S);
  // Irregular fieldstones in rough courses.
  const rows = 7;
  for (let j = 0; j < rows; j++) {
    let x = r() * -40;
    const y = (j / rows) * S, h = S / rows;
    while (x < S) {
      const w = 40 + r() * 70, v = 120 + r() * 70, tint = r() * 12;
      wrapDraw(S, (dx, dy) => {
        g.fillStyle = `rgb(${v + tint},${v + tint * 0.6},${v})`;
        g.beginPath();
        g.ellipse(x + w / 2 + dx, y + h / 2 + dy, w / 2 - 3, h / 2 - 3, (r() - 0.5) * 0.15, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.beginPath(); g.ellipse(x + w / 2 + dx - 4, y + h / 2 + dy - 5, w / 3, h / 5, 0, 0, Math.PI * 2); g.fill();
      });
      x += w;
    }
  }
  // Lichen and grime
  for (let k = 0; k < 900; k++) {
    g.fillStyle = r() < 0.5 ? 'rgba(90,100,70,0.12)' : 'rgba(30,30,30,0.12)';
    g.beginPath(); g.arc(r() * S, r() * S, 2 + r() * 8, 0, Math.PI * 2); g.fill();
  }
  return c;
}

/**
 * Boulder masonry for the stone great halls: big rounded fieldstones and
 * boulders of every size, packed in no courses at all, small stones wedged
 * into the gaps, set in dark lime mortar. Each stone is shaded lighter in the
 * middle so the derived height field makes it bulge out of the wall.
 */
function rubble() {
  const S = 512, [c, g] = paint(S), r = mulberry32(17);
  g.fillStyle = '#56524a'; g.fillRect(0, 0, S, S);
  const placed = [];
  const fits = (x, y, rad) => placed.every((p) => {
    let dx = Math.abs(p.x - x), dy = Math.abs(p.y - y);
    dx = Math.min(dx, S - dx); dy = Math.min(dy, S - dy);
    return Math.hypot(dx, dy) > (p.rad + rad) * 0.8;
  });
  // Biggest first, so the small ones fill what is left.
  for (const [lo, hi, tries] of [[46, 80, 160], [26, 46, 700], [13, 26, 2400], [6, 13, 4000], [3, 6, 5000]]) {
    for (let k = 0; k < tries; k++) {
      const rad = lo + r() * (hi - lo), x = r() * S, y = r() * S;
      if (!fits(x, y, rad)) continue;
      placed.push({ x, y, rad });
      const v = 105 + r() * 80, warm = r() * 14, flat = 0.62 + r() * 0.34, rot = (r() - 0.5) * 0.7;
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const t = (i / 10) * Math.PI * 2, q = rad * (0.9 + r() * 0.24);
        pts.push([Math.cos(t) * q, Math.sin(t) * q * flat]);
      }
      wrapDraw(S, (dx, dy) => {
        g.save();
        g.translate(x + dx, y + dy); g.rotate(rot);
        const gr = g.createRadialGradient(-rad * 0.25, -rad * 0.3 * flat, rad * 0.1, 0, 0, rad * 1.05);
        gr.addColorStop(0, `rgb(${v + 40 + warm},${v + 38 + warm * 0.6},${v + 34})`);
        gr.addColorStop(0.6, `rgb(${v + warm},${v + warm * 0.6},${v - 4})`);
        gr.addColorStop(1, `rgb(${v * 0.45},${v * 0.44},${v * 0.42})`);
        g.fillStyle = gr;
        g.beginPath();
        pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath(); g.fill();
        g.restore();
      });
    }
  }
  // Lichen, moss in the joints and frost-split specks
  for (let k = 0; k < 1100; k++) {
    g.fillStyle = r() < 0.45 ? 'rgba(96,108,70,0.13)' : r() < 0.7 ? 'rgba(170,165,120,0.1)' : 'rgba(25,25,25,0.14)';
    g.beginPath(); g.arc(r() * S, r() * S, 1.5 + r() * 7, 0, Math.PI * 2); g.fill();
  }
  return c;
}

function thatch() {
  const S = 512, [c, g] = paint(S), r = mulberry32(9);
  g.fillStyle = '#7d6a4c'; g.fillRect(0, 0, S, S);
  // Overlapping bundles of straw, drawn as many short strokes falling downslope (+v).
  for (let k = 0; k < 9000; k++) {
    const x = r() * S, y = r() * S, len = 14 + r() * 26, v = 90 + r() * 90;
    g.strokeStyle = `rgba(${v + 20},${v},${v * 0.6},0.55)`;
    g.lineWidth = 1 + r();
    wrapDraw(S, (dx, dy) => { g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx + (r() - 0.5) * 3, y + dy + len); g.stroke(); });
  }
  // Courses
  for (let j = 0; j < 6; j++) { g.fillStyle = 'rgba(30,22,12,0.35)'; g.fillRect(0, (j / 6) * S, S, 4); }
  return c;
}

function shingles() {
  const S = 256, [c, g] = paint(S), r = mulberry32(21);
  g.fillStyle = '#4c4038'; g.fillRect(0, 0, S, S);
  const rows = 8, h = S / rows;
  for (let j = 0; j < rows; j++) {
    const off = (j % 2) * 16;
    for (let x = -32 + off; x < S + 32; x += 32) {
      const v = 70 + r() * 40;
      g.fillStyle = `rgb(${v},${v * 0.88},${v * 0.78})`;
      g.fillRect(x + 1, j * h + 1, 30, h - 1);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 1, j * h + h - 4, 30, 3);
    }
  }
  return c;
}

function snow() {
  const S = 256, [c, g] = canvas(S), r = mulberry32(31);
  g.fillStyle = '#f1f4f8'; g.fillRect(0, 0, S, S);
  for (let k = 0; k < 400; k++) {
    const x = r() * S, y = r() * S, rad = 6 + r() * 30;
    wrapDraw(S, (dx, dy) => {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
      gr.addColorStop(0, r() < 0.5 ? 'rgba(200,212,228,0.25)' : 'rgba(255,255,255,0.4)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
    });
  }
  return c;
}

function cloth() {
  const S = 128, [c, g] = canvas(S), r = mulberry32(41);
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += 2) {
    g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.06})`; g.fillRect(i, 0, 1, S);
    g.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`; g.fillRect(0, i, S, 1);
  }
  return c;
}

export function makeMaterials({ detail = 1 } = {}) {
  Q = detail;
  const std = (opts) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, ...opts });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
  const logC = grain(logs(), 14, 61);
  const rel = (o) => ({ ...o, roughness: 1, normalScale: new THREE.Vector2(o.ns, o.ns) });
  const mats = {
    wood: std(rel({ ...surface(logC, 2, { strength: 2.2, rough: 0.82, roughAmp: 0.35, height: logHeight(logC, 8) }), ns: 1.3 })),
    plank: std(rel({ ...surface(grain(planks(), 16, 62), 1.6, { strength: 2.5, rough: 0.8, roughAmp: 0.5 }), ns: 0.9 })),
    stone: std(rel({ ...surface(grain(stone(), 20, 63), 2.5, { strength: 3.2, rough: 0.9, roughAmp: 0.4 }), ns: 1.1 })),
    rubble: std(rel({ ...surface(grain(rubble(), 22, 66), 3.2, { strength: 4, rough: 0.92, roughAmp: 0.45 }), ns: 1.25 })),
    thatch: std(rel({ ...surface(grain(thatch(), 12, 64), 2, { strength: 3.5, rough: 0.95, roughAmp: 0.2 }), ns: 1 })),
    shingle: std(rel({ ...surface(grain(shingles(), 14, 65), 1.2, { strength: 3, rough: 0.85, roughAmp: 0.4 }), ns: 1 })),
    snow: std(rel({ ...surface(snow(), 3, { strength: 1.2, rough: 0.7, roughAmp: 0.3 }), ns: 0.6 })),
    cloth: std({ ...surface(cloth(), 0.6, { strength: 1.5, rough: 0.95, roughAmp: 0.1 }), side: THREE.DoubleSide, roughness: 1 }),
    plain: std({}),
    iron: std({ roughness: 0.55, metalness: 0.6 }),
    ice: std({ roughness: 0.15 }),
    glow,
  };
  // Weathering, tiling break-up and snow on upward faces for the timber and stone.
  weather(mats.wood, { offset: [0.375, 0.5], snow: 1, grime: 1 });
  weather(mats.plank, { offset: [0.375, 0.5], snow: 1, grime: 1 });
  weather(mats.stone, { offset: [0.37, 3 / 7], snow: 1, grime: 0.8, scale: 0.5 });
  weather(mats.rubble, { offset: [0.37, 3 / 7], snow: 1, grime: 0.9, scale: 0.5 });
  weather(mats.thatch, { offset: [0.41, 0.5], snow: 0, grime: 0.6 });
  weather(mats.shingle, { offset: [0.375, 0.5], snow: 0, grime: 0.6 });
  weather(mats.iron, { snow: 0.8, grime: 0.4, antiTile: false });
  weather(mats.plain, { snow: 0.6, grime: 0.5, antiTile: false });
  Q = 1;
  return mats;
}

// ---------------------------------------------------------------- weathering
// Patches a standard material so that (in world space, so no two walls match):
// - a second, offset sample of the same texture is blended in by large-scale
//   noise, hiding the repeat (offsets keep log courses and boards aligned);
// - low-frequency grime, moss and sun-bleaching vary the colour and roughness,
//   and dark streaks run down vertical faces;
// - faces that point up (sills, rails, ledges, beam tops) collect snow.

const NOISE = /* glsl */ `
float rw_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rw_noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rw_hash(i), rw_hash(i + vec2(1, 0)), u.x), mix(rw_hash(i + vec2(0, 1)), rw_hash(i + vec2(1, 1)), u.x), u.y);
}
float rw_fbm(vec2 p) { return rw_noise(p) * 0.55 + rw_noise(p * 2.13 + 7.1) * 0.3 + rw_noise(p * 4.7 + 3.3) * 0.15; }
`;

/** Copies of the materials for indoor rooms: the same weathering, but no snow on the furniture. */
export function indoorMaterials(mats) {
  const out = {};
  for (const [k, m] of Object.entries(mats)) {
    const w = m?.userData?.weather;
    if (!w) { out[k] = m; continue; }
    out[k] = m.clone();
    weather(out[k], { ...w, snow: 0 });
  }
  return out;
}

export function weather(mat, opts = {}) {
  const { offset = [0.5, 0.5], snow = 1, grime = 1, scale = 1, antiTile = true } = opts;
  mat.userData.weather = { offset, snow, grime, scale, antiTile };
  mat.customProgramCacheKey = () => `rw-weather-${antiTile}-${snow}-${grime}-${scale}`;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rwOffset = { value: new THREE.Vector2(...offset) };
    sh.uniforms.rwSnow = { value: snow };
    sh.uniforms.rwGrime = { value: grime };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 rwPos;\nvarying vec3 rwNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nrwPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nrwNrm = normalize(mat3(modelMatrix) * objectNormal);');
    let frag = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 rwPos;\nvarying vec3 rwNrm;\nuniform vec2 rwOffset;\nuniform float rwSnow;\nuniform float rwGrime;\n${NOISE}`);
    if (antiTile && mat.map) {
      frag = frag.replace('#include <map_fragment>', `
        vec4 rwA = texture2D(map, vMapUv);
        vec4 rwB = texture2D(map, vMapUv + rwOffset);
        float rwT = smoothstep(0.42, 0.58, rw_noise(rwPos.xz * ${(0.11 * scale).toFixed(3)} + rwPos.y * 0.07));
        diffuseColor *= mix(rwA, rwB, rwT);`);
    }
    frag = frag.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float big = rw_fbm(rwPos.xz * 0.21 + rwPos.y * 0.13);
        float fine = rw_fbm(rwPos.xz * 1.7 + rwPos.y * 2.3);
        // Sun-bleached in places, darker and greener in others.
        diffuseColor.rgb *= mix(1.0 - 0.3 * rwGrime, 1.0 + 0.15 * rwGrime, big);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.92, 0.8), rwGrime * 0.35 * smoothstep(0.55, 0.8, fine));
        // Streaks running down vertical faces.
        float streak = rw_noise(vec2((rwPos.x + rwPos.z) * 3.1, rwPos.y * 0.25));
        diffuseColor.rgb *= 1.0 - rwGrime * 0.12 * (1.0 - abs(rwNrm.y)) * smoothstep(0.6, 0.95, streak);
      }`);
    frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (rw_fbm(rwPos.xz * 0.9 + rwPos.y) - 0.5) * 0.15 * rwGrime, 0.04, 1.0);`);
    // Snow settles on faces that point up, patchy at the edges of its range.
    frag = frag.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float rwUp = normalize(rwNrm).y + (rw_noise(rwPos.xz * 2.7 + rwPos.y) - 0.5) * 0.35;
        float rwS = smoothstep(0.55, 0.8, rwUp) * rwSnow;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.99), rwS);
        roughnessFactor = mix(roughnessFactor, 0.7, rwS);
        normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), rwS * 0.8));
      }`);
    sh.fragmentShader = frag;
  };
}
