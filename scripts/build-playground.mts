// Prepares the browser playground (src/playground/): copies the in-browser TypeScript compiler and
// bundles every game source file into one JSON the editor loads. Output is generated, not committed.
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src', 'ts');
const OUT = path.join(ROOT, 'src', 'playground', 'generated');
const COMPILER = path.join(ROOT, 'node_modules', 'ts-browser', 'lib', 'typescript.js');

async function listTs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'playground') continue; // the editor itself is not part of the editable game
      out.push(...(await listTs(full)));
    } else if (e.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

await mkdir(OUT, { recursive: true });
await copyFile(COMPILER, path.join(OUT, 'typescript.js'));

const files: Record<string, string> = {};
for (const f of (await listTs(SRC)).sort()) {
  files[path.relative(SRC, f).split(path.sep).join('/')] = await readFile(f, 'utf8');
}
await writeFile(path.join(OUT, 'sources.json'), JSON.stringify(files));
console.log(`playground: ${Object.keys(files).length} source files`);
