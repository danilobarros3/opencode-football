// Big outlined players built from simple shapes at any size (no scaling blur).
// Design space: the figure is 40 units tall, feet at y=0, up is negative, x=0 is the centre line.
import { TEAMS, pixEllipse, type Team, type TeamKey } from './sprites.js';
import { lerp, makeSurface } from './util.js';

export type Facing = 'back' | 'front';
export type Pose = 'stand' | 'crouch' | 'stance' | 'runA' | 'runB' | 'kick';
export type Kit = TeamKey | 'ref';

type Pt = readonly [number, number];

// tiny 3x5 digits for jersey numbers
const DIGITS3: readonly (readonly string[])[] = [
  ['111', '101', '101', '101', '111'], ['010', '110', '010', '010', '111'], ['111', '001', '111', '100', '111'],
  ['111', '001', '011', '001', '111'], ['101', '101', '111', '001', '001'], ['111', '100', '111', '001', '111'],
  ['111', '100', '111', '101', '111'], ['111', '001', '010', '010', '010'], ['111', '101', '111', '101', '111'],
  ['111', '101', '111', '001', '111'],
];

export function drawNumber3(g: CanvasRenderingContext2D, str: string, cx: number, y: number, col: string, sc = 1): void {
  const w = str.length * 4 * sc - sc;
  let x = Math.round(cx - w / 2);
  g.fillStyle = col;
  for (const ch of str) {
    const rows = DIGITS3[ch.charCodeAt(0) - 48];
    if (rows) {
      rows.forEach((r, ry) => {
        for (let rx = 0; rx < 3; rx++) if (r.charAt(rx) === '1') g.fillRect(x + rx * sc, y + ry * sc, sc, sc);
      });
    }
    x += 4 * sc;
  }
}

/**
 * Joint positions. Values are for the RIGHT side; the left side mirrors x unless an explicit
 * `...L` joint is given. torso/pads = [cx, cy, rx, ry].
 */
interface PoseDef {
  readonly hip: Pt; readonly knee: Pt; readonly foot: Pt;
  readonly kneeR?: Pt; readonly footR?: Pt;
  readonly sho: Pt; readonly elb: Pt; readonly hand: Pt;
  readonly elbR?: Pt; readonly handR?: Pt;
  readonly elbL?: Pt; readonly handL?: Pt;
  readonly torso: readonly [number, number, number, number];
  readonly pads: readonly [number, number, number, number];
  readonly head: Pt;
  readonly pelvis: Pt;
  readonly bob?: number;
}

const RUN_A: PoseDef = {
  hip: [3.5, -17], knee: [3, -12], foot: [2.5, -6], kneeR: [4.5, -9], footR: [5.5, -1],
  sho: [9, -27], elb: [11, -22], hand: [7, -25], elbR: [11, -19], handR: [11.5, -14],
  torso: [0, -22, 7, 7], pads: [0, -27, 10, 4], head: [0, -33], pelvis: [0, -16], bob: -1,
};

const POSES: Readonly<Record<Pose, PoseDef>> = {
  stand: {
    hip: [3.5, -17], knee: [4, -9], foot: [4.5, -1], sho: [9, -27], elb: [10.5, -20], hand: [10, -14],
    torso: [0, -22, 7, 7], pads: [0, -27, 10, 4], head: [0, -33], pelvis: [0, -16],
  },
  crouch: { // linebackers / DBs waiting for the snap
    hip: [4, -14], knee: [6.5, -8], foot: [6, -1], sho: [9.5, -23], elb: [9, -17], hand: [6.5, -12],
    torso: [0, -19, 7, 6], pads: [0, -23, 10, 4], head: [0, -29], pelvis: [0, -13],
  },
  stance: { // linemen in a three-point stance
    hip: [4.5, -12], knee: [7.5, -7], foot: [6.5, -1], sho: [9.5, -17], elb: [9, -10], hand: [7.5, -2],
    handL: [-7, -10], elbL: [-9, -13],
    torso: [0, -15, 8, 5], pads: [0, -17, 10.5, 4], head: [0, -21], pelvis: [0, -11.5],
  },
  runA: RUN_A,
  // runA with the legs and arms swapped
  runB: {
    ...RUN_A,
    knee: [4.5, -9], foot: [5.5, -1], kneeR: [3, -12], footR: [2.5, -6],
    elb: [11, -19], hand: [11.5, -14], elbR: [11, -22], handR: [7, -25],
  },
  kick: {
    hip: [3.5, -17], knee: [4, -9], foot: [4.5, -1], kneeR: [7, -18], footR: [11, -22],
    sho: [9, -27], elb: [12, -24], hand: [15, -25], elbR: [11, -21], handR: [8, -17],
    torso: [0, -22, 7, 7], pads: [0, -27, 10, 4], head: [0, -33], pelvis: [0, -16],
  },
};

type KitColors = Pick<Team, 'helmet' | 'stripe' | 'mask' | 'main' | 'dark' | 'pants' | 'pantsDark' | 'pantsStripe' | 'socks' | 'trim' | 'number'>;
const REF: KitColors = {
  helmet: '#111', stripe: '#111', mask: '#111', main: '#f4f4f4', dark: '#b8b8b8', pants: '#e8e8e8',
  pantsDark: '#a8a8a8', pantsStripe: '#e8e8e8', socks: '#111', trim: '#111', number: '#111',
};

const OUT = '#0b0b14';
const MAX_CACHE = 4000;
const cache = new Map<string, HTMLCanvasElement>();

/**
 * Player sprite. `size` = full standing height in px (clamped to 4..160). Cached per look.
 * The returned canvas is `ceil(size*0.85)+6` wide and `size+6` tall; feet sit 3px above the bottom.
 */
export function getBigPlayer(kit: Kit, facing: Facing, pose: Pose, sizeIn: number, skin: string, number: number | null): HTMLCanvasElement {
  const size = Math.max(4, Math.min(160, Math.round(sizeIn)));
  const key = `${kit}|${facing}|${pose}|${size}|${skin}|${number ?? '-'}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const T: KitColors = kit === 'ref' ? REF : TEAMS[kit];
  const isRef = kit === 'ref';
  const P = POSES[pose];
  const u = size / 40;
  const { canvas: c, g } = makeSurface(Math.ceil(size * 0.85) + 6, size + 6);
  const ox = c.width / 2, oy = size + 3 + (P.bob ?? 0) * u;
  const X = (x: number): number => ox + x * u;
  const Y = (y: number): number => oy + y * u;
  const disc = (x: number, y: number, rx: number, ry: number, col: string, grow: number): void =>
    pixEllipse(g, X(x), Y(y), Math.max(1, Math.round(rx * u)) + grow, Math.max(1, Math.round(ry * u)) + grow, col);
  const limb = (a: Pt, b: Pt, w: number, col: string, grow: number): void => {
    const ww = Math.max(1, Math.round(w * u)) + grow * 2;
    const x0 = X(a[0]), y0 = Y(a[1]), x1 = X(b[0]), y1 = Y(b[1]);
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    g.fillStyle = col;
    for (let i = 0; i <= n; i++) {
      const x = lerp(x0, x1, i / n), y = lerp(y0, y1, i / n);
      g.fillRect(Math.round(x - ww / 2), Math.round(y - ww / 2), ww, ww);
    }
  };
  const L = (p: Pt): Pt => [-p[0], p[1]];
  const mid = (a: Pt, b: Pt, k: number): Pt => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];

  const hipL = L(P.hip), hipR = P.hip;
  const kneeL = L(P.knee), footL = L(P.foot);
  const kneeR = P.kneeR ?? P.knee, footR = P.footR ?? P.foot;
  const shoL = L(P.sho), shoR = P.sho;
  const elbL = P.elbL ?? L(P.elb), handL = P.handL ?? L(P.hand);
  const elbR = P.elbR ?? P.elb, handR = P.handR ?? P.hand;
  const [tx, ty, trx, tr] = P.torso;
  const [px, py, prx, pry] = P.pads;
  const [hx, hy] = P.head;
  const legs: readonly (readonly [Pt, Pt, Pt])[] = [[hipL, kneeL, footL], [hipR, kneeR, footR]];
  const arms: readonly (readonly [Pt, Pt, Pt])[] = [[shoL, elbL, handL], [shoR, elbR, handR]];

  const body = (o: number): void => {
    const col = (cc: string): string => (o ? OUT : cc);
    for (const [hip, knee, foot] of legs) {
      limb(hip, knee, 4.6, col(T.pants), o);
      limb(knee, foot, 3.6, col(T.socks), o);
      disc(foot[0], foot[1], 2.6, 1.4, col('#141414'), o);
    }
    disc(P.pelvis[0], P.pelvis[1], 6, 3.5, col(T.pants), o);
    for (const [sho, elb, hand] of arms) {
      limb(sho, elb, 4.2, col(T.main), o);
      limb(elb, hand, 3.4, col(isRef ? '#f4f4f4' : skin), o);
      disc(hand[0], hand[1], 1.8, 1.8, col(isRef ? skin : '#f2f2f2'), o);
    }
    disc(tx, ty, trx, tr, col(T.main), o);
    disc(px, py, prx, pry, col(T.main), o);
    disc(hx, hy, 5.3, 5.3, col(isRef ? skin : T.helmet), o); // ref: bare head (cap added below)
  };
  body(1);
  body(0);

  // ---- details
  const big = size >= 18;
  if (big && !isRef) {
    for (const [sho, elb] of arms) { // sleeve trim
      const m = mid(sho, elb, 2 / 3);
      limb(m, mid(m, elb, 0.5), 4.3, T.trim, 0);
    }
  }
  if (big) {
    for (const [, knee, foot] of legs) { // sock stripes
      const m = mid(knee, foot, 1 / 3);
      limb(m, [m[0], m[1] + 1], 3.7, T.trim, 0);
    }
    for (const [hip, knee] of legs) { // pants stripes
      const side = hip[0] < 0 ? -1.4 : 1.4;
      limb([hip[0] + side, hip[1]], [knee[0] + side, knee[1]], 0.9, T.pantsStripe, 0);
    }
  }
  if (isRef) {
    g.save();
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = '#151515';
    const s = Math.max(1, Math.round(1.6 * u));
    for (let x = Math.round(X(-11)); x < X(11); x += s * 2) g.fillRect(x, Math.round(Y(ty - tr - 4)), s, Math.round((tr * 2 + 4) * u));
    g.restore();
    disc(hx, hy - 2.5, 5.4, 2.6, '#111', 0); // cap
  } else {
    if (facing === 'front') {
      disc(hx, hy + 1.6, 3.4, 2.8, skin, 0); // face
      g.fillStyle = '#111';
      if (size >= 22) {
        g.fillRect(Math.round(X(hx - 2)), Math.round(Y(hy + 0.6)), 1, 1);
        g.fillRect(Math.round(X(hx + 1.6)), Math.round(Y(hy + 0.6)), 1, 1);
      }
      g.fillStyle = T.mask; // face mask
      const mh = Math.max(1, Math.round(0.7 * u));
      g.fillRect(Math.round(X(hx - 4)), Math.round(Y(hy + 2.4)), Math.round(8 * u), mh);
      if (size >= 16) g.fillRect(Math.round(X(hx - 3.5)), Math.round(Y(hy + 4)), Math.round(7 * u), mh);
      g.fillRect(Math.round(X(hx)), Math.round(Y(hy + 1.6)), mh, Math.max(1, Math.round(2.8 * u)));
    }
    g.fillStyle = T.stripe; // helmet stripe
    const sw = Math.max(1, Math.round(1.3 * u));
    g.fillRect(Math.round(X(hx) - sw / 2), Math.round(Y(hy - 5)), sw, Math.round((facing === 'front' ? 3.6 : 8.5) * u));
    if (number !== null && size >= 16) {
      const sc = size >= 88 ? 3 : size >= 44 ? 2 : 1;
      drawNumber3(g, String(number), X(tx), Math.round(Y(ty - 3.5)), T.number, sc);
    }
  }
  // light from the upper left: shade the right side, highlight the helmet
  g.save();
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(10,0,30,0.16)'; // soft: whites stay white, no hard split down the middle
  g.beginPath();
  g.moveTo(X(5), 0); g.lineTo(c.width, 0); g.lineTo(c.width, c.height); g.lineTo(X(6), c.height);
  g.closePath();
  g.fill();
  g.restore();
  if (size >= 14 && !isRef) {
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(Math.round(X(hx - 3)), Math.round(Y(hy - 3)), Math.max(1, Math.round(1.2 * u)), Math.max(1, Math.round(2 * u)));
  }
  if (cache.size >= MAX_CACHE) cache.clear();
  cache.set(key, c);
  return c;
}
