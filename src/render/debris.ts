import * as THREE from 'three';
import type { Footing, Place, Wall } from '../sim/place';
import type { Panel } from './bodywork';
import { toon } from './toon';

const G = 11;
const SHARDS = 90;

/** Something thrown clear of a car. */
interface Loose {
  panel: Panel;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  /** The ground it is over. */
  at: Footing;
  still: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Lost panels and small fragments. Panels are the cars' own meshes on loan and
 * fragments come from a fixed pool, so nothing is made during a run and a
 * restart only has to put things back.
 */
export class Debris {
  private readonly scene: THREE.Scene;
  /** Set whenever the map changes. */
  place!: Place;
  private readonly wall: Wall = { depth: 0, nx: 0, nz: 0 };
  private readonly loose: Loose[] = [];
  private readonly shards: THREE.InstancedMesh;
  private readonly at = new Float32Array(SHARDS * 3);
  private readonly velocity = new Float32Array(SHARDS * 3);
  private readonly spin = new Float32Array(SHARDS * 3);
  private readonly turn = new Float32Array(SHARDS * 3);
  private readonly floor = new Float32Array(SHARDS);
  private readonly awake = new Uint8Array(SHARDS);
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly r = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly none = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    // A bent chip rather than a cube, so it catches the light as it turns.
    const g = new THREE.TetrahedronGeometry(0.085);
    g.scale(1.3, 0.5, 1);
    this.shards = new THREE.InstancedMesh(g, toon({ color: 0xffffff }), SHARDS);
    this.shards.frustumCulled = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < SHARDS; i++) {
      this.shards.setMatrixAt(i, this.none);
      this.shards.setColorAt(i, white);
    }
    scene.add(this.shards);
  }

  /** Panels still out on the road, for checks. */
  get count(): number {
    return this.loose.length;
  }

  /** Takes a panel off its car and sends it on its way. */
  drop(panel: Panel, vx: number, vz: number, from: Footing): void {
    const { group, mesh, middle } = panel;
    // From here on it turns about its own middle.
    group.updateWorldMatrix(true, true);
    this.scene.attach(group);
    group.position.copy(mesh.localToWorld(this.v.copy(middle)));
    mesh.position.copy(middle).negate();
    const out = (n: number): number => (Math.random() - 0.5) * n;
    this.loose.push({
      panel,
      velocity: new THREE.Vector3(vx * 0.72 + out(3), 2.2 + Math.random() * 1.8, vz * 0.72 + out(3)),
      spin: new THREE.Vector3(out(9), out(7), out(9)),
      at: { line: from.line, s: from.s, offset: from.offset, y: from.y, tx: from.tx, tz: from.tz, slope: { ...from.slope } },
      still: false,
    });
  }

  /** Throws out chips of glass, plastic and paint. */
  burst(x: number, y: number, z: number, vx: number, vz: number, count: number, colours: THREE.Color[]): void {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % SHARDS;
      const j = i * 3;
      this.at.set([x, y + Math.random() * 0.3, z], j);
      this.velocity.set([vx * 0.6 + (Math.random() - 0.5) * 6, 1 + Math.random() * 3.2, vz * 0.6 + (Math.random() - 0.5) * 6], j);
      this.spin.set([Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7], j);
      this.floor[i] = y - 0.5;
      this.awake[i] = 1;
      this.shards.setColorAt(i, colours[Math.floor(Math.random() * colours.length)]);
    }
    if (count > 0) this.shards.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    for (const p of this.loose) if (!p.still) this.fall(p, dt);

    let moved = false;
    for (let i = 0; i < SHARDS; i++) {
      if (!this.awake[i]) continue;
      moved = true;
      const j = i * 3;
      this.velocity[j + 1] -= G * dt;
      for (let k = 0; k < 3; k++) {
        this.at[j + k] += this.velocity[j + k] * dt;
        this.turn[j + k] += this.spin[j + k] * dt;
      }
      if (this.at[j + 1] < this.floor[i] + 0.03) {
        this.at[j + 1] = this.floor[i] + 0.03;
        for (let k = 0; k < 3; k++) {
          this.velocity[j + k] *= k === 1 ? -0.3 : 0.55;
          this.spin[j + k] *= 0.5;
        }
        if (Math.abs(this.velocity[j]) + Math.abs(this.velocity[j + 2]) < 0.4) this.awake[i] = 0;
      }
      this.e.set(this.turn[j], this.turn[j + 1], this.turn[j + 2]);
      this.shards.setMatrixAt(i, this.m.compose(this.v.fromArray(this.at, j), this.q.setFromEuler(this.e), this.one));
    }
    if (moved) this.shards.instanceMatrix.needsUpdate = true;
  }

  private fall(p: Loose, dt: number): void {
    const { velocity: v, spin } = p;
    const { position, quaternion } = p.panel.group;
    v.y -= G * dt;
    position.addScaledVector(v, dt);
    const speed = spin.length();
    if (speed > 1e-3) quaternion.premultiply(this.q.setFromAxisAngle(this.v.copy(spin).divideScalar(speed), speed * dt));

    const road = p.at;
    this.place.stand(position.x, position.z, road);
    // The rail keeps it on the road, like everything else.
    const wall = this.place.wall(position.x, position.z, road, this.wall);
    const over = wall.depth + 0.5;
    if (over > 0) {
      position.x += wall.nx * over;
      position.z += wall.nz * over;
      const out = Math.min(0, v.x * wall.nx + v.z * wall.nz);
      v.x -= wall.nx * out * 1.3;
      v.z -= wall.nz * out * 1.3;
    }

    if (position.y > road.y + 0.06) return;
    position.y = road.y + 0.06;
    const fell = -v.y;
    v.y = fell > 1.2 ? fell * 0.32 : 0;
    const slow = Math.exp(-dt * 60 * (fell > 1.2 ? 0.25 : 0.035));
    v.x *= slow;
    v.z *= slow;
    spin.multiplyScalar(fell > 1.2 ? 0.6 : Math.exp(-dt * 6));
    // Settle flat on whichever face is nearer the road.
    this.n.set(-road.slope.x, 1, -road.slope.z).normalize();
    this.v.copy(p.panel.flat).applyQuaternion(quaternion);
    if (this.v.dot(UP) < 0) this.v.negate();
    this.q.setFromUnitVectors(this.v, this.n);
    quaternion.premultiply(this.q.slerp(this.r.identity(), Math.exp(-dt * 9)));
    p.still = v.y === 0 && Math.hypot(v.x, v.z) < 0.25 && this.v.dot(this.n) > 0.999;
  }

  /** Clears the road. Panels go back to their cars with the next repair. */
  clear(): void {
    this.loose.length = 0;
    this.awake.fill(0);
    for (let i = 0; i < SHARDS; i++) this.shards.setMatrixAt(i, this.none);
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
