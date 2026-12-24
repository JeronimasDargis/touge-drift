import type { Car } from './car';
import { CAR_HALF_LENGTH, CAR_HALF_WIDTH } from './tuning';
import { RAIL_OFFSET, type Track, type TrackPosition } from './track';

/** Clear road kept between the barriers across each end of the pass. */
const END_GAP = 5;

export interface RailContact {
  touching: boolean;
  /** Speed into the rail at first contact, m/s. */
  impact: number;
  /** Contact point in the world. */
  x: number;
  z: number;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Keeps the car's four corners between the guardrails. The push is applied as
 * an impulse at the corner that touched, so a glancing hit scrapes along and a
 * square one bounces back. The car is always moved fully clear, so it cannot
 * sink into or pass through the rail.
 */
export function collideWithRails(car: Car, track: Track, hint: number, dt: number): RailContact {
  const s = car.state;
  const t = car.tuning;
  const contact: RailContact = { touching: false, impact: 0, x: 0, z: 0 };

  for (let pass = 0; pass < 3; pass++) {
    let depth = 0;
    let px = 0;
    let pz = 0;
    let nx = 0;
    let nz = 0;
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    for (let c = 0; c < 4; c++) {
      const f = c < 2 ? CAR_HALF_LENGTH : -CAR_HALF_LENGTH;
      const l = c % 2 === 0 ? CAR_HALF_WIDTH : -CAR_HALF_WIDTH;
      const cx = f * sin + l * cos;
      const cz = f * cos - l * sin;
      const at: TrackPosition = track.locate(s.x + cx, s.z + cz, hint);
      const road = track.at(at.s);
      const side = Math.abs(at.offset) - RAIL_OFFSET;
      if (side > depth) {
        const inward = -Math.sign(at.offset);
        depth = side;
        px = cx;
        pz = cz;
        nx = inward * road.tz;
        nz = inward * -road.tx;
      }
      const end = at.s < END_GAP ? END_GAP - at.s : END_GAP - (track.length - at.s);
      if (end > depth) {
        const dir = at.s < END_GAP ? 1 : -1;
        depth = end;
        px = cx;
        pz = cz;
        nx = dir * road.tx;
        nz = dir * road.tz;
      }
    }
    if (depth <= 0) break;

    contact.touching = true;
    contact.x = s.x + px;
    contact.z = s.z + pz;
    s.x += nx * (depth + 0.002);
    s.z += nz * (depth + 0.002);

    const vx = s.vx + s.yawRate * pz;
    const vz = s.vz - s.yawRate * px;
    const into = -(vx * nx + vz * nz);
    if (into <= 0) continue;
    contact.impact = Math.max(contact.impact, into);
    const arm = nx * pz - nz * px;
    const push = ((1 + t.railBounce) * into) / (1 / t.mass + (arm * arm) / t.yawInertia);
    // Friction runs along the rail against the sliding direction.
    const ax = -nz;
    const az = nx;
    const along = vx * ax + vz * az;
    const armAlong = ax * pz - az * px;
    const stop = Math.abs(along) / (1 / t.mass + (armAlong * armAlong) / t.yawInertia);
    const drag = -Math.sign(along) * Math.min(t.railFriction * push, stop);
    const jx = nx * push + ax * drag;
    const jz = nz * push + az * drag;
    s.vx += jx / t.mass;
    s.vz += jz / t.mass;
    s.yawRate += (jx * pz - jz * px) / t.yawInertia;
  }

  if (contact.touching) {
    // Ease the car round to run along the rail instead of digging its nose in.
    const at = track.locate(s.x, s.z, hint);
    const road = track.at(at.s);
    let error = wrap(Math.atan2(road.tx, road.tz) - s.yaw);
    if (Math.abs(error) > Math.PI * 0.6) error = wrap(error + Math.PI);
    const pressing = Math.min(1, car.out.speed / 3 + car.out.throttle);
    s.yawRate += t.railStraighten * error * pressing * dt * 10;
    s.yawRate *= Math.exp(-dt * 3);
    car.readMotion();
  }
  return contact;
}
