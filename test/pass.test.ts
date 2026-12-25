import { describe, expect, it } from 'vitest';
import { HOSHIGURE } from '../src/maps/hoshigure';
import { Autopilot } from '../src/sim/autopilot';
import { NO_INPUT, type CarInput } from '../src/sim/car';
import { Run } from '../src/sim/run';
import { DriftScore } from '../src/sim/score';
import { FIXED_DT } from '../src/sim/stepper';
import { Track } from '../src/sim/track';
import { defaultTuning } from '../src/sim/tuning';

const DEG = Math.PI / 180;
const track = new Track(HOSHIGURE);

describe('track', () => {
  it('descends through several hairpins', () => {
    expect(track.length).toBeGreaterThan(1500);
    expect(track.y[0] - track.y[track.count - 1]).toBeGreaterThan(60);
    expect(track.corners.filter((c) => c.kind === 'hairpin').length).toBeGreaterThanOrEqual(5);
    expect(Math.max(...track.grade)).toBeGreaterThan(0.02);
  });

  it('never runs into itself', () => {
    let closest = Infinity;
    for (let i = 0; i < track.count; i += 3) {
      for (let j = i + 70; j < track.count; j += 3) {
        closest = Math.min(closest, Math.hypot(track.x[i] - track.x[j], track.z[i] - track.z[j]));
      }
    }
    expect(closest).toBeGreaterThan(track.rail * 2 + 12);
  });

  it('finds the place on the road for a point beside it', () => {
    for (let s = 30; s < track.length - 30; s += 37) {
      const p = track.at(s);
      for (const offset of [-5, 0, 4]) {
        const found = track.locate(p.x + p.tz * offset, p.z - p.tx * offset, s + 6);
        expect(found.s).toBeCloseTo(s, 0);
        expect(found.offset).toBeCloseTo(offset, 1);
      }
    }
  });
});

describe('guardrails', () => {
  const crash = (s: number, turn: number, speed: number): Run => {
    const run = new Run(track, defaultTuning());
    const p = track.at(s);
    run.car.reset(p.x, p.z, Math.atan2(p.tx, p.tz) + turn);
    run.car.state.vx = Math.sin(run.car.state.yaw) * speed;
    run.car.state.vz = Math.cos(run.car.state.yaw) * speed;
    run.s = s;
    run.started = true;
    return run;
  };

  it('keep the car on the road and cost speed at any angle and pace', () => {
    for (const s of [60, 390, 590, 1300, 1500]) {
      for (const turn of [-2.4, -1.57, -0.8, -0.25, 0.25, 0.8, 1.57, 2.4]) {
        for (const speed of [8, 25, 50]) {
          const run = crash(s, turn, speed);
          const coast: CarInput = { ...NO_INPUT, throttle: 0.01 };
          let hit = false;
          for (let i = 0; i < 360; i++) {
            run.step(FIXED_DT, coast);
            hit ||= run.events.splice(0).some((e) => e.kind === 'hit');
            expect(Math.abs(run.offset)).toBeLessThan(track.railAt(run.s, Math.sign(run.offset)));
          }
          if (hit) expect(run.car.out.speed).toBeLessThan(speed);
        }
      }
    }
  });

  it('let the car drive away after a head-on stop', () => {
    for (const s of [150, 390, 590, 1500]) {
      for (const side of [1, -1]) {
        const run = crash(s, side * 1.5, 15);
        const from = run.s;
        const pilot = new Autopilot();
        // In a hairpin this takes a three-point turn, hence the time allowed.
        for (let i = 0; i < 14 / FIXED_DT; i++) run.step(FIXED_DT, pilot.read(run, FIXED_DT));
        expect(run.s - from).toBeGreaterThan(20);
      }
    }
  });

  it('stop the car at both ends of the pass', () => {
    const top = crash(20, Math.PI, 30);
    const bottom = crash(track.length - 30, 0, 40);
    for (let i = 0; i < 600; i++) {
      top.step(FIXED_DT, { ...NO_INPUT, throttle: 1 });
      bottom.step(FIXED_DT, { ...NO_INPUT, throttle: 1 });
    }
    expect(top.s).toBeGreaterThan(2);
    expect(bottom.s).toBeLessThan(track.length - 2);
  });
});

describe('a full run', () => {
  it('can be drifted from top to bottom on player controls', () => {
    const run = new Run(track, defaultTuning());
    const pilot = new Autopilot();
    let drifting = 0;
    let hits = 0;
    while (!run.finished && run.time < 180) {
      run.step(FIXED_DT, pilot.read(run, FIXED_DT));
      if (run.score.drifting) drifting += FIXED_DT;
      hits += run.events.splice(0).filter((e) => e.kind === 'hit').length;
    }
    expect(run.finished).toBe(true);
    expect(run.time).toBeLessThan(130);
    expect(drifting).toBeGreaterThan(20);
    expect(hits).toBeLessThan(4);
    expect(run.score.total).toBeGreaterThan(2000);
  });

  it('waits on the start line until the driver sets off', () => {
    const run = new Run(track, defaultTuning());
    for (let i = 0; i < 600; i++) run.step(FIXED_DT, NO_INPUT);
    expect(run.time).toBe(0);
    expect(run.s).toBeCloseTo(track.startS, 1);
  });
});

describe('score', () => {
  const hold = (score: DriftScore, seconds: number, degrees: number, speed = 15): string[] => {
    const kinds: string[] = [];
    for (let t = 0; t < seconds; t += FIXED_DT) {
      const e = score.step(FIXED_DT, degrees * DEG, speed);
      if (e) kinds.push(e.kind);
    }
    return kinds;
  };

  it('pays for angle and speed, and banks when the drift ends', () => {
    const slow = new DriftScore();
    const fast = new DriftScore();
    hold(slow, 2, 25, 10);
    hold(fast, 2, 40, 20);
    expect(hold(slow, 2, 0)).toEqual(['banked']);
    hold(fast, 2, 0);
    expect(fast.total).toBeGreaterThan(slow.total * 2);
  });

  it('raises the multiplier for linked drifts', () => {
    const score = new DriftScore();
    hold(score, 1, 30);
    hold(score, 0.4, 0);
    expect(hold(score, 1, -30)).toEqual(['link']);
    expect(score.multiplier).toBe(2);
  });

  it('pays nothing for gripping and loses the drift on a spin', () => {
    const score = new DriftScore();
    hold(score, 3, 5);
    expect(score.running).toBe(0);
    hold(score, 1, 40);
    expect(hold(score, 0.1, 130)).toEqual(['lost']);
    expect(score.total).toBe(0);
  });
});
