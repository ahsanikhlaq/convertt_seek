'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { ROUTES, routeFromPrototype } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { SignInStage } from '../AuthShowcase';
import { Ic } from '../icons';
import { detect, FALLBACK, latestInstallers, type Device } from './DownloadPage';

/* ------------------------------------------------------------------------------------------------------------------
   "/": who sees what.
   - Prototype links (/#client, /#schedule, …) open that screen.
   - Signed in: their home (channels, client space, setup or profile), as before.
   - Signed out: the landing page, except when coming back from Google sign-in (the session is still being made; the
     address carries access_token / code / error) or inside the Seek desktop app or an installed home-screen app
     (they already have Seek): those go to Sign in, as before.
   The store only renders this once it knows the session (a splash shows until then), so signed-in people never see
   the landing page flash.
   ------------------------------------------------------------------------------------------------------------------ */

function authReturn() {
  const re = /(^|[#?&])(access_token|refresh_token|code|error|error_description)=/;
  return re.test(location.hash) || re.test(location.search);
}

function inApp() {
  if ((window as unknown as { seekDesktop?: unknown }).seekDesktop) return true;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function Home() {
  const { s } = useSeek();
  const router = useRouter();
  const done = useRef(false);
  // decided once, before the first paint (this only ever renders in the browser, after the session is known)
  const [landing] = useState(() => s.session === 'out' && !routeFromPrototype(location.hash) && !authReturn() && !inApp());

  useEffect(() => {
    if (done.current) return;
    if (landing && s.session === 'out') return;
    done.current = true;
    const linked = routeFromPrototype(location.hash);
    const home = { in: ROUTES.channels, setup: ROUTES.setup, profile: ROUTES.welcome, out: ROUTES.signin, client: ROUTES.clients }[s.session];
    router.replace(linked && !landing ? ROUTES[linked] : home);
  }, [landing, s.session, router]);

  return landing && s.session === 'out' ? <LandingPage /> : null;
}

/* ------------------------------------------------------------------------------------------------------------------ */

const FEATURES: { icon: Parameters<typeof Ic>[0]['n']; title: string; line: string }[] = [
  { icon: 'hash', title: 'Team channels & DMs', line: 'A channel for every project and direct messages for everything else.' },
  { icon: 'users', title: 'Client channels', line: 'A shared channel for each client. Clients join with just their email.' },
  { icon: 'task', title: 'Approvals & decisions', line: 'Clients sign off in the thread, and Seek logs it automatically.' },
  { icon: 'video', title: 'Meetings', line: 'Google Meet, Zoom or Seek video, with the notes kept next to the conversation.' },
  { icon: 'bot', title: 'AI agents', line: 'Away replies and summaries of what you missed. You choose what they may do.' },
  { icon: 'monitor', title: 'Desktop & mobile', line: 'Apps for Windows and Mac, and Seek on iPhone and Android.' },
];

const CLIENT_STEPS = [
  { title: 'Invite by email or share a link', line: 'Send an invitation from the client channel, or copy a link and share it yourself.' },
  { title: 'They confirm their email', line: 'A short code arrives by email. There is no password to create or remember.' },
  { title: 'They join the channel', line: 'Clients only see the channels you share with them, nothing else in your workspace.' },
];

const STEPS = [
  { title: 'Set up your agency', line: 'Sign up with your work email or Google and name your workspace.' },
  { title: 'Invite your team', line: 'Add teammates by email. Channels, messages and meetings are ready for them.' },
  { title: 'Open a channel for each client', line: 'Create a client channel and invite the people you work with there.' },
];

function go(id: string) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    // scroll without touching the address: a hash would be read as a prototype link
    e.preventDefault();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
}

function Logo() {
  return (
    <Link href="/" className="lp-logo" aria-label="Seek by Convertt, home">
      <i aria-hidden="true">S</i>
      <b>Seek</b>
      <small>by Convertt</small>
    </Link>
  );
}

export function LandingPage() {
  const [dev, setDev] = useState<Device | null>(null);
  const [links, setLinks] = useState(FALLBACK);

  useEffect(() => {
    setDev(detect());
    let alive = true;
    void latestInstallers().then((l) => alive && l && setLinks(l));
    return () => {
      alive = false;
    };
  }, []);

  const phone = dev === 'iphone' || dev === 'android';
  const dlLabel = dev === 'windows' ? 'Download for Windows' : dev === 'mac' ? 'Download for Mac' : phone ? 'Get the app' : 'Download the app';

  const apps: { key: Device; name: string; line: string; href: string; cta: string; external?: boolean; icon: 'monitor' | 'phone' }[] = [
    { key: 'windows', name: 'Windows', line: 'Desktop app for Windows 10 and 11.', href: links.win, cta: 'Download', external: true, icon: 'monitor' },
    { key: 'mac', name: 'Mac', line: 'Desktop app for Intel and Apple silicon Macs.', href: links.mac, cta: 'Download', external: true, icon: 'monitor' },
    { key: 'iphone', name: 'iPhone', line: 'Add Seek to your Home Screen from Safari.', href: ROUTES.download, cta: 'How to install', icon: 'phone' },
    { key: 'android', name: 'Android', line: 'Install Seek from Chrome in a couple of taps.', href: ROUTES.download, cta: 'How to install', icon: 'phone' },
  ];

  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <Logo />
          <nav className="lp-links" aria-label="Sections">
            <a className="lp-nl" href="#features" onClick={go('features')}>
              Features
            </a>
            <a className="lp-nl" href="#for-clients" onClick={go('for-clients')}>
              For clients
            </a>
            <a className="lp-nl" href="#get-the-app" onClick={go('get-the-app')}>
              Download
            </a>
          </nav>
          <div className="lp-nav-end">
            <Link href={ROUTES.signin} className="lp-b ghost sm">
              Sign in
            </Link>
            <Link href={ROUTES.signup} className="lp-b pri sm">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero" aria-labelledby="lp-h1">
          <div className="lp-wrap">
            <div className="lp-hero-copy">
              <p className="lp-eyebrow">For agencies and their clients</p>
              <h1 id="lp-h1">Your team and your clients, in one place.</h1>
              <p className="lp-lead">Team chat, a shared channel for every client, approvals and meetings, in one desktop app built for agencies.</p>
              <div className="lp-ctas">
                <Link href={ROUTES.signup} className="lp-b pri lg">
                  Get started — it’s free
                </Link>
                <Link href={ROUTES.download} className="lp-b sec lg">
                  <Ic n="download" size={16} />
                  {dlLabel}
                </Link>
              </div>
              <p className="lp-alt">
                or <Link href={ROUTES.signin} className="lp-tl">use Seek in your browser</Link>
              </p>
            </div>
          </div>
          <div className="lp-wrap lp-shot-wrap">
            <div className="lp-shot" aria-hidden="true">
              <SignInStage />
            </div>
          </div>
        </section>

        <section id="features" className="lp-sec" aria-labelledby="lp-feat">
          <div className="lp-wrap">
            <div className="lp-head">
              <h2 id="lp-feat">Everything client work needs, in one app</h2>
              <p>Talk with your team, work with clients and keep a record of what was agreed, without switching between email, chat and video tools.</p>
            </div>
            <ul className="lp-grid">
              {FEATURES.map((f) => (
                <li key={f.title}>
                  <span className="lp-ic">
                    <Ic n={f.icon} size={18} />
                  </span>
                  <h3>{f.title}</h3>
                  <p>{f.line}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="for-clients" className="lp-sec lp-alt-bg" aria-labelledby="lp-cl">
          <div className="lp-wrap lp-split">
            <div>
              <div className="lp-head left">
                <p className="lp-eyebrow">For clients</p>
                <h2 id="lp-cl">Bring clients in without another login</h2>
                <p>Each client gets a shared channel with your team. They join with their email address and see only what you share with them.</p>
              </div>
              <ol className="lp-steps-v">
                {CLIENT_STEPS.map((c, i) => (
                  <li key={c.title}>
                    <span className="lp-num">{i + 1}</span>
                    <span>
                      <b>{c.title}</b>
                      <span>{c.line}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <InviteFlow />
          </div>
        </section>

        <section className="lp-sec" aria-labelledby="lp-how">
          <div className="lp-wrap">
            <div className="lp-head">
              <h2 id="lp-how">How it works</h2>
              <p>Most agencies are set up in a few minutes.</p>
            </div>
            <ol className="lp-how">
              {STEPS.map((st, i) => (
                <li key={st.title}>
                  <span className="lp-num">{i + 1}</span>
                  <h3>{st.title}</h3>
                  <p>{st.line}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="get-the-app" className="lp-sec lp-alt-bg" aria-labelledby="lp-dl">
          <div className="lp-wrap">
            <div className="lp-head">
              <h2 id="lp-dl">Get Seek on every device</h2>
              <p>The desktop app keeps Seek one click away, with notifications. On phones, Seek installs from your browser.</p>
            </div>
            <ul className="lp-apps">
              {apps.map((a) => (
                <li key={a.key} className={dev === a.key ? 'mine' : undefined}>
                  <span className="lp-ic">
                    <Ic n={a.icon} size={18} />
                  </span>
                  <h3>
                    {a.name}
                    {dev === a.key && <em>This device</em>}
                  </h3>
                  <p>{a.line}</p>
                  {a.external ? (
                    <a href={a.href} className="lp-b sec sm">
                      <Ic n="download" size={14} />
                      {a.cta}
                    </a>
                  ) : (
                    <Link href={a.href} className="lp-b sec sm">
                      {a.cta}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            <p className="lp-under">
              No install needed: <Link href={ROUTES.signin} className="lp-tl">use Seek in your browser</Link>. Install help for every device is on the{' '}
              <Link href={ROUTES.download} className="lp-tl">download page</Link>.
            </p>
          </div>
        </section>

        <section className="lp-sec" aria-labelledby="lp-cta">
          <div className="lp-wrap">
            <div className="lp-band">
              <h2 id="lp-cta">Bring your team and clients together</h2>
              <p>Set up your agency workspace and open your first client channel today.</p>
              <div className="lp-ctas">
                <Link href={ROUTES.signup} className="lp-b pri lg">
                  Get started
                </Link>
                <Link href={ROUTES.signin} className="lp-b sec lg">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <Logo />
          <nav aria-label="Footer">
            <Link href={ROUTES.terms} className="lp-nl">Terms</Link>
            <Link href={ROUTES.privacy} className="lp-nl">Privacy</Link>
            <Link href={ROUTES.download} className="lp-nl">Download</Link>
            <Link href={ROUTES.signin} className="lp-nl">Sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** The client's side of an invitation, in three small cards: the invite, the email code, the channel. */
function InviteFlow() {
  return (
    <div className="lp-flow" aria-hidden="true">
      <div className="lp-card">
        <div className="lp-card-hd">
          <span className="lp-av" style={{ background: '#7a4a78' }}>
            SK
          </span>
          <span>
            <b>Sara Kim invited you</b>
            <small>Northwind Studio · #acme-website</small>
          </span>
        </div>
        <div className="lp-card-ft">
          <small>Shared channel</small>
          <span className="lp-chip pri">Accept</span>
        </div>
      </div>
      <div className="lp-card">
        <b>Confirm your email</b>
        <small>We sent a code to daniel@acme.co</small>
        <span className="lp-code">
          <i>4</i>
          <i>8</i>
          <i>1</i>
          <i>9</i>
          <i>2</i>
          <i className="cur" />
        </span>
      </div>
      <div className="lp-card">
        <div className="lp-card-hd">
          <span className="lp-tick">
            <Ic n="check" size={14} />
          </span>
          <span>
            <b>You’re in #acme-website</b>
            <small>Files, feedback and approvals with Northwind</small>
          </span>
        </div>
      </div>
    </div>
  );
}
