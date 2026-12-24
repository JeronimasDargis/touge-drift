import * as THREE from 'three';
import { Sound } from './audio';
import { CARS } from './cars';
import { COUPE } from './cars/coupe';
import { PATROL } from './cars/patrol';
import type { CarSpec } from './cars/spec';
import { Input, type Command } from './input';
import type { PanelName } from './render/bodywork';
import { BEACONS } from './render/carModel';
import { CarView, HALOS_PER_CAR, HEAD_COLOUR, type SharedEffects } from './render/carView';
import { ChaseCamera } from './render/chaseCamera';
import { Debris } from './render/debris';
import { Halos, SCRAPE, SkidMarks, Smoke, Sparks, lightCone } from './render/effects';
import { Ground } from './render/ground';
import { InkPass } from './render/post';
import { buildLamps, buildSigns, buildTrees, type Lamp } from './render/props';
import { buildRoad, buildWalls } from './render/road';
import { buildSky } from './render/sky';
import { smoothstep } from './render/toon';
import { Autopilot } from './sim/autopilot';
import { Patrol } from './sim/police';
import { Run } from './sim/run';
import { FIXED_DT } from './sim/stepper';
import { Track } from './sim/track';
import { defaultTuning } from './sim/tuning';
import { Hud } from './ui/hud';
import { TuningPanel, loadTuning } from './ui/panel';

const BEST = 'touge-drift.best';
const CHOICE = 'touge-drift.car';
const PANELS: Record<PanelName, string> = {
  bonnet: 'bonnet', boot: 'boot lid', frontBumper: 'front bumper', rearBumper: 'rear bumper', leftDoor: 'left door',
  rightDoor: 'right door', leftWing: 'left wing', rightWing: 'right wing', leftMirror: 'left mirror', rightMirror: 'right mirror',
};
const LAMP_LIGHTS = 3;
const PATROLS = 3;
/** Brightness of the player's headlights with both working. */
const HEADLIGHT = 190;
const LAMP_COLOUR = new THREE.Color(0xffc27a);
const TAIL_COLOUR = new THREE.Color(0xff3524);

export class Game {
  run!: Run;
  /** Which of CARS the player drives. The rival takes the other. */
  picked = 0;
  readonly renderer: THREE.WebGLRenderer;
  readonly chase = new ChaseCamera();
  paused = false;
  waiting = true;
  /** Recent frame times in ms, for the tuning panel and scripted checks. */
  readonly frames: number[] = [];

  private readonly scene = new THREE.Scene();
  private readonly overlay = new THREE.Scene();
  private readonly ink = new InkPass();
  private readonly track = new Track();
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
  private readonly sky = buildSky();
  private readonly moon = new THREE.DirectionalLight(0x9db8ff, 1.35);
  private readonly heads = new THREE.SpotLight(HEAD_COLOUR, HEADLIGHT, 100, 0.56, 0.6, 1.15);
  private readonly tailLight = new THREE.PointLight(TAIL_COLOUR, 0, 9, 1.6);
  /** One real light stands in for whichever roof lights are nearest. */
  private readonly beaconLight = new THREE.PointLight(0xffffff, 0, 30, 1.3);
  private readonly lamps: Lamp[];
  private readonly lampLights: THREE.SpotLight[] = [];
  private readonly sound = new Sound();
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly panel: TuningPanel;
  private readonly demo: boolean;
  private pilot: Autopilot | null = null;
  private last = 0;
  private clock = 0;
  private flash = 0;
  private pixelRatio = Math.min(devicePixelRatio, 1.6);
  private slowFrames = 0;
  private panelTimer = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    const query = new URLSearchParams(location.search);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const { track } = this;
    this.demo = query.has('demo');

    const ground = new Ground(track);
    const { group: lampPosts, lamps } = buildLamps(track);
    this.lamps = lamps;
    this.scene.fog = new THREE.Fog(0x0d1a3a, 70, 420);
    this.scene.add(
      this.sky,
      ground.build(),
      buildRoad(track),
      buildWalls(track, ground),
      buildTrees(track, ground),
      buildSigns(track),
      lampPosts,
    );
    this.setUpLights();

    const depth = this.ink.depth;
    const cars = CARS.length + PATROLS;
    this.skids = new SkidMarks(this.scene, cars * 4);
    const lampHalos = new Halos(this.overlay, depth, lamps.length);
    lamps.forEach((l, i) => {
      lampHalos.set(i, l.position, 3.4, LAMP_COLOUR, 0.75);
      const cone = lightCone(l.drop, 0.25, 3.1, 0xffc27a, 0.16, depth);
      cone.position.copy(l.position);
      this.overlay.add(cone);
    });
    lampHalos.flush();
    this.carHalos = new Halos(this.overlay, depth, cars * HALOS_PER_CAR);
    this.smoke = new Smoke(this.overlay, depth);
    this.sparks = new Sparks(this.overlay, depth);
    this.scrapes = new SkidMarks(this.scene, cars, SCRAPE);
    this.debris = new Debris(this.scene, track);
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
    this.patrolViews = Array.from({ length: PATROLS }, (_, i) => view(PATROL, CARS.length + i));

    this.hud = new Hud(hudRoot, (c) => (typeof c === 'number' ? this.choose(c) : this.command(c)));
    this.panel = new TuningPanel(document.body);
    this.pick(this.lastChoice(query.get('car')));
    if (query.has('tuning')) this.panel.toggle();
    this.input = new Input((c) => this.command(c));
    this.hud.show('title', this.run, 0, this.picked);
    if (this.demo) this.begin();

    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.waiting && !this.run.over) this.setPaused(true);
    });
    addEventListener('pointerdown', () => this.sound.start());
    this.resize();
    // Compile everything now, so the first corner does not stutter.
    this.place(1 / 60);
    this.renderer.compile(this.scene, this.chase.camera);
    this.renderer.compile(this.overlay, this.chase.camera);
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  private setUpLights(): void {
    this.scene.add(new THREE.HemisphereLight(0x6f8fe0, 0x2a3350, 1.1));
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

  /** The car named in the address, or the one driven last time. */
  private lastChoice(named: string | null): number {
    let id = named;
    try {
      id ??= localStorage.getItem(CHOICE);
    } catch {
      // Without storage the first car is offered.
    }
    return Math.max(0, CARS.findIndex((c) => c.id === id));
  }

  /** Sets up a run with one car for the player and the next for the rival. */
  private pick(index: number): void {
    this.picked = index;
    const other = (index + 1) % CARS.length;
    const spec = CARS[index];
    const tuning = loadTuning(defaultTuning(spec.tuning), spec.id);
    this.run = new Run(this.track, tuning, spec, { rival: CARS[other], police: { spec: PATROL, count: PATROLS } });
    this.me = this.views[index];
    this.them = [this.views[other], ...this.patrolViews];
    // The demo driver's standard habits were found in the Coupe.
    this.pilot = this.demo ? new Autopilot(spec === COUPE ? {} : spec.pilot) : null;
    this.panel.bind(spec, tuning);
    this.sweep();
    this.chase.snap();
  }

  /** Clears everything the last run left lying about. */
  private sweep(): void {
    this.skids.clear();
    this.scrapes.clear();
    this.smoke.clear();
    this.debris.clear();
  }

  /** Changes car on the title card. */
  private choose(index: number): void {
    if (!this.waiting) return;
    this.pick((index + CARS.length) % CARS.length);
    this.hud.show('title', this.run, 0, this.picked);
    try {
      localStorage.setItem(CHOICE, CARS[this.picked].id);
    } catch {
      // The choice simply lasts until the page is closed.
    }
  }

  private begin(): void {
    this.waiting = false;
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
      if (c === 'any') this.begin();
      else if (c === 'left') this.choose(this.picked - 1);
      else if (c === 'right') this.choose(this.picked + 1);
    } else if (c === 'garage') {
      if (!this.paused && !this.run.over) return;
      this.paused = false;
      this.waiting = true;
      this.pick(this.picked);
      this.hud.show('title', this.run, 0, this.picked);
    } else if (c === 'pause') {
      if (!this.run.over) this.setPaused(!this.paused);
    } else if (this.paused) {
      return;
    } else if (c === 'restart' || (c === 'reset' && this.run.over)) {
      this.run.restart();
      this.sweep();
      this.chase.snap();
      this.hud.show(null, this.run);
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

  /** Lowers the drawing resolution a notch if the machine cannot keep up. */
  private adapt(ms: number): void {
    if (ms > 100) return;
    this.slowFrames = ms > 21 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 0.5);
    if (this.slowFrames > 45 && this.pixelRatio > 0.8) {
      this.pixelRatio = Math.max(0.8, this.pixelRatio * 0.82);
      this.slowFrames = 0;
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

  private finish(): void {
    let best = this.run.score.total;
    try {
      best = Math.max(best, Number(localStorage.getItem(BEST)) || 0);
      localStorage.setItem(BEST, String(best));
    } catch {
      // The score still shows when storage is not available.
    }
    this.hud.show('finish', this.run, best);
  }

  /** Moves the car, camera and lights to match the simulation. */
  private place(dt: number): void {
    const { run, tmp } = this;
    const pose = run.drawPose();
    const road = run.track.at(run.s);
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
    this.sky.position.copy(camera.position);

    this.moon.target.position.set(pose.x + road.tx * 14, pose.y, pose.z + road.tz * 14);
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
    const near = this.lamps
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
