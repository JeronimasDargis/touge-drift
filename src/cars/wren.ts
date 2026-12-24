import type { CarSpec } from './spec';

const BELT = 0.84;
const ROOF = 1.29;

/**
 * An original 1980s-style light hatch coupe: short, upright at the back, with
 * a long roof cut off square and a body-coloured nose. Lighter and less
 * powerful than the Coupe, and quicker to swing round.
 */
export const WREN: CarSpec = {
  id: 'wren',
  name: 'Wren',
  blurb: 'Light and eager. Less power, but the back comes round with hardly a tug.',
  chassis: {
    gears: [3.75, 2.3, 1.62, 1.22, 0.98],
    wheelRadius: 0.285,
    halfLength: 1.88,
    halfWidth: 0.79,
  },
  tuning: {
    mass: 830,
    yawInertia: 1060,
    cgToFront: 1.09,
    cgToRear: 1.13,
    cgHeight: 0.49,
    gripRear: 1.5,
    engineTorque: 205,
    engineBraking: 48,
    redline: 8300,
    brakeForce: 9500,
    handbrakeTorque: 1150,
    dragArea: 0.55,
  },
  pilot: {
    hairpinGrip: 7.22, sweeperGrip: 6.83, braking: 7.95, look: 0.487, entryLead: 0.741, exitLead: 0.0788,
    driftFrom: 0.0433, pullHairpin: 0.343, pullSweeper: 0.29, wide: 2.17, angleBase: 26.8, angleBend: 81.8,
    hold: 0.307, damp: 0.565, path: 4.58, liftOver: 2.92, steer: 1.37, settle: 0.312,
  },
  body: {
    halfWidth: 0.76,
    frontAxle: 1.09,
    rearAxle: -1.13,
    axleHeight: 0.285,
    track: 0.68,
    archRadius: 0.355,
    colours: { paint: 0x1fa08c, trim: 0xf2b84b, glass: 0x22304a, rim: 0xd9a441, accent: 0xf2b84b },
    outline: [
      [-1.8, 0.3],
      [-1.86, 0.42],
      [-1.84, 0.84],
      [-1.76, 0.87],
      [-0.4, BELT],
      [0.66, BELT],
      [1.2, 0.76],
      [1.7, 0.63],
      [1.86, 0.54],
      [1.87, 0.34],
      [1.8, 0.23],
    ],
    // Long flat roof and a steep tailgate
    cabin: [
      [0.72, BELT],
      [0.16, ROOF],
      [-1.32, ROOF - 0.035],
      [-1.76, BELT + 0.02],
    ],
    cabinWidth: [0.7, 0.575],
    door: [-0.42, 0.56],
    windows: [
      [[0.53, BELT + 0.045], [0.13, ROOF - 0.065], [-0.34, ROOF - 0.07], [-0.34, BELT + 0.045]],
      [[-0.46, BELT + 0.045], [-0.46, ROOF - 0.07], [-0.98, ROOF - 0.08], [-1.1, BELT + 0.16], [-1.0, BELT + 0.05]],
      // Small slanted port in the rear pillar
      [[-1.2, BELT + 0.2], [-1.1, ROOF - 0.09], [-1.28, ROOF - 0.095], [-1.42, BELT + 0.2]],
    ],
    slabs: [
      { points: [[0.18, ROOF - 0.01], [0.12, ROOF + 0.022], [-1.26, ROOF - 0.005], [-1.34, ROOF - 0.045]], halfWidth: 0.585 },
      // Roof spoiler carried past the tailgate
      { points: [[-1.2, ROOF - 0.01], [-1.24, ROOF + 0.035], [-1.6, ROOF + 0.02], [-1.61, ROOF - 0.02]], halfWidth: 0.56 },
    ],
    flank: null,
    decals: [
      // One broad stripe that kicks up over the rear wheel
      { finish: 'accent', points: [[-0.72, 0.47], [0.7, 0.4], [0.7, 0.48], [-0.76, 0.57]] },
      { finish: 'accent', points: [[-1.55, 0.72], [-0.92, 0.72], [-0.7, 0.57], [-0.62, 0.65], [-0.88, 0.8], [-1.6, 0.8]] },
    ],
    parts: [
      // Door seams and handles
      { finish: 'black', size: [0.012, 0.42, 0.014], at: [0.762, 0.6, 0.56], mirror: true },
      { finish: 'black', size: [0.012, 0.42, 0.014], at: [0.762, 0.62, -0.42], mirror: true },
      { finish: 'black', size: [0.03, 0.035, 0.13], at: [0.766, 0.74, -0.3], mirror: true },
      // Slim black bumpers with a deep chin
      { finish: 'black', size: [1.52, 0.1, 0.14], at: [0, 0.4, 1.83] },
      { finish: 'black', size: [1.36, 0.1, 0.2], at: [0, 0.25, 1.78] },
      { finish: 'black', size: [1.54, 0.16, 0.14], at: [0, 0.4, -1.83] },
      // Spot lamps in a slot
      { finish: 'black', size: [0.5, 0.09, 0.05], at: [0, 0.52, 1.85] },
      { finish: 'headlight', size: [0.13, 0.13, 0.05], at: [0.42, 0.53, 1.86], mirror: true },
      { finish: 'headlight', size: [0.13, 0.13, 0.05], at: [0.58, 0.53, 1.86], mirror: true },
      { finish: 'indicator', size: [0.06, 0.12, 0.08], at: [0.71, 0.53, 1.83], mirror: true },
      // Bonnet scoop, off centre
      { finish: 'black', size: [0.34, 0.03, 0.16], at: [-0.22, 0.76, 1.16] },
      // Door mirrors
      { finish: 'black', size: [0.14, 0.1, 0.1], at: [0.77, 0.9, 0.52], mirror: true },
      // Tail: upright lamps at the corners joined by a thin bar
      { finish: 'black', size: [1.44, 0.3, 0.04], at: [0, 0.66, -1.85] },
      { finish: 'tail', size: [0.13, 0.26, 0.03], at: [0.62, 0.66, -1.875], mirror: true },
      { finish: 'indicator', size: [0.08, 0.26, 0.03], at: [0.5, 0.66, -1.875], mirror: true },
      { finish: 'tail', size: [0.88, 0.035, 0.03], at: [0, 0.77, -1.875] },
      { finish: 'steel', size: [0.1, 0.08, 0.18], at: [-0.42, 0.28, -1.86] },
      { finish: 'steel', size: [0.1, 0.08, 0.18], at: [-0.28, 0.28, -1.86] },
    ],
    lamps: { front: [0.5, 0.53, 1.9], rear: [0.62, 0.66, -1.92] },
    plate: { region: '峠 330', number: '09-14', at: [0, 0.63, -1.885] },
  },
};
