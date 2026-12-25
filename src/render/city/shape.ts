import * as THREE from 'three';
import type { City } from '../../sim/city';

/** Size of a square when tracing the edge of the streets, m. */
const CELL = 2;
/** Everything is split into squares this big, so what is off screen can be skipped, m. */
const CHUNK = 130;

export type Point = [number, number];

/** Loose triangles with whatever goes on them. */
export class Soup {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /**
   * Four corners, bottom left, bottom right, top right and top left as seen
   * from the front, with the texture stretched between two of them.
   */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], colour?: THREE.Color, [u0, v0, u1, v1] = [0, 0, 1, 1]): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n) || 1;
    const corners: [readonly number[], number, number][] = [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [d, u0, v1]];
    for (const [p, u, v] of corners) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0] / l, n[1] / l, n[2] / l);
      this.uv.push(u, v);
      if (colour) this.col.push(colour.r, colour.g, colour.b);
    }
  }

  /** An upright box, facing any way. `along` is the direction of its width. */
  box(x: number, z: number, [tx, tz]: Point, wide: number, deep: number, y0: number, y1: number, colour?: THREE.Color): void {
    const at = (w: number, d: number, y: number): number[] => [x + tx * w + tz * d, y, z + tz * w - tx * d];
    const w = wide / 2;
    const d = deep / 2;
    this.quad(at(w, -d, y0), at(-w, -d, y0), at(-w, -d, y1), at(w, -d, y1), colour);
    this.quad(at(-w, d, y0), at(w, d, y0), at(w, d, y1), at(-w, d, y1), colour);
    this.quad(at(w, d, y0), at(w, -d, y0), at(w, -d, y1), at(w, d, y1), colour);
    this.quad(at(-w, -d, y0), at(-w, d, y0), at(-w, d, y1), at(-w, -d, y1), colour);
    this.quad(at(-w, d, y1), at(w, d, y1), at(w, -d, y1), at(-w, -d, y1), colour);
    this.quad(at(-w, -d, y0), at(w, -d, y0), at(w, d, y0), at(-w, d, y0), colour);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** One material's triangles, sorted into squares of the map. */
export class Tiles {
  private readonly soups = new Map<string, Soup>();

  at(x: number, z: number): Soup {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let s = this.soups.get(key);
    if (!s) this.soups.set(key, (s = new Soup()));
    return s;
  }

  addTo(group: THREE.Group, material: THREE.Material, shadow: 'none' | 'catch' | 'both' = 'catch'): void {
    for (const s of this.soups.values()) {
      const mesh = new THREE.Mesh(s.geometry(), material);
      mesh.receiveShadow = shadow !== 'none';
      mesh.castShadow = shadow === 'both';
      group.add(mesh);
    }
  }
}

/** The edge of the streets at ground level, read off a grid once and then drawn from. */
export class Outline {
  readonly x0: number;
  readonly z0: number;
  readonly nx: number;
  readonly nz: number;
  private readonly depth: Float32Array;

  constructor(city: City) {
    this.x0 = city.x0;
    this.z0 = city.z0;
    this.nx = Math.ceil((city.x1 - city.x0) / CELL) + 1;
    this.nz = Math.ceil((city.z1 - city.z0) / CELL) + 1;
    this.depth = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++) {
      const z = this.z0 + j * CELL;
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i * CELL;
        // Never exactly on a line, which would hide it between two squares.
        this.depth[j * this.nx + i] = city.depth(x, z, city.ground(x, z)) + 1e-3;
      }
    }
  }

  /** Calls back with the part of every square whose distance from the kerb is between two values. */
  band(lo: number, hi: number, each: (shape: Point[]) => void): void {
    this.cells((corners, values) => {
      if (Math.max(...values) <= lo || Math.min(...values) >= hi) return;
      let shape = cut(corners, values, lo, 1).shape;
      if (Math.max(...values) > hi) {
        // Distances at the new corners, by the same straight-line reading.
        const at = shape.map((p) => blendAt(p, corners, values));
        shape = cut(shape, at, hi, -1).shape;
      }
      if (shape.length > 2) each(shape);
    });
  }

  /** Unbroken lines at one distance from the kerb, with the streets on their left. */
  lines(level: number): Point[][] {
    const next = new Map<string, { to: Point; from: Point }>();
    const key = (p: Point): string => `${Math.round(p[0] * 200)},${Math.round(p[1] * 200)}`;
    this.cells((corners, values) => {
      if (Math.max(...values) <= level || Math.min(...values) >= level) return;
      const { entry, exit } = cut(corners, values, level, 1);
      if (entry && exit && key(entry) !== key(exit)) next.set(key(exit), { from: exit, to: entry });
    });
    const ends = new Set([...next.values()].map((s) => key(s.to)));
    const out: Point[][] = [];
    // Open lines first, from their loose ends, then whatever goes round.
    for (const start of [...[...next.keys()].filter((k) => !ends.has(k)), ...next.keys()]) {
      let step = next.get(start);
      if (!step) continue;
      const line: Point[] = [step.from];
      let k = start;
      while (step) {
        next.delete(k);
        line.push(step.to);
        k = key(step.to);
        step = next.get(k);
      }
      out.push(tidy(line));
    }
    return out;
  }

  private cells(each: (corners: Point[], values: number[]) => void): void {
    const { depth, nx } = this;
    for (let j = 0; j < this.nz - 1; j++) {
      const z = this.z0 + j * CELL;
      for (let i = 0; i < nx - 1; i++) {
        const x = this.x0 + i * CELL;
        const k = j * nx + i;
        each(
          [[x, z], [x, z + CELL], [x + CELL, z + CELL], [x + CELL, z]],
          [depth[k], depth[k + nx], depth[k + nx + 1], depth[k + 1]],
        );
      }
    }
  }
}

/** Reads a distance inside a square from its corners. */
function blendAt(p: Point, corners: Point[], v: number[]): number {
  const u = (p[0] - corners[0][0]) / CELL;
  const w = (p[1] - corners[0][1]) / CELL;
  return (v[0] * (1 - w) + v[1] * w) * (1 - u) + (v[3] * (1 - w) + v[2] * w) * u;
}

/** Keeps the side of a shape above (1) or below (-1) a level, and says where the cut runs. */
function cut(shape: Point[], values: number[], level: number, side: 1 | -1): { shape: Point[]; entry?: Point; exit?: Point } {
  const out: Point[] = [];
  let entry: Point | undefined;
  let exit: Point | undefined;
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    const a = (values[i] - level) * side;
    const b = (values[(i + 1) % shape.length] - level) * side;
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) {
      const t = a / (a - b);
      const at: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      out.push(at);
      if (a >= 0) exit = at;
      else entry = at;
    }
  });
  return { shape: out, entry, exit };
}

/** Drops points that lie on the straight between their neighbours. */
function tidy(line: Point[]): Point[] {
  const out: Point[] = [line[0]];
  let from = 0;
  for (let i = 2; i < line.length; i++) {
    const [ax, az] = line[from];
    const [bx, bz] = line[i];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    let off = l > 12 ? 1 : 0;
    for (let k = from + 1; k < i; k++) off = Math.max(off, Math.abs((line[k][0] - ax) * (bz - az) - (line[k][1] - az) * (bx - ax)) / l);
    if (off > 0.03) {
      out.push(line[i - 1]);
      from = i - 1;
    }
  }
  out.push(line[line.length - 1]);
  return out;
}
