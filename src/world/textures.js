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

function toTexture(c, metres) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Draw with wrap-around so the texture tiles seamlessly.
function wrapDraw(size, fn) {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) fn(dx, dy);
}

function logs() {
  const S = 512, [c, g] = canvas(S), r = mulberry32(11);
  g.fillStyle = '#7a6a58'; g.fillRect(0, 0, S, S);
  const n = 8; // 8 logs per 2 m tile = 25 cm logs
  const h = S / n;
  for (let i = 0; i < n; i++) {
    const y = i * h;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    const base = 120 + r() * 30;
    grad.addColorStop(0, `rgb(${base * 0.45},${base * 0.4},${base * 0.34})`);
    grad.addColorStop(0.18, `rgb(${base},${base * 0.86},${base * 0.7})`);
    grad.addColorStop(0.6, `rgb(${base * 0.9},${base * 0.77},${base * 0.62})`);
    grad.addColorStop(1, `rgb(${base * 0.35},${base * 0.3},${base * 0.26})`);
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
  return toTexture(c, 2);
}

function planks() {
  const S = 256, [c, g] = canvas(S), r = mulberry32(5);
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
  return toTexture(c, 1.6);
}

function stone() {
  const S = 512, [c, g] = canvas(S), r = mulberry32(3);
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
  return toTexture(c, 2.5);
}

function thatch() {
  const S = 512, [c, g] = canvas(S), r = mulberry32(9);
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
  return toTexture(c, 2);
}

function shingles() {
  const S = 256, [c, g] = canvas(S), r = mulberry32(21);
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
  return toTexture(c, 1.2);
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
  return toTexture(c, 3);
}

function cloth() {
  const S = 128, [c, g] = canvas(S), r = mulberry32(41);
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += 2) {
    g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.06})`; g.fillRect(i, 0, 1, S);
    g.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`; g.fillRect(0, i, S, 1);
  }
  return toTexture(c, 0.6);
}

export function makeMaterials() {
  const std = (opts) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, ...opts });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
  return {
    wood: std({ map: logs() }),
    plank: std({ map: planks() }),
    stone: std({ map: stone(), roughness: 0.95 }),
    thatch: std({ map: thatch(), roughness: 1 }),
    shingle: std({ map: shingles(), roughness: 0.9 }),
    snow: std({ map: snow(), roughness: 0.65 }),
    cloth: std({ map: cloth(), side: THREE.DoubleSide }),
    plain: std({}),
    iron: std({ roughness: 0.55, metalness: 0.6 }),
    glow,
  };
}
