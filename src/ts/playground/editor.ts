// Playground: the game's TypeScript files in an editor on the left and a console on the right.
// Typing `run` in the console compiles the code in the browser (TypeScript's transpileModule, loaded
// from generated/typescript.js) and plays it fullscreen; Exit / Esc comes back to the code.
// Edits are kept in localStorage; nothing is sent anywhere.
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
const frame = el('game', HTMLIFrameElement);
const consolePanel = el('console', HTMLElement);
const consoleToggle = el('console-toggle', HTMLButtonElement);
const consoleClose = el('console-close', HTMLButtonElement);
const log = el('log', HTMLDivElement);
const prompt = el('prompt', HTMLFormElement);
const cmd = el('cmd', HTMLInputElement);
const stage = el('stage', HTMLDivElement);
const stageStatus = el('stage-status', HTMLSpanElement);
const closeBtn = el('close', HTMLButtonElement);

let original: Record<string, string> = {};
let current = DEFAULT_FILE;
let pending: ToRunner | null = null;

const edited = (f: string): string | null => localStorage.getItem(STORE + f);
const sourceOf = (f: string): string => edited(f) ?? original[f] ?? '';

type LineKind = 'ok' | 'error' | 'info' | 'cmd';

/** Print a line in the console (and, for errors while playing, on the game bar too). */
function setStatus(text: string, kind: LineKind): void {
  const line = document.createElement('div');
  line.className = `line ${kind}`;
  line.textContent = kind === 'cmd' ? `› ${text}` : text;
  log.append(line);
  log.scrollTop = log.scrollHeight;
  stageStatus.textContent = kind === 'error' ? text : '';
  stageStatus.className = kind === 'error' ? 'error' : '';
}

// ---- the console panel (right side): open / close
function showConsole(show: boolean): void {
  consolePanel.hidden = !show;
  document.body.classList.toggle('console-open', show);
  consoleToggle.classList.toggle('active', show);
  if (show) cmd.focus();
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
  setStatus('Game closed. Type run to play again.', 'info');
  if (consolePanel.hidden) code.focus();
  else cmd.focus();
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
// ---- console commands
const HELP = [
  'run            compile your code and play it fullscreen (also Ctrl/⌘+Enter in the editor)',
  'open <file>    open a file, e.g. open game/rules.ts',
  'files          list the files (* = changed by you)',
  'reset          undo your changes to the open file',
  'reset all      undo all your changes',
  'clear          clear the console',
  'help           show this list',
];

function execute(input: string): void {
  const line = input.trim();
  if (!line) return;
  setStatus(line, 'cmd');
  const [name = '', ...rest] = line.split(/\s+/);
  const arg = rest.join(' ');
  switch (name.toLowerCase()) {
    case 'run': case 'play': case 'start':
      run();
      return;
    case 'help': case '?':
      for (const h of HELP) setStatus(h, 'info');
      return;
    case 'clear': case 'cls':
      log.replaceChildren();
      return;
    case 'files': case 'ls':
      for (const f of Object.keys(original)) setStatus(`${edited(f) !== null ? '*' : ' '} ${f}`, 'info');
      return;
    case 'open': case 'edit': {
      const f = Object.keys(original).find((k) => k === arg || k === `${arg}.ts` || k.endsWith(`/${arg}`) || k.endsWith(`/${arg}.ts`));
      if (f) { open(f); setStatus(`Opened ${f}.`, 'ok'); } else setStatus(`No file called "${arg}". Type files to see them.`, 'error');
      return;
    }
    case 'reset':
      if (arg.toLowerCase() === 'all') {
        for (const f of Object.keys(original)) localStorage.removeItem(STORE + f);
        open(current);
        setStatus('All files are back to the original.', 'ok');
      } else {
        localStorage.removeItem(STORE + current);
        open(current);
        setStatus(`${current} is back to the original.`, 'ok');
      }
      return;
    default:
      setStatus(`Unknown command "${name}". Type run to play, or help for the list.`, 'error');
  }
}

const history: string[] = [];
let historyAt = 0;
prompt.addEventListener('submit', (e) => {
  e.preventDefault();
  const v = cmd.value;
  if (v.trim()) { history.push(v); historyAt = history.length; }
  cmd.value = '';
  execute(v);
});
cmd.addEventListener('keydown', (e) => { // ↑ / ↓ walk through previous commands
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  historyAt = Math.max(0, Math.min(history.length, historyAt + (e.key === 'ArrowUp' ? -1 : 1)));
  cmd.value = history[historyAt] ?? '';
});
consoleToggle.addEventListener('click', () => showConsole(consolePanel.hidden));
consoleClose.addEventListener('click', () => showConsole(false));
closeBtn.addEventListener('click', closeStage);
// Esc leaves the browser's fullscreen (the browser handles that key itself); follow it back to the code
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeStage(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeStage(); });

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
  setStatus('Welcome! Edit the code on the left, then type run and press Enter to play fullscreen.', 'ok');
  setStatus('Exit (or Esc) brings you back here. Type help for more commands.', 'info');
  cmd.focus();
}

init().catch((e: unknown) => setStatus(`Could not start the playground: ${String(e)}`, 'error'));
