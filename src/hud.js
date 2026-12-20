// Heads-up display: compass with nearby landmarks, the street you're on,
// greetings, the time of day, and a parchment map on M.

const $ = (id) => document.getElementById(id);
const CARDINALS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];

export class HUD {
  constructor(world) {
    this.world = world;
    this.root = $('hud');
    this.strip = $('compass-strip');
    this.location = $('location');
    this.prompt = $('prompt');
    this.speech = $('speech');
    this.toast = $('toast');
    this.clock = $('clock');
    this.mapCanvas = $('map');
    this.lastStreet = null;
    this.speechTimer = 0;
    this.toastTimer = 0;
    this.landmarks = this.findLandmarks();
    this.compassW = 0;
    this.buildCompass();
  }

  findLandmarks() {
    const L = this.world.layout;
    const marks = [];
    const nice = { supermarket: 'Market Hall', school: 'Great Hall', park: 'Commons', swimming_pool: 'Frozen Pond', playground: 'Commons' };
    for (const a of L.areas) {
      if (!a.n || !a.pts.length) continue;
      const c = a.pts.reduce((s, p) => [s[0] + p[0] / a.pts.length, s[1] + p[1] / a.pts.length], [0, 0]);
      if (!this.world.insideBoundary(c[0], c[1])) continue;
      marks.push({ x: c[0], y: c[1], name: a.n, short: nice[a.k] || a.n });
    }
    for (const p of L.pois) {
      if (p.amenity === 'supermarket' || p.name === 'Food Lion') marks.push({ x: p.p[0], y: p.p[1], name: 'Market Hall', short: 'Market' });
    }
    // Merge duplicates that sit close together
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
    for (const m of this.landmarks) {
      const el = document.createElement('span');
      el.className = 'mark';
      el.textContent = '◆';
      el.title = m.name;
      this.strip.appendChild(el);
      this.items.push({ el, mark: m });
    }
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
        if (Math.hypot(dx, dy) > 700) { it.el.style.display = 'none'; continue; }
        deg = (Math.atan2(dx, dy) * 180) / Math.PI;
      }
      let rel = deg - heading;
      rel = ((rel + 540) % 360) - 180;
      const visible = Math.abs(rel) < 80;
      it.el.style.display = visible ? '' : 'none';
      it.el.style.left = `${W / 2 + (rel / 80) * (W / 2)}px`;
    }

    // Street name: fade in when it changes
    const st = this.world.nearestStreet(px, py, 30);
    const name = st?.n || null;
    if (name !== this.lastStreet) {
      this.lastStreet = name;
      if (name) {
        this.location.innerHTML = `${name}<small>Riverwood</small>`;
        this.location.classList.add('show');
        clearTimeout(this.locTimeout);
        this.locTimeout = setTimeout(() => this.location.classList.remove('show'), 4500);
      }
    }

    const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const words = hour < 5 || hour >= 20 ? 'Night' : hour < 8 ? 'Dawn' : hour < 12 ? 'Morning' : hour < 16 ? 'Afternoon' : hour < 18 ? 'Dusk' : 'Evening';
    this.clock.textContent = `${words} · ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}` + (weather ? ` · ${weather.label}${weather.temp ? ' ' + weather.temp : ''}` : '');

    if (this.speechTimer > 0 && (this.speechTimer -= dt) <= 0) this.speech.classList.remove('show');
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.remove('show');
  }

  setPrompt(agent, role) {
    if (!agent) { this.prompt.classList.remove('show'); return; }
    this.prompt.innerHTML = `<b>${agent.name}</b><kbd>E</kbd>Greet · ${role}`;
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

  flash(text, secs = 3) {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = secs;
  }

  // ---------- map ----------
  toggleMap(player) {
    const c = this.mapCanvas;
    c.hidden = !c.hidden;
    if (!c.hidden) this.drawMap(player);
    return !c.hidden;
  }

  drawMap(player) {
    const c = this.mapCanvas, W = c.clientWidth, H = c.clientHeight, dpr = window.devicePixelRatio || 1;
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const L = this.world.layout, b = this.world.boundary;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of b) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const pad = 60;
    const s = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY));
    const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
    const X = (x) => ox + (x - minX) * s, Y = (y) => oy + (maxY - y) * s;
    // Parchment
    const grad = g.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, Math.max(W, H) * 0.7);
    grad.addColorStop(0, '#e6dcc4'); grad.addColorStop(1, '#b9a985');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    const line = (pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); if (close) g.closePath(); };
    // Mist beyond the border
    g.beginPath();
    g.rect(0, 0, W, H);
    b.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
    g.closePath();
    g.fillStyle = 'rgba(120,110,95,0.25)';
    g.fill('evenodd');
    for (const w of L.water) { line(w.pts, true); g.fillStyle = 'rgba(70,100,120,0.45)'; g.fill(); }
    for (const w of L.waterways) { line(w.pts); g.strokeStyle = 'rgba(70,100,120,0.6)'; g.lineWidth = 1.2; g.stroke(); }
    for (const r of L.roads) {
      line(r.pts);
      const foot = r.t === 'footway' || r.t === 'cycleway';
      g.strokeStyle = foot ? 'rgba(90,70,50,0.35)' : 'rgba(80,60,40,0.75)';
      g.lineWidth = foot ? 0.8 : r.t === 'secondary' ? 3 : 1.8;
      g.setLineDash(foot ? [2, 3] : []);
      g.stroke();
    }
    g.setLineDash([]);
    g.fillStyle = 'rgba(60,45,30,0.8)';
    for (const bd of L.buildings) {
      if (!bd.inside) continue;
      g.save();
      g.translate(X(bd.c[0]), Y(bd.c[1]));
      g.rotate(-bd.a);
      g.fillRect((-bd.w / 2) * s, (-bd.d / 2) * s, bd.w * s, bd.d * s);
      g.restore();
    }
    line(b, true); g.strokeStyle = 'rgba(90,60,40,0.9)'; g.lineWidth = 2; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]);
    // Labels
    g.font = '600 13px Cinzel, serif'; g.fillStyle = 'rgba(50,35,20,0.9)'; g.textAlign = 'center';
    for (const m of this.landmarks) g.fillText(m.short, X(m.x), Y(m.y) - 8);
    g.font = '600 28px Cinzel, serif';
    g.fillText('RIVERWOOD', W / 2, 44);
    // Player arrow
    const px = X(player.pos.x), py = Y(-player.pos.z);
    g.save();
    g.translate(px, py);
    g.rotate(-player.yaw);
    g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath();
    g.fillStyle = '#8a2a1a'; g.fill(); g.strokeStyle = '#2a1a10'; g.stroke();
    g.restore();
    g.font = 'italic 14px Alegreya, serif'; g.textAlign = 'left';
    g.fillText('Press M to close', 20, H - 20);
  }
}
