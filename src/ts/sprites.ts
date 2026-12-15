// Teams, ball sprites, crowd texture and pixel-perfect drawing primitives.
import { makeRng, makeSurface } from './util.js';

export type TeamKey = 'oc' | 'riv';
export const TEAM_KEYS: readonly TeamKey[] = ['oc', 'riv'];

export interface Team {
  readonly key: TeamKey;
  readonly name: string;
  readonly abbr: string;
  readonly main: string;
  readonly dark: string;
  readonly light: string;
  readonly helmet: string;
  readonly stripe: string;
  readonly mask: string;
  readonly pants: string;
  readonly pantsDark: string;
  /** stripe down the side of the pants */
  readonly pantsStripe: string;
  readonly socks: string;
  /** sleeve / sock stripes */
  readonly trim: string;
  readonly number: string;
  readonly endzone: string;
  /** colour of the team block in the HUD */
  readonly badge: string;
  readonly badgeLine: string;
}

export const TEAMS: Readonly<Record<TeamKey, Team>> = {
  oc: {
    key: 'oc', name: 'OPEN CODE', abbr: 'OC',
    main: '#c41e1e', dark: '#7e1010', light: '#ff5a4a',
    helmet: '#c9a23e', stripe: '#c41e1e', mask: '#ececec',
    pants: '#d2a94a', pantsDark: '#97752a', pantsStripe: '#c41e1e', socks: '#c41e1e', trim: '#ffffff',
    number: '#ffffff', endzone: '#a01818', badge: '#c41e1e', badgeLine: '#ffd23a',
  },
  riv: {
    key: 'riv', name: 'RIVALS', abbr: 'RIV',
    main: '#eeeef4', dark: '#a8acc4', light: '#ffffff',
    helmet: '#e4e6ee', stripe: '#1e3c9c', mask: '#2a3a7a',
    pants: '#3a58b8', pantsDark: '#22367e', pantsStripe: '#ffffff', socks: '#1e3480', trim: '#c41e1e',
    number: '#1e3c9c', endzone: '#1d3a98', badge: '#1e3c9c', badgeLine: '#ffffff',
  },
};

export const otherTeam = (k: TeamKey): TeamKey => (k === 'oc' ? 'riv' : 'oc');

export const SKINS: readonly string[] = ['#f1c27d', '#c68642', '#8d5524', '#5c3a21'];

export function skinAt(i: number): string {
  return SKINS[((i % SKINS.length) + SKINS.length) % SKINS.length] ?? '#c68642';
}

/** Paint a character map: each char is a palette key ('.' = transparent). */
export function paintMap(
  g: CanvasRenderingContext2D, rows: readonly string[], pal: Readonly<Record<string, string>>, ox = 0, oy = 0, scale = 1,
): void {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row.charAt(x);
      if (ch === '.') continue;
      g.fillStyle = pal[ch] ?? ch;
      g.fillRect(ox + x * scale, oy + y * scale, scale, scale);
    }
  });
}

const BALL_SMALL: readonly (readonly string[])[] = [['.bbb.', 'bbWbb', '.bbb.'], ['.b.', 'bWb', 'bbb', '.b.']];
const BALL_BIG: readonly (readonly string[])[] = [
  ['...bbbbb...', '.bbBBBBBbb.', 'bBBWBWBWBBb', 'bBBWWWWWBBb', '.bbBBBBBbb.', '...bbbbb...'],
  ['...bbb...', '..bBBBb..', '.bBBWBBb.', '.bBWWWBb.', '.bBBWBBb.', '.bBWWWBb.', '..bBBBb..', '...bbb...'],
];
const BALL_PAL: Readonly<Record<string, string>> = { b: '#5a2a10', B: '#8a4420', W: '#ffffff' };

export function drawBall(g: CanvasRenderingContext2D, x: number, y: number, frame = 0, big = false, scale = 1): void {
  const frames = big ? BALL_BIG : BALL_SMALL;
  const map = frames[Math.abs(Math.floor(frame)) % frames.length];
  if (!map) return;
  const w = (map[0]?.length ?? 0) * scale;
  const h = map.length * scale;
  paintMap(g, map, BALL_PAL, Math.round(x - w / 2), Math.round(y - h / 2), scale);
}

/** Noisy pixel crowd texture (stands). */
export function makeCrowd(w: number, h: number, colors: readonly string[], seed = 1): HTMLCanvasElement {
  const { canvas, g } = makeSurface(w, h);
  const rnd = makeRng(seed);
  g.fillStyle = colors[0] ?? '#222';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      g.fillStyle = colors[Math.floor(rnd() * colors.length)] ?? '#222';
      g.fillRect(x, y, 2, 2);
    }
  }
  return canvas;
}

/** Pixel-perfect Bresenham line (for play diagrams). */
export function pixLine(
  g: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, color: string, dashed = false,
): void {
  let x0 = Math.round(ax), y0 = Math.round(ay);
  const x1 = Math.round(bx), y1 = Math.round(by);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let i = 0;
  g.fillStyle = color;
  for (let guard = 0; guard < 4096; guard++) {
    if (!dashed || (i >> 1) % 2 === 0) g.fillRect(x0, y0, 1, 1);
    i++;
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** Filled pixel ellipse made of horizontal spans. */
export function pixEllipse(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, color: string): void {
  g.fillStyle = color;
  for (let y = -ry; y <= ry; y++) {
    const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + 0.0001))));
    g.fillRect(Math.round(cx - hw), Math.round(cy + y), hw * 2, 1);
  }
}
