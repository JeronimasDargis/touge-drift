import * as THREE from 'three';
import type { City } from '../../sim/city';
import type { Street } from '../../sim/street';
import { Halos, lightCone } from '../effects';
import { buildWater } from '../passages';
import type { SceneDepth } from '../post';
import { broadleaf, type Lamp } from '../props';
import { asphalt, paint, ribbon } from '../road';
import { glow, merge, seeded, toon } from '../toon';
import { buildBuildings, PAVEMENT, type Glow } from './buildings';
import { lanternPaper, pool } from './paint';
import { Outline, Soup, Tiles, type Point } from './shape';

const KERB = 0.16;
/** Edge of the quay. South of it is water, m. */
const COAST = -262;
const LAMP = new THREE.Color(0xffc27a);

export interface CityScenery {
  solid: THREE.Group;
  light: THREE.Group;
  lamps: Lamp[];
  update: (time: number) => void;
}

/** Everything standing in the city, all of it drawn from the same streets the cars drive on. */
export function buildCity(city: City, depth: SceneDepth): CityScenery {
  const solid = new THREE.Group();
  const light = new THREE.Group();
  const outline = new Outline(city);
  const raised = city.streets.find((s) => s.spec.lift)!;

  surfaces(city, outline, raised, solid);
  rails(city, outline, raised, solid);
  markings(city, outline, raised, solid);
  flyover(city, raised, solid);

  const { group, glows } = buildBuildings(city);
  solid.add(group);
  const { lamps, amber } = lights(city, raised, solid);
  centrepieces(city, solid, glows);
  docks(city, solid, glows);
  trees(city, solid);
  const water = buildWater(-2.6, 0, COAST - 1500, city.map.scenery);
  solid.add(water);

  // Glows, and cones of light under the lamps, over the ink.
  const halos = new Halos(light, depth, lamps.length + glows.length);
  lamps.forEach((l, i) => halos.set(i, l.position, 3.2, LAMP, 0.7));
  glows.forEach((g, i) => halos.set(lamps.length + i, new THREE.Vector3(g.x, g.y, g.z), g.size, g.colour, g.strength));
  halos.flush();
  const cone = lightCone(6, 0.25, 3, 0xffc27a, 0.13, depth);
  const cones = lamps.filter((l) => l.drop > 5).map((l) => cone.geometry.clone().translate(l.position.x, l.position.y, l.position.z));
  light.add(new THREE.Mesh(merge(cones, ['position', 'normal', 'uv']), cone.material));
  cone.geometry.dispose();

  return {
    solid,
    light,
    lamps,
    update: (time) => {
      (water.material as THREE.ShaderMaterial).uniforms.time.value = time;
      amber.color.set(0xffa53a).multiplyScalar(time % 1.4 < 0.7 ? 1.3 : 0.12);
    },
  };
}

/** Whether a point is on a ramp, which the flyover draws. Further up, the streets carry on underneath. */
function onRamp(raised: Street, x: number, z: number, wide = 0.7): boolean {
  const at = raised.locate(x, z);
  const up = raised.lift(at.s);
  return Math.abs(at.offset) < raised.half + wide && up > 0.04 && up < 3.4;
}

function surfaces(city: City, outline: Outline, raised: Street, solid: THREE.Group): void {
  const road = new Tiles();
  const pavement = new Tiles();
  const lots = new Tiles();
  const fan = (tiles: Tiles, shape: Point[], y: (x: number, z: number) => number, size: number): void => {
    const soup = tiles.at(shape[0][0], shape[0][1]);
    const p = shape.map(([x, z]) => [x, y(x, z), z]);
    for (let k = 1; k < p.length - 1; k++) {
      for (const q of [p[0], p[k], p[k + 1]]) {
        soup.pos.push(...q);
        soup.nor.push(0, 1, 0);
        soup.uv.push(q[0] / size, q[2] / size);
      }
    }
  };
  const ground = (x: number, z: number): number => city.ground(x, z);
  outline.band(-99, 0, (shape) => {
    // The ramps are drawn with the rest of the flyover.
    const x = shape.reduce((a, p) => a + p[0], 0) / shape.length;
    const z = shape.reduce((a, p) => a + p[1], 0) / shape.length;
    if (!onRamp(raised, x, z, -0.2)) fan(road, shape, ground, 9);
  });
  const up = (x: number, z: number): number => city.ground(x, z) + KERB;
  outline.band(0, PAVEMENT + 0.6, (shape) => shape.every((p) => p[1] > COAST) && fan(pavement, shape, up, 3));
  outline.band(PAVEMENT + 0.6, 99, (shape) => shape.every((p) => p[1] > COAST) && fan(lots, shape, up, 9));
  road.addTo(solid, toon({ map: asphalt() }));
  pavement.addTo(solid, toon({ color: 0x8b88a8 }));
  lots.addTo(solid, toon({ color: 0x4d4e6c }));

  // Land beyond the grid, as far as the haze.
  const far = new Soup();
  const { x0, x1, z1 } = city;
  const strip = (ax: number, bx: number, az: number, bz: number): void => {
    for (let z = az; z < bz; z += 20) {
      const e = Math.min(z + 20, bz);
      far.quad([ax, up(0, z), z], [ax, up(0, e), e], [bx, up(0, e), e], [bx, up(0, z), z]);
    }
  };
  strip(x0 - 600, x0, COAST, z1);
  strip(x1, x1 + 600, COAST, z1);
  strip(x0 - 600, x1 + 600, z1, z1 + 600);
  // And the face of the quay.
  far.quad([x1 + 600, -6, COAST], [x0 - 600, -6, COAST], [x0 - 600, KERB, COAST], [x1 + 600, KERB, COAST]);
  const land = new THREE.Mesh(far.geometry(), toon({ color: 0x45465f, side: THREE.DoubleSide }));
  land.receiveShadow = true;
  solid.add(land);
}

/** Follows a line in even steps, with the direction along it. */
function walk(line: Point[], step: number, from: number, each: (x: number, z: number, t: Point) => void): void {
  let left = from;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    const t: Point = [(bx - ax) / l, (bz - az) / l];
    for (; left < l; left += step) each(ax + t[0] * left, az + t[1] * left, t);
    left -= l;
  }
}

/** Kerbs and railings, exactly where the cars stop. */
function rails(city: City, outline: Outline, raised: Street, solid: THREE.Group): void {
  const kerb = new Tiles();
  const bars = new Tiles();
  const posts = new Tiles();
  const inBlock = (x: number, z: number): boolean =>
    city.map.yards.some((y) => y.blocks.some((b) => Math.abs(x - b.x) < b.hx + 0.5 && Math.abs(z - b.z) < b.hz + 0.5));
  for (const line of outline.lines(0)) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (onRamp(raised, mx, mz)) continue;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // Away from the road.
      const nx = -(b[1] - a[1]) / l;
      const nz = (b[0] - a[0]) / l;
      const at = (p: Point, out: number, y: number): number[] => [p[0] + nx * out, city.ground(p[0], p[1]) + y, p[1] + nz * out];
      const face = (soup: Soup, out: number, y0: number, y1: number): void => soup.quad(at(b, out, y0), at(a, out, y0), at(a, out, y1), at(b, out, y1));
      const k = kerb.at(mx, mz);
      face(k, 0, -0.1, KERB);
      k.quad(at(b, 0, KERB + 0.005), at(a, 0, KERB + 0.005), at(a, 0.28, KERB + 0.005), at(b, 0.28, KERB + 0.005));
      if (inBlock(mx, mz)) continue;
      const s = bars.at(mx, mz);
      for (const y of [0.42, 0.78]) {
        face(s, 0.06, y, y + 0.13);
        s.quad(at(b, 0.06, y + 0.13), at(a, 0.06, y + 0.13), at(a, 0.16, y + 0.13), at(b, 0.16, y + 0.13));
      }
    }
    walk(line, 2.4, 0.6, (x, z, t) => {
      if (onRamp(raised, x, z) || inBlock(x, z)) return;
      const y = city.ground(x, z);
      posts.at(x, z).box(x - t[1] * 0.12, z + t[0] * 0.12, t, 0.09, 0.09, y, y + 0.98);
    });
  }
  kerb.addTo(solid, toon({ color: 0xb9b8cc }));
  bars.addTo(solid, toon({ color: 0xdfe5f2, side: THREE.DoubleSide }), 'both');
  posts.addTo(solid, toon({ color: 0xa7afc6 }));
}

function markings(city: City, outline: Outline, raised: Street, solid: THREE.Group): void {
  const white = new Tiles();
  const yellow = new Tiles();
  const at = (x: number, z: number): number[] => [x, city.ground(x, z) + 0.014, z];
  // Edge lines, round every corner.
  for (const line of outline.lines(-0.5)) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (onRamp(raised, mx, mz)) continue;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (-(b[1] - a[1]) / l) * 0.07;
      const nz = ((b[0] - a[0]) / l) * 0.07;
      white.at(mx, mz).quad(at(b[0] - nx, b[1] - nz), at(a[0] - nx, a[1] - nz), at(a[0] + nx, a[1] + nz), at(b[0] + nx, b[1] + nz));
    }
  }
  const across = (street: Street, s: number, long: number, from: number, to: number, tiles: Tiles): void => {
    const p = street.at(s);
    const q = street.at(s + long);
    const on = (r: typeof p, o: number): number[] => at(r.x + r.tz * o, r.z - r.tx * o);
    tiles.at(p.x, p.z).quad(on(p, from), on(p, to), on(q, to), on(q, from));
  };
  city.streets.forEach((street, id) => {
    if (street.spec.kind === 'lane') return;
    const stops = city.junctions.flatMap((j) =>
      j.arms.filter((a) => a.street === id).map((a) => ({ s: a.s, wide: Math.max(...j.arms.filter((b) => b.street !== id).map((b) => city.streets[b.street].half), 0) })),
    );
    const gap = (s: number): number =>
      Math.min(99, ...stops.map((k) => (street.loop ? Math.min(Math.abs(s - k.s), street.length - Math.abs(s - k.s)) : Math.abs(s - k.s)) - k.wide));
    const wide = street.half > 6.9;
    for (let s = 1; s < street.length - 3; s += wide ? 8 : 6) {
      if (street.lift(s) > 0.02 || gap(s + 1.5) < 6.5) continue;
      if (wide) for (const o of [0.16, -0.16]) across(street, s, 8, o + 0.06, o - 0.06, yellow);
      else across(street, s, 2.8, 0.07, -0.07, white);
      if (street.half > 7.5) for (const o of [4, -4]) across(street, s, 3, o + 0.06, o - 0.06, white);
    }
    // Crossings and stop lines on the bigger streets.
    if (street.loop || street.half < 5.3) return;
    for (const k of stops) {
      for (const way of [1, -1]) {
        const near = k.s + way * (k.wide + 3.2);
        const line = near + way * 4.6;
        if (Math.min(near, line) < 0 || Math.max(near, line) > street.length || gap(near + way * 6) < 6 || street.lift(line) > 0.02) continue;
        for (let o = -street.half + 1.1; o < street.half - 0.9; o += 1.05) across(street, Math.min(near, near + way * 2.8), 2.8, o + 0.5, o, white);
        const lane = way > 0 ? [-0.2, -street.half + 0.8] : [street.half - 0.8, 0.2];
        across(street, line, 0.4, lane[0], lane[1], white);
      }
    }
  });
  // Bays in the car park.
  const yard = city.map.yards[0];
  for (let z = yard.z[0] + 3; z < yard.z[1] - 2; z += 3) {
    for (const x of [yard.x[0] + 3.4, yard.x[1] - 3.4]) {
      if (city.depth(x, z, city.ground(x, z)) > -1.5 || city.streets.some((s) => s.spec.name.startsWith('Car park') && Math.abs(s.locate(x, z).offset) < 7 && s.spec.kind !== 'lane')) continue;
      white.at(x, z).quad(at(x - 2.2, z - 0.05), at(x - 2.2, z + 0.05), at(x + 2.2, z + 0.05), at(x + 2.2, z - 0.05));
    }
  }
  const material = paint(0xe8ebf2);
  material.side = THREE.DoubleSide;
  const amber = paint(0xf2a63a);
  amber.side = THREE.DoubleSide;
  white.addTo(solid, material);
  yellow.addTo(solid, amber);
}

/** The deck, its walls and the pillars under it. */
function flyover(city: City, raised: Street, solid: THREE.Group): void {
  const { half, length } = raised;
  const from = raised.spec.lift!.flat;
  const to = length - from;
  const add = (g: THREE.BufferGeometry, m: THREE.Material): void => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    solid.add(mesh);
  };
  const concrete = toon({ color: 0x8f92ae, side: THREE.DoubleSide });
  add(ribbon(raised, from - 1.5, to + 1.5, 2, () => [[half, 0], [0, 0], [-half, 0]], (s, o) => [o / 9, s / 9]), toon({ map: asphalt(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  for (const side of [1, -1]) {
    // A wall with a lip, down to the ground where the ramp is still low.
    const o = (v: number): number => side * v;
    const sort = (line: [number, number][]): [number, number][] => (side > 0 ? line : [...line].reverse());
    const foot = (s: number): number => (raised.lift(s) < 3.2 ? -raised.lift(s) - 0.2 : -0.9);
    add(ribbon(raised, from, to, 2, (s) => sort([[o(half + 0.42), foot(s)], [o(half + 0.42), 0.9], [o(half + 0.05), 0.9], [o(half + 0.02), 0]])), concrete);
    const line = ribbon(raised, from, to, 2, () => sort([[o(half - 0.4), 0.014], [o(half - 0.55), 0.014]]));
    add(line, paint(0xe8ebf2));
  }
  add(ribbon(raised, from, to, 2, (s) => (raised.lift(s) < 3.2 ? [[0.01, -0.3], [-0.01, -0.3]] : [[-half - 0.42, -0.9], [half + 0.42, -0.9]])), concrete);
  const dashes: THREE.BufferGeometry[] = [];
  for (let s = from; s < to - 3; s += 8) dashes.push(ribbon(raised, s, s + 3.4, 1.7, () => [[0.08, 0.014], [-0.08, 0.014]]));
  add(merge(dashes, ['position', 'normal']), paint(0xe8ebf2));

  const legs = new Soup();
  for (let s = from; s < to; s += 19) {
    if (raised.lift(s) < 3.6) continue;
    const p = raised.at(s);
    const g = city.ground(p.x, p.z);
    // Legs stand wherever they are clear of the streets below.
    const free = [0, half - 0.6, 0.6 - half].filter((o) => city.depth(p.x + p.tz * o, p.z - p.tx * o, g) > 1.3);
    if (!free.length) continue;
    for (const o of free.includes(0) ? [0] : free) legs.box(p.x + p.tz * o, p.z - p.tx * o, [p.tx, p.tz], 1.7, 1.9, g, p.y - 1.4);
    legs.box(p.x, p.z, [p.tx, p.tz], 1.9, half * 2, p.y - 1.8, p.y - 0.85);
  }
  add(legs.geometry(), concrete);
}

/** Street lamps with their pools of light, and blinking signals at the big junctions. */
function lights(city: City, raised: Street, solid: THREE.Group): { lamps: Lamp[]; amber: THREE.MeshBasicMaterial } {
  const lamps: Lamp[] = [];
  const poles = new Soup();
  const heads = new Soup();
  const pools = new Soup();
  const signals = new Soup();
  const boxes = new Soup();
  const level = (x: number, z: number, up: boolean, near: number): number => (up ? near : city.ground(x, z));

  const lamp = (x: number, z: number, y: number, [nx, nz]: Point, reach: number, up: boolean): void => {
    const hx = x + nx * reach;
    const hz = z + nz * reach;
    if (lamps.some((l) => Math.abs(l.position.y - y - 6.2) < 4 && Math.hypot(l.position.x - hx, l.position.z - hz) < 13)) return;
    poles.box(x, z, [nz, -nx], 0.15, 0.15, y, y + 6.5);
    poles.box(x + (nx * reach) / 2, z + (nz * reach) / 2, [nx, nz], reach, 0.1, y + 6.4, y + 6.5);
    poles.box(hx, hz, [nx, nz], 0.85, 0.34, y + 6.36, y + 6.52);
    heads.box(hx, hz, [nx, nz], 0.7, 0.26, y + 6.28, y + 6.36);
    lamps.push({ position: new THREE.Vector3(hx, y + 6.2, hz), drop: 6.2 });
    // A disc laid over the ground, following its slope.
    const ring = (k: number, r: number): number[] => {
      const a = (k / 14) * Math.PI * 2;
      const px = hx + Math.cos(a) * r;
      const pz = hz + Math.sin(a) * r;
      return [px, level(px, pz, up, y) + 0.022, pz, 0.5 + (Math.cos(a) * r) / 13.2, 0.5 + (Math.sin(a) * r) / 13.2];
    };
    for (let k = 0; k < 14; k++) {
      const pts = [ring(0, 0), ring(k + 1, 3.3), ring(k, 3.3), ring(k, 3.3), ring(k + 1, 3.3), ring(k + 1, 6.6), ring(k, 3.3), ring(k + 1, 6.6), ring(k, 6.6)];
      for (const q of pts) {
        pools.pos.push(q[0], q[1], q[2]);
        pools.nor.push(0, 1, 0);
        pools.uv.push(q[3], q[4]);
      }
    }
  };
  for (const street of city.streets) {
    if (street.spec.kind === 'lane') continue;
    const every = street === raised ? 30 : street.half > 6 ? 27 : 25;
    let side = 1;
    for (let s = 9; s < street.length - 4; s += every) {
      const p = street.at(s);
      const up = street.lift(s) > 0.04;
      const o = side * (street.half + (up ? 0.25 : 0.7));
      const x = p.x + p.tz * o;
      const z = p.z - p.tx * o;
      if (!up && city.depth(x, z, city.ground(x, z)) < 0.45) continue;
      if (!up && Math.abs(raised.locate(x, z).offset) < raised.half + 1.5) continue;
      lamp(x, z, p.y, [-side * p.tz, side * p.tx], 1.7, up);
      side = -side;
    }
  }
  // Tall ones in the yards.
  for (const [x, z, n] of [[166, 165, 1], [206, 185, -1], [-16, -217, 1], [66, -217, -1]] as const) lamp(x, z, city.ground(x, z) + (z < 0 ? 0 : 0.4), [n, 0], z < 0 ? 7.4 : 2.6, false);

  for (const j of city.junctions) {
    const big = j.arms.filter((a) => city.streets[a.street].half > 6.9 && !city.streets[a.street].loop);
    if (!big.length || j.arms.length < 2) continue;
    for (const a of big) {
      const street = city.streets[a.street];
      const other = Math.max(...j.arms.filter((b) => b !== a).map((b) => city.streets[b.street].half));
      for (const way of [1, -1]) {
        const s = a.s + way * (other + 2.4);
        if (s < 0 || s > street.length) continue;
        const p = street.at(s);
        const o = way * (street.half + 0.8);
        const x = p.x + p.tz * o;
        const z = p.z - p.tx * o;
        if (city.depth(x, z, city.ground(x, z)) < 0.4) continue;
        const n: Point = [-way * p.tz, way * p.tx];
        poles.box(x, z, [n[1], -n[0]], 0.16, 0.16, p.y, p.y + 5.9);
        poles.box(x + n[0] * 2, z + n[1] * 2, n, 4, 0.11, p.y + 5.6, p.y + 5.72);
        const hx = x + n[0] * 3.8;
        const hz = z + n[1] * 3.8;
        boxes.box(hx, hz, n, 1.5, 0.26, p.y + 5.35, p.y + 5.95);
        signals.box(hx, hz, n, 0.34, 0.34, p.y + 5.48, p.y + 5.82);
      }
    }
  }
  const add = (soup: Soup, m: THREE.Material, shadow = false): void => {
    if (soup.empty) return;
    const mesh = new THREE.Mesh(soup.geometry(), m);
    mesh.castShadow = shadow;
    solid.add(mesh);
  };
  add(poles, toon({ color: 0x767c98 }), true);
  add(boxes, toon({ color: 0x3c4060 }), true);
  add(heads, glow(0xffe0ac, 1.5));
  const amber = glow(0xffa53a, 1.3);
  add(signals, amber);
  const disc = new THREE.Mesh(
    pools.geometry(),
    new THREE.MeshBasicMaterial({ map: pool(), color: 0xe09a55, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  );
  disc.renderOrder = 1;
  solid.add(disc);
  return { lamps, amber };
}

/** A great paper lantern in one roundabout and a bell in the other. */
function centrepieces(city: City, solid: THREE.Group, glows: Glow[]): void {
  const middle = (name: string): Point => {
    const s = city.streets.find((k) => k.spec.name === name)!;
    return [s.x.reduce((a, b) => a + b, 0) / s.count, s.z.reduce((a, b) => a + b, 0) / s.count];
  };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): void => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    solid.add(mesh);
  };
  const stone = toon({ color: 0x8a8dac });
  const dark = toon({ color: 0x54557c });
  {
    const [x, z] = middle('Lantern Circus');
    const y = city.ground(x, z) + KERB;
    add(new THREE.CylinderGeometry(7.5, 8.2, 0.8, 24), stone, x, y + 0.4, z);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      add(new THREE.BoxGeometry(0.5, 15, 0.5), toon({ color: 0xc8463c }), x + Math.cos(a) * 5.4, y + 7.5, z + Math.sin(a) * 5.4);
    }
    add(new THREE.CylinderGeometry(6.6, 8.6, 0.6, 4), dark, x, y + 15.2, z);
    add(new THREE.ConeGeometry(7, 2.8, 4), dark, x, y + 16.9, z);
    const paper = glow(0xffffff, 1.2);
    paper.map = lanternPaper();
    // The lantern bulges in the middle and is ribbed all the way up.
    const profile = Array.from({ length: 13 }, (_, i) => new THREE.Vector2(2.1 + Math.sin((i / 12) * Math.PI) * 1.7 + (i % 2) * 0.12, i * 0.62));
    add(new THREE.LatheGeometry(profile, 20), paper, x, y + 4.6, z);
    add(new THREE.CylinderGeometry(2.2, 2.2, 0.5, 20), dark, x, y + 4.4, z);
    add(new THREE.CylinderGeometry(2.2, 2.2, 0.5, 20), dark, x, y + 12.2, z);
    glows.push({ x, y: y + 8.4, z, size: 26, colour: new THREE.Color(0xff8a3c), strength: 0.5 });
  }
  {
    const [x, z] = middle('Bell Circle');
    const y = city.ground(x, z) + KERB;
    add(new THREE.CylinderGeometry(5.4, 6, 0.9, 20), stone, x, y + 0.45, z);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.6, 7.6, 0.6), dark, x + s * 2.7, y + 4.6, z);
    add(new THREE.BoxGeometry(7.6, 0.6, 0.9), dark, x, y + 8.4, z);
    add(new THREE.BoxGeometry(9, 0.35, 2.6), toon({ color: 0x3f7f86 }), x, y + 8.9, z);
    const profile = [[0, 3.6], [0.9, 3.5], [1.25, 2.9], [1.35, 1.4], [1.7, 0.2], [1.75, 0]].map(([r, h]) => new THREE.Vector2(r, h));
    add(new THREE.LatheGeometry(profile, 18), toon({ color: 0x5fae9c, side: THREE.DoubleSide }), x, y + 4.2, z);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.8, 0.5, 0.8), glow(0xffe2ae, 1.3), x + s * 4.1, y + 1.1, z);
      glows.push({ x: x + s * 4.1, y: y + 1.6, z, size: 7, colour: LAMP, strength: 0.5 });
    }
  }
}

/** Containers in the yard, cranes on the quay and a ship tied up alongside. */
function docks(city: City, solid: THREE.Group, glows: Glow[]): void {
  const random = seeded(91);
  const metal = new Soup();
  const colours = [0xc8553d, 0x2f7f98, 0xd99a3a, 0x4c62a8, 0x8a4a7a, 0x4f9a72, 0xb8bccb].map((c) => new THREE.Color(c));
  const shade = new THREE.Color();
  for (const yard of city.map.yards) {
    for (const b of yard.blocks) {
      const y = city.ground(b.x, b.z);
      if (b.height < 1) {
        // A planted island in the car park.
        metal.box(b.x, b.z, [0, 1], b.hz * 2, b.hx * 2, y, y + b.height, new THREE.Color(0xb9b8cc));
        metal.box(b.x, b.z, [0, 1], b.hz * 2 - 0.8, b.hx * 2 - 0.8, y + b.height, y + b.height + 0.7, new THREE.Color(0x3f7058));
        continue;
      }
      const long = 6.1;
      const n = Math.max(1, Math.round((b.hx * 2) / long));
      const deep = Math.max(1, Math.round((b.hz * 2) / 2.5));
      const tall = Math.round(b.height / 2.6);
      const w = (b.hx * 2) / n;
      const d = (b.hz * 2) / deep;
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < deep; k++) {
          for (let l = 0; l < tall; l++) {
            if (l === tall - 1 && l > 0 && random() < 0.3) continue;
            const colour = colours[Math.floor(random() * colours.length)];
            const x = b.x - b.hx + w * (i + 0.5);
            const z = b.z - b.hz + d * (k + 0.5);
            metal.box(x, z, [1, 0], w - 0.08, d - 0.08, y + l * 2.6, y + l * 2.6 + 2.52, colour);
            // Ribs down the sides.
            shade.copy(colour).multiplyScalar(0.62);
            for (let r = 0; r < 7; r++) for (const s of [-1, 1]) metal.box(x - w / 2 + (w / 7) * (r + 0.5), z + s * (d / 2 - 0.03), [1, 0], 0.18, 0.06, y + l * 2.6 + 0.2, y + l * 2.6 + 2.3, shade);
          }
        }
      }
    }
  }
  const red = new THREE.Color(0xd8503c);
  const steel = new THREE.Color(0x5c6390);
  for (const [x, up] of [[92, 0], [2, 1]] as const) {
    for (const dx of [-7, 7]) {
      for (const z of [COAST + 2, COAST + 0.6 - 13]) metal.box(x + dx, z, [1, 0], 1, 1, -4, 24, red);
      metal.box(x + dx, COAST - 5, [1, 0], 0.8, 14, 10, 11, red);
    }
    metal.box(x, COAST + 2, [1, 0], 15, 1, 14, 15.2, red);
    metal.box(x, COAST + 2, [1, 0], 15, 1.6, 23, 24.6, red);
    // The boom, out over the ship or folded up.
    if (up) {
      metal.box(x, COAST - 6, [1, 0], 3, 24, 24, 25.6, red);
      metal.box(x, COAST + 1, [1, 0], 2.6, 2.6, 24, 46, red);
    } else metal.box(x, COAST - 14, [1, 0], 3, 58, 24, 25.6, red);
    metal.box(x, COAST + 5, [1, 0], 5, 5, 25.6, 29, steel);
    glows.push({ x, y: up ? 47 : 27, z: up ? COAST + 1 : COAST - 42, size: 6, colour: new THREE.Color(0xff4040), strength: 0.8 });
    glows.push({ x, y: 22, z: COAST + 2.5, size: 12, colour: new THREE.Color(0xffe2ae), strength: 0.5 });
  }
  // The ship.
  const hull = new THREE.Color(0x3a3f6c);
  metal.box(44, COAST - 20, [1, 0], 118, 19, -4, 4.6, hull);
  metal.box(44, COAST - 20, [1, 0], 118.4, 19.4, 3.2, 3.9, new THREE.Color(0xd9dcea));
  metal.box(-4, COAST - 20, [1, 0], 14, 16, 4.6, 19, new THREE.Color(0xb9bdd6));
  metal.box(-4, COAST - 20, [1, 0], 5, 5, 19, 24, red);
  for (let i = 0; i < 12; i++) {
    for (let l = 0; l < 3; l++) {
      if (random() < 0.2 + l * 0.15) continue;
      metal.box(12 + i * 6.9, COAST - 20, [1, 0], 6.4, 16, 4.6 + l * 2.6, 7.1 + l * 2.6, colours[Math.floor(random() * colours.length)]);
    }
  }
  const ports = new Soup();
  for (let k = 0; k < 5; k++) for (let l = 0; l < 3; l++) ports.box(-9 + k * 2.5, COAST - 11.95, [1, 0], 1.2, 0.1, 8 + l * 3.4, 9.2 + l * 3.4);
  const add = (s: Soup, m: THREE.Material): void => {
    const mesh = new THREE.Mesh(s.geometry(), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    solid.add(mesh);
  };
  add(metal, toon({ vertexColors: true }));
  add(ports, glow(0xffdf9c, 1.2));
}

/** Along the avenues, between the lamps. */
function trees(city: City, solid: THREE.Group): void {
  const random = seeded(17);
  const at: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const raised = city.streets.find((s) => s.spec.lift)!;
  for (const street of city.streets) {
    if (street.half < 6.9 || street.spec.lift) continue;
    for (const side of [1, -1]) {
      for (let s = 16 + (side > 0 ? 0 : 6); s < street.length - 8; s += 13.5) {
        const p = street.at(s);
        const o = side * (street.half + 1.9);
        const x = p.x + p.tz * o;
        const z = p.z - p.tx * o;
        if (city.depth(x, z, city.ground(x, z)) < 1.7 || Math.abs(raised.locate(x, z).offset) < raised.half + 2.5) continue;
        const size = 0.8 + random() * 0.35;
        at.push(new THREE.Matrix4().compose(new THREE.Vector3(x, p.y, z), q.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(size, size * 1.15, size)));
      }
    }
  }
  const mesh = new THREE.InstancedMesh(broadleaf(), toon({ vertexColors: true }), at.length);
  at.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  solid.add(mesh);
}
