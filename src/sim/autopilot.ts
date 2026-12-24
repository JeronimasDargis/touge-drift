import type { Car, CarInput } from './car';
import type { Track } from './track';

const DEG = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Everything a driver can see: one car and where it is on the pass. */
export interface DriverView {
  car: Car;
  track: Track;
  s: number;
  offset: number;
  started: boolean;
}

/** Found by searching for clean, high-scoring runs with the default tuning. */
export const GAINS = {
  hairpinGrip: 3.34,
  sweeperGrip: 12.2,
  braking: 10.4,
  look: 0.385,
  entryLead: 0.337,
  exitLead: 0.0542,
  driftFrom: 0.0176,
  pullHairpin: 0.175,
  pullSweeper: 0.227,
  wide: 2.69,
  angleBase: 8.96,
  angleBend: 619,
  hold: 2.24,
  damp: 0.262,
  path: 5.41,
  liftOver: 2.26,
  steer: 2.79,
  settle: 0.126,
};

/**
 * A scripted driver that uses the same controls as a player. It drifts the
 * tighter bends and grips through the rest. Used by the tests and by ?demo.
 */
export class Autopilot {
  readonly gains: typeof GAINS;
  private pull = 0;
  private sliding = 0;
  private reversing = 0;
  private stuck = 0;

  constructor(gains: typeof GAINS = GAINS) {
    this.gains = gains;
  }

  read(run: DriverView, dt: number): CarInput {
    const { car, track, s } = run;
    const o = car.out;
    const c = car.state;
    const v = o.speed;

    const g = this.gains;
    // Brake for the tightest thing in stopping range.
    let limit = 34;
    for (let d = 0; d < 75; d += 3) {
      const k = Math.abs(track.at(s + d).curvature);
      const corner = Math.sqrt((k > 0.035 ? g.hairpinGrip : g.sweeperGrip) / Math.max(k, 1e-4));
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * g.braking * Math.max(0, d - 5)));
    }
    const over = v - limit;

    // Aim a little inside on bends.
    const aim = track.at(s + 5 + v * g.look);
    const inside = clamp(aim.curvature * 42, -1.7, 1.7);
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
      const wide = clamp(-run.offset * this.sliding * g.wide, -10, 12);
      const angle = clamp(g.angleBase + Math.abs(near) * g.angleBend, 15, 45) + wide;
      const want = angle * DEG * this.sliding;
      const opening = c.yawRate - o.accelLat / Math.max(v, 6);
      steer = clamp((want - drift) * g.hold - opening * g.damp + pathError * g.path, -1, 1);
      if (this.pull > 0) steer = this.sliding;
      throttle = over > g.liftOver ? 0.4 : 1;
    } else {
      steer = clamp(pathError * g.steer - c.yawRate * g.settle - drift * 0.4, -1, 1);
      throttle = over < 0 ? (Math.abs(drift) > 8 * DEG ? 0.55 : 1) : 0;
      if (over > 1) brake = clamp(over / 4, 0.2, 1);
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
