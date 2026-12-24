import * as THREE from 'three';
import type { Run } from '../sim/run';
import type { Pose } from '../sim/vehicle';
import { RAIL_OFFSET } from '../sim/track';
import { clamp } from './toon';

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Follows the direction of travel, then swings part of the way towards the
 * nose. In a drift that opens up the view into the corner while the car sits
 * across the frame.
 */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1200);
  private yaw = 0;
  private side = 0;
  private lift = 0;
  private pull = 0;
  private shake = 0;
  private readonly look = new THREE.Vector3();
  private fresh = true;

  /** Jumps straight behind the car after a reset. */
  snap(): void {
    this.fresh = true;
  }

  kick(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** Looks back at the car from the front corner, beside the title card. */
  showcase(time: number, run: Run, pose: Pose): void {
    this.corner(time, run, pose, 1, 6, 1.35);
  }

  /** The same corner view once busted, with the patrol car on the bumper behind. */
  arrest(time: number, run: Run, pose: Pose): void {
    // From whichever side has more road, so the rail stays out of the way.
    const road = run.track.at(run.s);
    const across = Math.cos(pose.yaw) * road.tz + Math.sin(pose.yaw) * road.tx;
    const side = run.offset * across > 0 ? 1 : -1;
    this.corner(time, run, pose, side, 7.5, 1.9);
  }

  private corner(time: number, run: Run, pose: Pose, side: number, distance: number, height: number): void {
    const { camera } = this;
    const turn = pose.yaw + Math.PI - side * 0.62 + Math.sin(time * 0.35) * 0.16;
    const wide = clamp(camera.aspect - 0.9, 0, 1);
    // Facing direction is (sin, cos), so its right is (-cos, sin).
    const fx = Math.sin(turn);
    const fz = Math.cos(turn);
    const x = pose.x - fx * distance;
    const z = pose.z - fz * distance;
    const ground = run.track.at(run.track.locate(x, z, run.s).s).y;
    camera.position.set(x, ground + height, z);
    this.look.set(pose.x + fz * 1.6 * wide, pose.y + 0.62, pose.z - fx * 1.6 * wide);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.look);
    camera.fov = 46;
    camera.updateProjectionMatrix();
    this.fresh = true;
  }

  update(dt: number, run: Run, pose: Pose): void {
    const t = run.car.tuning;
    const o = run.car.out;
    const road = run.track.at(run.s);

    // Direction of travel is meaningless when nearly stopped or reversing.
    const moving = clamp((o.forward - 2) / 5, 0, 1);
    const slide = clamp(o.drift, -1.4, 1.4) * moving;
    let goal = pose.yaw + slide * (1 - t.camSwing);
    // Lean towards where the road goes next.
    const ahead = run.track.at(run.s + 9 + o.speed * 0.45);
    const bend = wrap(Math.atan2(ahead.tx, ahead.tz) - goal);
    if (o.forward > 1) goal += clamp(bend, -0.9, 0.9) * t.camRoadLook * moving;

    if (this.fresh) {
      this.yaw = goal;
      this.lift = pose.y;
      this.pull = 0;
      this.shake = 0;
    }
    this.yaw += wrap(goal - this.yaw) * (1 - Math.exp(-dt * t.camLag));
    this.lift += (pose.y - this.lift) * (1 - Math.exp(-dt * 14));
    this.pull += (clamp(o.accelLong * 0.045, -0.5, 0.45) - this.pull) * (1 - Math.exp(-dt * 3));

    const distance = t.camDistance + this.pull + o.speed * 0.012;
    let x = pose.x - Math.sin(this.yaw) * distance;
    let z = pose.z - Math.cos(this.yaw) * distance;
    // Stay inside the rails so rock faces never block the view.
    const at = run.track.locate(x, z, run.s - distance * 0.6);
    const limit = RAIL_OFFSET + 0.35;
    const over = at.offset - clamp(at.offset, -limit, limit);
    this.side = over;
    const p = run.track.at(at.s);
    x -= p.tz * this.side;
    z += p.tx * this.side;

    this.shake *= Math.exp(-dt * 7);
    const rumble = this.shake * 0.16 + clamp((o.speed - 26) / 25, 0, 1) * 0.012;
    const jx = (Math.random() - 0.5) * rumble;
    const jy = (Math.random() - 0.5) * rumble;
    // On a slope the camera's own patch of road sets a floor for its height.
    const height = Math.max(this.lift + t.camHeight, p.y + t.camHeight * 0.75);
    this.camera.position.set(x + jx, height + jy, z);

    const reach = 3.2;
    this.look.set(
      pose.x + Math.sin(this.yaw) * reach,
      this.lift + 0.95 + road.grade * reach * Math.cos(this.yaw - Math.atan2(road.tx, road.tz)),
      pose.z + Math.cos(this.yaw) * reach,
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    this.camera.rotateZ(clamp(slide * 0.06, -0.05, 0.05));

    const fov = t.camFov + clamp((o.speed - 12) / 28, 0, 1) * 13;
    if (this.fresh) this.camera.fov = fov;
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * 3));
    this.camera.updateProjectionMatrix();
    this.fresh = false;
  }
}
