'use client';

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { initialsOf } from '@/lib/seek/format';
import { Ic, type IconKey } from './icons';

/**
 * Style F: the right-hand panel of the account screens (sign in, sign up, setup, profile, /join, /connect). A soft
 * rounded panel with a heading, a "team circle" (people on three faint concentric rings around one centre person), a
 * pill badge and three channel-like rows. Below 1000px the panel is hidden and TeamMini (a compact card with five faces
 * and the pill) sits at the top of the form instead. Purely decorative (aria-hidden). Real people where the page knows
 * them (photo when there is one, else initials); the remaining places, and the whole circle on sign in / sign up,
 * hold the Convertt team's photos (public/people/team-*.webp), without names.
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
  /**
   * person: initials or photo; ghost: an unnamed placeholder; slot: an empty dashed "Invite" place; you: the reader;
   * deco: a sample photo, faded and unnamed, that only fills the circle; team: a real Convertt photo, shown in full
   * but unnamed (the sign in / sign up illustration)
   */
  kind?: 'person' | 'ghost' | 'slot' | 'you' | 'deco' | 'team';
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

function Face({ p, size, eager }: { p: TeamPerson; size: number; eager?: boolean }) {
  const kind = p.kind ?? 'person';
  const tone = p.tone ?? toneFor(p.name);
  const cls = 'auth-av ' + (kind === 'slot' ? 'slot' : kind === 'ghost' ? 'ghost ' + tone : kind === 'deco' ? 'deco ' + tone : tone) + (kind === 'you' ? ' you' : '');
  return (
    <i className={cls} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
      {p.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.photo} alt="" width={size} height={size} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} />
      ) : kind === 'slot' ? (
        <Ic n="plus" size={Math.round(size * 0.4)} />
      ) : kind === 'ghost' || kind === 'deco' ? (
        <Ic n="user" size={Math.round(size * 0.42)} />
      ) : (
        (p.ini ?? facesInitials(p.name))
      )}
    </i>
  );
}

/**
 * The Figma's layout on a 520×400 stage: three rings around (260,215) (r 61, 108, 175). The centre person sits on the
 * middle ring's top, joined by a thin line to a small dot on the outer ring's top. The others, in the order they fill:
 * the top arc left/right, just inside the inner ring left/right, the outer ring's middle left/right, bottom centre.
 */
const STAGE_W = 520;
const STAGE_H = 400;
const RC = { x: 260, y: 215 };
const CENTER = { x: 260, y: 107, s: 64 };
const SPOTS = [
  { x: 172, y: 112, s: 44 }, // top arc, left
  { x: 348, y: 112, s: 44 }, // top arc, right
  { x: 217, y: 198, s: 44 }, // inner, left
  { x: 303, y: 198, s: 44 }, // inner, right
  { x: 118, y: 198, s: 44 }, // outer ring, middle left
  { x: 402, y: 198, s: 44 }, // outer ring, middle right
  { x: 260, y: 282, s: 44 }, // bottom centre
];

function Spot({ p, x, y, s, center }: { p: TeamPerson; x: number; y: number; s: number; center?: boolean }) {
  const deco = p.kind === 'deco' || p.kind === 'team';
  /** unnamed team photos have room to be a little larger */
  const sz = p.kind === 'team' ? Math.round(s * 1.25) : s;
  return (
    <span
      className={'auth-spot' + (center ? ' c' : '') + (p.kind === 'slot' ? ' sl' : '') + (p.kind === 'deco' ? ' dc' : '') + (p.kind === 'team' ? ' tm' : '')}
      style={{ left: (x / STAGE_W) * 100 + '%', top: (y / STAGE_H) * 100 + '%', '--s': sz } as CSSProperties}
    >
      <Face p={p} size={sz} eager />
      {!deco && <b>{p.name}</b>}
      {!deco && p.role && <small>{p.role}</small>}
      {center && !deco && p.extra && <small className="x">{p.extra}</small>}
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
            <Face key={i} p={p} size={20} eager />
          ))}
        </span>
      )}
      <span className="tx">{t.pill}</span>
    </div>
  );
}

/** The whole right-hand panel (desktop). */
/**
 * The circle fills the panel's free height (as in the Figma: the outer ring is ~55% of the panel's height), capped by
 * its width, on every screen. A browser at 1440 or 1550px wide is often only ~780-820px tall, so fixed steps by screen
 * size left it small there. Sets --k (the stage's scale) from the panel's real size; the CSS steps stay as the fallback.
 */
function useFitCircle() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const pin = panel.querySelector<HTMLElement>('.auth-pin');
      const circle = panel.querySelector<HTMLElement>('.auth-circle');
      if (!pin || !circle || !panel.offsetParent) return;
      const cs = getComputedStyle(panel);
      const innerH = panel.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const innerW = panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      // twice: the heading, pill and rows' spacing follow --k a little
      for (let i = 0; i < 2; i++) {
        const rest = pin.offsetHeight - circle.offsetHeight;
        // width: the outer ring (350 of the 520 stage) at most ~70% of the panel, as in the Figma (480 of 704)
        const k = Math.max(0.6, Math.min(1.9, (innerH - rest - 8) / 400, (panel.clientWidth * 0.7) / 350, (innerW + 120) / 520));
        panel.style.setProperty('--k', k.toFixed(3));
        panel.classList.add('fit');
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(panel);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);
  return ref;
}

export function TeamPanel(t: TeamSpec) {
  const ref = useFitCircle();
  return (
    <div ref={ref} className={'auth-panel' + (t.muted ? ' muted' : '')}>
      <div className="auth-pin">
        <div className="auth-ph">
          <h2>{t.title}</h2>
          <p>{t.sub}</p>
        </div>
        <div className="auth-circle">
          <svg className="auth-rings" viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
            <circle cx={RC.x} cy={RC.y} r="175" className="r3" />
            <circle cx={RC.x} cy={RC.y} r="108" className="r2" />
            <circle cx={RC.x} cy={RC.y} r="61" className="r1" />
            <line x1={RC.x} y1={RC.y - 175 + 4} x2={CENTER.x} y2={CENTER.y - CENTER.s / 2 - 8} className="ln" />
            <circle cx={RC.x} cy={RC.y - 175} r="3.5" className="dot" />
          </svg>
          <Spot p={t.center} {...CENTER} center />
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
              <span className="ic">{r.hash || !r.icon ? '#' : <Ic n={r.icon} size={13} />}</span>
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

/**
 * Phones and narrow windows: the Figma's mobile hero (M11 · Style F, a 358x330 card): the title, two round rings set
 * low and clipped by the card, three faces on the top row (the centre one larger, under a short stem) and four below,
 * and the pill at the bottom. Positions are on that 358x330 card, so the layout keeps its shape at any width.
 */
const M_W = 358;
const M_H = 330;
const M_CENTER = { x: 179, y: 112 };
const M_SPOTS = [
  { x: 92, y: 112 },
  { x: 266, y: 112 },
  { x: 48, y: 214 },
  { x: 136, y: 214 },
  { x: 222, y: 214 },
  { x: 310, y: 214 },
];
export function TeamMini(t: TeamSpec) {
  const all = [t.center, ...t.people.slice(0, M_SPOTS.length)];
  return (
    <div className={'auth-mini' + (t.muted ? ' muted' : '')} aria-hidden="true">
      <p className="auth-mt">{t.title}</p>
      <span className="auth-mring r1" />
      <span className="auth-mring r2" />
      <span className="auth-mstem" />
      {all.map((p, i) => {
        const pos = i === 0 ? M_CENTER : M_SPOTS[i - 1];
        const size = i === 0 ? 62 : 48;
        const deco = p.kind === 'deco' || p.kind === 'team';
        return (
          <span key={i} className={'auth-mspot' + (i === 0 ? ' c' : '')} style={{ left: (pos.x / M_W) * 100 + '%', top: (pos.y / M_H) * 100 + '%', '--s': size } as CSSProperties}>
            <Face p={p} size={size} />
            {!deco && <b>{p.name}</b>}
            {!deco && p.role && <small>{p.role}</small>}
          </span>
        );
      })}
      <Pill t={t} />
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------------------------
   What each page shows. Sample people have made-up names; real people come from the page's data. Sample photos next
   to real people are faded and unnamed (kind 'deco').
   --------------------------------------------------------------------------------------------------------------- */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const firstName = (s: string) => s.trim().split(/\s+/)[0] ?? '';

/**
 * Sign in / sign up: the real Convertt team (public/people/team-*.webp).
 * Photos only, no names, so nobody is labelled wrongly.
 */
const tp = (f: string): TeamPerson => ({ name: '', kind: 'team', photo: `/people/team-${f}.webp` });
const TEAM_COUNT = 13;
const TEAM_CENTER = tp('lead');
const TEAM_IN: TeamPerson[] = ['n6', 'n1', 'n2', 'n3', 'n4', 'n5', 'irqa'].map(tp);
const TEAM_UP: TeamPerson[] = ['irqa', 'n3', 'n1', 'n5', 'n2', 'n4', 'n6'].map(tp);

/** Unnamed Convertt team photos for the places real people don't fill. */
const TEAM_ORDER = ['n1', 'n6', 'n2', 'n3', 'irqa', 'n4', 'n5'];
const deco = (n: number, skip = 0): TeamPerson[] =>
  Array.from({ length: Math.max(0, n) }, (_, i) => tp(TEAM_ORDER[(i + skip) % TEAM_ORDER.length]));
/** Real people first, then team photos to fill the circle's 7 places. */
const fill = (real: TeamPerson[]) => [...real.slice(0, SPOTS.length), ...deco(SPOTS.length - real.length)];

export function signInTeam(): TeamSpec {
  return {
    title: 'Everyone you work with, in one place',
    sub: 'Your team, your clients and every conversation, in one app.',
    center: TEAM_CENTER,
    people: TEAM_IN,
    pill: `Convertt · ${TEAM_COUNT} people`,
    rows: [
      { hash: true, name: 'acme-website', desc: 'Shared channel', tag: '1 new', tone: 'li' },
      { icon: 'check', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'ok' },
      { icon: 'play', name: 'Meetings', desc: 'Kick-off this week', tag: 'Thu', tone: 'am' },
    ],
  };
}

export function signUpTeam(): TeamSpec {
  return {
    title: 'Bring every team together',
    sub: 'Design, dev and client teams, each in their own channels.',
    center: TEAM_CENTER,
    people: TEAM_UP,
    pill: `Convertt · ${TEAM_COUNT} people`,
    rows: [
      { hash: true, name: 'design', desc: 'Design team', tag: 'Ready', tone: 'ok' },
      { hash: true, name: 'dev', desc: 'Shopify and WordPress', tag: 'Ready', tone: 'ok' },
      { hash: true, name: 'acme-website', desc: 'Client channel', tag: 'Add later', tone: 'am' },
    ],
  };
}

/** Workspace setup: you in the centre, the teammates you're inviting around you, sample photos in the other places. */
export function setupTeam({ name, you, photo, invites }: { name: string; you: string; photo?: string | null; invites: string[] }): TeamSpec {
  const n = name.trim() || 'Your workspace';
  const invited: TeamPerson[] = invites.map((e) => ({ name: e.split('@')[0] || e, ini: facesInitials(e), role: 'Invited', tone: toneFor(e) }));
  const total = 1 + invites.length;
  return {
    title: 'Bring every team together',
    sub: 'Design, dev and client teams, each in their own channels.',
    center: { name: you.trim() ? you.replace(/@.*/, '') : 'You', ini: facesInitials(you || 'You'), role: 'You · Admin', photo, tone: 'au' },
    people: fill(invited),
    pill: `${n} · ${plural(total, 'person', 'people')}`,
    rows: [
      { hash: true, name: 'general', desc: 'Everyone at ' + n, tag: 'Ready', tone: 'ok' },
      {
        icon: 'mail',
        name: 'Invite your team',
        desc: invites.length ? invites.slice(0, 2).join(', ') + (invites.length > 2 ? ` +${invites.length - 2}` : '') : 'Teammates join by email',
        tag: invites.length ? `${invites.length} invited` : 'Add later',
        tone: invites.length ? 'li' : 'am',
      },
      { hash: true, name: 'first-client', desc: 'Client channel', tag: 'Add later', tone: 'am' },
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
    people: sample ? TEAM_IN : fill([]),
    pill: first ? `Welcome to the team, ${first}` : `Welcome to ${ws}`,
    rows: [
      { hash: true, name: 'general', desc: 'Everyone at ' + ws, tag: 'Ready', tone: 'ok' },
      { icon: 'user', name: 'Your profile', desc: [title.trim() || 'Your role', tz].filter(Boolean).join(' · '), tag: 'Preview', tone: 'li' },
      { icon: 'check', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'ok' },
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
    people: fill([{ name: name.trim() || 'You', role: name.trim() ? 'You' : 'Joining', kind: 'you', tone: 'co' }]),
    pill: first ? `Welcome to the team, ${first}` : space.trim() || ag,
    rows: [
      { hash: true, name: space.trim() || 'your-project', desc: 'Shared with ' + ag, tag: 'New', tone: 'li' },
      { icon: 'check', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'ok' },
      { icon: 'play', name: 'Meetings', desc: 'Nothing scheduled', tag: '—', tone: 'mu' },
    ],
  };
}

/** Team invite link (/join): the team's workspace in the centre, you, and sample photos in the other places. */
export function joinTeam({ name, logo, members }: { name: string; logo: string | null; members: number }): TeamSpec {
  const n = name.trim() || 'your team';
  const count = Math.max(1, members);
  return {
    title: `Join ${n} on Seek`,
    sub: `Everyone at ${n}, in one place. No password needed.`,
    center: { name: n, role: 'Workspace', photo: logo, ini: (n[0] || 'S').toUpperCase(), tone: 'au' },
    people: fill([{ name: 'You', role: 'Joining', kind: 'you', tone: 'co' }]),
    pill: `${n} · ${plural(count, 'person', 'people')}`,
    rows: [
      { hash: true, name: 'general', desc: 'Everyone at ' + n, tag: 'Ready', tone: 'ok' },
      { icon: 'user', name: 'Your profile', desc: 'Set up after you join', tag: 'Next', tone: 'li' },
      { icon: 'users', name: 'Client channels', desc: 'Work with clients alongside', tag: 'Later', tone: 'am' },
    ],
  };
}

/** An invitation (/connect): the inviter in the centre, you, and sample photos in the other places. */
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
    { hash: true, name: h || 'shared-channel', desc: 'Shared channel', tag: 'New', tone: 'li' },
    { icon: 'check', name: 'Approvals', desc: 'Nothing pending', tag: 'Clear', tone: 'ok' },
    { icon: 'play', name: 'Meetings', desc: 'Nothing scheduled', tag: '—', tone: 'mu' },
  ];
  if (muted || !ag)
    return {
      title: ag ? `${ag} works with clients in Seek` : 'Work together in Seek',
      sub: ag ? 'Ask for a new invitation to join the shared channel.' : 'Files, feedback and approvals in one shared channel.',
      center: { name: ag || 'Agency', role: ag ? 'Agency' : '', kind: 'ghost', tone: 'au' },
      people: fill([]),
      pill: h ? '#' + h : 'Shared channel',
      rows,
      muted: true,
    };
  return {
    title: landing ? `Work with ${ag} in Seek` : 'You’re now part of a bigger team',
    sub: `Everyone working with ${who}, in one place.`,
    center: { name: who, role: who === ag ? 'Agency' : ag, tone: 'au' },
    people: fill([{ name: named || 'You', role: named ? 'You' : 'Joining', kind: 'you', tone: 'co' }]),
    pill: first ? `Welcome to the team, ${first}` : `${h ? '#' + h : ag} · ${plural(Math.max(members ?? 0, 1), 'person', 'people')}`,
    rows,
  };
}
