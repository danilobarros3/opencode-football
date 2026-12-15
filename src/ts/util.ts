// Small shared helpers: math, seeded RNG, canvas creation and safe indexing.

/** Internal render resolution; everything is drawn at this size and scaled up pixel-perfect. */
export const W = 384;
export const H = 216;

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export interface Vec {
  x: number;
  y: number;
}
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Deterministic Park-Miller RNG in [0, 1): same seed, same sequence (used for textures). */
export function makeRng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Thrown for states that are impossible unless there is a programming error. */
export class InvariantError extends Error {
  override name = 'InvariantError';
}

export function invariant(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new InvariantError(msg);
}

/** Array access that fails loudly instead of silently yielding undefined. */
export function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new InvariantError(`index ${i} out of range (length ${arr.length})`);
  return v;
}

/** Random element of a non-empty array. */
export function pick<T>(arr: readonly T[], r: number = Math.random()): T {
  return at(arr, Math.min(arr.length - 1, Math.floor(r * arr.length)));
}

export interface Surface {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = canvas.getContext('2d');
  invariant(g, '2D canvas context is not available');
  return g;
}

export function makeSurface(w: number, h: number): Surface {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  return { canvas, g: context2d(canvas) };
}

export function easeOutBounce(t: number): number {
  const n1 = 7.5625, d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) { const u = t - 1.5 / d1; return n1 * u * u + 0.75; }
  if (t < 2.5 / d1) { const u = t - 2.25 / d1; return n1 * u * u + 0.9375; }
  const u = t - 2.625 / d1;
  return n1 * u * u + 0.984375;
}

/** Full-screen colour wash (fade in/out). */
export function fade(g: CanvasRenderingContext2D, alpha: number, color = '#000'): void {
  if (alpha <= 0) return;
  g.globalAlpha = clamp(alpha, 0, 1);
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 1;
}

/** Exhaustiveness check for discriminated unions / switch statements. */
export function assertNever(x: never, what: string): never {
  throw new InvariantError(`unexpected ${what}: ${String(x)}`);
}
