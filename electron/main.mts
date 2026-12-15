// Electron entry point: wraps the HTML5 game in a hardened native window for macOS and Windows.
//
// Security model (https://www.electronjs.org/docs/latest/tutorial/security):
//  - the renderer is sandboxed, context-isolated, has no Node.js and no preload script (it needs none)
//  - game files are served from a private `app://game/` origin instead of file:// and only from src/
//  - strict Content-Security-Policy (also set as a <meta> tag in index.html)
//  - no navigation, no new windows, no <webview>, every permission request is denied except fullscreen
//  - DevTools only in development builds; hardening fuses are flipped at package time (package.json)
import { app, BrowserWindow, Menu, protocol, session, type WebContents } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEME = 'app';
const HOST = 'game';
const ORIGIN = `${SCHEME}://${HOST}`;
const ROOT = path.resolve(import.meta.dirname, '..', '..', 'src');

const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "media-src 'self'",
  "connect-src 'none'", "font-src 'none'", "object-src 'none'", "frame-src 'none'", "worker-src 'none'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

app.enableSandbox();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } },
]);

/** Map an app:// URL to a file inside ROOT; null if it is not one of our files (path traversal etc.). */
function resolveRequest(rawUrl: string): string | null {
  let url: URL;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== `${SCHEME}:` || url.host !== HOST) return null;
  let rel: string;
  try { rel = decodeURIComponent(url.pathname); } catch { return null; }
  if (rel.includes('\0')) return null;
  const file = path.resolve(ROOT, `.${path.posix.normalize(rel === '/' ? '/index.html' : rel)}`);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  if (!(path.extname(file).toLowerCase() in MIME)) return null;
  return file;
}

function registerAppProtocol(): void {
  protocol.handle(SCHEME, async (request) => {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    const file = resolveRequest(request.url);
    if (!file) return new Response(null, { status: 404 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: {
          'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
          'Content-Security-Policy': CSP,
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function lockDownSession(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen'));
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen');
  ses.setDevicePermissionHandler(() => false);
  // The game never talks to the network.
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] }, (_d, cb) => cb({ cancel: true }));
}

function lockDownContents(contents: WebContents): void {
  contents.on('will-navigate', (e, url) => { if (!url.startsWith(`${ORIGIN}/`)) e.preventDefault(); });
  contents.on('will-redirect', (e) => e.preventDefault());
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1152,
    height: 648,
    minWidth: 384,
    minHeight: 216,
    useContentSize: true,
    fullscreen: true, // start in fullscreen; F / F11 / Alt+Enter switch to a window and back
    backgroundColor: '#000000',
    title: 'Open Code Football',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: false, // keep the music sequencer on time when the window loses focus
    },
  });
  win.once('ready-to-show', () => win.show());

  // F, F11 and Alt+Enter toggle the window's fullscreen.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const plainF = input.code === 'KeyF' && !input.alt && !input.control && !input.meta;
    if (plainF || input.code === 'F11' || (input.key === 'Enter' && input.alt)) {
      if (!input.isAutoRepeat) win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });

  void win.loadURL(`${ORIGIN}/index.html`);
}

app.on('web-contents-created', (_e, contents) => lockDownContents(contents));

// One copy of the game at a time.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  void app.whenReady().then(() => {
    registerAppProtocol();
    lockDownSession();
    // macOS keeps the standard app menu (Cmd+Q, Cmd+H...). Windows/Linux get no menu bar.
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
