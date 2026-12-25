import type { CarSpec } from '../cars/spec';
import { Autopilot } from './autopilot';
import { NO_INPUT, type CarInput } from './car';
import type { Run } from './run';
import type { LayBy, Track } from './track';
import { LAY_BY_DEPTH } from './track';
import { giveWay } from './traffic';
import { defaultTuning, type Tuning } from './tuning';
import { Vehicle } from './vehicle';

/** Where a parked patrol car sits, in from the lay-by's rail. Fully off the road. */
const BAY = LAY_BY_DEPTH - 1.25;
/** How long a slide must last to be noticed, s. A twitch is not a drift. */
const NOTICE = 0.25;
/** A patrol car caught behind other traffic still sets off after this, s. */
const PATIENCE = 4;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** How long a parked car takes to reach the road, s. */
const MERGE = 0.45;

/** Being near the player means nothing until this long after setting off, s. */
const UP_TO_SPEED = 5;

export type PatrolState = 'parked' | 'chasing' | 'stood down' | 'knocked out';

/** One patrol car, on the same physics and controls as everybody else. */
export class Patrol extends Vehicle {
  state: PatrolState = 'parked';
  /** Distance to the player, m. */
  distance = Infinity;
  bay: LayBy;
  private readonly pilot: Autopilot;
  private readonly torque: number;
  private readonly rail: number;
  /** Still making up the ground lost to a standing start. */
  sprinting = false;
  private ran = 0;
  private out = false;
  private waited = 0;
  private stuck = 0;

  constructor(track: Track, spec: CarSpec, bay: LayBy) {
    super(track, track, defaultTuning(spec.tuning), spec);
    this.pilot = new Autopilot(spec.pilot);
    this.torque = this.car.tuning.engineTorque;
    this.bay = bay;
    this.rail = track.rail;
  }

  park(bay: LayBy): void {
    this.bay = bay;
    this.damage.repair();
    this.state = 'parked';
    this.out = false;
    this.sprinting = false;
    this.waited = 0;
    this.stuck = 0;
    this.pilot.reset();
    this.pilot.line = 0;
    this.placeAt(bay.s, bay.side * (this.rail + BAY));
  }

  think(dt: number, player: Vehicle, others: readonly Vehicle[], tuning: Tuning): CarInput {
    const { car, pilot } = this;
    this.distance = Math.hypot(player.s - this.s, player.offset - this.offset);
    const hold: CarInput = { ...NO_INPUT, brake: car.out.forward > 0.6 ? 0.8 : 0, handbrake: car.out.forward <= 0.6 };
    if (this.state === 'parked') return hold;
    if (this.state === 'knocked out') return { ...hold, brake: car.out.forward > 0.6 ? 0.3 : 0 };
    const ahead = player.s - this.s;

    if (!this.out) {
      // Pull out right on the player's tail, moving off as they draw level. The
      // way must be clear of anybody else about to come past.
      this.waited += dt;
      const level = ahead > -player.car.out.speed * MERGE;
      const clear = others.every((o) => {
        const to = o.s - this.s;
        return o === this || to > 0 || to < -Math.max(5, o.car.out.speed * 0.6);
      });
      this.out = this.waited > tuning.policeReact && ((level && clear) || this.waited > PATIENCE);
      if (!this.out) return hold;
    }

    const theirs = player.car.out.speed;
    // Flat out until it is on the player's tail, then a pace it can hold. Only
    // the driving and a little engine power change. Never the grip.
    this.ran += dt;
    const caught = this.distance < tuning.policeSprintGap && this.ran > UP_TO_SPEED;
    if (caught || this.ran > tuning.policeSprintTime) this.sprinting = false;
    const behind = clamp((ahead - 12) / 35, 0, 1);
    pilot.pace = this.sprinting ? tuning.policeSprint : tuning.policePace + behind * tuning.policePush;
    car.tuning.engineTorque = this.torque * (this.sprinting ? 1 + tuning.policeBoost * behind : tuning.policePower);
    if (this.state === 'stood down') {
      pilot.cap = 7;
      pilot.line = this.bay.side * 2.8;
      this.waited += dt;
      return this.waited > 6 ? hold : pilot.read(this, dt);
    }
    // Sit on the player's bumper instead of going through it.
    let cap = Infinity;
    let line = 0;
    if (ahead > 0) {
      const room = Math.max(0, ahead - 5.5);
      cap = Math.sqrt(theirs * theirs + 9 * room) + 0.4;
      if (ahead < 16) line = clamp(player.offset, -1.5, 1.5);
    } else if (ahead < -3) {
      cap = Math.max(0, theirs - 2 + ahead * 0.3);
      line = player.offset > 0 ? -2 : 2;
    }
    const road = giveWay(this, others);
    if (road.cap < cap) line = road.line;
    pilot.cap = Math.min(cap, road.cap);
    pilot.line += (line - pilot.line) * (1 - Math.exp(-dt * 2));
    if (pilot.cap < 1.5) return hold;

    // Wedged somewhere out of sight: back onto the road where it stands.
    this.stuck = car.out.speed < 1.5 && theirs > 3 ? this.stuck + dt : 0;
    if (this.stuck > 6 && ahead > 60) {
      this.placeAt(this.s);
      this.stuck = 0;
    }
    return pilot.read(this, dt);
  }

  chase(): void {
    this.state = 'chasing';
    this.sprinting = true;
    this.ran = 0;
    this.waited = 0;
  }

  /** Too badly hurt to go on. */
  knockOut(): void {
    this.state = 'knocked out';
    this.sprinting = false;
  }

  standDown(): void {
    this.state = 'stood down';
    this.waited = 0;
  }
}

export type PoliceEvent = { kind: 'chase' } | { kind: 'escaped' } | { kind: 'busted' } | { kind: 'knockout'; last: boolean };

/**
 * Patrol cars in the lay-bys. A drift past one starts a chase. The bust meter
 * fills while a chasing car is close and drains when none is; staying well
 * clear for long enough ends the chase.
 */
export class Police {
  readonly patrols: Patrol[];
  state: 'quiet' | 'chase' | 'busted' = 'quiet';
  /** 0 to 1. Full means busted. */
  bust = 0;
  /** 0 to 1. Full means they have lost you. */
  away = 0;
  /** Nearest chasing car, m. */
  distance = Infinity;
  /** Next patrol car up the road still parked, m ahead, or Infinity. */
  ahead = Infinity;
  private readonly track: Track;
  private readonly random: () => number;
  private sliding = 0;
  private since = 0;

  constructor(track: Track, spec: CarSpec, count: number, random: () => number = Math.random) {
    this.track = track;
    this.random = random;
    this.patrols = track.layBys.slice(0, count).map((bay) => new Patrol(track, spec, bay));
  }

  /** Back to quiet, with the patrol cars moved to a different set of bends. */
  restart(): void {
    this.state = 'quiet';
    this.bust = 0;
    this.away = 0;
    this.distance = Infinity;
    this.ahead = Infinity;
    this.sliding = 0;
    this.since = 0;
    const before = this.patrols.map((p) => p.bay);
    let picks = this.pick();
    while (picks.every((b, i) => b === before[i])) picks = this.pick();
    this.patrols.forEach((p, i) => p.park(picks[i]));
  }

  /** One lay-by from each stretch of the pass, so they are never bunched up. */
  private pick(): LayBy[] {
    const bays = this.track.layBys;
    const n = this.patrols.length;
    return this.patrols.map((_, i) => {
      const from = Math.floor((i * bays.length) / n);
      const to = Math.floor(((i + 1) * bays.length) / n);
      return bays[from + Math.floor(this.random() * (to - from))];
    });
  }

  /** Works out the chase after everybody has moved. */
  update(dt: number, run: Run): PoliceEvent | null {
    if (this.state === 'busted') return null;
    const t = run.car.tuning;
    let event: PoliceEvent | null = null;

    this.sliding = run.score.drifting ? this.sliding + dt : 0;
    this.ahead = Infinity;
    for (const p of this.patrols) {
      if (p.damage.wrecked && p.state !== 'knocked out') {
        const chasing = p.state === 'chasing';
        p.knockOut();
        const last = !this.patrols.some((q) => q.state === 'chasing');
        if (chasing && last) this.end();
        if (chasing) return { kind: 'knockout', last };
      }
      if (p.state !== 'parked') continue;
      const to = p.s - run.s;
      if (to > 0) this.ahead = Math.min(this.ahead, to);
      if (this.sliding > NOTICE && Math.abs(to) < t.policeRange) {
        p.chase();
        this.since = 0;
        this.away = 0;
        if (this.state === 'quiet') event = { kind: 'chase' };
        this.state = 'chase';
      }
    }
    if (this.state !== 'chase') return null;

    this.since += dt;
    this.distance = Infinity;
    for (const p of this.patrols) {
      if (p.state === 'chasing') this.distance = Math.min(this.distance, Math.hypot(p.s - run.s, p.offset - run.offset));
    }
    // The first moments are theirs: nobody is caught by a car still pulling out.
    const close = this.distance < t.bustDistance && this.since > t.bustGrace;
    this.bust = clamp(this.bust + (close ? dt / t.bustTime : -dt / t.bustDrain), 0, 1);
    // Distance only counts once the opening sprint is over.
    const sprint = this.patrols.some((p) => p.state === 'chasing' && p.sprinting);
    this.away = this.distance > t.escapeDistance && !sprint ? Math.min(1, this.away + dt / t.escapeTime) : Math.max(0, this.away - dt / 2);

    if (this.bust >= 1) {
      this.state = 'busted';
      return { kind: 'busted' };
    }
    if (this.away >= 1) {
      this.end();
      return { kind: 'escaped' };
    }
    return event;
  }

  /** The player has broken down: they pull up behind, and the siren stops. */
  stop(): void {
    this.state = 'quiet';
    this.bust = 0;
    this.away = 0;
  }

  /** Calls everybody off. */
  end(): void {
    if (this.state !== 'chase') return;
    this.state = 'quiet';
    this.bust = 0;
    this.away = 0;
    this.distance = Infinity;
    for (const p of this.patrols) if (p.state === 'chasing') p.standDown();
  }
}
