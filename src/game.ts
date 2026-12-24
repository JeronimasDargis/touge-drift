import * as THREE from 'three';
import { Sound } from './audio';
import { COUPE } from './cars/coupe';
import { Input, type Command } from './input';
import { CarModel } from './render/carModel';
import { ChaseCamera } from './render/chaseCamera';
import { Halos, SkidMarks, Smoke, Sparks, lightCone } from './render/effects';
import { Ground } from './render/ground';
import { InkPass } from './render/post';
import { buildLamps, buildSigns, buildTrees, type Lamp } from './render/props';
import { buildRoad, buildWalls } from './render/road';
import { buildSky } from './render/sky';
import { clamp, smoothstep } from './render/toon';
import { Autopilot } from './sim/autopilot';
import { Run } from './sim/run';
import { FIXED_DT } from './sim/stepper';
import { Track } from './sim/track';
import { defaultTuning } from './sim/tuning';
import { Hud } from './ui/hud';
import { TuningPanel, loadTuning } from './ui/panel';

const BEST = 'touge-drift.best';
const LAMP_LIGHTS = 3;
const LAMP_COLOUR = new THREE.Color(0xffc27a);
const HEAD_COLOUR = new THREE.Color(0xffeec4);
const TAIL_COLOUR = new THREE.Color(0xff3524);

export class Game {
  readonly run: Run;
  readonly renderer: THREE.WebGLRenderer;
  readonly chase = new ChaseCamera();
  paused = false;
  waiting = true;
  /** Recent frame times in ms, for the tuning panel and scripted checks. */
  readonly frames: number[] = [];

  private readonly scene = new THREE.Scene();
  private readonly overlay = new THREE.Scene();
  private readonly ink = new InkPass();
  private readonly spec = COUPE;
  private readonly model = new CarModel(this.spec);
  private readonly smoke: Smoke;
  private readonly sparks: Sparks;
  private readonly skids: SkidMarks;
  private readonly carHalos: Halos;
  private readonly sky = buildSky();
  private readonly moon = new THREE.DirectionalLight(0x9db8ff, 1.35);
  private readonly heads = new THREE.SpotLight(HEAD_COLOUR, 190, 100, 0.56, 0.6, 1.15);
  private readonly tailLight = new THREE.PointLight(TAIL_COLOUR, 0, 9, 1.6);
  private readonly beams = new THREE.Group();
  private readonly lamps: Lamp[];
  private readonly lampLights: THREE.SpotLight[] = [];
  private readonly sound = new Sound();
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly panel: TuningPanel;
  private readonly pilot: Autopilot | null;
  private last = 0;
  private clock = 0;
  private flash = 0;
  private smokeDebt = 0;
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

    const tuning = loadTuning(defaultTuning(this.spec.tuning));
    const track = new Track();
    this.run = new Run(track, tuning, this.spec);
    this.pilot = query.has('demo') ? new Autopilot() : null;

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
      this.model.root,
    );
    this.setUpLights();

    const depth = this.ink.depth;
    this.skids = new SkidMarks(this.scene);
    const lampHalos = new Halos(this.overlay, depth, lamps.length);
    lamps.forEach((l, i) => {
      lampHalos.set(i, l.position, 3.4, LAMP_COLOUR, 0.75);
      const cone = lightCone(l.drop, 0.25, 3.1, 0xffc27a, 0.16, depth);
      cone.position.copy(l.position);
      this.overlay.add(cone);
    });
    lampHalos.flush();
    this.carHalos = new Halos(this.overlay, depth, 4);
    for (const side of [1, -1]) {
      const beam = lightCone(9, 0.09, 1.7, 0xffeec4, 0.11, depth);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(side * 0.5, 0.6, 2.1);
      this.beams.add(beam);
    }
    this.overlay.add(this.beams);
    this.smoke = new Smoke(this.overlay, depth);
    this.sparks = new Sparks(this.overlay, depth);

    this.hud = new Hud(hudRoot);
    this.panel = new TuningPanel(document.body, tuning, defaultTuning(this.spec.tuning));
    if (query.has('tuning')) this.panel.toggle();
    this.input = new Input((c) => this.command(c));
    this.hud.show('title', this.run);
    if (this.pilot) this.begin();

    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.waiting && !this.run.finished) this.setPaused(true);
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
    this.scene.add(this.moon, this.moon.target, this.heads, this.heads.target, this.tailLight);
    for (let i = 0; i < LAMP_LIGHTS; i++) {
      const l = new THREE.SpotLight(LAMP_COLOUR, 0, 22, 0.95, 0.35, 0.9);
      this.lampLights.push(l);
      this.scene.add(l, l.target);
    }
  }

  private begin(): void {
    this.waiting = false;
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
    } else if (c === 'pause') {
      if (!this.run.finished) this.setPaused(!this.paused);
    } else if (this.paused) {
      return;
    } else if (c === 'restart' || (c === 'reset' && this.run.finished)) {
      this.run.restart();
      this.skids.clear();
      this.smoke.clear();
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
        this.sparks.burst(run.contactX, this.model.root.position.y + 0.5, run.contactZ, c.vx, c.vz, Math.min(30, 6 + e.impact * 3));
      } else if (e.kind === 'link') {
        hud.toast(`Linked ×${e.multiplier}`);
        this.sound.chime(e.multiplier - 1);
      } else if (e.kind === 'banked') {
        if (e.points >= 100) {
          hud.toast(`+${e.points.toLocaleString('en-GB')}`);
          this.sound.chime(0);
        }
      } else if (e.kind === 'lost') {
        if (e.points >= 100) hud.toast(e.reason === 'spin' ? 'Spun out, drift lost' : 'Hit the rail, drift lost', 'bad');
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
    this.model.update(dt, run.car, pose.x, pose.y, pose.z, pose.yaw, road.tx * road.grade, road.tz * road.grade);
    const root = this.model.root;
    root.updateMatrixWorld(true);
    this.chase.update(dt, run, pose);
    const camera = this.chase.camera;
    camera.updateMatrixWorld();
    this.sky.position.copy(camera.position);

    this.moon.target.position.set(pose.x + road.tx * 14, pose.y, pose.z + road.tz * 14);
    this.moon.position.copy(this.moon.target.position).add(tmp.set(-46, 62, 58));
    this.moon.target.updateMatrixWorld();

    const at = (x: number, y: number, z: number): THREE.Vector3 => root.localToWorld(tmp.set(x, y, z));
    this.heads.position.copy(at(0, 0.95, 1.7));
    this.heads.target.position.copy(at(0, 0.1, 16));
    this.heads.target.updateMatrixWorld();
    const braking = run.car.out.braking;
    this.tailLight.position.copy(at(0, 0.5, -3.1));
    this.tailLight.intensity = braking ? 4.5 : 1.4;
    this.beams.position.copy(root.position);
    this.beams.quaternion.copy(root.quaternion);

    // Lamps only glare at a camera they point towards.
    const facing = (camera.position.x - pose.x) * Math.sin(pose.yaw) + (camera.position.z - pose.z) * Math.cos(pose.yaw);
    const view = facing / Math.max(1, camera.position.distanceTo(root.position));
    const front = smoothstep(0.25, 0.8, view);
    const back = smoothstep(0.25, 0.8, -view);
    [1, -1].forEach((side, i) => {
      this.carHalos.set(i, at(side * 0.5, 0.6, 2.1), 1.15, HEAD_COLOUR, 0.5 * front);
      this.carHalos.set(i + 2, at(side * 0.4, 0.67, -2.12), braking ? 1.6 : 0.8, TAIL_COLOUR, (braking ? 0.7 : 0.25) * back);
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

  /** Smoke and rubber from whichever tyres are sliding. */
  private leaveMarks(dt: number): void {
    const { run, tmp } = this;
    const { out, state } = run.car;
    const root = this.model.root;
    const travel = clamp(out.speed / 9, 0, 1);
    const rear = smoothstep(1.6, 6, out.slideRear) * Math.max(travel, clamp(out.wheelSpin / 12, 0, 1));
    const front = smoothstep(2.6, 7, out.slideFront) * travel * 0.6;
    const { track, frontAxle, rearAxle } = this.spec.body;
    [0, 1, 2, 3].forEach((i) => {
      const x = i % 2 ? -track : track;
      const z = i < 2 ? rearAxle : frontAxle;
      const p = root.localToWorld(tmp.set(x, 0.022, z));
      this.skids.lay(i, p, (i < 2 ? rear : front) * 0.72);
    });

    this.smokeDebt += rear * dt * 74;
    while (this.smokeDebt > 1) {
      this.smokeDebt--;
      const side = Math.random() < 0.5 ? 1 : -1;
      const p = root.localToWorld(tmp.set(side * track, 0.16, rearAxle - 0.16));
      // Spinning tyres throw smoke backwards; the rest hangs where it was made.
      const back = -clamp(out.wheelSpin, 0, 12) * 0.22;
      const sin = Math.sin(state.yaw);
      const cos = Math.cos(state.yaw);
      const wander = (): number => (Math.random() - 0.5) * 1.3;
      this.smoke.emit(
        p.x,
        p.y,
        p.z,
        state.vx * 0.22 + sin * back + wander(),
        0.35 + Math.random() * 0.7,
        state.vz * 0.22 + cos * back + wander(),
        rear,
        out.braking ? 1 : 0.25,
      );
    }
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
