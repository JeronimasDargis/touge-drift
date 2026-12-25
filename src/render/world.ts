import * as THREE from 'three';
import type { MapSpec } from '../maps/spec';
import { Track } from '../sim/track';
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
  readonly place: Track;
  readonly lamps: Lamp[];
  private readonly water: THREE.Mesh | null;
  readonly sky: THREE.Group;
  /** Goes in the main scene, and in the one drawn over the ink. */
  readonly solid = new THREE.Group();
  readonly light = new THREE.Group();

  constructor(map: MapSpec, depth: SceneDepth) {
    this.map = map;
    const track = new Track(map);
    this.place = track;
    const ground = new Ground(track);
    const { group, lamps } = buildLamps(track);
    this.lamps = lamps;
    const { group: lanterns, flames } = buildLanterns(track);
    this.sky = buildSky(map.scenery.sky);
    this.solid.add(
      this.sky,
      ground.build(),
      buildRoad(track),
      buildWalls(track, ground),
      buildTrees(track, ground),
      buildSigns(track),
      group,
      lanterns,
      buildPassages(track, ground),
    );
    this.water = buildWater(track);
    if (this.water) this.solid.add(this.water);
    const halos = new Halos(this.light, depth, lamps.length + flames.length);
    lamps.forEach((l, i) => {
      halos.set(i, l.position, 3.4, LAMP_COLOUR, 0.75);
      if (l.drop < 6) return;
      const cone = lightCone(l.drop, 0.25, 3.1, 0xffc27a, 0.16, depth);
      cone.position.copy(l.position);
      this.light.add(cone);
    });
    flames.forEach((f, i) => halos.set(lamps.length + i, f, 1.5, LAMP_COLOUR, 0.6));
    halos.flush();
  }

  /** Moves whatever moves by itself. */
  update(time: number): void {
    if (this.water) (this.water.material as THREE.ShaderMaterial).uniforms.time.value = time;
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
          m.dispose();
        }
      });
    }
  }
}
