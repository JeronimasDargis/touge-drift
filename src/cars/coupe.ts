import type { CarSpec } from './spec';

const BELT = 0.87;
const ROOF = 1.27;

/** An original boxy 1980s coupe. The shared tuning table is written around it. */
export const COUPE: CarSpec = {
  id: 'coupe',
  name: 'Coupe',
  blurb: 'Steady and strong. Slides when told to and holds the angle on power.',
  chassis: {
    gears: [3.5, 2.05, 1.42, 1.05, 0.84],
    wheelRadius: 0.3,
    halfLength: 2.08,
    halfWidth: 0.83,
  },
  tuning: {},
  // Found by searching for clean drifts from any gap, line or pace.
  pilot: {
    hairpinGrip: 4.86, sweeperGrip: 7.34, braking: 9.42, look: 0.516, entryLead: 0.647, exitLead: 0.0651,
    driftFrom: 0.0363, pullHairpin: 0.434, pullSweeper: 0.185, wide: 2.72, angleBase: 13.4, angleBend: 159,
    hold: 0.977, damp: 0.607, path: 3.04, liftOver: 4.25, steer: 1.43, settle: 0.163,
  },
  body: {
    halfWidth: 0.8,
    frontAxle: 1.16,
    rearAxle: -1.24,
    axleHeight: 0.3,
    track: 0.715,
    archRadius: 0.375,
    colours: { paint: 0xf0573a, trim: 0xf3ead6, glass: 0x24344e, rim: 0xf0ede2 },
    outline: [
      [-1.98, 0.3],
      [-2.05, 0.46],
      [-2.03, 0.86],
      [-1.93, 0.905],
      [-1.62, 0.885],
      [-0.4, BELT],
      [0.74, BELT],
      [1.3, 0.8],
      [1.93, 0.695],
      [2.05, 0.62],
      [2.05, 0.34],
      [2.0, 0.24],
    ],
    cabin: [
      [0.76, BELT],
      [0.14, ROOF],
      [-0.78, ROOF - 0.01],
      [-1.66, BELT + 0.03],
    ],
    cabinWidth: [0.735, 0.585],
    door: [-0.42, 0.6],
    windows: [
      [[0.56, BELT + 0.045], [0.12, ROOF - 0.065], [-0.36, ROOF - 0.065], [-0.36, BELT + 0.045]],
      [[-0.45, BELT + 0.045], [-0.45, ROOF - 0.065], [-0.75, ROOF - 0.07], [-1.13, BELT + 0.05]],
    ],
    slabs: [
      { points: [[0.16, ROOF - 0.01], [0.1, ROOF + 0.025], [-0.72, ROOF + 0.02], [-0.8, ROOF - 0.02]], halfWidth: 0.6 },
      // Ducktail
      { points: [[-1.72, 0.89], [-2.0, 0.99], [-2.06, 0.985], [-2.04, 0.86]], halfWidth: 0.72 },
    ],
    flank: { top: 0.487, front: 2.03, rear: -2.02 },
    parts: [
      // Rubbing strip
      { finish: 'black', size: [0.03, 0.045, 1.72], at: [0.804, 0.505, -0.04], mirror: true },
      { finish: 'black', size: [0.03, 0.045, 0.42], at: [0.804, 0.505, 1.8], mirror: true },
      { finish: 'black', size: [0.03, 0.045, 0.34], at: [0.804, 0.505, -1.84], mirror: true },
      // Door seams and handles
      { finish: 'black', size: [0.012, 0.36, 0.014], at: [0.802, 0.68, 0.6], mirror: true },
      { finish: 'black', size: [0.012, 0.36, 0.014], at: [0.802, 0.68, -0.42], mirror: true },
      { finish: 'black', size: [0.03, 0.035, 0.15], at: [0.806, 0.76, -0.28], mirror: true },
      // Bumpers, chin, grille and rear panel
      { finish: 'black', size: [1.62, 0.17, 0.2], at: [0, 0.42, 2.02] },
      { finish: 'black', size: [1.62, 0.17, 0.18], at: [0, 0.44, -2.02] },
      { finish: 'black', size: [1.5, 0.09, 0.22], at: [0, 0.25, 1.98] },
      { finish: 'black', size: [1.42, 0.16, 0.06], at: [0, 0.59, 2.035] },
      { finish: 'black', size: [1.44, 0.2, 0.05], at: [0, 0.67, -2.035] },
      // Bonnet vents
      { finish: 'black', size: [0.3, 0.012, 0.05], at: [0.3, 0.806, 1.27], mirror: true },
      { finish: 'black', size: [0.3, 0.012, 0.05], at: [0.3, 0.822, 1.16], mirror: true },
      // Wing mirrors, set forward as on older Japanese cars
      { finish: 'paint', size: [0.15, 0.1, 0.09], at: [0.72, 0.96, 0.98], mirror: true },
      { finish: 'black', size: [0.03, 0.12, 0.03], at: [0.7, 0.87, 0.98], mirror: true },
      { finish: 'steel', size: [0.09, 0.08, 0.2], at: [0.5, 0.29, -2.06] },
      { finish: 'headlight', size: [0.32, 0.12, 0.05], at: [0.5, 0.6, 2.05], mirror: true },
      { finish: 'indicator', size: [0.1, 0.1, 0.06], at: [0.73, 0.6, 2.04], mirror: true },
      { finish: 'indicator', size: [0.12, 0.13, 0.03], at: [0.63, 0.67, -2.055], mirror: true },
      { finish: 'tail', size: [0.36, 0.13, 0.03], at: [0.37, 0.67, -2.055], mirror: true },
    ],
    lamps: { front: [0.5, 0.6, 2.1], rear: [0.4, 0.67, -2.12] },
    plate: { region: '峠 555', number: '20-26', at: [0, 0.45, -2.115] },
  },
};
