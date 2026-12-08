'use strict';

// Seek desktop: wraps the live Seek web app (like the Slack desktop app).
const { app, BrowserWindow, Menu, Tray, Notification, ipcMain, nativeImage, screen, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const SEEK_URL = (process.env.SEEK_URL || 'https://convertt-seek.vercel.app').replace(/\/+$/, '');
const SEEK_ORIGIN = new URL(SEEK_URL).origin;
const PROTOCOL = 'seek';
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const allowDevTools = !app.isPackaged || process.env.SEEK_DEVTOOLS === '1';
const startHidden = process.argv.includes('--hidden');

// ---------- identity / user agent ----------
if (isWin) app.setAppUserModelId('co.convertt.seek');
// Google blocks sign-in from embedded browsers by user agent: look like plain Chrome.
app.userAgentFallback = app.userAgentFallback
  .replace(/\s+Electron\/\S+/gi, '')
  .replace(/\s+(seek-desktop|Seek)\/\S+/gi, '');

// ---------- settings (window state + flags) ----------
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'seek-desktop.json');
let settings = {};
function loadSettings() {
  try { settings = JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) || {}; } catch { settings = {}; }
}
function saveSettings() {
  try { fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2)); } catch {}
}

function windowState() {
  const s = settings.window || {};
  const out = { width: Math.max(960, s.width || 1280), height: Math.max(600, s.height || 820), maximized: !!s.maximized };
  if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      s.x >= a.x - 50 && s.y >= a.y - 50 && s.x < a.x + a.width - 100 && s.y < a.y + a.height - 100);
    if (visible) Object.assign(out, { x: s.x, y: s.y });
  }
  return out;
}

// ---------- URL rules ----------
// Google and Zoom sign-in / consent pages don't work inside apps (Google blocks them, Zoom errors), and people got
// stuck on them with no way back. They always open in the person's own browser now; the browser hands the result
// back with a seek:// link (Google sign-in, Connect Zoom / Google Calendar).
const AUTH_HOSTS = [];

function parse(url) { try { return new URL(url); } catch { return null; } }
function isSeek(url) { const u = parse(url); return !!u && u.origin === SEEK_ORIGIN; }
/** Pages that may load inside the window: Seek itself and the sign-in / OAuth hosts. */
function allowedInApp(url) {
  const u = parse(url);
  if (!u) return false;
  if (u.origin === SEEK_ORIGIN) return true;
  if (u.protocol !== 'https:') return false;
  const h = u.hostname.toLowerCase();
  if (h.endsWith('.supabase.co')) return u.pathname.startsWith('/auth/'); // storage links (files) open in the browser
  return AUTH_HOSTS.includes(h);
}
function openExternal(url) {
  const u = parse(url);
  if (u && ['http:', 'https:', 'mailto:'].includes(u.protocol)) shell.openExternal(u.toString()).catch(() => {});
}

/** seek://connect?t=..  ->  SEEK_URL/connect?t=.. (also join, and any seek://<path>) */
function deepLinkToUrl(link) {
  const u = parse(link);
  if (!u || u.protocol !== PROTOCOL + ':') return null;
  // seek://auth/callback#access_token=… (or ?code=…): Google sign-in finished in the browser. The app's root page
  // reads the tokens from the address and signs in, exactly as on the web.
  if ((u.host || '').toLowerCase() === 'auth') return SEEK_URL + '/' + (u.search || '') + (u.hash || '');
  const p = ((u.host || '') + (u.pathname || '')).replace(/^\/+/, '').replace(/\/+$/, '');
  if (!/^[\w\-./%]*$/.test(p) || p.includes('..')) return null;
  return SEEK_URL + '/' + p + (u.search || '') + (u.hash || '');
}
function findDeepLink(argv) { return (argv || []).find((a) => typeof a === 'string' && a.toLowerCase().startsWith(PROTOCOL + '://')); }

// ---------- state ----------
let win = null;
let tray = null;
let quitting = false;
let pendingUrl = null;
let lastBadge = 0;
let pageSetsBadge = false; // once the web app calls setBadge, ignore the title fallback
let offlineTarget = null;
let retryTimer = null;

function showWindow() {
  if (!win) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function openDeepLink(link) {
  const url = deepLinkToUrl(link);
  if (!url) return;
  if (win) { win.loadURL(url); showWindow(); } else pendingUrl = url;
}

// ---------- badge ----------
function redDot() {
  // 16x16 red circle, BGRA bitmap -> PNG data URL -> nativeImage
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x + 0.5 - 8, y + 0.5 - 8);
    const a = Math.max(0, Math.min(1, 7 - d)); // anti-aliased edge
    const i = (y * size + x) * 4;
    buf[i] = Math.round(0x3b * a); buf[i + 1] = Math.round(0x3b * a); buf[i + 2] = Math.round(0xe0 * a); buf[i + 3] = Math.round(a * 255); // premultiplied
  }
  const dataUrl = nativeImage.createFromBitmap(buf, { width: size, height: size }).toDataURL();
  return nativeImage.createFromDataURL(dataUrl);
}
let dotImage = null;

function setBadge(n) {
  n = Math.max(0, Math.min(9999, Math.floor(Number(n) || 0)));
  const prev = lastBadge;
  lastBadge = n;
  if (isMac) app.setBadgeCount(n);
  else if (win && isWin) {
    if (n > 0) win.setOverlayIcon(dotImage || (dotImage = redDot()), n + ' unread');
    else win.setOverlayIcon(null, '');
  } else if (process.platform === 'linux') app.setBadgeCount(n);
  if (tray) tray.setToolTip(n > 0 ? `Seek (${n} unread)` : 'Seek');
  if (win && n > prev && !win.isFocused()) win.flashFrame(true);
}

// Google sign-in in the system browser: only Supabase's authorize address (which goes on to Google) is allowed.
ipcMain.on('seek:open-sign-in', (e, url) => {
  if (!win || e.sender !== win.webContents || !isSeek(e.senderFrame ? e.senderFrame.url : e.sender.getURL())) return;
  const u = parse(url);
  if (!u || u.protocol !== 'https:' || !/\.supabase\.co$/i.test(u.hostname) || !u.pathname.startsWith('/auth/v1/authorize')) return;
  shell.openExternal(u.toString()).catch(() => {});
});

// Connect Zoom / Google Calendar in the system browser: only their consent addresses are allowed. The browser comes
// back to SEEK_URL/apps, which hands the result to this app with seek://apps?code=…&state=…
ipcMain.on('seek:open-consent', (e, url) => {
  if (!win || e.sender !== win.webContents || !isSeek(e.senderFrame ? e.senderFrame.url : e.sender.getURL())) return;
  const u = parse(url);
  if (!u || u.protocol !== 'https:') return;
  const zoom = /(^|\.)zoom\.us$/i.test(u.hostname) && u.pathname.startsWith('/oauth/authorize');
  const google = u.hostname.toLowerCase() === 'accounts.google.com' && u.pathname.startsWith('/o/oauth2/');
  if (zoom || google) shell.openExternal(u.toString()).catch(() => {});
});

ipcMain.on('seek:set-badge', (e, n) => {
  if (!win || e.sender !== win.webContents || !isSeek(e.senderFrame ? e.senderFrame.url : e.sender.getURL())) return;
  pageSetsBadge = true;
  setBadge(n);
});

// ---------- window ----------
function createWindow() {
  const st = windowState();
  win = new BrowserWindow({
    title: 'Seek',
    width: st.width, height: st.height, x: st.x, y: st.y,
    minWidth: 960, minHeight: 600,
    show: false,
    backgroundColor: '#f8f3ea',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    // like Slack: no File/Edit/View bar under the title on Windows; shortcuts still work and Alt shows it
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      devTools: allowDevTools,
    },
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => { if (!startHidden || pendingUrl) win.show(); });

  // remember size/position/maximised
  let normalBounds = win.getBounds();
  const track = () => { if (win && !win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) normalBounds = win.getBounds(); };
  win.on('resize', track);
  win.on('move', track);
  const persist = () => { if (!win) return; settings.window = { ...normalBounds, maximized: win.isMaximized() }; saveSettings(); };

  // closing hides to the tray (like Slack); Quit from the tray/menu really quits
  win.on('close', (e) => {
    persist();
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!settings.trayNoticeShown && Notification.isSupported()) {
      settings.trayNoticeShown = true;
      saveSettings();
      new Notification({ title: 'Seek', body: 'Seek is still running in the tray', icon: path.join(__dirname, 'assets', 'icon.png') }).show();
    }
  });
  win.on('closed', () => { win = null; });
  win.on('focus', () => win && win.flashFrame(false));

  const wc = win.webContents;
  // title stays "Seek"; "(N) ..." page titles feed the badge if the web app doesn't call setBadge
  wc.on('page-title-updated', (e, title) => {
    e.preventDefault();
    if (pageSetsBadge) return;
    const m = /^\((\d+)\+?\)/.exec(title || '');
    setBadge(m ? Number(m[1]) : 0);
  });

  // links: Seek + sign-in hosts stay in the app, everything else goes to the default browser
  wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => {
    if (!allowedInApp(url)) { e.preventDefault(); openExternal(url); }
  });
  // server redirects too (e.g. a sign-in address that forwards to Google or Zoom)
  wc.on('will-redirect', (e, url) => {
    if (!allowedInApp(url)) { e.preventDefault(); openExternal(url); }
  });

  // a way back: Alt+Left, the mouse's back button, or Backspace on a page that isn't Seek (e.g. an error page)
  const goBack = () => {
    if (wc.navigationHistory && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (!isSeek(wc.getURL())) wc.loadURL(SEEK_URL);
  };
  win.on('app-command', (_e, cmd) => { if (cmd === 'browser-backward') goBack(); });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const back = (input.alt && input.key === 'ArrowLeft') || input.key === 'BrowserBack' || (input.key === 'Backspace' && !isSeek(wc.getURL()));
    if (back) { e.preventDefault(); goBack(); }
  });

  // offline page + retry
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted */ || !url || url.startsWith('file:')) return;
    offlineTarget = isSeek(url) ? url : SEEK_URL;
    win.loadFile(path.join(__dirname, 'offline.html'), { query: { u: offlineTarget } });
    scheduleRetry();
  });
  wc.on('did-finish-load', () => {
    if (!wc.getURL().startsWith('file:')) { offlineTarget = null; clearTimeout(retryTimer); }
  });

  // right-click: spelling suggestions, edit actions, links
  wc.on('context-menu', (_e, p) => {
    const items = [];
    for (const s of (p.dictionarySuggestions || []).slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    if (p.misspelledWord) items.push({ label: 'Add to dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
    if (p.linkURL && /^(https?|mailto):/i.test(p.linkURL)) items.push({ label: 'Open link in browser', click: () => openExternal(p.linkURL) }, { label: 'Copy link', click: () => require('electron').clipboard.writeText(p.linkURL) }, { type: 'separator' });
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' });
    else if (p.selectionText) items.push({ role: 'copy' });
    while (items.length && items[items.length - 1].type === 'separator') items.pop();
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  win.loadURL(pendingUrl || SEEK_URL);
  pendingUrl = null;
  return win;
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    if (win && offlineTarget && win.webContents.getURL().startsWith('file:')) win.loadURL(offlineTarget);
  }, 15000);
}

// ---------- permissions ----------
const GRANTED = new Set(['notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
function setupPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    callback(GRANTED.has(permission) && isSeek(url));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => GRANTED.has(permission) && requestingOrigin === SEEK_ORIGIN);
}

// ---------- tray ----------
function loginItemOpts() { return isWin ? { args: ['--hidden'] } : {}; }
function buildTrayMenu() {
  const opensAtLogin = app.getLoginItemSettings(loginItemOpts()).openAtLogin;
  return Menu.buildFromTemplate([
    { label: 'Open Seek', click: showWindow },
    { type: 'separator' },
    {
      label: isMac ? 'Open Seek at login' : 'Start Seek when I sign in to Windows',
      type: 'checkbox',
      checked: !!opensAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, ...loginItemOpts() });
        tray.setContextMenu(buildTrayMenu());
      },
    },
    { type: 'separator' },
    { label: 'Quit Seek', click: () => { quitting = true; app.quit(); } },
  ]);
}
function createTray() {
  const base = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
  const img = base.resize({ width: 16, height: 16, quality: 'best' });
  if (!isMac) img.addRepresentation({ scaleFactor: 2, buffer: base.resize({ width: 32, height: 32, quality: 'best' }).toPNG() });
  tray = new Tray(img);
  tray.setToolTip('Seek');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', showWindow);
}

// ---------- menu ----------
function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : [{ label: 'File', submenu: [{ label: 'Quit Seek', accelerator: 'Ctrl+Q', click: () => { quitting = true; app.quit(); } }] }]),
    {
      label: 'Edit',
      submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(allowDevTools ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : []),
      ],
    },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    {
      role: 'help',
      submenu: [{
        label: 'Open Seek in browser',
        click: () => { const cur = win && win.webContents.getURL(); openExternal(cur && isSeek(cur) ? cur : SEEK_URL); },
      }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- app lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // register seek:// (dev runs pass the app path so Windows launches `electron .`)
  if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  else app.setAsDefaultProtocolClient(PROTOCOL);

  const initial = findDeepLink(process.argv);
  if (initial) pendingUrl = deepLinkToUrl(initial);

  app.on('second-instance', (_e, argv) => {
    const link = findDeepLink(argv);
    if (link) openDeepLink(link);
    else showWindow();
  });
  app.on('open-url', (e, link) => { e.preventDefault(); if (app.isReady()) openDeepLink(link); else pendingUrl = deepLinkToUrl(link); });

  app.whenReady().then(() => {
    loadSettings();
    setupPermissions();
    buildMenu();
    createWindow();
    createTray();
    app.on('activate', showWindow);
  });

  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { /* stays in the tray until Quit */ });
}
