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
