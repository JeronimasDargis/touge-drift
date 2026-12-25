import type { City, Edge, Spot } from './city';
import type { Line, LinePoint, LinePosition, Wall } from './place';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Samples 1 m apart that a car can follow. */
abstract class Path implements Line {
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly z: number[] = [];
  /** Distance to the first sample. A trail forgets its oldest part. */
  protected first = 0;

  get length(): number {
    return this.first + this.x.length - 1;
  }

  at(s: number): LinePoint {
    const n = this.x.length;
    const f = clamp(s - this.first, 0, Math.max(0, n - 1.0001));
    const i = Math.floor(f);
    const t = f - i;
    const pick = (a: number[], k: number): number => a[clamp(k, 0, n - 1)];
    const mix = (a: number[]): number => pick(a, i) + (pick(a, i + 1) - pick(a, i)) * t;
    // Taken over a few metres, so small wobbles do not read as bends.
    const way = (from: number, to: number): [number, number, number] => {
      const dx = pick(this.x, to) - pick(this.x, from);
      const dz = pick(this.z, to) - pick(this.z, from);
      const l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l, l];
    };
    const [tx, tz, l] = way(i - 1, i + 2);
    const a = way(i - 3, i);
    const b = way(i + 1, i + 4);
    const inside = i > 3 && i < n - 5;
    const curvature = inside ? Math.asin(clamp(a[1] * b[0] - a[0] * b[1], -1, 1)) / 4 : 0;
    // Past the end, carry straight on.
    const over = Math.max(0, s - this.length);
    return {
      x: mix(this.x) + tx * over,
      y: mix(this.y),
      z: mix(this.z) + tz * over,
      tx,
      tz,
      curvature,
      grade: (pick(this.y, i + 2) - pick(this.y, i - 1)) / l,
    };
  }

  /** A way can cross itself, so say roughly where to look if it is known. */
  locate(x: number, z: number, hint?: number): LinePosition {
    const n = this.x.length;
    const lo = hint === undefined ? 0 : clamp(Math.floor(hint - this.first) - 14, 0, n - 1);
    const hi = hint === undefined ? n - 1 : clamp(Math.ceil(hint - this.first) + 14, 0, n - 1);
    let best = lo;
    let least = Infinity;
    for (let i = lo; i <= hi; i++) {
      const d = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2;
      if (d < least) {
        least = d;
        best = i;
      }
    }
    const p = this.at(this.first + best);
    const dx = x - p.x;
    const dz = z - p.z;
    return { s: this.first + best + clamp(dx * p.tx + dz * p.tz, -0.5, 0.5), offset: dx * p.tz - dz * p.tx };
  }
}

/** Room a planned route leaves between the middle of the car and a wall, m. */
const ROOM = 1.9;
/** How much of a route is worth fine-tuning before it is planned again, m. */
const WORKED = 190;
const wall: Wall = { depth: 0, nx: 0, nz: 0 };

/** A planned way through the streets, with the corners opened out for driving. */
export class Route extends Path {
  constructor(points: { x: number; y: number; z: number; half: number }[], city: City) {
    super();
    // To even metres first.
    const raw: typeof points = [points[0]];
    let carry = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      for (carry += l; carry >= 1; carry -= 1) {
        const t = clamp(1 - (carry - 1) / Math.max(l, 1e-6), 0, 1);
        raw.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, half: a.half });
      }
    }
    // Averaging over a window cuts each corner, more where the street is wide.
    let line = raw;
    for (let pass = 0; pass < 2; pass++) {
      line = line.map((p, i) => {
        const r = Math.min(Math.round(6.5 + p.half), i, line.length - 1 - i);
        let x = 0;
        let y = 0;
        let z = 0;
        for (let k = i - r; k <= i + r; k++) {
          x += line[k].x;
          y += line[k].y;
          z += line[k].z;
        }
        const n = 2 * r + 1;
        return { x: x / n, y: y / n, z: z / n, half: p.half };
      });
    }
    this.widen(line, city);
    // Moving the points about has bunched them up, and drivers count on even metres.
    let left = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      for (; left < l; left += 1) {
        const t = left / l;
        this.x.push(a.x + (b.x - a.x) * t);
        this.y.push(a.y + (b.y - a.y) * t);
        this.z.push(a.z + (b.z - a.z) * t);
      }
      left -= l;
    }
  }

  /**
   * Spreads each bend over as much road as there is: in from the outside,
   * across the apex and out again. Every point is pulled to where the ones
   * around it would put a smooth curve, then kept clear of the walls.
   */
  private widen(line: { x: number; y: number; z: number }[], city: City): void {
    const n = Math.min(line.length, WORKED);
    for (const [reach, times] of [[9, 14], [5, 10], [2, 6]]) {
      for (let k = 0; k < times; k++) {
        for (let i = 2; i < n - 2; i++) {
          const r = Math.min(reach, i >> 1, (n - 1 - i) >> 1);
          const [a, b, p, c, d] = [line[i - 2 * r], line[i - r], line[i], line[i + r], line[i + 2 * r]];
          p.x += ((4 * (b.x + c.x) - a.x - d.x) / 6 - p.x) * 0.6;
          p.z += ((4 * (b.z + c.z) - a.z - d.z) / 6 - p.z) * 0.6;
        }
        if (k % 2 === 0 && k < times - 1) continue;
        for (let i = 1; i < n - 1; i++) {
          const p = line[i];
          city.wall(p.x, p.z, p, wall);
          const over = wall.depth + ROOM;
          if (over <= 0) continue;
          p.x += wall.nx * over;
          p.z += wall.nz * over;
        }
      }
    }
  }
}

/** Where the player has just been. Whoever is on their tail can follow it exactly. */
export class Trail extends Path {
  private static readonly KEEP = 170;

  clear(x: number, y: number, z: number): void {
    this.x.length = this.y.length = this.z.length = 0;
    this.first = 0;
    this.x.push(x);
    this.y.push(y);
    this.z.push(z);
  }

  note(x: number, y: number, z: number): void {
    const n = this.x.length;
    const dx = x - this.x[n - 1];
    const dz = z - this.z[n - 1];
    const d = Math.hypot(dx, dz);
    if (d < 1) return;
    if (d > 25) return this.clear(x, y, z);
    for (let k = 1; k <= d; k++) {
      this.x.push(this.x[n - 1] + (dx * k) / d);
      this.y.push(this.y[n - 1] + ((y - this.y[n - 1]) * k) / d);
      this.z.push(this.z[n - 1] + (dz * k) / d);
    }
    const spare = this.x.length - Trail.KEEP;
    if (spare > 40) {
      this.x.splice(0, spare);
      this.y.splice(0, spare);
      this.z.splice(0, spare);
      this.first += spare;
    }
  }

  /** The most recent place on the trail within reach of a point, or null. */
  join(x: number, y: number, z: number, reach: number): number | null {
    for (let i = this.x.length - 1; i >= 0; i--) {
      if (Math.hypot(x - this.x[i], z - this.z[i]) < reach && Math.abs(y - this.y[i]) < 2.5) {
        // On to the closest point of that pass by.
        while (i > 0 && Math.hypot(x - this.x[i - 1], z - this.z[i - 1]) < Math.hypot(x - this.x[i], z - this.z[i])) i--;
        return this.first + i;
      }
    }
    return null;
  }
}

/** Missing a turn it was going too fast for costs a car about this much, m. */
const TOO_FAST = 90;
/** What turning round in the street counts as, m. */
const TURN_ROUND = 70;

/**
 * The quickest way from where a car is, facing the way it does, to a spot on
 * the network. The route carries on past it, so there is always road ahead.
 */
export function plan(city: City, from: Spot, yaw: number, to: Spot, beyond = 90, speed = 0): Route {
  const facing = (e: Edge, s: number): number => {
    const p = city.streets[e.street].at(s);
    const way = Math.sign(e.end - e.start);
    return (p.tx * Math.sin(yaw) + p.tz * Math.cos(yaw)) * way;
  };
  /** Distance along a stretch to a spot on it, allowing for loops that wrap. */
  const along = (e: Edge, s: number): number => {
    const { length, loop } = city.streets[e.street];
    const lo = Math.min(e.start, e.end);
    const hi = Math.max(e.start, e.end);
    const at = loop && s < lo && s + length <= hi ? s + length : s;
    return Math.abs(at - e.start);
  };
  /** How sharply one stretch turns into the next: 0 straight on, 1 square, 2 right back. */
  const bend = (e: Edge, f: Edge): number => {
    const p = city.streets[e.street].at(e.end);
    const q = city.streets[f.street].at(f.start);
    return 1 - (p.tx * q.tx + p.tz * q.tz) * Math.sign(e.end - e.start) * Math.sign(f.end - f.start);
  };
  const n = city.junctions.length;
  const cost = new Array<number>(n).fill(Infinity);
  const by = new Array<Edge | null>(n).fill(null);
  /** Reached straight from the start, with nothing before it. */
  const opening = new Array<boolean>(n).fill(false);
  const done = new Array<boolean>(n).fill(false);
  const starts = city.stretch(from);
  const ends = city.stretch(to);

  let best: { cost: number; last: Edge; direct: boolean } | null = null;
  for (const e of starts) {
    const turn = facing(e, from.s) < -0.3 ? TURN_ROUND + speed * 6 : 0;
    const here = along(e, from.s);
    for (const f of ends) {
      if (f !== e) continue;
      const there = along(f, to.s) - here;
      if (there >= -2 && (!best || there + turn < best.cost)) best = { cost: Math.max(0, there) + turn, last: e, direct: true };
    }
    const c = e.length - here + turn;
    if (c < cost[e.to]) {
      cost[e.to] = c;
      by[e.to] = e;
      opening[e.to] = true;
    }
  }
  for (;;) {
    let at = -1;
    for (let i = 0; i < n; i++) if (!done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;
    if (at < 0 || (best && cost[at] >= best.cost)) break;
    done[at] = true;
    const came = by[at];
    // A turn just ahead is no use to a car going too fast to take it.
    const rushed = opening[at] && speed * speed > 110 + 13 * Math.max(0, cost[at] - 6);
    for (const e of city.exits[at]) {
      const back = (rushed && came ? TOO_FAST * Math.min(1, bend(came, e)) : 0) + (came && e.street === came.street && e.start === came.end && e.end === came.start ? TURN_ROUND : 0);
      if (ends.includes(e)) {
        const c = cost[at] + back + along(e, to.s);
        if (!best || c < best.cost) best = { cost: c, last: e, direct: false };
      }
      if (cost[at] + e.length + back < cost[e.to]) {
        cost[e.to] = cost[at] + e.length + back;
        by[e.to] = e;
        opening[e.to] = false;
      }
    }
  }

  // Back through the junctions to where it started.
  const chain: Edge[] = [];
  if (best) {
    chain.push(best.last);
    let at = best.direct ? -1 : best.last.from;
    while (at >= 0 && by[at]) {
      chain.push(by[at]!);
      at = opening[at] ? -1 : by[at]!.from;
    }
  } else if (starts[0]) chain.push(starts[0]);
  chain.reverse();

  // Then on, as straight as the streets allow.
  let left = beyond;
  let last = chain[chain.length - 1];
  if (last && best) left += along(last, to.s) - last.length;
  while (last && left > 0 && chain.length < 60) {
    const p = city.streets[last.street].at(last.end);
    const way = Math.sign(last.end - last.start);
    let on: Edge | null = null;
    let least = -2;
    for (const e of city.exits[last.to]) {
      if (e.street === last.street && e.start === last.end && e.end === last.start) continue;
      const q = city.streets[e.street].at(e.start);
      const straight = (p.tx * q.tx + p.tz * q.tz) * way * Math.sign(e.end - e.start);
      if (straight > least) {
        least = straight;
        on = e;
      }
    }
    if (!on) break;
    chain.push(on);
    left -= on.length;
    last = on;
  }

  const points: { x: number; y: number; z: number; half: number }[] = [];
  chain.forEach((e, k) => {
    const street = city.streets[e.street];
    const way = Math.sign(e.end - e.start);
    const skip = k === 0 ? Math.max(0, along(e, from.s) - 6) : 0;
    for (let d = skip; d < e.length; d += 2) points.push({ ...street.at(e.start + way * d), half: street.half });
    if (k === chain.length - 1) points.push({ ...street.at(e.end), half: street.half });
  });
  return new Route(points, city);
}
