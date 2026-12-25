import { describe, expect, it } from 'vitest';
import { COUPE } from '../src/cars/coupe';
import { AKARIGAURA } from '../src/maps/akarigaura';
import type { CarInput } from '../src/sim/car';
import { City } from '../src/sim/city';
import { Run } from '../src/sim/run';
import { FIXED_DT } from '../src/sim/stepper';
import { defaultTuning } from '../src/sim/tuning';

const city = new City(AKARIGAURA);
const drive: CarInput = { steer: 0, throttle: 1, brake: 0, handbrake: false };

/** A repeatable stand-in for Math.random. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Puts a run on a street, moving. */
function on(run: Run, name: string, s: number, offset = 0, speed = 0): void {
  run.started = true;
  run.line = city.streets.find((k) => k.spec.name === name)!;
  run.placeAt(s, offset);
  const c = run.car.state;
  c.vx = Math.sin(c.yaw) * speed;
  c.vz = Math.cos(c.yaw) * speed;
  c.wheelSpeed = speed / 0.3;
  run.car.readMotion();
}

describe('the street network', () => {
  it('is all one piece, with no dead ends', () => {
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) for (const e of city.exits[queue.pop()!]) if (!seen.has(e.to) && seen.add(e.to)) queue.push(e.to);
    expect(seen.size).toBe(city.junctions.length);
    for (const exits of city.exits) expect(exits.length).toBeGreaterThanOrEqual(2);
    // Every street is part of it, along its whole length.
    city.streets.forEach((street, id) => {
      const covered = city.edges.filter((e) => e.street === id && e.end > e.start).reduce((sum, e) => sum + e.length, 0);
      expect(covered).toBeGreaterThan(street.length - 1);
    });
  });

  it('has a drivable surface all along every street, wide enough and with no steps', () => {
    for (const street of city.streets) {
      let y = street.at(0).y;
      for (let s = 0; s <= street.length; s += 1) {
        const p = street.at(s);
        for (const o of [0, 0.7, -0.7]) {
          const k = o * street.half;
          expect(city.depth(p.x + p.tz * k, p.z - p.tx * k, p.y)).toBeLessThan(-0.2 * street.half);
        }
        expect(Math.abs(p.y - y)).toBeLessThan(0.2);
        y = p.y;
      }
    }
  });
});

describe('driving in the city', () => {
  it('never lets a car through a wall, wherever it is thrown', () => {
    const random = dice(11);
    for (let n = 0; n < 60; n++) {
      const run = new Run(city, defaultTuning(), COUPE);
      run.car.tuning.damage = 0;
      const street = city.streets[Math.floor(random() * city.streets.length)];
      on(run, street.spec.name, random() * street.length);
      const c = run.car.state;
      c.yaw = random() * 6.28;
      c.vx = Math.sin(c.yaw) * 30;
      c.vz = Math.cos(c.yaw) * 30;
      run.car.readMotion();
      const input = { ...drive, steer: random() * 1.2 - 0.6 };
      for (let i = 0; i < 4 / FIXED_DT; i++) {
        run.step(FIXED_DT, input);
        expect(city.depth(c.x, c.z, run.y)).toBeLessThan(0);
      }
    }
  });

  it('keeps the flyover and the streets under it apart', () => {
    const sky = city.streets.find((s) => s.spec.name === 'Skyway')!;
    const high = new Run(city, defaultTuning(), COUPE);
    on(high, 'Skyway', sky.length / 2, 0, 15);
    for (let i = 0; i < 120; i++) high.step(FIXED_DT, drive);
    expect(high.y - city.ground(high.car.state.x, high.car.state.z)).toBeGreaterThan(7);
    const low = new Run(city, defaultTuning(), COUPE);
    on(low, 'Akari Avenue north', 12, 0, 15);
    for (let i = 0; i < 360; i++) low.step(FIXED_DT, drive);
    expect(low.y - city.ground(low.car.state.x, low.car.state.z)).toBeLessThan(0.1);
    expect(low.s).toBeGreaterThan(45);
  });

  it('damages the car against a wall, and a recovery mends nothing', () => {
    const run = new Run(city, defaultTuning(), COUPE);
    on(run, 'Tile Street', 40, 0, 20);
    run.car.state.yaw += 0.9;
    for (let i = 0; i < 240; i++) run.step(FIXED_DT, drive);
    const { wear } = run.damage;
    expect(wear).toBeGreaterThan(0.02);
    run.recover();
    expect(run.damage.wear).toBe(wear);
    const c = run.car.state;
    expect(city.depth(c.x, c.z, run.y)).toBeLessThan(-1.2);
  });

  it('puts the car back on the nearest street from anywhere, on the right level', () => {
    const random = dice(5);
    const run = new Run(city, defaultTuning(), COUPE);
    run.started = true;
    for (let n = 0; n < 200; n++) {
      const street = city.streets[Math.floor(random() * city.streets.length)];
      on(run, street.spec.name, random() * street.length, (random() - 0.5) * street.half);
      const { x, z } = run.car.state;
      const y = run.y;
      run.recover();
      expect(Math.hypot(run.car.state.x - x, run.car.state.z - z)).toBeLessThan(18);
      expect(Math.abs(run.y - y)).toBeLessThan(1.5);
      expect(run.time).toBeGreaterThanOrEqual(0);
    }
  });

  it('scores drifts and never finishes', () => {
    const run = new Run(city, defaultTuning(), COUPE);
    run.car.tuning.damage = 0;
    // Round and round in the car park.
    on(run, 'Car park way', 40, 0, 9);
    let drifting = 0;
    for (let i = 0; i < 12 / FIXED_DT; i++) {
      run.step(FIXED_DT, { ...drive, steer: 1, handbrake: i % 240 < 40 });
      if (run.score.drifting) drifting += FIXED_DT;
    }
    expect(drifting).toBeGreaterThan(0.5);
    expect(run.over).toBe(false);
  });
});
