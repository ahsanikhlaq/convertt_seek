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
   The landing page. Everything on it is HTML/CSS (no images). Sample people and companies are made up; there are no
   testimonials, logos, stats or ratings. Styles: app/seek-landing.css (classes: lp-).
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

/** Section heading: small eyebrow, big heading, one supporting line. */
function Head({ id, eyebrow, title, line, center }: { id: string; eyebrow: string; title: ReactNode; line: ReactNode; center?: boolean }) {
  return (
    <div className={'lp-head' + (center ? ' c' : '')} data-reveal="">
      <p className="lp-eyebrow">{eyebrow}</p>
      <h2 id={id}>{title}</h2>
      <p className="lp-sub">{line}</p>
    </div>
  );
}

const VALUES: { icon: IconKey; title: string; line: string }[] = [
  { icon: 'users', title: 'Clients next to your team', line: 'Each client gets a shared channel beside your team’s own.' },
  { icon: 'lock', title: 'No passwords for clients', line: 'They join with their email and a 6-digit code.' },
  { icon: 'decision', title: 'Decisions on record', line: 'Approvals are logged right where they were given.' },
  { icon: 'monitor', title: 'On every device', line: 'Windows, Mac, the browser, iPhone and Android.' },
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

  // the nav gets its blurred background and hairline once the page has scrolled (the page scrolls inside .lp)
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

  const apps: { key: Device; name: string; line: string; href: string; cta: string; external?: boolean; icon: IconKey }[] = [
    { key: 'windows', name: 'Windows', line: 'Desktop app for Windows 10 and 11.', href: links.win, cta: 'Download', external: true, icon: 'monitor' },
    { key: 'mac', name: 'Mac', line: 'For Intel and Apple silicon Macs.', href: links.mac, cta: 'Download', external: true, icon: 'monitor' },
    { key: 'iphone', name: 'iPhone', line: 'Add Seek to your Home Screen from Safari.', href: ROUTES.download, cta: 'How to install', icon: 'phone' },
    { key: 'android', name: 'Android', line: 'Install Seek from Chrome in a couple of taps.', href: ROUTES.download, cta: 'How to install', icon: 'phone' },
  ];

  return (
    <div className={'lp' + (scrolled ? ' lp-scrolled' : '') + (menu ? ' lp-menu-open' : '')} ref={root}>
      {/* 1. nav */}
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <Link href="/" className="lp-logo" aria-label="Seek by Convertt, home">
            <BrandLogo size={24} />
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
            <Link href={ROUTES.signin} className="lp-b ghost sm lp-hide-s">
              Sign in
            </Link>
            <Link href={ROUTES.signup} className="lp-b pri sm">
              Get started
            </Link>
            <button type="button" className="lp-menu-b" aria-expanded={menu} aria-controls="lp-sheet" aria-label={menu ? 'Close menu' : 'Open menu'} onClick={() => setMenu((m) => !m)}>
              <Ic n={menu ? 'close' : 'menu'} size={18} />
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
                <Link href={ROUTES.signup} className="lp-b pri lg">
                  Get started — it’s free
                </Link>
                <Link href={ROUTES.signin} className="lp-b sec lg">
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
          <div className="lp-wrap lp-hero-copy">
            <Link href={ROUTES.download} className="lp-pill" data-reveal="">
              <span className="new">New</span>
              <span>Seek for Windows and Mac</span>
              <Ic n="chevron" size={14} />
            </Link>
            <h1 id="lp-h1" data-reveal="" style={{ '--d': '60ms' } as CSSProperties}>
              Your team and your clients, in one place.
            </h1>
            <p className="lp-lead" data-reveal="" style={{ '--d': '120ms' } as CSSProperties}>
              Team chat, a shared channel for every client, approvals and meetings. One app, built for agencies.
            </p>
            <div className="lp-ctas" data-reveal="" style={{ '--d': '180ms' } as CSSProperties}>
              <Link href={ROUTES.signup} className="lp-b pri lg">
                Get started — it’s free
              </Link>
              <Link href={ROUTES.download} className="lp-b sec lg">
                <Ic n="download" size={16} />
                {dlLabel}
              </Link>
            </div>
            <p className="lp-alt" data-reveal="" style={{ '--d': '220ms' } as CSSProperties}>
              <Link href={ROUTES.signin}>
                or use Seek in your browser <Ic n="chevron" size={13} />
              </Link>
            </p>
          </div>
          <div className="lp-wrap lp-shot-wrap" data-reveal="" style={{ '--d': '260ms' } as CSSProperties}>
            <div className="lp-shot" aria-hidden="true">
              <div className="lp-shot-win">
                <SignInStage />
              </div>
              <ApprovalFloat />
              <PhoneFrame />
            </div>
          </div>
        </section>

        {/* 3. built for agencies */}
        <section className="lp-values" aria-label="Built for agencies">
          <div className="lp-wrap">
            <p className="lp-values-k" data-reveal="">
              Built for agencies and the clients they work with
            </p>
            <ul data-reveal="">
              {VALUES.map((v) => (
                <li key={v.title}>
                  <Ic n={v.icon} size={18} />
                  <b>{v.title}</b>
                  <span>{v.line}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 4. feature deep-dives */}
        <section id="features" className="lp-sec" aria-label="Product">
          <div className="lp-wrap lp-rows">
            <article className="lp-row" aria-labelledby="lp-f1">
              <div className="lp-row-copy">
                <Head id="lp-f1" eyebrow="Client channels" title="A shared channel for every client" line="Work with each client in their own channel, right beside your team’s. They see only what you share with them." />
                <Points items={['Invite clients by email or with a link', 'Guests are marked with their company', 'Files, threads and reactions, like any channel']} />
              </div>
              <ChannelMock />
            </article>

            <article className="lp-row flip" aria-labelledby="lp-f2">
              <div className="lp-row-copy">
                <Head id="lp-f2" eyebrow="Approvals & decisions" title="Sign-off happens in the thread" line="Clients approve work where it was shared, and every decision lands in one list you can point back to." />
                <Points items={['Approve or ask for changes in one click', 'A running list of decisions per client', 'Who agreed, and when, always on record']} />
              </div>
              <ApprovalMock />
            </article>

            <article className="lp-row" aria-labelledby="lp-f3">
              <div className="lp-row-copy">
                <Head id="lp-f3" eyebrow="Meetings & AI" title="Meetings, and what came out of them" line="Join Google Meet, Zoom or Seek video from the channel, then let AI catch you up on what was decided." />
                <Points items={['Upcoming calls shown in the channel', 'Summaries of what you missed', 'You choose what AI agents may do']} />
              </div>
              <MeetingMock />
            </article>
          </div>
        </section>

        {/* 5. for clients */}
        <section id="for-clients" className="lp-sec lp-tint" aria-labelledby="lp-cl">
          <div className="lp-wrap">
            <Head
              id="lp-cl"
              center
              eyebrow="For clients"
              title="Bring clients in without another password"
              line="They confirm their email with a code and land in the channel you shared, and nowhere else in your workspace."
            />
            <ClientSteps />
          </div>
        </section>

        {/* 6. bento */}
        <section className="lp-sec" aria-labelledby="lp-more">
          <div className="lp-wrap">
            <Head id="lp-more" center eyebrow="And the rest" title="Everything your team uses every day" line="The essentials of team chat, shaped around working with clients." />
            <Bento />
          </div>
        </section>

        {/* 7. download */}
        <section id="get-the-app" className="lp-sec lp-sec-dl" aria-labelledby="lp-dl">
          <div className="lp-wrap">
            <div className="lp-dl" data-reveal="">
              <div className="lp-dl-head">
                <p className="lp-eyebrow">Download</p>
                <h2 id="lp-dl">Seek on every device</h2>
                <p className="lp-sub">Desktop apps for Windows and Mac keep Seek one click away, with notifications. On phones, Seek installs from your browser.</p>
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
                      <a href={a.href} className={'lp-b sm ' + (dev === a.key ? 'pri' : 'sec')}>
                        <Ic n="download" size={14} />
                        {a.cta}
                      </a>
                    ) : (
                      <Link href={a.href} className={'lp-b sm ' + (dev === a.key ? 'pri' : 'sec')}>
                        {a.cta}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              <p className="lp-dl-under">
                <span>
                  <Ic n="globe" size={14} /> No install needed:
                </span>
                <Link href={ROUTES.signin}>
                  Use Seek in your browser <Ic n="chevron" size={13} />
                </Link>
                <span className="v">Desktop v{links.version}</span>
              </p>
            </div>
          </div>
        </section>

        {/* 8. final call to action */}
        <section className="lp-sec lp-sec-cta" aria-labelledby="lp-cta">
          <div className="lp-wrap">
            <div className="lp-band" data-reveal="">
              <h2 id="lp-cta">Bring your team and clients together</h2>
              <p>Set up your agency workspace and open your first client channel today.</p>
              <div className="lp-ctas">
                <Link href={ROUTES.signup} className="lp-b inv lg">
                  Get started — it’s free
                </Link>
                <Link href={ROUTES.signin} className="lp-b line lg">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 9. footer */}
      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div className="lp-foot-brand">
            <Link href="/" className="lp-logo" aria-label="Seek by Convertt, home">
              <BrandLogo size={22} by />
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

function Points({ items }: { items: string[] }) {
  return (
    <ul className="lp-points" data-reveal="" style={{ '--d': '80ms' } as CSSProperties}>
      {items.map((t) => (
        <li key={t}>
          <Ic n="check" size={14} />
          {t}
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------------------- hero extras ---------------------------------------------------- */

/** A client's approval request, floating over the window's top-right corner. */
function ApprovalFloat() {
  return (
    <div className="lp-float lp-float-appr">
      <div className="hd">
        <span className="ic">
          <Ic n="task" size={14} />
        </span>
        <span className="tx">
          <b>Brand guidelines v2</b>
          <small>Approval requested · #lumen-launch</small>
        </span>
      </div>
      <div className="ft">
        <span className="lp-mini pri">
          <Ic n="check" size={12} /> Approve
        </span>
        <span className="lp-mini">Request changes</span>
      </div>
    </div>
  );
}

/** Seek on a phone: a simple phone outline with the channel list. */
function PhoneFrame() {
  return (
    <div className="lp-phone">
      <div className="lp-phone-scr">
        <div className="lp-phone-sb">
          <b>9:41</b>
          <span className="isl" />
          <span className="sig">
            <i />
            <i />
            <i />
          </span>
        </div>
        <div className="lp-phone-hd">
          <OrgMark name="Northwind" size={24} color={AGENCY} />
          <b>Northwind Studio</b>
          <Ic n="compose" size={15} />
        </div>
        <div className="lp-phone-find">
          <Ic n="search" size={12} />
          Search
        </div>
        <p className="lbl">Channels</p>
        <div className="r">
          <Ic n="hash" size={13} />
          <span>general</span>
        </div>
        <div className="r un">
          <Ic n="hash" size={13} />
          <span>website-redesign</span>
          <em>3</em>
        </div>
        <p className="lbl">Clients</p>
        <div className="r on">
          <Pair a="N" c="A" />
          <span>acme-website</span>
        </div>
        <div className="r un">
          <Pair a="N" c="L" />
          <span>lumen-launch</span>
          <em>1</em>
        </div>
        <p className="lbl">Direct messages</p>
        <div className="r">
          <Face t="SK" size={18} on />
          <span>Sara Kim</span>
        </div>
        <div className="r">
          <Face t="PN" tone="t" size={18} on />
          <span>Priya Nair</span>
        </div>
        <div className="lp-phone-tabs">
          <span className="on">
            <Ic n="hash" size={16} />
          </span>
          <span>
            <Ic n="message" size={16} />
          </span>
          <span>
            <Ic n="bell" size={16} />
          </span>
          <span>
            <Ic n="user" size={16} />
          </span>
        </div>
      </div>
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
    <div className="lp-stage" aria-hidden="true" data-reveal="" style={{ '--d': '100ms' } as CSSProperties}>
      <div className="lp-ui">
        <header className="lp-ui-hd">
          <Pair a="N" c="A" size={20} />
          <b>acme-website</b>
          <span className="lp-shared">
            <Ic n="users" size={12} />
            Shared with Acme Co.
          </span>
        </header>
        <div className="lp-ui-body">
          <Msg face={<Face t="SK" size={30} />} name="Sara Kim" time="10:12 AM">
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
          <Msg face={<Face t="DR" tone="o" size={30} />} name="Daniel Reyes" tag="Acme Co." time="10:40 AM">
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
      <div className="lp-note">
        <Ic n="eye" size={14} />
        <span>
          <b>Acme Co. sees this channel only</b>
          <small>Not your team’s other channels</small>
        </span>
      </div>
    </div>
  );
}

function ApprovalMock() {
  return (
    <div className="lp-stage" aria-hidden="true" data-reveal="" style={{ '--d': '100ms' } as CSSProperties}>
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
    <div className="lp-stage" aria-hidden="true" data-reveal="" style={{ '--d': '100ms' } as CSSProperties}>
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
        <span className="lp-num">1</span>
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
        <h3>Invite by email or link</h3>
        <p>Send an invitation from the client channel, or share a link yourself.</p>
      </li>
      <li data-reveal="" style={{ '--d': '100ms' } as CSSProperties}>
        <span className="lp-num">2</span>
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
        <h3>They enter a 6-digit code</h3>
        <p>No password to create or remember.</p>
      </li>
      <li data-reveal="" style={{ '--d': '200ms' } as CSSProperties}>
        <span className="lp-num">3</span>
        <div className="lp-step-card in" aria-hidden="true">
          <span className="lp-tick">
            <Ic n="check" size={14} />
          </span>
          <span>
            <b>You’re in #acme-website</b>
            <small>Files, feedback and approvals with Northwind</small>
          </span>
        </div>
        <h3>They’re in the channel</h3>
        <p>Clients see only the channels you share with them.</p>
      </li>
    </ol>
  );
}

/* ---------------------------------------------- bento ---------------------------------------------------------- */

function Bento() {
  return (
    <ul className="lp-bento">
      <li className="w2" data-reveal="">
        <Cell icon="hash" title="Team channels & DMs" line="A channel for every project, and direct messages for everything else." />
        <div className="lp-bx lp-bx-ch" aria-hidden="true">
          <span className="on">
            <Ic n="hash" size={12} />
            general
          </span>
          <span className="un">
            <Ic n="hash" size={12} />
            website-redesign<em>3</em>
          </span>
          <span>
            <Ic n="hash" size={12} />
            brand-refresh
          </span>
          <span>
            <Face t="PN" tone="t" size={16} on />
            Priya Nair
          </span>
        </div>
      </li>
      <li data-reveal="" style={{ '--d': '60ms' } as CSSProperties}>
        <Cell icon="link" title="Share links" line="Invite people with a link instead of typing emails." />
        <div className="lp-bx lp-bx-link" aria-hidden="true">
          <span className="url">seek.app/join/northwind</span>
          <span className="lp-mini">
            <Ic n="copy" size={11} /> Copy
          </span>
        </div>
      </li>
      <li data-reveal="" style={{ '--d': '120ms' } as CSSProperties}>
        <Cell icon="huddle" title="Huddles" line="Jump on a quick audio call without scheduling one." />
        <div className="lp-bx lp-bx-hud" aria-hidden="true">
          <span className="faces">
            <Face t="SK" size={22} />
            <Face t="MO" tone="s" size={22} />
          </span>
          <span className="wave">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="lp-mini">
            <Ic n="mic" size={11} />
          </span>
        </div>
      </li>
      <li data-reveal="">
        <Cell icon="search" title="Search" line="Find any message, file or decision across channels." />
        <div className="lp-bx lp-bx-search" aria-hidden="true">
          <span className="q">
            <Ic n="search" size={12} /> homepage
          </span>
          <span className="res">
            <Ic n="hash" size={11} /> acme-website · <b>Homepage</b> v3 is up
          </span>
        </div>
      </li>
      <li data-reveal="" style={{ '--d': '60ms' } as CSSProperties}>
        <Cell icon="bell" title="Notifications on every device" line="On the desktop, in the browser and on your phone." />
        <div className="lp-bx lp-bx-note" aria-hidden="true">
          <span className="n">
            <Face t="DR" tone="o" size={20} />
            <span>
              <b>Daniel Reyes</b>
              <small>Approved Homepage v3</small>
            </span>
          </span>
          <span className="n back" />
        </div>
      </li>
      <li className="w2" data-reveal="" style={{ '--d': '120ms' } as CSSProperties}>
        <Cell icon="system" title="Light & dark" line="Seek follows your system, or pick the look you prefer." />
        <div className="lp-bx lp-bx-theme" aria-hidden="true">
          <span className="lt">
            <i />
            <i />
            <i />
          </span>
          <span className="dk">
            <i />
            <i />
            <i />
          </span>
        </div>
      </li>
    </ul>
  );
}

function Cell({ icon, title, line }: { icon: IconKey; title: string; line: string }) {
  return (
    <div className="lp-cell">
      <span className="lp-ic sm">
        <Ic n={icon} size={16} />
      </span>
      <h3>{title}</h3>
      <p>{line}</p>
    </div>
  );
}
