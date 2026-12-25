import type { CarSpec } from '../cars/spec';
import type { CarInput } from './car';
import type { City, Spot } from './city';
import { Patrol, Police, type PoliceEvent } from './police';
import { plan, type Route } from './route';
import type { Run } from './run';
import { giveWay, makeRoom, turning } from './traffic';
import type { Tuning } from './tuning';
import type { Vehicle } from './vehicle';

/** How often a patrol car in a chase thinks again about the way, s. */
const REPLAN = 0.4;
/** They can see this far down a street, m. */
const EYESIGHT = 115;
/** In the city they notice a slide from this many times further than on a pass. */
const KEEN = 1.8;
/** When the second, third and fourth cars are sent, s into a chase. */
const SENT = [0, 9, 22, 40];
/** A wrecked patrol car is replaced after this long, out of sight, s. */
const REPLACED = 25;

/** A patrol car in the city: parked, on its rounds, or finding its way to the player. */
export class StreetPatrol extends Patrol {
  private readonly city: City;
  private readonly force: StreetPolice;
  private route: Route | null = null;
  private due = 0;
  /** Following the player's own track, rather than a planned route. */
  private tailing = false;

  constructor(city: City, spec: CarSpec, force: StreetPolice) {
    super(city, city.streets[0], { ...spec, pilot: city.map.pilots?.[spec.id] ?? spec.pilot });
    this.city = city;
    this.force = force;
    this.pace = city.map.police?.pace ?? 1;
  }

  /** Puts the car in the street, at the kerb or on its rounds. */
  post(at: Spot, parked: boolean): void {
    this.rest();
    this.route = null;
    this.due = 0;
    this.tailing = false;
    this.state = parked ? 'parked' : 'cruising';
    const street = this.city.streets[at.street];
    this.line = street;
    this.placeAt(at.s, parked ? street.half - 1.35 : 1.6);
  }

  private get spot(): { x: number; z: number; yaw: number } {
    return this.car.state;
  }

  reach(player: Vehicle): number {
    const a = this.spot;
    const b = player.car.state;
    return Math.hypot(a.x - b.x, a.z - b.z, (this.y - player.y) * 3);
  }

  sees(player: Vehicle, range = EYESIGHT): boolean {
    const a = this.spot;
    const b = player.car.state;
    return this.reach(player) < range && this.city.clear(a.x, a.z, this.y, b.x, b.z, player.y);
  }

  notices(player: Vehicle, range: number): boolean {
    return this.sees(player, range * KEEN);
  }

  approach(player: Vehicle): number {
    return this.sees(player) ? this.reach(player) : Infinity;
  }

  protected free(): boolean {
    if (this.reach(this.force.player!) < 45 || this.force.seen) return false;
    const { x, z } = this.spot;
    const at = this.city.nearest(x, z, this.y);
    this.line = this.city.streets[at.street];
    this.placeAt(at.s);
    this.due = 0;
    return true;
  }

  private follow(to: Spot, beyond = 90): void {
    const { x, z, yaw } = this.spot;
    this.route = plan(this.city, this.city.nearest(x, z, this.y), yaw, to, beyond, this.car.out.speed);
    this.line = this.route;
    const at = this.route.locate(x, z, 6);
    this.s = at.s;
    this.offset = at.offset;
    this.tailing = false;
  }

  /** Chooses between the player's own track and a way through the streets. */
  private replan(player: Run): void {
    const { x, z, yaw } = this.spot;
    const { trail } = player;
    if (this.force.seen && trail) {
      const s = trail.join(x, z, this.y, 5.5);
      if (s !== null && trail.length - s < 120) {
        const p = trail.at(s);
        if (p.tx * Math.sin(yaw) + p.tz * Math.cos(yaw) > -0.1) {
          this.line = trail;
          const at = trail.locate(x, z, s);
          this.s = at.s;
          this.offset = at.offset;
          this.tailing = true;
          return;
        }
      }
    }
    this.follow(this.force.target(this));
  }

  think(dt: number, player: Run, others: readonly Vehicle[], tuning: Tuning): CarInput {
    this.distance = this.reach(player);
    if (this.state === 'parked') return this.hold();
    if (this.state === 'knocked out') {
      this.waited += dt;
      if (this.waited > REPLACED && this.distance > 90 && !this.sees(player)) this.post(this.force.somewhere(player, 110), false);
      return this.hold(0.3);
    }
    if (this.state === 'stood down') {
      this.waited += dt;
      if (this.waited > 4) {
        this.state = 'cruising';
        this.route = null;
      }
      return this.hold(0.5);
    }
    if (this.state === 'cruising') return this.patrol(dt, others);

    this.waited += dt;
    if (this.waited < tuning.policeReact) return this.hold();
    this.due -= dt;
    if (this.due <= 0 || (this.tailing && Math.abs(this.offset) > 8)) {
      this.due = REPLAN;
      this.replan(player);
    }
    let ahead = 60;
    let offset = 0;
    if (this.tailing) ahead = player.trail!.length - this.s;
    else if (this.force.seen && this.distance < 70) {
      const at = this.sight(player);
      if (Math.abs(at.offset) < 9) {
        ahead = at.s - this.s;
        offset = at.offset;
      }
    }
    this.press(dt, ahead, tuning);
    return this.pursue(dt, ahead, offset, player, others);
  }

  /** On its rounds: an easy pace on the left, from one junction to another. */
  private patrol(dt: number, others: readonly Vehicle[]): CarInput {
    const { pilot } = this;
    if (!this.route || this.line !== this.route || this.s > this.route.length - 60) this.follow(this.force.beat(), 70);
    const road = giveWay(this, others);
    pilot.pace = 0.75;
    pilot.cap = Math.min(10.5, road.cap, turning(this));
    const side = makeRoom(this, others, this.city);
    const line = side ?? (road.cap < 10 ? road.line : 1.7);
    pilot.line += (line - pilot.line) * (1 - Math.exp(-dt * (side === null ? 1.5 : 3)));
    if (pilot.cap < 1.5) return this.hold();
    this.stuck = this.car.out.speed < 1 ? this.stuck + dt : 0;
    if (this.stuck > 8 && this.free()) this.stuck = 0;
    return pilot.read(this, dt);
  }

  protected limit(): number {
    return turning(this);
  }

  knockOut(): void {
    super.knockOut();
    this.waited = 0;
  }

  chase(): void {
    super.chase();
    this.due = 0;
  }
}

/**
 * The city's patrol cars. They only know where the player is while one of them
 * can see them. After that they search where the player seemed to be heading.
 */
export class StreetPolice extends Police {
  readonly patrols: StreetPatrol[];
  player: Run | null = null;
  private readonly city: City;
  private readonly random: () => number;
  private chased = 0;
  /** Where they think the player went, and how far along it by now. */
  private hunch: { way: Route; s: number } | null = null;

  constructor(city: City, spec: CarSpec, count: number, random: () => number = Math.random) {
    super();
    this.city = city;
    this.random = random;
    this.patrols = Array.from({ length: count }, () => new StreetPatrol(city, spec, this));
  }

  /** A random place in the streets, at least so far from a car. */
  somewhere(from: Vehicle | { x: number; z: number }, clear: number, parking = false): Spot {
    const { x, z } = 'car' in from ? from.car.state : from;
    const { streets, junctions } = this.city;
    let best: Spot = { street: 0, s: 0 };
    let most = -Infinity;
    for (let k = 0; k < 24; k++) {
      const street = Math.floor(this.random() * streets.length);
      const road = streets[street];
      const s = this.random() * road.length;
      if (road.spec.kind === 'lane' || road.spec.lift || (parking && road.half < 5)) continue;
      const p = road.at(s);
      if (junctions.some((j) => Math.hypot(j.x - p.x, j.z - p.z) < 20)) continue;
      const taken = Math.min(...this.patrols.map((o) => Math.hypot(o.car.state.x - p.x, o.car.state.z - p.z)));
      const d = Math.hypot(p.x - x, p.z - z);
      const score = Math.min(0, d - clear) + Math.min(0, 330 - d) + Math.min(0, taken - 90);
      if (score > most) {
        most = score;
        best = { street, s };
      }
      if (score >= 0) break;
    }
    return best;
  }

  /** Somewhere to make for on the rounds: never far from the player, never straight at them. */
  beat(): Spot {
    const { junctions } = this.city;
    const c = this.player?.car.state ?? this.city.start.line.at(this.city.start.s);
    const near = junctions.filter((j) => {
      const d = Math.hypot(j.x - c.x, j.z - c.z);
      return d > 35 && d < 170;
    });
    const list = near.length ? near : junctions;
    return list[Math.floor(this.random() * list.length)].arms[0];
  }

  protected spread(): void {
    const { line, s } = this.city.start;
    const from = line.at(s);
    this.seen = false;
    this.hunch = null;
    this.chased = 0;
    this.patrols.forEach((p, i) => p.post(this.somewhere(from, 75, i % 2 === 0), i % 2 === 0));
  }

  protected clear(): boolean {
    return !this.seen && this.distance > 24;
  }

  /** Where a car in the chase should make for. */
  target(who: StreetPatrol): Spot {
    const { player, city } = this;
    const c = player!.car.state;
    if (!this.seen && this.hunch) {
      const p = this.hunch.way.at(this.hunch.s);
      return city.nearest(p.x, p.z, p.y);
    }
    const here = city.nearest(c.x, c.z, player!.y);
    // The nearest car goes straight for the player, the rest for where they will be.
    const first = this.patrols.every((p) => p === who || p.state !== 'chasing' || p.distance >= who.distance);
    if (first || who.distance < 45) return here;
    const street = city.streets[here.street];
    const p = street.at(here.s);
    const run = clamp((c.vx * p.tx + c.vz * p.tz) * 3.5, -85, 85);
    return { street: here.street, s: street.loop ? (here.s + run + street.length) % street.length : clamp(here.s + run, 0, street.length) };
  }

  update(dt: number, run: Run): PoliceEvent | null {
    this.player = run;
    if (this.state === 'chase') this.look(dt, run);
    const event = super.update(dt, run);
    if (event?.kind === 'chase') {
      this.chased = 0;
      this.seen = true;
      this.hunch = null;
    }
    return event;
  }

  private look(dt: number, run: Run): void {
    const chasing = this.patrols.filter((p) => p.state === 'chasing');
    this.seen = chasing.some((p) => p.distance < 14 || p.sees(run));
    if (this.seen) this.hunch = null;
    else if (!this.hunch) {
      // They guess the player keeps going, then start asking around.
      const c = run.car.state;
      const at = this.city.nearest(c.x, c.z, run.y);
      this.hunch = { way: plan(this.city, at, c.yaw, at, 220), s: 25 };
    } else {
      this.hunch.s += dt * 14;
      if (this.hunch.s > this.hunch.way.length - 20) {
        const p = this.hunch.way.at(this.hunch.s);
        this.hunch = { way: plan(this.city, this.city.nearest(p.x, p.z, p.y), this.random() * 6.28, this.somewhere(p, 60)), s: 0 };
      }
    }
    // The longer it goes on, the more of them come.
    this.chased += dt;
    if (chasing.length < SENT.filter((t) => t <= this.chased).length) {
      const idle = this.patrols.filter((p) => p.state === 'parked' || p.state === 'cruising');
      idle.sort((a, b) => a.distance - b.distance)[0]?.chase();
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

