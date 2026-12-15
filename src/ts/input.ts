// Keyboard + gamepad input mapped to abstract actions.
import { Sfx } from './audio.js';

export type Action =
  | 'up' | 'down' | 'left' | 'right'
  | 'a' | 'start' | 'r1' | 'r2' | 'r3' | 'r4'
  | 'switch' | 'pause' | 'mute';

export const RECEIVER_ACTIONS = ['r1', 'r2', 'r3', 'r4'] as const satisfies readonly Action[];

const KEYMAP: ReadonlyMap<string, Action> = new Map<string, Action>([
  ['ArrowUp', 'up'], ['KeyW', 'up'],
  ['ArrowDown', 'down'], ['KeyS', 'down'],
  ['ArrowLeft', 'left'], ['KeyA', 'left'],
  ['ArrowRight', 'right'], ['KeyD', 'right'],
  ['Space', 'a'],
  ['Enter', 'start'], ['NumpadEnter', 'start'],
  ['Digit1', 'r1'], ['Numpad1', 'r1'],
  ['Digit2', 'r2'], ['Numpad2', 'r2'],
  ['Digit3', 'r3'], ['Numpad3', 'r3'],
  ['Digit4', 'r4'], ['Numpad4', 'r4'],
  ['ShiftLeft', 'switch'], ['ShiftRight', 'switch'], ['KeyQ', 'switch'],
  ['Escape', 'pause'], ['KeyP', 'pause'],
  ['KeyM', 'mute'],
]);

// Standard gamepad mapping (Xbox / PlayStation / Switch Pro via the browser "standard" layout)
const PADMAP: ReadonlyMap<number, Action> = new Map<number, Action>([
  [0, 'a'], [2, 'r1'], [3, 'r2'], [1, 'r3'], [6, 'r4'], [7, 'r4'],
  [4, 'switch'], [5, 'switch'], [8, 'pause'], [9, 'start'],
  [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right'],
]);

const ANY_ACTIONS: readonly Action[] = ['a', 'start', 'r1', 'r2', 'r3', 'r4', 'pause'];

class InputState {
  private readonly keys = new Set<string>();
  private readonly taps = new Set<Action>();
  private cur = new Set<Action>();
  private prev = new Set<Action>();
  readonly axis = { x: 0, y: 0 };

  init(target: Window): void {
    target.addEventListener('keydown', (e) => {
      Sfx.unlock();
      // F / F11 toggle fullscreen in a plain browser; inside the Electron app the main process handles them.
      if (e.code === 'KeyF' || e.code === 'F11') {
        e.preventDefault();
        if (!e.repeat) toggleFullscreen();
        return;
      }
      const a = KEYMAP.get(e.code);
      if (a) {
        e.preventDefault();
        if (!e.repeat) this.taps.add(a);
        this.keys.add(e.code);
      }
    });
    target.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    target.addEventListener('blur', () => { this.keys.clear(); });
    target.addEventListener('pointerdown', () => { Sfx.unlock(); });
  }

  poll(): void {
    this.prev = this.cur;
    const cur = new Set<Action>();
    for (const k of this.keys) {
      const a = KEYMAP.get(k);
      if (a) cur.add(a);
    }
    const dirX = (): number => (cur.has('right') ? 1 : 0) - (cur.has('left') ? 1 : 0);
    const dirY = (): number => (cur.has('down') ? 1 : 0) - (cur.has('up') ? 1 : 0);
    let ax = dirX();
    let ay = dirY();

    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      p.buttons.forEach((b, i) => {
        const a = PADMAP.get(i);
        if (a && b.pressed) cur.add(a);
      });
      const sx = p.axes[0] ?? 0;
      const sy = p.axes[1] ?? 0;
      if (Math.hypot(sx, sy) > 0.25) {
        ax = sx;
        ay = sy;
        if (sx < -0.55) cur.add('left');
        if (sx > 0.55) cur.add('right');
        if (sy < -0.55) cur.add('up');
        if (sy > 0.55) cur.add('down');
      } else {
        ax = dirX();
        ay = dirY();
      }
    }
    const m = Math.hypot(ax, ay);
    if (m > 1) { ax /= m; ay /= m; }
    this.axis.x = Number.isFinite(ax) ? ax : 0;
    this.axis.y = Number.isFinite(ay) ? ay : 0;
    this.cur = cur;
    if (this.pressed('mute')) Sfx.toggleMute();
  }

  down(a: Action): boolean { return this.cur.has(a); }
  pressed(a: Action): boolean { return (this.cur.has(a) && !this.prev.has(a)) || this.taps.has(a); }
  confirm(): boolean { return this.pressed('a') || this.pressed('start'); }
  anyPressed(): boolean { return ANY_ACTIONS.some((a) => this.pressed(a)); }
  endStep(): void { this.taps.clear(); }
}

export const Input = new InputState();

function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}
