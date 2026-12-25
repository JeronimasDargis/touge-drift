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
  road: { half: 5.2, rail: 6.7 },
  sections: [
    straight(120, 0),
    bend(48, 100, 0.02),
    bend(-84, 46, 0.02),
    straight(55, 0.01),
    bend(104, 38, -0.02),
    straight(70, -0.03),
    bend(-52, 105, -0.02),
    straight(40, 0),
    tunnel(straight(24, 0.01)),
    tunnel(bend(-56, 112, 0.015)),
    tunnel(straight(24, 0.01)),
    straight(48, 0),
    bend(92, 40, -0.02),
    bend(-112, 38, -0.025),
    straight(62, -0.01),
    bridge(straight(132, 0)),
    straight(52, 0.01),
    bend(-104, 36, 0.03),
    straight(64, 0.03),
    bend(138, 38, 0.0),
    straight(62, -0.03),
    bend(-84, 64, -0.03),
    bend(36, 125, -0.01),
    straight(84, 0),
    // The slow one.
    bend(-128, 25, 0.01),
    straight(66, 0.015),
    bend(96, 44, 0),
    bend(-72, 50, -0.015),
    straight(180, 0),
  ],
  lamps: Array.from({ length: 40 }, (_, i) => 72 + i * 64),
  chevrons: 56,
  // Found by searching for clean runs that slide the sweepers.
  pilots: {
    coupe: {
      hairpinGrip: 4.77, sweeperGrip: 7.41, braking: 11.5, look: 0.677, entryLead: 0.597, exitLead: 0.0553,
      driftFrom: 0.0156, pullHairpin: 0.72, pullSweeper: 0.425, wide: 1.95, angleBase: 14.6, angleBend: 245,
      hold: 0.724, damp: 0.376, path: 3.52, liftOver: 6.08, steer: 0.913, settle: 0.133,
    },
    wren: {
      hairpinGrip: 14.7, sweeperGrip: 10.1, braking: 9.09, look: 0.67, entryLead: 0.661, exitLead: 0.0793,
      driftFrom: 0.0172, pullHairpin: 0.406, pullSweeper: 0.23, wide: 1.99, angleBase: 36.8, angleBend: 66,
      hold: 0.412, damp: 0.323, path: 8.9, liftOver: 2.88, steer: 1.18, settle: 0.16,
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
