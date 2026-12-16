// Tiny static server to play the web version: serves src/ on http://127.0.0.1:<port> (local machine only).
// Usage: npm run web            (builds first)   PORT=9000 npm run web
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'src');
const HOST = '127.0.0.1';
const PORT = Number.parseInt(process.env['PORT'] ?? '8080', 10);

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const BASE_CSP = "default-src 'none'; style-src 'self'; img-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
/** Strict everywhere; the playground editor may fetch its sources and frame the game page, and the
 *  playground game page (play.html) may run the blob: modules the editor compiled. */
function cspFor(file: string): string {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (rel.startsWith('playground/')) return `${BASE_CSP}; script-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'`;
  if (rel === 'play.html') return `${BASE_CSP}; script-src 'self' blob:; connect-src 'none'; frame-ancestors 'self'`;
  return `${BASE_CSP}; script-src 'self'; connect-src 'none'; frame-ancestors 'none'`;
}

/** Map a request path to a file inside ROOT, or null (path traversal, unknown file type, bad encoding). */
function resolvePath(urlPath: string): string | null {
  let rel: string;
  try { rel = decodeURIComponent(new URL(urlPath, 'http://x').pathname); } catch { return null; }
  if (rel.includes('\0')) return null;
  const file = path.resolve(ROOT, `.${path.posix.normalize(rel === '/' ? '/index.html' : rel)}`);
  if (!file.startsWith(ROOT + path.sep)) return null;
  return path.extname(file).toLowerCase() in MIME ? file : null;
}

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error(`invalid PORT: ${process.env['PORT']}`);

createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  const file = resolvePath(req.url ?? '/');
  if (!file) { res.writeHead(404).end(); return; }
  readFile(file).then(
    (body) => {
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Security-Policy': cspFor(file),
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    },
    () => { res.writeHead(404).end(); },
  );
}).listen(PORT, HOST, () => {
  console.log(`Open Code Football: http://${HOST}:${PORT}  (Ctrl+C to stop)`);
});
