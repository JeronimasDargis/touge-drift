import type { Car, CarInput } from './car';
import type { Track } from './track';

const DEG = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Sideways pull used to drive round a bend without sliding, m/s². */
const IN_BEND_GRIP = 8.5;

/** Everything a driver can see: one car and where it is on the pass. */
export interface DriverView {
  car: Car;
  track: Track;
  s: number;
  offset: number;
  started: boolean;
}

export type Gains = Record<
  | 'hairpinGrip' | 'sweeperGrip' | 'braking' | 'look' | 'entryLead' | 'exitLead' | 'driftFrom' | 'pullHairpin'
  | 'pullSweeper' | 'wide' | 'angleBase' | 'angleBend' | 'hold' | 'damp' | 'path' | 'liftOver' | 'steer' | 'settle',
  number
>;

/** Found by searching for clean, high-scoring runs with the default tuning. */
export const GAINS: Gains = {
  hairpinGrip: 2.44,
  sweeperGrip: 12.2,
  braking: 12,
  look: 0.411,
  entryLead: 0.305,
  exitLead: 0.0344,
  driftFrom: 0.0187,
  pullHairpin: 0.247,
  pullSweeper: 0.166,
  wide: 2.68,
  angleBase: 9.33,
  angleBend: 489,
  hold: 1.83,
  damp: 0.216,
  path: 5.94,
  liftOver: 2.06,
  steer: 2.69,
  settle: 0.0669,
};

/**
 * A scripted driver that uses the same controls as a player. It drifts the
 * tighter bends and grips through the rest. Used by the tests and by ?demo.
 */
export class Autopilot {
  readonly gains: Gains;
  /** How hard to press on: scales every corner and straight-line speed. */
  pace = 1;
  /** Hard top speed, for keeping off the car in front, m/s. */
  cap = Infinity;
  /** Line to aim for, m left of the usual one. */
  line = 0;
  private pull = 0;
  private sliding = 0;
  private reversing = 0;
  private stuck = 0;

  /** Gains that differ from the standard set, for another car or manner. */
  constructor(gains: Partial<Gains> = {}) {
    this.gains = { ...GAINS, ...gains };
  }

  get drifting(): boolean {
    return this.sliding !== 0;
  }

  reset(): void {
    this.pull = 0;
    this.sliding = 0;
    this.reversing = 0;
    this.stuck = 0;
  }

  read(run: DriverView, dt: number): CarInput {
    const { car, track, s } = run;
    const o = car.out;
    const c = car.state;
    const v = o.speed;

    const g = this.gains;
    // Brake for the tightest thing in stopping range.
    let limit = 34;
    let inBend = this.sliding === 0;
    for (let d = 0; d < 75; d += 3) {
      const k = Math.abs(track.at(s + d).curvature);
      let grip = k > 0.035 ? g.hairpinGrip : g.sweeperGrip;
      // Entry speeds leave room for the slide. Already in the bend without one,
      // there is grip to spare, so get going again.
      inBend &&= k > 0.02;
      if (inBend) grip = Math.max(grip, IN_BEND_GRIP);
      const corner = Math.sqrt(grip / Math.max(k, 1e-4));
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * g.braking * Math.max(0, d - 5)));
    }
    limit = Math.min(limit * this.pace, this.cap);
    const over = v - limit;

    // Aim a little inside on bends.
    const aim = track.at(s + 5 + v * g.look);
    const inside = clamp(aim.curvature * 42, -1.7, 1.7) + this.line;
    const ax = aim.x + aim.tz * inside - c.x;
    const az = aim.z - aim.tx * inside - c.z;
    const going = v > 2 ? Math.atan2(c.vx, c.vz) : c.yaw;
    const pathError = wrap(Math.atan2(ax, az) - going);
    const drift = -o.drift;

    const near = track.at(s + 3 + v * g.entryLead).curvature;
    if (this.sliding === 0 && Math.abs(near) > g.driftFrom && v > 9 && Math.abs(drift) < 14 * DEG) {
      this.sliding = Math.sign(near);
      this.pull = Math.abs(near) > 0.035 ? g.pullHairpin : g.pullSweeper;
    }
    if (this.sliding !== 0 && track.at(s + 2 + v * g.exitLead).curvature * this.sliding < g.driftFrom * 0.5) {
      this.sliding = 0;
    }
    if (v < 5) this.sliding = 0;

    let steer: number;
    let throttle: number;
    let brake = 0;
    if (this.sliding !== 0) {
      // Hold an angle that suits the bend, with more of it when running wide.
      const wide = clamp((this.line - run.offset) * this.sliding * g.wide, -10, 12);
      const angle = clamp(g.angleBase + Math.abs(near) * g.angleBend, 15, 45) + wide;
      const want = angle * DEG * this.sliding;
      const opening = c.yawRate - o.accelLat / Math.max(v, 6);
      steer = clamp((want - drift) * g.hold - opening * g.damp + pathError * g.path, -1, 1);
      if (this.pull > 0) steer = this.sliding;
      throttle = over > g.liftOver ? 0.4 : 1;
      // Somebody is in the way, so ease the slide off without locking it up.
      if (v > this.cap + 1.5) throttle = 0;
    } else {
      steer = clamp(pathError * g.steer - c.yawRate * g.settle - drift * 0.4, -1, 1);
      throttle = over < 0 ? (Math.abs(drift) > 8 * DEG ? 0.55 : 1) : 0;
      if (over > 1) brake = clamp(over / 4, 0.2, 1);
      // Gathering up a spin: power would only keep it going round.
      if (Math.abs(drift) > 35 * DEG && v < 14) {
        throttle = Math.min(throttle, 0.2);
        brake = Math.max(brake, 0.35);
      }
    }

    // Back out if the nose ends up against the rail.
    this.stuck = v < 1.2 && run.started ? this.stuck + dt : 0;
    if (this.stuck > 1) this.reversing = 1.3;
    this.reversing = Math.max(0, this.reversing - dt);
    if (this.reversing > 0) {
      const p = track.at(s);
      const error = wrap(Math.atan2(p.tx, p.tz) - c.yaw);
      return { steer: clamp(-error * 3, -1, 1), throttle: 0, brake: 1, handbrake: false };
    }

    const handbrake = this.pull > 0;
    this.pull = Math.max(0, this.pull - dt);
    return { steer, throttle: handbrake ? 0 : throttle, brake: handbrake ? 0 : brake, handbrake };
  }
}
