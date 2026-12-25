import * as THREE from 'three';
import type { City } from '../../sim/city';
import { seeded, toon } from '../toon';
import { facade, shopfronts, signAt, SHOPS, SIGNS, signSheet, SIGN_COLOURS } from './paint';
import { Soup, type Point } from './shape';

/** Kerb to the front of the buildings, m. */
export const PAVEMENT = 3.4;
/** One floor and one shopfront, m. */
const FLOOR = 3.2;
const SHOP = 4.8;
const GROUND_FLOOR = 3.7;
/** Buildings stand this far off a flyover, m. */
const CLEARANCE = 2.2;

const WALLS = [0x6a5f92, 0x7a6890, 0x5a6596, 0x86708a, 0x566a86, 0x93788a, 0x66588a, 0x4f5c88].map((c) => new THREE.Color(c));
const AWNINGS = [0xc94a4a, 0x2f7f8f, 0xd98a3c, 0x54639f, 0x3f8f6a].map((c) => new THREE.Color(c));
const ROOF = new THREE.Color(0x3d4066);
const PLANT = new THREE.Color(0x7b80a4);

/** A light that wants a halo. */
export interface Glow {
  x: number;
  y: number;
  z: number;
  size: number;
  colour: THREE.Color;
  strength: number;
}

/** Which square metres are taken, so nothing is built twice in one place. */
class Plots {
  private readonly taken: Uint8Array;
  private readonly wide: number;
  private readonly city: City;

  constructor(city: City) {
    this.city = city;
    this.wide = Math.ceil(city.x1 - city.x0) + 1;
    this.taken = new Uint8Array(this.wide * (Math.ceil(city.z1 - city.z0) + 1));
  }

  /** Claims a rectangle if all of it is free and clear of the streets. */
  claim(x: number, z: number, [tx, tz]: Point, wide: number, deep: number, keep: number): boolean {
    const { city } = this;
    const cells: number[] = [];
    for (let w = -wide / 2; w <= wide / 2 + 0.01; w += wide / Math.ceil(wide / 0.7)) {
      for (let d = -deep / 2; d <= deep / 2 + 0.01; d += deep / Math.ceil(deep / 0.7)) {
        const px = x + tx * w + tz * d;
        const pz = z + tz * w - tx * d;
        if (px < city.x0 + 1 || px > city.x1 - 1 || pz < city.z0 + 1 || pz > city.z1 - 1) return false;
        cells.push(Math.floor(pz - city.z0) * this.wide + Math.floor(px - city.x0));
      }
    }
    if (cells.some((c) => this.taken[c])) return false;
    for (const w of [-1, -0.5, 0, 0.5, 1]) {
      for (const d of [-1, -0.5, 0, 0.5, 1]) {
        const px = x + (tx * w * wide + tz * d * deep) / 2;
        const pz = z + (tz * w * wide - tx * d * deep) / 2;
        if (city.depth(px, pz, city.ground(px, pz)) < keep) return false;
        for (const s of city.streets) {
          if (!s.spec.lift) continue;
          const at = s.locate(px, pz);
          if (Math.abs(at.offset) < s.half + CLEARANCE) return false;
        }
      }
    }
    for (const c of cells) this.taken[c] = 1;
    return true;
  }
}

const mean = (a: Float64Array): number => a.reduce((sum, v) => sum + v, 0) / a.length;

export interface Buildings {
  group: THREE.Group;
  glows: Glow[];
}

export function buildBuildings(city: City): Buildings {
  const group = new THREE.Group();
  const glows: Glow[] = [];
  const random = seeded(2024);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const plots = new Plots(city);
  // Nothing but its own centrepiece goes inside a roundabout.
  const islands = city.streets.filter((s) => s.loop && s.length < 260).map((s) => ({ x: mean(s.x), z: mean(s.z), r: s.length / 6.28 }));
  const walls = [0, 1, 2, 3].map(() => new Soup());
  const shops = new Soup();
  const signs = new Soup();
  const plain = new Soup();
  let shop = 0;

  /** Four walls of windows, a roof and whatever stands on it. */
  const body = (x: number, z: number, t: Point, wide: number, deep: number, foot: number, floors: number, base: number, kind: number, tint: THREE.Color): number => {
    const top = foot + base + floors * FLOOR;
    const at = (w: number, d: number, y: number): number[] => [x + t[0] * w + t[1] * d, y, z + t[1] * w - t[0] * d];
    const w = wide / 2;
    const d = deep / 2;
    const y0 = foot + base;
    const u = Math.floor(random() * 8) / 8;
    const v = Math.floor(random() * 8) / 8;
    const module = kind === 2 ? 2 : 2.4;
    const face = (p: number[], q: number[], r: number[], s: number[], long: number): void =>
      walls[kind].quad(p, q, r, s, tint, [u, v, u + Math.round(long / module) / 8, v + floors / 8]);
    face(at(w, -d, y0), at(-w, -d, y0), at(-w, -d, top), at(w, -d, top), wide);
    face(at(-w, d, y0), at(w, d, y0), at(w, d, top), at(-w, d, top), wide);
    face(at(w, d, y0), at(w, -d, y0), at(w, -d, top), at(w, d, top), deep);
    face(at(-w, -d, y0), at(-w, d, y0), at(-w, d, top), at(-w, -d, top), deep);
    // The bit that goes into the ground, and a lip round the roof.
    if (base > 0) plain.box(x, z, t, wide - 0.02, deep - 0.02, foot - 3, y0, tint);
    plain.box(x, z, t, wide + 0.3, deep + 0.3, top, top + 0.55, ROOF);
    if (random() < 0.7) plain.box(x + (random() - 0.5) * wide * 0.4, z + (random() - 0.5) * deep * 0.4, t, 2.6 + random() * 2, 2.2 + random(), top + 0.5, top + 2.4 + random() * 1.6, PLANT);
    if (floors > 11 && random() < 0.8) glows.push({ x, y: top + 5.4, z, size: 3.2, colour: new THREE.Color(0xff4a4a), strength: 0.8 });
    if (floors > 11) plain.box(x, z, t, 0.25, 0.25, top, top + 5.4, PLANT);
    return top;
  };

  // Along every street first, shoulder to shoulder and right behind the pavement.
  const order = city.streets.map((street, i) => ({ street, i })).filter(({ street }) => street.spec.kind !== 'lane' && !street.spec.lift);
  for (const { street } of order) {
    const { half, length, spec } = street;
    const ring = spec.name === 'Ring Road';
    for (const side of [1, -1]) {
      let s = 2;
      while (s < length - 2) {
        const small = half < 5.1;
        const wide = SHOP * (small ? pick([1, 2, 2]) : pick([2, 2, 3, 3, 4]));
        const deep = FLOOR * pick(small ? [3, 3, 4] : [3, 4, 4, 5]);
        const p = street.at(s + wide / 2);
        const o = side * (half + PAVEMENT + deep / 2);
        const x = p.x + p.tz * o;
        const z = p.z - p.tx * o;
        const t: Point = side > 0 ? [p.tx, p.tz] : [-p.tx, -p.tz];
        if (islands.some((i) => Math.hypot(x - i.x, z - i.z) < i.r) || !plots.claim(x, z, t, wide, deep, PAVEMENT - 0.5)) {
          s += 1.6;
          continue;
        }
        const front = side * (half + PAVEMENT);
        const fx = p.x + p.tz * front;
        const fz = p.z - p.tx * front;
        const foot = city.ground(fx, fz);
        const nearHub = Math.exp(-Math.hypot(x, z - 47) / 150);
        const floors = Math.max(1, Math.round((small ? 1 : 2) + random() * (small ? 3 : 4) + nearHub * (small ? 3 : 7) * random()));
        const tint = pick(WALLS);
        const kind = small ? pick([1, 3, 3]) : pick([0, 0, 1, 2]);
        const open = !ring && random() < 0.86;
        const base = open ? GROUND_FLOOR : 0.9;
        const top = body(x, z, t, wide, deep, foot, floors, base, kind, tint);

        // The front faces the road, which is towards -side in street terms.
        const nx = -side * p.tz;
        const nz = side * p.tx;
        const rx = nz;
        const rz = -nx;
        const on = (along: number, out: number, y: number): number[] => [fx + rx * along + nx * out, foot + y, fz + rz * along + nz * out];
        if (open) {
          const n = Math.round(wide / SHOP);
          for (let k = 0; k < n; k++) {
            const from = -wide / 2 + k * SHOP;
            const which = Math.floor(random() * SHOPS);
            const u = which / SHOPS;
            shops.quad(on(from, 0.06, -0.3), on(from + SHOP, 0.06, -0.3), on(from + SHOP, 0.06, GROUND_FLOOR), on(from, 0.06, GROUND_FLOOR), tint, [u, -0.08, u + 1 / SHOPS, 1]);
            const shut = which === 3 || which === 6;
            if (shut) continue;
            const name = shop++ % SIGNS;
            if (random() < 0.62) {
              const uv = signAt('across', name);
              signs.quad(on(from + 0.3, 0.34, 3.0), on(from + SHOP - 0.3, 0.34, 3.0), on(from + SHOP - 0.3, 0.34, 4.05), on(from + 0.3, 0.34, 4.05), undefined, uv);
              plain.quad(on(from + 0.3, 0.33, 4.05), on(from + SHOP - 0.3, 0.33, 4.05), on(from + SHOP - 0.3, 0, 4.05), on(from + 0.3, 0, 4.05), ROOF);
              plain.quad(on(from + 0.3, 0, 3.0), on(from + SHOP - 0.3, 0, 3.0), on(from + SHOP - 0.3, 0.33, 3.0), on(from + 0.3, 0.33, 3.0), ROOF);
              const c = on(from + SHOP / 2, 1, 3.4);
              if (random() < 0.5) glows.push({ x: c[0], y: c[1], z: c[2], size: 3.6, colour: SIGN_COLOURS.across[name], strength: 0.3 });
            } else {
              const colour = pick(AWNINGS);
              plain.quad(on(from + 0.2, 1.5, 2.55), on(from + SHOP - 0.2, 1.5, 2.55), on(from + SHOP - 0.2, 0.05, 3.3), on(from + 0.2, 0.05, 3.3), colour);
              plain.quad(on(from + 0.2, 1.5, 2.25), on(from + SHOP - 0.2, 1.5, 2.25), on(from + SHOP - 0.2, 1.5, 2.55), on(from + 0.2, 1.5, 2.55), colour);
            }
          }
          // A sign sticking out over the pavement, read from both directions.
          if (random() < 0.8 && floors > 1) {
            const name = Math.floor(random() * SIGNS);
            const [u0, v0, u1, v1] = signAt('upright', name);
            const along = (random() < 0.5 ? -1 : 1) * (wide / 2 - 0.5);
            const low = 4.5 + random() * 0.6;
            const high = low + 3.9;
            const a = (o2: number, y: number, l: number): number[] => on(along + l, o2, y);
            signs.quad(a(1.45, low, 0.13), a(0.45, low, 0.13), a(0.45, high, 0.13), a(1.45, high, 0.13), undefined, [u0, v0, u1, v1]);
            signs.quad(a(0.45, low, -0.13), a(1.45, low, -0.13), a(1.45, high, -0.13), a(0.45, high, -0.13), undefined, [u0, v0, u1, v1]);
            const edge: [number, number][] = [[1.45, -0.13], [1.45, 0.13]];
            plain.quad(a(edge[0][0], low, -0.13), a(edge[1][0], low, 0.13), a(1.45, high, 0.13), a(1.45, high, -0.13), ROOF);
            plain.quad(a(0, low + 0.6, 0.05), a(0.45, low + 0.6, 0.05), a(0.45, low + 0.75, 0.05), a(0, low + 0.75, 0.05), PLANT);
            const c = on(along, 1, (low + high) / 2);
            glows.push({ x: c[0], y: c[1], z: c[2], size: 5.6, colour: SIGN_COLOURS.upright[name], strength: 0.32 });
          }
        }
        // Now and then a big one on the roof.
        if (!small && floors < 7 && random() < 0.16) {
          const uv = signAt('across', Math.floor(random() * SIGNS));
          const w = Math.min(wide * 0.42, 5.4);
          const y = top - foot + 1;
          signs.quad(on(-w, -0.6, y), on(w, -0.6, y), on(w, -0.6, y + w / 2), on(-w, -0.6, y + w / 2), undefined, uv);
          plain.quad(on(w, -0.7, y), on(-w, -0.7, y), on(-w, -0.7, y + w / 2), on(w, -0.7, y + w / 2), ROOF);
          for (const k of [-0.7, 0.7]) plain.quad(on(k * w - 0.1, -0.65, y - 1), on(k * w + 0.1, -0.65, y - 1), on(k * w + 0.1, -0.65, y), on(k * w - 0.1, -0.65, y), PLANT);
        }
        s += wide + (random() < 0.12 ? 2.5 : 0.35);
      }
    }
  }

  // Then taller ones wherever there is room behind them.
  for (let k = 0; k < 5200; k++) {
    const x = city.x0 + 8 + random() * (city.x1 - city.x0 - 16);
    const z = Math.max(city.z0, -168) + random() * (city.z1 - Math.max(city.z0, -168) - 8);
    const near = city.streets[city.nearest(x, z, city.ground(x, z)).street];
    const p = near.at(near.locate(x, z).s);
    const wide = pick([9.6, 12, 14.4]);
    const deep = pick([9.6, 12.8]);
    if (islands.some((i) => Math.hypot(x - i.x, z - i.z) < i.r)) continue;
    if (!plots.claim(x, z, [p.tx, p.tz], wide, deep, PAVEMENT + 2)) continue;
    const hub = Math.exp(-Math.hypot(x, z - 47) / 130);
    body(x, z, [p.tx, p.tz], wide, deep, city.ground(x, z) - 1, Math.round(3 + random() * 5 + hub * 15 * random()), 0, pick([0, 2, 2, 1]), pick(WALLS));
  }

  const add = (soup: Soup, material: THREE.Material): void => {
    const mesh = new THREE.Mesh(soup.geometry(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  walls.forEach((soup, kind) => {
    const { wall, lit } = facade(kind);
    add(soup, toon({ map: wall, emissiveMap: lit, emissive: 0xffffff, emissiveIntensity: 0.85, vertexColors: true }));
  });
  const { wall, lit } = shopfronts();
  add(shops, toon({ map: wall, emissiveMap: lit, emissive: 0xffffff, emissiveIntensity: 1.05, vertexColors: true }));
  add(plain, toon({ vertexColors: true, side: THREE.DoubleSide }));
  const sheet = new THREE.Mesh(signs.geometry(), new THREE.MeshBasicMaterial({ map: signSheet() }));
  group.add(sheet);
  return { group, glows };
}
