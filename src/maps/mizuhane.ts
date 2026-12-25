import { bend, bridge, straight, tunnel, type PassMap } from './spec';

/**
 * A wide, quick road round the shore of a lake, always with the water on the
 * right. Long sweepers held at speed, a curving tunnel under a headland, an
 * arch bridge over an inlet and one slow bend to catch out the brave.
 */
export const MIZUHANE: PassMap = {
  kind: 'pass',
  id: 'mizuhane',
  name: 'Mizuhane Shore',
  sign: '水羽湖畔',
  blurb: 'Wide, fast and flowing beside the lake. Long slides at speed, a tunnel and a bridge.',
  arrived: 'End of the shore road',
  road: { half: 5.4, rail: 7.6 },
  sections: [
    straight(120, 0),
    bend(44, 100, 0.02),
    straight(34, 0.02),
    bend(-74, 54, 0.02),
    straight(62, 0.01),
    bend(84, 50, -0.02),
    straight(74, -0.03),
    bend(-48, 105, -0.02),
    straight(40, 0),
    tunnel(straight(24, 0.01)),
    tunnel(bend(-50, 112, 0.015)),
    tunnel(straight(24, 0.01)),
    straight(52, 0),
    bend(78, 52, -0.02),
    straight(40, -0.02),
    bend(-88, 48, -0.025),
    straight(66, -0.01),
    bridge(straight(132, 0)),
    straight(56, 0.01),
    bend(-86, 48, 0.03),
    straight(68, 0.03),
    bend(98, 50, 0),
    straight(66, -0.03),
    bend(-72, 64, -0.03),
    straight(44, -0.02),
    bend(30, 125, -0.01),
    straight(84, 0),
    // The slow one.
    bend(-116, 25, 0.01),
    straight(70, 0.015),
    bend(82, 52, 0),
    straight(38, -0.01),
    bend(-62, 58, -0.015),
    straight(170, 0),
  ],
  lamps: Array.from({ length: 40 }, (_, i) => 72 + i * 64),
  chevrons: 56,
  // Found by searching for clean runs that slide the sweepers.
  pilots: {
    coupe: {
      hairpinGrip: 10.3, sweeperGrip: 7.84, braking: 11.5, look: 0.541, entryLead: 0.406, exitLead: 0.0819,
      driftFrom: 0.0188, pullHairpin: 0.575, pullSweeper: 0.257, wide: 2.12, angleBase: 18.1, angleBend: 194,
      hold: 0.737, damp: 0.507, path: 2.52, liftOver: 2.76, steer: 1.84, settle: 0.129,
    },
    wren: {
      hairpinGrip: 7.13, sweeperGrip: 10.8, braking: 10.9, look: 0.4, entryLead: 0.339, exitLead: 0.0695,
      driftFrom: 0.012, pullHairpin: 0.737, pullSweeper: 0.624, wide: 1.78, angleBase: 42.1, angleBend: 124,
      hold: 0.379, damp: 0.335, path: 4.83, liftOver: 2.87, steer: 2.01, settle: 0.234,
    },
  },
  water: { side: -1, below: 5.5 },
  scenery: {
    fog: { colour: 0x11224a, near: 120, far: 760 },
    ambient: { sky: 0x7898e4, ground: 0x2a3854, strength: 1.05 },
    moon: { colour: 0xb6c8ff, strength: 1.4 },
    sky: {
      low: [0.075, 0.125, 0.27],
      mid: [0.024, 0.054, 0.15],
      top: [0.008, 0.015, 0.056],
      cloud: [0.065, 0.105, 0.23],
      ridges: [
        [820, 120, 0x182a5a, 6.4],
        [760, 70, 0x122148, 3.3],
        [700, 40, 0x0c1735, 9.1],
      ],
      town: { lights: 700, from: -2.4, sink: -0.004 },
    },
    ground: { grass: 0x3f6650, dark: 0x274a44, soil: 0x6a6152 },
    trees: { count: 2600, seed: 57, near: 13, tall: 0.9, broadleaf: 0.42 },
  },
};
