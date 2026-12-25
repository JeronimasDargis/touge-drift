import type { StreetSpec } from '../maps/spec';
import type { Line, LinePoint, LinePosition } from './place';

/** Spacing of the samples along a street, m. */
export const STEP = 2;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Rounds the corners of a line and lays samples along it at an even spacing. */
export function trace(points: readonly [number, number][], radius: number, loop: boolean, step: number): [number, number][] {
  const out: [number, number][] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (!loop && (i === 0 || i === n - 1)) {
      out.push(p);
      continue;
    }
    const a = points[(i + n - 1) % n];
    const b = points[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ua = [(a[0] - p[0]) / la, (a[1] - p[1]) / la];
    const ub = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
    const angle = Math.acos(clamp(ua[0] * ub[0] + ua[1] * ub[1], -1, 1));
    if (angle > 3.12) {
      out.push(p);
      continue;
    }
    // How far back from the corner the arc starts.
    const back = Math.min(radius / Math.tan(angle / 2), la * 0.499, lb * 0.499);
    const r = back * Math.tan(angle / 2);
    const mid = Math.hypot(ua[0] + ub[0], ua[1] + ub[1]);
    const far = r / Math.sin(angle / 2);
    const cx = p[0] + ((ua[0] + ub[0]) / mid) * far;
    const cz = p[1] + ((ua[1] + ub[1]) / mid) * far;
    const from = Math.atan2(p[1] + ua[1] * back - cz, p[0] + ua[0] * back - cx);
    let turn = Math.atan2(p[1] + ub[1] * back - cz, p[0] + ub[0] * back - cx) - from;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const steps = Math.max(2, Math.ceil((Math.abs(turn) * r) / 1));
    for (let k = 0; k <= steps; k++) {
      const t = from + (turn * k) / steps;
      out.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]);
    }
  }
  if (loop) out.push(out[0]);
  return resample(out, step, loop);
}

/** Even spacing, as near to `step` as fits a whole number of times. */
export function resample(line: readonly [number, number][], step: number, loop: boolean): [number, number][] {
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = at[at.length - 1];
  const n = Math.max(1, Math.round(total / step));
  const out: [number, number][] = [];
  let k = 0;
  for (let i = 0; i <= (loop ? n - 1 : n); i++) {
    const s = (total * i) / n;
    while (k < line.length - 2 && at[k + 1] < s) k++;
    const t = clamp((s - at[k]) / Math.max(1e-9, at[k + 1] - at[k]), 0, 1);
    out.push([line[k][0] + (line[k + 1][0] - line[k][0]) * t, line[k][1] + (line[k + 1][1] - line[k][1]) * t]);
  }
  return out;
}

/** A place on a street: how far along, how far to the left, and how far outside the kerb. */
export interface Near extends LinePosition {
  depth: number;
}

/** One street of the city. */
export class Street implements Line {
  readonly spec: StreetSpec;
  readonly half: number;
  readonly loop: boolean;
  readonly count: number;
  readonly step: number;
  readonly length: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  private readonly height: (x: number, z: number) => number;

  constructor(spec: StreetSpec, height: (x: number, z: number) => number) {
    this.spec = spec;
    this.half = spec.half;
    this.loop = spec.loop ?? false;
    this.height = height;
    const line = trace(spec.points, spec.bend ?? 22, this.loop, STEP);
    this.count = line.length;
    this.x = Float64Array.from(line, (p) => p[0]);
    this.z = Float64Array.from(line, (p) => p[1]);
    this.step = Math.hypot(this.x[1] - this.x[0], this.z[1] - this.z[0]);
    this.length = (this.loop ? this.count : this.count - 1) * this.step;
  }

  private index(i: number): number {
    return this.loop ? ((i % this.count) + this.count) % this.count : clamp(i, 0, this.count - 1);
  }

  /** Height above the ground, for a flyover. */
  lift(s: number): number {
    const { lift } = this.spec;
    if (!lift) return 0;
    const from = clamp((Math.min(s, this.length - s) - lift.flat) / lift.ramp, 0, 1);
    return lift.height * from * from * (3 - 2 * from);
  }

  /** Direction of a sample, from its neighbours. */
  private tangent(i: number): [number, number] {
    const a = this.index(i - 1);
    const b = this.index(i + 1);
    const dx = this.x[b] - this.x[a];
    const dz = this.z[b] - this.z[a];
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  at(s: number): LinePoint {
    const f = this.loop ? s / this.step : clamp(s / this.step, 0, this.count - 1.0001);
    const i = Math.floor(f);
    const t = f - i;
    const a = this.index(i);
    const b = this.index(i + 1);
    const ta = this.tangent(i);
    const tb = this.tangent(i + 1);
    let tx = ta[0] + (tb[0] - ta[0]) * t;
    let tz = ta[1] + (tb[1] - ta[1]) * t;
    const l = Math.hypot(tx, tz);
    tx /= l;
    tz /= l;
    const x = this.x[a] + (this.x[b] - this.x[a]) * t;
    const z = this.z[a] + (this.z[b] - this.z[a]) * t;
    const y = this.height(x, z) + this.lift(s);
    const grade = (this.height(x + tx, z + tz) - this.height(x - tx, z - tz) + this.lift(s + 1) - this.lift(s - 1)) / 2;
    return { x, y, z, tx, tz, curvature: (tb[0] * ta[1] - tb[1] * ta[0]) / this.step, grade };
  }

  /** Nearest place on the street, looking `reach` samples either side of one. */
  near(x: number, z: number, from: number, reach: number, out: Near): Near {
    let best = 0;
    let least = Infinity;
    for (let k = from - reach; k <= from + reach; k++) {
      if (!this.loop && (k < 0 || k >= this.count)) continue;
      const i = this.index(k);
      const d = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2;
      if (d < least) {
        least = d;
        best = k;
      }
    }
    // Then exactly, on whichever neighbouring piece is nearer.
    let s = 0;
    let offset = Infinity;
    let over = 0;
    for (const k of [best - 1, best]) {
      if (!this.loop && (k < 0 || k >= this.count - 1)) continue;
      const a = this.index(k);
      const b = this.index(k + 1);
      const dx = (this.x[b] - this.x[a]) / this.step;
      const dz = (this.z[b] - this.z[a]) / this.step;
      const px = x - this.x[a];
      const pz = z - this.z[a];
      const along = px * dx + pz * dz;
      const t = clamp(along, 0, this.step);
      const gap = Math.hypot(px - dx * t, pz - dz * t);
      if (gap < Math.abs(offset) - 1e-9) {
        offset = gap * (px * dz - pz * dx < 0 ? -1 : 1);
        s = k * this.step + t;
        const last = !this.loop && ((k === 0 && along < 0) || (k === this.count - 2 && along > this.step));
        over = last ? (along < 0 ? -along : along - this.step) : 0;
        if (last) offset = px * dz - pz * dx || 1e-9;
      }
    }
    out.s = this.loop ? ((s % this.length) + this.length) % this.length : s;
    out.offset = offset;
    const side = Math.abs(offset) - this.half;
    // Beyond an open end the street stops square.
    out.depth = over > 0 ? (side > 0 ? Math.hypot(side, over) : over) : side;
    return out;
  }

  locate(x: number, z: number, hint?: number): LinePosition {
    const out: Near = { s: 0, offset: 0, depth: 0 };
    if (hint === undefined) return this.near(x, z, this.count >> 1, (this.count >> 1) + 1, out);
    return this.near(x, z, Math.round(hint / this.step), 10, out);
  }
}
