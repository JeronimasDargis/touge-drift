import { describe, expect, it } from 'vitest';
import { HOSHIGURE } from '../src/maps/hoshigure';
import { CARS } from '../src/cars';
import { COUPE } from '../src/cars/coupe';
import { PATROL } from '../src/cars/patrol';
import { Autopilot } from '../src/sim/autopilot';
import { NO_INPUT, type CarInput } from '../src/sim/car';
import { AREAS, Damage, type Area } from '../src/sim/damage';
import { Run } from '../src/sim/run';
import { FIXED_DT } from '../src/sim/stepper';
import { Track } from '../src/sim/track';
import { defaultTuning, type Tuning } from '../src/sim/tuning';

const track = new Track(HOSHIGURE);
const t = defaultTuning();

/** The same, but starting a hand's width from the rail it is heading for. */
function against(turn: number, speed: number, heading = 0, changes: Partial<Tuning> = {}): Run {
  const run = thrown(150, turn, speed, heading, changes);
  const side = Math.sign(Math.sin(turn + heading));
  const { halfLength, halfWidth } = run.car.chassis;
  const reach = Math.abs(Math.sin(turn)) * halfLength + Math.abs(Math.cos(turn)) * halfWidth;
  const offset = side * (track.railAt(150, side) - reach - 0.1);
  const p = track.at(150);
  run.car.state.x += p.tz * offset;
  run.car.state.z -= p.tx * offset;
  return run;
}

/** On the road at speed, facing `turn` from the way down, moving `heading` from the way it faces. */
function thrown(s: number, turn: number, speed: number, heading = 0, changes: Partial<Tuning> = {}): Run {
  const run = new Run(track, { ...defaultTuning(), ...changes });
  const p = track.at(s);
  const c = run.car.state;
  run.car.reset(p.x, p.z, Math.atan2(p.tx, p.tz) + turn);
  c.vx = Math.sin(c.yaw + heading) * speed;
  c.vz = Math.cos(c.yaw + heading) * speed;
  c.wheelSpeed = (speed * Math.cos(heading)) / 0.3;
  run.s = s;
  run.started = true;
  run.car.readMotion();
  return run;
}

function steps(run: Run, seconds: number, input: CarInput = NO_INPUT): Run {
  for (let i = 0; i < seconds / FIXED_DT; i++) run.step(FIXED_DT, input);
  return run;
}

/** Puts a wrecking hit on the nose. */
function wreck(run: Run): void {
  run.damage.hit(run.car.tuning, { x: 0, z: 2, nx: 0, nz: -1 }, 60);
}

describe('damage from the rail', () => {
  it('grows faster than the speed into it, from a scratch to a wreck', () => {
    const wear = [2, 5, 10, 16].map((speed) => steps(against(Math.PI / 2, speed), 0.4).damage.wear);
    expect(wear[0]).toBeLessThan(0.06);
    expect(wear[1]).toBeGreaterThan(wear[0] * 2);
    expect(wear[2]).toBeGreaterThan(wear[1] * 2);
    expect(wear[3]).toBeGreaterThan(0.6);
    expect(steps(against(Math.PI / 2, 26), 0.4).wrecked).toBe(true);
  });

  it('counts one crash once, however its corners land', () => {
    const d = new Damage();
    const nose = { z: 2, nx: 0, nz: -1 };
    d.hit(t, { x: 0.8, ...nose }, 8);
    const once = d.wear;
    d.step(FIXED_DT);
    d.hit(t, { x: -0.8, ...nose }, 7.5);
    expect(d.wear).toBe(once);
    for (let i = 0; i < 60; i++) d.step(FIXED_DT);
    d.hit(t, { x: 0.8, ...nose }, 8);
    expect(d.wear).toBeCloseTo(once * 2, 5);
  });

  it('lands on the part of the car that was hit', () => {
    // Which way the car faces, and which way it is moving seen from inside it.
    const cases: [string, number, number, Area[]][] = [
      ['nose first', Math.PI / 2, 0, ['front', 'frontLeft', 'frontRight']],
      ['tail first', -Math.PI / 2, Math.PI, ['rear', 'rearLeft', 'rearRight']],
      ['left side on', 0, Math.PI / 2, ['left', 'frontLeft', 'rearLeft']],
      ['right side on', 0, -Math.PI / 2, ['right', 'frontRight', 'rearRight']],
    ];
    for (const [name, turn, heading, expected] of cases) {
      const run = steps(against(turn, 9, heading), 0.4);
      expect(run.damage.wear, name).toBeGreaterThan(0.05);
      expect(expected, name).toContain(run.damage.worst);
      const all = AREAS.reduce((n, a) => n + run.damage.areas[a], 0);
      const there = expected.reduce((n, a) => n + run.damage.areas[a], 0);
      expect(there / all, name).toBeGreaterThan(0.7);
    }
  });

  it('adds up while leaning on the rail round a hairpin', () => {
    for (const spec of CARS) {
      const bend = track.corners.find((c) => c.kind === 'hairpin')!;
      const outside = -Math.sign(track.at((bend.start + bend.end) / 2).curvature);
      const run = new Run(track, defaultTuning(spec.tuning), spec);
      run.placeAt(bend.start, outside * (track.railAt(bend.start, outside) - spec.chassis.halfWidth - 0.05));
      const c = run.car.state;
      c.vx = Math.sin(c.yaw) * 13;
      c.vz = Math.cos(c.yaw) * 13;
      c.wheelSpeed = 13 / spec.chassis.wheelRadius;
      c.gear = 2;
      let half = 0;
      let hardest = 0;
      while (run.s < bend.end && run.time < 10) {
        const e = Math.atan2(track.at(run.s + 6).tx, track.at(run.s + 6).tz) - c.yaw;
        run.step(FIXED_DT, { ...NO_INPUT, throttle: 1, steer: Math.atan2(Math.sin(e), Math.cos(e)) });
        for (const h of run.events.splice(0)) if (h.kind === 'hit') hardest = Math.max(hardest, h.impact);
        if (run.s < (bend.start + bend.end) / 2) half = run.damage.wear;
      }
      expect(hardest).toBeLessThan(3);
      expect(run.damage.wear).toBeGreaterThan(0.12);
      expect(run.damage.wear).toBeGreaterThan(half);
    }
  });

  it('never comes from normal driving', () => {
    for (const spec of CARS) {
      const run = new Run(track, defaultTuning(spec.tuning), spec);
      const pilot = new Autopilot({ ...spec.pilot, driftFrom: 99 });
      pilot.pace = 0.85;
      while (!run.over && run.time < 200) run.step(FIXED_DT, pilot.read(run, FIXED_DT));
      expect(run.finished).toBe(true);
      expect(run.damage.wear).toBe(0);
      expect(run.damage.dents).toHaveLength(0);
    }
  });

  it('is the same at any frame rate', () => {
    const result = (fps: number): Damage => {
      const run = thrown(150, 0.7, 18);
      for (let i = 0; i < 2 * fps; i++) run.advance(1 / fps, () => ({ ...NO_INPUT, throttle: 0.6 }));
      return run.damage;
    };
    const [slow, usual, fast] = [30, 60, 240].map(result);
    expect(usual.wear).toBeGreaterThan(0.1);
    for (const d of [slow, fast]) {
      expect(d.wear).toBeCloseTo(usual.wear, 2);
      expect(d.worst).toBe(usual.worst);
    }
  });

  it('can be turned off, or up', () => {
    const wear = (damage: number): number => steps(against(Math.PI / 2, 9, 0, { damage }), 0.4).damage.wear;
    expect(wear(0)).toBe(0);
    expect(wear(2)).toBeGreaterThan(wear(1) * 1.4);
    const run = steps(against(Math.PI / 2, 9), 0.4);
    run.car.tuning.damage = 0;
    run.step(FIXED_DT, NO_INPUT);
    expect(run.damage.wear).toBe(0);
    expect(run.car.faults).toEqual({ power: 1, gripFront: 1, gripRear: 1, pull: 0 });
  });
});

describe('a damaged car', () => {
  /** Speed and heading after a few seconds flat out on a straight. */
  const sprint = (bruise: (d: Damage) => void): { speed: number; turned: number } => {
    const run = new Run(track, defaultTuning());
    bruise(run.damage);
    const { car } = run;
    car.reset(0, 0, 0);
    for (let i = 0; i < 4 / FIXED_DT; i++) car.step(FIXED_DT, { ...NO_INPUT, throttle: 1 });
    return { speed: car.out.speed, turned: car.state.yaw };
  };
  const blow = (x: number, z: number, speed: number) => (d: Damage) =>
    d.hit(t, { x, z, nx: -Math.sign(x) * (z ? 0.5 : 1), nz: -Math.sign(z) }, speed);

  it('loses power from the front, and pulls towards a bent wheel', () => {
    const sound = sprint(() => {});
    const nose = sprint(blow(0, 2, 11));
    const left = sprint(blow(0.8, 1.9, 11));
    const right = sprint(blow(-0.8, 1.9, 11));
    expect(Math.abs(sound.turned)).toBeLessThan(0.01);
    expect(nose.speed).toBeLessThan(sound.speed * 0.96);
    expect(nose.speed).toBeGreaterThan(sound.speed * 0.6);
    expect(left.turned).toBeGreaterThan(0.05);
    expect(right.turned).toBeLessThan(-0.05);
    expect(sprint(blow(0, -2, 11)).speed).toBeGreaterThan(nose.speed);
  });

  it('can still be driven to the bottom when badly hurt', () => {
    for (const x of [0.8, -0.8]) {
      const run = new Run(track, defaultTuning());
      run.damage.hit(t, { x, z: 1.9, nx: -Math.sign(x) * 0.5, nz: -1 }, 14);
      expect(run.damage.wear).toBeGreaterThan(0.5);
      const pilot = new Autopilot({ ...COUPE.pilot, driftFrom: 99 });
      pilot.pace = 0.85;
      while (!run.over && run.time < 200) run.step(FIXED_DT, pilot.read(run, FIXED_DT));
      expect(run.finished).toBe(true);
    }
  });

  it('breaks down at full damage, rolls to a stop, and is mended by a restart', () => {
    const run = thrown(150, 0, 14);
    wreck(run);
    const kinds: string[] = [];
    let rolled = 0;
    for (let i = 0; i < 8 / FIXED_DT && !kinds.includes('wrecked'); i++) {
      run.step(FIXED_DT, { ...NO_INPUT, throttle: 1 });
      kinds.push(...run.events.splice(0).map((e) => e.kind));
      rolled += FIXED_DT;
    }
    expect(kinds).toEqual(['breakdown', 'wrecked']);
    expect(rolled).toBeGreaterThan(1);
    expect(run.over).toBe(true);
    expect(run.car.out.speed).toBeLessThan(2);
    const { time } = run;
    steps(run, 0.5, { ...NO_INPUT, throttle: 1 });
    expect(run.time).toBe(time);
    run.restart();
    expect(run.over).toBe(false);
    expect(run.damage.wear).toBe(0);
    expect(run.car.faults.power).toBe(1);
    steps(run, 2, { ...NO_INPUT, throttle: 1 });
    expect(run.car.out.speed).toBeGreaterThan(8);
  });

  it('is not mended, or let off, by going back on the road', () => {
    const run = new Run(track, defaultTuning(), COUPE, { police: { spec: PATROL, count: 3 } });
    const cop = run.police!.patrols[0];
    run.started = true;
    run.placeAt(cop.s + 12);
    cop.chase();
    run.police!.state = 'chase';
    run.police!.bust = 0.5;
    run.damage.hit(t, { x: 0.8, z: 1.9, nx: -0.5, nz: -1 }, 9);
    const { wear } = run.damage;
    const before = { ...run.damage.areas };
    run.recover();
    expect(run.damage.wear).toBe(wear);
    expect(run.damage.areas).toEqual(before);
    expect(run.police!.state).toBe('chase');
    expect(run.police!.bust).toBe(0.5);
    expect(run.car.faults.power).toBeLessThan(1);
  });
});

describe('everyone else', () => {
  const both = (): Run => new Run(track, defaultTuning(), COUPE, { rival: COUPE, police: { spec: PATROL, count: 3 } });

  it('gets hurt by the same hits, both ways', () => {
    const run = both();
    run.started = true;
    run.placeAt(150);
    const rival = run.rival!;
    rival.placeAt(156);
    const c = run.car.state;
    c.vx = Math.sin(c.yaw) * 14;
    c.vz = Math.cos(c.yaw) * 14;
    steps(run, 0.6);
    expect(run.damage.areas.front).toBeGreaterThan(0.05);
    expect(rival.damage.areas.rear).toBeGreaterThan(0.05);
    run.restart();
    expect(rival.damage.wear).toBe(0);
  });

  it('cannot wreck the player by contact alone', () => {
    const run = both();
    for (let i = 0; i < 40; i++) {
      run.struck(t, run.car.state.x, run.car.state.z - 2, 0, 1, 15, 0.85);
      for (let k = 0; k < 60; k++) run.damage.step(FIXED_DT);
    }
    expect(run.damage.wear).toBeCloseTo(0.85, 5);
    run.placeAt(150);
    run.rival!.placeAt(144);
    for (let i = 0; i < 30; i++) {
      const r = run.rival!.car.state;
      run.placeAt(150);
      run.rival!.placeAt(145.6);
      r.vx = Math.sin(r.yaw) * 25;
      r.vz = Math.cos(r.yaw) * 25;
      run.started = true;
      steps(run, 0.35);
    }
    expect(run.damage.wrecked).toBe(false);
  });

  it('a patrol car hit hard enough is out of the chase', () => {
    const run = both();
    const cop = run.police!.patrols[0];
    run.started = true;
    run.placeAt(cop.s + 20);
    cop.chase();
    run.police!.state = 'chase';
    cop.damage.hit(t, { x: 0, z: 2, nx: 0, nz: -1 }, 60);
    const e = run.police!.update(FIXED_DT, run);
    expect(e).toEqual({ kind: 'knockout', last: true });
    expect(run.police!.state).toBe('quiet');
    expect(cop.state).toBe('knocked out');
    run.restart();
    expect(cop.state).toBe('parked');
    expect(cop.damage.wear).toBe(0);
  });
});
