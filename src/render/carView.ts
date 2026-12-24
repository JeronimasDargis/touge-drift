import * as THREE from 'three';
import type { CarSpec } from '../cars/spec';
import type { Vehicle } from '../sim/vehicle';
import type { Pose } from '../sim/vehicle';
import { BEACONS, CarModel } from './carModel';
import type { PanelName } from './bodywork';
import type { Debris } from './debris';
import { lightCone, type Halos, type SkidMarks, type Smoke, type Sparks } from './effects';
import type { SceneDepth } from './post';
import { clamp, smoothstep } from './toon';

export const HEAD_COLOUR = new THREE.Color(0xffeec4);
const TAIL_COLOUR = new THREE.Color(0xff3524);
/** Lamp glows each car needs: two in front, two behind, two on the roof. */
export const HALOS_PER_CAR = 6;
/** Swaps between the roof lights a second. Kept slow to be easy on the eyes. */
const FLASH_RATE = 2.2;

/** The effects every car shares. `slot` keeps their marks and glows apart. */
export interface SharedEffects {
  halos: Halos;
  skids: SkidMarks;
  smoke: Smoke;
  sparks: Sparks;
  /** Scrapes left on the rails. */
  scrapes: SkidMarks;
  debris: Debris;
}

/** Everything drawn for one car: model, lamps, beams, smoke and rubber. */
export class CarView {
  readonly model: CarModel;
  readonly beams = new THREE.Group();
  /** Lamps on. A parked car can sit dark. */
  lit = true;
  /** Roof lights flashing. */
  alarm = false;
  /** Which half of the roof lights is lit, 0 to 1 each. */
  readonly beacon = [0, 0];
  private flashTime = Math.random();
  private readonly spec: CarSpec;
  private readonly slot: number;
  private readonly fx: SharedEffects;
  private smokeDebt = 0;
  private steamDebt = 0;
  private sparkDebt = 0;
  private worn = 0;
  /** The panel lost this frame, if any. */
  shed: PanelName | null = null;
  private readonly chips: THREE.Color[];
  private readonly tmp = new THREE.Vector3();

  constructor(spec: CarSpec, slot: number, fx: SharedEffects, depth: SceneDepth) {
    this.spec = spec;
    this.slot = slot;
    this.fx = fx;
    this.model = new CarModel(spec);
    this.chips = [spec.body.colours.paint, spec.body.colours.paint, 0x23252f, 0xa9c4dc].map((c) => new THREE.Color(c));
    const { lamps } = this.spec.body;
    for (const side of [1, -1]) {
      const beam = lightCone(9, 0.09, 1.7, 0xffeec4, 0.11, depth);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(side * lamps.front[0], lamps.front[1], lamps.front[2]);
      this.beams.add(beam);
    }
  }

  /** A point on the car, in the world. Reuses one vector. */
  at(x: number, y: number, z: number): THREE.Vector3 {
    return this.model.root.localToWorld(this.tmp.set(x, y, z));
  }

  get visible(): boolean {
    return this.model.root.visible;
  }

  set visible(on: boolean) {
    this.model.root.visible = on;
    this.beams.visible = on;
  }

  /**
   * Hides the car while the camera is inside it, as when a patrol car sits on
   * the player's bumper. It has to move a little further off to come back.
   */
  clear(camera: THREE.Vector3, pose: Pose): void {
    const { halfLength, halfWidth } = this.spec.chassis;
    const x = camera.x - pose.x;
    const z = camera.z - pose.z;
    const along = Math.abs(x * Math.sin(pose.yaw) + z * Math.cos(pose.yaw)) - halfLength;
    const across = Math.abs(x * Math.cos(pose.yaw) - z * Math.sin(pose.yaw)) - halfWidth;
    this.visible = Math.max(along, across) > (this.visible ? 0.35 : 0.7);
  }

  place(dt: number, v: Vehicle, pose: Pose): void {
    const road = v.track.at(v.s);
    this.model.update(dt, v.car, pose.x, pose.y, pose.z, pose.yaw, road.tx * road.grade, road.tz * road.grade);
    const { root } = this.model;
    root.updateMatrixWorld(true);
    this.beams.position.copy(root.position);
    this.beams.quaternion.copy(root.quaternion);
    this.beams.visible = this.visible && this.lit;
    this.beams.children.forEach((beam, i) => (beam.visible = !this.model.dark[i]));
    this.break(v);
    this.flashTime += dt * FLASH_RATE;
    const left = this.flashTime % 1 < 0.5;
    this.beacon[0] = this.alarm && left ? 1 : 0;
    this.beacon[1] = this.alarm && !left ? 1 : 0;
    this.model.setBeacons(this.beacon[0], this.beacon[1]);
  }

  /** Shows new damage, and throws clear whatever came off. */
  private break(v: Vehicle): void {
    const { damage, car } = v;
    const { vx, vz } = car.state;
    const lost = this.model.wear(damage);
    const jump = damage.wear - this.worn;
    this.worn = damage.wear;
    this.shed = lost.at(-1)?.name ?? null;
    for (const p of lost) this.fx.debris.drop(p, vx, vz, v.s);
    if (jump < 0.03) return;
    const d = damage.dents.at(-1)!;
    const at = this.at(d.x, 0.5, d.z);
    this.fx.debris.burst(at.x, at.y, at.z, vx, vz, Math.min(22, Math.round(3 + jump * 60)), this.chips);
  }

  /** Lamps only glare at a camera they point towards. */
  glare(camera: THREE.Vector3, v: Vehicle, pose: Pose): void {
    const facing = (camera.x - pose.x) * Math.sin(pose.yaw) + (camera.z - pose.z) * Math.cos(pose.yaw);
    const view = facing / Math.max(1, camera.distanceTo(this.model.root.position));
    const on = this.visible && this.lit ? 1 : 0;
    const front = smoothstep(0.25, 0.8, view) * on;
    const back = smoothstep(0.25, 0.8, -view) * on;
    const braking = v.car.out.braking;
    const { lightbar } = this.spec.body;
    const { lamps, dark } = this.model;
    [1, -1].forEach((side, i) => {
      const slot = this.slot * HALOS_PER_CAR + i;
      this.fx.halos.set(slot, this.at(...lamps[i].at), 1.15, HEAD_COLOUR, dark[i] ? 0 : 0.5 * front);
      this.fx.halos.set(slot + 2, this.at(...lamps[i + 2].at), braking ? 1.6 : 0.8, TAIL_COLOUR, dark[i + 2] ? 0 : (braking ? 0.7 : 0.25) * back);
      if (lightbar) {
        const [bx, by, bz] = lightbar.at;
        const glow = this.visible ? this.beacon[i] * 0.85 : 0;
        this.fx.halos.set(slot + 4, this.at(bx + side * lightbar.half * 0.6, by + 0.08, bz), 3.2, BEACONS[i], glow);
      }
    });
  }

  /** Smoke and rubber from whichever tyres are sliding, and what the damage gives off. */
  leaveMarks(dt: number, v: Vehicle): void {
    const { out, state } = v.car;
    this.rub(dt, v);
    this.steam(dt, v);
    const travel = clamp(out.speed / 9, 0, 1);
    const rear = smoothstep(1.6, 6, out.slideRear) * Math.max(travel, clamp(out.wheelSpin / 12, 0, 1));
    const front = smoothstep(2.6, 7, out.slideFront) * travel * 0.6;
    const { track, frontAxle, rearAxle } = this.spec.body;
    for (let i = 0; i < 4; i++) {
      const p = this.at(i % 2 ? -track : track, 0.022, i < 2 ? rearAxle : frontAxle);
      this.fx.skids.lay(this.slot * 4 + i, p, (i < 2 ? rear : front) * 0.72);
    }

    this.smokeDebt = Math.min(this.smokeDebt + rear * dt * 74, 8);
    while (this.smokeDebt > 1) {
      this.smokeDebt--;
      const side = Math.random() < 0.5 ? 1 : -1;
      const p = this.at(side * track, 0.16, rearAxle - 0.16);
      // Spinning tyres throw smoke backwards; the rest hangs where it was made.
      const back = -clamp(out.wheelSpin, 0, 12) * 0.22;
      const sin = Math.sin(state.yaw);
      const cos = Math.cos(state.yaw);
      const wander = (): number => (Math.random() - 0.5) * 1.3;
      this.fx.smoke.emit(
        p.x,
        p.y,
        p.z,
        state.vx * 0.22 + sin * back + wander(),
        0.35 + Math.random() * 0.7,
        state.vz * 0.22 + cos * back + wander(),
        rear,
        out.braking ? 1 : 0.25,
      );
    }
  }

  /** Sparks and a dark line wherever the car is dragged along the rail. */
  private rub(dt: number, v: Vehicle): void {
    const { state, out } = v.car;
    const y = this.model.root.position.y + 0.64;
    const on = v.sinceRail < 0.07 && out.speed > 2;
    // Just proud of the beam, on the side the car is.
    const p = this.tmp.set(v.contactX + v.contactNX * 0.085, y, v.contactZ + v.contactNZ * 0.085);
    this.fx.scrapes.lay(this.slot, p, on ? 0.5 + clamp(out.speed / 40, 0, 0.35) : 0);
    this.sparkDebt = on ? this.sparkDebt + dt * Math.min(90, 14 + out.speed * 3.4) : 0;
    const n = Math.floor(this.sparkDebt);
    this.sparkDebt -= n;
    if (n) this.fx.sparks.burst(v.contactX, y - 0.15, v.contactZ, state.vx, state.vz, n);
  }

  /** A hurt engine smokes, thinly at first and black by the end. */
  private steam(dt: number, v: Vehicle): void {
    const { wear } = v.damage;
    if (wear < 0.5) return;
    const bad = smoothstep(0.5, 1, wear);
    this.steamDebt = Math.min(this.steamDebt + dt * (4 + bad * 12), 3);
    const { state } = v.car;
    const front = this.spec.body.frontAxle;
    while (this.steamDebt > 1) {
      this.steamDebt--;
      const p = this.at((Math.random() - 0.5) * 0.9, 0.86, front - 0.25 + Math.random() * 0.5);
      const wander = (): number => (Math.random() - 0.5) * 0.7;
      this.fx.smoke.emit(p.x, p.y, p.z, state.vx * 0.55 + wander(), 2 + Math.random(), state.vz * 0.55 + wander(), 0.25 + bad * 0.25, -smoothstep(0.6, 0.95, wear));
    }
  }
}
