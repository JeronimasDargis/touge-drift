import { describe, expect, it } from 'vitest';
import { HOSHIGURE } from '../src/maps/hoshigure';
import { PATROL } from '../src/cars/patrol';
import { Autopilot } from '../src/sim/autopilot';
import { NO_INPUT } from '../src/sim/car';
import type { RoadPatrol } from '../src/sim/police';
import { Run } from '../src/sim/run';
import { FIXED_DT } from '../src/sim/stepper';
import { Track } from '../src/sim/track';
import { defaultTuning } from '../src/sim/tuning';
import { COUPE } from '../src/cars/coupe';

const track = new Track(HOSHIGURE);

/** A repeatable stand-in for Math.random. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const start = (seed = 7): Run =>
  new Run(track, defaultTuning(), COUPE, { police: { spec: PATROL, count: 3, random: dice(seed) } });

/** Puts the player on the road at speed, optionally already sideways. */
function rolling(run: Run, s: number, speed: number, slide = 0): void {
  run.started = true;
  run.placeAt(s);
  const c = run.car.state;
  c.vx = Math.sin(c.yaw) * speed;
  c.vz = Math.cos(c.yaw) * speed;
  c.yaw += slide;
  c.wheelSpeed = speed / 0.3;
  c.gear = 2;
  run.car.readMotion();
}

describe('patrol cars', () => {
  it('park off the road, beside a bend, spread along the pass', () => {
    expect(track.layBys.length).toBeGreaterThanOrEqual(8);
    const run = start();
    const parked = run.police!.patrols as readonly RoadPatrol[];
    for (const p of parked) {
      expect(Math.abs(p.offset) - p.car.chassis.halfWidth).toBeGreaterThan(track.rail);
      expect(Math.abs(p.offset) + p.car.chassis.halfWidth).toBeLessThan(track.railAt(p.s, p.bay.side));
      expect(p.bay.corner.start - p.s).toBeLessThan(25);
    }
    // They stay put until something happens.
    const before = parked.map((p) => p.s);
    for (let i = 0; i < 600; i++) run.step(FIXED_DT, NO_INPUT);
    parked.forEach((p, i) => expect(p.s).toBeCloseTo(before[i], 1));
  });

  it('move to different bends for every run', () => {
    const run = start();
    const seen = new Set<string>();
    let last = '';
    for (let i = 0; i < 12; i++) {
      const now = run.police!.patrols.map((p) => Math.round(p.s)).join();
      expect(now).not.toBe(last);
      last = now;
      seen.add(now);
      run.restart();
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('chase a drift within range, but not one further off', () => {
    for (const [away, chased] of [[-20, true], [-60, false]] as const) {
      const run = start();
      const p = run.police!.patrols[1];
      rolling(run, p.s + away, 16, 0.6);
      let seen = false;
      for (let i = 0; i < 0.6 / FIXED_DT; i++) {
        run.step(FIXED_DT, { ...NO_INPUT, throttle: 1, steer: 1 });
        seen ||= run.events.some((e) => e.kind === 'chase');
      }
      expect(seen).toBe(chased);
      expect(p.state).toBe(chased ? 'chasing' : 'parked');
    }
  });

  it('ignore a clean pass from top to bottom', () => {
    const run = start();
    const pilot = new Autopilot(PATROL.pilot);
    pilot.pace = 0.8;
    while (!run.over && run.time < 200) {
      run.step(FIXED_DT, pilot.read(run, FIXED_DT));
      expect(run.police!.state).toBe('quiet');
    }
    expect(run.finished).toBe(true);
  });

  it('ignore the rival drifting', () => {
    const run = new Run(track, defaultTuning(), COUPE, {
      rival: COUPE,
      police: { spec: PATROL, count: 3, random: dice(3) },
    });
    const pilot = new Autopilot(PATROL.pilot);
    pilot.pace = 0.8;
    let slid = 0;
    while (!run.over && run.time < 200) {
      run.step(FIXED_DT, pilot.read(run, FIXED_DT));
      const out = run.rival!.car.out;
      if (Math.abs(out.drift) > 0.3 && out.speed > 6) slid += FIXED_DT;
      expect(run.police!.state).toBe('quiet');
    }
    expect(slid).toBeGreaterThan(3);
  });
});

describe('a chase', () => {
  /** Starts a chase, then pins the gap between the cars for some seconds. */
  const chased = (): { run: Run; hold: (gap: number, seconds: number) => string[] } => {
    const run = start();
    const p = run.police!.patrols[0];
    run.started = true;
    run.placeAt(p.s + 5);
    p.chase();
    run.police!.state = 'chase';
    return {
      run,
      hold: (gap, seconds) => {
        const kinds: string[] = [];
        for (let i = 0; i < seconds / FIXED_DT; i++) {
          p.placeAt(run.s - gap);
          const e = run.police!.update(FIXED_DT, run);
          if (e) kinds.push(e.kind);
        }
        return kinds;
      },
    };
  };
  const t = defaultTuning();

  it('fills the meter up close, drains it when clear, and busts when full', () => {
    const { run, hold } = chased();
    hold(6, t.bustGrace + t.bustTime / 2);
    const half = run.police!.bust;
    expect(half).toBeCloseTo(0.5, 1);
    hold(t.bustDistance + 8, 1);
    expect(run.police!.bust).toBeCloseTo(half - 1 / t.bustDrain, 1);
    expect(hold(6, t.bustTime)).toEqual(['busted']);
    expect(run.police!.state).toBe('busted');
  });

  it('is lost by staying far enough ahead for long enough', () => {
    const { run, hold } = chased();
    const p = run.police!.patrols[0];
    // Not while the patrol car is still making up its standing start.
    p.sprinting = true;
    expect(hold(t.escapeDistance + 10, t.escapeTime * 2)).toEqual([]);
    p.sprinting = false;
    expect(hold(t.escapeDistance + 10, t.escapeTime * 0.5)).toEqual([]);
    expect(hold(t.escapeDistance + 10, 12)).toEqual(['escaped']);
    expect(run.police!.state).toBe('quiet');
    expect(run.police!.patrols[0].state).toBe('stood down');
    expect(run.police!.bust).toBe(0);
  });

  it('ends the run when busted, and a restart clears everything', () => {
    const run = start();
    const p = run.police!.patrols[0];
    rolling(run, p.s - 15, 16, 0.6);
    // Slides past, then gives up and stops.
    for (let i = 0; i < 40 / FIXED_DT && !run.busted; i++) {
      run.step(FIXED_DT, i < 120 ? { ...NO_INPUT, throttle: 1, steer: 1 } : { ...NO_INPUT, brake: run.car.out.forward > 0.5 ? 1 : 0 });
    }
    expect(run.busted).toBe(true);
    expect(run.over).toBe(true);
    expect(run.events.some((e) => e.kind === 'busted')).toBe(true);
    const { time } = run;
    run.step(FIXED_DT, NO_INPUT);
    expect(run.time).toBe(time);
    run.restart();
    expect(run.busted).toBe(false);
    expect(run.police!.state).toBe('quiet');
    expect(run.police!.patrols.every((q) => q.state === 'parked')).toBe(true);
    expect(run.car.out.speed).toBe(0);
  });

  it('drains the meter more slowly than it fills', () => {
    expect(t.bustDrain).toBeGreaterThan(t.bustTime * 2);
  });

  /** One run, with a mistake every so many seconds. */
  const drive = (seed: number, every: number): { run: Run; escapes: number[] } => {
    const run = start(seed);
    const roll = dice(seed * 31);
    const pilot = new Autopilot(COUPE.pilot);
    const escapes: number[] = [];
    let next = every * (0.5 + roll());
    let slip = 0;
    let kind = 0;
    let from = 0;
    while (!run.over && run.time < 200) {
      let input = pilot.read(run, FIXED_DT);
      next -= FIXED_DT;
      if (next < 0) {
        next = every * (0.5 + roll());
        slip = 0.8;
        kind = roll();
      }
      if (slip > 0) {
        slip -= FIXED_DT;
        // Brakes for nothing, or hangs on to the handbrake.
        input = kind < 0.5 ? { ...input, throttle: 0, brake: 0.7 } : { ...input, throttle: 0, handbrake: true };
      }
      run.step(FIXED_DT, input);
      for (const e of run.events.splice(0)) {
        if (e.kind === 'chase') from = run.s;
        if (e.kind === 'escaped') escapes.push(track.corners.filter((c) => c.end > from && c.start < run.s).length);
      }
    }
    return { run, escapes };
  };
  const seeds = [3, 11, 29, 47, 71, 101];

  it('catches a sloppy driver', () => {
    const busted = seeds.filter((seed) => drive(seed, 7).run.busted).length;
    expect(busted).toBeGreaterThanOrEqual(5);
  });

  it('can be escaped by a clean driver, over several corners', () => {
    const runs = seeds.map((seed) => drive(seed, Infinity));
    expect(runs.every(({ run }) => run.finished)).toBe(true);
    const escapes = runs.flatMap((r) => r.escapes);
    expect(escapes.length).toBeGreaterThanOrEqual(4);
    expect(Math.min(...escapes)).toBeGreaterThanOrEqual(3);
  });
});
