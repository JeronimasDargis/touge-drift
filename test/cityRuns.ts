import { COUPE } from '../src/cars/coupe';
import { PATROL } from '../src/cars/patrol';
import { WREN } from '../src/cars/wren';
import { AKARIGAURA } from '../src/maps/akarigaura';
import type { CarInput } from '../src/sim/car';
import { City } from '../src/sim/city';
import { Run } from '../src/sim/run';
import type { StreetPolice } from '../src/sim/streetPolice';
import { defaultTuning } from '../src/sim/tuning';

export const city = new City(AKARIGAURA);
export const drive: CarInput = { steer: 0, throttle: 1, brake: 0, handbrake: false };

/** A repeatable stand-in for Math.random. */
export function dice(seed: number): () => number {
  let s = seed;
  const next = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  // The first few after a small seed are all small.
  for (let i = 0; i < 4; i++) next();
  return next;
}

/** Puts a run on a street, moving. */
export function on(run: Run, name: string, s: number, offset = 0, speed = 0): void {
  run.started = true;
  run.line = city.streets.find((k) => k.spec.name === name)!;
  run.placeAt(s, offset);
  const c = run.car.state;
  c.vx = Math.sin(c.yaw) * speed;
  c.vz = Math.cos(c.yaw) * speed;
  c.wheelSpeed = speed / 0.3;
  run.car.readMotion();
}

/** A run with the police out, and the rival if wanted. */
export function out(seed: number, rival = false): Run {
  return new Run(city, defaultTuning(), COUPE, {
    rival: rival ? WREN : undefined,
    police: { spec: PATROL, count: 4, random: dice(seed) },
  });
}

/** Starts a chase with one patrol car at a given spot, facing along the street. */
export function sic(run: Run, street: number, s: number): void {
  const police = run.police as StreetPolice;
  police.patrols[0].post({ street, s }, false);
  police.patrols[0].chase();
  police.state = 'chase';
  police.seen = true;
}

/** Brakes to a stop, and stays there. */
export function halt(run: Run): CarInput {
  const moving = run.car.out.forward > 0.5;
  return { steer: 0, throttle: 0, brake: moving ? 1 : 0, handbrake: !moving };
}
