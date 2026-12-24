import type { Slope } from './car';

/** Tarmac half width and where the guardrail stands, from the centre line. */
export const ROAD_HALF = 4.6;
export const RAIL_OFFSET = 5.9;
/** Spacing of the centre line samples, m. */
export const DS = 1;

export type SectionKind = 'straight' | 'sweeper' | 'hairpin';

interface Section {
  kind: SectionKind;
  length: number;
  /** Positive bends left, negative bends right. Radians per metre. */
  curvature: number;
  /** Rise per metre. Negative goes downhill. */
  grade: number;
}

const straight = (length: number, grade: number): Section => ({
  kind: 'straight',
  length,
  curvature: 0,
  grade,
});

const bend = (degrees: number, radius: number, grade: number): Section => ({
  kind: radius < 26 ? 'hairpin' : 'sweeper',
  length: (Math.abs(degrees) * Math.PI * radius) / 180,
  curvature: Math.sign(degrees) / radius,
  grade,
});

/**
 * The pass, top to bottom. Degrees are positive to the left.
 * Opens with fast sweepers, drops through stacked hairpins, runs over a short
 * crest and finishes with a linked set of esses.
 */
const PASS: Section[] = [
  straight(95, -0.03),
  bend(38, 75, -0.05),
  straight(25, -0.06),
  bend(-62, 58, -0.06),
  straight(45, -0.07),
  bend(30, 90, -0.07),
  straight(35, -0.07),
  bend(-172, 17.5, -0.045),
  straight(55, -0.075),
  bend(24, 70, -0.07),
  bend(-24, 70, -0.07),
  straight(35, -0.075),
  bend(176, 17, -0.045),
  straight(62, -0.075),
  bend(-20, 85, -0.07),
  straight(48, -0.075),
  bend(-168, 18.5, -0.045),
  straight(40, -0.07),
  bend(38, 50, -0.06),
  straight(18, -0.05),
  bend(-46, 46, -0.05),
  straight(30, -0.06),
  bend(174, 18, -0.045),
  straight(50, -0.05),
  bend(40, 80, 0.0),
  straight(60, 0.045),
  bend(-55, 62, 0.03),
  straight(40, -0.04),
  bend(48, 42, -0.07),
  bend(-64, 38, -0.07),
  bend(58, 40, -0.07),
  bend(-40, 48, -0.065),
  straight(45, -0.07),
  bend(-150, 20, -0.045),
  straight(50, -0.07),
  bend(70, 55, -0.06),
  straight(60, -0.05),
  bend(140, 22, -0.04),
  straight(60, -0.05),
  bend(-45, 80, -0.03),
  straight(130, -0.01),
];

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  /** Unit direction of travel. Left is (tz, -tx). */
  tx: number;
  tz: number;
  /** Positive bends left, 1/m. */
  curvature: number;
  /** Rise per metre. Negative goes downhill. */
  grade: number;
  /** Centre line to the edge of the tarmac, and to the guardrail away from lay-bys, m. */
  halfWidth: number;
  railOffset: number;
}

export interface TrackPosition {
  /** Distance along the centre line, m. */
  s: number;
  /** Offset from the centre line, positive to the left. */
  offset: number;
}

export interface Corner {
  kind: SectionKind;
  start: number;
  end: number;
  curvature: number;
}

/** A pocket in the guardrail beside a bend, deep enough to park in. */
export interface LayBy {
  /** Middle of the pocket. */
  s: number;
  /** 1 on the left of the road, -1 on the right. */
  side: number;
  corner: Corner;
}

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

export class Track {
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

  /** Where the run starts, and where the clock stops. */
  readonly startS = 24;
  readonly finishS: number;

  constructor(sections: Section[] = PASS) {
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
      if (from > last && Math.abs(c.curvature) > 0.015 && c.end < this.finishS) {
        this.layBys.push({ s: c.start - LAY_BY_SETBACK, side: -Math.sign(c.curvature), corner: c });
      }
      last = c.end;
    }
  }

  /** The road at a distance along the pass, m. This is the one place to ask. */
  at(s: number): TrackPoint {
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
      halfWidth: ROAD_HALF,
      railOffset: RAIL_OFFSET,
    };
  }

  /** Centre line to the guardrail on one side, 1 for left and -1 for right. */
  railAt(s: number, side: number): number {
    for (const l of this.layBys) {
      const from = Math.abs(s - l.s) - LAY_BY_HALF;
      if (from >= LAY_BY_TAPER || l.side !== side) continue;
      const t = Math.min(1, 1 - from / LAY_BY_TAPER);
      return RAIL_OFFSET + LAY_BY_DEPTH * t * t * (3 - 2 * t);
    }
    return RAIL_OFFSET;
  }

  /**
   * Finds the nearest point on the centre line. With a hint, only the stretch
   * around it is searched, so a car can never jump to another leg of the pass.
   */
  locate(x: number, z: number, hint?: number): TrackPosition {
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

  slopeAt(s: number, out: Slope): Slope {
    const p = this.at(s);
    out.x = p.tx * p.grade;
    out.z = p.tz * p.grade;
    return out;
  }
}
