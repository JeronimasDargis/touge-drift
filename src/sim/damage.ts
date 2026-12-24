import type { Tuning } from './tuning';

/** The parts of the body that take damage, going round the car. */
export const AREAS = ['front', 'frontLeft', 'left', 'rearLeft', 'rear', 'rearRight', 'right', 'frontRight'] as const;
export type Area = (typeof AREAS)[number];

/** One mark on the body, for drawing. Positions are left of centre and forward. */
export interface Dent {
  x: number;
  z: number;
  /** Which way the metal was pushed. */
  nx: number;
  nz: number;
  /** 0 is a scratch, 1 a write-off in one go. */
  depth: number;
  /** Rubbed along something instead of struck. */
  scrape: boolean;
}

/** What damage does to the driving. A sound car has all of these at rest. */
export interface Faults {
  /** Share of engine power left. */
  power: number;
  /** Share of grip left at each end. */
  gripFront: number;
  gripRear: number;
  /** Steering pull, rad, positive to the left. */
  pull: number;
}

export const NO_FAULTS: Readonly<Faults> = { power: 1, gripFront: 1, gripRear: 1, pull: 0 };

/** Hits softer than this only mark the paint, m/s. */
const BRUSH = 1;
/** Harder hits cost more than their share. */
const CURVE = 1.35;
/** One crash arrives over several steps and corners. It counts once, s. */
const SAME_CRASH = 0.3;
/** How much one area shows for a given amount of overall wear. */
const SHOW = 1.9;
/** Wear saved up before another scrape is drawn. */
const SCRATCH = 0.008;
/** Plenty for one run. A wrecked car takes no more. */
const MOST_DENTS = 240;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Where and how a car was struck, in its own frame. */
export interface Blow {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

/**
 * The state of one car's body. Wear is overall, 0 to 1, and the car breaks
 * down at 1. Each area also keeps its own share, which decides what bends,
 * what falls off and how the car drives.
 */
export class Damage {
  readonly areas: Record<Area, number> = {
    front: 0, frontLeft: 0, left: 0, rearLeft: 0, rear: 0, rearRight: 0, right: 0, frontRight: 0,
  };
  wear = 0;
  readonly dents: Dent[] = [];
  /** Goes up at every repair, so the drawing knows to start again. */
  repairs = 0;
  readonly faults: Faults = { ...NO_FAULTS };
  private peak = 0;
  private quiet = 0;
  private scratches = 0;

  get wrecked(): boolean {
    return this.wear >= 1;
  }

  /** Lamps go out once their corner is badly hurt. */
  headlightOut(left: boolean): boolean {
    return this.areas[left ? 'frontLeft' : 'frontRight'] + this.areas.front * 0.35 > 0.42;
  }

  tailLightOut(left: boolean): boolean {
    return this.areas[left ? 'rearLeft' : 'rearRight'] + this.areas.rear * 0.35 > 0.42;
  }

  /** The area hurt most, or null while there is nothing to speak of. */
  get worst(): Area | null {
    const w = AREAS.reduce((a, b) => (this.areas[b] > this.areas[a] ? b : a));
    return this.areas[w] > 0.08 ? w : null;
  }

  repair(): void {
    for (const a of AREAS) this.areas[a] = 0;
    this.wear = 0;
    this.dents.length = 0;
    this.repairs++;
    this.peak = 0;
    this.quiet = 0;
    this.scratches = 0;
    Object.assign(this.faults, NO_FAULTS);
  }

  /** Lets one crash end before the next counts. Call once a step. */
  step(dt: number): void {
    this.quiet += dt;
    if (this.quiet > SAME_CRASH) this.peak = 0;
  }

  /**
   * Struck at a speed into the surface, m/s. `scale` makes a car tougher or
   * weaker, and wear from this blow stops at `limit`.
   */
  hit(t: Tuning, at: Blow, speed: number, scale = 1, limit = 1): void {
    const cost = (v: number): number => (Math.max(0, v - BRUSH) / Math.max(1, t.damageWreck - BRUSH)) ** CURVE;
    if (speed <= BRUSH) return;
    this.quiet = 0;
    // The corners of a square hit land a moment apart. Only the hardest counts.
    const amount = cost(speed) - cost(this.peak);
    if (amount <= 0) return;
    this.peak = speed;
    this.hurt(t, at, amount * t.damage * scale, false, limit);
  }

  /** Rubbed along something, by the energy lost to it, J per kg of car. */
  scrape(t: Tuning, at: Blow, energy: number, scale = 1): void {
    const amount = (energy / 1000) * t.damageScrape * t.damage * scale;
    if (amount > 0) this.hurt(t, at, amount, true, 1);
  }

  private hurt(t: Tuning, at: Blow, amount: number, scrape: boolean, limit: number): void {
    if (this.wrecked) return;
    const taken = Math.min(amount, limit - this.wear);
    if (taken <= 0) return;
    // Within a whisker of the end counts as the end.
    this.wear = this.wear + taken > 0.9999 ? 1 : this.wear + taken;
    this.share(at, taken * SHOW);
    this.work(t);

    this.scratches += scrape ? taken : 0;
    if (scrape && this.scratches < SCRATCH) return;
    if (this.dents.length < MOST_DENTS) this.dents.push({ ...at, depth: scrape ? this.scratches : taken, scrape });
    if (scrape) this.scratches = 0;
  }

  /** Splits a blow between the area it landed on and the one it pushed in. */
  private share({ x, z, nx, nz }: Blow, amount: number): void {
    const end = z > 0 ? 'front' : 'rear';
    const flank = x > 0 ? 'left' : 'right';
    const corner = `${end}${x > 0 ? 'Left' : 'Right'}` as Area;
    const give = (a: Area, part: number): void => {
      this.areas[a] = Math.min(1, this.areas[a] + amount * part);
    };
    const across = Math.abs(x) > 0.45;
    if (Math.abs(z) < 0.85) give(flank, 1);
    else if (!across) give(end, 1);
    else {
      // A corner. Pushed backwards it is the end that folds, sideways the flank.
      const square = clamp(nz * nz / Math.max(nx * nx + nz * nz, 1e-6), 0, 1);
      give(corner, 0.65);
      give(end, 0.75 * square);
      give(flank, 0.75 * (1 - square));
    }
  }

  /** Works out how the car drives now. */
  private work(t: Tuning): void {
    const { faults: f, areas: a, wear } = this;
    const late = clamp((wear - 0.55) / 0.45, 0, 1);
    const engine = clamp(a.front * 0.6 + Math.max(a.frontLeft, a.frontRight) * 0.25 + late * 0.5, 0, 1);
    f.power = this.wrecked ? 0 : 1 - t.damagePower * engine;
    // The car pulls towards its bent side.
    const lean = a.frontLeft + a.left * 0.5 - a.frontRight - a.right * 0.5;
    f.pull = clamp(lean, -1, 1) * t.damagePull * (Math.PI / 180);
    f.gripFront = 1 - t.damageGrip * Math.max(a.frontLeft, a.frontRight);
    f.gripRear = 1 - t.damageGrip * Math.max(a.rearLeft, a.rearRight);
  }
}
