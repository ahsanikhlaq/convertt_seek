'use client';

import type { CSSProperties, ReactNode } from 'react';
import { Ic } from './icons';
import { OrgMark } from './ui';

/**
 * The right-hand panel of the sign-in / sign-up / setup / profile / invitation screens: a short headline, three plain features and
 * a crisp, real-looking picture of Seek built in HTML (not an image), with one floating card on top for depth. Purely
 * decorative (the panel is aria-hidden). Only made-up sample people and companies, no stats, logos or quotes.
 * Styles: app/seek-account.css (classes: auth-).
 */

type Tone = 'v' | 'b' | 'g' | 'o' | 'r' | 't' | 's';

/** A round initials avatar for the preview (not a real person, so not the app's Avatar). */
function Face({ t, tone = 'v', size = 28, on }: { t: string; tone?: Tone; size?: number; on?: boolean }) {
  return (
    <i className={'auth-face ' + tone} style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {t}
      {on && <em className="auth-on" />}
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

/** A desktop-app window: title bar with traffic lights and address, sidebar, and the main pane. */
function Win({ addr, side, children }: { addr: string; side: ReactNode; children: ReactNode }) {
  return (
    <div className="auth-win">
      <div className="auth-wbar">
        <span className="tl">
          <i />
          <i />
          <i />
        </span>
        <span className="addr">
          <Ic n="lock" size={10} />
          {addr}
        </span>
      </div>
      <div className="auth-wbody">
        <nav className="auth-wside">{side}</nav>
        <section className="auth-wmain">{children}</section>
      </div>
    </div>
  );
}

/** The workspace switcher at the top of the sidebar. */
function Switcher({ mark, name, sub }: { mark: ReactNode; name: string; sub: string }) {
  return (
    <div className="auth-ws">
      {mark}
      <span>
        <b>
          {name} <Ic n="caret" size={11} />
        </b>
        <small>{sub}</small>
      </span>
      <span className="new">
        <Ic n="compose" size={13} />
      </span>
    </div>
  );
}

function Row({
  icon,
  children,
  on,
  muted,
  unread,
  end,
}: {
  icon?: ReactNode;
  children: ReactNode;
  on?: boolean;
  muted?: boolean;
  unread?: boolean;
  end?: ReactNode;
}) {
  return (
    <div className={'auth-row' + (on ? ' on' : '') + (muted ? ' mu' : '') + (unread ? ' un' : '')}>
      {icon ?? <Ic n="hash" size={13} />}
      <span>{children}</span>
      {end}
    </div>
  );
}

function Badge({ n }: { n: number }) {
  return <em className="auth-badge">{n}</em>;
}

function Msg({ face, name, time, tag, children, after }: { face: ReactNode; name: string; time: string; tag?: ReactNode; children: ReactNode; after?: ReactNode }) {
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
        {after}
      </div>
    </div>
  );
}

function Composer({ to }: { to: string }) {
  return (
    <div className="auth-comp">
      <span className="ph">Message {to}</span>
      <span className="tools">
        <Ic n="plus" size={13} />
        <Ic n="bold" size={13} />
        <Ic n="italic" size={13} />
        <Ic n="link" size={13} />
        <Ic n="at" size={13} />
        <i className="send">
          <Ic n="send" size={12} />
        </i>
      </span>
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

/** Three plain features, each one icon and one short line. */
function Feats({ items }: { items: { icon: Parameters<typeof Ic>[0]['n']; title: string; line: string }[] }) {
  return (
    <ul className="auth-feats">
      {items.map((f) => (
        <li key={f.title}>
          <span className="ic">
            <Ic n={f.icon} size={15} />
          </span>
          <span>
            <b>{f.title}</b>
            <span>{f.line}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const AGENCY = '#4b154a';

/** Sign in: an agency's workspace mid-week, with a client channel open and a meeting coming up. */
export function SignInShowcase() {
  return (
    <div className="auth-show-in">
      <Copy title="Your team and your clients, in one place." sub="Internal channels, client channels, approvals and meetings in one desktop app, so nothing gets lost between email and chat." />
      <Feats
        items={[
          { icon: 'users', title: 'Client channels', line: 'A shared space for each client.' },
          { icon: 'task', title: 'Approvals', line: 'Sign-off right in the thread.' },
          { icon: 'video', title: 'Meetings', line: 'Calls with notes kept in context.' },
        ]}
      />
      <SignInStage />
    </div>
  );
}

/** The sign-in picture on its own: the workspace window and the meeting card (also the landing page's hero). */
export function SignInStage() {
  return (
      <div className="auth-stage">
        <Win
          addr="northwind.seek.app"
          side={
            <>
              <Switcher mark={<OrgMark name="Northwind" size={24} color={AGENCY} />} name="Northwind Studio" sub="Agency workspace" />
              <div className="auth-find">
                <Ic n="search" size={12} />
                <span>Search</span>
              </div>
              <p className="auth-lbl">Channels</p>
              <Row>general</Row>
              <Row unread end={<Badge n={3} />}>
                website-redesign
              </Row>
              <Row>brand-refresh</Row>
              <p className="auth-lbl">Clients</p>
              <Row on icon={<Pair a="N" c="A" aColor={AGENCY} />}>
                acme-website
              </Row>
              <Row unread icon={<Pair a="N" c="L" aColor={AGENCY} />} end={<Badge n={1} />}>
                lumen-launch
              </Row>
              <p className="auth-lbl">Direct messages</p>
              <Row icon={<Face t="SK" tone="v" size={18} on />}>Sara Kim</Row>
              <Row icon={<Face t="PN" tone="t" size={18} on />}>Priya Nair</Row>
              <Row icon={<Face t="MO" tone="s" size={18} />}>Marcus Osei</Row>
            </>
          }
        >
          <header className="auth-wh">
            <Pair a="N" c="A" aColor={AGENCY} size={18} />
            <b>acme-website</b>
            <small>Shared with Acme Co.</small>
            <span className="end">
              <span className="faces">
                <Face t="SK" tone="v" size={20} />
                <Face t="DR" tone="o" size={20} />
                <Face t="PN" tone="t" size={20} />
              </span>
              <Ic n="video" size={14} />
            </span>
          </header>
          <div className="auth-thread">
            <div className="auth-day">
              <span>Today</span>
            </div>
            <Msg
              face={<Face t="SK" tone="v" />}
              name="Sara Kim"
              time="2:02 PM"
              after={
                <div className="auth-file">
                  <span className="ic">
                    <Ic n="monitor" size={14} />
                  </span>
                  <span>
                    <b>Homepage v3</b>
                    <small>Design review · 6 screens</small>
                  </span>
                </div>
              }
            >
              Homepage v3 is up. Mobile nav reworked from Friday’s notes, hero copy tightened.
            </Msg>
            <Msg
              face={<Face t="DR" tone="o" />}
              name="Daniel Reyes"
              time="2:14 PM"
              tag={<span className="auth-tag">Acme Co.</span>}
              after={
                <div className="auth-reacts">
                  <span className="auth-react on">
                    <Ic n="check" size={11} /> 2
                  </span>
                  <span className="auth-react add">
                    <Ic n="react" size={12} />
                  </span>
                </div>
              }
            >
              Looks great. Approving so dev can start on Monday.
            </Msg>
            <div className="auth-appr">
              <span className="ok">
                <Ic n="check" size={13} />
              </span>
              <span className="tx">
                <b>Homepage v3</b>
                <small>Approved by Daniel Reyes · 2:14 PM</small>
              </span>
              <span className="st">Approved</span>
            </div>
          </div>
          <div className="auth-typing">
            <span className="dots">
              <i />
              <i />
              <i />
            </span>
            Priya Nair is typing…
          </div>
          <Composer to="#acme-website" />
        </Win>
        <div className="auth-float">
          <div className="hd">
            <span className="ic">
              <Ic n="video" size={14} />
            </span>
            <span className="tx">
              <b>Acme review</b>
              <small>Today · 3:00 PM · #acme-website</small>
            </span>
          </div>
          <div className="ft">
            <span className="faces">
              <Face t="SK" tone="v" size={22} />
              <Face t="DR" tone="o" size={22} />
              <Face t="PN" tone="t" size={22} />
            </span>
            <span className="join">Join</span>
          </div>
        </div>
      </div>
  );
}

/** Sign up: a fresh agency workspace being set up, ready for its team and first client. */
export function SignUpShowcase() {
  return (
    <div className="auth-show-in">
      <Copy title="Set up your agency in a couple of minutes." sub="Bring your team in, then open a channel for each client. Clients join with just their email, no password." />
      <Feats
        items={[
          { icon: 'hash', title: 'Your workspace', line: 'Channels for the whole team.' },
          { icon: 'mail', title: 'Invite by email', line: 'Teammates join with a code.' },
          { icon: 'users', title: 'First client', line: 'Open a shared client channel.' },
        ]}
      />
      <div className="auth-stage">
        <Win
          addr="your-agency.seek.app"
          side={
            <>
              <Switcher mark={<span className="auth-mark-new">+</span>} name="Your agency" sub="Setting up…" />
              <div className="auth-find">
                <Ic n="search" size={12} />
                <span>Search</span>
              </div>
              <p className="auth-lbl">Channels</p>
              <Row on>general</Row>
              <Row muted>design</Row>
              <p className="auth-lbl">Clients</p>
              <Row muted icon={<Ic n="plus" size={13} />}>
                Add a client
              </Row>
              <p className="auth-lbl">Teammates</p>
              <Row icon={<Face t="Y" tone="v" size={18} on />}>You</Row>
              <Row muted icon={<Ic n="mail" size={13} />}>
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
            <div className="auth-day">
              <span>Today</span>
            </div>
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
          <Composer to="#general" />
        </Win>
        <div className="auth-float steps">
          <p className="lbl">Getting started</p>
          <ol>
            <li className="now">
              <i />
              Name your workspace
            </li>
            <li>
              <i />
              Invite your team
            </li>
            <li>
              <i />
              Add your first client
            </li>
          </ol>
        </div>
      </div>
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
              <Switcher mark={<OrgMark name={name} logo={logo} size={24} color={accent} />} name={n} sub={size ? size + ' people' : 'Team'} />
              <p className="auth-lbl">Channels</p>
              <Row on>general</Row>
              <p className="auth-lbl">Teammates</p>
              <Row icon={<Face t={(you || 'Y').charAt(0).toUpperCase()} size={18} on />}>You</Row>
              {invites.slice(0, 4).map((e) => (
                <Row key={e} icon={<Face t={e.charAt(0).toUpperCase()} tone="b" size={18} />} end={<em className="auth-inv">invited</em>}>
                  {e.split('@')[0]}
                </Row>
              ))}
              {invites.length > 4 && <Row muted icon={<Ic n="users" size={13} />}>+{invites.length - 4} more invited</Row>}
              {invites.length === 0 && (
                <Row muted icon={<Ic n="mail" size={13} />}>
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
          <Composer to="#general" />
        </Win>
      </div>
    </div>
  );
}

/** Team invite link (/join): the team's workspace you're about to join, with you arriving in #general. */
export function JoinShowcase({ name, logo, members, step }: { name: string; logo: string | null; members: number; step: 0 | 1 | 2 }) {
  const n = name.trim() || 'your team';
  const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'your-team';
  const steps = ['Confirm your email', 'Set up your profile', 'Say hi in #general'];
  return (
    <div className="auth-show-in">
      <Copy title={<>Join {n} on Seek.</>} sub="Your team’s channels, direct messages and client work, in one desktop app. No password needed." />
      <Feats
        items={[
          { icon: 'hash', title: 'Team channels', line: 'Every project in one place.' },
          { icon: 'users', title: 'Client channels', line: 'Work with clients alongside.' },
          { icon: 'mail', title: 'No password', line: 'Sign in with a 6-digit code.' },
        ]}
      />
      <div className="auth-stage">
        <Win
          addr={slug + '.seek.app'}
          side={
            <>
              <Switcher mark={<OrgMark name={n} logo={logo} size={24} />} name={n} sub={members + (members === 1 ? ' person' : ' people')} />
              <div className="auth-find">
                <Ic n="search" size={12} />
                <span>Search</span>
              </div>
              <p className="auth-lbl">Channels</p>
              <Row on>general</Row>
              <Row muted>random</Row>
              <p className="auth-lbl">Teammates</p>
              <Row icon={<Face t={n.charAt(0).toUpperCase()} tone="b" size={18} on />}>{members + (members === 1 ? ' teammate' : ' teammates')}</Row>
              <Row icon={<Face t="Y" tone="v" size={18} />} end={<em className="auth-inv">joining</em>}>
                You
              </Row>
            </>
          }
        >
          <header className="auth-wh">
            <Ic n="hash" size={14} />
            <b>general</b>
            <small>Everyone at {n}</small>
          </header>
          <div className="auth-thread">
            <div className="auth-day">
              <span>Today</span>
            </div>
            <Msg face={<span className="auth-face seek">S</span>} name="Seek" time="now">
              Welcome to {n}. This is #general, where the whole team talks.
            </Msg>
            <div className="auth-joined">
              <Face t="Y" tone="v" size={18} />
              <span>
                <b>You</b> are joining #general
              </span>
            </div>
          </div>
          <Composer to="#general" />
        </Win>
        <div className="auth-float steps">
          <p className="lbl">Joining {n}</p>
          <ol>
            {steps.map((t, i) => (
              <li key={t} className={i === step ? 'now' : undefined}>
                <i />
                {t}
              </li>
            ))}
          </ol>
        </div>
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

/** Up to two initials for a face in the preview. */
function initials(s: string, fallback = 'Y') {
  return (
    s
      .replace(/@.*/, '')
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0]!.toUpperCase())
      .join('') || fallback
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * An invitation (/connect): the shared channel the person is about to join, in the agency's colours. Built from the
 * invitation itself (agency, logo, accent, channel, project, inviter, note, members); nothing is invented beyond a
 * neutral welcome line when there is no note.
 *   invite: the inviter's welcome, with "<Inviter> invited you" floating on top
 *   review: "Joining #handle" (also the name step, showing the name as it's typed)
 *   joined: "You're in #handle" (an invitation that was already accepted)
 *   muted:  greyed out, no floating card (loading, invalid, expired or turned off)
 */
export function InviteShowcase({
  agency = '',
  logo = null,
  accent,
  handle = '',
  project = '',
  inviter = '',
  members = 0,
  note = '',
  you = '',
  mode = 'invite',
}: {
  agency?: string;
  logo?: string | null;
  /** the agency's readable brand colour (the page falls back to Seek purple) */
  accent?: string;
  handle?: string;
  project?: string;
  inviter?: string;
  members?: number;
  note?: string;
  /** the joining person's name, when known */
  you?: string;
  mode?: 'invite' | 'review' | 'joined' | 'muted';
}) {
  const muted = mode === 'muted';
  const known = !!agency.trim();
  const ag = known ? agency.trim() : 'Your agency';
  const ch = handle || 'shared-channel';
  const who = inviter.trim() || ag;
  const named = you.trim();
  const slug = ag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'your-agency';
  const aIni = (ag[0] || 'S').toUpperCase();
  const yIni = named ? initials(named) : 'Y';
  const style = accent ? ({ '--v': accent } as CSSProperties) : undefined;
  const youLine = mode === 'joined' ? `joined #${ch}` : mode === 'review' ? `${named ? 'is' : 'are'} joining #${ch}` : `${named ? 'was' : 'were'} invited to #${ch}`;

  return (
    <div className={'auth-show-in inv-show' + (muted ? ' inv-muted' : '')} style={style}>
      {muted ? (
        <Copy
          title={known ? `${ag} works with clients in Seek.` : 'Client work, in one shared channel.'}
          sub={known ? 'Ask for a new invitation to join the shared channel. Joining is free, with no password.' : 'Files, feedback and approvals in one place. No password needed.'}
        />
      ) : (
        <Copy title={`Work with ${ag} in Seek.`} sub="One shared channel for files, feedback and approvals. No password needed." />
      )}
      <Feats
        items={[
          { icon: 'hash', title: 'Shared channel', line: known ? `Talk and share files with ${ag}.` : 'Talk and share files in one place.' },
          { icon: 'task', title: 'Approvals', line: 'Sign off on work in the thread.' },
          { icon: 'video', title: 'Meetings', line: 'Calls with notes kept in context.' },
        ]}
      />
      <div className="auth-stage">
        <Win
          addr={slug + '.seek.app'}
          side={
            <>
              <Switcher
                mark={known ? <OrgMark name={ag} logo={logo} size={24} color={accent} /> : <span className="auth-mark-new">{aIni}</span>}
                name={ag}
                sub="Shared with you"
              />
              <div className="auth-find">
                <Ic n="search" size={12} />
                <span>Search</span>
              </div>
              <p className="auth-lbl">Shared channels</p>
              <Row on={!muted} icon={<Pair a={aIni} c={yIni} />}>
                {handle ? ch : <i className="inv-bar" style={{ width: 96 }} />}
              </Row>
              <p className="auth-lbl">Direct messages</p>
              {inviter.trim() && !muted ? (
                <Row icon={<Face t={initials(who, aIni)} tone="v" size={18} on />}>{who}</Row>
              ) : (
                <Row muted icon={<Face t="" tone="s" size={18} />}>
                  <i className="inv-bar" style={{ width: 72 }} />
                </Row>
              )}
            </>
          }
        >
          <header className="auth-wh">
            <Pair a={aIni} c={yIni} size={18} />
            <b>{handle ? ch : <i className="inv-bar" style={{ width: 120 }} />}</b>
            {!muted && (project || members > 0) && <small>{[project, members > 0 ? count(members, 'member', 'members') : ''].filter(Boolean).join(' · ')}</small>}
          </header>
          <div className="auth-thread">
            <div className="auth-day">
              <span>Today</span>
            </div>
            {muted ? (
              <div className="auth-msg">
                <Face t={known ? initials(who, aIni) : ''} tone="s" />
                <div className="auth-skel inv-skel">
                  <i style={{ width: '28%' }} />
                  <i style={{ width: '72%' }} />
                  <i style={{ width: '54%' }} />
                </div>
              </div>
            ) : (
              <>
                <Msg face={<Face t={initials(who, aIni)} tone="v" />} name={who} time="Today" tag={inviter.trim() ? <span className="auth-tag">{ag}</span> : undefined}>
                  <span className="inv-note">{note.trim() || 'Welcome! We’ll share drafts and updates here.'}</span>
                </Msg>
                <div className="auth-joined inv-you">
                  <Face t={yIni} tone="b" size={18} />
                  <span>
                    <b>{named || 'You'}</b> {youLine}
                  </span>
                </div>
              </>
            )}
          </div>
          <Composer to={'#' + ch} />
        </Win>
        {!muted && (
          <div className="auth-float inv-float">
            {mode === 'invite' ? (
              <>
                <div className="hd">
                  <Face t={initials(who, aIni)} tone="v" size={32} />
                  <span className="tx">
                    <b>{who} invited you</b>
                    <small>
                      {ag} · #{ch}
                    </small>
                  </span>
                </div>
                <div className="ft">
                  <span className="inv-ft">{members > 0 ? count(members, 'person', 'people') + ' in this channel' : 'Shared channel'}</span>
                  <span className="join">Accept</span>
                </div>
              </>
            ) : (
              <div className="hd">
                <span className="ic">
                  <Ic n={mode === 'joined' ? 'check' : 'hash'} size={14} />
                </span>
                <span className="tx">
                  <b>{mode === 'joined' ? `You’re in #${ch}` : `Joining #${ch}`}</b>
                  <small>
                    {ag}
                    {members > 0 ? ' · ' + count(members, 'member', 'members') : ''}
                  </small>
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
