import { describe, expect, it } from 'vitest';
import { COUPE } from '../src/cars/coupe';
import { FIXED_DT } from '../src/sim/stepper';
import type { Street } from '../src/sim/street';
import type { StreetPolice } from '../src/sim/streetPolice';
import { Tourist } from '../src/sim/tourist';
import { city, dice, drive, halt, on, out, sic } from './cityRuns';

describe('police in the city', () => {
  it.each(city.streets.map((s, id) => [s.spec.name, id] as const))('reach a player who has stopped, from %s', (_, id) => {
    const random = dice(31 + id);
    {
      const street = city.streets[id];
      const run = out(id + 1);
      const at = city.streets[Math.floor(random() * city.streets.length)];
      on(run, at.spec.name, at.length * (0.2 + random() * 0.6));
      // This is about finding the way, so nobody gives up or gets away.
      run.car.tuning.escapeTime = 1e6;
      const police = run.police as StreetPolice;
      for (const p of police.patrols.slice(1)) p.knockOut();
      sic(run, id, street.length / 2);
      const car = police.patrols[0];
      let t = 0;
      while (t < 75 && car.distance > 12) {
        police.seen = true;
        run.step(FIXED_DT, halt(run));
        t += FIXED_DT;
        if (run.over) break;
      }
      expect(car.reach(run), `${street.spec.name} to ${at.spec.name}`).toBeLessThan(13);
      expect(car.damage.wrecked).toBe(false);
    }
  });

  it('catch a player who stops', () => {
    const run = out(3);
    on(run, 'Quayside', 60, 0, 15);
    sic(run, city.streets.indexOf(run.line as Street), 30);
    for (let i = 0; i < 40 / FIXED_DT && !run.over; i++) run.step(FIXED_DT, halt(run));
    expect(run.busted).toBe(true);
  });

  it('carry on with the chase when the player is put back on the street', () => {
    const run = out(5);
    on(run, 'Quayside', 60, 0, 10);
    sic(run, city.streets.indexOf(run.line as Street), 20);
    run.step(FIXED_DT, drive);
    run.recover();
    run.step(FIXED_DT, drive);
    expect(run.police!.state).toBe('chase');
  });

  it('lose a player now and then, and get about without wrecking or getting stuck', { timeout: 20_000 }, () => {
    let wrecked = 0;
    let stuck = 0;
    let escaped = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const run = out(seed);
      run.car.tuning.damage = 0;
      const driver = new Tourist(city, COUPE, dice(seed * 77));
      const still = new Map<object, number>();
      run.started = true;
      for (let i = 0; i < 60 / FIXED_DT && !run.over; i++) {
        run.step(FIXED_DT, driver.read(run, FIXED_DT));
        escaped += run.events.splice(0).filter((e) => e.kind === 'escaped').length;
        for (const p of run.police!.patrols) {
          const t = p.state === 'chasing' && p.car.out.speed < 1 && run.car.out.speed > 4 ? (still.get(p) ?? 0) + FIXED_DT : 0;
          if (t > 6 && (still.get(p) ?? 0) <= 6) stuck++;
          still.set(p, t);
        }
      }
      wrecked += run.police!.patrols.filter((p) => p.damage.wrecked).length;
    }
    expect(escaped).toBeGreaterThan(0);
    expect(wrecked).toBeLessThanOrEqual(2);
    expect(stuck).toBeLessThanOrEqual(2);
  });
});
