import type { CarSpec } from './spec';

const BELT = 0.9;
const ROOF = 1.36;

/**
 * The mountain patrol: an invented force with an invented livery. A white
 * three-box saloon with a violet lower half and a mint ridge line of peaks.
 */
export const PATROL: CarSpec = {
  id: 'patrol',
  name: 'Patrol',
  chassis: {
    gears: [3.4, 2.1, 1.45, 1.08, 0.84],
    wheelRadius: 0.31,
    halfLength: 2.25,
    halfWidth: 0.86,
  },
  // Heavier and planted: strong off the mark, and braked mostly at the front so
  // it stays in line on the way into a bend.
  tuning: {
    mass: 1320,
    yawInertia: 2150,
    cgToFront: 1.28,
    cgToRear: 1.32,
    engineTorque: 430,
    gripFront: 1.52,
    gripRear: 1.78,
    brakeForce: 15000,
    brakeBias: 0.8,
  },
  // Grips round everything.
  pilot: { hairpinGrip: 11, sweeperGrip: 12, braking: 9, look: 0.45, driftFrom: 99, steer: 3.2, settle: 0.2 },
  body: {
    halfWidth: 0.84,
    frontAxle: 1.28,
    rearAxle: -1.32,
    axleHeight: 0.31,
    track: 0.75,
    archRadius: 0.38,
    colours: { paint: 0xe6eaf4, trim: 0x6d4fd6, glass: 0x24344e, rim: 0xb9c0d0, accent: 0x58e0b4 },
    outline: [
      [-2.15, 0.3],
      [-2.23, 0.46],
      [-2.21, 0.9],
      [-2.12, 0.95],
      [-1.5, BELT + 0.03],
      [-0.4, BELT],
      [0.84, BELT],
      [1.4, 0.86],
      [2.1, 0.78],
      [2.22, 0.7],
      [2.22, 0.34],
      [2.16, 0.24],
    ],
    cabin: [
      [0.88, BELT],
      [0.3, ROOF],
      [-0.86, ROOF],
      [-1.42, BELT + 0.02],
    ],
    cabinWidth: [0.77, 0.62],
    door: [-0.25, 0.74],
    windows: [
      [[0.68, BELT + 0.045], [0.28, ROOF - 0.07], [-0.2, ROOF - 0.07], [-0.2, BELT + 0.045]],
      [[-0.29, BELT + 0.045], [-0.29, ROOF - 0.07], [-0.82, ROOF - 0.07], [-1.12, BELT + 0.05]],
    ],
    slabs: [
      { points: [[0.32, ROOF - 0.01], [0.26, ROOF + 0.025], [-0.8, ROOF + 0.025], [-0.88, ROOF - 0.01]], halfWidth: 0.63 },
    ],
    flank: { top: 0.5, front: 2.2, rear: -2.2 },
    decals: [
      // Violet up to the ridge, with a mint line along the peaks
      {
        finish: 'trim',
        points: [[-2.18, 0.49], [2.18, 0.49], [2.18, 0.56], [1.3, 0.69], [0.86, 0.58], [0.3, 0.76], [-0.34, 0.57], [-0.86, 0.7], [-1.4, 0.7], [-2.18, 0.55]],
      },
      {
        finish: 'accent',
        points: [
          [2.18, 0.56], [1.3, 0.69], [0.86, 0.58], [0.3, 0.76], [-0.34, 0.57], [-0.86, 0.7], [-1.4, 0.7], [-2.18, 0.55],
          [-2.18, 0.61], [-1.4, 0.76], [-0.84, 0.76], [-0.34, 0.64], [0.3, 0.83], [0.86, 0.65], [1.3, 0.75], [2.18, 0.62],
        ],
      },
    ],
    lettering: { text: 'PATROL', at: [-0.1, 0.4], size: 0.2, colour: '#f4f6ff' },
    lightbar: { at: [0, ROOF + 0.055, -0.2], half: 0.56 },
    parts: [
      { finish: 'black', size: [0.012, 0.34, 0.014], at: [0.842, 0.72, 0.74], mirror: true },
      { finish: 'black', size: [0.012, 0.34, 0.014], at: [0.842, 0.72, -0.25], mirror: true },
      { finish: 'black', size: [0.012, 0.3, 0.014], at: [0.842, 0.74, -1.0], mirror: true },
      { finish: 'black', size: [0.03, 0.035, 0.15], at: [0.846, 0.82, -0.12], mirror: true },
      { finish: 'black', size: [0.03, 0.035, 0.15], at: [0.846, 0.82, -0.88], mirror: true },
      // Steel bumpers and a push bar
      { finish: 'black', size: [1.72, 0.15, 0.18], at: [0, 0.42, 2.2] },
      { finish: 'black', size: [1.72, 0.15, 0.18], at: [0, 0.44, -2.2] },
      { finish: 'steel', size: [0.06, 0.42, 0.07], at: [0.34, 0.55, 2.33], mirror: true },
      { finish: 'steel', size: [0.9, 0.06, 0.07], at: [0, 0.74, 2.33] },
      { finish: 'steel', size: [0.9, 0.06, 0.07], at: [0, 0.52, 2.33] },
      { finish: 'black', size: [1.0, 0.13, 0.05], at: [0, 0.65, 2.21] },
      { finish: 'trim', size: [1.5, 0.05, 0.02], at: [0, 0.86, -2.215] },
      { finish: 'paint', size: [0.14, 0.11, 0.1], at: [0.86, 0.97, 0.66], mirror: true },
      { finish: 'steel', size: [0.08, 0.07, 0.18], at: [-0.5, 0.29, -2.24] },
      { finish: 'headlight', size: [0.2, 0.14, 0.05], at: [0.62, 0.64, 2.215], mirror: true },
      { finish: 'indicator', size: [0.08, 0.14, 0.06], at: [0.78, 0.64, 2.2], mirror: true },
      { finish: 'indicator', size: [0.12, 0.16, 0.03], at: [0.74, 0.7, -2.225], mirror: true },
      { finish: 'tail', size: [0.26, 0.16, 0.03], at: [0.53, 0.7, -2.225], mirror: true },
    ],
    lamps: { front: [0.62, 0.64, 2.26], rear: [0.55, 0.7, -2.3] },
    plate: { region: '峠 700', number: '04-18', at: [0, 0.66, -2.235] },
  },
};
