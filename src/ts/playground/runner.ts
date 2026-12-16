// Runs inside play.html (the game page of the playground). Receives the compiled modules from the
// editor, turns each one into a blob: URL with its relative imports rewritten to the blob URLs of the
// modules it depends on, then imports the entry module.
import { parseToRunner, type CompiledFiles, type ToEditor } from './protocol.js';

const send = (msg: ToEditor): void => { window.parent.postMessage(msg, location.origin); };

const IMPORT_RE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\2/g;

/** "game/football.ts" + "../audio.js" -> "audio.ts"; null if it escapes the source root. */
function resolve(from: string, spec: string): string | null {
  const parts = from.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(seg);
  }
  return parts.join('/').replace(/\.js$/, '.ts');
}

function link(files: CompiledFiles, entry: string): string {
  const urls = new Map<string, string>();
  const visiting = new Set<string>();
  const load = (file: string): string => {
    const done = urls.get(file);
    if (done) return done;
    if (visiting.has(file)) throw new Error(`circular import involving ${file}`);
    const code = files[file];
    if (code === undefined) throw new Error(`module not found: ${file}`);
    visiting.add(file);
    const linked = code.replace(IMPORT_RE, (_m, kw: string, q: string, spec: string) => {
      const target = resolve(file, spec);
      if (!target) throw new Error(`bad import "${spec}" in ${file}`);
      return `${kw}${q}${load(target)}${q}`;
    });
    visiting.delete(file);
    const url = URL.createObjectURL(new Blob([`${linked}\n//# sourceURL=playground/${file}`], { type: 'text/javascript' }));
    urls.set(file, url);
    return url;
  };
  return load(entry);
}

const errorText = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

window.addEventListener('error', (e) => send({ type: 'error', message: e.message || 'runtime error' }));
window.addEventListener('unhandledrejection', (e) => send({ type: 'error', message: errorText(e.reason) }));

let started = false;
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== window.parent || started) return;
  const msg = parseToRunner(e.data);
  if (!msg) return;
  started = true;
  try {
    const url = link(msg.files, msg.entry);
    import(url).then(() => send({ type: 'started' }), (err: unknown) => send({ type: 'error', message: errorText(err) }));
  } catch (err) {
    send({ type: 'error', message: errorText(err) });
  }
});

send({ type: 'ready' });
