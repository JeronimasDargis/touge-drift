import type { Run } from './sim/run';
import { clamp, smoothstep } from './render/toon';

/** Engine, tyres, wind and knocks, all synthesised. Starts on first input. */
export class Sound {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private engine!: { osc: OscillatorNode; ratio: number }[];
  private engineTone!: BiquadFilterNode;
  private engineGain!: GainNode;
  private intake!: { filter: BiquadFilterNode; gain: GainNode };
  private hiss!: { filter: BiquadFilterNode; gain: GainNode };
  private wind!: { filter: BiquadFilterNode; gain: GainNode };
  private scrape!: { filter: BiquadFilterNode; gain: GainNode };
  private squeal!: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private siren!: { a: OscillatorNode; b: OscillatorNode; gain: GainNode };
  private other!: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private wail = 0;
  private wobble = 0;

  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Engine: harmonics of the firing rate through soft clipping and a filter.
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh(((i - 256) / 256) * 2.6));
    this.engineTone = ctx.createBiquadFilter();
    this.engineTone.type = 'lowpass';
    this.engineTone.Q.value = 1.4;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    drive.connect(this.engineTone).connect(this.engineGain).connect(this.master);
    const voices: [OscillatorType, number, number][] = [
      ['sawtooth', 1, 0.42],
      ['sawtooth', 1.007, 0.26],
      ['square', 0.5, 0.3],
      ['triangle', 0.25, 0.3],
      ['sawtooth', 2.01, 0.12],
    ];
    this.engine = voices.map(([type, ratio, level]) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      g.gain.value = level;
      osc.connect(g).connect(drive);
      osc.start();
      return { osc, ratio };
    });

    this.intake = this.noiseVoice('bandpass', 900, 1.2);
    this.hiss = this.noiseVoice('bandpass', 1500, 1.1);
    this.wind = this.noiseVoice('lowpass', 500, 0.4);
    this.scrape = this.noiseVoice('bandpass', 2600, 3.2);

    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    a.type = 'sawtooth';
    b.type = 'triangle';
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 5;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    a.connect(filter);
    b.connect(filter);
    filter.connect(gain).connect(this.master);
    a.start();
    b.start();
    this.squeal = { a, b, filter, gain };

    this.siren = this.pair('square', 'triangle', 1700);
    this.other = this.pair('sawtooth', 'sawtooth', 600);
  }

  /** Two oscillators through one filter, silent until turned up. */
  private pair(first: OscillatorType, second: OscillatorType, cutoff: number): { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } {
    const ctx = this.ctx!;
    const [a, b] = [first, second].map((type) => Object.assign(ctx.createOscillator(), { type }));
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    a.connect(filter);
    b.connect(filter);
    filter.connect(gain).connect(this.master);
    a.start();
    b.start();
    return { a, b, filter, gain };
  }

  private noiseVoice(type: BiquadFilterType, frequency: number, q: number): { filter: BiquadFilterNode; gain: GainNode } {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(0, Math.random());
    return { filter, gain };
  }

  update(dt: number, run: Run, quiet: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const to = (p: AudioParam, v: number, time = 0.04): void => {
      p.setTargetAtTime(v, now, time);
    };
    to(this.master.gain, this.muted || quiet ? 0 : 0.55, 0.06);

    const { state, out } = run.car;
    const load = out.throttle;
    const revs = state.rpm / run.car.tuning.redline;
    const limiter = revs > 0.985 && Math.sin(now * 150) > 0 ? 0.55 : 1;
    const fire = (state.rpm / 60) * 2;
    // A badly hurt engine drops beats, and a dead one says nothing.
    const { wear, faults } = run.damage;
    const rough = faults.power <= 0 ? 0 : Math.random() < smoothstep(0.5, 1, wear) * 0.35 ? 0.25 : 1;
    for (const v of this.engine) to(v.osc.frequency, fire * v.ratio, 0.02);
    to(this.engineTone.frequency, 260 + revs * 1500 + load * revs * 2600);
    to(this.engineGain.gain, (0.09 + revs * 0.1 + load * 0.13) * limiter * rough, 0.02);
    to(this.intake.filter.frequency, 500 + revs * 1700);
    to(this.intake.gain.gain, load * revs * 0.09 * rough);
    const rubbing = run.sinceRail < 0.07 ? clamp(out.speed / 16, 0, 1) : 0;
    to(this.scrape.filter.frequency, 1700 + out.speed * 70 + Math.sin(now * 37) * 260);
    to(this.scrape.gain.gain, rubbing * 0.3, 0.03);

    const pace = clamp(out.speed / 14, 0, 1);
    const slide = smoothstep(1.1, 4.5, Math.max(out.slideRear, out.slideFront * 0.75)) * Math.max(pace, out.wheelSpin > 4 ? 0.5 : 0);
    this.wobble += dt * (5 + out.speed * 0.3);
    const pitch = 640 + out.speed * 9 + Math.sin(this.wobble) * 22 + Math.sin(this.wobble * 2.7) * 14;
    to(this.squeal.a.frequency, pitch);
    to(this.squeal.b.frequency, pitch * 1.49);
    to(this.squeal.filter.frequency, pitch * 1.6);
    to(this.squeal.gain.gain, slide * 0.17, 0.05);
    to(this.hiss.filter.frequency, 1100 + out.speed * 25);
    to(this.hiss.gain.gain, slide * 0.24, 0.05);
    to(this.wind.filter.frequency, 250 + out.speed * 26);
    to(this.wind.gain.gain, clamp((out.speed / 45) ** 2, 0, 1) * 0.3);

    // The nearest other engine, fading with distance.
    let near = 60;
    let revving = 0;
    for (const o of run.others) {
      const d = Math.hypot(o.car.state.x - state.x, o.car.state.z - state.z);
      if (d > near || o.car.out.speed < 1) continue;
      near = d;
      revving = o.car.state.rpm;
    }
    if (revving > 0) {
      to(this.other.a.frequency, revving / 31, 0.03);
      to(this.other.b.frequency, revving / 62, 0.03);
      to(this.other.filter.frequency, 300 + revving * 0.16);
    }
    to(this.other.gain.gain, revving > 0 ? 0.11 * (1 - near / 60) ** 2 : 0, 0.08);

    // An invented two-part siren: a slow rise with a quick dip at the top.
    const chased = run.police?.state === 'chase';
    this.wail = (this.wail + dt * 0.55) % 1;
    const rise = this.wail < 0.8 ? this.wail / 0.8 : 1 - (this.wail - 0.8) / 0.2;
    const tone = 520 + 420 * rise;
    to(this.siren.a.frequency, tone, 0.03);
    to(this.siren.b.frequency, tone * 1.335, 0.03);
    const far = chased ? run.police!.distance : Infinity;
    to(this.siren.gain.gain, chased ? 0.012 + 0.055 * clamp(1 - far / 80, 0, 1) ** 1.5 : 0, 0.15);
  }

  hit(impact: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const level = clamp(impact / 9, 0.12, 0.9);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1500, now);
    f.frequency.exponentialRampToValueAtTime(260, now + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    src.connect(f).connect(g).connect(this.master);
    src.start(now, Math.random(), 0.4);

    const thump = ctx.createOscillator();
    const tg = ctx.createGain();
    thump.frequency.setValueAtTime(130, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.2);
    tg.gain.setValueAtTime(level * 0.9, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    thump.connect(tg).connect(this.master);
    thump.start(now);
    thump.stop(now + 0.32);
  }

  /** Metal giving way, 0 to 1: a panel tearing off, or the engine. */
  crunch(amount: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    [310, 720, 1430].forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.045;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 7;
      f.frequency.setValueAtTime(hz * 1.4, at);
      f.frequency.exponentialRampToValueAtTime(hz * 0.6, at + 0.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.9 * amount, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
      src.connect(f).connect(g).connect(this.master);
      src.start(at, Math.random(), 0.45);
    });
  }

  /** Short rising notes: one step higher for each linked drift. */
  chime(step: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = [0, 3, 5, 7, 10, 12, 15, 17];
    const note = 520 * 2 ** (scale[clamp(step, 0, scale.length - 1)] / 12);
    [note, note * 1.5].forEach((hz, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = hz;
      const at = now + i * 0.07;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.12, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.28);
      o.connect(g).connect(this.master);
      o.start(at);
      o.stop(at + 0.3);
    });
  }
}
