'use client';

import type { CSSProperties, ReactNode } from 'react';
import { initialsOf } from '@/lib/seek/format';
import { Ic, type IconKey } from './icons';

/**
 * Style F: the right-hand panel of the account screens (sign in, sign up, setup, profile, /join, /connect). A soft
 * rounded panel with a heading, a "team circle" (people on faint concentric rings around one centre person), a pill
 * badge and three channel-like rows. Below 1000px the panel is hidden and TeamMini (a compact card with five faces and
 * the pill) sits at the top of the form instead. Purely decorative (aria-hidden). Real people where the page knows them
 * (photo when there is one, else initials); placeholders or clearly made-up sample people otherwise.
 * Styles: app/seek-account.css (classes: auth-panel, auth-circle, auth-av, auth-pill, auth-trow, auth-mini).
 */

export type FaceTone = 'au' | 'co' | 'pk' | 'vi' | 'te' | 'am' | 'sl';
const TONES: FaceTone[] = ['au', 'co', 'te', 'pk', 'vi', 'am', 'sl'];

/** A steady colour for a name or email, from the panel's palette. */
export const toneFor = (s: string): FaceTone => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return TONES[Math.abs(h) % TONES.length];
};

/** Up to two initials; an email counts only its part before the @. */
export const facesInitials = (s: string) => initialsOf(s.replace(/@.*/, '').trim() || '?');

export type TeamPerson = {
  name: string;
  role?: string;
  /** a third, smaller line (the centre person only), e.g. a time zone */
  extra?: string;
  photo?: string | null;
  ini?: string;
  tone?: FaceTone;
  /** person: initials or photo; ghost: an unnamed placeholder; slot: an empty dashed "Invite" place; you: the reader */
  kind?: 'person' | 'ghost' | 'slot' | 'you';
};

export type TeamRowSpec = { icon?: IconKey; hash?: boolean; name: string; desc: string; tag: string; tone: 'ok' | 'li' | 'am' | 'mu' };

export type TeamSpec = {
  title: ReactNode;
  sub: ReactNode;
  center: TeamPerson;
  /** up to 7 people around the centre */
  people: TeamPerson[];
  pill: string;
  rows: TeamRowSpec[];
  /** one small message card over the circle (hidden on short windows) */
  quote?: { name: string; org: string; text: string; tone?: FaceTone };
  /** greyed out: nothing to join (an invalid or expired invitation) */
  muted?: boolean;
};

function Face({ p, size }: { p: TeamPerson; size: number }) {
  const kind = p.kind ?? 'person';
  const tone = p.tone ?? toneFor(p.name);
  const cls = 'auth-av ' + (kind === 'slot' ? 'slot' : kind === 'ghost' ? 'ghost ' + tone : tone) + (kind === 'you' ? ' you' : '');
  return (
    <i className={cls} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.photo ? <img src={p.photo} alt="" /> : kind === 'slot' ? <Ic n="plus" size={Math.round(size * 0.4)} /> : kind === 'ghost' ? <Ic n="user" size={Math.round(size * 0.42)} /> : (p.ini ?? facesInitials(p.name))}
    </i>
  );
}

/** Where the people sit on a 480×360 circle (centre 240,170; rings r=100 and r=165), in the order they fill. */
const SPOTS = [
  { x: 153, y: 220, s: 46 }, // inner ring, lower left
  { x: 327, y: 220, s: 46 }, // inner ring, lower right
  { x: 123, y: 53, s: 40 }, // outer ring, upper left
  { x: 357, y: 53, s: 40 }, // outer ring, upper right
  { x: 240, y: 270, s: 46 }, // inner ring, bottom
  { x: 75, y: 170, s: 40 }, // outer ring, left
  { x: 405, y: 170, s: 40 }, // outer ring, right
];

function Spot({ p, x, y, s, center }: { p: TeamPerson; x: number; y: number; s: number; center?: boolean }) {
  return (
    <span
      className={'auth-spot' + (center ? ' c' : '') + (p.kind === 'slot' ? ' sl' : '')}
      style={{ left: (x / 480) * 100 + '%', top: (y / 360) * 100 + '%', '--s': s } as CSSProperties}
    >
      <Face p={p} size={s} />
      <b>{p.name}</b>
      {p.role && <small>{p.role}</small>}
      {center && p.extra && <small className="x">{p.extra}</small>}
    </span>
  );
}

function Pill({ t }: { t: TeamSpec }) {
  const faces = [t.center, ...t.people].filter((p) => p.kind !== 'slot').slice(0, 3);
  return (
    <div className="auth-pill">
      {faces.length > 0 && (
        <span className="faces">
          {faces.map((p, i) => (
            <Face key={i} p={p} size={20} />
          ))}
        </span>
      )}
      <span className="tx">{t.pill}</span>
    </div>
  );
}

/** The whole right-hand panel (desktop). */
export function TeamPanel(t: TeamSpec) {
  return (
    <div className={'auth-panel' + (t.muted ? ' muted' : '')}>
      <div className="auth-pin">
        <div className="auth-ph">
          <h2>{t.title}</h2>
          <p>{t.sub}</p>
        </div>
        <div className="auth-circle">
          <svg className="auth-rings" viewBox="0 0 480 360" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
            <circle cx="240" cy="170" r="165" className="r3" />
            <circle cx="240" cy="170" r="100" className="r2" />
            <circle cx="240" cy="170" r="54" className="r1" />
            <line x1="240" y1="9" x2="240" y2="124" className="ln" />
            <circle cx="240" cy="5" r="4" className="dot" />
          </svg>
          <Spot p={t.center} x={240} y={170} s={76} center />
          {t.people.slice(0, SPOTS.length).map((p, i) => (
            <Spot key={i} p={p} {...SPOTS[i]} />
          ))}
          {t.quote && (
            <div className="auth-quote">
              <Face p={{ name: t.quote.name, tone: t.quote.tone ?? 'co' }} size={26} />
              <span>
                <b>
                  {t.quote.name} <small>· {t.quote.org}</small>
                </b>
                <span>{t.quote.text}</span>
              </span>
            </div>
          )}
        </div>
        <Pill t={t} />
        <div className="auth-trows">
          {t.rows.map((r) => (
            <div key={r.name} className="auth-trow">
              <span className="ic">{r.hash || !r.icon ? '#' : <Ic n={r.icon} size={15} />}</span>
              <span className="tx">
                <b>{r.name}</b>
                <small>{r.desc}</small>
              </span>
              <em className={'tag ' + r.tone}>{r.tag}</em>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Phones and narrow windows: a compact card with five faces and the pill, above the form. */
const MINI = [
  { x: 52, y: 80 },
  { x: 188, y: 80 },
  { x: 80, y: 26 },
  { x: 160, y: 26 },
];
export function TeamMini(t: TeamSpec) {
  const others = t.people.slice(0, 4);
  return (
    <div className={'auth-mini' + (t.muted ? ' muted' : '')} aria-hidden="true">
      <div className="auth-mcircle">
        <svg viewBox="0 0 240 120" aria-hidden="true" focusable="false">
          <ellipse cx="120" cy="62" rx="100" ry="54" className="r3" />
          <ellipse cx="120" cy="62" rx="58" ry="32" className="r2" />
        </svg>
        <span className="m c" style={{ left: '50%', top: (62 / 120) * 100 + '%' }}>
          <Face p={t.center} size={46} />
        </span>
        {others.map((p, i) => (
          <span key={i} className="m" style={{ left: (MINI[i].x / 240) * 100 + '%', top: (MINI[i].y / 120) * 100 + '%' }}>
            <Face p={p} size={30} />
          </span>
        ))}
      </div>
      <Pill t={t} />
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------------------------
   What each page shows. Sample people are clearly made up (no stock photos); real people come from the page's data.
   --------------------------------------------------------------------------------------------------------------- */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const firstName = (s: string) => s.trim().split(/\s+/)[0] ?? '';

/** Made-up sample people (an agency, its team and two clients), for screens with no real people yet. */
const SAMPLE_CENTER: TeamPerson = { name: 'Sara Kim', role: 'Design lead', tone: 'au' };
const SAMPLE: TeamPerson[] = [
  { name: 'Priya Nair', role: 'Developer', tone: 'te' },
  { name: 'Daniel Reyes', role: 'Client · Acme Co.', tone: 'co' },
  { name: 'Marcus Osei', role: 'Strategy', tone: 'sl' },
  { name: 'Lena Park', role: 'Design', tone: 'pk' },
  { name: 'Omar Haddad', role: 'Developer', tone: 'vi' },
  { name: 'Jess Lowe', role: 'Client · Lumen', tone: 'am' },
  { name: 'Tom Ruiz', role: 'Account lead', tone: 'au' },
];

/** Unnamed placeholders for people the page can count but not name. */
const ghosts = (n: number, label = 'Teammate', role = ''): TeamPerson[] =>
  Array.from({ length: Math.max(0, n) }, (_, i) => ({ name: label, role, kind: 'ghost', tone: TONES[(i + 1) % TONES.length] }));

export function signInTeam(): TeamSpec {
  return {
    title: 'Everyone you work with, in one place',
    sub: 'Your team, your clients and every conversation, in one app.',
    center: SAMPLE_CENTER,
    people: SAMPLE,
    pill: 'Northwind Studio · 9 people',
    quote: { name: 'Daniel', org: 'Acme Co.', text: 'Approving so dev can start on Monday.', tone: 'co' },
    rows: [
      { hash: true, name: '#acme-website', desc: 'Shared channel', tag: '1 new', tone: 'ok' },
      { icon: 'task', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'li' },
      { icon: 'video', name: 'Meetings', desc: 'Acme review at 3:00 PM', tag: 'Today', tone: 'am' },
    ],
  };
}

export function signUpTeam(): TeamSpec {
  return {
    title: 'Bring every team together',
    sub: 'Design, dev and client teams, each in their own channels.',
    center: SAMPLE_CENTER,
    people: SAMPLE,
    pill: 'Your agency · getting started',
    rows: [
      { hash: true, name: '#general', desc: 'Everyone at your agency', tag: 'Ready', tone: 'ok' },
      { hash: true, name: '#design', desc: 'Your design team', tag: 'Add later', tone: 'am' },
      { hash: true, name: '#acme-website', desc: 'Client channel', tag: 'Add later', tone: 'am' },
    ],
  };
}

/** Workspace setup: you in the centre, the teammates you're inviting around you, empty places to invite more. */
export function setupTeam({ name, you, photo, invites }: { name: string; you: string; photo?: string | null; invites: string[] }): TeamSpec {
  const n = name.trim() || 'Your workspace';
  const invited: TeamPerson[] = invites.map((e) => ({ name: e.split('@')[0] || e, ini: facesInitials(e), role: 'Invited', tone: toneFor(e) }));
  const shown = invited.slice(0, SPOTS.length);
  while (shown.length < 4) shown.push({ name: 'Invite', kind: 'slot' });
  const total = 1 + invites.length;
  return {
    title: 'This is what your team will see.',
    sub: 'It updates as you type.',
    center: { name: you.trim() ? you.replace(/@.*/, '') : 'You', ini: facesInitials(you || 'You'), role: 'You · Admin', photo, tone: 'au' },
    people: shown,
    pill: `${n} · ${plural(total, 'person', 'people')}`,
    rows: [
      { hash: true, name: '#general', desc: 'Everyone at ' + n, tag: 'Ready', tone: 'ok' },
      { icon: 'mail', name: 'Invite your team', desc: invites.length ? invites.slice(0, 2).join(', ') + (invites.length > 2 ? ` +${invites.length - 2}` : '') : 'Teammates join by email', tag: invites.length ? `${invites.length} invited` : 'Add later', tone: invites.length ? 'li' : 'am' },
      { icon: 'users', name: 'First client channel', desc: 'Files, feedback and approvals', tag: 'Add later', tone: 'am' },
    ],
  };
}

/** Profile (/welcome): the person as they type, among their new team. */
export function welcomeTeam({ name, title, tz, photo, workspace, sample }: { name: string; title: string; tz: string; photo?: string | null; workspace?: string; sample: boolean }): TeamSpec {
  const ws = workspace?.trim() || 'your team';
  const first = firstName(name);
  return {
    title: 'You’re now part of a bigger team',
    sub: `Everyone working with ${ws}, in one place.`,
    center: { name: name.trim() || 'Your name', role: title.trim() || 'Your role', extra: tz || undefined, photo, tone: 'au', kind: 'you' },
    people: sample ? SAMPLE : ghosts(6, 'Teammate', workspace?.trim() || ''),
    pill: first ? `Welcome to the team, ${first}` : `Welcome to ${ws}`,
    rows: [
      { hash: true, name: '#general', desc: 'Everyone at ' + ws, tag: 'Ready', tone: 'ok' },
      { icon: 'user', name: 'Your profile', desc: [title.trim() || 'Your role', tz].filter(Boolean).join(' · '), tag: 'Preview', tone: 'li' },
      { icon: 'task', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'li' },
    ],
  };
}

/** A client's invite (/welcome?client=1): who invited them, their space, and them. */
export function clientTeam({ agency, inviter, space, name, logo }: { agency: string; inviter: string; space: string; name: string; logo?: string | null }): TeamSpec {
  const ag = agency.trim() || space.trim() || 'your agency';
  const first = firstName(name);
  const who = inviter.trim();
  return {
    title: 'You’re now part of a bigger team',
    sub: `Everyone working with ${who || ag}, in one place.`,
    center: who ? { name: who, role: ag, tone: 'au' } : { name: ag, role: 'Agency', photo: logo, tone: 'au' },
    people: [...ghosts(5, 'Teammate', ag), { name: name.trim() || 'You', role: name.trim() ? 'You' : 'Joining', kind: 'you', tone: 'co' }],
    pill: first ? `Welcome to the team, ${first}` : space.trim() || ag,
    rows: [
      { hash: true, name: space.trim() || 'Your project space', desc: 'Shared with ' + ag, tag: 'New', tone: 'ok' },
      { icon: 'task', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'li' },
      { icon: 'video', name: 'Meetings', desc: 'Nothing scheduled', tag: '—', tone: 'mu' },
    ],
  };
}

/** Team invite link (/join): the team (as many placeholders as it has people, up to 8) and you. */
export function joinTeam({ name, logo, members }: { name: string; logo: string | null; members: number }): TeamSpec {
  const n = name.trim() || 'your team';
  const count = Math.max(1, members);
  return {
    title: `Join ${n} on Seek`,
    sub: `Everyone at ${n}, in one place. No password needed.`,
    center: { name: n, role: 'Workspace', photo: logo, ini: (n[0] || 'S').toUpperCase(), tone: 'au' },
    people: [...ghosts(Math.min(count, 6), 'Teammate', n), { name: 'You', role: 'Joining', kind: 'you', tone: 'co' }],
    pill: `${n} · ${plural(count, 'person', 'people')}`,
    rows: [
      { hash: true, name: '#general', desc: 'Everyone at ' + n, tag: 'Ready', tone: 'ok' },
      { icon: 'user', name: 'Your profile', desc: 'Set up after you join', tag: 'Next', tone: 'li' },
      { icon: 'users', name: 'Client channels', desc: 'Work with clients alongside', tag: 'Later', tone: 'am' },
    ],
  };
}

/** An invitation (/connect): the inviter in the centre, the channel's people as placeholders, and you. */
export function connectTeam({
  agency,
  inviter,
  handle,
  members,
  you,
  landing,
  muted,
}: {
  agency?: string;
  inviter?: string;
  handle?: string;
  members?: number;
  you: string;
  landing: boolean;
  muted: boolean;
}): TeamSpec {
  const ag = agency?.trim() || '';
  const who = inviter?.trim() || ag;
  const h = handle?.trim() || '';
  const named = you.trim();
  const first = firstName(named);
  const rows: TeamRowSpec[] = [
    { hash: true, name: h ? '#' + h : 'Shared channel', desc: 'Shared channel', tag: 'New', tone: 'ok' },
    { icon: 'task', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'li' },
    { icon: 'video', name: 'Meetings', desc: 'Nothing scheduled', tag: '—', tone: 'mu' },
  ];
  if (muted || !ag)
    return {
      title: ag ? `${ag} works with clients in Seek` : 'Work together in Seek',
      sub: ag ? 'Ask for a new invitation to join the shared channel.' : 'Files, feedback and approvals in one shared channel.',
      center: { name: ag || 'Agency', role: ag ? 'Agency' : '', kind: 'ghost', tone: 'au' },
      people: ghosts(4, 'Teammate'),
      pill: h ? '#' + h : 'Shared channel',
      rows,
      muted: true,
    };
  const others = Math.min(Math.max((members ?? 0) - 1, 0), 6);
  return {
    title: landing ? `Work with ${ag} in Seek` : 'You’re now part of a bigger team',
    sub: `Everyone working with ${who}, in one place.`,
    center: { name: who, role: who === ag ? 'Agency' : ag, tone: 'au' },
    people: [...ghosts(others, 'Member', ag), { name: named || 'You', role: named ? 'You' : 'Joining', kind: 'you', tone: 'co' }],
    pill: first ? `Welcome to the team, ${first}` : `${h ? '#' + h : ag} · ${plural(Math.max(members ?? 0, 1), 'person', 'people')}`,
    rows,
  };
}
