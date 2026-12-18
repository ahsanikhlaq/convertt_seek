'use client';

import { useEffect, useState } from 'react';
import { AuthFrame } from '../AuthFrame';
import { SignInShowcase } from '../AuthShowcase';

/**
 * /download: one link for every device. It works out what you're on and offers the right thing:
 * Windows → the installer, Mac → the .dmg, Android → Install (or Add to Home screen), iPhone/iPad → Add to Home
 * Screen steps. Every other option stays one tap away. Open to everyone, signed in or not.
 * The installers come from the latest GitHub release (desktop-v*), so new versions need no change here.
 */

const REPO = 'ahsanikhlaq/convertt_seek';
const LATEST = `https://github.com/${REPO}/releases/latest`;
// used until (or if) the release list can't be read
export const FALLBACK = {
  win: `${LATEST}/download/Seek-Setup-0.1.0.exe`,
  mac: `${LATEST}/download/Seek-0.1.0-mac.dmg`,
  version: '0.1.0',
};

/** The newest Windows and Mac installers from the latest release; null when the release list can't be read. */
export function latestInstallers(): Promise<typeof FALLBACK | null> {
  return fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
    .then((r) => (r.ok ? r.json() : null))
    .then((rel: { tag_name?: string; assets?: { name: string; browser_download_url: string }[] } | null) => {
      if (!rel?.assets) return null;
      const version = (rel.tag_name || '').replace(/^desktop-v/, '') || FALLBACK.version;
      // the installer built for this release's version, if it has one (a release can also carry an older file)
      const pick = (ext: RegExp) => {
        const all = rel.assets!.filter((a) => ext.test(a.name));
        return all.find((a) => a.name.includes(version)) ?? all[0];
      };
      const win = pick(/\.exe$/i);
      const mac = pick(/\.dmg$/i);
      return {
        win: win?.browser_download_url ?? FALLBACK.win,
        mac: mac?.browser_download_url ?? FALLBACK.mac,
        version,
      };
    })
    .catch(() => null);
}

export type Device ='windows' | 'mac' | 'iphone' | 'android' | 'other';

export function detect(): Device {
  const ua = navigator.userAgent || '';
  // iPadOS reports itself as a Mac; a touch screen gives it away
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  return 'other';
}

/** A command shown in a box with a Copy button. */
function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="dl-copy">
      <code>{text}</code>
      <button
        type="button"
        className="btn"
        onClick={() => {
          navigator.clipboard?.writeText(text).then(
            () => {
              setDone(true);
              setTimeout(() => setDone(false), 1800);
            },
            () => {},
          );
        }}
      >
        {done ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function DownloadPage() {
  const [dev, setDev] = useState<Device | null>(null);
  const [links, setLinks] = useState(FALLBACK);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [inDesktop, setInDesktop] = useState(false);
  const [standalone, setStandalone] = useState(false);

  useEffect(() => {
    // /download?for=mac (or windows / iphone / android): show that device's steps, e.g. from the landing page's cards
    const asked = new URLSearchParams(location.search).get('for');
    setDev(asked === 'mac' || asked === 'windows' || asked === 'iphone' || asked === 'android' ? asked : detect());
    setInDesktop(!!(window as unknown as { seekDesktop?: unknown }).seekDesktop);
    setStandalone(window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as Prompt);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    // the newest installers (file names carry the version)
    void latestInstallers().then((l) => l && setLinks(l));
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice.catch(() => ({ outcome: '' }));
    if (outcome === 'accepted') setInstalled(true);
    setPrompt(null);
  };

  const web = typeof location !== 'undefined' ? location.origin : '';

  const main = () => {
    if (inDesktop || standalone)
      return (
        <>
          <h1>You’re already using the Seek app</h1>
          <p className="sub">Nothing to install here. Share this page with your team so they can get Seek too.</p>
        </>
      );
    switch (dev) {
      case 'windows':
        return (
          <>
            <h1>Get Seek for Windows</h1>
            <p className="sub">The desktop app, with notifications and a tray icon. Windows 10 and 11.</p>
            <a className="btn pri lg" href={links.win}>
              Download for Windows
            </a>
            <ol className="dl-steps">
              <li>Open the downloaded <b>Seek-Setup</b> file.</li>
              <li>
                If Windows says <b>“Windows protected your PC”</b>, click <b>More info → Run anyway</b> (first time only).
              </li>
              <li>Sign in with your work email or Google.</li>
            </ol>
          </>
        );
      case 'mac':
        return (
          <>
            <h1>Get Seek for Mac</h1>
            <p className="sub">The desktop app for Intel and Apple M1–M4 Macs, with notifications.</p>
            <a className="btn pri lg" href={links.mac}>
              Download for Mac
            </a>
            <ol className="dl-steps">
              <li>
                Open the downloaded file and drag <b>Seek</b> into <b>Applications</b>.
              </li>
              <li>
                In <b>Applications</b>, <b>right-click Seek → Open</b>, then click <b>Open</b>.
              </li>
              <li>
                If macOS says it can’t verify the developer, click <b>Done</b>, then open <b>System Settings → Privacy &amp; Security</b>,
                scroll down and click <b>Open Anyway</b> next to Seek.
              </li>
              <li>Sign in with your work email or Google. After this first time, Seek opens normally.</li>
            </ol>
            <div className="dl-warn" role="note">
              <b>Don’t click “Move to Bin”.</b> macOS shows it the first time because Seek isn’t signed by Apple yet. If you already
              did, delete Seek from the Bin and from the Dock, then install it again.
            </div>
            <details className="dl-help">
              <summary>macOS says “Seek is damaged and can’t be opened”</summary>
              <p>
                Open <b>Terminal</b> (in Applications → Utilities), paste this line, press Return, then open Seek again:
              </p>
              <CopyLine text="xattr -cr /Applications/Seek.app" />
            </details>
          </>
        );
      case 'android':
        return (
          <>
            <h1>Get Seek on Android</h1>
            <p className="sub">Seek installs straight from your browser, with its own icon on your home screen.</p>
            {installed ? (
              <p className="dl-done">Seek is installed. Open it from your home screen.</p>
            ) : prompt ? (
              <button type="button" className="btn pri lg" onClick={install}>
                Install Seek
              </button>
            ) : (
              <ol className="dl-steps">
                <li>
                  In Chrome, tap <b>⋮</b> (top right).
                </li>
                <li>
                  Tap <b>Install app</b> or <b>Add to Home screen</b>.
                </li>
                <li>Open Seek from your home screen and sign in.</li>
              </ol>
            )}
          </>
        );
      case 'iphone':
        return (
          <>
            <h1>Get Seek on iPhone and iPad</h1>
            <p className="sub">Add Seek to your home screen. It opens full-screen, like an app.</p>
            <ol className="dl-steps">
              <li>
                Open this page in <b>Safari</b>.
              </li>
              <li>
                Tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b> → <b>Add</b>.
              </li>
              <li>Open Seek from your home screen and sign in.</li>
            </ol>
          </>
        );
      default:
        return (
          <>
            <h1>Get Seek</h1>
            <p className="sub">Choose your device below, or use Seek in your browser.</p>
          </>
        );
    }
  };

  return (
    <AuthFrame showcase={<SignInShowcase />}>
      {dev === null ? <p className="acct-loading">Loading…</p> : main()}
      <div className="dl-other">
        <p className="dl-lbl">Other devices</p>
        <ul>
          {dev !== 'windows' && (
            <li>
              <a href={links.win}>Windows</a>
              <span>Desktop app</span>
            </li>
          )}
          {dev !== 'mac' && (
            <li>
              <a href={links.mac}>Mac</a>
              <span>Desktop app</span>
            </li>
          )}
          {dev !== 'iphone' && dev !== 'android' && (
            <li>
              <a href={web || '/'}>iPhone and Android</a>
              <span>Open Seek on your phone and add it to your home screen</span>
            </li>
          )}
          <li>
            <a href={web ? web + '/signin' : '/signin'}>Use in your browser</a>
            <span>No install needed</span>
          </li>
        </ul>
        <p className="dl-ver">
          Desktop version {links.version} ·{' '}
          <a href={LATEST} rel="noopener">
            All downloads
          </a>
        </p>
      </div>
    </AuthFrame>
  );
}
