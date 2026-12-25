import { bend, straight, type PassMap } from './spec';

/**
 * A narrow road straight down a cedar forest. Hairpins stacked one above the
 * next with barely room to straighten up, a walk of shrine gates halfway, and
 * a second, tighter stack below it.
 */
export const KUROSUGI: PassMap = {
  kind: 'pass',
  id: 'kurosugi',
  name: 'Kurosugi Drop',
  sign: '黒杉落とし',
  blurb: 'Narrow, steep and dark. Stacked hairpins with hardly a breath between them.',
  arrived: 'Foot of the forest',
  road: { half: 4.2, rail: 5.4 },
  sections: [
    straight(80, -0.05),
    bend(34, 44, -0.08),
    straight(30, -0.09),
    // First stack.
    bend(-176, 16.5, -0.055),
    straight(42, -0.1),
    bend(174, 16, -0.055),
    straight(46, -0.1),
    bend(-174, 16, -0.055),
    straight(40, -0.1),
    bend(172, 16.5, -0.055),
    straight(52, -0.095),
    // Through the trees, never quite straight.
    bend(-58, 34, -0.085),
    bend(52, 32, -0.085),
    straight(26, -0.08),
    bend(-44, 36, -0.08),
    // The gates.
    straight(74, -0.07),
    bend(100, 21, -0.05),
    straight(38, -0.09),
    bend(-46, 34, -0.09),
    bend(48, 34, -0.09),
    straight(34, -0.095),
    // Second stack, closer still.
    bend(178, 15.5, -0.05),
    straight(36, -0.1),
    bend(-178, 15.5, -0.05),
    straight(34, -0.1),
    bend(178, 15.5, -0.05),
    straight(38, -0.1),
    bend(-150, 17, -0.05),
    straight(40, -0.09),
    bend(-62, 30, -0.08),
    bend(70, 28, -0.07),
    straight(120, -0.03),
  ],
  lamps: [],
  gates: [30, 639, 647, 655, 663, 671, 679, 687, 695],
  lanterns: 26,
  // So many hairpins suit the patrol cars, so they take them more gently here.
  police: { pace: 0.8 },
  scenery: {
    fog: { colour: 0x0d2430, near: 34, far: 250 },
    ambient: { sky: 0x62a0b4, ground: 0x1f3830, strength: 1.05 },
    moon: { colour: 0x9fd8e0, strength: 1.2 },
    sky: {
      low: [0.05, 0.14, 0.19],
      mid: [0.018, 0.062, 0.1],
      top: [0.006, 0.018, 0.04],
      cloud: [0.05, 0.12, 0.16],
      ridges: [
        [820, 190, 0x0f2c38, 4.4],
        [760, 140, 0x0b222c, 7.3],
        [700, 90, 0x08181f, 1.9],
      ],
      town: { lights: 160, from: 0.4, sink: 0.025 },
    },
    ground: { grass: 0x2c5140, dark: 0x17332f, soil: 0x43392f },
    trees: { count: 8200, seed: 31, near: 9.8, tall: 1.35, broadleaf: 0.78 },
  },
};
