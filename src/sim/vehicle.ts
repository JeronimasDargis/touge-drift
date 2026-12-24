import type { CarSpec } from '../cars/spec';
import { Car, type CarInput, type Slope } from './car';
import { Damage, type Blow } from './damage';
import { collideWithRails, type RailContact } from './rails';
import { LAY_BY_DEPTH, RAIL_OFFSET, type Track } from './track';
import type { Tuning } from './tuning';

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const NO_CONTACT: RailContact = { touching: false, impact: 0, x: 0, z: 0, nx: 0, nz: 0, rub: 0 };

/** One car on the pass: the physics, the rails and where it is on the road. */
export class Vehicle {
  readonly car: Car;
  readonly track: Track;
  readonly damage = new Damage();
  s = 0;
  offset = 0;
  started = false;
  touchingRail = false;
  contactX = 0;
  contactZ = 0;
  /** Which way the rail last pushed back, and how long ago, s. */
  contactNX = 0;
  contactNZ = 0;
  sinceRail = 9;
  private slope: Slope = { x: 0, z: 0 };
  private before: Pose = { x: 0, y: 0, z: 0, yaw: 0 };

  constructor(track: Track, tuning: Tuning, spec: CarSpec) {
    this.track = track;
    this.car = new Car(tuning, undefined, spec.chassis);
    this.car.faults = this.damage.faults;
  }

  /** Stands the car still on the road, pointing down the pass. */
  placeAt(s: number, offset = 0): void {
    const p = this.track.at(s);
    this.car.reset(p.x + p.tz * offset, p.z - p.tx * offset, Math.atan2(p.tx, p.tz));
    this.s = s;
    this.offset = offset;
    this.touchingRail = false;
    this.before = this.pose();
  }

  /** First half of a step: the driver's input and the tyres. */
  drive(dt: number, input: CarInput): void {
    this.before = this.pose();
    this.car.step(dt, input, this.track.slopeAt(this.s, this.slope));
  }

  /** Second half, once cars have pushed each other: the rails have the last word. */
  settle(dt: number): RailContact {
    const contact = collideWithRails(this.car, this.track, this.s, dt);
    this.touchingRail = contact.touching;
    this.sinceRail += dt;
    if (contact.touching) {
      this.contactX = contact.x;
      this.contactZ = contact.z;
      this.contactNX = contact.nx;
      this.contactNZ = contact.nz;
      this.sinceRail = 0;
    }
    const c = this.car.state;
    const at = this.track.locate(c.x, c.z, this.s);
    this.s = at.s;
    this.offset = at.offset;
    // Nothing should ever get here, but a broken state must not end the game.
    if (!Number.isFinite(c.x + c.z + c.yaw + c.vx + c.vz) || Math.abs(this.offset) > RAIL_OFFSET + LAY_BY_DEPTH + 1) {
      this.placeAt(Number.isFinite(this.s) ? this.s : this.track.startS);
      return NO_CONTACT;
    }
    return contact;
  }

  /** A world point and push, as this car feels them. */
  private blow(x: number, z: number, nx: number, nz: number): Blow {
    const c = this.car.state;
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const dx = x - c.x;
    const dz = z - c.z;
    return { x: dx * cos - dz * sin, z: dx * sin + dz * cos, nx: nx * cos - nz * sin, nz: nx * sin + nz * cos };
  }

  /** Takes the damage from a step against the rail. */
  scuff(t: Tuning, c: RailContact, scale = 1): void {
    if (!c.touching) return;
    const at = this.blow(c.x, c.z, c.nx, c.nz);
    this.damage.hit(t, at, c.impact, scale);
    this.damage.scrape(t, at, c.rub, scale);
  }

  /** Struck by another car, with the push coming from (nx, nz). */
  struck(t: Tuning, x: number, z: number, nx: number, nz: number, speed: number, limit = 1): void {
    this.damage.hit(t, this.blow(x, z, nx, nz), speed, t.damageCars, limit);
  }

  private pose(): Pose {
    const c = this.car.state;
    return { x: c.x, y: this.track.at(this.s).y, z: c.z, yaw: c.yaw };
  }

  /** Where to draw the car, blended between the last two steps. */
  poseAt(t: number): Pose {
    const a = this.before;
    const b = this.pose();
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      yaw: a.yaw + (b.yaw - a.yaw) * t,
    };
  }
}
