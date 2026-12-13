// Prosedürel ses: ses dosyası yok, hepsi gürültü + osilatörden sentezlenir (Web Audio).
// Ses, kameraya uzaklığa göre kısılır. Tarayıcı kuralı gereği ilk tıklamada unlock() ile açılır.
export class SFX {
  constructor(game) { this.game = game; this.ctx = null; this.volume = 0.7; }

  unlock() {
    try {
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        this.ctx = new C();
        const comp = this.ctx.createDynamicsCompressor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(comp); comp.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { /* ses yoksa sessiz devam */ }
  }

  _level(pos) {
    if (!pos) return 1;
    return Math.max(0, 1 - pos.distanceTo(this.game.camera.position) / 70);
  }

  _env(g, t, attack, dur, peak) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  noise({ dur = 0.3, type = 'lowpass', f0 = 800, f1 = 200, q = 0.8, gain = 0.5, attack = 0.005, delay = 0, pos = null }) {
    if (!this.ctx) return;
    const k = gain * this._level(pos);
    if (k < 0.01) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = this.ctx.createGain(); this._env(g, t, Math.max(0.002, attack), dur, k);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * Math.max(0, 1.9 - dur)); src.stop(t + dur + 0.05);
  }

  tone({ f0 = 120, f1 = 40, dur = 0.3, type = 'sine', gain = 0.5, attack = 0.005, delay = 0, pos = null }) {
    if (!this.ctx) return;
    const k = gain * this._level(pos);
    if (k < 0.01) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = this.ctx.createGain(); this._env(g, t, attack, dur, k);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ---- Hazır sesler ----
  thud(s = 1, pos) {
    s = Math.min(1.8, s);
    this.noise({ dur: 0.3 + 0.25 * s, f0: 300 + 300 * s, f1: 60, gain: 0.5 * s, pos });
    this.tone({ f0: 120 - 25 * s, f1: 35, dur: 0.25 + 0.2 * s, gain: 0.55 * s, pos });
  }
  rumble(dur = 0.6, s = 1, pos) {
    this.noise({ dur, f0: 220, f1: 80, q: 0.5, gain: 0.45 * s, attack: dur * 0.25, pos });
    this.tone({ f0: 58, f1: 38, dur, type: 'triangle', gain: 0.22 * s, attack: dur * 0.25, pos });
  }
  crack(s = 1, pos, delay = 0) {
    this.noise({ dur: 0.1, type: 'highpass', f0: 2200, f1: 900, gain: 0.3 * s, delay, pos });
    this.noise({ dur: 0.16, type: 'bandpass', f0: 750, f1: 260, q: 2, gain: 0.3 * s, delay, pos });
  }
  crumble(s = 1, pos) {
    for (let i = 0; i < 4; i++) this.crack(0.5 * s, pos, i * 0.05 + Math.random() * 0.04);
    this.noise({ dur: 0.5, f0: 900, f1: 140, gain: 0.25 * s, delay: 0.03, pos });
  }
  whoosh(s = 1, pos) {
    this.noise({ dur: 0.32, type: 'bandpass', f0: 280, f1: 900 + 500 * s, q: 1.2, gain: 0.28 * s, attack: 0.08, pos });
  }
  hit(s = 1, pos) {
    this.noise({ dur: 0.14, f0: 1400, f1: 220, gain: 0.3 * s, pos });
    this.tone({ f0: 170, f1: 60, dur: 0.14, gain: 0.3 * s, pos });
  }
  fireball(s = 1, pos) { this.noise({ dur: 0.22, type: 'bandpass', f0: 500, f1: 1400, q: 0.9, gain: 0.22 * s, attack: 0.02, pos }); }
  flame(pos) { this.noise({ dur: 0.18, type: 'bandpass', f0: 700 + Math.random() * 300, f1: 400, q: 0.6, gain: 0.14, attack: 0.03, pos }); }
  boom(s = 1, pos) {
    this.noise({ dur: 0.9 * s, f0: 1200, f1: 60, gain: 0.6 * s, pos });
    this.tone({ f0: 90, f1: 28, dur: 0.7 * s, gain: 0.6 * s, pos });
  }
  zap(s = 1, pos) {
    this.noise({ dur: 0.35, type: 'highpass', f0: 4000, f1: 1200, gain: 0.45 * s, pos });
    this.tone({ f0: 1400, f1: 90, dur: 0.3, type: 'sawtooth', gain: 0.18 * s, pos });
    this.thud(0.9 * s, pos);
  }
  crackle(pos) { this.noise({ dur: 0.05, type: 'highpass', f0: 3000 + Math.random() * 3000, f1: 2000, gain: 0.12, pos }); }
  splash(s = 1, pos) { this.noise({ dur: 0.35 + 0.2 * s, type: 'bandpass', f0: 1600, f1: 400, q: 0.7, gain: 0.3 * s, pos }); }
  ice(pos) { this.tone({ f0: 2400, f1: 1800, dur: 0.12, type: 'triangle', gain: 0.12, pos }); this.crack(0.4, pos); }
  wind(dur = 0.5, s = 1, pos) { this.noise({ dur, type: 'bandpass', f0: 400, f1: 900, q: 0.5, gain: 0.25 * s, attack: dur * 0.4, pos }); }
  chime(pos) { [523, 659, 784, 1046].forEach((f, i) => this.tone({ f0: f, f1: f, dur: 1.2, type: 'sine', gain: 0.12, delay: i * 0.06, attack: 0.02, pos })); }
}
