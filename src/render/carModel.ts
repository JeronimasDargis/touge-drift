import * as THREE from 'three';
import type { CarBody, CarSpec, Finish, SidePoint } from '../cars/spec';
import type { Car } from '../sim/car';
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
  readonly brakeMaterial = glow(0xff2a1c, 0.55);
  private readonly beacons = BEACONS.map((c) => glow(c, 0.12));
  private readonly body = new THREE.Group();
  private readonly wheels: { hub: THREE.Group; spin: THREE.Group; front: boolean }[] = [];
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
    this.buildBody();
    for (const front of [true, false]) for (const side of [1, -1]) this.buildWheel(front, side);
  }

  private add(parts: THREE.BufferGeometry[], material: THREE.Material, shadow = true): void {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(merge(parts, ['position', 'normal']), material);
    mesh.castShadow = shadow;
    this.body.add(mesh);
  }

  private buildBody(): void {
    const b = this.spec.body;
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

    paint.push(
      slab(
        [
          ...arch(b, b.frontAxle, -0.12, Math.PI + 0.12),
          ...arch(b, b.rearAxle, -0.12, Math.PI + 0.12),
          ...b.outline,
        ],
        b.halfWidth,
      ),
    );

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

    for (const p of b.parts) {
      const [w, h, d] = p.size;
      const [x, y, z] = p.at;
      parts[p.finish].push(box(w, h, d, x, y, z));
      if (p.mirror) parts[p.finish].push(box(w, h, d, -x, y, z));
    }

    for (const d of b.decals ?? []) parts[d.finish].push(...onSides(d.points, () => b.halfWidth + 0.01));
    if (b.lightbar) this.buildLightbar(b.lightbar);
    if (b.lettering) this.buildLettering(b.lettering, b.halfWidth + 0.016);

    const { colours } = b;
    // A little of the paint's own colour keeps the car readable in the dark.
    const own = (color: number, amount: number): THREE.Color => new THREE.Color(color).multiplyScalar(amount);
    this.add(paint, toon({ color: colours.paint, emissive: own(colours.paint, 0.032) }));
    this.add(trim, toon({ color: colours.trim, emissive: own(colours.trim, 0.012), side: THREE.DoubleSide }), false);
    const accent = colours.accent ?? colours.trim;
    this.add(parts.accent, toon({ color: accent, emissive: own(accent, 0.05), side: THREE.DoubleSide }), false);
    this.add(parts.black, toon({ color: 0x23252f }), false);
    this.add([faceted(core)], toon({ color: colours.glass, emissive: 0x0a1222 }));
    this.add(parts.steel, toon({ color: 0x6c7280 }), false);
    this.add(parts.headlight, glow(0xfff4d2, 1.7), false);
    this.add(parts.indicator, glow(0xff9a2e, 0.7), false);
    this.add(parts.tail, this.brakeMaterial, false);

    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), plate(b.plate.region, b.plate.number));
    tag.position.set(...b.plate.at);
    tag.rotation.y = Math.PI;
    this.body.add(tag);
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
      const sign = new THREE.Mesh(new THREE.PlaneGeometry((l.size * 512) / 96, l.size), m);
      sign.position.set(side * out, l.at[1], l.at[0]);
      sign.rotation.y = (side * Math.PI) / 2;
      this.body.add(sign);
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
    hub.position.set(side * body.track, radius, front ? body.frontAxle : body.rearAxle);
    hub.add(spin);
    this.root.add(hub);
    this.wheels.push({ hub, spin, front });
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
      w.hub.rotation.y = w.front ? s.steerAngle : 0;
      w.spin.rotation.x = w.front ? this.spinFront : this.spinRear;
    }
    this.brakeMaterial.color.setRGB(1, 0.05, 0.03).multiplyScalar(car.out.braking ? 2.2 : 0.5);
  }
}
