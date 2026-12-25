import { describe, expect, it } from 'vitest';
import { CARS } from '../src/cars';
import { PATROL } from '../src/cars/patrol';
import { MAPS } from '../src/maps';
import { HOSHIGURE } from '../src/maps/hoshigure';
import { Autopilot } from '../src/sim/autopilot';
import { Run } from '../src/sim/run';
import { FIXED_DT } from '../src/sim/stepper';
import { Track } from '../src/sim/track';
import { defaultTuning } from '../src/sim/tuning';

/** A repeatable stand-in for Math.random. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

it('every map has its own name and address', () => {
  expect(new Set(MAPS.map((m) => m.id)).size).toBe(MAPS.length);
  expect(new Set(MAPS.map((m) => m.name)).size).toBe(MAPS.length);
});

it('the first pass is the road it has always been', () => {
  const t = new Track(HOSHIGURE);
  expect(t.count).toBe(2018);
  // Taken before maps became data.
  const end = t.at(t.finishS);
  expect(t.layBys.map((l) => Math.round(l.s))).toEqual([345, 546, 738, 832, 950, 1171, 1270, 1467, 1569, 1697]);
  expect([end.x, end.y, end.z].map((v) => v.toFixed(3))).toEqual(['725.478', '-93.390', '356.016']);
});

for (const map of MAPS) {
  if (map.kind !== 'pass') continue;
  describe(map.name, () => {
    const track = new Track(map);

    it('is one smooth road that never runs into itself', () => {
      let closest = Infinity;
      for (let i = 1; i < track.count; i++) {
        const step = Math.hypot(track.x[i] - track.x[i - 1], track.z[i] - track.z[i - 1]);
        expect(step).toBeCloseTo(1, 2);
        expect(Math.abs(track.y[i] - track.y[i - 1])).toBeLessThan(0.14);
      }
      for (let i = 0; i < track.count; i += 3) {
        for (let j = i + 70; j < track.count; j += 3) {
          closest = Math.min(closest, Math.hypot(track.x[i] - track.x[j], track.z[i] - track.z[j]));
        }
      }
      expect(closest).toBeGreaterThan(track.rail * 2 + 12);
    });

    it('has rails on both sides with no gaps or jumps', () => {
      for (const side of [1, -1]) {
        for (let s = 0; s < track.length; s += 0.5) {
          const here = track.railAt(s, side);
          expect(here).toBeGreaterThanOrEqual(track.rail);
          expect(Math.abs(track.railAt(s + 0.5, side) - here)).toBeLessThan(0.4);
        }
      }
    });

    for (const spec of CARS) {
      it(`can be drifted from top to bottom in the ${spec.name}, with a rival`, () => {
        const run = new Run(track, defaultTuning(spec.tuning), spec, { rival: CARS.find((c) => c !== spec) });
        const pilot = new Autopilot(track.pilot(spec));
        let drifting = 0;
        while (!run.over && run.time < 200) {
          run.step(FIXED_DT, pilot.read(run, FIXED_DT));
          if (run.score.drifting) drifting += FIXED_DT;
          expect(Math.abs(run.offset)).toBeLessThan(track.railAt(run.s, Math.sign(run.offset)));
        }
        expect(run.finished).toBe(true);
        expect(drifting).toBeGreaterThan(12);
        expect(run.damage.wear).toBeLessThan(0.5);
        const rival = run.rival!;
        expect(rival.damage.wrecked).toBe(false);
        expect(Math.abs(rival.gap)).toBeLessThan(140);
      });
    }

    it('has patrol cars that catch a slow driver', () => {
      const run = new Run(track, defaultTuning(), CARS[0], { police: { spec: PATROL, count: 3, random: dice(3) } });
      const cop = run.police!.patrols[0];
      run.started = true;
      run.placeAt(cop.s - 6);
      cop.chase();
      run.police!.state = 'chase';
      const pilot = new Autopilot(CARS[0].pilot);
      pilot.pace = 0.8;
      for (let i = 0; i < 40 / FIXED_DT && !run.over; i++) run.step(FIXED_DT, pilot.read(run, FIXED_DT));
      expect(run.busted).toBe(true);
    });
  });
}
