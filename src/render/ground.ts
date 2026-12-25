import * as THREE from 'three';
import type { Scenery } from '../maps/spec';
import { DS, type Track } from '../sim/track';
import { clamp, faceted, noise, smoothstep, toon } from './toon';

const CELL = 4;
const MARGIN = 150;
/** The hillside is levelled out this far beyond the rail. */
const BENCH = 2.6;

/**
 * The mountainside. Height follows the road where it is near, sits between the
 * legs of a hairpin, and rises or falls away with the general slope elsewhere.
 */
export class Ground {
  private readonly track: Track;
  private readonly look: Scenery['ground'];
  private readonly upX: number;
  private readonly upZ: number;
  /** On a lake road the land falls towards this side instead of downhill. */
  private readonly shore: number;
  private readonly sin: Float64Array;
  private readonly cos: Float64Array;

  constructor(track: Track) {
    this.track = track;
    this.look = track.map.scenery.ground;
    this.sin = track.heading.map(Math.sin);
    this.cos = track.heading.map(Math.cos);
    this.shore = track.map.water?.side ?? 0;
    // Uphill direction, from a least squares plane through the road.
    const n = track.count;
    let mx = 0;
    let my = 0;
    let mz = 0;
    for (let i = 0; i < n; i++) {
      mx += track.x[i] / n;
      my += track.y[i] / n;
      mz += track.z[i] / n;
    }
    let xx = 0;
    let xz = 0;
    let zz = 0;
    let xy = 0;
    let zy = 0;
    for (let i = 0; i < n; i++) {
      const x = track.x[i] - mx;
      const y = track.y[i] - my;
      const z = track.z[i] - mz;
      xx += x * x;
      xz += x * z;
      zz += z * z;
      xy += x * y;
      zy += z * y;
    }
    const det = xx * zz - xz * xz;
    const gx = (xy * zz - zy * xz) / det;
    const gz = (zy * xx - xy * xz) / det;
    const size = Math.hypot(gx, gz);
    this.upX = gx / size;
    this.upZ = gz / size;
  }

  /** Height, distance to the road, and how far a lay-by there pushes out. `bare` ignores the levelled strip. */
  sample(x: number, z: number, bare = false): { y: number; road: number; bay: number; s: number } {
    const t = this.track;
    let sum = 0;
    let sumY = 0;
    let sumUp = 0;
    let near = Infinity;
    let nearY = 0;
    let nearS = 0;
    const own = x * this.upX + z * this.upZ;
    for (let i = 0; i < t.count; i += 4) {
      const dx = x - t.x[i];
      const dz = z - t.z[i];
      const d2 = dx * dx + dz * dz;
      const w = 1 / ((d2 + 6) * (d2 + 6));
      sum += w;
      sumY += w * t.y[i];
      if (this.shore) {
        sumUp -= w * this.shore * (dx * this.cos[i] - dz * this.sin[i]);
      } else sumUp += w * (own - t.x[i] * this.upX - t.z[i] * this.upZ);
      if (d2 < near) {
        near = d2;
        nearY = t.y[i];
        nearS = i * DS;
      }
    }
    const road = Math.sqrt(near);
    const away = smoothstep(6, 28, road);
    const rise = Math.tanh((sumUp / sum) / 130) * 130;
    const bumps =
      (noise(x * 0.018, z * 0.018) - 0.5) * 26 * smoothstep(14, 90, road) +
      (noise(x * 0.07 + 40, z * 0.07) - 0.5) * 5 * smoothstep(9, 24, road);
    const inlet = smoothstep(0, 22, t.inside('bridge', nearS));
    const headland = smoothstep(-26, 4, t.inside('tunnel', nearS));
    const y =
      sumY / sum + rise * 0.62 * away + bumps * (1 - inlet) - inlet * 17 +
      headland * 13 * (1 - smoothstep(24, 70, road)) * smoothstep(4, 14, road);
    const bay = Math.max(t.railAt(nearS, 1), t.railAt(nearS, -1)) - t.rail;
    if (bare) return { y, road, bay, s: nearS };
    // Levelled further out beside a lay-by.
    const bench = t.rail + BENCH + bay;
    const level = (1 - smoothstep(bench, bench + 8, road)) * (1 - inlet);
    return { y: y + (nearY - 0.75 - y) * level, road, bay, s: nearS };
  }

  build(): THREE.Mesh {
    const t = this.track;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < t.count; i++) {
      x0 = Math.min(x0, t.x[i]);
      x1 = Math.max(x1, t.x[i]);
      z0 = Math.min(z0, t.z[i]);
      z1 = Math.max(z1, t.z[i]);
    }
    x0 -= MARGIN;
    z0 -= MARGIN;
    const nx = Math.ceil((x1 + MARGIN - x0) / CELL) + 1;
    const nz = Math.ceil((z1 + MARGIN - z0) / CELL) + 1;
    const positions = new Float32Array(nx * nz * 3);
    const colours = new Float32Array(nx * nz * 3);
    const grass = new THREE.Color(this.look.grass);
    const dark = new THREE.Color(this.look.dark);
    const soil = new THREE.Color(this.look.soil);
    const c = new THREE.Color();
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = x0 + i * CELL;
        const z = z0 + j * CELL;
        const g = this.sample(x, z);
        positions.set([x, g.y, z], k * 3);
        c.copy(grass).lerp(dark, clamp(noise(x * 0.05, z * 0.05) * 1.6 - 0.3, 0, 1));
        c.lerp(soil, (1 - smoothstep(9, 15, g.road)) * 0.7);
        c.toArray(colours, k * 3);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setIndex(index);
    const mesh = new THREE.Mesh(faceted(g), toon({ vertexColors: true }));
    mesh.receiveShadow = true;
    return mesh;
  }
}
