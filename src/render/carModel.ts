import * as THREE from 'three';
import type { CarBody, CarSpec, Finish, SidePoint } from '../cars/spec';
import type { Car } from '../sim/car';
import type { Damage } from '../sim/damage';
import { BodyPoint, Bodywork, Skin, type Panel, type PanelName, type Piece } from './bodywork';
import { clamp, faceted, glow, merge, toon } from './toon';

type P2 = SidePoint;

/** Points round a wheel arch, by angle from straight ahead. */
function arch(b: CarBody, z: number, from: number, to: number, steps = 10): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    out.push([z + Math.cos(a) * b.archRadius, b.axleHeight + Math.sin(a) * b.archRadius]);
  }
  return out;
}

function shape(points: P2[], holes: P2[][] = []): THREE.Shape {
  const s = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([a, b]) => new THREE.Vector2(a, b))));
  return s;
}

/** Extrudes a (z, y) outline across the car, centred, with a small chamfer. */
function slab(points: P2[], half: number, bevel = 0.035): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape(points), {
    depth: (half - bevel) * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
  });
  g.translate(0, 0, -(half - bevel));
  // Extrusion runs along z, so turn it to run across the car.
  g.rotateY(-Math.PI / 2);
  return faceted(g);
}

/** A flat outline in (z, y) laid on both flanks at a given distance out. */
function onSides(points: P2[], out: (y: number) => number, holes: P2[][] = []): THREE.BufferGeometry[] {
  return [1, -1].map((side) => {
    const g = new THREE.ShapeGeometry(shape(points, holes)).toNonIndexed();
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getX(i);
      const y = pos.getY(i);
      pos.setXYZ(i, side * out(y), y, z);
    }
    if (side > 0) flip(g);
    g.computeVertexNormals();
    return g;
  });
}

/** Lays an outline in (u, v) onto a screen: u across -1 to 1, v foot to top. */
function onScreen(foot: P2, top: P2, points: P2[], holes: P2[][], lift: number, front: boolean, half: (y: number) => number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape(points, holes)).toNonIndexed();
  const pos = g.getAttribute('position');
  const dz = top[0] - foot[0];
  const dy = top[1] - foot[1];
  const len = Math.hypot(dz, dy);
  const nz = (front ? 1 : -1) * Math.abs(dy / len) * lift;
  const ny = Math.abs(dz / len) * lift;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const v = pos.getY(i);
    const y = foot[1] + dy * v;
    pos.setXYZ(i, u * half(y), y + ny, foot[0] + dz * v + nz);
  }
  if (!front) flip(g);
  g.computeVertexNormals();
  return g;
}

function flip(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i + 1);
    b.fromBufferAttribute(pos, i + 2);
    pos.setXYZ(i + 1, b.x, b.y, b.z);
    pos.setXYZ(i + 2, a.x, a.y, a.z);
  }
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function plate(region: string, number: string): THREE.MeshBasicMaterial {
  const el = document.createElement('canvas');
  el.width = 192;
  el.height = 96;
  const c = el.getContext('2d')!;
  c.fillStyle = '#eef3ea';
  c.fillRect(0, 0, 192, 96);
  c.fillStyle = '#1f6b46';
  c.textAlign = 'center';
  c.font = '700 26px "Hiragino Sans", "Yu Gothic", sans-serif';
  c.fillText(region, 96, 32);
  c.font = '800 50px "Hiragino Sans", "Yu Gothic", sans-serif';
  c.fillText(number, 96, 82);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map });
  m.color.setScalar(0.7);
  return m;
}

/** Roof light colours, left and right. */
export const BEACONS = [new THREE.Color(0xff2f62), new THREE.Color(0x4fb4ff)];

/** Builds and moves a car from its spec. Holds no driving state of its own. */
export class CarModel {
  readonly root = new THREE.Group();
  /** Lamps, left then right. Each can be smashed on its own. */
  private readonly heads = [glow(0xfff4d2, 1.7), glow(0xfff4d2, 1.7)];
  private readonly tails = [glow(0xff2a1c, 0.55), glow(0xff2a1c, 0.55)];
  private readonly lampSkins: Skin[] = [];
  readonly work: Bodywork;
  /** Middles of the lamps, which move with the body: front left, front right, rear left, rear right. */
  readonly lamps: BodyPoint[];
  readonly dark = [false, false, false, false];
  private source: Damage | null = null;
  private repairs = -1;
  private seen = 0;
  private readonly tag: THREE.Mesh;
  private readonly lean = [0, 0, 0, 0];
  private readonly beacons = BEACONS.map((c) => glow(c, 0.12));
  private readonly body = new THREE.Group();
  private readonly wheels: { hub: THREE.Group; spin: THREE.Group; front: boolean; side: number }[] = [];
  private roll = 0;
  private pitch = 0;
  private spinFront = 0;
  private spinRear = 0;
  private readonly normal = new THREE.Vector3();
  private readonly tilt = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  private readonly spec: CarSpec;

  constructor(spec: CarSpec) {
    this.spec = spec;
    this.root.add(this.body);
    const b = spec.body;
    this.tag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), plate(b.plate.region, b.plate.number));
    this.work = this.buildBody();
    const [f, back] = [b.lamps.front, b.lamps.rear];
    this.lamps = [f, f, back, back].map((p, i) => new BodyPoint(i % 2 ? -p[0] : p[0], p[1], p[2]));
    for (const front of [true, false]) for (const side of [1, -1]) this.buildWheel(front, side);
  }

  private add(parts: THREE.BufferGeometry[], material: THREE.Material, shadow = true): void {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(merge(parts, ['position', 'normal']), material);
    mesh.castShadow = shadow;
    this.body.add(mesh);
  }

  private buildBody(): Bodywork {
    const b = this.spec.body;
    const pieces: Piece[] = [];
    const parts: Record<Finish, THREE.BufferGeometry[]> = {
      paint: [],
      trim: [],
      accent: [],
      black: [],
      steel: [],
      headlight: [],
      indicator: [],
      tail: [],
    };
    const { paint, trim } = parts;

    const side: P2[] = [
      ...arch(b, b.frontAxle, -0.12, Math.PI + 0.12),
      ...arch(b, b.rearAxle, -0.12, Math.PI + 0.12),
      ...b.outline,
    ];
    paint.push(slab(side, b.halfWidth));

    // Cabin: dark glass core with painted frames laid over it.
    const [foot, roof, back, hatch] = b.cabin;
    const [wide, narrow] = b.cabinWidth;
    const half = (y: number): number => wide - ((y - foot[1]) / (roof[1] - foot[1])) * (wide - narrow);
    const core = new THREE.ExtrudeGeometry(shape(b.cabin), { depth: 2, bevelEnabled: false });
    core.translate(0, 0, -1);
    core.rotateY(-Math.PI / 2);
    const cp = core.getAttribute('position');
    for (let i = 0; i < cp.count; i++) cp.setX(i, cp.getX(i) * half(cp.getY(i)));
    paint.push(...onSides(b.cabin, (y) => half(y) + 0.012, b.windows));
    const frame: P2[] = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
    const pane = (lo: number, hi: number, w: number): P2[] => [[-w, lo], [-w + 0.02, hi], [w - 0.02, hi], [w, lo]];
    paint.push(onScreen(foot, roof, frame, [pane(0.06, 0.9, 0.9)], 0.012, true, half));
    paint.push(onScreen(hatch, back, frame, [pane(0.14, 0.88, 0.84)], 0.012, false, half));
    for (const s of b.slabs) paint.push(slab(s.points, s.halfWidth, 0.01));

    // Wide arches
    for (const z of [b.frontAxle, b.rearAxle]) {
      for (const side of [1, -1]) {
        const ring = new THREE.TorusGeometry(b.archRadius + 0.02, 0.042, 4, 12, Math.PI * 1.04);
        ring.rotateZ(-0.06);
        ring.rotateY(Math.PI / 2);
        ring.translate(side * (b.halfWidth - 0.002), b.axleHeight, z);
        paint.push(faceted(ring));
      }
    }

    if (b.flank) {
      const { top, front, rear } = b.flank;
      const up = Math.asin(clamp((top - b.axleHeight) / b.archRadius, -1, 1));
      const out = (): number => b.halfWidth + 0.006;
      trim.push(...onSides([...arch(b, b.frontAxle, Math.PI - up, Math.PI + 0.1, 5), ...arch(b, b.rearAxle, -0.1, up, 5)], out));
      trim.push(...onSides([[front, 0.36], [front, top], ...arch(b, b.frontAxle, up, 0.05, 4)], out));
      trim.push(...onSides([...arch(b, b.rearAxle, Math.PI - 0.05, Math.PI - up, 4), [rear, top], [rear + 0.04, 0.36]], out));
    }

    const { colours } = b;
    const accent = colours.accent ?? colours.trim;
    // A little of the paint's own colour keeps the car readable in the dark.
    const look: Partial<Record<Finish, [number, number]>> = {
      paint: [colours.paint, 0.032], trim: [colours.trim, 0.012], accent: [accent, 0.05], black: [0x23252f, 0], steel: [0x6c7280, 0],
    };
    const lamp = { headlight: this.heads, tail: this.tails } as const;
    for (const p of b.parts) {
      const [w, h, d] = p.size;
      const [x, y, z] = p.at;
      const sides = p.mirror || (p.finish === 'tail' && x === 0) ? [1, -1] : [1];
      for (const s of sides) {
        // A lamp across the whole tail is split down the middle, so half can fail.
        const g = p.mirror || sides.length === 1 ? box(w, h, d, s * x, y, z) : box(w / 2, h, d, (s * w) / 4, y, z);
        if (p.finish === 'headlight' || p.finish === 'tail') this.lampPart(lamp[p.finish][s > 0 ? 0 : 1], g);
        else if (p.finish === 'indicator') parts.indicator.push(g);
        else {
          const [colour, own] = look[p.finish]!;
          pieces.push({ geometry: g, colour: new THREE.Color(colour), glow: own, panel: this.fitting(s * x, y, z, d), paint: p.finish === 'paint' });
        }
      }
    }

    for (const d of b.decals ?? []) parts[d.finish].push(...onSides(d.points, () => b.halfWidth + 0.01));
    if (b.lightbar) this.buildLightbar(b.lightbar);
    if (b.lettering) this.buildLettering(b.lettering, b.halfWidth + 0.016);

    for (const finish of ['paint', 'trim', 'accent'] as const) {
      const [colour, own] = look[finish]!;
      for (const geometry of parts[finish]) pieces.push({ geometry, colour: new THREE.Color(colour), glow: own, paint: true });
    }
    pieces.push({ geometry: faceted(core), colour: new THREE.Color(colours.glass), glow: 0.19, panel: null, glass: true });

    // What shows once a panel is gone: a dark shell just inside the skin, the
    // engine, and a bar across each door.
    const inner = slab(side, b.halfWidth - 0.05);
    inner.translate(0, -0.035, 0);
    inner.scale(1, 1, 0.975);
    const dark = (geometry: THREE.BufferGeometry, colour: number): void => {
      pieces.push({ geometry, colour: new THREE.Color(colour), glow: 0, panel: null });
    };
    dark(inner, 0x2b2e3a);
    const bay = (b.cabin[0][0] + b.outline.reduce((m, [z]) => Math.max(m, z), 0)) / 2 - 0.05;
    const lid = b.outline.filter(([z]) => z > bay).reduce((m, [, y]) => Math.max(m, y), 0);
    dark(box(0.62, 0.05, 0.42, 0, lid - 0.045, bay), 0x7d8496);
    dark(box(0.3, 0.05, 0.3, -0.42, lid - 0.05, bay + 0.05), 0x4a4f60);
    dark(box(0.1, 0.05, 0.5, 0.45, lid - 0.045, bay), 0xb0573a);
    const [rearSeam, frontSeam] = b.door;
    for (const s of [1, -1]) {
      dark(box(0.02, 0.06, frontSeam - rearSeam - 0.12, s * (b.halfWidth - 0.045), 0.6, (frontSeam + rearSeam) / 2), 0x6f7688);
      dark(box(0.02, 0.34, 0.05, s * (b.halfWidth - 0.045), 0.62, (frontSeam + rearSeam) / 2), 0x555b6c);
    }

    const indicators = new Skin(merge(parts.indicator, ['position', 'normal']), glow(0xff9a2e, 0.7));
    this.body.add(indicators.mesh);
    this.lampSkins.push(indicators);
    for (const [material, list] of this.lampParts) {
      const skin = new Skin(merge(list, ['position', 'normal']), material);
      this.body.add(skin.mesh);
      this.lampSkins.push(skin);
    }

    this.tag.position.set(...b.plate.at);
    this.tag.rotation.y = Math.PI;
    this.body.add(this.tag);
    return new Bodywork(this.body, b, pieces);
  }

  /** Lettering on the left and right doors. */
  private readonly signs: Skin[] = [];
  private readonly lampParts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  private lampPart(material: THREE.Material, g: THREE.BufferGeometry): void {
    this.lampParts.set(material, [...(this.lampParts.get(material) ?? []), g]);
  }

  /** The panel a separate part is bolted to. Long strips are left to be cut up. */
  private fitting(x: number, y: number, z: number, length: number): PanelName | null | undefined {
    const b = this.spec.body;
    const { halfLength } = this.spec.chassis;
    const low = y < 0.5 && y > 0.2;
    if (z > halfLength - 0.24 && (low || z > halfLength + 0.03)) return 'frontBumper';
    if (z < -halfLength + 0.24 && low && Math.abs(x) < 0.1) return 'rearBumper';
    if (y > b.cabin[0][1] - 0.02 && Math.abs(x) > 0.6 && Math.abs(z) < 1.05) return x > 0 ? 'leftMirror' : 'rightMirror';
    if (Math.abs(x) > b.halfWidth - 0.05) {
      if (length > 0.6) return undefined;
      if (z >= b.door[0] - 0.02 && z <= b.door[1] + 0.02) return x > 0 ? 'leftDoor' : 'rightDoor';
      if (z > b.door[1]) return x > 0 ? 'leftWing' : 'rightWing';
      return null;
    }
    if (z > b.cabin[0][0] && y > 0.72 && Math.abs(x) < 0.6) return 'bonnet';
    return null;
  }

  /** Catches the body up with the damage done. Returns panels that have just come off. */
  wear(damage: Damage): Panel[] {
    if (damage !== this.source || damage.repairs !== this.repairs) {
      const worn = this.seen > 0 || this.work.panels.some((p) => p.state !== 'fitted');
      this.source = damage;
      this.repairs = damage.repairs;
      this.seen = 0;
      if (worn || this.dark.includes(true)) this.repair();
    }
    if (this.seen === damage.dents.length) return [];
    for (; this.seen < damage.dents.length; this.seen++) {
      const d = damage.dents[this.seen];
      this.work.bend(d);
      for (const l of this.lampSkins) l.bend(d);
      for (const l of this.lamps) l.bend(d);
    }
    this.work.flush();
    for (const l of this.lampSkins) l.flush();
    for (let i = 0; i < 4; i++) {
      const left = i % 2 === 0;
      if (!this.dark[i] && (i < 2 ? damage.headlightOut(left) : damage.tailLightOut(left))) this.dark[i] = true;
    }
    this.heads.forEach((m, i) => this.dark[i] && m.color.setHex(0x14161f));
    const { areas } = damage;
    [areas.frontLeft, areas.frontRight, areas.rearLeft, areas.rearRight].forEach((a, i) => (this.lean[i] = a));
    const lost = this.work.settle(damage);
    this.signs.forEach((sign, i) => {
      const door = this.work.panels.find((p) => p.name === (i ? 'rightDoor' : 'leftDoor'));
      sign.mesh.visible = door?.state === 'fitted';
    });
    // The plate goes with whatever it is screwed to.
    const bumper = this.work.panels.find((p) => p.name === 'rearBumper');
    this.tag.visible = !bumper || bumper.state === 'fitted';
    if (this.spec.body.plate.at[1] < 0.5) this.tag.position.z = Math.min(this.spec.body.plate.at[2] + areas.rear * 0.3, -1.6);
    return lost;
  }

  private repair(): void {
    this.work.repair();
    for (const l of [...this.lampSkins, ...this.lamps]) l.reset();
    for (const l of this.lampSkins) l.flush();
    this.dark.fill(false);
    this.lean.fill(0);
    this.heads.forEach((m) => m.color.setHex(0xfff4d2).multiplyScalar(1.7));
    this.tag.visible = true;
    this.tag.position.set(...this.spec.body.plate.at);
    for (const s of this.signs) s.mesh.visible = true;
  }

  private buildLightbar(bar: NonNullable<CarBody['lightbar']>): void {
    const [x, y, z] = bar.at;
    this.add([box(bar.half * 2 + 0.06, 0.05, 0.3, x, y, z), box(0.22, 0.12, 0.26, x, y + 0.07, z)], toon({ color: 0x23252f }));
    this.beacons.forEach((m, i) => {
      const side = i ? -1 : 1;
      const width = bar.half - 0.12;
      this.add([box(width, 0.13, 0.24, x + side * (0.11 + width / 2), y + 0.085, z)], m, false);
    });
  }

  private buildLettering(l: NonNullable<CarBody['lettering']>, out: number): void {
    const el = document.createElement('canvas');
    el.width = 512;
    el.height = 96;
    const c = el.getContext('2d')!;
    c.fillStyle = l.colour;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'italic 900 78px "Avenir Next", "Hiragino Sans", "Segoe UI", sans-serif';
    c.fillText(l.text, 256, 50, 500);
    const map = new THREE.CanvasTexture(el);
    map.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.4 });
    m.color.setScalar(0.7);
    for (const side of [1, -1]) {
      const g = new THREE.PlaneGeometry((l.size * 512) / 96, l.size, 8, 1).toNonIndexed();
      g.rotateY((side * Math.PI) / 2);
      g.translate(side * out, l.at[1], l.at[0]);
      const sign = new Skin(g, m);
      this.body.add(sign.mesh);
      this.lampSkins.push(sign);
      this.signs.push(sign);
    }
  }

  /** Roof lights: 0 is off, 1 is lit, for the left and right halves. */
  setBeacons(left: number, right: number): void {
    this.beacons[0].color.copy(BEACONS[0]).multiplyScalar(0.12 + left * 2.4);
    this.beacons[1].color.copy(BEACONS[1]).multiplyScalar(0.12 + right * 2.4);
  }

  private buildWheel(front: boolean, side: number): void {
    const radius = this.spec.chassis.wheelRadius;
    const { body } = this.spec;
    const hub = new THREE.Group();
    const spin = new THREE.Group();
    const tyre = new THREE.CylinderGeometry(radius, radius, 0.2, 18);
    tyre.rotateZ(Math.PI / 2);
    spin.add(new THREE.Mesh(faceted(tyre), toon({ color: 0x1b1c24 })));
    const rims: THREE.BufferGeometry[] = [];
    const dish = new THREE.CylinderGeometry(0.205, 0.205, 0.02, 16);
    dish.rotateZ(Math.PI / 2);
    dish.translate(side * 0.092, 0, 0);
    const lip = new THREE.TorusGeometry(0.2, 0.017, 4, 18);
    lip.rotateY(Math.PI / 2);
    lip.translate(side * 0.103, 0, 0);
    rims.push(lip);
    for (let i = 0; i < 8; i++) {
      const spoke = box(0.03, 0.17, 0.036, side * 0.102, 0.108, 0);
      spoke.rotateX((i * Math.PI) / 4);
      rims.push(spoke);
    }
    rims.push(box(0.035, 0.075, 0.075, side * 0.105, 0, 0));
    spin.add(new THREE.Mesh(merge([dish], ['position', 'normal']), toon({ color: 0x3a3d4a })));
    spin.add(new THREE.Mesh(merge(rims, ['position', 'normal']), toon({ color: body.colours.rim })));
    hub.rotation.order = 'ZYX';
    hub.position.set(side * body.track, radius, front ? body.frontAxle : body.rearAxle);
    hub.add(spin);
    this.root.add(hub);
    this.wheels.push({ hub, spin, front, side });
  }

  /** Places the car on the road and leans the body with the load. */
  update(dt: number, car: Car, x: number, y: number, z: number, yaw: number, slopeX: number, slopeZ: number): void {
    const s = car.state;
    const ease = 1 - Math.exp(-dt * 9);
    this.pitch += (clamp(-s.loadLong * 0.0052, -0.05, 0.06) - this.pitch) * ease;
    this.roll += (clamp(s.loadLat * 0.0062, -0.085, 0.085) - this.roll) * ease;
    this.body.rotation.set(this.pitch, 0, this.roll);

    this.root.position.set(x, y, z);
    this.normal.set(-slopeX, 1, -slopeZ).normalize();
    this.tilt.setFromUnitVectors(this.up, this.normal);
    this.turn.setFromAxisAngle(this.up, yaw);
    this.root.quaternion.copy(this.tilt).multiply(this.turn);

    this.spinFront += (car.out.forward / this.spec.chassis.wheelRadius) * dt;
    this.spinRear += s.wheelSpeed * dt;
    for (const w of this.wheels) {
      // A bent corner leaves its wheel splayed and tucked in.
      const bent = this.lean[(w.front ? 0 : 2) + (w.side > 0 ? 0 : 1)];
      w.hub.rotation.z = w.side * bent * 0.2;
      w.hub.position.x = w.side * (this.spec.body.track - bent * 0.05);
      w.hub.rotation.y = (w.front ? s.steerAngle : 0) - w.side * bent * 0.07;
      w.spin.rotation.x = w.front ? this.spinFront : this.spinRear;
    }
    this.tails.forEach((m, i) => {
      if (this.dark[2 + i]) m.color.setHex(0x1a0b10);
      else m.color.setRGB(1, 0.05, 0.03).multiplyScalar(car.out.braking ? 2.2 : 0.5);
    });
    this.work.update(dt, car.out.speed);
  }
}
