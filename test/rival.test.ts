import { describe, expect, it } from 'vitest';
import { HOSHIGURE } from '../src/maps/hoshigure';
import { CARS } from '../src/cars';
import { Autopilot } from '../src/sim/autopilot';
import { Car, NO_INPUT, newCarState, type CarInput } from '../src/sim/car';
import { collideCars } from '../src/sim/contact';
import { Run } from '../src/sim/run';
import { FIXED_DT } from '../src/sim/stepper';
import { Track } from '../src/sim/track';
import { defaultTuning } from '../src/sim/tuning';

const DEG = Math.PI / 180;
const track = new Track(HOSHIGURE);

function pair(gapX: number, gapZ: number, yaw: number, speedA: number, speedB: number): [Car, Car] {
  const make = (x: number, z: number, turn: number, v: number): Car => {
    const car = new Car(defaultTuning(), {
      ...newCarState(x, z, turn),
      vx: Math.sin(turn) * v,
      vz: Math.cos(turn) * v,
      wheelSpeed: v / 0.3,
      gear: 2,
    });
    car.readMotion();
    return car;
  };
  return [make(0, 0, 0, speedA), make(gapX, gapZ, yaw, speedB)];
}

const energy = (c: Car): number =>
  0.5 * c.tuning.mass * (c.state.vx ** 2 + c.state.vz ** 2) + 0.5 * c.tuning.yawInertia * c.state.yawRate ** 2;

describe('cars touching', () => {
  it('never gain energy, and share the momentum', () => {
    for (const [x, z, yaw, va, vb] of [
      [0, 3.9, 0, 30, 10],
      [1.3, 1, 0.5, 20, 20],
      [0.4, 2.7, Math.PI / 2, 25, 0],
      [0, 3.9, Math.PI, 25, 25],
      [-1.2, -2, -1, 15, 28],
    ]) {
      const [a, b] = pair(x, z, yaw, va, vb);
      const before = energy(a) + energy(b);
      const px = a.state.vx + b.state.vx;
      const pz = a.state.vz + b.state.vz;
      expect(collideCars(a, b)).not.toBeNull();
      expect(energy(a) + energy(b)).toBeLessThanOrEqual(before + 1);
      expect(a.state.vx + b.state.vx).toBeCloseTo(px, 6);
      expect(a.state.vz + b.state.vz).toBeCloseTo(pz, 6);
    }
  });

  it('come apart from any overlap without being flung', () => {
    for (const yaw of [0, 0.7, Math.PI / 2, 2.5, Math.PI]) {
      for (const [x, z] of [[0, 0], [0.3, 0.2], [0.9, -1.5], [-1.2, 1]]) {
        const [a, b] = pair(x, z, yaw, 0, 0);
        for (let i = 0; i < 360; i++) {
          a.step(FIXED_DT, NO_INPUT);
          b.step(FIXED_DT, NO_INPUT);
          collideCars(a, b);
          expect(a.out.speed + b.out.speed).toBeLessThan(1);
        }
        expect(collideCars(a, b)).toBeNull();
      }
    }
  });

  it('unsettle a car with a nudge but let it drive on', () => {
    const [a, b] = pair(1.0, 3.6, 0, 22, 18);
    const coast: CarInput = { ...NO_INPUT, throttle: 0.4 };
    let worst = 0;
    let touched = false;
    for (let i = 0; i < 360; i++) {
      a.step(FIXED_DT, coast);
      b.step(FIXED_DT, coast);
      touched = collideCars(a, b) !== null || touched;
      worst = Math.max(worst, Math.abs(b.out.drift));
    }
    expect(touched).toBe(true);
    expect(worst).toBeGreaterThan(0.5 * DEG);
    expect(worst).toBeLessThan(50 * DEG);
    expect(b.out.forward).toBeGreaterThan(10);
  });

  it('stay on the road and finite when pinned against the rail', () => {
    const run = new Run(track, defaultTuning(), CARS[0], { rival: CARS[0] });
    const rival = run.rival!;
    run.placeAt(150, -4.8);
    rival.placeAt(151, -3);
    run.started = true;
    const p = track.at(150);
    rival.car.state.yaw = Math.atan2(-p.tz, p.tx);
    for (let i = 0; i < 1200; i++) {
      run.step(FIXED_DT, { ...NO_INPUT, throttle: 1 });
      expect(Number.isFinite(run.car.state.x + rival.car.state.x)).toBe(true);
      expect(Math.abs(run.offset)).toBeLessThan(track.rail);
      expect(run.car.out.speed).toBeLessThan(40);
    }
    expect(run.s).toBeGreaterThan(200);
  });
});

/** Runs the pass with a scripted player and reports on the rival. */
function together(mine: number, pace: number): { run: Run; near: number; tandem: number; jump: number; time: number } {
  const me = CARS[mine];
  const run = new Run(track, defaultTuning(me.tuning), me, { rival: CARS[CARS.length - 1 - mine] });
  const rival = run.rival!;
  const pilot = new Autopilot(me.pilot);
  pilot.pace = pace;
  let near = 0;
  let tandem = 0;
  let jump = 0;
  let time = 0;
  while (time < 200 && !(run.finished && rival.finished)) {
    const { x, z } = rival.car.state;
    run.step(FIXED_DT, pilot.read(run, FIXED_DT));
    time += FIXED_DT;
    jump = Math.max(jump, Math.hypot(rival.car.state.x - x, rival.car.state.z - z));
    if (run.finished) continue;
    if (Math.abs(rival.gap) < 35) near += FIXED_DT;
    const sideways = Math.abs(rival.car.out.drift) > 12 * DEG && rival.car.out.speed > 6;
    if (sideways && run.score.drifting && Math.abs(rival.gap) < 30) tandem += FIXED_DT;
  }
  return { run, near: near / run.time, tandem, jump, time };
}

describe('rival', () => {
  CARS.forEach((car, mine) => {
    for (const pace of [0.8, 1]) {
      it(`finishes near a player in the ${car.name} at ${pace} pace`, () => {
        const { run, near, tandem, jump } = together(mine, pace);
        expect(run.finished).toBe(true);
        expect(run.rival!.finished).toBe(true);
        expect(near).toBeGreaterThan(0.6);
        // Nothing but driving moves it: no step is longer than its speed allows.
        expect(jump).toBeLessThan(0.45);
        if (pace === 1) expect(tandem).toBeGreaterThan(3);
      });
    }
  });

  it('waits for a player who stops, without parking on them', () => {
    const run = new Run(track, defaultTuning(), CARS[0], { rival: CARS[0] });
    const pilot = new Autopilot();
    while (run.s < 300) run.step(FIXED_DT, pilot.read(run, FIXED_DT));
    for (let i = 0; i < 30 / FIXED_DT; i++) run.step(FIXED_DT, { ...NO_INPUT, brake: run.car.out.forward > 0.5 ? 1 : 0, handbrake: true });
    expect(Math.abs(run.rival!.gap)).toBeLessThan(110);
    expect(Math.abs(run.rival!.gap)).toBeGreaterThan(3);
  });

  it('starts level on the grid and holds until the player sets off', () => {
    const run = new Run(track, defaultTuning(), CARS[0], { rival: CARS[0] });
    for (let i = 0; i < 240; i++) run.step(FIXED_DT, NO_INPUT);
    expect(run.rival!.car.out.speed).toBeLessThan(0.3);
    expect(run.rival!.gap).toBeGreaterThan(3);
  });
});
