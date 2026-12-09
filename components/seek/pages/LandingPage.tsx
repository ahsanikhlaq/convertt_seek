'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { ROUTES, routeFromPrototype } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { SignInStage } from '../AuthShowcase';
import { BrandLogo } from '../BrandMark';
import { Ic, type IconKey } from '../icons';
import { OrgMark } from '../ui';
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

/* ------------------------------------------------------------------------------------------------------------------
   The landing page. Everything on it is HTML/CSS/SVG (no images): bold type, flat colour shapes from the logo's
   palette (aubergine, Seek purple, coral, pink and soft tints) and small HTML pictures of the product. Sample people
   and companies are made up; there are no testimonials, logos, stats or ratings. Styles: app/seek-landing.css (lp-).
   ------------------------------------------------------------------------------------------------------------------ */

const AGENCY = '#4b154a';

type Tone = 'v' | 'b' | 'g' | 'o' | 'r' | 't' | 's';

/** A round initials avatar for the pictures (made-up people). */
function Face({ t, tone = 'v', size = 24, on }: { t: string; tone?: Tone; size?: number; on?: boolean }) {
  return (
    <i className={'auth-face ' + tone} style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {t}
      {on && <em className="auth-on" />}
    </i>
  );
}

/** The agency's mark with the client's tucked in its corner: a shared client channel. */
function Pair({ a, c, size = 16 }: { a: string; c: string; size?: number }) {
  return (
    <span className="auth-pair" style={{ '--s': size + 'px' } as CSSProperties}>
      <b style={{ background: AGENCY }}>{a}</b>
      <b className="c">{c}</b>
    </span>
  );
}

/** Scroll to a section without touching the address: a hash would be read as a prototype link. */
function go(id: string, after?: () => void) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    after?.();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
}

const d = (ms: number) => ({ '--d': ms + 'ms' }) as CSSProperties;

/** Flat colour shapes behind a picture (decorative). Colours come from CSS so dark mode can soften them. */
function Shapes({ kind }: { kind: 'hero' | 'p1' | 'p2' | 'p3' | 'cta-a' | 'cta-b' }) {
  const common = { className: 'lp-shapes ' + kind, 'aria-hidden': true, focusable: false } as const;
  switch (kind) {
    case 'hero':
      return (
        <svg {...common} viewBox="0 0 640 560" preserveAspectRatio="xMidYMid slice">
          <rect className="f-lilac" x="56" y="36" width="560" height="470" rx="56" />
          <circle className="f-coral" cx="560" cy="92" r="112" />
          <rect className="f-pink" x="0" y="330" width="230" height="230" rx="56" />
          <path className="f-purple" d="M640 380a150 150 0 0 0-150 150v30h150Z" />
          <circle className="f-deep" cx="96" cy="70" r="26" />
          <rect className="f-blush" x="380" y="0" width="120" height="44" rx="22" />
        </svg>
      );
    case 'p1':
      return (
        <svg {...common} viewBox="0 0 600 480" preserveAspectRatio="xMidYMid slice">
          <circle className="f-coral" cx="580" cy="40" r="110" />
          <rect className="f-purple" x="-40" y="370" width="220" height="160" rx="40" />
          <circle className="f-pink" cx="70" cy="64" r="24" />
        </svg>
      );
    case 'p2':
      return (
        <svg {...common} viewBox="0 0 600 480" preserveAspectRatio="xMidYMid slice">
          <circle className="f-pink" cx="590" cy="470" r="140" />
          <path className="f-deep" d="M0 0h150A150 150 0 0 1 0 150Z" />
          <rect className="f-coral" x="440" y="44" width="120" height="40" rx="20" />
        </svg>
      );
    case 'p3':
      return (
        <svg {...common} viewBox="0 0 600 480" preserveAspectRatio="xMidYMid slice">
          <circle className="f-purple" cx="20" cy="30" r="120" />
          <rect className="f-coral" x="430" y="350" width="200" height="160" rx="44" />
          <circle className="f-pink" cx="540" cy="70" r="28" />
        </svg>
      );
    case 'cta-a':
      return (
        <svg {...common} viewBox="0 0 240 240">
          <circle className="f-coral" cx="40" cy="40" r="110" />
          <circle className="f-pink" cx="190" cy="40" r="26" />
        </svg>
      );
    case 'cta-b':
      return (
        <svg {...common} viewBox="0 0 240 240">
          <rect className="f-purple" x="60" y="80" width="220" height="220" rx="56" />
          <circle className="f-coral" cx="50" cy="200" r="22" />
        </svg>
      );
  }
}

const VALUES: { icon: IconKey; tone: string; title: string; line: string }[] = [
  { icon: 'hash', tone: 'coral', title: 'One channel per client', line: 'Each client gets a shared channel next to your team’s own, and sees nothing else.' },
  { icon: 'task', tone: 'pink', title: 'Approvals in the thread', line: 'Clients sign off where the work was shared, and every decision stays on record.' },
  { icon: 'video', tone: 'lilac', title: 'Meetings with notes', line: 'Join calls from the channel and keep what was decided right beside the work.' },
];

const GRID: { icon: IconKey; tone: string; title: string; line: string }[] = [
  { icon: 'hash', tone: 'purple', title: 'Team channels & DMs', line: 'A channel for every project, and direct messages for everything else.' },
  { icon: 'link', tone: 'coral', title: 'Share links', line: 'Invite people with a link instead of typing out emails.' },
  { icon: 'huddle', tone: 'pink', title: 'Huddles', line: 'Jump on a quick audio call without scheduling one.' },
  { icon: 'search', tone: 'deep', title: 'Search', line: 'Find any message, file or decision across your channels.' },
  { icon: 'bell', tone: 'lilac', title: 'Notifications on every device', line: 'On the desktop, in the browser and on your phone.' },
  { icon: 'system', tone: 'blush', title: 'Light & dark', line: 'Seek follows your system, or pick the look you prefer.' },
];

export function LandingPage() {
  const [dev, setDev] = useState<Device | null>(null);
  const [links, setLinks] = useState(FALLBACK);
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDev(detect());
    let alive = true;
    void latestInstallers().then((l) => alive && l && setLinks(l));
    return () => {
      alive = false;
    };
  }, []);

  // the nav gets a hairline once the page has scrolled (the page scrolls inside .lp)
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const on = () => setScrolled(el.scrollTop > 8 || window.scrollY > 8);
    on();
    el.addEventListener('scroll', on, { passive: true });
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      el.removeEventListener('scroll', on);
      window.removeEventListener('scroll', on);
    };
  }, []);

  // sections fade and rise in as they come into view (CSS transitions; nothing moves with reduced motion)
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.add('lp-anim');
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }),
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 },
    );
    el.querySelectorAll('[data-reveal]').forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    const wide = () => window.innerWidth >= 820 && setMenu(false);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', wide);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', wide);
    };
  }, [menu]);

  const phone = dev === 'iphone' || dev === 'android';
  const dlLabel = dev === 'windows' ? 'Download for Windows' : dev === 'mac' ? 'Download for Mac' : phone ? 'Get the app' : 'Download the app';
  const close = () => setMenu(false);

  const apps: { key: Device; name: string; line: string; href: string; cta: string; external?: boolean; icon: IconKey; tone: string }[] = [
    { key: 'windows', name: 'Windows', line: 'Desktop app for Windows 10 and 11.', href: links.win, cta: 'Download', external: true, icon: 'monitor', tone: 'purple' },
    { key: 'mac', name: 'Mac', line: 'For Intel and Apple silicon Macs.', href: '/download?for=mac', cta: 'Download', external: false, icon: 'monitor', tone: 'deep' },
    { key: 'iphone', name: 'iPhone', line: 'Add Seek to your Home Screen from Safari.', href: ROUTES.download, cta: 'How to install', icon: 'phone', tone: 'coral' },
    { key: 'android', name: 'Android', line: 'Install Seek from Chrome in a couple of taps.', href: ROUTES.download, cta: 'How to install', icon: 'phone', tone: 'pink' },
  ];

  return (
    <div className={'lp' + (scrolled ? ' lp-scrolled' : '') + (menu ? ' lp-menu-open' : '')} ref={root}>
      {/* 1. nav */}
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <Link href="/" className="lp-logo" aria-label="Seek by Convertt, home">
            <BrandLogo size={28} />
          </Link>
          <nav className="lp-links" aria-label="Sections">
            <a href="#features" onClick={go('features')}>
              Product
            </a>
            <a href="#for-clients" onClick={go('for-clients')}>
              For clients
            </a>
            <a href="#get-the-app" onClick={go('get-the-app')}>
              Download
            </a>
          </nav>
          <div className="lp-nav-end">
            <Link href={ROUTES.signin} className="lp-signin lp-hide-s">
              Sign in
            </Link>
            <Link href={ROUTES.download} className="lp-b out sm lp-hide-m">
              Download
            </Link>
            <Link href={ROUTES.signup} className="lp-b pri sm">
              Get started
            </Link>
            <button type="button" className="lp-menu-b" aria-expanded={menu} aria-controls="lp-sheet" aria-label={menu ? 'Close menu' : 'Open menu'} onClick={() => setMenu((m) => !m)}>
              <Ic n={menu ? 'close' : 'menu'} size={20} />
            </button>
          </div>
        </div>
        {menu && (
          <div className="lp-sheet" id="lp-sheet">
            <nav className="lp-wrap" aria-label="Menu">
              <a href="#features" onClick={go('features', close)}>
                Product
              </a>
              <a href="#for-clients" onClick={go('for-clients', close)}>
                For clients
              </a>
              <a href="#get-the-app" onClick={go('get-the-app', close)}>
                Download
              </a>
              <div className="lp-sheet-ctas">
                <Link href={ROUTES.signup} className="lp-b pri">
                  Get started — it’s free
                </Link>
                <Link href={ROUTES.signin} className="lp-b out">
                  Sign in
                </Link>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* 2. hero */}
        <section className="lp-hero" aria-labelledby="lp-h1">
          <div className="lp-wrap lp-hero-in">
            <div className="lp-hero-copy">
              <h1 id="lp-h1" data-reveal="">
                Where your agency and clients work together
              </h1>
              <p className="lp-lead" data-reveal="" style={d(80)}>
                Team chat, a shared channel for every client, approvals and meetings, all in one app built for agencies.
              </p>
              <div className="lp-ctas" data-reveal="" style={d(140)}>
                <Link href={ROUTES.signup} className="lp-b pri">
                  Get started — it’s free
                </Link>
                <Link href={ROUTES.download} className="lp-b out">
                  <Ic n="download" size={17} />
                  {dlLabel}
                </Link>
              </div>
              <p className="lp-alt" data-reveal="" style={d(200)}>
                <Link href={ROUTES.signin}>
                  or use Seek in your browser <Ic n="chevron" size={14} />
                </Link>
              </p>
              <p className="lp-fine" data-reveal="" style={d(240)}>
                Free to start · Windows, Mac, iPhone and Android
              </p>
            </div>
            <div className="lp-art" aria-hidden="true" data-reveal="" style={d(160)}>
              <Shapes kind="hero" />
              <div className="lp-art-win">
                <SignInStage />
              </div>
              <div className="lp-fc lp-fc-appr">
                <span className="ok">
                  <Ic n="check" size={14} />
                </span>
                <span className="tx">
                  <b>Homepage v3</b>
                  <small>Approved by client</small>
                </span>
              </div>
              <div className="lp-fc lp-fc-msg">
                <p className="h">
                  <OrgMark name="Acme" size={22} color="#b4581f" />
                  <b>Daniel · Acme Co.</b>
                </p>
                <p className="t">Love the new hero. Approved, ship it Monday!</p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. built for agencies */}
        <section className="lp-band" aria-labelledby="lp-why">
          <div className="lp-wrap">
            <h2 id="lp-why" data-reveal="">
              Built for agencies that work closely with clients
            </h2>
            <ul className="lp-why">
              {VALUES.map((v, i) => (
                <li key={v.title} data-reveal="" style={d(i * 90)}>
                  <span className={'lp-tile ' + v.tone}>
                    <Ic n={v.icon} size={22} />
                  </span>
                  <h3>{v.title}</h3>
                  <p>{v.line}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 4. feature deep-dives */}
        <section id="features" className="lp-sec" aria-label="Product">
          <div className="lp-wrap lp-rows">
            <article className="lp-row" aria-labelledby="lp-f1">
              <div className="lp-row-copy" data-reveal="">
                <p className="lp-eyebrow">Client channels</p>
                <h2 id="lp-f1">A shared channel for every client</h2>
                <p className="lp-sub">Work with each client in their own channel, right beside your team’s. Invite them by email or link; they see only what you share.</p>
                <a href="#for-clients" className="lp-more" onClick={go('for-clients')}>
                  See how clients join <Ic n="chevron" size={15} />
                </a>
              </div>
              <div className="lp-panel lilac" data-reveal="" style={d(100)}>
                <Shapes kind="p1" />
                <ChannelMock />
              </div>
            </article>

            <article className="lp-row flip" aria-labelledby="lp-f2">
              <div className="lp-row-copy" data-reveal="">
                <p className="lp-eyebrow">Approvals & decisions</p>
                <h2 id="lp-f2">Sign-off happens in the thread</h2>
                <p className="lp-sub">Clients approve work where it was shared, and every decision lands in one list you can point back to: who agreed, and when.</p>
              </div>
              <div className="lp-panel blush" data-reveal="" style={d(100)}>
                <Shapes kind="p2" />
                <ApprovalMock />
              </div>
            </article>

            <article className="lp-row" aria-labelledby="lp-f3">
              <div className="lp-row-copy" data-reveal="">
                <p className="lp-eyebrow">Meetings & AI</p>
                <h2 id="lp-f3">Meetings, and what came out of them</h2>
                <p className="lp-sub">Join Google Meet, Zoom or Seek video from the channel, then let AI catch you up on what was decided. You choose what AI may do.</p>
              </div>
              <div className="lp-panel pink" data-reveal="" style={d(100)}>
                <Shapes kind="p3" />
                <MeetingMock />
              </div>
            </article>
          </div>
        </section>

        {/* 5. for clients */}
        <section id="for-clients" className="lp-sec lp-soft" aria-labelledby="lp-cl">
          <div className="lp-wrap">
            <div className="lp-head" data-reveal="">
              <p className="lp-eyebrow">For clients</p>
              <h2 id="lp-cl">Bring clients in without another password</h2>
              <p className="lp-sub">They confirm their email with a code and land in the channel you shared, and nowhere else in your workspace.</p>
            </div>
            <ClientSteps />
          </div>
        </section>

        {/* 6. everything else */}
        <section className="lp-sec" aria-labelledby="lp-more">
          <div className="lp-wrap">
            <div className="lp-head" data-reveal="">
              <p className="lp-eyebrow">And the rest</p>
              <h2 id="lp-more">Everything your team uses every day</h2>
            </div>
            <ul className="lp-grid">
              {GRID.map((g, i) => (
                <li key={g.title} data-reveal="" style={d((i % 3) * 80)}>
                  <span className={'lp-tile ' + g.tone}>
                    <Ic n={g.icon} size={22} />
                  </span>
                  <h3>{g.title}</h3>
                  <p>{g.line}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 7. download */}
        <section id="get-the-app" className="lp-sec lp-warm" aria-labelledby="lp-dl">
          <div className="lp-wrap">
            <div className="lp-head" data-reveal="">
              <p className="lp-eyebrow">Download</p>
              <h2 id="lp-dl">Seek is everywhere you work</h2>
              <p className="lp-sub">Desktop apps for Windows and Mac keep Seek one click away, with notifications. On phones, Seek installs from your browser.</p>
            </div>
            <ul className="lp-apps">
              {apps.map((a, i) => (
                <li key={a.key} className={dev === a.key ? 'mine' : undefined} data-reveal="" style={d(i * 70)}>
                  <span className={'lp-tile ' + a.tone}>
                    <Ic n={a.icon} size={22} />
                  </span>
                  <h3>
                    {a.name}
                    {dev === a.key && <em>This device</em>}
                  </h3>
                  <p>{a.line}</p>
                  {a.external ? (
                    <a href={a.href} className={'lp-b sm ' + (dev === a.key ? 'pri' : 'out')}>
                      <Ic n="download" size={15} />
                      {a.cta}
                    </a>
                  ) : (
                    <Link href={a.href} className={'lp-b sm ' + (dev === a.key ? 'pri' : 'out')}>
                      {a.cta}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            <p className="lp-dl-under">
              <span>
                <Ic n="globe" size={16} /> No install needed:
              </span>
              <Link href={ROUTES.signin}>
                Use Seek in your browser <Ic n="chevron" size={14} />
              </Link>
              <span className="v">Desktop v{links.version}</span>
            </p>
          </div>
        </section>

        {/* 8. final call to action */}
        <section className="lp-cta" aria-labelledby="lp-cta">
          <Shapes kind="cta-a" />
          <Shapes kind="cta-b" />
          <div className="lp-wrap" data-reveal="">
            <h2 id="lp-cta">Bring your team and clients together</h2>
            <p>Set up your agency workspace and open your first client channel today.</p>
            <div className="lp-ctas">
              <Link href={ROUTES.signup} className="lp-b inv">
                Get started — it’s free
              </Link>
              <Link href={ROUTES.signin} className="lp-b line">
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* 9. footer */}
      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div className="lp-foot-brand">
            <Link href="/" className="lp-logo" aria-label="Seek by Convertt, home">
              <BrandLogo size={28} by />
            </Link>
            <p>Team chat and client channels, built for agencies.</p>
          </div>
          <nav className="lp-foot-cols" aria-label="Footer">
            <div>
              <h3>Product</h3>
              <a href="#features" onClick={go('features')}>
                Features
              </a>
              <Link href={ROUTES.download}>Download</Link>
              <Link href={ROUTES.signin}>Sign in</Link>
            </div>
            <div>
              <h3>Company</h3>
              <Link href={ROUTES.terms}>Terms</Link>
              <Link href={ROUTES.privacy}>Privacy</Link>
            </div>
          </nav>
        </div>
        <div className="lp-wrap lp-foot-end">
          <small>© {new Date().getFullYear()} Seek by Convertt</small>
        </div>
      </footer>
    </div>
  );
}

/* ---------------------------------------------- feature mocks -------------------------------------------------- */

function Msg({ face, name, tag, time, children }: { face: ReactNode; name: string; tag?: string; time: string; children: ReactNode }) {
  return (
    <div className="lp-m">
      {face}
      <div>
        <p className="h">
          <b>{name}</b>
          {tag && <span className="tag">{tag}</span>}
          <small>{time}</small>
        </p>
        <div className="t">{children}</div>
      </div>
    </div>
  );
}

function ChannelMock() {
  return (
    <div className="lp-ui lp-chan" aria-hidden="true">
      <header className="lp-ui-hd">
        <Pair a="N" c="A" size={20} />
        <b>acme-website</b>
        <span className="lp-shared">
          <Ic n="users" size={12} />
          Shared with Acme Co.
        </span>
      </header>
      <div className="lp-ui-body">
        <Msg face={<Face t="SK" size={32} />} name="Sara Kim" time="10:12 AM">
          Morning! Final homepage copy is below. Comments welcome right here.
          <span className="lp-file">
            <span className="ic">
              <Ic n="summary" size={14} />
            </span>
            <span>
              <b>Homepage copy</b>
              <small>Document · v3</small>
            </span>
          </span>
        </Msg>
        <Msg face={<Face t="DR" tone="o" size={32} />} name="Daniel Reyes" tag="Acme Co." time="10:40 AM">
          Read it on the train. Two small notes on the hero, otherwise it’s great.
          <span className="lp-reacts">
            <span className="on">
              <Ic n="check" size={11} /> 2
            </span>
            <span>
              <Ic n="react" size={12} />
            </span>
          </span>
        </Msg>
      </div>
      <div className="lp-ui-comp">
        Message #acme-website
        <i>
          <Ic n="send" size={12} />
        </i>
      </div>
    </div>
  );
}

function ApprovalMock() {
  return (
    <div className="lp-stack" aria-hidden="true">
      <div className="lp-ui lp-appr">
        <div className="hd">
          <span className="ic">
            <Ic n="monitor" size={16} />
          </span>
          <span className="tx">
            <b>Homepage v3</b>
            <small>Design review · 6 screens</small>
          </span>
          <span className="lp-ok">
            <Ic n="check" size={12} /> Approved by client
          </span>
        </div>
        <div className="lp-thumbs">
          <i />
          <i />
          <i />
        </div>
        <div className="ft">
          <Face t="DR" tone="o" size={22} />
          <span>
            <b>Daniel Reyes</b> · Acme Co. approved · Tue 2:14 PM
          </span>
        </div>
      </div>
      <div className="lp-ui lp-dec">
        <header>
          <Ic n="decision" size={14} />
          <b>Decisions</b>
          <small>#acme-website</small>
        </header>
        <ul>
          <li>
            <i className="ok" />
            <span>
              Homepage v3 approved
              <small>Daniel Reyes · Tue</small>
            </span>
          </li>
          <li>
            <i />
            <span>
              Launch moved to the week of May 6<small>Sara Kim · Mon</small>
            </span>
          </li>
          <li>
            <i />
            <span>
              Hero uses the darker palette<small>Daniel Reyes · Fri</small>
            </span>
          </li>
        </ul>
      </div>
    </div>
  );
}

function MeetingMock() {
  return (
    <div className="lp-stack" aria-hidden="true">
      <div className="lp-ui lp-meet">
        <div className="hd">
          <span className="ic">
            <Ic n="video" size={16} />
          </span>
          <span className="tx">
            <b>Acme weekly review</b>
            <small>Today · 3:00–3:30 PM · Google Meet</small>
          </span>
        </div>
        <div className="ft">
          <span className="faces">
            <Face t="SK" size={24} />
            <Face t="DR" tone="o" size={24} />
            <Face t="PN" tone="t" size={24} />
          </span>
          <small>Starts in 10 min</small>
          <span className="lp-mini pri">Join</span>
        </div>
      </div>
      <div className="lp-ui lp-ai">
        <div className="hd">
          <span className="ic">
            <Ic n="ai" size={14} />
          </span>
          <span className="tx">
            <b>Catch up on #acme-website</b>
            <small>2 decisions this week · 1 open question</small>
          </span>
        </div>
        <ul>
          <li>
            <Ic n="decision" size={12} /> Homepage v3 approved
          </li>
          <li>
            <Ic n="decision" size={12} /> Launch moved to the week of May 6
          </li>
          <li className="q">
            <Ic n="help" size={12} /> Who signs off the pricing page?
          </li>
        </ul>
      </div>
    </div>
  );
}

/* ---------------------------------------------- for clients --------------------------------------------------- */

function ClientSteps() {
  return (
    <ol className="lp-steps">
      <li data-reveal="">
        <span className="lp-num coral">1</span>
        <h3>Invite by email or link</h3>
        <p>Send an invitation from the client channel, or share a link yourself.</p>
        <div className="lp-step-card" aria-hidden="true">
          <p className="from">
            <Face t="SK" size={20} />
            <span>
              <b>Sara Kim</b> via Seek
            </span>
          </p>
          <b className="subj">Join #acme-website with Northwind Studio</b>
          <span className="lp-mini pri">Accept invitation</span>
        </div>
      </li>
      <li data-reveal="" style={d(100)}>
        <span className="lp-num pink">2</span>
        <h3>Confirm with a code</h3>
        <p>They enter a 6-digit code. No password to create or remember.</p>
        <div className="lp-step-card" aria-hidden="true">
          <b>Confirm your email</b>
          <small>Code sent to daniel@acme.co</small>
          <span className="lp-code">
            <i>4</i>
            <i>8</i>
            <i>1</i>
            <i>9</i>
            <i>2</i>
            <i className="cur" />
          </span>
        </div>
      </li>
      <li data-reveal="" style={d(200)}>
        <span className="lp-num purple">3</span>
        <h3>You’re in #channel</h3>
        <p>Clients land in the channel you shared, and see only that.</p>
        <div className="lp-step-card in" aria-hidden="true">
          <span className="lp-tick">
            <Ic n="check" size={14} />
          </span>
          <span>
            <b>You’re in #acme-website</b>
            <small>Files, feedback and approvals with Northwind</small>
          </span>
        </div>
      </li>
    </ol>
  );
}
