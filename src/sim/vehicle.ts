import type { CarSpec } from '../cars/spec';
import { Car, type CarInput, type Slope } from './car';
import { Damage, type Blow } from './damage';
import type { Footing, Line, LinePosition, Place } from './place';
import { collideWithRails, type RailContact } from './rails';
import type { Tuning } from './tuning';

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const NO_CONTACT: RailContact = { touching: false, impact: 0, x: 0, z: 0, nx: 0, nz: 0, rub: 0 };

/** One car: the physics, the rails and where it is on the road. */
export class Vehicle implements Footing {
  readonly car: Car;
  readonly place: Place;
  readonly damage = new Damage();
  /** What the car is driving along. On a pass, the pass itself. */
  line: Line;
  s = 0;
  offset = 0;
  y = 0;
  tx = 0;
  tz = 1;
  readonly slope: Slope = { x: 0, z: 0 };
  started = false;
  touchingRail = false;
  contactX = 0;
  contactZ = 0;
  /** Which way the rail last pushed back, and how long ago, s. */
  contactNX = 0;
  contactNZ = 0;
  sinceRail = 9;
  private before: Pose = { x: 0, y: 0, z: 0, yaw: 0 };

  constructor(place: Place, line: Line, tuning: Tuning, spec: CarSpec) {
    this.place = place;
    this.line = line;
    this.car = new Car(tuning, undefined, spec.chassis);
    this.car.faults = this.damage.faults;
  }

  /** Stands the car still on its line, pointing along it or back the other way. */
  placeAt(s: number, offset = 0, back = false): void {
    const p = this.line.at(s);
    const x = p.x + p.tz * offset;
    const z = p.z - p.tx * offset;
    this.car.reset(x, z, Math.atan2(p.tx, p.tz) + (back ? Math.PI : 0));
    this.s = s;
    this.offset = offset;
    this.y = p.y;
    this.tx = p.tx;
    this.tz = p.tz;
    this.slope.x = p.tx * p.grade;
    this.slope.z = p.tz * p.grade;
    this.touchingRail = false;
    this.before = this.pose();
  }

  /** Where another car is, measured along this one's line. */
  sight(o: Vehicle): LinePosition {
    if (o.line === this.line) return o;
    // Overhead, or underneath: not in the way.
    if (Math.abs(o.y - this.y) > 3) return { s: this.s - 999, offset: 99 };
    return this.line.locate(o.car.state.x, o.car.state.z);
  }

  /** First half of a step: the driver's input and the tyres. */
  drive(dt: number, input: CarInput): void {
    this.before = this.pose();
    this.car.step(dt, input, this.slope);
  }

  /** Second half, once cars have pushed each other: the rails have the last word. */
  settle(dt: number): RailContact {
    const contact = collideWithRails(this.car, this.place, this, dt);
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
    const onRoad = this.place.stand(c.x, c.z, this);
    // Nothing should ever get here, but a broken state must not end the game.
    if (!onRoad || !Number.isFinite(c.x + c.z + c.yaw + c.vx + c.vz)) {
      const { line, s } = this.place.rescue(this);
      this.line = line;
      this.placeAt(s);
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
    return { x: c.x, y: this.y, z: c.z, yaw: c.yaw };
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
