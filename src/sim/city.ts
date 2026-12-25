import type { CityMap, YardSpec } from '../maps/spec';
import type { Footing, Line, Place, Wall } from './place';
import { STEP, Street, type Near } from './street';

/** How strongly two streets' kerbs round into each other, m. */
const CORNER = 4.6;
/** Size of a square in the lookup grid, m. */
const CELL = 10;
/** Streets further than this above or below a car do not concern it, m. */
const STOREY = 3;
/** Samples either side of a square's nearest one that can matter inside it. */
const REACH = 6;

interface Square {
  /** Pairs of street and nearest sample. */
  streets: [number, number][];
  yards: number[];
}

/** One way out of a junction. */
export interface Edge {
  from: number;
  to: number;
  street: number;
  /** Distance along the street at each end. Past the length on a loop that wraps. */
  start: number;
  end: number;
  length: number;
}

export interface Junction {
  x: number;
  z: number;
  /** The streets that meet here, and how far along each. */
  arms: { street: number; s: number }[];
}

/** A place on the street network. */
export interface Spot {
  street: number;
  s: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** The smaller of two distances, with the corner between them rounded off. */
function blend(a: number, b: number): number {
  const h = Math.max(CORNER - Math.abs(a - b), 0) / CORNER;
  return Math.min(a, b) - h * h * CORNER * 0.25;
}

function box(x: number, z: number, cx: number, cz: number, hx: number, hz: number): number {
  const dx = Math.abs(x - cx) - hx;
  const dz = Math.abs(z - cz) - hz;
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
}

const yardBox = (y: YardSpec, x: number, z: number): number =>
  box(x, z, (y.x[0] + y.x[1]) / 2, (y.z[0] + y.z[1]) / 2, (y.x[1] - y.x[0]) / 2, (y.z[1] - y.z[0]) / 2);

/**
 * A network of streets. Where cars can go is one shape: every street and yard
 * merged, less whatever stands in the yards. Rails, kerbs and pavements are all
 * drawn from the edge of that same shape.
 */
export class City implements Place {
  readonly map: CityMap;
  readonly solid = true;
  readonly streets: Street[] = [];
  readonly junctions: Junction[] = [];
  readonly edges: Edge[] = [];
  /** Edges leaving each junction. */
  readonly exits: Edge[][] = [];
  /** Extent of the drivable area, m. */
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  private readonly wide: number;
  private readonly squares: (Square | undefined)[];
  private readonly probe: Near = { s: 0, offset: 0, depth: 0 };
  /** What the last lookup found: the street most under foot. */
  private found = { street: -1, s: 0, offset: 0, y: 0 };

  constructor(map: CityMap) {
    this.map = map;
    for (const spec of map.streets) this.streets.push(new Street(this.join(spec), this.ground));

    const xs = [...this.streets.flatMap((s) => [...s.x]), ...map.yards.flatMap((y) => y.x)];
    const zs = [...this.streets.flatMap((s) => [...s.z]), ...map.yards.flatMap((y) => y.z)];
    this.x0 = Math.min(...xs) - 40;
    this.x1 = Math.max(...xs) + 40;
    this.z0 = Math.min(...zs) - 40;
    this.z1 = Math.max(...zs) + 40;
    this.wide = Math.ceil((this.x1 - this.x0) / CELL);
    this.squares = new Array(this.wide * Math.ceil((this.z1 - this.z0) / CELL));
    this.sort();
    this.connect();
  }

  /** Height of the bare ground. */
  readonly ground = (_x: number, z: number): number => {
    const { from, to, height } = this.map.hill;
    const t = clamp((z - from) / (to - from), 0, 1);
    return height * t * t * (3 - 2 * t);
  };

  /** Moves the open ends of a street onto the streets already there. */
  private join(spec: CityMap['streets'][number]): CityMap['streets'][number] {
    if (spec.loop) return spec;
    const snap = (p: [number, number]): [number, number] => {
      let least = 14;
      let to = p;
      for (const s of this.streets) {
        const q = s.at(s.locate(p[0], p[1]).s);
        const d = Math.hypot(q.x - p[0], q.z - p[1]);
        if (d >= least) continue;
        least = d;
        to = [q.x, q.z];
      }
      return to;
    };
    const { points } = spec;
    return { ...spec, points: [snap(points[0]), ...points.slice(1, -1), snap(points[points.length - 1])] };
  }

  /** Notes which streets and yards can matter in each square of the grid. */
  private sort(): void {
    const note = (cx: number, cz: number): Square => {
      const k = cz * this.wide + cx;
      return (this.squares[k] ??= { streets: [], yards: [] });
    };
    const rows = this.squares.length / this.wide;
    this.streets.forEach((street, id) => {
      const near = new Map<number, [number, number]>();
      const spread = Math.ceil((street.half + 16 + CELL) / CELL);
      for (let i = 0; i < street.count; i++) {
        const gx = Math.floor((street.x[i] - this.x0) / CELL);
        const gz = Math.floor((street.z[i] - this.z0) / CELL);
        for (let cz = Math.max(0, gz - spread); cz <= Math.min(rows - 1, gz + spread); cz++) {
          for (let cx = Math.max(0, gx - spread); cx <= Math.min(this.wide - 1, gx + spread); cx++) {
            const d = Math.hypot(this.x0 + (cx + 0.5) * CELL - street.x[i], this.z0 + (cz + 0.5) * CELL - street.z[i]);
            const k = cz * this.wide + cx;
            const had = near.get(k);
            if (d < street.half + 16 + CELL * 0.71 && (!had || d < had[1])) near.set(k, [i, d]);
          }
        }
      }
      for (const [k, [i]] of near) note(k % this.wide, Math.floor(k / this.wide)).streets.push([id, i]);
    });
    this.map.yards.forEach((yard, id) => {
      for (let cz = 0; cz < rows; cz++) {
        for (let cx = 0; cx < this.wide; cx++) {
          if (yardBox(yard, this.x0 + (cx + 0.5) * CELL, this.z0 + (cz + 0.5) * CELL) < 16 + CELL) note(cx, cz).yards.push(id);
        }
      }
    });
  }

  private square(x: number, z: number): Square | undefined {
    const cx = Math.floor((x - this.x0) / CELL);
    const cz = Math.floor((z - this.z0) / CELL);
    return cx >= 0 && cx < this.wide ? this.squares[cz * this.wide + cx] : undefined;
  }

  /**
   * How far a point is outside the drivable area, m, negative inside, for
   * somebody at height y. Also notes the street most under foot.
   */
  depth(x: number, z: number, y: number): number {
    const square = this.square(x, z);
    const { found } = this;
    found.street = -1;
    if (!square) return 20;
    const ground = this.ground(x, z);
    let d = 20;
    let most = Infinity;
    for (const [id, i] of square.streets) {
      const street = this.streets[id];
      const at = street.near(x, z, i, REACH, this.probe);
      const level = ground + (street.spec.lift ? street.lift(at.s) : 0);
      if (Math.abs(level - y) > STOREY) continue;
      // A yard's lanes are only for planning along.
      if (street.spec.kind !== 'lane') d = blend(d, at.depth);
      if (at.depth < most) {
        most = at.depth;
        found.street = id;
        found.s = at.s;
        found.offset = at.offset;
        found.y = level;
      }
    }
    if (Math.abs(ground - y) < STOREY) {
      for (const id of square.yards) {
        const yard = this.map.yards[id];
        d = blend(d, yardBox(yard, x, z));
        for (const b of yard.blocks) d = Math.max(d, -box(x, z, b.x, b.z, b.hx, b.hz));
      }
    }
    return d;
  }

  stand(x: number, z: number, at: Footing): boolean {
    const d = this.depth(x, z, at.y);
    const { street, s, offset, y } = this.found;
    if (street < 0) return false;
    const here = this.streets[street];
    // On a planned route, that is what distance is measured along.
    if (at.line instanceof Street) {
      at.line = here;
      at.s = s;
      at.offset = offset;
    } else {
      const own = at.line.locate(x, z, at.s);
      at.s = own.s;
      at.offset = own.offset;
    }
    const p = here.at(s);
    // Beyond a flyover's own edge there is only the ground to stand on.
    at.y = y;
    at.tx = p.tx;
    at.tz = p.tz;
    const climb = here.spec.lift ? here.lift(s + 1) - here.lift(s - 1) : 0;
    at.slope.x = (this.ground(x + 1, z) - this.ground(x - 1, z) + climb * p.tx) / 2;
    at.slope.z = (this.ground(x, z + 1) - this.ground(x, z - 1) + climb * p.tz) / 2;
    return d < 4;
  }

  wall(x: number, z: number, from: { y: number }, out: Wall): Wall {
    out.depth = this.depth(x, z, from.y);
    if (out.depth > -2) {
      const e = 0.05;
      const gx = this.depth(x + e, z, from.y) - this.depth(x - e, z, from.y);
      const gz = this.depth(x, z + e, from.y) - this.depth(x, z - e, from.y);
      const l = Math.hypot(gx, gz) || 1;
      out.nx = -gx / l;
      out.nz = -gz / l;
    }
    return out;
  }

  along(_x: number, _z: number, _from: Footing, wall: Wall): number {
    return Math.atan2(-wall.nz, wall.nx);
  }

  rescue(at: Footing): { line: Line; s: number } {
    const { street, s } = this.nearest(at.line.at(at.s).x, at.line.at(at.s).z, at.y);
    return { line: this.streets[street], s };
  }

  /** The street nearest a point, at about the same height if there is one. */
  nearest(x: number, z: number, y: number, lanes = true): Spot {
    let best = { street: 0, s: 0 };
    let least = Infinity;
    this.streets.forEach((street, id) => {
      if (!lanes && street.spec.kind === 'lane') return;
      const at = street.locate(x, z);
      const p = street.at(at.s);
      const d = Math.hypot(p.x - x, p.z - z) + Math.max(0, Math.abs(p.y - y) - 1) * 8;
      if (d < least) {
        least = d;
        best = { street: id, s: at.s };
      }
    });
    return best;
  }

  frame(x: number, z: number, from: Footing): { x: number; y: number; z: number } {
    // A few short steps back towards the road, whatever the shape of the wall.
    const wall: Wall = { depth: 0, nx: 0, nz: 0 };
    for (let k = 0; k < 4; k++) {
      this.wall(x, z, from, wall);
      const over = wall.depth + 0.45;
      if (over <= 0) break;
      x += wall.nx * over;
      z += wall.nz * over;
    }
    this.depth(x, z, from.y);
    return { x, y: this.found.street < 0 ? from.y : this.found.y, z };
  }

  ahead(): null {
    return null;
  }

  get start(): { line: Line; s: number } {
    const { street, s } = this.map.start;
    return { line: this.streets.find((k) => k.spec.name === street)!, s };
  }

  recover(car: Footing & { car: { state: { x: number; z: number; yaw: number } } }, others: readonly Footing[]): { line: Line; s: number; offset: number; back: boolean } {
    const { x, z, yaw } = car.car.state;
    const { street, s: near } = this.nearest(x, z, car.y);
    const line = this.streets[street];
    // The nearest place in the street with nobody standing on it.
    let best = { s: near, offset: 0, d: -Infinity };
    for (const ds of [0, 7, -7, 14, -14]) {
      for (const offset of [0, 2.4, -2.4]) {
        const s = line.loop ? near + ds : clamp(near + ds, 0, line.length);
        const p = line.at(s);
        const px = p.x + p.tz * offset;
        const pz = p.z - p.tx * offset;
        const room = Math.min(5, ...others.map((o) => ('car' in o ? Math.hypot((o as typeof car).car.state.x - px, (o as typeof car).car.state.z - pz) : 5)));
        if (this.depth(px, pz, p.y) > -1.5) continue;
        const d = room * 3 - Math.abs(ds) * 0.3 - Math.abs(offset);
        if (d > best.d) best = { s, offset, d };
      }
    }
    const p = line.at(best.s);
    return { line, s: best.s, offset: best.offset, back: p.tx * Math.sin(yaw) + p.tz * Math.cos(yaw) < 0 };
  }

  finished(): boolean {
    return false;
  }

  progress(): null {
    return null;
  }

  /** The name of the street or yard a car is in. */
  where(at: Footing & { car: { state: { x: number; z: number } } }): string {
    const { x, z } = at.car.state;
    const { street } = this.nearest(x, z, at.y);
    const { name, kind } = this.streets[street].spec;
    const yard = this.map.yards.find((y) => yardBox(y, x, z) < 0);
    if (yard && at.y - this.ground(x, z) < STOREY) return yard.name;
    // Long streets are laid in two pieces.
    return kind === 'lane' ? name : name.replace(/ (north|south|east|west)$/, '');
  }

  /** Whether nothing solid stands between two points on the same level. */
  clear(ax: number, az: number, ay: number, bx: number, bz: number, by: number, margin = 0): boolean {
    if (Math.abs(ay - by) > STOREY + 1) return false;
    const far = Math.hypot(bx - ax, bz - az);
    let t = 0;
    while (t < far) {
      const k = t / far;
      const d = this.depth(ax + (bx - ax) * k, az + (bz - az) * k, ay + (by - ay) * k);
      if (d > -margin) return false;
      t += Math.max(1, -d - margin);
    }
    return true;
  }

  /** Finds where streets cross or end on one another, and links them up. */
  private connect(): void {
    const { streets, junctions } = this;
    const lift = (id: number, s: number): number => streets[id].lift(s);
    const add = (x: number, z: number, a: Spot, b: Spot): void => {
      if (Math.abs(lift(a.street, a.s) - lift(b.street, b.s)) > STOREY) return;
      let j = junctions.find((n) => Math.hypot(n.x - x, n.z - z) < 7);
      if (!j) junctions.push((j = { x, z, arms: [] }));
      for (const arm of [a, b]) {
        const had = j.arms.find((k) => k.street === arm.street && Math.abs(k.s - arm.s) < 9);
        if (!had) j.arms.push({ ...arm });
      }
    };
    streets.forEach((a, i) => {
      if (!a.loop) {
        for (const s of [0, a.length]) {
          const p = a.at(s);
          let best: { b: Spot; d: number } | null = null;
          streets.forEach((b, k) => {
            if (k === i) return;
            const at = b.locate(p.x, p.z);
            const q = b.at(at.s);
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (d < 3 && (!best || d < best.d) && Math.abs(b.lift(at.s)) < STOREY) best = { b: { street: k, s: at.s }, d };
          });
          const hit = best as { b: Spot; d: number } | null;
          if (hit) add(p.x, p.z, { street: i, s }, hit.b);
        }
      }
      for (let k = i + 1; k < streets.length; k++) {
        const b = streets[k];
        const n = a.loop ? a.count : a.count - 1;
        const m = b.loop ? b.count : b.count - 1;
        for (let u = 0; u < n; u++) {
          const u1 = (u + 1) % a.count;
          for (let v = 0; v < m; v++) {
            if (Math.abs(a.x[u] - b.x[v]) > 2 * STEP + 1 || Math.abs(a.z[u] - b.z[v]) > 2 * STEP + 1) continue;
            const v1 = (v + 1) % b.count;
            const rx = a.x[u1] - a.x[u];
            const rz = a.z[u1] - a.z[u];
            const qx = b.x[v1] - b.x[v];
            const qz = b.z[v1] - b.z[v];
            const det = rx * qz - rz * qx;
            if (Math.abs(det) < 1e-9) continue;
            const t = ((b.x[v] - a.x[u]) * qz - (b.z[v] - a.z[u]) * qx) / det;
            const w = ((b.x[v] - a.x[u]) * rz - (b.z[v] - a.z[u]) * rx) / det;
            if (t < 0 || t > 1 || w < 0 || w > 1) continue;
            add(a.x[u] + rx * t, a.z[u] + rz * t, { street: i, s: (u + t) * a.step }, { street: k, s: (v + w) * b.step });
          }
        }
      }
    });

    junctions.forEach(() => this.exits.push([]));
    streets.forEach((street, id) => {
      const stops = junctions
        .flatMap((j, n) => j.arms.filter((a) => a.street === id).map((a) => ({ n, s: a.s })))
        .sort((a, b) => a.s - b.s);
      if (street.loop && stops.length) stops.push({ n: stops[0].n, s: stops[0].s + street.length });
      for (let k = 1; k < stops.length; k++) {
        const a = stops[k - 1];
        const b = stops[k];
        const length = b.s - a.s;
        const there: Edge = { from: a.n, to: b.n, street: id, start: a.s, end: b.s, length };
        const back: Edge = { from: b.n, to: a.n, street: id, start: b.s, end: a.s, length };
        this.edges.push(there, back);
        this.exits[a.n].push(there);
        this.exits[b.n].push(back);
      }
    });
  }

  /** The stretch of street between two junctions that a spot is on, in both directions. */
  stretch(at: Spot): Edge[] {
    const { length, loop } = this.streets[at.street];
    return this.edges.filter((e) => {
      if (e.street !== at.street) return false;
      // A hair over, so the very end of a street still belongs to something.
      const lo = Math.min(e.start, e.end) - 0.01;
      const hi = Math.max(e.start, e.end) + 0.01;
      return (at.s >= lo && at.s <= hi) || (loop && at.s + length >= lo && at.s + length <= hi);
    });
  }
}
