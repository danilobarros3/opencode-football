// Playground editor: lists the game's TypeScript files, lets you edit them, compiles them in the
// browser (TypeScript's transpileModule, loaded from generated/typescript.js) and runs the result in
// the game iframe. Edits are kept in localStorage; nothing is sent anywhere.
import { parseToEditor, type CompiledFiles, type ToRunner } from './protocol.js';

// ---- the slice of the TypeScript compiler API we use (global `ts` from generated/typescript.js)
interface TsDiagnostic {
  readonly start?: number;
  readonly messageText: unknown;
  readonly file?: { getLineAndCharacterOfPosition(pos: number): { line: number; character: number } };
}
interface TsApi {
  transpileModule(input: string, opts: {
    compilerOptions: Record<string, unknown>;
    fileName: string;
    reportDiagnostics: boolean;
  }): { outputText: string; diagnostics?: readonly TsDiagnostic[] };
  flattenDiagnosticMessageText(m: unknown, newLine: string): string;
  readonly ScriptTarget: { readonly ES2022: number };
  readonly ModuleKind: { readonly ESNext: number };
}

const ENTRY = 'main.ts';
const DEFAULT_FILE = 'sprites.ts';
const STORE = 'ocf-playground:';

function el<T extends HTMLElement>(id: string, type: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof type)) throw new Error(`#${id} is missing`);
  return e;
}

const fileList = el('files', HTMLUListElement);
const code = el('code', HTMLTextAreaElement);
const gutter = el('gutter', HTMLPreElement);
const fileName = el('file-name', HTMLSpanElement);
const status = el('status', HTMLDivElement);
const frame = el('game', HTMLIFrameElement);
const runBtn = el('run', HTMLButtonElement);
const resetBtn = el('reset-file', HTMLButtonElement);
const resetAllBtn = el('reset-all', HTMLButtonElement);
const stage = el('stage', HTMLDivElement);
const stageStatus = el('stage-status', HTMLSpanElement);
const closeBtn = el('close', HTMLButtonElement);

let original: Record<string, string> = {};
let current = DEFAULT_FILE;
let pending: ToRunner | null = null;

const edited = (f: string): string | null => localStorage.getItem(STORE + f);
const sourceOf = (f: string): string => edited(f) ?? original[f] ?? '';

function setStatus(text: string, kind: 'ok' | 'error' | 'info'): void {
  status.textContent = text;
  status.className = `status ${kind}`;
  stageStatus.textContent = kind === 'ok' ? '' : text;
  stageStatus.className = kind === 'error' ? 'error' : '';
}

// ---- the game stage: covers the page (and goes fullscreen) while the game runs
function openStage(): void {
  stage.hidden = false;
  // the Run click / keypress is a user gesture, so fullscreen is allowed here
  if (!document.fullscreenElement) void stage.requestFullscreen().catch(() => undefined);
}

function closeStage(): void {
  if (stage.hidden) return;
  stage.hidden = true;
  frame.src = 'about:blank'; // stops the game and its sound
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  setStatus('Game closed. Edit the code and press Run (Ctrl/⌘+Enter) to play again.', 'info');
  code.focus();
}

function renderFiles(): void {
  fileList.replaceChildren(...Object.keys(original).map((f) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = f;
    btn.className = [f === current ? 'active' : '', edited(f) !== null ? 'modified' : ''].join(' ').trim();
    btn.addEventListener('click', () => open(f));
    li.append(btn);
    return li;
  }));
}

function renderGutter(): void {
  const lines = code.value.split('\n').length;
  gutter.textContent = Array.from({ length: lines }, (_, i) => String(i + 1)).join('\n');
  gutter.scrollTop = code.scrollTop;
}

function open(f: string): void {
  current = f;
  fileName.textContent = f;
  code.value = sourceOf(f);
  code.scrollTop = 0;
  renderGutter();
  renderFiles();
}

function save(): void {
  if (code.value === original[current]) localStorage.removeItem(STORE + current);
  else localStorage.setItem(STORE + current, code.value);
  renderFiles();
}

function compile(ts: TsApi): CompiledFiles | null {
  const out: Record<string, string> = {};
  for (const f of Object.keys(original)) {
    const r = ts.transpileModule(sourceOf(f), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
      fileName: f,
      reportDiagnostics: true,
    });
    const d = r.diagnostics?.[0];
    if (d) {
      const pos = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null;
      const where = pos ? `${f}:${pos.line + 1}:${pos.character + 1}` : f;
      setStatus(`Syntax error in ${where}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`, 'error');
      if (f !== current) open(f);
      return null;
    }
    out[f] = r.outputText;
  }
  return out;
}

function getTs(): TsApi | null {
  const t: unknown = Reflect.get(globalThis, 'ts');
  return typeof t === 'object' && t !== null && 'transpileModule' in t ? (t as TsApi) : null;
}

function run(): void {
  save();
  const ts = getTs();
  if (!ts) { setStatus('The TypeScript compiler did not load.', 'error'); return; }
  const files = compile(ts);
  if (!files) return;
  setStatus('Starting the game…', 'info');
  openStage();
  pending = { type: 'run', files, entry: ENTRY };
  frame.src = `../play.html?t=${Date.now()}`; // a fresh page for every run
  frame.focus();
}

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
  const msg = parseToEditor(e.data);
  if (!msg) return;
  if (msg.type === 'ready' && pending) {
    frame.contentWindow?.postMessage(pending, location.origin);
    pending = null;
  } else if (msg.type === 'started') {
    setStatus('Running.', 'ok');
  } else if (msg.type === 'error') {
    setStatus(`Game error: ${msg.message}`, 'error');
  }
});

code.addEventListener('input', () => { renderGutter(); save(); });
code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop; });
code.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(); return; }
  if (e.key === 'Tab') { // indent with two spaces instead of leaving the editor
    e.preventDefault();
    code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end');
    renderGutter();
    save();
  }
});
runBtn.addEventListener('click', run);
closeBtn.addEventListener('click', closeStage);
// Esc leaves the browser's fullscreen (the browser handles that key itself); follow it back to the code
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeStage(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeStage(); });
resetBtn.addEventListener('click', () => {
  localStorage.removeItem(STORE + current);
  open(current);
  setStatus(`${current} reset to the original.`, 'info');
});
resetAllBtn.addEventListener('click', () => {
  if (!confirm('Discard all your changes?')) return;
  for (const f of Object.keys(original)) localStorage.removeItem(STORE + f);
  open(current);
  setStatus('All files reset to the original.', 'info');
});

async function init(): Promise<void> {
  setStatus('Loading the source code…', 'info');
  const res = await fetch('generated/sources.json');
  if (!res.ok) throw new Error(`sources.json: HTTP ${res.status}`);
  const data: unknown = await res.json();
  if (typeof data !== 'object' || data === null) throw new Error('sources.json is not an object');
  const files: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) if (typeof v === 'string') files[k] = v;
  original = files;
  open(DEFAULT_FILE in files ? DEFAULT_FILE : Object.keys(files)[0] ?? ENTRY);
  setStatus('Edit the code, then press Run (Ctrl/⌘+Enter) to play it fullscreen. Esc brings you back here.', 'info');
}

init().catch((e: unknown) => setStatus(`Could not start the playground: ${String(e)}`, 'error'));
