import * as THREE from 'three';
import type { CarBody } from '../cars/spec';
import type { Area, Damage, Dent } from '../sim/damage';
import { clamp, noise, toon } from './toon';

/** Parts that can work loose and come off. Everything else is the shell. */
export type PanelName =
  | 'bonnet' | 'boot' | 'frontBumper' | 'rearBumper' | 'leftDoor' | 'rightDoor' | 'leftWing' | 'rightWing'
  | 'leftMirror' | 'rightMirror';

/** One piece of the body before it is cut into panels. */
export interface Piece {
  geometry: THREE.BufferGeometry;
  colour: THREE.Color;
  /** Share of its own colour it gives off, so it reads in the dark. */
  glow: number;
  /** Decides the panel for the whole piece, instead of for each triangle. */
  panel?: PanelName | null;
  /** Paint can be scratched off it. */
  paint?: boolean;
  glass?: boolean;
}

/** Longest edge left on the body, m. Dents need corners to move. */
const EDGE = 0.32;
/** Small fittings bend as one and can stay coarser. */
const COARSE = 0.6;
/** Furthest any corner of the body is pushed, m. */
const MOST = 0.46;
const PRIMER = new THREE.Color(0x8d93a3);
const BARE = new THREE.Color(0x343743);
const CRAZED = new THREE.Color(0x8fa3bd);

interface PanelRule {
  /** How hurt it is, from the state of the areas round it. */
  hurt: (a: Record<Area, number>) => number;
  loose: number;
  off: number;
  /** Turning axis and angle when hanging, and how much it flaps. */
  axis: 'x' | 'y' | 'z';
  hang: number;
  flap: number;
}

const RULES: Record<PanelName, PanelRule> = {
  frontBumper: { hurt: (a) => Math.max(a.front, a.frontLeft * 0.85, a.frontRight * 0.85), loose: 0.2, off: 0.5, axis: 'z', hang: 0.17, flap: 0.03 },
  rearBumper: { hurt: (a) => Math.max(a.rear, a.rearLeft * 0.85, a.rearRight * 0.85), loose: 0.2, off: 0.5, axis: 'z', hang: 0.17, flap: 0.03 },
  bonnet: { hurt: (a) => a.front + Math.max(a.frontLeft, a.frontRight) * 0.25, loose: 0.42, off: 0.92, axis: 'x', hang: -0.46, flap: 0.09 },
  boot: { hurt: (a) => a.rear + Math.max(a.rearLeft, a.rearRight) * 0.25, loose: 0.42, off: 0.92, axis: 'x', hang: 0.4, flap: 0.09 },
  leftDoor: { hurt: (a) => a.left + a.frontLeft * 0.15, loose: 0.34, off: 0.72, axis: 'y', hang: -0.34, flap: 0.12 },
  rightDoor: { hurt: (a) => a.right + a.frontRight * 0.15, loose: 0.34, off: 0.72, axis: 'y', hang: 0.34, flap: 0.12 },
  leftWing: { hurt: (a) => a.frontLeft + a.left * 0.2, loose: 0.36, off: 0.66, axis: 'y', hang: 0.3, flap: 0.07 },
  rightWing: { hurt: (a) => a.frontRight + a.right * 0.2, loose: 0.36, off: 0.66, axis: 'y', hang: -0.3, flap: 0.07 },
  leftMirror: { hurt: (a) => a.left + a.frontLeft * 0.4, loose: 9, off: 0.17, axis: 'x', hang: 0, flap: 0 },
  rightMirror: { hurt: (a) => a.right + a.frontRight * 0.4, loose: 9, off: 0.17, axis: 'x', hang: 0, flap: 0 },
};
const NAMES = Object.keys(RULES) as PanelName[];

/** The body's one material: flat bands, with colour and glow set by corner. */
function bodyMaterial(): THREE.MeshToonMaterial {
  const m = toon({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
  m.shadowSide = THREE.BackSide;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow;');
  };
  return m;
}

type Triangle = number[];

/** Cuts triangles along a plane across the car, so panels end in a clean line. */
function cut(tris: Triangle[], axis: number, at: number): Triangle[] {
  const out: Triangle[] = [];
  for (const t of tris) {
    const d = [t[axis] - at, t[3 + axis] - at, t[6 + axis] - at].map((v) => (Math.abs(v) < 1e-5 ? 0 : v));
    if (d.every((v) => v >= 0) || d.every((v) => v <= 0)) {
      out.push(t);
      continue;
    }
    const p = [t.slice(0, 3), t.slice(3, 6), t.slice(6, 9)];
    for (const sign of [1, -1]) {
      const poly: number[][] = [];
      for (let i = 0; i < 3; i++) {
        const k = (i + 1) % 3;
        if (d[i] * sign >= 0) poly.push(p[i]);
        if (d[i] * d[k] < 0) {
          const f = d[i] / (d[i] - d[k]);
          poly.push(p[i].map((v, n) => v + (p[k][n] - v) * f));
        }
      }
      for (let i = 1; i + 1 < poly.length; i++) out.push([...poly[0], ...poly[i], ...poly[i + 1]]);
    }
  }
  return out;
}

/** Halves the longest edge until none is too long. Neighbours split alike, so no gaps open. */
function refine(tris: Triangle[], edge: number): Triangle[] {
  const out: Triangle[] = [];
  const todo = [...tris];
  while (todo.length) {
    const t = todo.pop()!;
    let far = 0;
    let at = 0;
    for (let i = 0; i < 3; i++) {
      const a = i * 3;
      const b = ((i + 1) % 3) * 3;
      const d = Math.hypot(t[a] - t[b], t[a + 1] - t[b + 1], t[a + 2] - t[b + 2]);
      if (d > far + 1e-6) {
        far = d;
        at = i;
      }
    }
    if (far <= edge) {
      out.push(t);
      continue;
    }
    const a = t.slice(at * 3, at * 3 + 3);
    const b = t.slice(((at + 1) % 3) * 3, ((at + 1) % 3) * 3 + 3);
    const c = t.slice(((at + 2) % 3) * 3, ((at + 2) % 3) * 3 + 3);
    const m = a.map((v, i) => (v + b[i]) / 2);
    todo.push([...a, ...m, ...c], [...m, ...b, ...c]);
  }
  return out;
}

function triangles(g: THREE.BufferGeometry): Triangle[] {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.getAttribute('position');
  const out: Triangle[] = [];
  for (let i = 0; i < p.count; i += 3) {
    out.push([p.getX(i), p.getY(i), p.getZ(i), p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1), p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)]);
  }
  return out;
}

/** Fills in one flat normal for each triangle in a range. */
function flatNormals(pos: Float32Array, normal: Float32Array, from: number, to: number): void {
  for (let i = from * 3; i < to * 3; i += 9) {
    const ax = pos[i + 3] - pos[i];
    const ay = pos[i + 4] - pos[i + 1];
    const az = pos[i + 5] - pos[i + 2];
    const bx = pos[i + 6] - pos[i];
    const by = pos[i + 7] - pos[i + 1];
    const bz = pos[i + 8] - pos[i + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const n = Math.hypot(nx, ny, nz) || 1;
    for (let k = 0; k < 9; k += 3) {
      normal[i + k] = nx / n;
      normal[i + k + 1] = ny / n;
      normal[i + k + 2] = nz / n;
    }
  }
}

/** How strongly a dent is felt at a point, 0 to 1. */
function reach(d: Dent, x: number, y: number, z: number): number {
  const r = d.scrape ? 0.42 : 0.62 + d.depth * 0.9;
  const w = 1 - Math.hypot(x - d.x, z - d.z) / r;
  if (w <= 0) return 0;
  // Rails and bumpers meet the car low down, so the roof is left alone.
  const h = (y - 0.55) / 0.68;
  return w * w * (3 - 2 * w) * Math.max(0, 1 - h * h);
}

/** Moves one point by one dent. The same point always moves the same way. */
function push(d: Dent, rest: ArrayLike<number>, pos: Float32Array, i: number): void {
  const x = rest[i];
  const y = rest[i + 1];
  const z = rest[i + 2];
  const w = reach(d, x, y, z);
  if (w <= 0) return;
  const deep = (d.scrape ? 0.012 + d.depth * 0.6 : Math.min(0.05 + d.depth * 1.05, MOST)) * w;
  // Folds: value noise over the body, so neighbours crease together.
  const a = noise(x * 5.1 + z * 4.3 + 40, y * 6.3 + 9);
  const b = noise(z * 5.7 - x * 3.9 + 80, y * 5.2 + 31);
  const c = noise(x * 6.2 + 17, z * 5.5 + 60);
  const along = deep * (0.35 + a * 1.1);
  const side = deep * (b - 0.5) * 0.7;
  pos[i] += d.nx * along - d.nz * side;
  pos[i + 1] += deep * (c - 0.42) * 0.85;
  pos[i + 2] += d.nz * along + d.nx * side;
  const dx = pos[i] - x;
  const dy = pos[i + 1] - y;
  const dz = pos[i + 2] - z;
  const far = Math.hypot(dx, dy, dz);
  if (far > MOST) {
    pos[i] = x + (dx * MOST) / far;
    pos[i + 1] = y + (dy * MOST) / far;
    pos[i + 2] = z + (dz * MOST) / far;
  }
}

/** Any mesh that bends with the body: the lamps, and the body itself. */
export class Skin {
  readonly mesh: THREE.Mesh;
  readonly rest: Float32Array;
  readonly pos: Float32Array;
  readonly normal: Float32Array;
  private readonly bent: THREE.BufferAttribute[];

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    this.mesh = new THREE.Mesh(geometry, material);
    this.pos = geometry.getAttribute('position').array as Float32Array;
    this.normal = geometry.getAttribute('normal').array as Float32Array;
    this.rest = this.pos.slice();
    this.bent = [geometry.getAttribute('position'), geometry.getAttribute('normal')] as THREE.BufferAttribute[];
  }

  bend(d: Dent): void {
    for (let i = 0; i < this.pos.length; i += 3) push(d, this.rest, this.pos, i);
  }

  reset(): void {
    this.pos.set(this.rest);
  }

  flush(): void {
    flatNormals(this.pos, this.normal, 0, this.pos.length / 3);
    for (const a of this.bent) a.needsUpdate = true;
  }
}

/** A panel once it has left the body: hanging first, then loose in the world. */
export interface Panel {
  name: PanelName;
  /** Turns about the hinge while hanging, and is thrown about whole. */
  group: THREE.Group;
  mesh: THREE.Mesh;
  /** Thinnest direction, which ends up facing the sky. */
  flat: THREE.Vector3;
  /** Middle of the panel from its hinge. */
  middle: THREE.Vector3;
  from: number;
  to: number;
  state: 'fitted' | 'hanging' | 'off';
  /** Which end of a bumper drops, or the way a panel opens. */
  sign: number;
}

/** The whole painted body, which dents, sheds panels and can be made good again. */
export class Bodywork {
  readonly skin: Skin;
  readonly panels: Panel[] = [];
  private readonly colour: Float32Array;
  private readonly fresh: Float32Array;
  /** Per triangle: 1 is paint, 2 is glass. */
  private readonly kind: Uint8Array;
  private readonly colourAttribute: THREE.BufferAttribute;
  private readonly body: CarBody;
  private readonly parent: THREE.Object3D;
  private time = 0;

  constructor(parent: THREE.Object3D, body: CarBody, pieces: Piece[]) {
    this.parent = parent;
    this.body = body;
    const sorted = new Map<PanelName | null, { t: Triangle; piece: Piece }[]>([[null, []]]);
    for (const n of NAMES) sorted.set(n, []);
    const { door, cabin } = body;
    for (const piece of pieces) {
      let tris = triangles(piece.geometry);
      if (piece.panel === undefined) for (const z of [door[0], door[1], cabin[0][0], cabin[3][0]]) tris = cut(tris, 2, z);
      for (const t of refine(tris, piece.paint || piece.glass ? EDGE : COARSE)) sorted.get(piece.panel === undefined ? this.sort(t) : piece.panel)!.push({ t, piece });
    }

    const count = [...sorted.values()].reduce((n, l) => n + l.length, 0);
    const position = new Float32Array(count * 9);
    const glow = new Float32Array(count * 3);
    this.colour = new Float32Array(count * 9);
    this.kind = new Uint8Array(count);
    let i = 0;
    for (const [name, list] of sorted) {
      const from = i * 3;
      for (const { t, piece } of list) {
        position.set(t, i * 9);
        for (let k = 0; k < 3; k++) {
          piece.colour.toArray(this.colour, i * 9 + k * 3);
          glow[i * 3 + k] = piece.glow;
        }
        this.kind[i] = piece.paint ? 1 : piece.glass ? 2 : 0;
        i++;
      }
      if (name && list.length) this.panels.push({ ...this.blank(), name, from, to: i * 3 });
    }
    this.fresh = this.colour.slice();

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 9), 3));
    this.colourAttribute = new THREE.BufferAttribute(this.colour, 3);
    g.setAttribute('color', this.colourAttribute);
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    this.skin = new Skin(g, bodyMaterial());
    this.skin.mesh.castShadow = true;
    this.skin.flush();
    g.computeBoundingSphere();
    parent.add(this.skin.mesh);
    for (const p of this.panels) this.cutOut(p, glow);
  }

  private blank(): Panel {
    return {
      name: 'bonnet', group: new THREE.Group(), mesh: new THREE.Mesh(), flat: new THREE.Vector3(), middle: new THREE.Vector3(),
      from: 0, to: 0, state: 'fitted', sign: 1,
    };
  }

  /** Which panel a bit of painted metal belongs to, from where it is and faces. */
  private sort(t: Triangle): PanelName | null {
    const { door, cabin, frontAxle } = this.body;
    const x = (t[0] + t[3] + t[6]) / 3;
    const y = (t[1] + t[4] + t[7]) / 3;
    const z = (t[2] + t[5] + t[8]) / 3;
    const a = new THREE.Vector3(t[3] - t[0], t[4] - t[1], t[5] - t[2]);
    const n = a.cross(new THREE.Vector3(t[6] - t[0], t[7] - t[1], t[8] - t[2])).normalize();
    const belt = cabin[0][1] + 0.02;
    if (Math.abs(n.x) > 0.6 && y < belt) {
      if (z > door[1] && z < frontAxle + 0.75) return x > 0 ? 'leftWing' : 'rightWing';
      if (z > door[0] && z < door[1] && y > 0.3) return x > 0 ? 'leftDoor' : 'rightDoor';
      return null;
    }
    if (n.y > 0.5 && y > 0.45 && y < belt + 0.05) {
      if (z > cabin[0][0]) return 'bonnet';
      if (z < cabin[3][0]) return 'boot';
    }
    return null;
  }

  /** Where a panel turns when it comes loose. */
  private hinge(name: PanelName, box: THREE.Box3, sign: number): THREE.Vector3 {
    const mid = box.getCenter(new THREE.Vector3());
    if (name === 'bonnet') return new THREE.Vector3(0, box.max.y, box.min.z);
    if (name === 'boot') return new THREE.Vector3(0, mid.y, box.max.z);
    if (name === 'frontBumper' || name === 'rearBumper') return new THREE.Vector3(-sign * box.max.x * 0.8, mid.y, mid.z);
    if (name === 'leftDoor' || name === 'rightDoor') return new THREE.Vector3(mid.x, mid.y, box.max.z);
    if (name === 'leftWing' || name === 'rightWing') return new THREE.Vector3(mid.x, mid.y, box.min.z);
    return mid;
  }

  /** Gives a panel its own mesh, made once and used for every run. */
  private cutOut(p: Panel, glow: Float32Array): void {
    const g = new THREE.BufferGeometry();
    const n = p.to - p.from;
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3]] as const) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size));
    }
    g.setAttribute('glow', new THREE.BufferAttribute(glow.slice(p.from, p.to), 1));
    p.mesh = new THREE.Mesh(g, this.skin.mesh.material);
    p.mesh.castShadow = true;
    p.group.add(p.mesh);
    p.group.visible = false;
    this.parent.add(p.group);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = p.from * 3; i < p.to * 3; i += 3) box.expandByPoint(v.fromArray(this.skin.rest, i));
    const size = box.getSize(v);
    const thin = Math.min(size.x, size.y, size.z);
    p.flat.set(size.x === thin ? 1 : 0, size.y === thin && size.x !== thin ? 1 : 0, size.z === thin && size.y !== thin && size.x !== thin ? 1 : 0);
  }

  /** Bends the metal and marks the paint. Follow with `flush`. */
  bend(d: Dent): void {
    const { rest, pos } = this.skin;
    for (const p of [{ from: 0, to: this.panels[0].from, state: 'fitted' }, ...this.panels]) {
      if (p.state !== 'fitted') continue;
      for (let i = p.from * 3; i < p.to * 3; i += 3) push(d, rest, pos, i);
    }
    for (let t = 0; t < this.kind.length; t++) {
      if (!this.kind[t]) continue;
      const i = t * 9;
      const x = (rest[i] + rest[i + 3] + rest[i + 6]) / 3;
      const y = (rest[i + 1] + rest[i + 4] + rest[i + 7]) / 3;
      const z = (rest[i + 2] + rest[i + 5] + rest[i + 8]) / 3;
      const w = reach(d, x, y, z);
      if (w <= 0) continue;
      const luck = noise(x * 9 + z * 7.3 + 200, y * 13 + 5);
      let to: THREE.Color | null = null;
      if (this.kind[t] === 2) to = !d.scrape && w * Math.sqrt(d.depth) > 0.09 && luck > 0.5 ? CRAZED : null;
      else if (d.scrape) to = Math.abs(y - 0.6) < 0.13 && w > 0.3 && noise(z * 1.9 + 90, y * 31) > 0.5 ? PRIMER : null;
      else if (w * Math.sqrt(d.depth) > 0.13 && luck > 0.58) to = luck > 0.74 ? BARE : PRIMER;
      if (to) for (let k = 0; k < 9; k += 3) to.toArray(this.colour, i + k);
    }
  }

  flush(): void {
    this.skin.flush();
    this.colourAttribute.needsUpdate = true;
  }

  /** Loosens and drops whatever has had enough. Returns the panels that just came off. */
  settle(damage: Damage): Panel[] {
    const lost: Panel[] = [];
    const { areas } = damage;
    for (const p of this.panels) {
      const rule = RULES[p.name];
      const hurt = rule.hurt(areas);
      if (p.state === 'fitted' && hurt >= Math.min(rule.loose, rule.off)) {
        const left = areas.frontLeft + areas.rearLeft >= areas.frontRight + areas.rearRight;
        const bumper = p.name === 'frontBumper' || p.name === 'rearBumper';
        this.loosen(p, bumper ? (left ? 1 : -1) : 1);
      }
      if (p.state === 'hanging' && hurt >= rule.off) {
        p.state = 'off';
        lost.push(p);
      }
    }
    return lost;
  }

  /** Lifts the panel, dents and all, out of the body and onto a hinge. */
  private loosen(p: Panel, sign: number): void {
    const { pos, normal } = this.skin;
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = p.from * 3; i < p.to * 3; i += 3) box.expandByPoint(v.fromArray(pos, i));
    const at = this.hinge(p.name, box, sign);
    box.getCenter(p.middle).sub(at);
    const g = p.mesh.geometry;
    const own = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = p.from; i < p.to; i++) own.setXYZ(i - p.from, pos[i * 3] - at.x, pos[i * 3 + 1] - at.y, pos[i * 3 + 2] - at.z);
    (g.getAttribute('normal') as THREE.BufferAttribute).copyArray(normal.subarray(p.from * 3, p.to * 3));
    (g.getAttribute('color') as THREE.BufferAttribute).copyArray(this.colour.subarray(p.from * 3, p.to * 3));
    for (const name of ['position', 'normal', 'color']) g.getAttribute(name).needsUpdate = true;
    g.computeBoundingSphere();
    // Fold the original away inside the car.
    for (let i = p.from * 3; i < p.to * 3; i += 3) {
      pos[i] = 0;
      pos[i + 1] = 0.5;
      pos[i + 2] = 0;
    }
    p.sign = sign;
    p.state = 'hanging';
    p.group.position.copy(at);
    p.group.rotation.set(0, 0, 0);
    p.group.visible = true;
  }

  /** Lets loose panels flap in the wind. */
  update(dt: number, speed: number): void {
    this.time += dt * (4 + Math.min(speed, 30) * 0.9);
    const wind = clamp(speed / 22, 0, 1);
    for (const p of this.panels) {
      if (p.state !== 'hanging') continue;
      const rule = RULES[p.name];
      const beat = Math.sin(this.time + p.from) * 0.6 + Math.sin(this.time * 1.73 + p.to) * 0.4;
      // Bumpers drop at one end. Turning about z by a positive angle lifts the left.
      const way = p.name === 'frontBumper' || p.name === 'rearBumper' ? -p.sign : 1;
      p.group.rotation[rule.axis] = way * (rule.hang * (0.75 + 0.35 * wind) + rule.flap * beat * wind);
    }
  }

  /** As new. */
  repair(): void {
    this.skin.reset();
    this.colour.set(this.fresh);
    for (const p of this.panels) {
      p.state = 'fitted';
      p.group.visible = false;
      p.group.scale.setScalar(1);
      p.mesh.position.set(0, 0, 0);
      this.parent.add(p.group);
    }
    this.flush();
  }
}

/** Follows one point of the body, such as a lamp, as it is pushed about. */
export class BodyPoint {
  private readonly rest: number[];
  private readonly pos: Float32Array;

  constructor(x: number, y: number, z: number) {
    this.rest = [x, y, z];
    this.pos = new Float32Array(this.rest);
  }

  bend(d: Dent): void {
    push(d, this.rest, this.pos, 0);
  }

  reset(): void {
    this.pos.set(this.rest);
  }

  get at(): [number, number, number] {
    return [this.pos[0], this.pos[1], this.pos[2]];
  }
}
