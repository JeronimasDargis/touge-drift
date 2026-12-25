import type { CityMap } from './spec';

/**
 * A small harbour city, laid out from scratch. North is +z and +x is west, so
 * the plan reads the right way up looking north. A fast ring road goes round
 * the lot and a flyover cuts across it. Inside are two avenues that meet at a
 * roundabout, tight blocks to the south-west, winding streets to the east and
 * north, a car park and the docks.
 */
export const AKARIGAURA: CityMap = {
  kind: 'city',
  id: 'akarigaura',
  name: 'Akarigaura',
  sign: '灯ヶ浦',
  blurb: 'Free roam in a harbour city. Drive anywhere, slide everywhere, lose the patrols in the back streets.',
  hill: { from: 70, to: 235, height: 10 },
  start: { street: 'Akari Avenue south', s: 34 },
  streets: [
    { name: 'Ring Road', half: 8, loop: true, bend: 62, points: [[262, -142], [292, 40], [246, 226], [60, 262], [-150, 240], [-282, 130], [-268, -148], [0, -136]] },
    { name: 'Lantern Circus', half: 6.6, loop: true, bend: 25, points: [[27, 20], [27, 74], [-27, 74], [-27, 20]] },
    { name: 'Akari Avenue south', half: 8, points: [[4, -138], [0, -60], [0, 22]] },
    { name: 'Akari Avenue north', half: 8, bend: 60, points: [[0, 72], [-14, 130], [18, 200], [14, 256]] },
    { name: 'Lantern Street west', half: 7, bend: 60, points: [[25, 47], [130, 52], [288, 44]] },
    { name: 'Lantern Street east', half: 7, bend: 60, points: [[-25, 47], [-130, 40], [-276, 62]] },
    { name: 'Skyway', half: 6.4, bend: 110, points: [[272, 118], [150, 104], [0, 112], [-150, 96], [-278, 112]], lift: { height: 8, ramp: 104, flat: 16 } },
    // The tight blocks.
    { name: 'Tile Street', half: 4.8, points: [[2, -8], [120, -2], [288, 0]] },
    { name: 'Cooper Street', half: 4.8, points: [[1, -52], [90, -56], [282, -48]] },
    { name: 'Net Street', half: 4.6, points: [[3, -96], [150, -94], [272, -100]] },
    { name: 'First Lane', half: 4.6, points: [[56, 49], [60, -20], [52, -138]] },
    { name: 'Second Lane', half: 4.6, points: [[108, 51], [106, -138]] },
    { name: 'Third Lane', half: 4.6, points: [[164, 50], [160, -60], [166, -138]] },
    { name: 'Fourth Lane', half: 4.8, points: [[222, 47], [218, -140]] },
    // East: a second roundabout and a crescent.
    { name: 'Bell Circle', half: 5.4, loop: true, bend: 15.5, points: [[-124, -62], [-124, -30], [-156, -30], [-156, -62]] },
    { name: 'Bell Street west', half: 5.6, points: [[0, -42], [-125, -46]] },
    { name: 'Bell Street east', half: 5.6, bend: 40, points: [[-155, -46], [-215, -38], [-278, -50]] },
    { name: 'Bell Street north', half: 5.4, bend: 40, points: [[-140, -31], [-134, 41]] },
    { name: 'Bell Street south', half: 5.4, points: [[-140, -61], [-140, -142]] },
    { name: 'The Crescent', half: 5, bend: 48, points: [[-66, 44], [-62, 0], [-92, -44], [-60, -96], [-66, -138]] },
    { name: 'Sail Street', half: 5, bend: 46, points: [[-206, 52], [-196, 0], [-216, -60], [-204, -142]] },
    // North: up the hill.
    { name: 'Market Street', half: 5.2, bend: 50, points: [[104, 50], [96, 120], [116, 190], [106, 250]] },
    { name: 'Kiln Road', half: 5.4, bend: 30, points: [[-84, 43], [-90, 78], [-54, 128], [-104, 164], [-70, 204], [-82, 250]] },
    { name: 'Terrace Road', half: 5, bend: 34, points: [[-150, 40], [-154, 128], [-128, 176], [-158, 236]] },
    { name: 'Hill Street', half: 5, bend: 40, points: [[-140, 158], [-90, 156]] },
    { name: 'Garden Street', half: 5, bend: 40, points: [[2, 168], [60, 160], [112, 176]] },
    // The car park, with a way through it, and the docks.
    { name: 'Car park gate', half: 5, points: [[112, 192], [152, 190]] },
    { name: 'Car park exit', half: 5, points: [[220, 157], [274, 152]] },
    { name: 'Car park way', half: 5, kind: 'lane', bend: 14, points: [[152, 190], [186, 190], [186, 158], [220, 157]] },
    { name: 'Quayside', half: 6, kind: 'lane', loop: true, bend: 20, points: [[136, -192], [136, -242], [-62, -242], [-62, -192]] },
    { name: 'Crane Row', half: 6, kind: 'lane', points: [[34, -192], [34, -242]] },
    { name: 'East Quay Road', half: 6.4, points: [[-26, -139], [-30, -192]] },
    { name: 'West Quay Road', half: 6.4, points: [[104, -138], [102, -192]] },
  ],
  yards: [
    {
      name: 'Car park',
      x: [146, 226],
      z: [140, 212],
      // Islands with a lamp on them, to slide round.
      blocks: [
        { x: 166, z: 165, hx: 1.3, hz: 8, height: 0.4 },
        { x: 206, z: 185, hx: 1.3, hz: 8, height: 0.4 },
      ],
    },
    {
      name: 'Docks',
      x: [-78, 152],
      z: [-258, -176],
      // Stacks of containers, inside the loop and along the fence.
      blocks: [
        { x: 66, z: -217, hx: 6.1, hz: 2.5, height: 5.2 },
        { x: 99, z: -217, hx: 12.2, hz: 2.5, height: 7.8 },
        { x: -16, z: -217, hx: 6.1, hz: 5, height: 5.2 },
        { x: 68, z: -178.6, hx: 12.2, hz: 2.5, height: 5.2 },
        { x: 138, z: -178.6, hx: 6.1, hz: 2.5, height: 7.8 },
        { x: 14, z: -178.6, hx: 18.3, hz: 2.5, height: 7.8 },
        { x: -62, z: -178.6, hx: 12.2, hz: 2.5, height: 5.2 },
      ],
    },
  ],
  police: { pace: 0.9 },
  // Street corners want earlier braking and a shorter look ahead than bends on a pass.
  pilots: {
    coupe: {
      hairpinGrip: 5.99, sweeperGrip: 10.4, braking: 12.1, look: 0.216, entryLead: 0.898, exitLead: 0.0235,
      driftFrom: 0.114, pullHairpin: 0.375, pullSweeper: 0.235, wide: 2.96, angleBase: 18.7, angleBend: 56.5,
      hold: 0.277, damp: 0.801, path: 3.45, liftOver: 4.12, steer: 2.15, settle: 0.44,
    },
    wren: {
      hairpinGrip: 2.17, sweeperGrip: 9.46, braking: 13.7, look: 0.317, entryLead: 0.963, exitLead: 0.0257,
      driftFrom: 0.116, pullHairpin: 0.37, pullSweeper: 0.216, wide: 2.76, angleBase: 18.3, angleBend: 63.7,
      hold: 0.222, damp: 0.597, path: 5.13, liftOver: 2.92, steer: 1.22, settle: 0.327,
    },
    patrol: { hairpinGrip: 10.1, sweeperGrip: 9.93, braking: 10.2, look: 0.21, driftFrom: 99, steer: 1.72, settle: 0.317 },
  },
  scenery: {
    fog: { colour: 0x1a1d48, near: 90, far: 620 },
    ambient: { sky: 0x8a90ea, ground: 0x4a3a5c, strength: 1.2 },
    moon: { colour: 0xa8b4ff, strength: 1.1 },
    sky: {
      low: [0.16, 0.105, 0.29],
      mid: [0.045, 0.045, 0.16],
      top: [0.01, 0.014, 0.06],
      cloud: [0.13, 0.09, 0.25],
      ridges: [
        [820, 90, 0x1a1c4a, 3.7],
        [760, 60, 0x14173e, 8.2],
      ],
      town: { lights: 700, from: -3, sink: -0.005 },
    },
    ground: { grass: 0x3a5a50, dark: 0x27423f, soil: 0x4a4a54 },
    trees: { count: 0, seed: 12, near: 10, tall: 0.9, broadleaf: 0.2 },
  },
};
