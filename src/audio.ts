/**
 * Procedural Web Audio: no audio files. Unlocks on the first user gesture.
 * wind bed · celesta chime · muffled cardboard rattle · paper tear + arpeggio · soft thud
 */
class Sound {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private sfx!: GainNode;
  private windGain!: GainNode;
  private noise!: AudioBuffer;
  muted = localStorage.getItem('umt:muted') === '1';

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    // gentle glue: a soft compressor and a short airy reverb send
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    const verb = ctx.createConvolver();
    verb.buffer = this.impulse(2.2);
    const wet = ctx.createGain(); wet.gain.value = 0.28;
    this.sfx.connect(this.master);
    this.sfx.connect(verb).connect(wet).connect(this.master);

    // pink-ish noise buffer reused everywhere
    const len = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    this.startWind();
  }

  private impulse(sec: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return buf;
  }

  private noiseSrc(loop = false) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    return s;
  }

  /** Barely-there filtered wind with slow gusts. */
  private startWind() {
    const ctx = this.ctx!;
    const src = this.noiseSrc(true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 180;
    lfo.connect(lfoAmt).connect(bp.frequency);
    const gust = ctx.createOscillator(); gust.frequency.value = 0.031;
    const gustAmt = ctx.createGain(); gustAmt.gain.value = 0.018;
    gust.connect(gustAmt).connect(this.windGain.gain);
    src.connect(bp).connect(lp).connect(this.windGain).connect(this.master);
    src.start(); lfo.start(); gust.start();
    this.windGain.gain.linearRampToValueAtTime(0.045, ctx.currentTime + 4);
  }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem('umt:muted', m ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.08);
  }

  private ok() { return !!this.ctx && !this.muted; }

  /** Celesta / glass bell: inharmonic partials with fast attack and long shimmer. */
  bell(freq: number, when = 0, vel = 0.5, dur = 2.2) {
    if (!this.ok()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const partials: [number, number, number][] = [[1, 1, 1], [2.0, 0.45, 0.7], [3.01, 0.22, 0.45], [4.17, 0.12, 0.3], [5.43, 0.06, 0.2]];
    for (const [ratio, amp, decay] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel * amp * 0.22, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * decay);
      o.connect(g).connect(this.sfx);
      o.start(t); o.stop(t + dur * decay + 0.05);
    }
    // a little metallic tick on the strike
    const tick = this.noiseSrc();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
    const tg = ctx.createGain(); tg.gain.setValueAtTime(vel * 0.06, t); tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    tick.connect(hp).connect(tg).connect(this.sfx);
    tick.start(t, Math.random() * 2); tick.stop(t + 0.05);
  }

  /** Hanging an ornament: two-note celesta chime. */
  chime() {
    const notes = [1046.5, 1318.5, 1568, 1760];
    const a = notes[Math.floor(Math.random() * 2)];
    this.bell(a, 0, 0.55);
    this.bell(a * 1.5, 0.11, 0.4);
  }

  /** A box landing softly in the snow. */
  thud() {
    if (!this.ok()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.18);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + 0.32);
    const n = this.noiseSrc();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.35, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    n.connect(lp).connect(ng).connect(this.sfx); n.start(t, Math.random()); n.stop(t + 0.25);
    this.bell(784, 0.12, 0.25, 1.4);
  }

  /** Something small knocking around inside cardboard. */
  rattle() {
    if (!this.ok()) return;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime;
    const hits = 7 + Math.floor(Math.random() * 4);
    for (let i = 0; i < hits; i++) {
      const t = t0 + i * (0.045 + Math.random() * 0.03) + (i > hits / 2 ? 0.04 : 0);
      const n = this.noiseSrc();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380 + Math.random() * 520; bp.Q.value = 3.5;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      const g = ctx.createGain();
      const v = (0.7 - (i / hits) * 0.45) * (0.6 + Math.random() * 0.4);
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.03);
      n.connect(bp).connect(lp).connect(g).connect(this.sfx);
      n.start(t, Math.random() * 2.5); n.stop(t + 0.1);
      // a woody knock body
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 170 + Math.random() * 90;
      const og = ctx.createGain(); og.gain.setValueAtTime(v * 0.25, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      o.connect(og).connect(this.sfx); o.start(t); o.stop(t + 0.07);
    }
  }

  /** Crisp paper tear (grainy, rising) then a shimmering arpeggio. */
  unwrap() {
    if (!this.ok()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + 0.45;
    // ribbon zip
    const z = this.noiseSrc();
    const zbp = ctx.createBiquadFilter(); zbp.type = 'bandpass'; zbp.Q.value = 6;
    zbp.frequency.setValueAtTime(1200, t - 0.4); zbp.frequency.exponentialRampToValueAtTime(4200, t - 0.05);
    const zg = ctx.createGain(); zg.gain.setValueAtTime(0.0001, t - 0.4); zg.gain.linearRampToValueAtTime(0.35, t - 0.1); zg.gain.exponentialRampToValueAtTime(0.0001, t);
    z.connect(zbp).connect(zg).connect(this.sfx); z.start(t - 0.4, 0.5); z.stop(t + 0.02);
    // tear: noise through a highpass with a crackling amplitude
    const n = this.noiseSrc();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.setValueAtTime(900, t); hp.frequency.linearRampToValueAtTime(2600, t + 0.45);
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 3200; pk.gain.value = 8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 26; i++) {
      const tt = t + i * 0.018 + Math.random() * 0.006;
      g.gain.setValueAtTime(0.15 + Math.random() * 0.55, tt);
      g.gain.setValueAtTime(0.03, tt + 0.008);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    n.connect(hp).connect(pk).connect(g).connect(this.sfx); n.start(t, 1); n.stop(t + 0.6);
    // shimmering arpeggio: Cmaj9 rising
    const arp = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
    arp.forEach((f, i) => this.bell(f, 0.55 + i * 0.085, 0.5 - i * 0.04, 2.6));
  }

  /** Small UI click (picker, toggles). */
  tick() {
    if (!this.ok()) return;
    this.bell(2093, 0, 0.12, 0.5);
  }
}

export const sound = new Sound();
