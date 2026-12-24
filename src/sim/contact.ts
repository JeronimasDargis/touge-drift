import type { Car } from './car';

/** Each car is a row of circles, so corners round off and never hook. */
const CIRCLES = 5;
/** Most the cars are eased apart in one step, m. Soft, so overlaps never fling. */
const MAX_PUSH = 0.03;
/** Most one knock may change how fast a car turns, rad/s. */
const MAX_TWIST = 0.8;

export interface CarContact {
  /** Closing speed at first touch, m/s. */
  impact: number;
  x: number;
  z: number;
  /** From the first car towards the second. */
  nx: number;
  nz: number;
}

/**
 * Pushes two cars apart. Closing speed is taken out with one impulse at the
 * averaged contact point, and overlap is eased out separately without adding
 * any speed. Turning is softened and capped, so a nudge unsettles a car but
 * cannot throw it.
 */
export function collideCars(a: Car, b: Car): CarContact | null {
  const p = a.state;
  const q = b.state;
  const reach = a.chassis.halfLength + b.chassis.halfLength;
  if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 > reach * reach) return null;

  const ra = a.chassis.halfWidth;
  const rb = b.chassis.halfWidth;
  const la = a.chassis.halfLength - ra;
  const lb = b.chassis.halfLength - rb;
  const sa = Math.sin(p.yaw);
  const ca = Math.cos(p.yaw);
  const sb = Math.sin(q.yaw);
  const cb = Math.cos(q.yaw);

  let total = 0;
  let depth = 0;
  let nx = 0;
  let nz = 0;
  let x = 0;
  let z = 0;
  for (let i = 0; i < CIRCLES; i++) {
    const f = la * ((2 * i) / (CIRCLES - 1) - 1);
    const ax = p.x + sa * f;
    const az = p.z + ca * f;
    for (let k = 0; k < CIRCLES; k++) {
      const g = lb * ((2 * k) / (CIRCLES - 1) - 1);
      const dx = q.x + sb * g - ax;
      const dz = q.z + cb * g - az;
      const d = Math.hypot(dx, dz);
      const over = ra + rb - d;
      if (over <= 0 || d < 1e-6) continue;
      depth = Math.max(depth, over);
      total += over;
      nx += (dx / d) * over;
      nz += (dz / d) * over;
      x += (ax + (dx / d) * (ra - over / 2)) * over;
      z += (az + (dz / d) * (ra - over / 2)) * over;
    }
  }
  // Just touching counts as apart.
  if (depth < 1e-4) return null;
  x /= total;
  z /= total;
  let n = Math.hypot(nx, nz);
  if (n < 0.2 * total) {
    // Nearly on top of each other: part sideways, the short way out.
    const side = (q.x - p.x) * ca - (q.z - p.z) * sa < 0 ? -1 : 1;
    nx = ca * side;
    nz = -sa * side;
    n = 1;
  }
  nx /= n;
  nz /= n;

  const ma = 1 / a.tuning.mass;
  const mb = 1 / b.tuning.mass;
  const push = Math.min(depth, MAX_PUSH) / (ma + mb);
  p.x -= nx * push * ma;
  p.z -= nz * push * ma;
  q.x += nx * push * mb;
  q.z += nz * push * mb;

  const ax = x - p.x;
  const az = z - p.z;
  const bx = x - q.x;
  const bz = z - q.z;
  // Velocity of a at the contact, less that of b.
  const vx = p.vx + p.yawRate * az - q.vx - q.yawRate * bz;
  const vz = p.vz - p.yawRate * ax - q.vz + q.yawRate * bx;
  const into = vx * nx + vz * nz;
  let impact = 0;
  if (into > 0) {
    impact = into;
    const t = a.tuning;
    const give = (ux: number, uz: number): number =>
      ma + mb + (ux * az - uz * ax) ** 2 / t.yawInertia + (ux * bz - uz * bx) ** 2 / b.tuning.yawInertia;
    const j = ((1 + t.contactBounce) * into) / give(nx, nz);
    const tx = -nz;
    const tz = nx;
    const along = vx * tx + vz * tz;
    const rub = Math.sign(along) * Math.min(t.contactRub * j, Math.abs(along) / give(tx, tz));
    const jx = nx * j + tx * rub;
    const jz = nz * j + tz * rub;
    p.vx -= jx * ma;
    p.vz -= jz * ma;
    q.vx += jx * mb;
    q.vz += jz * mb;
    const twist = (v: number): number => Math.min(Math.max(v * t.contactTwist, -MAX_TWIST), MAX_TWIST);
    p.yawRate += twist(-(jx * az - jz * ax) / t.yawInertia);
    q.yawRate += twist((jx * bz - jz * bx) / b.tuning.yawInertia);
  }
  a.readMotion();
  b.readMotion();
  return { impact, x, z, nx, nz };
}
