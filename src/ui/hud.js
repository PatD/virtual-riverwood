import { boundaryBox, drawLayers, drawPlayer, drawWaystone } from './mapart.js';

// Heads-up display: compass with landmarks, the street you're on, a rotating
// minimap, greetings, the time and weather, and the parchment map where you
// pick a waystone to travel to.

const $ = (id) => document.getElementById(id);
const CARDINALS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];
const MINI_RANGE = 170; // metres from centre to the minimap's rim
const MINI_SCALE = 0.75; // pixels per metre in the pre-rendered minimap sheet

export class HUD {
  constructor(world, waystones = []) {
    this.world = world;
    this.waystones = waystones;
    this.root = $('hud');
    this.strip = $('compass-strip');
    this.location = $('location');
    this.prompt = $('prompt');
    this.speech = $('speech');
    this.toast = $('toast');
    this.clockTime = $('clock-time');
    this.clockWeather = $('clock-weather');
    this.altitudeEl = $('altitude');
    this.race = $('race');
    this.found = $('found');
    this.mapCanvas = $('map');
    this.mini = $('minimap');
    this.travelVeil = $('travel');
    this.lastStreet = null;
    this.speechTimer = 0;
    this.toastTimer = 0;
    this.landmarks = this.findLandmarks();
    this.onTravel = () => {};
    this.mapOpen = false;
    this.hover = -1;
    this.dialog = document.createElement('div');
    this.dialog.id = 'dialog';
    this.root.append(this.dialog);
    this.dialogOpen = false;
    this.buildCompass();
    this.buildMinimapSheet();
    this.bindMap();
  }

  findLandmarks() {
    const L = this.world.layout;
    const marks = [];
    const nice = { school: 'Great Hall', park: 'Commons', swimming_pool: 'Frozen Pond', playground: 'Commons' };
    for (const a of L.areas) {
      if (!a.n || !a.pts.length) continue;
      const c = a.pts.reduce((s, p) => [s[0] + p[0] / a.pts.length, s[1] + p[1] / a.pts.length], [0, 0]);
      if (!this.world.insideBoundary(c[0], c[1])) continue;
      // Schools keep their real names so each can be found on the map.
      const short = a.k === 'school' ? a.n.replace(/ School$/, '') : nice[a.k] || a.n;
      marks.push({ x: c[0], y: c[1], name: a.n, short });
    }
    const R = this.world.river;
    if (R) {
      // Label the river where it runs past the middle of the village's west side.
      let best = null;
      for (let i = 0; i < R.n; i += 4) {
        const d = this.world.boundaryDistance(R.x[i], R.y[i]).d;
        if (d > 20 && (!best || Math.abs(R.y[i] + 300) < Math.abs(best[1] + 300))) best = [R.x[i], R.y[i]];
      }
      if (best) marks.push({ x: best[0], y: best[1], name: 'Neuse River', short: 'Neuse River' });
    }
    for (const p of L.pois) {
      if (p.amenity === 'supermarket' || p.name === 'Food Lion') marks.push({ x: p.p[0], y: p.p[1], name: 'Market Hall', short: 'Market' });
    }
    return marks.filter((m, i) => !marks.slice(0, i).some((o) => Math.hypot(o.x - m.x, o.y - m.y) < 80));
  }

  buildCompass() {
    this.strip.innerHTML = '';
    this.items = [];
    for (const [label, deg] of CARDINALS) {
      const el = document.createElement('span');
      el.textContent = label;
      if (label.length === 2) el.className = 'minor';
      this.strip.appendChild(el);
      this.items.push({ el, deg });
    }
    for (const m of this.landmarks) this.addCompassMark(m, 'mark', '◆');
    this.goal = { x: 0, y: 0, name: 'Next ring', off: true };
    this.addCompassMark(this.goal, 'mark goal', '◎');
    for (const w of this.waystones) this.addCompassMark({ x: w.stone[0], y: w.stone[1], name: w.name }, 'mark stone', '▲');
  }

  addCompassMark(m, cls, glyph) {
    const el = document.createElement('span');
    el.className = cls;
    el.textContent = glyph;
    el.title = m.name;
    this.strip.appendChild(el);
    this.items.push({ el, mark: m });
  }

  show() { this.root.hidden = false; }
  hide() { this.root.hidden = true; }

  update(dt, player, hour, weather) {
    const heading = ((-player.yaw * 180) / Math.PI) % 360;
    const W = this.strip.parentElement.clientWidth;
    const px = player.pos.x, py = -player.pos.z;
    for (const it of this.items) {
      let deg = it.deg;
      if (it.mark) {
        const dx = it.mark.x - px, dy = it.mark.y - py;
        if (it.mark.off) { it.el.style.display = 'none'; continue; }
        if (Math.hypot(dx, dy) > 700) { it.el.style.display = 'none'; continue; }
        deg = (Math.atan2(dx, dy) * 180) / Math.PI;
      }
      const rel = ((deg - heading + 540) % 360) - 180;
      it.el.style.display = Math.abs(rel) < 80 ? '' : 'none';
      it.el.style.left = `${W / 2 + (rel / 80) * (W / 2)}px`;
    }

    // Flying: the height above the ground, and no street names from up high.
    const flying = !!player.flying;
    if (this.altitudeEl.hidden === flying) this.altitudeEl.hidden = !flying;
    if (flying) this.altitudeEl.textContent = `${Math.round(player.altitude / 0.3048).toLocaleString('en-US')} ft`;
    if (!this.indoors && !(flying && player.altitude > 60)) {
      const name = this.world.nearestStreet(px, py, 30)?.n || null;
      if (name !== this.lastStreet) {
        this.lastStreet = name;
        if (name) this.showPlace(name, 'Riverwood');
      }
    }

    const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
    this.clockTime.textContent = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
    this.clockWeather.textContent = weather ? `${weather.label}${weather.temp ? `, ${weather.temp}` : ''}` : partOfDay(hour);

    this.drawMinimap(player);

    if (this.speechTimer > 0 && (this.speechTimer -= dt) <= 0) this.speech.classList.remove('show');
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.remove('show');
  }

  /** Point the compass and minimap at the next ring, or stop (null). Layout coords. */
  setGoal(p) {
    this.goal.off = !p;
    if (p) { this.goal.x = p.x; this.goal.y = p.y; }
  }

  /** The running line under the compass during a ring flight; null clears it. */
  setRace(text) {
    if (this.raceText === text) return;
    this.raceText = text;
    this.race.hidden = !text;
    this.race.textContent = text || '';
  }

  /** Fade in a place name in the corner for a few seconds. */
  showPlace(name, sub) {
    this.location.innerHTML = '';
    this.location.append(name, Object.assign(document.createElement('small'), { textContent: sub }));
    this.location.classList.add('show');
    clearTimeout(this.locTimeout);
    this.locTimeout = setTimeout(() => this.location.classList.remove('show'), 4500);
  }

  /** Inside a building: no compass or minimap, and the room's name in the corner. */
  setIndoors(title, sub) {
    this.indoors = !!title;
    this.root.classList.toggle('indoors', this.indoors);
    if (title) this.showPlace(title, sub);
    else this.lastStreet = null; // announce the street again on the way out
  }

  /** Show who or what you're facing, and what E will do. */
  setPrompt(title, subtitle, action) {
    this.onAction?.(title ? action : null);
    if (!title) { this.prompt.classList.remove('show'); return; }
    this.prompt.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = title;
    const sub = document.createElement('span');
    sub.textContent = subtitle;
    const act = document.createElement('span');
    act.className = 'act';
    if (this.touch) act.hidden = true; // the Use button carries the action on touch screens
    else act.append(Object.assign(document.createElement('kbd'), { textContent: 'E' }), action);
    this.prompt.append(b, sub, act);
    this.prompt.classList.add('show');
  }

  say(name, text) {
    this.speech.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = name;
    this.speech.append(b, document.createTextNode(`“${text}”`));
    this.speech.classList.add('show');
    this.speechTimer = 5.5;
  }

  /**
   * A conversation: who is speaking, what they said, and the topics you can
   * pick (number keys, or tap on a touch screen). onPick(i) gets the choice.
   */
  openDialog(name, role, text, options, onPick) {
    this.speech.classList.remove('show');
    this.dialog.innerHTML = '';
    const who = document.createElement('b');
    who.textContent = name;
    const sub = Object.assign(document.createElement('span'), { className: 'role', textContent: role });
    const line = Object.assign(document.createElement('p'), { textContent: `“${text}”` });
    const list = document.createElement('ol');
    options.forEach((label, i) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      if (!this.touch) btn.append(Object.assign(document.createElement('kbd'), { textContent: String(i + 1) }));
      btn.append(label);
      btn.addEventListener('click', (e) => { e.stopPropagation(); onPick(i); });
      li.append(btn);
      list.append(li);
    });
    this.dialog.append(who, sub, line, list);
    this.dialog.classList.add('show');
    this.dialogOpen = true;
  }

  closeDialog() {
    this.dialog.classList.remove('show');
    this.dialogOpen = false;
  }

  /** A quiet line in the corner when something goes into the journal. */
  noteFound(text) {
    this.found.textContent = text;
    this.found.classList.add('show');
    clearTimeout(this.foundTimeout);
    this.foundTimeout = setTimeout(() => this.found.classList.remove('show'), 4500);
  }

  flash(text, secs = 3) {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = secs;
  }

  // ---------------------------------------------------------------- minimap
  buildMinimapSheet() {
    const box = boundaryBox(this.world);
    const pad = MINI_RANGE + 20;
    this.sheetBox = { minX: box.minX - pad, maxY: box.maxY + pad };
    const W = Math.ceil((box.maxX - box.minX + pad * 2) * MINI_SCALE);
    const H = Math.ceil((box.maxY - box.minY + pad * 2) * MINI_SCALE);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#cfc4a8';
    g.fillRect(0, 0, W, H);
    const X = (x) => (x - this.sheetBox.minX) * MINI_SCALE;
    const Y = (y) => (this.sheetBox.maxY - y) * MINI_SCALE;
    drawLayers(g, this.world, X, Y, MINI_SCALE);
    this.sheet = c;
  }

  drawMinimap(player) {
    const c = this.mini;
    const dpr = window.devicePixelRatio || 1;
    const S = c.clientWidth;
    if (!S) return;
    if (c.width !== Math.round(S * dpr)) { c.width = c.height = Math.round(S * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = S / 2;
    const k = (R - 6) / MINI_RANGE; // screen px per metre
    const heading = -player.yaw;
    const px = player.pos.x, py = -player.pos.z;
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath(); g.arc(R, R, R - 4, 0, Math.PI * 2); g.clip();
    g.translate(R, R);
    g.rotate(-heading);
    const zoom = k / MINI_SCALE;
    g.scale(zoom, zoom);
    g.drawImage(this.sheet, -(px - this.sheetBox.minX) * MINI_SCALE, -(this.sheetBox.maxY - py) * MINI_SCALE);
    g.restore();
    // Waystones: upright glyphs, pinned to the rim when out of range
    for (const w of this.waystones) {
      const dx = w.stone[0] - px, dy = w.stone[1] - py;
      const ang = Math.atan2(dx, dy) - heading;
      let d = Math.hypot(dx, dy) * k;
      const edge = d > R - 14;
      if (edge) d = R - 14;
      drawWaystone(g, R + Math.sin(ang) * d, R - Math.cos(ang) * d, edge ? 9 : 12);
    }
    if (!this.goal.off) {
      const dx = this.goal.x - px, dy = this.goal.y - py, ang = Math.atan2(dx, dy) - heading, d = Math.min(Math.hypot(dx, dy) * k, R - 14);
      g.lineWidth = 3; g.strokeStyle = 'rgba(30, 26, 22, 0.9)';
      g.beginPath(); g.arc(R + Math.sin(ang) * d, R - Math.cos(ang) * d, 6, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1.8; g.strokeStyle = '#ffc05a'; g.stroke();
    }
    drawPlayer(g, R, R, 0, 9);
    // The rim, with north riding around it
    g.lineWidth = 3; g.strokeStyle = 'rgba(30, 26, 22, 0.85)';
    g.beginPath(); g.arc(R, R, R - 3, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1; g.strokeStyle = 'rgba(185, 200, 214, 0.8)';
    g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.stroke();
    const na = -heading;
    const nx = R + Math.sin(na) * (R - 3), ny = R - Math.cos(na) * (R - 3);
    g.fillStyle = 'rgba(30, 26, 22, 0.9)';
    g.beginPath(); g.arc(nx, ny, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e9e2d0';
    g.font = '600 11px Cinzel, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', nx, ny + 0.5);
  }

  // ---------------------------------------------------------------- map
  bindMap() {
    const c = this.mapCanvas;
    c.addEventListener('mousemove', (e) => {
      const i = this.stoneAt(e.offsetX, e.offsetY);
      if (i !== this.hover) { this.hover = i; c.style.cursor = i >= 0 ? 'pointer' : 'default'; this.drawMap(this.lastPlayer); }
    });
    c.addEventListener('click', (e) => {
      const i = this.stoneAt(e.offsetX, e.offsetY);
      if (i >= 0) this.onTravel(this.waystones[i]);
    });
  }

  stoneAt(x, y) {
    if (!this.stoneScreen) return -1;
    let best = -1, bestD = 22;
    this.stoneScreen.forEach(([sx, sy], i) => {
      const d = Math.hypot(sx - x, sy - y);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  openMap(player) {
    this.mapOpen = true;
    this.mapCanvas.hidden = false;
    this.root.classList.add('map-open');
    this.drawMap(player);
  }

  closeMap() {
    this.mapOpen = false;
    this.mapCanvas.hidden = true;
    this.root.classList.remove('map-open');
    this.hover = -1;
  }

  drawMap(player) {
    if (!player) return;
    this.lastPlayer = player;
    const c = this.mapCanvas, W = c.clientWidth, H = c.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!W || !H) return;
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const box = boundaryBox(this.world);
    const pad = 70;
    const s = Math.min((W - pad * 2) / (box.maxX - box.minX), (H - pad * 2 - 30) / (box.maxY - box.minY));
    const ox = (W - (box.maxX - box.minX) * s) / 2, oy = (H - (box.maxY - box.minY) * s) / 2 + 18;
    const X = (x) => ox + (x - box.minX) * s, Y = (y) => oy + (box.maxY - y) * s;
    const grad = g.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, Math.max(W, H) * 0.7);
    grad.addColorStop(0, '#e6dcc4'); grad.addColorStop(1, '#b9a985');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    drawLayers(g, this.world, X, Y, s);

    g.font = '600 13px Cinzel, serif'; g.fillStyle = 'rgba(50,35,20,0.9)'; g.textAlign = 'center';
    for (const m of this.landmarks) g.fillText(m.short, X(m.x), Y(m.y) - 8);
    g.font = '600 30px Cinzel, serif';
    g.fillText('Riverwood', W / 2, 46);
    g.font = 'italic 16px Alegreya, serif';
    g.fillStyle = 'rgba(50,35,20,0.75)';
    g.fillText(this.touch ? 'Tap a waystone to travel there' : 'Click a waystone, or press its number, to travel there', W / 2, 70);

    this.stoneScreen = this.waystones.map((w) => [X(w.stone[0]), Y(w.stone[1])]);
    this.waystones.forEach((w, i) => {
      const [sx, sy] = this.stoneScreen[i];
      drawWaystone(g, sx, sy, 16, { active: i === this.hover });
      g.font = '600 12px Cinzel, serif';
      g.fillStyle = 'rgba(40,28,16,0.95)';
      g.fillText(String(i + 1), sx, sy + 24);
    });
    if (this.hover >= 0) {
      const [sx, sy] = this.stoneScreen[this.hover];
      const label = this.waystones[this.hover].name;
      g.font = 'italic 16px Alegreya, serif';
      const tw = g.measureText(label).width + 20;
      g.fillStyle = 'rgba(26, 22, 18, 0.88)';
      g.fillRect(sx - tw / 2, sy - 52, tw, 26);
      g.fillStyle = '#e9e2d0';
      g.fillText(label, sx, sy - 34);
    }
    drawPlayer(g, X(player.pos.x), Y(-player.pos.z), -player.yaw);
    g.font = 'italic 14px Alegreya, serif'; g.textAlign = 'left'; g.fillStyle = 'rgba(50,35,20,0.8)';
    g.fillText(this.touch ? 'Tap Map again to close' : 'M or Esc to close', 20, H - 20);
  }

  // ---------------------------------------------------------------- travel
  /**
   * Stepping through a door: a quick blink to the room's own light (no caption),
   * about half a second end to end, so the door swing carries the moment.
   */
  async doorway(midway, { dark = true } = {}) {
    const v = this.travelVeil;
    v.querySelector('p').textContent = '';
    v.classList.toggle('dark', dark);
    v.classList.add('door');
    v.hidden = false;
    v.classList.remove('clear');
    void v.offsetWidth;
    v.classList.add('in');
    await wait(180);
    midway();
    await wait(60);
    v.classList.remove('in');
    v.classList.add('clear');
    await wait(380);
    v.hidden = true;
    v.classList.remove('clear', 'door');
  }

  /** Snow-blind whiteout while the player is moved. Resolves once you can see again. */
  async whiteout(midway, caption, { dark = false } = {}) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const v = this.travelVeil;
    v.querySelector('p').textContent = caption;
    v.classList.toggle('dark', dark);
    v.hidden = false;
    if (reduce) { midway(); await wait(900); v.hidden = true; return; }
    v.classList.remove('clear');
    void v.offsetWidth;
    v.classList.add('in');
    await wait(650);
    midway();
    await wait(900);
    v.classList.remove('in');
    v.classList.add('clear');
    await wait(900);
    v.hidden = true;
    v.classList.remove('clear');
  }
}

function partOfDay(hour) {
  return hour < 5 || hour >= 20 ? 'Night' : hour < 8 ? 'Dawn' : hour < 12 ? 'Morning' : hour < 16 ? 'Afternoon' : hour < 18 ? 'Dusk' : 'Evening';
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
