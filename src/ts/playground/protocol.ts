// Messages between the playground editor (parent page) and the game runner (play.html in an iframe).
// Both pages are on the same origin; every message is checked against it.

/** Compiled JavaScript per source path, e.g. { "main.ts": "...", "game/football.ts": "..." }. */
export type CompiledFiles = Readonly<Record<string, string>>;

export type ToRunner = { readonly type: 'run'; readonly files: CompiledFiles; readonly entry: string };
export type ToEditor =
  | { readonly type: 'ready' }
  | { readonly type: 'started' }
  | { readonly type: 'error'; readonly message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function parseToRunner(v: unknown): ToRunner | null {
  if (!isObj(v) || v['type'] !== 'run' || typeof v['entry'] !== 'string' || !isObj(v['files'])) return null;
  const files: Record<string, string> = {};
  for (const [k, src] of Object.entries(v['files'])) {
    if (typeof src !== 'string') return null;
    files[k] = src;
  }
  return { type: 'run', files, entry: v['entry'] };
}

export function parseToEditor(v: unknown): ToEditor | null {
  if (!isObj(v)) return null;
  if (v['type'] === 'ready' || v['type'] === 'started') return { type: v['type'] };
  if (v['type'] === 'error' && typeof v['message'] === 'string') return { type: 'error', message: v['message'] };
  return null;
}
