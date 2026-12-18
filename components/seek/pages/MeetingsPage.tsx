'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { backendOn } from '@/lib/seek/backend';
import type { PersonKey } from '@/lib/seek/data';
import { useLiveClients, type LiveClients } from '@/lib/seek/liveClients';
import { cancelMeeting, clock, dayLabel, downloadIcs, spaceMeetings, toolName, upcomingMeetings, type Tool } from '@/lib/seek/liveMeetings';
import { takeScheduleRequest } from '@/lib/seek/meetingsIntent';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { useConfirm } from '../Dialogs';
import { Ic, type IconKey } from '../icons';
import { ScheduleDialog } from '../Meetings';
import { MainHeader, Shell, Sidebar } from '../Shell';
import { Avatar } from '../ui';
import { LiveClientsPage } from './LiveClientPages';
import { ScheduleDialog as DemoScheduleDialog } from './ClientPage';

/**
 * Meetings: today's calls, what's coming up and what's done, across clients and the team. The demo shows sample
 * meetings (plus the one you schedule); with a backend it lists the real meetings in your client spaces.
 */
export function MeetingsPage() {
  const { s } = useSeek();
  if (!backendOn) return <DemoMeetings />;
  // a client signed in from their invite keeps their own project space
  if (s.session === 'client') return <LiveClientsPage scheduling />;
  return <LiveMeetings />;
}

/* ---------------------------------------------------------------- shared */

type Filter = 'all' | 'clients' | 'internal';

type Row = {
  key: string;
  title: string;
  start: Date;
  minutes: number;
  tool: Tool;
  /** the client space or channel it belongs to */
  place: { icon: IconKey; label: string };
  internal: boolean;
  teamOnly?: boolean;
  people?: PersonKey[];
  /** a real https join link (live); the demo joins with a toast */
  link?: string;
  agenda?: string;
  open?: { label: string; go: () => void };
  cancel?: () => void;
  recorded?: boolean;
};

const ymd = (d: Date) => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
const endOf = (r: Row) => new Date(r.start.getTime() + r.minutes * 60e3);
const dur = (m: number) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min');
const longDay = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

function split(rows: Row[], now: Date) {
  const today = ymd(now);
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const byStart = (a: Row, b: Row) => a.start.getTime() - b.start.getTime();
  return {
    today: rows.filter((r) => ymd(r.start) === today).sort(byStart),
    upcoming: rows.filter((r) => r.start.getTime() >= t0 && ymd(r.start) !== today).sort(byStart),
    past: rows
      .filter((r) => r.start.getTime() < t0)
      .sort((a, b) => -byStart(a, b))
      .slice(0, 10),
  };
}

function MeetingsSide({ filter, onFilter, counts }: { filter: Filter; onFilter: (f: Filter) => void; counts: Record<Filter, number> | null }) {
  const { setUI } = useSeek();
  const items: [Filter, string, IconKey][] = [
    ['all', 'All meetings', 'calendar'],
    ['clients', 'With clients', 'users'],
    ['internal', 'Internal', 'lock'],
  ];
  return (
    <Sidebar title="Meetings" sub="Calls with clients and your team">
      <div className="sg lbl">Show</div>
      {items.map(([k, label, icon]) => (
        <button
          key={k}
          type="button"
          className={'si mtg-si' + (filter === k ? ' on' : '')}
          aria-pressed={filter === k}
          onClick={() => {
            onFilter(k);
            setUI({ sideOpen: false });
          }}
        >
          <span className="h">
            <Ic n={icon} size={15} />
          </span>
          <span className="x">
            <b>{label}</b>
          </span>
          {counts && <span className="tag mtg-n">{counts[k]}</span>}
        </button>
      ))}
    </Sidebar>
  );
}

/** Phones: the sidebar's filters as chips at the top (the page opens on every meeting). */
function MeetingChips({ filter, onFilter, counts }: { filter: Filter; onFilter: (f: Filter) => void; counts: Record<Filter, number> | null }) {
  const items: [Filter, string][] = [
    ['all', 'All meetings'],
    ['clients', 'With clients'],
    ['internal', 'Internal'],
  ];
  return (
    <div className="chips show-m fix-chips" role="group" aria-label="Show meetings">
      {items.map(([k, l]) => (
        <button key={k} type="button" className={'chip' + (filter === k ? ' on' : '')} aria-pressed={filter === k} onClick={() => onFilter(k)}>
          {l}
          {counts && <span className="pp-n">{counts[k]}</span>}
        </button>
      ))}
    </div>
  );
}

function Header({ onSchedule, disabled }: { onSchedule: () => void; disabled?: string }) {
  return (
    <MainHeader
      title="Meetings"
      sub="Calls with your clients and team, in your time."
      right={
        <button type="button" className="btn sm pri mtg-new" onClick={onSchedule} disabled={!!disabled} title={disabled} aria-label="Schedule a meeting">
          <Ic n="calendar" size={15} /> <span className="hide-m">Schedule a meeting</span>
        </button>
      }
    />
  );
}

function MeetingRow({ r, now, section, onJoin }: { r: Row; now: Date; section: 'today' | 'upcoming' | 'past'; onJoin: (r: Row) => void }) {
  const { s } = useSeek();
  const end = endOf(r);
  const ended = end.getTime() <= now.getTime();
  const live = !ended && r.start.getTime() <= now.getTime();
  // the call opens 10 minutes early; the rest of today's calls can be joined too, just less loudly
  const soon = !ended && r.start.getTime() - now.getTime() <= 10 * 60e3;
  const canJoin = section === 'today' && !ended && r.tool !== 'person';
  return (
    <li className={'mtg-row' + (ended ? ' ended' : '') + (live ? ' now' : '')}>
      <div className="mtg-when">
        {section === 'today' ? (
          <>
            <b>{clock(r.start, null)}</b>
            <small>{dur(r.minutes)}</small>
          </>
        ) : (
          <>
            <b>{dayLabel(r.start)}</b>
            <small>
              {clock(r.start, null)} · {dur(r.minutes)}
            </small>
          </>
        )}
      </div>
      <div className="mtg-main">
        <span className="mtg-t">
          <b>{r.title}</b>
          {live && <span className="mtg-st on">Now</span>}
          {section === 'today' && ended && <span className="mtg-st">Ended</span>}
        </span>
        <span className="mtg-meta">
          <span className="mtg-chip" title={r.internal ? 'Internal' : 'Client'}>
            <Ic n={r.place.icon} size={12} />
            <span>{r.place.label}</span>
          </span>
          <span className="mtg-tool">
            <Ic n={r.tool === 'person' ? 'place' : 'video'} size={13} />
            {toolName(r.tool)}
          </span>
          {r.teamOnly && (
            <span className="mtg-tool">
              <Ic n="lock" size={12} />
              Team only
            </span>
          )}
          {r.recorded && section === 'past' && (
            <span className="mtg-tool">
              <Ic n="mic" size={12} />
              Recorded
            </span>
          )}
        </span>
      </div>
      {!!r.people?.length && (
        <span className="mtg-faces" aria-label={r.people.length + ' people'}>
          {r.people.slice(0, 4).map((k) => (
            <Avatar key={k} k={k} size={22} />
          ))}
          {r.people.length > 4 && <span className="mtg-more">+{r.people.length - 4}</span>}
        </span>
      )}
      <div className="mtg-acts">
        {canJoin && (
          <button type="button" className={'btn sm' + (soon ? ' pri' : '')} onClick={() => onJoin(r)}>
            Join
          </button>
        )}
        {r.open && (
          <button type="button" className="btn sm" onClick={r.open.go}>
            {r.open.label}
          </button>
        )}
        {section !== 'past' && !ended && (
          <button
            type="button"
            className="btn sm mtg-ic"
            title="Add to calendar"
            aria-label={'Add ' + r.title + ' to your calendar'}
            onClick={() => downloadIcs({ id: Number(r.key.replace(/\D/g, '')) || 0, title: r.title, starts_at: r.start.toISOString(), duration: r.minutes, tool: r.tool, link: r.link ?? '', agenda: r.agenda ?? '' }, s.ws.name || 'Seek')}
          >
            <Ic n="download" size={15} />
          </button>
        )}
        {r.cancel && section !== 'past' && !ended && (
          <button type="button" className="btn sm mtg-ic" title="Cancel meeting" aria-label={'Cancel ' + r.title} onClick={r.cancel}>
            <Ic n="close" size={15} />
          </button>
        )}
      </div>
    </li>
  );
}

function Board({
  rows,
  now,
  filter,
  onJoin,
  onSchedule,
  empty,
}: {
  rows: Row[] | null;
  now: Date | null;
  filter: Filter;
  onJoin: (r: Row) => void;
  onSchedule: (() => void) | null;
  empty: { title: string; line: string; action?: ReactNode };
}) {
  if (!rows || !now) {
    return (
      <div className="pg mtg-pg">
        <div className="mtg">
          <ul className="mtg-list" aria-busy="true" aria-label="Loading meetings">
            {[0, 1, 2].map((i) => (
              <li key={i} className="mtg-row mtg-skel">
                <span />
                <span />
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }
  const shown = rows.filter((r) => filter === 'all' || (filter === 'internal' ? r.internal : !r.internal));
  const g = split(shown, now);
  const sections: ['today' | 'upcoming' | 'past', string, Row[], string?][] = [
    ['today', 'Today', g.today, longDay(now)],
    ['upcoming', 'Upcoming', g.upcoming],
    ['past', 'Past', g.past],
  ];
  const none = !g.today.length && !g.upcoming.length && !g.past.length;
  return (
    <div className="pg mtg-pg">
      <div className="mtg">
        {none ? (
          <div className="mtg-empty">
            <span className="mtg-empty-ic">
              <Ic n="calendar" size={20} />
            </span>
            <b>{filter === 'all' ? empty.title : filter === 'internal' ? 'No internal meetings' : 'No meetings with clients'}</b>
            <p>{filter === 'all' ? empty.line : 'Meetings you schedule show up here.'}</p>
            {empty.action ??
              (onSchedule && (
                <button type="button" className="btn sm pri" onClick={onSchedule}>
                  <Ic n="calendar" size={15} /> Schedule a meeting
                </button>
              ))}
          </div>
        ) : (
          sections.map(([k, label, list, aside]) =>
            k === 'today' || list.length ? (
              <section key={k} className="mtg-sec" aria-labelledby={'mtg-' + k}>
                <div className="mtg-gh">
                  <h2 id={'mtg-' + k}>
                    {label}
                    <span className="mtg-c">{list.length}</span>
                  </h2>
                  {aside && <span className="mtg-aside">{aside}</span>}
                </div>
                {list.length ? (
                  <ul className="mtg-list">
                    {list.map((r) => (
                      <MeetingRow key={r.key} r={r} now={now} section={k} onJoin={onJoin} />
                    ))}
                  </ul>
                ) : (
                  <p className="mtg-none">Nothing else on today.</p>
                )}
              </section>
            ) : null,
          )
        )}
      </div>
    </div>
  );
}

/** The current time, set after the page mounts (so server and browser render the same) and every minute after. */
function useNow() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60e3);
    return () => clearInterval(t);
  }, []);
  return now;
}

function counts(rows: Row[] | null): Record<Filter, number> | null {
  if (!rows) return null;
  const internal = rows.filter((r) => r.internal).length;
  return { all: rows.length, clients: rows.length - internal, internal };
}

/* ---------------------------------------------------------------- demo */

const DEMO_TOOL: Record<string, Tool> = { 'Google Meet': 'meet', Zoom: 'zoom', 'Seek video': 'seek', 'In person': 'person' };

/** A day relative to today at a time ("+2 at 11:00"). */
function at(base: Date, days: number, h: number, m = 0) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, h, m);
  return d;
}
/** Days from today to the previous (−) or next (+) weekday, never today. */
function toWeekday(base: Date, wd: number, dir: 1 | -1) {
  for (let i = 1; i <= 7; i++) if (new Date(base.getFullYear(), base.getMonth(), base.getDate() + dir * i).getDay() === wd) return dir * i;
  return dir * 7;
}

function DemoMeetings() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('all');
  const [scheduling, setScheduling] = useState(false);

  useEffect(() => {
    if (takeScheduleRequest()) {
      setScheduling(true);
      if (window.location.search) router.replace(ROUTES.meetings);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openSpace = (id: string, tab: 'Client chat' | 'Team notes') => () => {
    update((d) => {
      d.cs = id;
      d.cTab = tab;
    });
    router.push(ROUTES.clients);
  };
  const sp = (id: string) => s.spaces.find((x) => x.id === id)?.name ?? id;

  const rows = useMemo<Row[] | null>(() => {
    if (!now) return null;
    const lastThu = toWeekday(now, 4, -1);
    const nextThu = toWeekday(now, 4, 1);
    const out: Row[] = [
      {
        key: 'demo-acme',
        title: 'Acme review',
        start: at(now, 0, 15),
        minutes: 30,
        tool: 'meet',
        place: { icon: 'users', label: sp('AF') },
        internal: false,
        people: ['AH', 'SY'],
        agenda: 'Packaging round 2: dielines and colour proofs.',
        open: { label: 'Open', go: openSpace('AF', 'Client chat') },
      },
      {
        key: 'demo-northline',
        title: 'Brand identity review',
        start: at(now, 2, 11),
        minutes: 45,
        tool: 'zoom',
        place: { icon: 'users', label: sp('NL') },
        internal: false,
        people: ['AH', 'SY', 'ZA'],
        open: { label: 'Open', go: openSpace('NL', 'Client chat') },
      },
      {
        key: 'demo-deploy',
        title: 'Deploy check-in',
        start: at(now, nextThu, 10, 30),
        minutes: 15,
        tool: 'seek',
        place: { icon: 'hash', label: 'launch-squad' },
        internal: true,
        people: ['AH', 'SY', 'MO'],
        agenda: 'Last checks before the Thursday 11:00 deploy.',
      },
      {
        key: 'demo-huddle',
        title: 'Icon set huddle',
        start: at(now, lastThu, 16, 20),
        minutes: 20,
        tool: 'seek',
        place: { icon: 'hash', label: 'design' },
        internal: true,
        people: ['SY', 'ZA', 'AH'],
        open: { label: 'Open notes', go: () => router.push(ROUTES.decisions) },
      },
      {
        key: 'demo-hero',
        title: 'Hero options walkthrough',
        start: at(now, lastThu, 14),
        minutes: 30,
        tool: 'meet',
        place: { icon: 'users', label: sp('HB') },
        internal: false,
        people: ['AH', 'SY', 'CH', 'PR'],
        recorded: true,
        open: { label: 'Open notes', go: openSpace('HB', 'Team notes') },
      },
    ];
    // the meeting you schedule in the demo (Schedule a meeting): on the slot you picked
    if (s.meeting) {
      const slot = [at(now, 0, 15), at(now, 1, 14), at(now, 3, 16)][s.sched.slot] ?? at(now, 1, 14);
      out.push({
        key: 'demo-scheduled',
        title: s.meeting.title,
        start: slot,
        minutes: 30,
        tool: DEMO_TOOL[s.meeting.tool] ?? 'meet',
        place: { icon: 'users', label: sp('HB') },
        internal: false,
        teamOnly: !s.sched.send,
        people: ['AH', 'MO', 'CH', 'PR'],
        agenda: s.sched.agenda,
        open: { label: 'Open', go: openSpace('HB', 'Client chat') },
      });
    }
    return out;
  }, [now?.getDate(), s.meeting, s.sched.slot, s.sched.send, s.spaces]); // eslint-disable-line react-hooks/exhaustive-deps

  const schedule = () => setScheduling(true);
  return (
    <Shell active="meetings" side={<MeetingsSide filter={filter} onFilter={setFilter} counts={counts(rows)} />}>
      <Header onSchedule={schedule} />
      <MeetingChips filter={filter} onFilter={setFilter} counts={counts(rows)} />
      <Board
        rows={rows}
        now={now}
        filter={filter}
        onJoin={(r) => toast('Joining ' + r.title + ' in ' + toolName(r.tool))}
        onSchedule={schedule}
        empty={{ title: 'No meetings yet', line: 'Schedule a call with a client and it shows up here, with the invite in their space.' }}
      />
      {scheduling && <DemoScheduleDialog onClose={() => setScheduling(false)} />}
    </Shell>
  );
}

/* ---------------------------------------------------------------- live */

function LiveMeetings() {
  const live = useLiveClients();
  if (!live) return null;
  return <LiveBoard live={live} />;
}

function LiveBoard({ live }: { live: LiveClients }) {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const now = useNow();
  const [ask, confirmDialog] = useConfirm();
  const [filter, setFilter] = useState<Filter>('all');
  const [scheduling, setScheduling] = useState(false);
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<Omit<Row, 'open' | 'cancel'>[] | null>(null);
  const meta = useRef(new Map<string, { spaceId: string; toClient: boolean; id: number }>());
  const wantDialog = useRef(false);
  const team = live.side === 'team';
  const sp = live.spaces.find((x) => x.id === s.cs) ?? live.spaces[0] ?? null;

  useEffect(() => {
    if (takeScheduleRequest()) {
      wantDialog.current = true;
      if (window.location.search) router.replace(ROUTES.meetings);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // a "Schedule a call" from elsewhere opens the dialog once the client spaces have loaded
  useEffect(() => {
    if (wantDialog.current && sp) {
      wantDialog.current = false;
      setScheduling(true);
    }
  }, [sp]);

  const spaceKey = live.spaces.map((x) => x.id).join(',');
  useEffect(() => {
    let alive = true;
    const names = new Map(live.spaces.map((x) => [x.id, x.name]));
    void (async () => {
      const [up, past] = await Promise.all([
        upcomingMeetings({ ws: team ? live.orgId : null }),
        // the latest few past meetings of each client (the same reads a client's Calls tab makes)
        Promise.all(live.spaces.slice(0, 20).map((x) => spaceMeetings(x.id, 4).then((r) => (r?.past ?? []).map((m) => ({ ...m, spaceId: x.id }))))),
      ]);
      if (!alive) return;
      const m = new Map<string, { spaceId: string; toClient: boolean; id: number }>();
      const rows: Omit<Row, 'open' | 'cancel'>[] = [];
      const seen = new Set<number>();
      for (const u of up ?? []) {
        seen.add(u.id);
        m.set('m' + u.id, { spaceId: u.spaceId, toClient: u.toClient, id: u.id });
        rows.push({
          key: 'm' + u.id,
          title: u.title,
          start: new Date(u.startsAt),
          minutes: u.minutes,
          tool: u.tool,
          place: { icon: 'users', label: u.space },
          internal: !u.toClient,
          teamOnly: !u.toClient,
          link: u.link.startsWith('https://') ? u.link : undefined,
        });
      }
      for (const p of past.flat()) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        m.set('m' + p.id, { spaceId: p.spaceId, toClient: true, id: p.id });
        rows.push({
          key: 'm' + p.id,
          title: p.title,
          start: new Date(p.startsAt),
          minutes: p.minutes,
          tool: p.tool,
          place: { icon: 'users', label: names.get(p.spaceId) ?? 'Client' },
          internal: false,
          link: p.link.startsWith('https://') ? p.link : undefined,
        });
      }
      meta.current = m;
      setData(rows);
    })();
    return () => {
      alive = false;
    };
  }, [tick, spaceKey, live.orgId, team]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo<Row[] | null>(() => {
    if (!data) return null;
    return data.map((r) => {
      const x = meta.current.get(r.key);
      if (!x) return r;
      return {
        ...r,
        open: {
          label: 'Open in chat',
          go: () => {
            update((d) => {
              d.cs = x.spaceId;
              d.cTab = x.toClient ? 'Client chat' : 'Team notes';
            });
            router.push(ROUTES.clients);
          },
        },
        cancel: team
          ? async () => {
              const ok = await ask({ title: 'Cancel ' + r.title + '?', body: 'Everyone invited sees it as cancelled. Its calendar event or Zoom meeting is cancelled too.', confirm: 'Cancel meeting', danger: true });
              if (!ok) return;
              const err = await cancelMeeting(x.id);
              toast(err ?? 'Meeting cancelled');
              if (!err) setTick((t) => t + 1);
            }
          : undefined,
      };
    });
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const schedule = sp ? () => setScheduling(true) : null;
  return (
    <Shell active="meetings" side={<MeetingsSide filter={filter} onFilter={setFilter} counts={counts(rows)} />}>
      <Header onSchedule={() => schedule?.()} disabled={sp ? undefined : 'Add a client first'} />
      <MeetingChips filter={filter} onFilter={setFilter} counts={counts(rows)} />
      <Board
        rows={rows}
        now={now}
        filter={filter}
        onJoin={(r) => {
          if (r.link) window.open(r.link, '_blank', 'noopener,noreferrer');
          else toast('This meeting has no video link. Open it in chat for the details');
        }}
        onSchedule={schedule}
        empty={
          sp
            ? { title: 'No meetings yet', line: 'Schedule a call with a client. The invite goes to their space with a calendar file.' }
            : {
                title: 'No meetings yet',
                line: 'Add a client first, then schedule calls with them here.',
                action: (
                  <Link className="btn sm pri" href={ROUTES.invite}>
                    <Ic n="plus" size={15} /> Add a client
                  </Link>
                ),
              }
        }
      />
      {scheduling && sp && <ScheduleDialog sp={sp} spaces={live.spaces} me={live.me} onClose={() => setScheduling(false)} onScheduled={() => setTick((t) => t + 1)} />}
      {confirmDialog}
    </Shell>
  );
}
