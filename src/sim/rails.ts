import type { Car } from './car';
import type { Footing, Place, Wall } from './place';

export interface RailContact {
  touching: boolean;
  /** Speed into the rail at first contact, m/s. */
  impact: number;
  /** Where the hardest contact was, in the world. */
  x: number;
  z: number;
  /** Which way the rail pushes back there. */
  nx: number;
  nz: number;
  /** Energy rubbed away along the rail this step, J per kg of car. */
  rub: number;
}

/** Points round a car: its corners, then along its sides, nose and tail. */
const POINTS = [[1, 1], [1, -1], [-1, 1], [-1, -1], [0.35, 1], [0.35, -1], [-0.35, 1], [-0.35, -1], [1, 0], [-1, 0]];

const probe: Wall = { depth: 0, nx: 0, nz: 0 };

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Keeps the car's four corners between the guardrails. The push is applied as
 * an impulse at the corner that touched, so a glancing hit scrapes along and a
 * square one bounces back. The car is always moved fully clear, so it cannot
 * sink into or pass through the rail.
 */
export function collideWithRails(car: Car, place: Place, from: Footing, dt: number): RailContact {
  const s = car.state;
  const t = car.tuning;
  const { halfLength, halfWidth } = car.chassis;
  const contact: RailContact = { touching: false, impact: 0, x: 0, z: 0, nx: 0, nz: 0, rub: 0 };

  for (let pass = 0; pass < 3; pass++) {
    let depth = 0;
    let px = 0;
    let pz = 0;
    let nx = 0;
    let nz = 0;
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    for (let c = 0; c < (place.solid ? 10 : 4); c++) {
      const [along, across] = POINTS[c];
      const f = along * halfLength;
      const l = across * halfWidth;
      const cx = f * sin + l * cos;
      const cz = f * cos - l * sin;
      const wall = place.wall(s.x + cx, s.z + cz, from, probe);
      if (wall.depth > depth) {
        depth = wall.depth;
        px = cx;
        pz = cz;
        nx = wall.nx;
        nz = wall.nz;
      }
    }
    if (depth <= 0) break;

    const first = !contact.touching;
    contact.touching = true;
    const hx = s.x + px;
    const hz = s.z + pz;
    if (first) Object.assign(contact, { x: hx, z: hz, nx, nz });
    s.x += nx * (depth + 0.002);
    s.z += nz * (depth + 0.002);

    const vx = s.vx + s.yawRate * pz;
    const vz = s.vz - s.yawRate * px;
    const into = -(vx * nx + vz * nz);
    if (into <= 0) continue;
    if (into > contact.impact) Object.assign(contact, { impact: into, x: hx, z: hz, nx, nz });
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
    contact.rub += (Math.abs(drag) * Math.abs(along)) / t.mass;
    s.vx += jx / t.mass;
    s.vz += jz / t.mass;
    s.yawRate += (jx * pz - jz * px) / t.yawInertia;
  }

  if (contact.touching) {
    // Ease the car round to run along the rail instead of digging its nose in.
    probe.nx = contact.nx;
    probe.nz = contact.nz;
    let error = wrap(place.along(s.x, s.z, from, probe) - s.yaw);
    if (Math.abs(error) > Math.PI * 0.6) error = wrap(error + Math.PI);
    const pressing = Math.min(1, car.out.speed / 3 + car.out.throttle);
    s.yawRate += t.railStraighten * error * pressing * dt * 10;
    s.yawRate *= Math.exp(-dt * 3);
    car.readMotion();
  }
  return contact;
}
