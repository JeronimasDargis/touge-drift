import type { CarSpec } from '../cars/spec';
import type { PassMap, SectionKind } from '../maps/spec';
import type { Gains } from './autopilot';
import type { Footing, Line, LinePoint, LinePosition, Place, Wall } from './place';

/** Spacing of the centre line samples, m. */
export const DS = 1;

export interface Corner {
  kind: SectionKind;
  start: number;
  end: number;
  curvature: number;
}

/** A stretch of tunnel or bridge. */
export interface Passage {
  kind: 'tunnel' | 'bridge';
  start: number;
  end: number;
}

/** A pocket in the guardrail beside a bend, deep enough to park in. */
export interface LayBy {
  /** Middle of the pocket. */
  s: number;
  /** 1 on the left of the road, -1 on the right. */
  side: number;
  corner: Corner;
}

/** Clear road kept between the barriers across each end of the pass. */
const END_GAP = 5;

/** How much further out the rail stands in a lay-by, m. */
export const LAY_BY_DEPTH = 2.7;
/** Half the full-depth stretch, and the taper at each end, m. */
const LAY_BY_HALF = 4.6;
const LAY_BY_TAPER = 7;
/** From the middle of a lay-by to the bend it watches, m. */
const LAY_BY_SETBACK = LAY_BY_HALF + LAY_BY_TAPER + 3;

/** Running average, which eases the road into and out of each bend. */
function smooth(values: Float64Array, radius: number): Float64Array {
  const n = values.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += values[Math.min(Math.max(i + k, 0), n - 1)];
    out[i] = sum / (2 * radius + 1);
  }
  return out;
}

/** One road from a start to a finish, known by its centre line. */
export class Track implements Place, Line {
  readonly map: PassMap;
  /** Centre line to the edge of the tarmac, and to the guardrail away from lay-bys, m. */
  readonly half: number;
  readonly rail: number;
  readonly count: number;
  readonly length: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly heading: Float64Array;
  readonly curvature: Float64Array;
  readonly grade: Float64Array;
  /** Every bend in order, with where it starts and ends. */
  readonly corners: Corner[] = [];

  /** Places to park, on the outside of the road just before a bend. */
  readonly layBys: LayBy[] = [];

  readonly passages: Passage[] = [];

  /** Where the run starts, and where the clock stops. */
  readonly startS = 24;
  readonly finishS: number;

  constructor(map: PassMap) {
    this.map = map;
    this.half = map.road.half;
    this.rail = map.road.rail;
    const { sections } = map;
    const total = sections.reduce((sum, p) => sum + p.length, 0);
    const n = Math.floor(total / DS) + 1;
    const rawCurve = new Float64Array(n);
    const rawGrade = new Float64Array(n);
    let edge = 0;
    let i = 0;
    for (const p of sections) {
      if (p.kind !== 'straight') {
        this.corners.push({ kind: p.kind, start: edge, end: edge + p.length, curvature: p.curvature });
      }
      if (p.through) {
        const last = this.passages.at(-1);
        if (last?.kind === p.through && last.end === edge) last.end += p.length;
        else this.passages.push({ kind: p.through, start: edge, end: edge + p.length });
      }
      edge += p.length;
      for (; i < n && i * DS < edge; i++) {
        rawCurve[i] = p.curvature;
        rawGrade[i] = p.grade;
      }
    }
    for (; i < n; i++) rawGrade[i] = sections[sections.length - 1].grade;

    this.count = n;
    this.length = (n - 1) * DS;
    this.finishS = this.length - 60;
    this.curvature = smooth(smooth(rawCurve, 5), 4);
    this.grade = smooth(smooth(rawGrade, 14), 10);
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.z = new Float64Array(n);
    this.heading = new Float64Array(n);
    this.heading[0] = Math.PI / 2;
    for (let k = 1; k < n; k++) {
      const turn = ((this.curvature[k - 1] + this.curvature[k]) / 2) * DS;
      this.heading[k] = this.heading[k - 1] + turn;
      const mid = this.heading[k - 1] + turn / 2;
      this.x[k] = this.x[k - 1] + Math.sin(mid) * DS;
      this.z[k] = this.z[k - 1] + Math.cos(mid) * DS;
      this.y[k] = this.y[k - 1] + ((this.grade[k - 1] + this.grade[k]) / 2) * DS;
    }

    // Only where the road before the bend is straight for the whole pocket,
    // and clear of the start.
    let last = this.startS + 60;
    for (const c of this.corners) {
      const from = c.start - 2 * LAY_BY_SETBACK + 3;
      const clear = this.passages.every((p) => from > p.end + 4 || c.start < p.start - 4);
      if (clear && from > last && Math.abs(c.curvature) > 0.015 && c.end < this.finishS) {
        this.layBys.push({ s: c.start - LAY_BY_SETBACK, side: -Math.sign(c.curvature), corner: c });
      }
      last = c.end;
    }
  }

  /** The road at a distance along the pass, m. This is the one place to ask. */
  at(s: number): LinePoint {
    const f = Math.min(Math.max(s / DS, 0), this.count - 1.0001);
    const i = Math.floor(f);
    const t = f - i;
    const mix = (a: Float64Array): number => a[i] + (a[i + 1] - a[i]) * t;
    const h = mix(this.heading);
    return {
      x: mix(this.x),
      y: mix(this.y),
      z: mix(this.z),
      tx: Math.sin(h),
      tz: Math.cos(h),
      curvature: mix(this.curvature),
      grade: mix(this.grade),
    };
  }

  /** Driving habits for a car here: the map's if it has any, otherwise the car's own. */
  pilot(spec: CarSpec): Partial<Gains> | undefined {
    return this.map.pilots?.[spec.id] ?? spec.pilot;
  }

  /** How far inside a tunnel or bridge a place is, m. Negative outside. */
  inside(kind: Passage['kind'], s: number): number {
    return Math.max(...this.passages.map((p) => (p.kind === kind ? Math.min(s - p.start, p.end - s) : -Infinity)), -1e9);
  }

  /** Height of the lake, if there is one. */
  get waterLevel(): number | null {
    const { water } = this.map;
    return water ? Math.min(...this.y) - water.below : null;
  }

  /** Centre line to the guardrail on one side, 1 for left and -1 for right. */
  railAt(s: number, side: number): number {
    for (const l of this.layBys) {
      const from = Math.abs(s - l.s) - LAY_BY_HALF;
      if (from >= LAY_BY_TAPER || l.side !== side) continue;
      const t = Math.min(1, 1 - from / LAY_BY_TAPER);
      return this.rail + LAY_BY_DEPTH * t * t * (3 - 2 * t);
    }
    return this.rail;
  }

  /**
   * Finds the nearest point on the centre line. With a hint, only the stretch
   * around it is searched, so a car can never jump to another leg of the pass.
   */
  locate(x: number, z: number, hint?: number): LinePosition {
    let lo = 0;
    let hi = this.count - 1;
    if (hint !== undefined) {
      lo = Math.max(0, Math.floor(hint / DS) - 14);
      hi = Math.min(this.count - 1, Math.ceil(hint / DS) + 14);
    }
    let best = lo;
    let bestD = Infinity;
    for (let i = lo; i <= hi; i++) {
      const d = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const h = this.heading[best];
    const tx = Math.sin(h);
    const tz = Math.cos(h);
    const dx = x - this.x[best];
    const dz = z - this.z[best];
    const offset = dx * tz - dz * tx;
    // Off the centre line, distance along the road scales with the bend.
    const along = (dx * tx + dz * tz) / Math.max(0.3, 1 - offset * this.curvature[best]);
    const s = best * DS + Math.min(Math.max(along, -DS), DS);
    const p = this.at(s);
    return {
      s: Math.min(Math.max(s, 0), this.length),
      offset: (x - p.x) * p.tz - (z - p.z) * p.tx,
    };
  }

  stand(x: number, z: number, at: Footing): boolean {
    const found = this.locate(x, z, at.s);
    const p = this.at(found.s);
    at.s = found.s;
    at.offset = found.offset;
    at.line = this;
    at.y = p.y;
    at.tx = p.tx;
    at.tz = p.tz;
    at.slope.x = p.tx * p.grade;
    at.slope.z = p.tz * p.grade;
    return Math.abs(at.offset) <= this.rail + LAY_BY_DEPTH + 1;
  }

  wall(x: number, z: number, from: Footing, out: Wall): Wall {
    const at = this.locate(x, z, from.s);
    const road = this.at(at.s);
    const inward = -Math.sign(at.offset);
    out.depth = Math.abs(at.offset) - this.railAt(at.s, -inward);
    out.nx = inward * road.tz;
    out.nz = inward * -road.tx;
    // Solid barriers across the ends.
    const top = at.s < END_GAP;
    const end = top ? END_GAP - at.s : END_GAP - (this.length - at.s);
    if (end > Math.max(out.depth, 0)) {
      out.depth = end;
      out.nx = (top ? 1 : -1) * road.tx;
      out.nz = (top ? 1 : -1) * road.tz;
    }
    return out;
  }

  along(x: number, z: number, from: Footing): number {
    const road = this.at(this.locate(x, z, from.s).s);
    return Math.atan2(road.tx, road.tz);
  }

  rescue(at: Footing): { line: Line; s: number } {
    return { line: this, s: Number.isFinite(at.s) ? at.s : this.startS };
  }

  frame(x: number, z: number, from: Footing, back: number): { x: number; y: number; z: number } {
    const at = this.locate(x, z, from.s - back);
    const limit = this.rail + 0.35;
    const over = at.offset - Math.min(Math.max(at.offset, -limit), limit);
    const p = this.at(at.s);
    return { x: x - p.tz * over, y: p.y, z: z + p.tx * over };
  }

  ahead(from: Footing, distance: number): { tx: number; tz: number } {
    return this.at(from.s + distance);
  }

  get start(): { line: Line; s: number } {
    return { line: this, s: this.startS };
  }

  recover(car: Footing, others: readonly Footing[]): { line: Line; s: number; offset: number; back: boolean } {
    const s = Math.min(Math.max(car.s, this.startS), this.length - 12);
    // The centre line, unless somebody is standing on it.
    const room = (offset: number): number => Math.min(3, ...others.map((o) => Math.hypot((o.s - s) / 2.4, o.offset - offset)));
    const offset = [0, 2.6, -2.6].reduce((best, o) => (room(o) > room(best) + 0.2 ? o : best));
    return { line: this, s, offset, back: false };
  }

  finished(at: Footing): boolean {
    return at.s >= this.finishS;
  }

  progress(at: Footing): number {
    return Math.min(1, Math.max(0, (at.s - this.startS) / (this.finishS - this.startS)));
  }
}
