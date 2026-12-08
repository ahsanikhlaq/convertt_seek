'use strict';

// Runs sandboxed with contextIsolation: only this small API reaches the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('seekDesktop', {
  isDesktop: true,
  platform: process.platform,
  /** Sets the taskbar overlay dot (Windows) / dock badge (macOS); 0 clears it. */
  setBadge(n) {
    const v = Number(n);
    ipcRenderer.send('seek:set-badge', Number.isFinite(v) ? v : 0);
  },
  /** Opens a sign-in page (Google via Supabase) in the person's own browser; Google blocks sign-in inside apps.
   *  The browser comes back with a seek://auth/callback link, which signs the app in. */
  openSignIn(url) {
    ipcRenderer.send('seek:open-sign-in', String(url || ''));
  },
  /** Opens Zoom's or Google's consent page (Connect Zoom / Google Calendar) in the person's own browser. */
  openConsent(url) {
    ipcRenderer.send('seek:open-consent', String(url || ''));
  },
});
