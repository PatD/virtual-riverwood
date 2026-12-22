// All sound is synthesised with Web Audio: wind through the pines, crunching
// footsteps in snow, crackling fires, and a quiet modal drone with a slow
// melody. No audio files to download or license.

const SOUND_STORE = 'riverwood.sound';

export class Soundscape {
  constructor() {
    this.ctx = null;
    // Muting is remembered between visits.
    let saved = null;
    try { saved = localStorage.getItem(SOUND_STORE); } catch { /* private mode */ }
    this.enabled = saved !== 'off';
    this.volume = 1; // 0..1, from the settings menu
    this.onChange = null;
    this.fireLevel = 0;
  }

  start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = this.level;
    this.master.connect(ctx.destination);

    // Shared noise buffer (2 s of pink-ish noise)
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }

    this.startWind();
    this.startFire();
    this.startRiver();
    this.startMusic();
  }

  noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  startWind() {
    const ctx = this.ctx;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0.22;
    // Gusts: slow LFOs on gain and filter frequency
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.12;
    lfo.connect(lfoG).connect(g.gain);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.11;
    const lfo2G = ctx.createGain(); lfo2G.gain.value = 220;
    lfo2.connect(lfo2G).connect(bp.frequency);
    src.connect(bp).connect(g).connect(this.master);
    src.start(); lfo.start(); lfo2.start();
    this.windGain = g;
  }

  startFire() {
    const ctx = this.ctx;
    const src = this.noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    this.fireGain = g;
  }

  /**
   * The river: a deep rushing roar (low-passed noise) under a brighter babble
   * of water over stones that swells and fades, both silent until you're near.
   */
  startRiver() {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    out.connect(this.master);
    const roar = this.noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.4;
    const rg = ctx.createGain(); rg.gain.value = 0.9;
    roar.connect(lp).connect(rg).connect(out);
    const babble = this.noiseSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 1.3;
    const bg = ctx.createGain(); bg.gain.value = 0.35;
    // Uneven surges: two slow LFOs on the babble's level and pitch.
    const l1 = ctx.createOscillator(); l1.frequency.value = 0.37;
    const l1g = ctx.createGain(); l1g.gain.value = 0.18;
    l1.connect(l1g).connect(bg.gain);
    const l2 = ctx.createOscillator(); l2.frequency.value = 0.23;
    const l2g = ctx.createGain(); l2g.gain.value = 500;
    l2.connect(l2g).connect(bp.frequency);
    babble.connect(bp).connect(bg).connect(out);
    roar.start(); babble.start(); l1.start(); l2.start();
    this.riverGain = out;
    this.riverLevel = 0;
  }

  /** Called every frame with the distance (metres) from the player to the river's edge. */
  setRiverDistance(d) {
    if (!this.ctx || !this.riverGain) return;
    const level = Math.max(0, 1 - Math.max(0, d) / 110) ** 1.6;
    this.riverLevel = level;
    this.riverGain.gain.setTargetAtTime(level * 0.55, this.ctx.currentTime, 0.4);
  }

  /** Called every frame with distance to the nearest fire (metres). */
  setFireDistance(d) {
    if (!this.ctx) return;
    const level = Math.max(0, 1 - d / 14);
    this.fireGain.gain.setTargetAtTime(level * 0.18, this.ctx.currentTime, 0.3);
    this.fireLevel = level;
    // Pops and crackles
    if (level > 0.05 && Math.random() < level * 0.25) this.crackle(level);
  }

  crackle(level) {
    const ctx = this.ctx;
    const src = this.noiseSource();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500 + Math.random() * 3000;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25 * level, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03 + Math.random() * 0.05);
    src.connect(hp).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.12);
  }

  step(running) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 500; bp.Q.value = 1.2;
    const g = ctx.createGain();
    const vol = running ? 0.32 : 0.22;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16 + Math.random() * 0.05);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.25);
  }

  /** One wingbeat: a soft low whump of air. strength 0..1. */
  flap(strength = 0.7) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(380 + Math.random() * 80, t);
    bp.frequency.exponentialRampToValueAtTime(160, t + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.3);
  }

  /** A raven's call: two hoarse, falling "kraa"s. Crows use it too, further off (`out`) and in threes. */
  caw(out = this.master, calls = 2) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    for (let i = 0; i < calls; i++) {
      const t = ctx.currentTime + i * 0.32;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(520 - i * 30, t);
      o.frequency.exponentialRampToValueAtTime(330, t + 0.22);
      const rough = this.noiseSource();
      const rg = ctx.createGain(); rg.gain.value = 0.6;
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 1300; f1.Q.value = 3;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 2400; f2.Q.value = 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.32, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      o.connect(f1); o.connect(f2); rough.connect(rg).connect(f1);
      f1.connect(g); f2.connect(g); g.connect(out);
      o.start(t); o.stop(t + 0.3); rough.start(t); rough.stop(t + 0.3);
    }
  }

  /**
   * A bird calling `dist` metres away, `pan` -1 (left) to 1 (right). Cardinals
   * whistle, sparrows chip, jays scream and crows caw, all kept soft.
   */
  bird(kind, dist = 20, pan = 0) {
    if (!this.ctx || !this.enabled) return;
    const level = Math.max(0, 1 - dist / (kind === 'crow' ? 220 : 110)) ** 1.5;
    if (level < 0.02) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = level * (kind === 'crow' ? 0.3 : 1);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)) * 0.7;
      out.connect(p).connect(this.master);
    } else out.connect(this.master);
    if (kind === 'crow') { this.caw(out, 2 + Math.floor(Math.random() * 2)); return; }
    /** One note sliding from f0 to f1 Hz. */
    const note = (at, len, f0, f1, vol, type = 'sine') => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, t + at);
      o.frequency.exponentialRampToValueAtTime(f1, t + at + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(vol, t + at + Math.min(0.03, len * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(g).connect(out);
      o.start(t + at); o.stop(t + at + len + 0.02);
    };
    const pitch = 0.94 + Math.random() * 0.12;
    if (kind === 'cardinal') {
      // "Cheer, cheer, cheer", then sometimes a run of quick "birdie"s.
      const n = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) note(i * 0.46, 0.38, 4000 * pitch, 1900 * pitch, 0.05);
      if (Math.random() < 0.6) for (let i = 0; i < 5; i++) note(n * 0.46 + i * 0.17, 0.12, 1900 * pitch, 3000 * pitch, 0.045);
    } else if (kind === 'jay') {
      for (let i = 0; i < 2; i++) note(i * 0.34, 0.24, 2900 * pitch, 2200 * pitch, 0.014, 'sawtooth');
    } else {
      // Sparrows: a scatter of short chips from the whole row.
      const n = 3 + Math.floor(Math.random() * 5);
      for (let i = 0; i < n; i++) { const f = 3400 + Math.random() * 1500; note(i * 0.13 + Math.random() * 0.06, 0.06, f, f * (0.75 + Math.random() * 0.4), 0.032); }
    }
  }

  /** Small wings going up all at once: a quick soft patter of air. */
  flutter(dist = 5, count = 1) {
    if (!this.ctx || !this.enabled) return;
    const level = Math.max(0, 1 - dist / 25) * Math.min(1, 0.5 + count * 0.1);
    if (level < 0.03) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 9; i++) {
      const at = t + i * 0.065;
      g.gain.exponentialRampToValueAtTime(0.2 * level * (1 - i / 10), at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.01 * level, at + 0.06);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.66);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.7);
  }

  /** Rushing air while flying: level 0 (on the ground) to 1 (diving fast). */
  setFlight(level) {
    if (!this.ctx) return;
    if (!this.airGain) {
      const ctx = this.ctx, src = this.noiseSource();
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      this.airGain = ctx.createGain(); this.airGain.gain.value = 0;
      src.connect(hp).connect(lp).connect(this.airGain).connect(this.master);
      src.start();
    }
    this.airGain.gain.setTargetAtTime(level * 0.3, this.ctx.currentTime, 0.25);
  }

  /** A wooden door: a short creak of the hinge, then (closing) a low thud and latch click. */
  door(closing = false) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // Creak: a rough, wavering saw tone through a resonant band
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(closing ? 210 : 160, t);
    o.frequency.linearRampToValueAtTime(closing ? 150 : 260, t + 0.32);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 23;
    const lg = ctx.createGain(); lg.gain.value = 18; lfo.connect(lg).connect(o.frequency);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    o.connect(bp).connect(g).connect(this.master);
    o.start(t); lfo.start(t); o.stop(t + 0.36); lfo.stop(t + 0.36);
    if (!closing) return;
    // Thud of the leaf meeting the frame, and the latch
    const thud = ctx.createOscillator(); thud.type = 'sine';
    thud.frequency.setValueAtTime(95, t + 0.3); thud.frequency.exponentialRampToValueAtTime(45, t + 0.5);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t + 0.3); tg.gain.exponentialRampToValueAtTime(0.5, t + 0.31); tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    thud.connect(tg).connect(this.master); thud.start(t + 0.3); thud.stop(t + 0.6);
    const n = this.noiseSource();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t + 0.36); ng.gain.exponentialRampToValueAtTime(0.12, t + 0.365); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    n.connect(hp).connect(ng).connect(this.master); n.start(t + 0.36); n.stop(t + 0.45);
  }

  /**
   * A short wordless vocal sound: a glottal buzz shaped by two vowel formants
   * with a pitch contour. kind: 'greet' (two rising-falling syllables), 'hm'
   * (closed-mouth hum), 'laugh' (three quick pulses), 'grunt' (short and low).
   * voice: { female, kid, seed }. dist in metres fades it out by 25 m.
   */
  voice(kind, { female = false, kid = false, seed = 0 } = {}, dist = 2) {
    if (!this.ctx || !this.enabled) return;
    const level = Math.max(0, 1 - dist / 25);
    if (level <= 0.02) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const f0 = (kid ? 270 : female ? 205 : 118) * (0.9 + ((seed * 7.3) % 1) * 0.2);
    const sylls = { greet: [[0, 0.16, 1.0, 1.12], [0.2, 0.22, 1.08, 0.86]], hm: [[0, 0.32, 1.0, 0.9]], laugh: [[0, 0.09, 1.15, 1.1], [0.13, 0.09, 1.1, 1.05], [0.26, 0.12, 1.05, 0.95]], grunt: [[0, 0.14, 0.95, 0.8]] }[kind] || [[0, 0.2, 1, 1]];
    const out = ctx.createGain();
    out.gain.value = 0.16 * level;
    out.connect(this.master);
    // Vowel formants: 'a'/'e' for open sounds, a low lowpass for the hum.
    const [F1, F2] = kind === 'hm' ? [300, 900] : kind === 'grunt' ? [500, 1100] : [700 + ((seed * 3.1) % 1) * 150, 1200 + ((seed * 5.7) % 1) * 600];
    for (const [start, len, p0, p1] of sylls) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0 * p0, t + start);
      osc.frequency.linearRampToValueAtTime(f0 * p1, t + start + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + start);
      g.gain.exponentialRampToValueAtTime(1, t + start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + start + len);
      const b1 = ctx.createBiquadFilter(); b1.type = 'bandpass'; b1.frequency.value = F1; b1.Q.value = 6;
      const b2 = ctx.createBiquadFilter(); b2.type = 'bandpass'; b2.frequency.value = F2; b2.Q.value = 8;
      const g2 = ctx.createGain(); g2.gain.value = 0.5;
      osc.connect(g);
      g.connect(b1).connect(out);
      g.connect(b2).connect(g2).connect(out);
      osc.start(t + start); osc.stop(t + start + len + 0.05);
    }
  }

  // ---- the dragon ----

  /** Loudness for a dragon sound at a distance: it carries a long way. */
  dragonLevel(dist, reach = 900) {
    return Math.max(0, 1 - dist / reach) ** 1.4;
  }

  /**
   * A dragon's roar: two rough, detuned low voices that swell, rise and fall,
   * through a growl of noise and a hard clipper, with a long echo off the hills.
   */
  roar(dist = 30, long = 1) {
    if (!this.ctx || !this.enabled) return;
    const level = this.dragonLevel(dist);
    if (level < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime, len = 2.6 * long;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.9 * level, t + 0.35);
    out.gain.setValueAtTime(0.9 * level, t + len * 0.6);
    out.gain.exponentialRampToValueAtTime(0.0001, t + len);
    // Far off, only the low part of it reaches you.
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = 600 + 3400 * Math.max(0, 1 - dist / 250);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 4); }
    shaper.curve = curve;
    const pre = ctx.createGain(); pre.gain.value = 0.6;
    pre.connect(shaper).connect(lp).connect(out);
    if (!this.dragonVerb) { this.dragonVerb = this.makeReverb(); this.dragonVerb.connect(this.master); }
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    out.connect(this.master);
    out.connect(wet).connect(this.dragonVerb);
    for (const [f, det] of [[62, 0], [64.5, 9], [124, -6]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det;
      o.frequency.setValueAtTime(f * 0.8, t);
      o.frequency.exponentialRampToValueAtTime(f * 1.45, t + len * 0.35);
      o.frequency.exponentialRampToValueAtTime(f * 0.7, t + len);
      // A slow tremble in the throat.
      const vib = ctx.createOscillator(); vib.frequency.value = 7 + Math.random() * 3;
      const vg = ctx.createGain(); vg.gain.value = f * 0.06;
      vib.connect(vg).connect(o.frequency);
      const g = ctx.createGain(); g.gain.value = f > 100 ? 0.35 : 0.6;
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 420; f1.Q.value = 1.4;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 950; f2.Q.value = 2;
      o.connect(g); g.connect(f1).connect(pre); g.connect(f2).connect(pre); g.connect(pre);
      o.start(t); o.stop(t + len + 0.1); vib.start(t); vib.stop(t + len + 0.1);
    }
    const n = this.noiseSource();
    const nb = ctx.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 300; nb.Q.value = 0.8;
    const ng = ctx.createGain(); ng.gain.value = 0.9;
    n.connect(nb).connect(ng).connect(pre);
    n.start(t); n.stop(t + len + 0.1);
  }

  /** Frost breath: a long icy hiss with the tinkle of crystals forming. */
  frostBreath(dist = 30) {
    if (!this.ctx || !this.enabled) return;
    const level = this.dragonLevel(dist, 300);
    if (level < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime, len = 3.1;
    const n = this.noiseSource();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.6;
    bp.frequency.setValueAtTime(2500, t);
    bp.frequency.linearRampToValueAtTime(5200, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * level, t + 0.25);
    g.gain.setValueAtTime(0.5 * level, t + len - 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(hp).connect(bp).connect(g).connect(this.master);
    n.start(t); n.stop(t + len + 0.1);
    // A low rush of air under it.
    const r = this.noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, t);
    rg.gain.exponentialRampToValueAtTime(0.4 * level, t + 0.3);
    rg.gain.exponentialRampToValueAtTime(0.0001, t + len);
    r.connect(lp).connect(rg).connect(this.master);
    r.start(t); r.stop(t + len + 0.1);
    for (let i = 0; i < 26; i++) {
      const at = t + 0.3 + Math.random() * (len - 0.4);
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.value = 3000 + Math.random() * 4000;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, at);
      og.gain.exponentialRampToValueAtTime(0.05 * level, at + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      o.connect(og).connect(this.master);
      o.start(at); o.stop(at + 0.15);
    }
  }

  /** One beat of a dragon's wings: a deep whoomph of air. */
  dragonWing(dist = 50, strength = 1) {
    if (!this.ctx || !this.enabled) return;
    const level = this.dragonLevel(dist, 320) * strength;
    if (level < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSource();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1.4 * level, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    src.connect(lp).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.7);
  }

  /** Something very heavy setting down in the snow. */
  thud(dist = 30) {
    if (!this.ctx || !this.enabled) return;
    const level = this.dragonLevel(dist, 260);
    if (level < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * level, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.8);
    this.flap(0.9 * level);
  }

  // ---- the magician ----

  /** A spell gathering: a rising shimmer of small bells, over a rush of air for the whirl and the sparks. */
  spell(kind, dist = 10) {
    if (!this.ctx || !this.enabled) return;
    const level = Math.max(0, 1 - dist / 70) ** 1.5;
    if (level < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.3;
    const root = { embers: 392, whirl: 523, star: 440 }[kind] || 440;
    const scale = [1, 1.125, 1.333, 1.5, 1.778, 2, 2.25, 2.667, 3];
    for (let i = 0; i < 16; i++) {
      const at = t + i * 0.19 + Math.random() * 0.08;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.value = root * scale[Math.min(scale.length - 1, Math.floor((i / 16) * 6 + Math.random() * 3))];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.07 * level, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.8);
      o.connect(g).connect(this.master);
      o.start(at); o.stop(at + 0.85);
    }
    if (kind === 'star') return;
    const n = this.noiseSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(500, t);
    bp.frequency.linearRampToValueAtTime(kind === 'embers' ? 3200 : 1500, t + 3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * level, t + 1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.8);
    n.connect(bp).connect(g).connect(this.master);
    n.start(t); n.stop(t + 3.9);
  }

  /** The magician's star breaking overhead: a soft thump, then falling glitter. */
  starburst(dist = 20) {
    if (!this.ctx || !this.enabled) return;
    const level = Math.max(0, 1 - dist / 320) ** 1.5;
    if (level < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime + dist / 340; // sound takes its time
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4 * level, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.5);
    for (let i = 0; i < 18; i++) {
      const at = t + 0.1 + Math.random() * 1.6;
      const b = ctx.createOscillator(), bg = ctx.createGain();
      b.frequency.value = 1800 + Math.random() * 3000;
      bg.gain.setValueAtTime(0.0001, at);
      bg.gain.exponentialRampToValueAtTime(0.03 * level, at + 0.005);
      bg.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
      b.connect(bg).connect(this.master);
      b.start(at); b.stop(at + 0.22);
    }
  }

  /** Struck bells: a ring flown through, or a course finished. */
  bells(notes, gap = 0.09, loud = 0.12) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    notes.forEach((f, i) => {
      const at = ctx.currentTime + i * gap;
      for (const [k, v, len] of [[1, 1, 1.1], [2.76, 0.35, 0.5]]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f * k;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(loud * v, at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, at + len);
        o.connect(g).connect(this.master);
        o.start(at); o.stop(at + len + 0.05);
      }
    });
  }

  /** A camera's shutter: two soft clicks. */
  shutter() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    for (const wait of [0, 0.07]) {
      const t = ctx.currentTime + wait, n = this.noiseSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      bp.type = 'bandpass'; bp.frequency.value = wait ? 2100 : 3200; bp.Q.value = 1.5;
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      n.connect(bp).connect(g).connect(this.master);
      n.start(t); n.stop(t + 0.06);
    }
  }

  startMusic() {
    const ctx = this.ctx;
    const bus = ctx.createGain(); bus.gain.value = 0.05;
    const verb = this.makeReverb();
    bus.connect(verb).connect(this.master);
    bus.connect(this.master);
    // Drone on D with a fifth
    for (const [f, det] of [[73.42, -4], [73.42, 5], [110, 0], [146.83, 3]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
      const g = ctx.createGain(); g.gain.value = 0.25;
      o.connect(lp).connect(g).connect(bus); o.start();
    }
    // Slow Dorian melody, a note every few seconds, never quite repeating.
    const scale = [293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25, 587.33];
    let idx = 4;
    const play = () => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      idx = Math.max(0, Math.min(scale.length - 1, idx + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]));
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = scale[idx];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 5.5);
      o.connect(g).connect(bus);
      o.start(t); o.stop(t + 6);
      setTimeout(play, 2600 + Math.random() * 3800);
    };
    setTimeout(play, 4000);
    this.musicBus = bus;
  }

  makeReverb() {
    const ctx = this.ctx;
    const conv = ctx.createConvolver();
    const len = ctx.sampleRate * 3.5;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
    conv.buffer = buf;
    return conv;
  }

  get level() { return this.enabled ? 0.8 * this.volume : 0; }

  fade() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.1);
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    this.fade();
  }

  /** Mute or unmute everything (fades over a tenth of a second). Works before start() too. */
  setEnabled(on) {
    this.enabled = !!on;
    this.fade();
    try { localStorage.setItem(SOUND_STORE, this.enabled ? 'on' : 'off'); } catch { /* private mode */ }
    this.onChange?.(this.enabled);
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }
}
