import type { City } from './city';
import type { Vehicle } from './vehicle';

/** Slowing a scripted driver plans for behind another car, m/s². */
const EASY_BRAKING = 4;

/**
 * What a scripted driver does about cars in front: a top speed that keeps it
 * out of their boot, and which way to move over to get by.
 */
export function giveWay(self: Vehicle, others: readonly Vehicle[]): { cap: number; line: number } {
  let cap = Infinity;
  let line = 0;
  let nearest = 26;
  for (const o of others) {
    if (o === self) continue;
    const at = self.sight(o);
    const ahead = at.s - self.s;
    if (ahead < 0.5 || ahead > nearest) continue;
    if (Math.abs(at.offset - self.offset) > 2.1) continue;
    nearest = ahead;
    const room = ahead - o.car.chassis.halfLength - self.car.chassis.halfLength - 1.2;
    const theirs = o.car.out.speed;
    cap = room > 0 ? Math.sqrt(theirs * theirs + 2 * EASY_BRAKING * room) : Math.max(2, theirs - 2 + room);
    if (ahead < 14) line = at.offset > 0 ? -1.8 : 1.8;
  }
  return { cap, line };
}

/** Top speed while a car is still pointing well away from where its line goes, m/s. */
export function turning(self: Vehicle): number {
  const p = self.line.at(self.s + 4);
  const { yaw } = self.car.state;
  return p.tx * Math.sin(yaw) + p.tz * Math.cos(yaw) < 0.45 ? 5 : Infinity;
}

/**
 * In a city street, how far to keep to one side for a car coming the other way,
 * or null when nothing is. As far as the street allows, on the side with more room.
 */
export function makeRoom(self: Vehicle, others: readonly Vehicle[], city: City): number | null {
  const { x, z, yaw } = self.car.state;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  for (const o of others) {
    if (o === self || o.car.out.speed < 3 || Math.abs(o.y - self.y) > 3) continue;
    const b = o.car.state;
    const ahead = (b.x - x) * sin + (b.z - z) * cos;
    if (ahead < 0 || ahead > 85) continue;
    const left = (b.x - x) * cos - (b.z - z) * sin;
    if (Math.abs(left) > 9 || b.vx * sin + b.vz * cos > -0.5 * o.car.out.speed) continue;
    const at = self.sight(o);
    const side = at.offset > 0.9 ? -1 : 1;
    const p = self.line.at(self.s + 6);
    for (const k of [3.6, 3, 2.4, 1.8, 1.2]) if (city.depth(p.x + p.tz * k * side, p.z - p.tx * k * side, p.y) < -1.3) return k * side;
    return side;
  }
  return null;
}
