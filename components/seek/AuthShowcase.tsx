'use client';

import type { CSSProperties, ReactNode } from 'react';
import { Ic } from './icons';
import { OrgMark } from './ui';

/**
 * The right-hand panel of the sign-in / sign-up screens: one line of copy and a small, real-looking picture of Seek
 * built in HTML (not an image). Purely decorative (aria-hidden). Styles: app/seek-account.css (classes: auth-).
 */

type Tone = 'v' | 'b' | 'g' | 'o' | 'r';

/** A round initials avatar for the preview (not a real person, so not the app's Avatar). */
function Face({ t, tone = 'v', size = 26 }: { t: string; tone?: Tone; size?: number }) {
  return (
    <i className={'auth-face ' + tone} style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      {t}
    </i>
  );
}

/** The agency's mark with the client's tucked in its corner: a shared client channel. */
function Pair({ a, c, aColor, size = 16 }: { a: string; c: string; aColor?: string; size?: number }) {
  return (
    <span className="auth-pair" style={{ '--s': size + 'px' } as CSSProperties}>
      <b style={aColor ? { background: aColor } : undefined}>{a}</b>
      <b className="c">{c}</b>
    </span>
  );
}

/** A small desktop-app window: title bar, workspace rail + sidebar, and the main pane. */
function Win({ addr, side, children, wide }: { addr: string; side: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={'auth-win' + (wide ? ' wide' : '')}>
      <div className="auth-wbar">
        <i />
        <i />
        <i />
        <span>{addr}</span>
      </div>
      <div className="auth-wbody">
        <nav className="auth-wside">{side}</nav>
        <section className="auth-wmain">{children}</section>
      </div>
    </div>
  );
}

function Row({ icon, children, on, muted, end }: { icon?: ReactNode; children: ReactNode; on?: boolean; muted?: boolean; end?: ReactNode }) {
  return (
    <div className={'auth-row' + (on ? ' on' : '') + (muted ? ' mu' : '')}>
      {icon ?? <Ic n="hash" size={12} />}
      <span>{children}</span>
      {end}
    </div>
  );
}

function Msg({ face, name, time, tag, children }: { face: ReactNode; name: string; time: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <div className="auth-msg">
      {face}
      <div>
        <p className="h">
          <b>{name}</b>
          {tag}
          <small>{time}</small>
        </p>
        <div className="t">{children}</div>
      </div>
    </div>
  );
}

function Copy({ title, sub }: { title: ReactNode; sub: ReactNode }) {
  return (
    <div className="auth-copy">
      <h2>{title}</h2>
      <p>{sub}</p>
    </div>
  );
}

function Facts() {
  return (
    <ul className="auth-facts">
      <li>
        <Ic n="users" size={14} /> Client channels
      </li>
      <li>
        <Ic n="check" size={14} /> Approvals
      </li>
      <li>
        <Ic n="video" size={14} /> Meetings
      </li>
    </ul>
  );
}

/** Sign in: an agency's workspace mid-week, with a client channel open. */
export function SignInShowcase() {
  return (
    <div className="auth-show-in">
      <Copy title="Your team and your clients, in one place." sub="Internal channels, client channels, approvals and meetings in one desktop app, so nothing gets lost between email and chat." />
      <div className="auth-stage">
        <Win
          addr="northwind.seek.app"
          side={
            <>
              <div className="auth-ws">
                <OrgMark name="Northwind" size={22} color="#4b154a" />
                <span>
                  <b>Northwind Studio</b>
                  <small>12 people</small>
                </span>
              </div>
              <p className="auth-lbl">Channels</p>
              <Row>general</Row>
              <Row>website-redesign</Row>
              <Row>brand-refresh</Row>
              <p className="auth-lbl">Clients</p>
              <Row on icon={<Pair a="N" c="A" aColor="#4b154a" />}>
                acme-website
              </Row>
              <Row icon={<Pair a="N" c="L" aColor="#4b154a" />} end={<em className="auth-dot" />}>
                lumen-launch
              </Row>
              <p className="auth-lbl">Meetings</p>
              <Row icon={<Ic n="video" size={12} />} muted>
                Acme review · 3:00 PM
              </Row>
            </>
          }
        >
          <header className="auth-wh">
            <Pair a="N" c="A" aColor="#4b154a" size={18} />
            <b>acme-website</b>
            <small>Shared with Acme Co.</small>
          </header>
          <div className="auth-thread">
            <Msg face={<Face t="SK" tone="v" />} name="Sara Kim" time="2:02 PM">
              Homepage v3 is up. Mobile nav reworked from Friday’s notes, hero copy tightened.
            </Msg>
            <Msg face={<Face t="DR" tone="o" />} name="Daniel Reyes" time="2:14 PM" tag={<span className="auth-tag">Acme Co.</span>}>
              Looks great. Approving so dev can start on Monday.
            </Msg>
            <div className="auth-appr">
              <span className="ok">
                <Ic n="check" size={13} />
              </span>
              <span className="tx">
                <b>Homepage v3</b>
                <small>Approved by client · Daniel Reyes, 2:14 PM</small>
              </span>
              <span className="st">Approved</span>
            </div>
            <div className="auth-ai">
              <span className="ic">
                <Ic n="summary" size={12} />
              </span>
              <span>
                <b>Summary</b> 2 decisions this week. One open question on footer links.
              </span>
            </div>
          </div>
          <div className="auth-comp">Message #acme-website</div>
        </Win>
      </div>
      <Facts />
    </div>
  );
}

/** Sign up: a fresh agency workspace, ready for its team and first client. */
export function SignUpShowcase() {
  return (
    <div className="auth-show-in">
      <Copy title="Set up your agency in about two minutes." sub="Bring your team in, then open a channel for each client. Clients join with just their email, no password." />
      <div className="auth-stage">
        <Win
          addr="your-agency.seek.app"
          side={
            <>
              <div className="auth-ws">
                <span className="auth-mark-new">+</span>
                <span>
                  <b>Your agency</b>
                  <small>Setting up…</small>
                </span>
              </div>
              <p className="auth-lbl">Channels</p>
              <Row on>general</Row>
              <Row muted>design</Row>
              <p className="auth-lbl">Clients</p>
              <Row muted icon={<Ic n="plus" size={12} />}>
                Add a client
              </Row>
              <p className="auth-lbl">Teammates</p>
              <Row icon={<Face t="Y" size={14} />}>You</Row>
              <Row muted icon={<Ic n="mail" size={12} />}>
                Invite your team
              </Row>
            </>
          }
        >
          <header className="auth-wh">
            <Ic n="hash" size={14} />
            <b>general</b>
            <small>Everyone at your agency</small>
          </header>
          <div className="auth-thread">
            <Msg face={<span className="auth-face seek">S</span>} name="Seek" time="now">
              Welcome to your workspace. This is #general, where the whole team talks.
            </Msg>
            <div className="auth-newch">
              <Pair a="Y" c="?" size={22} />
              <span className="tx">
                <b>Your first client channel</b>
                <small>Share files, get approvals and meet with a client in one place.</small>
              </span>
            </div>
            <div className="auth-skel">
              <i style={{ width: '62%' }} />
              <i style={{ width: '44%' }} />
            </div>
          </div>
          <div className="auth-comp">Message #general</div>
        </Win>
      </div>
      <Facts />
    </div>
  );
}

/** Workspace setup: the preview follows the name, logo, size and invites as they are typed. */
export function WorkspaceShowcase({
  name,
  slug,
  logo,
  accent,
  size,
  you,
  invites,
}: {
  name: string;
  slug: string;
  logo: string | null;
  accent: string;
  size?: string;
  you: string;
  invites: string[];
}) {
  const n = name.trim() || 'Your workspace';
  return (
    <div className="auth-show-in">
      <Copy title="This is what your team will see." sub="The preview updates as you type. You can change any of it later in Workspace settings." />
      <div className="auth-stage">
        <Win
          addr={(slug || 'your-team') + '.seek.app'}
          side={
            <>
              <div className="auth-ws">
                <OrgMark name={name} logo={logo} size={22} color={accent} />
                <span>
                  <b>{n}</b>
                  <small>{size ? size + ' people' : 'Team'}</small>
                </span>
              </div>
              <p className="auth-lbl">Channels</p>
              <Row on>general</Row>
              <p className="auth-lbl">Teammates</p>
              <Row icon={<Face t={(you || 'Y').charAt(0).toUpperCase()} size={14} />}>You</Row>
              {invites.slice(0, 4).map((e) => (
                <Row key={e} icon={<Face t={e.charAt(0).toUpperCase()} tone="b" size={14} />} end={<em className="auth-inv">invited</em>}>
                  {e.split('@')[0]}
                </Row>
              ))}
              {invites.length > 4 && <Row muted icon={<Ic n="users" size={12} />}>+{invites.length - 4} more invited</Row>}
              {invites.length === 0 && (
                <Row muted icon={<Ic n="mail" size={12} />}>
                  Invites show up here
                </Row>
              )}
            </>
          }
        >
          <header className="auth-wh">
            <Ic n="hash" size={14} />
            <b>general</b>
            <small>Everyone at {n}</small>
          </header>
          <div className="auth-thread">
            <Msg face={<span className="auth-face seek">S</span>} name="Seek" time="now">
              Welcome to {n}. This is #general, where the whole team talks.
            </Msg>
            {invites.slice(0, 2).map((e) => (
              <div key={e} className="auth-joined">
                <Face t={e.charAt(0).toUpperCase()} tone="b" size={18} />
                <span>
                  <b>{e}</b> was invited
                </span>
              </div>
            ))}
          </div>
          <div className="auth-comp">Message #general</div>
        </Win>
      </div>
    </div>
  );
}

/** Profile (/welcome): how you'll appear in #general and on your profile card. */
export function ProfileShowcase({ name, title, tz, workspace, logo }: { name: string; title: string; tz: string; workspace?: string; logo?: string | null }) {
  const shown = name.trim() || 'Your name';
  const ini =
    shown
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0]!.toUpperCase())
      .join('') || 'Y';
  return (
    <div className="auth-show-in">
      <Copy title={workspace ? `How you’ll appear in ${workspace}.` : 'How you’ll appear to your team.'} sub="Your name, role and time zone show on your messages and profile card. Change them any time." />
      <div className="auth-stage auth-prof">
        <div className="auth-win sm">
          <header className="auth-wh">
            {workspace ? <OrgMark name={workspace} logo={logo} size={18} /> : <Ic n="hash" size={14} />}
            <b>general</b>
            <small>{workspace ?? 'your team'}</small>
          </header>
          <div className="auth-thread">
            <Msg face={<Face t={ini} size={30} />} name={shown} time="now">
              Hi everyone, glad to be here.
            </Msg>
          </div>
        </div>
        <div className="auth-card">
          <Face t={ini} size={48} />
          <div>
            <b>{shown}</b>
            <span>{title.trim() || 'Your role'}</span>
            <small>
              <Ic n="clock" size={12} /> {tz || 'Your time zone'}
            </small>
          </div>
        </div>
      </div>
    </div>
  );
}
