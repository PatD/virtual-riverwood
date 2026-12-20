import * as THREE from 'three';

// Hanging shop signs: a carved board on an iron bracket beside each shop
// door, painted with the business's real name and a little emblem of its
// trade, readable from both sides of the street.

const EMBLEM = {
  market: '#7a8a3a', tavern: '#a0522d', bakery: '#c08a40', sweets: '#b85a7a', apothecary: '#4a7a5a',
  healer: '#8a3a3a', vet: '#6a5a3a', bath: '#3a6a8a', wash: '#5a7a9a', store: '#8a6a3a',
  counting: '#b89a3a', post: '#3a4a7a', dance: '#7a3a6a', nursery: '#c89a5a', weaver: '#6a4a8a', hall: '#5a5a5a',
};

// Simple painted glyphs, drawn in a 64x64 box centred on (0, 0).
const GLYPH = {
  market: (g) => { g.beginPath(); g.ellipse(0, 6, 22, 16, 0, 0, Math.PI * 2); g.fill(); g.fillRect(-3, -24, 6, 16); },
  tavern: (g) => { g.fillRect(-16, -18, 26, 38); g.lineWidth = 6; g.beginPath(); g.arc(12, 0, 10, -1.3, 1.3); g.stroke(); },
  bakery: (g) => { g.beginPath(); g.ellipse(0, 4, 26, 15, 0, Math.PI, 0); g.lineTo(26, 10); g.lineTo(-26, 10); g.fill(); },
  sweets: (g) => { g.beginPath(); g.moveTo(-14, -6); g.lineTo(14, -6); g.lineTo(0, 26); g.fill(); g.beginPath(); g.arc(0, -10, 14, Math.PI, 0); g.fill(); },
  apothecary: (g) => { g.fillRect(-8, -24, 16, 12); g.beginPath(); g.ellipse(0, 6, 18, 18, 0, 0, Math.PI * 2); g.fill(); },
  healer: (g) => { g.fillRect(-6, -24, 12, 48); g.fillRect(-24, -6, 48, 12); },
  vet: (g) => { g.beginPath(); g.ellipse(0, 8, 14, 12, 0, 0, Math.PI * 2); g.fill(); for (const [x, y] of [[-16, -8], [-6, -18], [6, -18], [16, -8]]) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); } },
  bath: (g) => { g.lineWidth = 6; for (const x of [-12, 0, 12]) { g.beginPath(); g.moveTo(x, 22); g.bezierCurveTo(x - 10, 8, x + 10, -6, x, -22); g.stroke(); } },
  wash: (g) => { g.lineWidth = 6; g.beginPath(); g.moveTo(-24, -10); g.lineTo(0, -24); g.lineTo(24, -10); g.stroke(); g.fillRect(-24, -8, 48, 28); },
  store: (g) => { g.fillRect(-20, -14, 40, 34); g.fillRect(-24, -20, 48, 8); },
  counting: (g) => { for (const [x, y] of [[-10, 8], [10, 8], [0, -10]]) { g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.fill(); } },
  post: (g) => { g.fillRect(-24, -14, 48, 30); g.strokeStyle = '#3a2a1c'; g.lineWidth = 4; g.beginPath(); g.moveTo(-24, -14); g.lineTo(0, 4); g.lineTo(24, -14); g.stroke(); },
  dance: (g) => { g.beginPath(); g.arc(0, -16, 7, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(0, -8); g.lineTo(-18, 24); g.lineTo(18, 24); g.fill(); },
  nursery: (g) => { g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 10 : 24, a = (i / 10) * Math.PI * 2 - Math.PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); },
  weaver: (g) => { g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(-24, 24); g.lineTo(24, -24); g.stroke(); },
  hall: (g) => { g.beginPath(); g.moveTo(-24, 0); g.lineTo(0, -22); g.lineTo(24, 0); g.fill(); g.fillRect(-18, 0, 36, 22); },
};

function paintBoard(name, theme) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  // Weathered planks
  g.fillStyle = '#4e3a28'; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.12)' : 'rgba(255,230,190,0.05)';
    g.fillRect(0, i * 64, 512, 64);
    g.fillStyle = 'rgba(20,12,6,0.5)'; g.fillRect(0, i * 64, 512, 2);
  }
  g.strokeStyle = '#2a1e14'; g.lineWidth = 14; g.strokeRect(7, 7, 498, 242);
  // Emblem disc
  g.save();
  g.translate(96, 128);
  g.fillStyle = EMBLEM[theme] || '#6a5a3a';
  g.beginPath(); g.arc(0, 0, 62, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#d8c49a'; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#ecd9a8'; g.strokeStyle = '#ecd9a8';
  g.scale(1.5, 1.5);
  (GLYPH[theme] || GLYPH.store)(g);
  g.restore();
  // Name, wrapped onto two lines when long
  g.fillStyle = '#ecd9a8';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const words = name.replace(/,? (LLC|PLLC|Inc\.?)$/i, '').split(' ');
  const fit = (lines, size) => { g.font = `600 ${size}px Cinzel, Georgia, serif`; return lines.every((l) => g.measureText(l).width <= 300); };
  let lines = [words.join(' ')], size = 46;
  if (!fit(lines, 40) && words.length > 1) {
    let best = null;
    for (let k = 1; k < words.length; k++) {
      const l = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
      const w = Math.max(...l.map((s) => { g.font = '600 40px Cinzel, serif'; return g.measureText(s).width; }));
      if (!best || w < best.w) best = { l, w };
    }
    lines = best.l;
    size = 40;
  }
  while (!fit(lines, size) && size > 18) size -= 2;
  g.font = `600 ${size}px Cinzel, Georgia, serif`;
  lines.forEach((l, i) => g.fillText(l, 340, 128 + (i - (lines.length - 1) / 2) * size * 1.15));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const boardGeo = new THREE.PlaneGeometry(1.6, 0.8);
const ironMat = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.6, metalness: 0.4 });
const woodMat = new THREE.MeshStandardMaterial({ color: '#3e2e20', roughness: 0.9 });
const snowMat = new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.95 });

/**
 * A hanging sign. The returned group's origin is where the bracket meets the
 * wall; +Z points out of the wall and the board hangs along +Z.
 */
export function shopSign(name, theme) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: paintBoard(name, theme), roughness: 0.85 });
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.9), ironMat);
  arm.position.set(0, 0, 0.95);
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.1), ironMat);
  brace.position.set(0, -0.35, 0.45);
  brace.rotation.x = 0.66;
  group.add(arm, brace);
  // The board swings on two rings under the arm, edge-on to the wall.
  const board = new THREE.Group();
  board.position.set(0, -0.5, 1.05);
  for (const s of [-1, 1]) {
    const face = new THREE.Mesh(boardGeo, mat);
    face.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    face.position.x = s * 0.035;
    board.add(face);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.86, 1.66), woodMat);
  frame.scale.set(1, 1, 1);
  board.add(frame);
  const snow = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 1.6), snowMat);
  snow.position.y = 0.45;
  board.add(snow);
  for (const z of [-0.6, 0.6]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 4, 8), ironMat);
    ring.position.set(0, 0.47, z);
    board.add(ring);
  }
  group.add(board);
  group.userData.board = board;
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}
