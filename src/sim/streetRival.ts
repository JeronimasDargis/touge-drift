import type { CarSpec } from '../cars/spec';
import { NO_INPUT, type CarInput } from './car';
import type { City, Spot } from './city';
import { GRID, Rival } from './rival';
import { plan, type Route } from './route';
import type { Run } from './run';
import { giveWay, makeRoom, turning } from './traffic';
import type { Tuning } from './tuning';
import type { Vehicle } from './vehicle';

/** Close enough to fall in behind the player, and far enough to give up, m. */
const JOIN = 60;
const LEAVE = 95;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Further off than this it hurries back to the player's part of the city, m. */
const APART = 75;
/** Wrecked, it is back with a repaired car after this long, out of sight, s. */
const BACK = 25;
/** Left behind out of sight for this long, it turns up again in a street further on, s. */
const TURNS_UP = 9;
/** In front, it eases off once the player is this far behind, m. */
const WAIT = 24;
/** Slides on bends tighter than this when following the player's own line, 1/m. */
const ON_TRAIL = 0.05;

/**
 * The rival in the city. It cruises about near the player. Come up behind it
 * and it leads the way, sliding every corner. Go past and it falls in behind
 * and slides the same corners on the player's line.
 */
export class StreetRival extends Rival {
  /** Running with the player. */
  tandem = false;
  /** In front, showing the way, rather than following. */
  leading = false;
  private readonly city: City;
  private readonly random: () => number;
  private route: Route | null = null;
  private due = 0;
  private trailing = false;
  /** How far the two point the same way, 1 to -1. */
  private same = 1;
  private lost = 0;
  private wreckedFor = 0;
  private behindFor = 0;
  private readonly driftFrom: number;

  constructor(city: City, spec: CarSpec, random: () => number = Math.random) {
    super(city, city.start.line, spec, city.map.pilots?.[spec.id] ?? spec.pilot);
    this.city = city;
    this.random = random;
    this.driftFrom = this.pilot.gains.driftFrom;
  }

  restart(): void {
    this.damage.repair();
    const { line, s } = this.city.start;
    this.line = line;
    this.placeAt(s + 6, GRID);
    this.pilot.reset();
    this.pilot.line = 0;
    this.started = false;
    this.tandem = false;
    this.leading = true;
    this.route = null;
    this.due = 0;
    this.lost = 0;
    this.wreckedFor = 0;
    this.behindFor = 0;
    this.gap = 6;
  }

  private follow(to: Spot): void {
    const { x, z, yaw } = this.car.state;
    this.route = plan(this.city, this.city.nearest(x, z, this.y), yaw, to, 90, this.car.out.speed);
    this.line = this.route;
    const at = this.route.locate(x, z, 6);
    this.s = at.s;
    this.offset = at.offset;
    this.trailing = false;
  }

  /** Works out who is in front. */
  private takeTurns(player: Run, away: number): void {
    const me = this.car.state;
    const them = player.car.state;
    const sin = Math.sin(them.yaw - player.car.out.drift);
    const cos = Math.cos(them.yaw - player.car.out.drift);
    const front = (me.x - them.x) * sin + (me.z - them.z) * cos;
    this.gap = front > 0 ? away : -away;
    this.same = Math.sin(me.yaw) * sin + Math.cos(me.yaw) * cos;
    if (this.leading) this.leading = front > -4 && away < 60 && this.same > -0.2;
    else this.leading = front > 6 && front > away * 0.6 && this.same > 0.4 && away < 40;
  }

  /** A junction not far from the player, so the two keep running into each other. */
  private wander(player: Run): Spot {
    const { junctions } = this.city;
    const c = player.car.state;
    // Left behind, it makes straight for the player.
    if (Math.abs(this.gap) > APART) return this.city.nearest(c.x + c.vx, c.z + c.vz, player.y);
    const near = junctions.filter((j) => {
      const d = Math.hypot(j.x - c.x, j.z - c.z);
      return d > 40 && d < 190;
    });
    const j = (near.length ? near : junctions)[Math.floor(this.random() * (near.length || junctions.length))];
    return j.arms[0];
  }

  private seenBy(player: Run): boolean {
    const a = this.car.state;
    const b = player.car.state;
    return this.city.clear(a.x, a.z, this.y, b.x, b.z, player.y);
  }

  /** Turns up in a street further on, out of sight, going the player's way in a sound car. */
  private turnUp(player: Run): void {
    const c = player.car.state;
    const from = this.city.nearest(c.x, c.z, player.y);
    const way = plan(this.city, from, c.yaw, from, 260, player.car.out.speed);
    for (let s = 80; s < way.length - 90; s += 12) {
      const p = way.at(s);
      if (Math.hypot(p.x - c.x, p.z - c.z) < 60 || this.city.clear(p.x, p.z, p.y, c.x, c.z, player.y)) continue;
      if (player.others.some((o) => o !== this && Math.hypot(o.car.state.x - p.x, o.car.state.z - p.z) < 15)) continue;
      if (this.damage.wear > 0) this.damage.repair();
      this.line = way;
      this.route = way;
      this.placeAt(s, 1.4);
      const { car } = this;
      car.state.vx = p.tx * 10;
      car.state.vz = p.tz * 10;
      car.state.wheelSpeed = 10 / 0.3;
      car.readMotion();
      this.pilot.reset();
      this.pilot.line = 1.4;
      this.due = 6;
      this.wreckedFor = 0;
      this.behindFor = 0;
      return;
    }
  }

  think(dt: number, player: Run, others: readonly Vehicle[], tuning: Tuning): CarInput {
    const { car, pilot } = this;
    const { out } = car;
    const stop: CarInput = { ...NO_INPUT, brake: out.forward > 1 ? 0.5 : 0, handbrake: out.forward <= 1 };
    const me = car.state;
    const them = player.car.state;
    const away = Math.hypot(me.x - them.x, me.z - them.z, (this.y - player.y) * 3);
    this.takeTurns(player, away);
    if (!player.started) return { ...NO_INPUT, handbrake: true };
    this.started = true;
    if (this.damage.wrecked) {
      this.tandem = false;
      this.wreckedFor += dt;
      if (this.wreckedFor > BACK && away > LEAVE && !this.seenBy(player)) this.turnUp(player);
      return stop;
    }

    const speed = player.car.out.speed;
    // A chase is the player's own affair.
    const busy = player.over || player.police?.state === 'chase';
    if (this.tandem) this.tandem = !busy && away < LEAVE;
    else if (!busy && away < JOIN && speed > 5 && this.same > 0.3 && this.seenBy(player)) {
      this.tandem = true;
      this.due = 0;
    }

    this.behindFor = !busy && !this.tandem && away > APART && !this.seenBy(player) ? this.behindFor + dt : 0;
    if (this.behindFor > TURNS_UP) this.turnUp(player);

    this.due -= dt;
    const road = giveWay(this, this.tandem && !this.leading && this.same > 0 ? others : [player, ...others]);
    let line = 0;
    if (this.tandem && !this.leading) {
      const { trail } = player;
      if (this.due <= 0 || (this.trailing && Math.abs(this.offset) > 8)) {
        this.due = 0.4;
        const s = trail?.join(me.x, me.z, this.y, 6) ?? null;
        const p = s === null ? null : trail!.at(s);
        if (p && p.tx * Math.sin(me.yaw) + p.tz * Math.cos(me.yaw) > -0.1) {
          const at = trail!.locate(me.x, me.z, s!);
          this.line = trail!;
          this.s = at.s;
          this.offset = at.offset;
          this.trailing = true;
        } else this.follow(this.city.nearest(them.x, them.z, player.y));
      }
      const ahead = this.trailing ? trail!.length - this.s : Math.max(away, this.sight(player).s - this.s);
      const room = ahead - tuning.rivalGap;
      // The player's line is already opened out by their slide, so slide on gentler bends.
      pilot.gains.driftFrom = this.trailing ? ON_TRAIL : this.driftFrom;
      pilot.pace = clamp(1 + room * 0.02, 0.97, 1.3);
      const theirs = room > 0 ? Math.sqrt(speed * speed + 7 * room) + 0.5 : Math.max(0, speed + room * 0.7);
      pilot.cap = Math.min(theirs, road.cap, turning(this));
      car.tuning.engineTorque = this.torque * (1 + clamp(room / 45, 0, 1) * tuning.rivalBoost);
      if (pilot.cap < 1.2) return stop;
    } else {
      const apart = !this.tandem && away > APART;
      const done = !this.route || this.line !== this.route || this.s > this.route.length - 60;
      // A turn-round is seen through before thinking again.
      if (done || (apart && this.due <= 0 && (turning(this) > 9 || this.due < -6))) {
        this.due = 1.5;
        this.follow(this.wander(player));
      }
      pilot.gains.driftFrom = this.driftFrom;
      pilot.pace = this.tandem || apart ? 1 : 0.9;
      // In front it goes flat out, unless the player is dropping back.
      const wait = this.tandem ? Math.max(8, speed + (WAIT - away) * 0.6) : apart ? 27 : 15;
      pilot.cap = Math.min(wait, road.cap, turning(this));
      car.tuning.engineTorque = this.torque;
      line = this.tandem ? 0 : road.cap < 12 ? road.line : 1.4;
      if (pilot.cap < 1.5) return stop;
    }
    const side = makeRoom(this, [player, ...others], this.city);
    if (side !== null) {
      line = side;
      pilot.cap = Math.min(pilot.cap, 13);
      pilot.line = clamp(line, pilot.line - 5 * dt, pilot.line + 5 * dt);
    }
    pilot.line += (line - pilot.line) * (1 - Math.exp(-dt * 2));

    this.lost = out.speed < 1.2 ? this.lost + dt : 0;
    if (this.lost > 7 && away > 60) {
      const at = this.city.nearest(me.x, me.z, this.y);
      this.line = this.city.streets[at.street];
      this.placeAt(at.s);
      this.route = null;
      this.lost = 0;
    }
    return pilot.read(this, dt);
  }
}
