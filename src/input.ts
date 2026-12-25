import type { CarInput } from './sim/car';

export type Command = 'reset' | 'restart' | 'pause' | 'tuning' | 'mute' | 'menu' | 'up' | 'down' | 'left' | 'right' | 'ok';

const DRIVE_KEYS: Record<string, 'left' | 'right' | 'up' | 'down' | 'handbrake'> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  Space: 'handbrake',
};

const RESTART_HOLD = 0.7;
const DEAD_ZONE = 0.12;

/** Keyboard and gamepad, merged into one driver input. */
export class Input {
  readonly drive: CarInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  private readonly down = new Set<string>();
  private readonly onCommand: (c: Command) => void;
  private resetHeld = -1;
  private padButtons: boolean[] = [];
  private lean: 'up' | 'down' | 'left' | 'right' | null = null;

  constructor(onCommand: (c: Command) => void) {
    this.onCommand = onCommand;
    addEventListener('keydown', (e) => this.keyDown(e));
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      if (e.code === 'KeyR') this.releaseReset();
    });
    addEventListener('blur', () => {
      this.down.clear();
      this.resetHeld = -1;
    });
  }

  private keyDown(e: KeyboardEvent): void {
    // Leave browser shortcuts and the tuning sliders alone.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
    if (e.code in DRIVE_KEYS) {
      e.preventDefault();
      this.down.add(e.code);
      if (e.repeat) return;
      const way = DRIVE_KEYS[e.code];
      this.onCommand(way === 'handbrake' ? 'ok' : way);
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyR') this.resetHeld = 0;
    else if (e.code === 'KeyP' || e.code === 'Escape') this.onCommand('pause');
    else if (e.code === 'KeyT') this.onCommand('tuning');
    else if (e.code === 'KeyC') this.onCommand('menu');
    else if (e.code === 'KeyM') this.onCommand('mute');
    else if (e.code === 'Enter') {
      e.preventDefault();
      this.onCommand('ok');
    }
  }

  /** A tap puts the car back on the road; holding restarts the run. */
  private releaseReset(): void {
    if (this.resetHeld >= 0) this.onCommand('reset');
    this.resetHeld = -1;
  }

  update(dt: number): void {
    const held = (name: string): boolean => {
      for (const code of this.down) if (DRIVE_KEYS[code] === name) return true;
      return false;
    };
    const d = this.drive;
    d.steer = (held('left') ? 1 : 0) - (held('right') ? 1 : 0);
    d.throttle = held('up') ? 1 : 0;
    d.brake = held('down') ? 1 : 0;
    d.handbrake = held('handbrake');
    this.readPad();
    if (this.resetHeld >= 0) {
      this.resetHeld += dt;
      if (this.resetHeld > RESTART_HOLD) {
        this.resetHeld = -1;
        this.onCommand('restart');
      }
    }
  }

  private readPad(): void {
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) return;
    const d = this.drive;
    const x = pad.axes[0] ?? 0;
    const size = Math.max(0, Math.abs(x) - DEAD_ZONE) / (1 - DEAD_ZONE);
    // A gentle curve gives finer control near the centre of the stick.
    if (size > 0) d.steer = -Math.sign(x) * size ** 1.4;
    const value = (i: number): number => pad.buttons[i]?.value ?? 0;
    const pressed = (i: number): boolean => pad.buttons[i]?.pressed ?? false;
    d.throttle = Math.max(d.throttle, value(7));
    d.brake = Math.max(d.brake, value(6));
    d.handbrake ||= pressed(0) || pressed(5);

    const was = this.padButtons;
    const now = pad.buttons.map((b) => b.pressed);
    const pressedNow = (i: number): boolean => now[i] && !was[i];
    const y = pad.axes[1] ?? 0;
    // The stick also moves through menus, one step per push.
    const lean = Math.max(Math.abs(x), Math.abs(y)) < 0.6 ? null : Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
    if (lean && lean !== this.lean) this.onCommand(lean);
    this.lean = lean;
    if (pressedNow(12)) this.onCommand('up');
    else if (pressedNow(13)) this.onCommand('down');
    else if (pressedNow(14)) this.onCommand('left');
    else if (pressedNow(15)) this.onCommand('right');
    else if (pressedNow(8)) this.onCommand('menu');
    else if (pressedNow(0)) this.onCommand('ok');
    if (now[3] && !was[3]) this.resetHeld = 0;
    if (!now[3] && was[3]) this.releaseReset();
    if (now[9] && !was[9]) this.onCommand('pause');
    this.padButtons = now;
  }
}
