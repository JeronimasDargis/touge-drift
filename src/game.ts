import * as THREE from 'three';
import { Sound } from './audio';
import { CARS } from './cars';
import { COUPE } from './cars/coupe';
import { PATROL } from './cars/patrol';
import type { CarSpec } from './cars/spec';
import { Input, type Command } from './input';
import { MAPS } from './maps';
import type { MapSpec } from './maps/spec';
import type { PanelName } from './render/bodywork';
import { BEACONS } from './render/carModel';
import { CarView, HALOS_PER_CAR, HEAD_COLOUR, type SharedEffects } from './render/carView';
import { ChaseCamera } from './render/chaseCamera';
import { Debris } from './render/debris';
import { Halos, SCRAPE, SkidMarks, Smoke, Sparks } from './render/effects';
import { InkPass } from './render/post';
import { smoothstep } from './render/toon';
import { World } from './render/world';
import { Autopilot } from './sim/autopilot';
import { City } from './sim/city';
import { Patrol } from './sim/police';
import { Run } from './sim/run';
import { FIXED_DT } from './sim/stepper';
import { Tourist } from './sim/tourist';
import { defaultTuning } from './sim/tuning';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { TuningPanel, loadTuning } from './ui/panel';

const BEST = 'touge-drift.best';
const CAR = 'touge-drift.car';
const MAP = 'touge-drift.map';
/** A map is built once the menu has rested on it this long, ms. */
const DWELL = 220;
const PANELS: Record<PanelName, string> = {
  bonnet: 'bonnet', boot: 'boot lid', frontBumper: 'front bumper', rearBumper: 'rear bumper', leftDoor: 'left door',
  rightDoor: 'right door', leftWing: 'left wing', rightWing: 'right wing', leftMirror: 'left mirror', rightMirror: 'right mirror',
};
const LAMP_LIGHTS = 3;
/** Patrol cars on a pass, and in the city. */
const PATROLS = 3;
const CITY_PATROLS = 4;
/** Brightness of the player's headlights with both working. */
const HEADLIGHT = 190;
const LAMP_COLOUR = new THREE.Color(0xffc27a);
const TAIL_COLOUR = new THREE.Color(0xff3524);

export class Game {
  run!: Run;
  /** The map on show, and everything built for it. */
  world!: World;
  readonly renderer: THREE.WebGLRenderer;
  readonly chase = new ChaseCamera();
  paused = false;
  waiting = true;
  /** Recent frame times in ms, for the tuning panel and scripted checks. */
  readonly frames: number[] = [];

  private readonly scene = new THREE.Scene();
  private readonly overlay = new THREE.Scene();
  private readonly ink = new InkPass();
  /** One view per car to choose from, and one per patrol car. */
  private readonly views: CarView[];
  private readonly patrolViews: CarView[];
  private me!: CarView;
  /** Matches run.others. */
  private them: CarView[] = [];
  private readonly smoke: Smoke;
  private readonly scrapes: SkidMarks;
  private readonly debris: Debris;
  private readonly sparks: Sparks;
  private readonly skids: SkidMarks;
  private readonly carHalos: Halos;
  private readonly moon = new THREE.DirectionalLight();
  private readonly heads = new THREE.SpotLight(HEAD_COLOUR, HEADLIGHT, 100, 0.56, 0.6, 1.15);
  private readonly tailLight = new THREE.PointLight(TAIL_COLOUR, 0, 9, 1.6);
  /** One real light stands in for whichever roof lights are nearest. */
  private readonly beaconLight = new THREE.PointLight(0xffffff, 0, 30, 1.3);
  private readonly ambient = new THREE.HemisphereLight();
  private readonly lampLights: THREE.SpotLight[] = [];
  private readonly sound = new Sound();
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly menu: Menu;
  private loading = 0;
  private readonly panel: TuningPanel;
  private readonly demo: boolean;
  private pilot: Autopilot | Tourist | null = null;
  private last = 0;
  private clock = 0;
  private flash = 0;
  private pixelRatio = Math.min(devicePixelRatio, 1.6);
  private slowFrames = 0;
  /** A lower resolution being tried out, against the one before it. */
  private trial: { ratio: number; ms: number; frames: number } | null = null;
  /** Frames to leave the resolution alone, and how long that lasts next time. */
  private hold = 0;
  private patience = 1800;
  private panelTimer = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    const query = new URLSearchParams(location.search);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.demo = query.has('demo');
    this.setUpLights();

    const depth = this.ink.depth;
    const cars = CARS.length + CITY_PATROLS;
    this.skids = new SkidMarks(this.scene, cars * 4);
    this.carHalos = new Halos(this.overlay, depth, cars * HALOS_PER_CAR);
    this.smoke = new Smoke(this.overlay, depth);
    this.sparks = new Sparks(this.overlay, depth);
    this.scrapes = new SkidMarks(this.scene, cars, SCRAPE);
    this.debris = new Debris(this.scene);
    const fx: SharedEffects = {
      halos: this.carHalos, skids: this.skids, smoke: this.smoke, sparks: this.sparks, scrapes: this.scrapes, debris: this.debris,
    };
    const view = (spec: CarSpec, slot: number): CarView => {
      const v = new CarView(spec, slot, fx, depth);
      this.scene.add(v.model.root);
      this.overlay.add(v.beams);
      return v;
    };
    this.views = CARS.map((spec, i) => view(spec, i));
    this.patrolViews = Array.from({ length: CITY_PATROLS }, (_, i) => view(PATROL, CARS.length + i));

    this.hud = new Hud(hudRoot, (c) => this.command(c));
    this.menu = new Menu(hudRoot, () => this.choose(), () => this.begin());
    this.panel = new TuningPanel(document.body);
    this.menu.map = this.remembered(MAPS, MAP, query.get('map'));
    this.menu.car = this.remembered(CARS, CAR, query.get('car'));
    this.load();
    if (query.has('tuning')) this.panel.toggle();
    this.input = new Input((c) => this.command(c));
    this.openMenu();
    if (this.demo) this.begin();

    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.waiting && !this.run.over) this.setPaused(true);
    });
    addEventListener('pointerdown', () => this.sound.start());
    this.resize();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  private setUpLights(): void {
    this.scene.add(this.ambient);
    const shadow = this.moon.shadow;
    this.moon.castShadow = true;
    shadow.mapSize.set(2048, 2048);
    Object.assign(shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 160 });
    shadow.bias = -0.0006;
    shadow.normalBias = 0.06;
    this.scene.add(this.moon, this.moon.target, this.heads, this.heads.target, this.tailLight, this.beaconLight);
    for (let i = 0; i < LAMP_LIGHTS; i++) {
      const l = new THREE.SpotLight(LAMP_COLOUR, 0, 22, 0.95, 0.35, 0.9);
      this.lampLights.push(l);
      this.scene.add(l, l.target);
    }
  }

  /** The one named in the address, or the one chosen last time. */
  private remembered(list: readonly { id: string }[], key: string, named: string | null): number {
    let id = named;
    try {
      id ??= localStorage.getItem(key);
    } catch {
      // Without storage the first is offered.
    }
    return Math.max(0, list.findIndex((c) => c.id === id));
  }

  /** Swaps in the chosen map, freeing the last one, and sets up a run on it. */
  private load(): void {
    clearTimeout(this.loading);
    this.loading = 0;
    const map = MAPS[this.menu.map];
    if (this.world?.map !== map) {
      this.sweep();
      const last = this.world;
      last?.solid.removeFromParent();
      last?.light.removeFromParent();
      const world = new World(map, this.ink.depth);
      this.world = world;
      this.scene.add(world.solid);
      this.overlay.add(world.light);
      const { fog, ambient, moon } = map.scenery;
      this.scene.fog = new THREE.Fog(fog.colour, fog.near, fog.far);
      this.ambient.color.set(ambient.sky);
      this.ambient.groundColor.set(ambient.ground);
      this.ambient.intensity = ambient.strength;
      this.moon.color.set(moon.colour);
      this.moon.intensity = moon.strength;
      this.debris.place = world.place;
      this.pick();
      // Compile everything now, so the first corner does not stutter.
      this.place(1 / 60);
      this.renderer.compile(this.scene, this.chase.camera);
      this.renderer.compile(this.overlay, this.chase.camera);
      // Only now, so that shaders both maps use are kept.
      last?.dispose();
    } else this.pick();
    this.renderer.domElement.classList.remove('changing');
  }

  /** Sets up a run with the chosen car for the player and the next for the rival. */
  private pick(): void {
    const index = this.menu.car;
    const other = (index + 1) % CARS.length;
    const spec = CARS[index];
    const tuning = loadTuning(defaultTuning(spec.tuning), spec.id);
    for (const v of [...this.views, ...this.patrolViews]) v.visible = false;
    const count = this.world.place instanceof City ? CITY_PATROLS : PATROLS;
    this.run = new Run(this.world.place, tuning, spec, { rival: CARS[other], police: { spec: PATROL, count } });
    this.me = this.views[index];
    this.them = [this.views[other], ...this.patrolViews];
    const { place } = this.world;
    if (!this.demo) this.pilot = null;
    else if (place instanceof City) this.pilot = new Tourist(place, spec);
    // The demo driver's standard habits were found in the Coupe.
    else this.pilot = new Autopilot(spec === COUPE && this.world.map === MAPS[0] ? {} : place.pilot(spec));
    this.panel.bind(spec, tuning);
    this.sweep();
    this.flash = 0;
    this.chase.snap();
  }

  /** Clears everything the last run left lying about. */
  private sweep(): void {
    this.skids.clear();
    this.scrapes.clear();
    this.smoke.clear();
    this.debris.clear();
  }

  /** Something else was picked in the menu. */
  private choose(): void {
    try {
      localStorage.setItem(CAR, CARS[this.menu.car].id);
      localStorage.setItem(MAP, MAPS[this.menu.map].id);
    } catch {
      // The choice simply lasts until the page is closed.
    }
    clearTimeout(this.loading);
    this.loading = 0;
    if (this.world.map === MAPS[this.menu.map]) {
      this.renderer.domElement.classList.remove('changing');
      this.pick();
    } else {
      this.renderer.domElement.classList.add('changing');
      this.loading = window.setTimeout(() => this.load(), DWELL);
    }
  }

  private openMenu(): void {
    this.paused = false;
    this.waiting = true;
    this.hud.show(null, this.run);
    this.pick();
    this.menu.show((map) => this.best(map));
    this.hud.cover(true);
  }

  private begin(): void {
    if (this.loading) this.load();
    this.waiting = false;
    this.menu.hide();
    this.chase.snap();
    this.hud.cover(false);
  }

  private restart(): void {
    this.paused = false;
    this.run.restart();
    this.sweep();
    this.chase.snap();
    this.hud.show(null, this.run);
  }

  private setPaused(on: boolean): void {
    this.paused = on;
    this.hud.show(on ? 'paused' : null, this.run);
  }

  private command(c: Command): void {
    this.sound.start();
    if (c === 'tuning') this.panel.toggle();
    else if (c === 'mute') {
      this.sound.muted = !this.sound.muted;
      this.hud.mute(this.sound.muted);
    } else if (this.waiting) {
      if (c === 'ok') this.begin();
      else if (c === 'up' || c === 'down' || c === 'left' || c === 'right') this.menu.step(c);
    } else if (this.hud.showing) {
      // Paused, or over one way or another: the card has buttons.
      if (c === 'ok') this.hud.press();
      else if (c === 'up' || c === 'down' || c === 'left' || c === 'right') this.hud.step(c);
      else if (c === 'menu') this.openMenu();
      else if (c === 'pause' && this.paused) this.setPaused(false);
      else if (c === 'restart' || (c === 'reset' && !this.paused)) this.restart();
    } else if (c === 'pause') {
      if (!this.run.over) this.setPaused(true);
    } else if (c === 'restart' || (c === 'reset' && this.run.over)) {
      this.restart();
    } else if (c === 'reset') {
      this.run.recover();
      this.chase.snap();
    }
  }

  private resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.ink.resize(w, h, this.pixelRatio);
    this.chase.camera.aspect = w / h;
    this.chase.camera.updateProjectionMatrix();
  }

  private frame(now: number): void {
    const raw = this.last ? now - this.last : 16.7;
    this.last = now;
    const dt = Math.min(raw / 1000, 0.1);
    this.frames.push(raw);
    if (this.frames.length > 600) this.frames.shift();
    this.adapt(raw);

    this.input.update(dt);
    const live = !this.paused;
    if (live) {
      this.clock += dt;
      const read = this.pilot ? () => this.pilot!.read(this.run, FIXED_DT) : () => this.input.drive;
      if (!this.waiting) this.run.advance(dt, read);
      this.events();
      this.place(dt);
      this.leaveMarks(dt);
      this.smoke.update(dt);
      this.sparks.update(dt);
      this.debris.update(dt);
      this.hud.update(dt, this.run);
      this.flash *= Math.exp(-dt * 14);
    }
    this.hud.tick(dt);
    this.sound.update(dt, this.run, this.paused);
    this.report(dt);
    const pace = smoothstep(24, 40, this.run.car.out.speed);
    this.ink.render(this.renderer, this.scene, this.overlay, this.chase.camera, {
      speed: pace,
      time: this.clock,
      flash: this.flash,
    });
    this.skids.sent();
    this.scrapes.sent();
  }

  /** The middle one of the last 45 frame times, ms. */
  private typical(): number {
    return this.frames.slice(-45).sort((a, b) => a - b)[22] ?? 0;
  }

  /**
   * Lowers the drawing resolution a notch if the machine cannot keep up, and
   * puts it back if that made no difference: browsers hold the frame rate down
   * to save a low battery, and a blurred picture would not help.
   */
  private adapt(ms: number): void {
    if (ms > 100) return;
    const { trial } = this;
    if (trial) {
      trial.frames++;
      // The first few after a change are always slow.
      if (trial.frames < 80) return;
      if (this.typical() > trial.ms * 0.93) {
        this.pixelRatio = trial.ratio;
        this.resize();
        this.patience *= 2;
        this.hold = this.patience;
      }
      this.trial = null;
      this.slowFrames = 0;
      return;
    }
    if (this.hold > 0) {
      this.hold--;
      return;
    }
    this.slowFrames = ms > 21 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 0.5);
    if (this.slowFrames > 45 && this.pixelRatio > 0.8) {
      this.trial = { ratio: this.pixelRatio, ms: this.typical(), frames: 0 };
      this.pixelRatio = Math.max(0.8, this.pixelRatio * 0.82);
      this.resize();
    }
  }

  private events(): void {
    const { run, hud } = this;
    for (const e of run.events.splice(0)) {
      if (e.kind === 'hit') {
        this.sound.hit(e.impact);
        this.chase.kick(e.impact / 9);
        if (e.impact > 4) this.flash = 0.25;
        const c = run.car.state;
        this.sparks.burst(run.contactX, this.me.model.root.position.y + 0.5, run.contactZ, c.vx, c.vz, Math.min(30, 6 + e.impact * 3));
      } else if (e.kind === 'bump') {
        this.sound.hit(e.impact * 0.8);
        this.chase.kick(e.impact / 12);
        this.sparks.burst(e.x, this.me.model.root.position.y + 0.5, e.z, run.car.state.vx, run.car.state.vz, Math.min(16, 3 + e.impact * 3));
      } else if (e.kind === 'link') {
        hud.toast(`Linked ×${e.multiplier}`);
        this.sound.chime(e.multiplier - 1);
      } else if (e.kind === 'banked') {
        if (e.points >= 100) {
          hud.toast(`+${e.points.toLocaleString('en-GB')}`);
          this.sound.chime(0);
        }
        // With no finish line, the best single drift is what counts.
        if (this.world.map.kind === 'city') this.best(this.world.map, run.score.best);
      } else if (e.kind === 'lost') {
        if (e.points >= 100 && e.reason !== 'busted' && e.reason !== 'wrecked') hud.toast(e.reason === 'spin' ? 'Spun out, drift lost' : 'Hit the rail, drift lost', 'bad');
      } else if (e.kind === 'chase') {
        hud.toast('They saw that. Lose them!', 'bad');
      } else if (e.kind === 'escaped') {
        hud.toast('You lost them');
        this.sound.chime(4);
      } else if (e.kind === 'busted') {
        hud.show('busted', run);
      } else if (e.kind === 'knockout') {
        hud.toast(e.last ? 'Patrol car knocked out. You are clear' : 'Patrol car knocked out');
        this.sound.chime(4);
      } else if (e.kind === 'breakdown') {
        hud.toast('The engine has died', 'bad');
        this.sound.crunch(1);
      } else if (e.kind === 'wrecked') {
        hud.show('wrecked', run);
      } else {
        this.finish();
      }
    }
  }

  /** Best score on a map so far. The first map keeps the name it had when it was the only one. */
  private best(map: MapSpec, score = 0): number {
    const key = map === MAPS[0] ? BEST : `${BEST}.${map.id}`;
    try {
      const best = Math.max(score, Number(localStorage.getItem(key)) || 0);
      if (score > 0) localStorage.setItem(key, String(best));
      return best;
    } catch {
      // The score still shows when storage is not available.
      return score;
    }
  }

  private finish(): void {
    this.hud.show('finish', this.run, this.best(this.world.map, this.run.score.total));
  }

  /** Moves the car, camera and lights to match the simulation. */
  private place(dt: number): void {
    const { run, tmp } = this;
    const pose = run.drawPose();
    this.me.visible = true;
    this.me.place(dt, run, pose);
    if (this.me.shed) {
      this.hud.toast(`Lost the ${PANELS[this.me.shed]}`, 'bad');
      this.sound.crunch(0.6);
    }
    const { root } = this.me.model;
    if (this.waiting) this.chase.showcase(this.clock, run, pose);
    else if (run.busted || this.hud.showing === 'wrecked') this.chase.arrest(this.clock, run, pose);
    else this.chase.update(dt, run, pose);
    const camera = this.chase.camera;
    camera.updateMatrixWorld();
    this.world.sky.position.copy(camera.position);
    this.world.update(this.clock);

    // Shadows are only worked out nearby, so lean that way: along the road, or where the camera looks.
    const view = this.world.place instanceof City ? camera.getWorldDirection(tmp) : tmp.set(run.tx, 0, run.tz);
    this.moon.target.position.set(pose.x + view.x * 14, pose.y, pose.z + view.z * 14);
    this.moon.position.copy(this.moon.target.position).add(tmp.set(-46, 62, 58));
    this.moon.target.updateMatrixWorld();

    const at = (x: number, y: number, z: number): THREE.Vector3 => this.me.at(x, y, z);
    this.heads.position.copy(at(0, 0.95, 1.7));
    this.heads.target.position.copy(at(0, 0.1, 16));
    this.heads.target.updateMatrixWorld();
    const braking = run.car.out.braking;
    this.tailLight.position.copy(at(0, 0.5, -3.1));
    const { dark } = this.me.model;
    const lamps = (dark[0] ? 0 : 0.5) + (dark[1] ? 0 : 0.5);
    this.heads.intensity = HEADLIGHT * (0.14 + 0.86 * lamps);
    this.tailLight.intensity = (braking ? 4.5 : 1.4) * (dark[2] && dark[3] ? 0 : 1);
    this.me.glare(camera.position, run, pose);
    this.beaconLight.intensity = 0;
    let nearest = 70;
    run.others.forEach((o, i) => {
      const p = o.poseAt(run.stepper.alpha);
      const view = this.them[i];
      if (o instanceof Patrol) {
        view.alarm = o.state === 'chasing';
        view.lit = o.state !== 'parked' && o.state !== 'knocked out';
      }
      view.clear(camera.position, p);
      view.place(dt, o, p);
      view.glare(camera.position, o, p);
      const away = view.model.root.position.distanceTo(root.position);
      if (view.alarm && away < nearest) {
        nearest = away;
        const lit = view.beacon[0] ? 0 : 1;
        this.beaconLight.color.copy(BEACONS[lit]);
        this.beaconLight.position.copy(view.at(lit ? -0.4 : 0.4, 2.1, 0));
        this.beaconLight.intensity = 55;
      }
    });
    this.carHalos.flush();

    // A few real lights serve whichever street lamps are closest.
    const near = this.world.lamps
      .map((l) => ({ l, d: l.position.distanceTo(root.position) }))
      .sort((a, b) => a.d - b.d);
    this.lampLights.forEach((light, i) => {
      const { l, d } = near[i];
      light.position.copy(l.position);
      light.target.position.set(l.position.x, l.position.y - 5, l.position.z);
      light.target.updateMatrixWorld();
      light.intensity = 130 * (1 - smoothstep(75, 115, d));
    });
  }

  private leaveMarks(dt: number): void {
    this.me.leaveMarks(dt, this.run);
    this.run.others.forEach((o, i) => this.them[i].leaveMarks(dt, o));
  }

  private report(dt: number): void {
    this.panelTimer += dt;
    if (!this.panel.open || this.panelTimer < 0.1) return;
    this.panelTimer = 0;
    const { out, state } = this.run.car;
    const deg = (r: number): string => `${((r * 180) / Math.PI).toFixed(1)}°`.padStart(7);
    const recent = this.frames.slice(-60);
    const fps = 1000 / (recent.reduce((a, b) => a + b, 0) / Math.max(1, recent.length));
    this.panel.show(
      [
        `Front slip ${deg(out.slipFront)}   ${out.slideFront.toFixed(2)}× peak`,
        `Rear slip  ${deg(out.slipRear)}   ${out.slideRear.toFixed(2)}× peak`,
        `Wheels     ${deg(state.steerAngle)}   turn ${deg(state.yawRate)}/s`,
        `Load       ${Math.round((100 * out.loadFront) / (out.loadFront + out.loadRear))}% front, ${Math.round((100 * out.loadRear) / (out.loadFront + out.loadRear))}% rear`,
        `Engine     ${Math.round(state.rpm)} rpm`,
        `Frames     ${fps.toFixed(0)} per second`,
      ].join('\n'),
    );
  }
}
