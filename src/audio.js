// All sound is synthesised with Web Audio: wind through the pines, crunching
// footsteps in snow, crackling fires, and a quiet modal drone with a slow
// melody. No audio files to download or license.

export class Soundscape {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.fireLevel = 0;
  }

  start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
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

  toggle() {
    this.enabled = !this.enabled;
    if (this.ctx) this.master.gain.setTargetAtTime(this.enabled ? 0.8 : 0, this.ctx.currentTime, 0.1);
    return this.enabled;
  }
}
