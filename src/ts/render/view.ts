// Broadcast camera: high up behind the offense, looking up the field (the offense always attacks
// toward y = 0). Shared by the match and the intro.
//
//   ground point at depth d (yards in front of the camera):  screen y = HZ + K / d
//                                                             screen x = W/2 + F * (x - cam.x) / d
import { FIELD } from '../field.js';
import { drawText, makeBandedText, textWidth } from '../font.js';
import { CX, FW } from '../game/rules.js';
import { getBigPlayer, type Facing, type Kit, type Pose } from '../players.js';
import { makeCrowd, pixEllipse, skinAt, type Team, type TeamKey } from '../sprites.js';
import { H, W, clamp, makeSurface, type Vec } from '../util.js';

export const VIEW = {
  HZ: 10,     // horizon row
  K: 2800,    // focal length * camera height
  F: 150,     // focal length
  BACK: 22,   // camera distance behind the focus point (LOS / ball)
  ZS: 1.76,   // vertical exaggeration for heights (players are drawn taller than life, like the old games)
  SIZE: 24,   // player height in px at the focus depth
} as const;

/** Camera: world y of the camera and the world x it is centred on. */
export const cam = { wy: 132, x: CX };

export interface Projected { x: number; y: number; s: number; d: number }

export const depthOf = (y: number): number => cam.wy - y;
export const rowOf = (d: number): number => VIEW.HZ + VIEW.K / d;

export function project(x: number, y: number, z = 0): Projected | null {
  const d = cam.wy - y;
  if (d < 1.5) return null;
  const s = VIEW.F / d;
  return { x: W / 2 + (x - cam.x) * s, y: VIEW.HZ + VIEW.K / d - z * s * VIEW.ZS, s, d };
}

export const sizeAt = (d: number, max = 46): number => clamp(Math.round((VIEW.SIZE * VIEW.BACK) / d / 2) * 2, 6, max);

// ------------------------------------------------------------------ cached art
interface Art {
  crowd: HTMLCanvasElement;
  logo: HTMLCanvasElement;
  logo2: HTMLCanvasElement;
  nums: ReadonlyMap<number, HTMLCanvasElement>;
  endzone: Map<TeamKey, HTMLCanvasElement>;
}
let art: Art | null = null;

function stadiumArt(): Art {
  if (art) return art;
  const crowd = makeCrowd(W * 2, 256, ['#1c1028', '#2e1838', '#4a2040', '#6a2434', '#8e2c2c', '#b83a2a', '#d8a848', '#3a3478', '#c8c8dc', '#22224a'], 21);
  const pale = ['#f4f8e0', '#e8f0d0', '#d8e4c0'];
  const nums = new Map<number, HTMLCanvasElement>();
  for (const n of [10, 20, 30, 40, 50]) {
    const s = makeSurface(textWidth(String(n), 3) + 2, 23);
    drawText(s.g, String(n), 1, 1, '#f2f2e8', 3);
    nums.set(n, s.canvas);
  }
  art = {
    crowd,
    logo: makeBandedText('OPEN CODE', 3, pale, 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 0),
    logo2: makeBandedText('FOOTBALL', 3, pale, 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 0),
    nums,
    endzone: new Map(),
  };
  return art;
}

function endzoneText(team: Team): HTMLCanvasElement {
  const a = stadiumArt();
  let c = a.endzone.get(team.key);
  if (!c) {
    c = makeBandedText(team.name, 3, ['#ffffff', '#f0f0f0', '#dcdce4'], team.dark, 'rgba(0,0,0,0)', 0);
    a.endzone.set(team.key, c);
  }
  return c;
}

/** Draw an image lying flat on the field, centred on world (x, y), size w x h yards. */
function drawFlat(g: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, w: number, h: number, alpha = 1): void {
  const near = project(x - w / 2, y + h / 2), far = project(x + w / 2, y - h / 2);
  if (!near || !far) return;
  const top = far.y, bot = near.y;
  if (bot - top < 2 || bot < 0 || top > H) return;
  g.globalAlpha = alpha;
  const rows = Math.ceil(bot - top);
  for (let r = 0; r < rows; r++) { // row by row, so the far part is narrower than the near part
    const sy0 = top + r;
    const d = VIEW.K / (sy0 + 0.5 - VIEW.HZ);
    const v = (y + h / 2 - (cam.wy - d)) / h; // 0 at the near edge, 1 at the far edge
    if (v < 0 || v > 1) continue;
    const s = VIEW.F / d;
    const srcY = Math.min(img.height - 1, Math.floor((1 - v) * img.height));
    g.drawImage(img, 0, srcY, img.width, 1, W / 2 + (x - w / 2 - cam.x) * s, sy0, w * s, 1);
  }
  g.globalAlpha = 1;
}

// ------------------------------------------------------------------ field
/** Stadium + field. `nearTeam` owns the end zone behind the camera side (y 110-120), `farTeam` the far one. */
export function drawField(g: CanvasRenderingContext2D, nearTeam: Team, farTeam: Team): number {
  const A = stadiumArt();
  const farRow = Math.max(0, Math.floor(rowOf(depthOf(-12))));
  const par = Math.round((((cam.x - CX) * 3) % 256) + 256) % 256;
  if (farRow > 0) {
    g.drawImage(A.crowd, par, 0, W, farRow, 0, 0, W, farRow);
    const bh = Math.max(2, Math.round(farRow * 0.08)); // ad boards along the far wall
    for (let x = -((cam.x * 6) % 48) - 48; x < W; x += 48) {
      g.fillStyle = Math.floor((x + cam.x * 6) / 48) & 1 ? '#c41e1e' : '#1e3c9c';
      g.fillRect(Math.round(x), farRow - bh, 46, bh);
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fillRect(Math.round(x) + 8, farRow - bh + Math.floor(bh / 2), 30, 1);
    }
  }
  for (let r = farRow; r < H; r++) {
    const d = VIEW.K / (r + 0.5 - VIEW.HZ);
    const wy = cam.wy - d;
    const s = VIEW.F / d;
    const X = (x: number): number => W / 2 + (x - cam.x) * s;
    const xl = X(0), xr = X(FW);
    const standL = X(-9), standR = X(FW + 9);
    if (standL > 0) g.drawImage(A.crowd, par, (r * 2) % 256, Math.ceil(standL), 1, 0, r, Math.ceil(standL), 1);
    if (standR < W) g.drawImage(A.crowd, par + 100, (r * 2 + 40) % 256, Math.ceil(W - standR), 1, Math.floor(standR), r, Math.ceil(W - standR), 1);
    g.fillStyle = FIELD.sideline; // sideline area
    g.fillRect(Math.floor(Math.max(0, standL)), r, Math.ceil(Math.min(W, standR) - Math.max(0, standL)), 1);
    const ww = Math.max(1, 0.7 * s); // side walls (ad boards)
    g.fillStyle = Math.floor(wy / 10) & 1 ? '#9a1a1a' : '#1a2e80';
    g.fillRect(Math.floor(standL - ww), r, Math.ceil(ww), 1);
    g.fillRect(Math.floor(standR), r, Math.ceil(ww), 1);
    let col: string;
    if (wy < 0 || wy > 120) col = FIELD.sideline;
    else if (wy < 10) col = farTeam.endzone;
    else if (wy > 110) col = nearTeam.endzone;
    else col = Math.floor((wy - 10) / 5) % 2 ? FIELD.stripeA : FIELD.stripeB;
    g.fillStyle = col;
    g.fillRect(Math.floor(xl), r, Math.ceil(xr - xl), 1);
    if (wy >= 0 && wy <= 120) { // sidelines
      const lw = Math.max(1, 0.45 * s);
      g.fillStyle = FIELD.lines;
      g.fillRect(Math.floor(xl - lw), r, Math.ceil(lw), 1);
      g.fillRect(Math.floor(xr), r, Math.ceil(lw), 1);
    }
  }
  drawFlat(g, endzoneText(farTeam), CX, 5, 30, 6);
  drawFlat(g, endzoneText(nearTeam), CX, 115, 30, 6);
  for (let y = 0; y <= 120; y++) { // yard lines + hash marks
    const p = project(0, y);
    if (!p || p.y < farRow || p.y > H + 2) continue;
    const xr = W / 2 + (FW - cam.x) * p.s;
    g.fillStyle = FIELD.lines;
    if (y % 5 === 0 && y >= 10 && y <= 110) {
      const th = y === 10 || y === 110 || p.d < 18 ? 2 : 1;
      g.fillRect(Math.floor(p.x), Math.round(p.y), Math.ceil(xr - p.x), th);
    } else if (y > 10 && y < 110 && p.d < 70) {
      const hw = Math.max(1, Math.round(0.7 * p.s));
      for (const hx of [0.4, 23.6, 29.0, FW - 1.1]) g.fillRect(Math.round(W / 2 + (hx - cam.x) * p.s), Math.round(p.y), hw, 1);
    }
  }
  for (let y = 20; y <= 100; y += 10) {
    const img = A.nums.get(50 - Math.abs(60 - y));
    if (!img) continue;
    drawFlat(g, img, 9, y, 4.5, 2.6);
    drawFlat(g, img, FW - 9, y, 4.5, 2.6);
  }
  drawFlat(g, A.logo, CX, 58.6, 24, 2.6, 0.55);
  drawFlat(g, A.logo2, CX + 1.5, 61.4, 21, 2.6, 0.55);
  return farRow;
}

export function drawGoalPost(g: CanvasRenderingContext2D, y: number): void {
  const base = project(CX, y);
  if (!base || base.y < 0) return;
  const lw = Math.max(1, Math.round(0.3 * base.s));
  const zs = base.s * VIEW.ZS;
  const barY = base.y - 3.33 * zs, topY = barY - 9 * zs;
  const half = 3.08 * base.s;
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(Math.round(base.x - half + 3), Math.round(base.y + 1), Math.round(half * 2), 1);
  g.fillStyle = '#ffd23a';
  g.fillRect(Math.round(base.x - lw / 2), Math.round(barY), lw, Math.round(base.y - barY));
  g.fillRect(Math.round(base.x - half), Math.round(barY), Math.round(half * 2), lw);
  g.fillRect(Math.round(base.x - half), Math.round(topY), lw, Math.round(barY - topY));
  g.fillRect(Math.round(base.x + half - lw), Math.round(topY), lw, Math.round(barY - topY));
}

// ------------------------------------------------------------------ figures
export function drawRing(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, col: string): void {
  g.fillStyle = col;
  const n = Math.max(16, Math.round(rx * 2.4));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.fillRect(Math.round(x + Math.cos(a) * rx - 1), Math.round(y + Math.sin(a) * ry), 2, 1);
  }
}

export interface FigureLook {
  readonly kit: Kit;
  readonly facing: Facing;
  readonly pose: Pose;
  readonly skin: string;
  readonly number: number | null;
}

export interface DrawnFigure { readonly p: Projected; readonly size: number }

/** Draw a player standing at world `pos` (with shadow and optional selection ring). */
export function drawFigure(
  g: CanvasRenderingContext2D, pos: Vec, look: FigureLook,
  opts: { readonly ring?: string | null; readonly maxSize?: number; readonly scale?: number } = {},
): DrawnFigure | null {
  const p = project(pos.x, pos.y);
  if (!p || p.y < 0 || p.y > H + 120) return null;
  const size = Math.round(sizeAt(p.d, opts.maxSize) * (opts.scale ?? 1));
  if (opts.ring) {
    const rx = size * 0.5, ry = Math.max(2, size * 0.15);
    drawRing(g, p.x, p.y + 1, rx + 1, ry + 1, '#000');
    drawRing(g, p.x, p.y, rx, ry, opts.ring);
  }
  pixEllipse(g, p.x + size * 0.08, p.y, Math.max(2, Math.round(size * 0.28)), Math.max(1, Math.round(size * 0.07)), 'rgba(0,0,0,0.38)');
  const spr = getBigPlayer(look.kit, look.facing, look.pose, size, look.skin, look.number);
  g.drawImage(spr, Math.round(p.x - spr.width / 2), Math.round(p.y - size - 3));
  return { p, size };
}

export interface BenchFigureLook extends Vec { readonly look: FigureLook }

const benchCache = new Map<string, readonly BenchFigureLook[]>();
/** People standing along both sidelines: `left` team on the left bench, `right` team on the right. */
export function benchFigures(left: TeamKey, right: TeamKey): readonly BenchFigureLook[] {
  const key = `${left}|${right}`;
  const hit = benchCache.get(key);
  if (hit) return hit;
  const list: BenchFigureLook[] = [];
  let i = 0;
  for (let y = 28; y <= 92; y += 2.6) {
    list.push({
      x: -3.2 - (i % 3) * 0.8, y: y + (i % 2) * 0.9,
      look: { kit: left, facing: i % 3 ? 'front' : 'back', pose: 'stand', skin: skinAt(i), number: 10 + ((i * 37) % 89) },
    });
    list.push({
      x: FW + 3.2 + (i % 3) * 0.8, y: y + ((i + 1) % 2) * 0.9,
      look: { kit: right, facing: i % 4 ? 'front' : 'back', pose: 'stand', skin: skinAt(i + 2), number: 10 + ((i * 53) % 89) },
    });
    i++;
  }
  benchCache.set(key, list);
  return list;
}

