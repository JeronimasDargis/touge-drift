import type { CarSpec } from '../cars/spec';
import { Autopilot, type Gains } from './autopilot';
import { NO_INPUT, type CarInput } from './car';
import type { Line, Place } from './place';
import type { Run } from './run';
import { giveWay } from './traffic';
import type { Track } from './track';
import { defaultTuning, type Tuning } from './tuning';
import { Vehicle } from './vehicle';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Side of the start line each car lines up on. */
export const GRID = 1.9;

/** The other driver. Same physics and controls as the player, on stock tuning. */
export abstract class Rival extends Vehicle {
  readonly spec: CarSpec;
  readonly pilot: Autopilot;
  /** Metres ahead of the player, negative behind. */
  gap = 0;
  finished = false;
  protected readonly torque: number;

  constructor(place: Place, line: Line, spec: CarSpec, gains: Partial<Gains> | undefined) {
    super(place, line, defaultTuning(spec.tuning), spec);
    this.spec = spec;
    this.torque = this.car.tuning.engineTorque;
    this.pilot = new Autopilot(gains);
  }

  abstract restart(): void;
  abstract think(dt: number, player: Run, others: readonly Vehicle[], tuning: Tuning): CarInput;
}

/**
 * The rival on a pass. It stays in touch only by how hard it drives: braking
 * earlier or later, lifting on the straights, and waiting if the player is far
 * behind.
 */
export class RoadRival extends Rival {
  private readonly track: Track;
  private leading = true;
  private playerPace = 0;
  private crawling = 0;
  private lost = 0;

  constructor(track: Track, spec: CarSpec) {
    super(track, track, spec, track.pilot(spec));
    this.track = track;
  }

  restart(): void {
    this.damage.repair();
    this.placeAt(this.track.startS + 6, GRID);
    this.pilot.reset();
    this.gap = 6;
    this.started = false;
    this.finished = false;
    this.leading = true;
    this.playerPace = 0;
    this.crawling = 0;
    this.lost = 0;
  }

  think(dt: number, player: Vehicle, others: readonly Vehicle[], tuning: Tuning): CarInput {
    const { car, pilot } = this;
    const want = tuning.rivalGap;
    const speed = player.car.out.speed;
    this.gap = this.s - player.s;
    if (this.s >= this.track.finishS) this.finished = true;
    if (!player.started) return { ...NO_INPUT, handbrake: true };
    this.started = true;
    if (this.finished || this.damage.wrecked) return { ...NO_INPUT, brake: car.out.forward > 1 ? (this.finished ? 0.7 : 0.25) : 0, handbrake: car.out.forward <= 1 };

    // Who leads changes hands only once a pass is clearly done.
    if (this.gap > 4) this.leading = true;
    else if (this.gap < -4) this.leading = false;
    this.playerPace += (speed - this.playerPace) * (1 - Math.exp(-dt * 1.2));
    this.crawling = speed < 6 ? this.crawling + dt : 0;
    const passing = !this.leading && this.crawling > 1.2;

    // Positive when the rival should ease off, negative when it should push.
    const error = this.gap - (this.leading || passing ? want : -want);
    // Corners are always driven properly. Time is given away on the straights,
    // and made up by braking a little later.
    pilot.pace = clamp(1 - error * 0.004, 1, 1.04);
    let cap = Infinity;
    const bend = Math.abs(this.track.at(this.s + 4 + car.out.speed * 0.5).curvature);
    const straight = bend < 0.009;
    if (this.leading && !pilot.drifting && (straight ? error > 0 : error > 40)) cap = Math.max(5, this.playerPace + 4 - error * 0.5);
    // A little more boost helps it back from a long way behind. Never more grip.
    car.tuning.engineTorque = this.torque * (1 + clamp(-error / 60, 0, 1) * tuning.rivalBoost);
    // Close enough to matter, or far enough ahead to pull up and wait.
    const waiting = this.gap > want + 45 && speed < 9;

    const road = giveWay(this, passing ? others : [player, ...others]);
    pilot.cap = Math.min(cap, road.cap);
    let line = road.line;
    if (Math.abs(this.gap) < 5.5) {
      const side = this.offset - player.offset || 1;
      line = Math.sign(side) * (bend < 0.02 ? 1.5 : 0.6);
    } else if (passing) line = player.offset > 0 ? -2.4 : 2.4;
    pilot.line += (line - pilot.line) * (1 - Math.exp(-dt * 2.5));

    if (waiting) {
      pilot.reset();
      return { ...NO_INPUT, brake: car.out.forward > 0.5 ? 0.5 : 0, handbrake: car.out.forward <= 0.5 };
    }
    // A car wedged somewhere the player cannot see is put back on the road.
    this.lost = car.out.speed < 1.5 ? this.lost + dt : 0;
    if (this.lost > 7 && Math.abs(this.gap) > 70) {
      this.placeAt(this.s);
      this.lost = 0;
    }
    return pilot.read(this, dt);
  }
}
