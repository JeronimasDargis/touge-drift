import { describe, expect, it } from 'vitest';
import { COUPE } from '../src/cars/coupe';
import { PATROL } from '../src/cars/patrol';
import { WREN } from '../src/cars/wren';
import { Run } from '../src/sim/run';
import { FIXED_DT } from '../src/sim/stepper';
import type { Street } from '../src/sim/street';
import type { StreetRival } from '../src/sim/streetRival';
import { Tourist } from '../src/sim/tourist';
import { defaultTuning } from '../src/sim/tuning';
import { city, dice, drive, on, out, sic } from './cityRuns';

describe('the rival in the city', () => {
  it('joins in when the player is about, and slides', { timeout: 20_000 }, () => {
    let together = 0;
    let sliding = 0;
    let time = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const run = new Run(city, defaultTuning(), COUPE, { rival: WREN, police: { spec: PATROL, count: 0, random: dice(seed) } });
      const rival = run.rival as StreetRival;
      const driver = new Tourist(city, COUPE, dice(seed * 13));
      run.started = true;
      for (let i = 0; i < 60 / FIXED_DT && !run.over; i++) {
        run.step(FIXED_DT, driver.read(run, FIXED_DT));
        time += FIXED_DT;
        if (!rival.tandem) continue;
        together += FIXED_DT;
        if (Math.abs(rival.car.out.drift) > 0.2 && rival.car.out.speed > 5) sliding += FIXED_DT;
      }
      expect(rival.damage.wrecked).toBe(false);
    }
    expect(together / time).toBeGreaterThan(0.2);
    expect(sliding).toBeGreaterThan(4);
  });

  it('keeps out of a chase', () => {
    const run = out(8, true);
    on(run, 'Quayside', 60, 0, 10);
    sic(run, city.streets.indexOf(run.line as Street), 20);
    for (let i = 0; i < 30; i++) run.step(FIXED_DT, drive);
    expect((run.rival as StreetRival).tandem).toBe(false);
  });
});
