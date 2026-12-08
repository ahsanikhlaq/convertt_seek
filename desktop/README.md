# Seek desktop

Electron wrapper around the live Seek web app (https://convertt-seek.vercel.app), like the Slack desktop app.
Plain CommonJS (`main.js`, `preload.js`), no bundler. The web app ignores this folder (tsconfig `exclude`, `.vercelignore`).

## Run

```sh
cd desktop
npm install
npm start                                   # loads https://convertt-seek.vercel.app
SEEK_URL=http://localhost:3000 npm start    # point at another deployment / local server
SEEK_DEVTOOLS=1 ...                         # allow DevTools in a packaged build
```

## Build installers

```sh
npm run dist:win   # Windows: dist/Seek-Setup-<version>.exe (unpacked app: dist/win-unpacked/Seek.exe)
npm run dist:mac   # macOS (must run on a Mac): dist/Seek-<version>.dmg
```

CI: `.github/workflows/desktop.yml` builds both on `workflow_dispatch` or a `desktop-v*` tag and uploads the
installers as workflow artifacts (nothing is published to GitHub Releases yet).

## Features

Remembers window size/position, single instance, tray (close hides to tray, start at sign-in), unread badge
(`window.seekDesktop.setBadge(n)` from the web app, or `(N) ...` page titles), `seek://` deep links
(`seek://connect?t=...`, `seek://join?c=...`, `seek://<path>` open `SEEK_URL/<path>`), offline page with retry,
external links in the default browser, notification / mic / camera permissions for the Seek origin only.

## Google sign-in

The app strips `Electron/x` and `seek-desktop/x` from the user agent so Google treats it as Chrome. If Google
still refuses ("This browser or app may not be secure"), the fallback is to open Google sign-in in the system
browser and return to the app through a `seek://` deep link (future work).

## Code signing

Builds are unsigned for now:

- Windows shows a SmartScreen "unknown publisher" warning (More info > Run anyway).
- macOS Gatekeeper blocks the app until it is signed and notarised (right-click > Open to bypass locally).

electron-builder signs automatically once these are set (locally or as CI secrets):

- Windows: `CSC_LINK` (path/base64 of the .pfx) and `CSC_KEY_PASSWORD`
- macOS: `CSC_LINK` / `CSC_KEY_PASSWORD` (Developer ID cert) plus `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` for notarisation

## Next phase

Auto-update via `electron-updater` using the GitHub publish config already in `package.json`
(owner `ahsanikhlaq`, repo `convertt_seek`); requires signed builds and publishing releases.
