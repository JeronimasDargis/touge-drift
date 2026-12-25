import * as THREE from 'three';
import type { MapSpec, PassMap } from '../maps/spec';
import { City } from '../sim/city';
import { Track } from '../sim/track';
import { buildCity } from './city';
import { Halos, lightCone } from './effects';
import { Ground } from './ground';
import { buildPassages, buildWater } from './passages';
import type { SceneDepth } from './post';
import { buildLamps, buildLanterns, buildSigns, buildTrees, type Lamp } from './props';
import { buildRoad, buildWalls } from './road';
import { buildSky } from './sky';

const LAMP_COLOUR = new THREE.Color(0xffc27a);

/** Everything that belongs to one map. Built when it is chosen, freed when it is left. */
export class World {
  readonly map: MapSpec;
  readonly place: Track | City;
  readonly lamps: Lamp[];
  readonly sky: THREE.Group;
  /** Goes in the main scene, and in the one drawn over the ink. */
  readonly solid: THREE.Group;
  readonly light: THREE.Group;
  /** Moves whatever moves by itself. */
  readonly update: (time: number) => void;

  constructor(map: MapSpec, depth: SceneDepth) {
    this.map = map;
    const place = map.kind === 'city' ? new City(map) : new Track(map);
    this.place = place;
    const built = place instanceof City ? buildCity(place, depth) : buildPass(place, map as PassMap, depth);
    this.solid = built.solid;
    this.light = built.light;
    this.lamps = built.lamps;
    this.update = built.update;
    this.sky = buildSky(map.scenery.sky);
    this.solid.add(this.sky);
  }

  /** Hands all its memory back. */
  dispose(): void {
    for (const group of [this.solid, this.light]) {
      group.removeFromParent();
      group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
        const { geometry, material } = o as Partial<THREE.Mesh>;
        geometry?.dispose();
        for (const m of material ? [material].flat() : []) {
          (m as THREE.MeshBasicMaterial).map?.dispose();
          (m as THREE.MeshToonMaterial).emissiveMap?.dispose();
          m.dispose();
        }
      });
    }
  }
}

function buildPass(track: Track, map: PassMap, depth: SceneDepth): { solid: THREE.Group; light: THREE.Group; lamps: Lamp[]; update: (time: number) => void } {
  const solid = new THREE.Group();
  const light = new THREE.Group();
  const ground = new Ground(track);
  const { group, lamps } = buildLamps(track);
  const { group: lanterns, flames } = buildLanterns(track);
  solid.add(
    ground.build(),
    buildRoad(track),
    buildWalls(track, ground),
    buildTrees(track, ground),
    buildSigns(track),
    group,
    lanterns,
    buildPassages(track, ground),
  );
  const middle = track.at(track.length / 2);
  const water = track.waterLevel === null ? null : buildWater(track.waterLevel, middle.x, middle.z, map.scenery);
  if (water) solid.add(water);
  const halos = new Halos(light, depth, lamps.length + flames.length);
  lamps.forEach((l, i) => {
    halos.set(i, l.position, 3.4, LAMP_COLOUR, 0.75);
    if (l.drop < 6) return;
    const cone = lightCone(l.drop, 0.25, 3.1, 0xffc27a, 0.16, depth);
    cone.position.copy(l.position);
    light.add(cone);
  });
  flames.forEach((f, i) => halos.set(lamps.length + i, f, 1.5, LAMP_COLOUR, 0.6));
  halos.flush();
  return {
    solid,
    light,
    lamps,
    update: (time) => {
      if (water) (water.material as THREE.ShaderMaterial).uniforms.time.value = time;
    },
  };
}
