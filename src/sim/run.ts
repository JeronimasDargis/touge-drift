import { COUPE } from '../cars/coupe';
import type { CarSpec } from '../cars/spec';
import { NO_INPUT, type CarInput } from './car';
import { collideCars } from './contact';
import { GRID, Rival } from './rival';
import { DriftScore, type ScoreEvent } from './score';
import { FixedStepper } from './stepper';
import type { Track } from './track';
import type { Tuning } from './tuning';
import { Vehicle, type Pose } from './vehicle';

/** A hit harder than this, m/s into the rail, loses the drift under way. */
const HARD_HIT = 2.2;

export type RunEvent =
  | ScoreEvent
  | { kind: 'hit'; impact: number }
  | { kind: 'bump'; impact: number; x: number; z: number }
  | { kind: 'finish' };

export interface RunOptions {
  /** The car the rival drives. Leave out to run alone. */
  rival?: CarSpec;
}

/** One trip down the pass: the player's car, everyone else, clock and score. */
export class Run extends Vehicle {
  readonly stepper = new FixedStepper();
  readonly score = new DriftScore();
  readonly rival: Rival | null;
  /** Every car except the player's. */
  readonly others: Vehicle[] = [];
  time = 0;
  finished = false;
  readonly events: RunEvent[] = [];
  private bumpQuiet = 0;

  constructor(track: Track, tuning: Tuning, spec: CarSpec = COUPE, options: RunOptions = {}) {
    super(track, tuning, spec);
    this.rival = options.rival ? new Rival(track, options.rival) : null;
    if (this.rival) this.others.push(this.rival);
    this.restart();
  }

  /** Back to the top with a clean slate. */
  restart(): void {
    this.score.reset();
    this.time = 0;
    this.started = false;
    this.finished = false;
    this.events.length = 0;
    this.placeAt(this.track.startS, this.rival ? -GRID : 0);
    this.rival?.restart();
  }

  /** Back on the road, pointing down the pass. The clock keeps going. */
  recover(): void {
    this.score.lose('rail');
    const s = Math.min(Math.max(this.s, this.track.startS), this.track.length - 12);
    // The centre line, unless somebody is standing on it.
    const room = (offset: number): number =>
      Math.min(3, ...this.others.map((o) => Math.hypot((o.s - s) / 2.4, o.offset - offset)));
    this.placeAt(s, [0, 2.6, -2.6].reduce((best, o) => (room(o) > room(best) + 0.2 ? o : best)));
  }

  advance(frameTime: number, read: () => CarInput): void {
    this.stepper.advance(frameTime, (dt) => this.step(dt, read()));
  }

  step(dt: number, input: CarInput): void {
    if (!this.started && (input.throttle > 0.05 || input.brake > 0.05)) this.started = true;
    const forward = this.car.out.forward;
    if (!this.started) input = { ...NO_INPUT, handbrake: true };
    else if (this.finished) {
      input = { ...NO_INPUT, steer: input.steer, brake: forward > 1 ? 0.7 : 0, handbrake: forward <= 1 };
    }
    const rivalInput = this.rival?.think(dt, this, this.others, this.car.tuning);

    this.drive(dt, input);
    if (this.rival && rivalInput) this.rival.drive(dt, rivalInput);

    this.collide(dt);

    for (const o of this.others) o.settle(dt);
    const wasTouching = this.touchingRail;
    const contact = this.settle(dt);
    if (contact.touching) {
      if (contact.impact > 0.8 && !wasTouching) this.events.push({ kind: 'hit', impact: contact.impact });
      if (contact.impact > HARD_HIT) this.push(this.score.lose('rail'));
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

  private collide(dt: number): void {
    this.bumpQuiet = Math.max(0, this.bumpQuiet - dt);
    const { others } = this;
    for (let i = 0; i < others.length; i++) {
      const hit = collideCars(this.car, others[i].car);
      if (hit && hit.impact > 0.5 && this.bumpQuiet === 0) {
        this.bumpQuiet = 0.25;
        this.events.push({ kind: 'bump', ...hit });
      }
      for (let k = i + 1; k < others.length; k++) collideCars(others[i].car, others[k].car);
    }
  }

  private push(event: ScoreEvent | null): void {
    if (event) this.events.push(event);
  }

  /** Where to draw the player's car, blended between the last two steps. */
  drawPose(): Pose {
    return this.poseAt(this.stepper.alpha);
  }
}
