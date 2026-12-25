import type { CarSpec } from '../cars/spec';
import { Autopilot } from './autopilot';
import type { CarInput } from './car';
import type { City } from './city';
import { plan, type Route } from './route';
import type { Run } from './run';
import { turning } from './traffic';

/** Junctions nearer than this are not worth setting off for, m. */
const FAR = 100;
/** Stopped for this long means stuck, s. */
const STUCK = 3;

/** A scripted driver who tours the city for good, from one random junction to the next. */
export class Tourist {
  readonly pilot: Autopilot;
  /** Times it had to be put back on the street. */
  rescues = 0;
  private readonly city: City;
  private readonly random: () => number;
  private route: Route | null = null;
  private still = 0;

  constructor(city: City, spec: CarSpec, random: () => number = Math.random) {
    this.city = city;
    this.random = random;
    this.pilot = new Autopilot(city.map.pilots?.[spec.id] ?? spec.pilot);
  }

  private setOff(run: Run): void {
    const { x, z, yaw } = run.car.state;
    const { junctions } = this.city;
    const far = junctions.filter((j) => Math.hypot(j.x - x, j.z - z) > FAR);
    const to = far[Math.floor(this.random() * far.length)].arms[0];
    this.route = plan(this.city, this.city.nearest(x, z, run.y), yaw, to, 90, run.car.out.speed);
    run.line = this.route;
    const at = this.route.locate(x, z, 6);
    run.s = at.s;
    run.offset = at.offset;
  }

  read(run: Run, dt: number): CarInput {
    const { speed } = run.car.out;
    this.still = run.started && speed < 1.2 ? this.still + dt : 0;
    if (this.still > STUCK) {
      run.recover();
      this.rescues++;
      this.still = 0;
    }
    const { route } = this;
    if (!route || run.line !== route || run.s > route.length - 60 || Math.abs(run.offset) > 12) this.setOff(run);
    this.pilot.cap = turning(run);
    return this.pilot.read(run, dt);
  }
}
