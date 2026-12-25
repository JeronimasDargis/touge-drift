import { COUPE } from '../cars/coupe';
import type { CarSpec } from '../cars/spec';
import { NO_INPUT, type CarInput } from './car';
import { collideCars, type CarContact } from './contact';
import { City } from './city';
import { RoadPolice, type Police, type PoliceEvent } from './police';
import { GRID, RoadRival, type Rival } from './rival';
import { Trail } from './route';
import { DriftScore, type ScoreEvent } from './score';
import { FixedStepper } from './stepper';
import { StreetPolice } from './streetPolice';
import { StreetRival } from './streetRival';
import type { Track } from './track';
import type { Tuning } from './tuning';
import { Vehicle, type Pose } from './vehicle';

/** A hit harder than this, m/s into the rail, loses the drift under way. */
const HARD_HIT = 2.2;
/** Other cars alone can batter the player this far. The rest takes a rail. */
const CAR_LIMIT = 0.85;
/** Longest a wrecked car rolls before the run is called, s. */
const LAST_ROLL = 5;

export type RunEvent =
  | ScoreEvent
  | { kind: 'hit'; impact: number }
  | { kind: 'bump'; impact: number; x: number; z: number }
  | PoliceEvent
  /** The engine has died, and then the car has rolled to a stop. */
  | { kind: 'breakdown' }
  | { kind: 'wrecked' }
  | { kind: 'finish' };

export interface RunOptions {
  /** The car the rival drives. Leave out to run alone. */
  rival?: CarSpec;
  /** Patrol cars to post, and where their luck comes from. */
  police?: { spec: CarSpec; count: number; random?: () => number };
}

/** One trip out: the player's car, everyone else, clock and score. */
export class Run extends Vehicle {
  readonly stepper = new FixedStepper();
  readonly score = new DriftScore();
  readonly rival: Rival | null;
  readonly police: Police | null;
  /** Every car except the player's. */
  readonly others: Vehicle[] = [];
  /** Where the player has just been, for whoever follows them through the city. */
  readonly trail: Trail | null = null;
  time = 0;
  finished = false;
  busted = false;
  /** Broken down for good. */
  wrecked = false;
  readonly events: RunEvent[] = [];
  private bumpQuiet = 0;
  /** Time spent rolling with a dead engine, s, or -1. */
  private rolling = -1;

  constructor(place: Track | City, tuning: Tuning, spec: CarSpec = COUPE, options: RunOptions = {}) {
    super(place, place.start.line, tuning, spec);
    const { rival, police } = options;
    if (place instanceof City) {
      this.trail = new Trail();
      this.rival = rival ? new StreetRival(place, rival, police?.random) : null;
      this.police = police ? new StreetPolice(place, police.spec, police.count, police.random) : null;
    } else {
      this.rival = rival ? new RoadRival(place, rival) : null;
      this.police = police ? new RoadPolice(place, police.spec, police.count, police.random) : null;
    }
    if (this.rival) this.others.push(this.rival);
    if (this.police) this.others.push(...this.police.patrols);
    this.restart();
  }

  /** The run has ended, one way or the other. */
  get over(): boolean {
    return this.finished || this.busted || this.wrecked;
  }

  /** Back to the start with a clean slate and a repaired car. */
  restart(): void {
    this.damage.repair();
    this.wrecked = false;
    this.rolling = -1;
    this.score.reset();
    this.time = 0;
    this.started = false;
    this.finished = false;
    this.busted = false;
    this.events.length = 0;
    const { line, s } = this.place.start;
    this.line = line;
    this.placeAt(s, this.rival ? -GRID : 0);
    this.trail?.clear(this.car.state.x, this.y, this.car.state.z);
    this.rival?.restart();
    this.police?.restart();
  }

  /** Back on the road, pointing the way it goes. The clock keeps going, and nothing is mended. */
  recover(): void {
    this.score.lose('rail');
    const { line, s, offset, back } = this.place.recover(this, this.others);
    this.line = line;
    this.placeAt(s, offset, back);
  }

  advance(frameTime: number, read: () => CarInput): void {
    this.stepper.advance(frameTime, (dt) => this.step(dt, read()));
  }

  step(dt: number, input: CarInput): void {
    if (!this.started && (input.throttle > 0.05 || input.brake > 0.05)) this.started = true;
    const forward = this.car.out.forward;
    if (!this.started) input = { ...NO_INPUT, handbrake: true };
    else if (this.over) {
      input = { ...NO_INPUT, steer: input.steer, brake: forward > 1 ? (this.wrecked ? 0.25 : 0.7) : 0, handbrake: forward <= 1 };
    }
    const t = this.car.tuning;
    if (t.damage === 0) for (const v of [this, ...this.others]) if (v.damage.wear > 0) v.damage.repair();
    const rivalInput = this.rival?.think(dt, this, this.others, this.car.tuning);

    const patrols = this.police?.patrols ?? [];
    const orders = patrols.map((p) => p.think(dt, this, this.others, this.car.tuning));

    this.drive(dt, input);
    patrols.forEach((p, i) => p.drive(dt, orders[i]));
    if (this.rival && rivalInput) this.rival.drive(dt, rivalInput);

    this.collide(dt);

    for (const o of this.others) {
      o.damage.step(dt);
      o.scuff(t, o.settle(dt), t.damageOthers);
    }
    this.damage.step(dt);
    const wasTouching = this.touchingRail;
    const contact = this.settle(dt);
    this.trail?.note(this.car.state.x, this.y, this.car.state.z);
    if (contact.touching) {
      if (contact.impact > 0.8 && !wasTouching) this.events.push({ kind: 'hit', impact: contact.impact });
      if (contact.impact > HARD_HIT) this.push(this.score.lose('rail'));
      if (!this.over) this.scuff(t, contact);
    }

    if (this.rolling >= 0) {
      this.rolling += dt;
      if (this.car.out.speed < 0.5 || this.rolling > LAST_ROLL) {
        this.rolling = -1;
        this.events.push({ kind: 'wrecked' });
      }
    }
    if (this.over) return;
    if (this.damage.wrecked) {
      this.push(this.score.lose('wrecked'));
      this.police?.stop();
      this.wrecked = true;
      this.rolling = 0;
      this.events.push({ kind: 'breakdown' });
      return;
    }
    if (this.started) this.time += dt;
    this.push(this.score.step(dt, this.car.out.drift, this.car.out.speed));
    const news = this.police?.update(dt, this);
    if (news) this.events.push(news);
    if (news?.kind === 'busted') {
      this.push(this.score.lose('busted'));
      this.busted = true;
    } else if (this.place.finished(this)) {
      this.push(this.score.bank());
      this.police?.end();
      this.finished = true;
      this.events.push({ kind: 'finish' });
    }
  }

  private collide(dt: number): void {
    this.bumpQuiet = Math.max(0, this.bumpQuiet - dt);
    const { others } = this;
    const t = this.car.tuning;
    // The lighter car comes off worse.
    const share = (v: Vehicle, w: Vehicle): number => (2 * w.car.tuning.mass) / (v.car.tuning.mass + w.car.tuning.mass);
    const crash = (v: Vehicle, w: Vehicle, h: CarContact, scale: number, limit: number): void => {
      if (v !== this || !this.over) v.struck(t, h.x, h.z, -h.nx, -h.nz, h.impact * share(v, w) * scale, limit);
      w.struck(t, h.x, h.z, h.nx, h.nz, h.impact * share(w, v) * scale);
    };
    for (let i = 0; i < others.length; i++) {
      const hit = collideCars(this.car, others[i].car);
      if (hit) crash(this, others[i], hit, 1, CAR_LIMIT);
      if (hit && hit.impact > 0.5 && this.bumpQuiet === 0) {
        this.bumpQuiet = 0.25;
        this.events.push({ kind: 'bump', ...hit });
      }
      for (let k = i + 1; k < others.length; k++) {
        const knock = collideCars(others[i].car, others[k].car);
        if (knock) crash(others[i], others[k], knock, 0.7, 1);
      }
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
