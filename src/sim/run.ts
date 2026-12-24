import { COUPE } from '../cars/coupe';
import type { CarSpec } from '../cars/spec';
import { Car, NO_INPUT, type CarInput, type Slope } from './car';
import { collideWithRails } from './rails';
import { DriftScore, type ScoreEvent } from './score';
import { FixedStepper } from './stepper';
import { RAIL_OFFSET, type Track } from './track';
import type { Tuning } from './tuning';

/** A hit harder than this, m/s into the rail, loses the drift under way. */
const HARD_HIT = 2.2;

export type RunEvent = ScoreEvent | { kind: 'hit'; impact: number } | { kind: 'finish' };

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** One trip down the pass: car, road, rails, clock and score. No drawing. */
export class Run {
  readonly car: Car;
  readonly track: Track;
  readonly stepper = new FixedStepper();
  readonly score = new DriftScore();
  s = 0;
  offset = 0;
  time = 0;
  started = false;
  finished = false;
  touchingRail = false;
  contactX = 0;
  contactZ = 0;
  readonly events: RunEvent[] = [];
  private slope: Slope = { x: 0, z: 0 };
  private before: Pose = { x: 0, y: 0, z: 0, yaw: 0 };

  constructor(track: Track, tuning: Tuning, spec: CarSpec = COUPE) {
    this.track = track;
    this.car = new Car(tuning, undefined, spec.chassis);
    this.restart();
  }

  /** Back to the top with a clean slate. */
  restart(): void {
    this.score.reset();
    this.time = 0;
    this.started = false;
    this.finished = false;
    this.events.length = 0;
    this.placeAt(this.track.startS);
  }

  /** Back on the centre line, pointing down the pass. The clock keeps going. */
  recover(): void {
    this.score.lose('rail');
    this.placeAt(Math.min(Math.max(this.s, this.track.startS), this.track.length - 12));
  }

  private placeAt(s: number): void {
    const p = this.track.at(s);
    this.car.reset(p.x, p.z, Math.atan2(p.tx, p.tz));
    this.s = s;
    this.offset = 0;
    this.touchingRail = false;
    this.before = this.pose();
  }

  advance(frameTime: number, read: () => CarInput): void {
    this.stepper.advance(frameTime, (dt) => this.step(dt, read()));
  }

  step(dt: number, input: CarInput): void {
    this.before = this.pose();
    if (!this.started && (input.throttle > 0.05 || input.brake > 0.05)) this.started = true;
    const held = !this.started ? { ...NO_INPUT, brake: 0, handbrake: true } : null;
    const over = this.finished ? { ...NO_INPUT, steer: input.steer, brake: this.car.out.forward > 1 ? 0.7 : 0, handbrake: this.car.out.forward <= 1 } : null;

    this.car.step(dt, held ?? over ?? input, this.track.slopeAt(this.s, this.slope));
    const wasTouching = this.touchingRail;
    const contact = collideWithRails(this.car, this.track, this.s, dt);
    this.touchingRail = contact.touching;
    if (contact.touching) {
      this.contactX = contact.x;
      this.contactZ = contact.z;
      if (contact.impact > 0.8 && !wasTouching) this.events.push({ kind: 'hit', impact: contact.impact });
      if (contact.impact > HARD_HIT) this.push(this.score.lose('rail'));
    }

    const c = this.car.state;
    const at = this.track.locate(c.x, c.z, this.s);
    this.s = at.s;
    this.offset = at.offset;
    // Nothing should ever get here, but a broken state must not end the game.
    if (!Number.isFinite(c.x + c.z + c.yaw + c.vx + c.vz) || Math.abs(this.offset) > RAIL_OFFSET + 3) {
      this.placeAt(Number.isFinite(this.s) ? this.s : this.track.startS);
    }

    if (this.finished) return;
    if (this.started) this.time += dt;
    this.push(this.score.step(dt, this.car.out.drift, this.car.out.speed));
    if (this.s >= this.track.finishS) {
      this.push(this.score.bank());
      this.finished = true;
      this.events.push({ kind: 'finish' });
    }
  }

  private push(event: ScoreEvent | null): void {
    if (event) this.events.push(event);
  }

  private pose(): Pose {
    const c = this.car.state;
    return { x: c.x, y: this.track.at(this.s).y, z: c.z, yaw: c.yaw };
  }

  /** Where to draw the car, blended between the last two steps. */
  drawPose(): Pose {
    const a = this.before;
    const b = this.pose();
    const t = this.stepper.alpha;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      yaw: a.yaw + (b.yaw - a.yaw) * t,
    };
  }
}
