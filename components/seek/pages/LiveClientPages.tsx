'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { isOrgAdmin, PEOPLE, SHOW_APPROVALS, type ClientTab, type PersonKey } from '@/lib/seek/data';
import { channelHandle, type ChannelInvite } from '@/lib/seek/connect';
import { laneKey, namesOf, pending, spaceHint, useLiveClients, type LiveClients, type Space } from '@/lib/seek/liveClients';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { Composer, ConvStart, Feed, type FeedRef } from '../Messages';
import { ClientRail, MainHeader, Pane, Shell, Sidebar } from '../Shell';
import { Avatar, OrgMark, SeenText, Tile } from '../ui';
import { ReplyReminders } from '../NotifySettings';
import { ClientStatus, useSpaceCalls, WaitingBanner, WaitingForYou } from '../ClientHome';
import { ApprovalsTab, type Approver } from '../Approvals';
import { ScheduleDialog } from '../Meetings';
import { SoundSettings } from '../SoundSettings';
import { clock, dayLabel, downloadIcs, toolName, upcomingMeetings, type Upcoming } from '@/lib/seek/liveMeetings';
import { agencyKey, currentAccount, leaveClientSpace, preferClientView, saveProfile, signOut } from '@/lib/seek/backend';
import { useSpaceWaits, waitFor, type Wait } from '@/lib/seek/liveTimer';
import { FileList, useAttach } from '../Files';
import { PinsList, useSchedule } from '../Extras';
import { useApprovals } from '@/lib/seek/liveApprovals';
import { spaceFiles, type SharedFile } from '@/lib/seek/liveFiles';
import { Ic } from '../icons';
import { SpaceHint, SpaceTabs } from '../SpaceChat';
import { useConfirm } from '../Dialogs';
import { markRead, spaceUnreadCounts, viewingSpace } from '@/lib/seek/liveSync';
import { flashMessage } from '@/lib/seek/liveDecisions';
import { toUiId } from '@/lib/seek/live';
import type { SpaceSettingsTab } from '../SpaceSettings';
import { SpaceAgentsButton, SpaceCatchUp } from '../SpaceTools';
// Add people (Slack Connect–style invitations): the People tab's invitations and the Client chat nudge are on the
// page, so the dialog comes with them
import { AddPeopleIc, ChannelInvitations, ConnectHint, ConnectInvite, useChannelInvites } from '../ConnectInvite';
import dynamic from 'next/dynamic';

// the new-client and space settings dialogs open on a click, so they load then (not with the page)
const ClientInviteDialog = dynamic(() => import('../ClientInviteDialog').then((m) => m.ClientInviteDialog), { ssr: false });
const SpaceSettings = dynamic(() => import('../SpaceSettings').then((m) => m.SpaceSettings), { ssr: false });

/**
 * Client spaces with a real backend. The agency's team sees every client with Client chat, Team notes, Status,
 * Approvals and People; a client (signed in from their invite) sees only their own project space.
 */
export function LiveClientsPage({ scheduling, inviting }: { scheduling?: boolean; inviting?: boolean }) {
  const { s, update } = useSeek();
  const live = useLiveClients();
  // unread counts per client: Home's chat loads them too, but someone can open Clients first
  const team = s.session === 'in' ? (s.orgId ?? null) : null;
  useEffect(() => {
    if (!team) return;
    let alive = true;
    void spaceUnreadCounts(team).then((counts) => {
      if (!alive) return;
      update((d) => {
        d.spUnread = counts;
        if (viewingSpace.key) delete d.spUnread[viewingSpace.key];
      });
    });
    return () => {
      alive = false;
    };
  }, [team]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!live) return null;
  if (s.session === 'client') return <ClientPortal live={live} />;
  if (scheduling) return <LiveMeetings live={live} />;
  return <TeamClients live={live} inviting={inviting} />;
}

const TABS: ClientTab[] = (['Client chat', 'Team notes', 'Approvals', 'Files', 'People', 'Status', 'Pins'] as ClientTab[]).filter((t) => SHOW_APPROVALS || t !== 'Approvals');
const nameOf = (k: PersonKey) => PEOPLE[k]?.name ?? 'Someone';
const personName = (p: { name: string; email: string }) => p.name.trim() || p.email.split('@')[0];
const firstName = (p: { name: string; email: string }) => personName(p).split(' ')[0];

function SpaceMark({ sp, size = 30 }: { sp: Pick<Space, 'code' | 'color'>; size?: number }) {
  return (
    <span className="av" style={{ width: size, height: size, borderRadius: Math.round(size * 0.27), background: sp.color, fontSize: Math.round(size * 0.37) }}>
      {sp.code}
    </span>
  );
}

function progress(sp: Space, side?: 'client' | 'team') {
  const steps = side ? sp.steps.filter((x) => x.side === side) : sp.steps;
  return { done: steps.filter((x) => x.doneAt).length, total: steps.length };
}

/** The Clients sidebar: every client space, newest first. */
function ClientList({ live, current, onOpen, waits, onNew }: { live: LiveClients; current: Space | null; onOpen: (id: string) => void; waits?: Map<string, Wait>; onNew?: () => void }) {
  const { s } = useSeek();
  const tzLabel = s.ws.tz;
  const unreadIn = (id: string) => (s.spUnread?.[laneKey(id, 'client')] ?? 0) + (s.spUnread?.[laneKey(id, 'team')] ?? 0);
  // two spaces with the same client name: their second line says which channel each is
  const sameName = (name: string) => live.spaces.filter((y) => y.name.trim().toLowerCase() === name.trim().toLowerCase()).length > 1;
  const sameHandle = (x: { name: string; project: string }) => live.spaces.filter((y) => channelHandle(y.name, y.project) === channelHandle(x.name, x.project)).length > 1;
  return (
    <Sidebar
      title="Clients"
      sub="One space per client"
      action={
        <NewClientButton className="btn sm" onNew={onNew}>
          <Ic n="plus" size={14} /> New
        </NewClientButton>
      }
    >
      <div className="sg lbl">Client spaces</div>
      {live.spaces.length ? (
        live.spaces.map((x) => {
          const p = progress(x);
          const w = waitFor(waits?.get(x.id), x.replyTarget, tzLabel);
          const n = unreadIn(x.id);
          // the wait and onboarding progress live in the tooltip; only a past-target wait shows (as a small amber dot)
          const tip = [x.name, w ? 'Waiting for a reply · ' + w.label + ' of working time' + (w.over ? ' (past the reply target)' : '') : '', !w && x.status === 'onboarding' && p.total > 0 ? `Onboarding · ${p.done}/${p.total} steps done` : '']
            .filter(Boolean)
            .join('\n');
          return (
            <button key={x.id} type="button" title={tip} className={'si csi' + (x.id === current?.id ? ' on' : '') + (n ? ' unread' : '')} aria-current={x.id === current?.id ? 'page' : undefined} onClick={() => onOpen(x.id)}>
              <SpaceMark sp={x} size={28} />
              <span className="x">
                <b>{x.name}</b>
                <small>{sameName(x.name) ? spaceHint(x, { sameProject: sameHandle(x) }) || '#' + channelHandle(x.name, x.project) : x.project || 'Client space'}</small>
              </span>
              {n > 0 && (
                <span className="badge" title={n + ' unread in Client chat and Team notes'}>
                  {n > 99 ? '99+' : n}
                  <span className="sr-only"> unread</span>
                </span>
              )}
              {w?.over && (
                <span className="csi-wait">
                  <span className="sr-only">{', waiting ' + w.label + ', past the reply target'}</span>
                </span>
              )}
            </button>
          );
        })
      ) : (
        <div className="si" style={{ cursor: 'default' }}>
          <span className="x">
            <small>{live.ready ? 'No clients yet' : 'Loading…'}</small>
          </span>
        </div>
      )}
      <NewClientButton className="si" onNew={onNew}>
        <Ic n="plus" size={14} /> New client
      </NewClientButton>
    </Sidebar>
  );
}

// ---------------------------------------------------------------- the agency's view

function TeamClients({ live, inviting }: { live: LiveClients; inviting?: boolean }) {
  const { s, ui, update, setUI, toast } = useSeek();
  const sp = live.spaces.find((x) => x.id === s.cs) ?? null;
  const tab = TABS.includes(s.cTab) ? s.cTab : 'Client chat';
  const setTab = (t: ClientTab) =>
    update((d) => {
      d.cTab = t;
    });
  const open = (id: string) => {
    update((d) => {
      d.cs = id;
    });
    setUI({ sideOpen: false });
  };

  const appr = useApprovals(sp?.id ?? null);
  const [scheduling, setScheduling] = useState(false);
  const [newClient, setNewClient] = useState(!!inviting);
  const [settings, setSettings] = useState<SpaceSettingsTab | null>(null);
  // Add people (Slack Connect): the dialog, and the open channel's invitations (reloaded when people join)
  const [adding, setAdding] = useState(false);
  const invites = useChannelInvites(sp?.id ?? null, sp?.people);
  const router = useRouter();
  // the details pane stays open or closed as you left it (this device); the first time, only wide screens open it
  useEffect(() => {
    if (window.innerWidth <= 760) return;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('seek:spacePane');
    } catch {}
    const want = saved ? saved === '1' : window.innerWidth >= 1440;
    setUI({ paneOpen: want });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setPane = (open: boolean) => {
    setUI({ paneOpen: open });
    if (window.innerWidth <= 760) return;
    try {
      localStorage.setItem('seek:spacePane', open ? '1' : '0');
    } catch {}
  };

  // the open Client chat or Team notes counts as read while it is on screen (and new messages in it too)
  const viewKey = sp && (tab === 'Client chat' || tab === 'Team notes') ? laneKey(sp.id, tab === 'Team notes' ? 'team' : 'client') : null;
  const seen = viewKey ? (s.lc?.[viewKey]?.length ?? 0) : 0;
  useEffect(() => {
    viewingSpace.key = viewKey;
    if (!viewKey) return;
    markRead('sp:' + viewKey);
    if (s.spUnread?.[viewKey])
      update((d) => {
        if (d.spUnread) delete d.spUnread[viewKey];
      });
    return () => {
      if (viewingSpace.key === viewKey) viewingSpace.key = null;
    };
  }, [viewKey, seen]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeNew = (id?: string) => {
    setNewClient(false);
    if (id) {
      void live.reload();
      update((d) => {
        d.cs = id;
        d.cTab = 'Client chat';
      });
    }
    if (inviting) router.replace(ROUTES.clients);
  };
  /** "Manage invitations": the People tab, scrolled to its Invitations card. */
  const manageInvites = () => {
    setAdding(false);
    setTab('People');
    setTimeout(() => document.getElementById('cx-invites')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80);
  };
  const newDialog = newClient ? (
    <ClientInviteDialog
      onClose={() => closeNew()}
      onCreated={(id) => closeNew(id)}
      onManage={(id) => {
        closeNew(id);
        manageInvites();
      }}
    />
  ) : null;
  const tzLabel = s.ws.tz;
  const clientMsgs = live.spaces.reduce((n, x) => n + (s.lc?.[laneKey(x.id, 'client')]?.length ?? 0), 0);
  const waits = useSpaceWaits(live.orgId, clientMsgs);
  const [nextMeeting, setNextMeeting] = useState<Upcoming | null>(null);
  useEffect(() => {
    if (!sp) return;
    let alive = true;
    void upcomingMeetings({ ws: live.orgId, space: sp.id }).then((l) => alive && setNextMeeting((l ?? []).find((m) => m.spaceId === sp.id) ?? null));
    return () => {
      alive = false;
    };
  }, [sp?.id, clientMsgs]); // eslint-disable-line react-hooks/exhaustive-deps
  const attachTeam = useAttach(sp ? { space: sp.id, lane: 'team' } : null);
  const attachClient = useAttach(sp ? { space: sp.id, lane: 'client' } : null);
  const peopleHere = sp ? ([...sp.people.filter((p) => p.userId).map((p) => p.userId!), ...sp.team.map((t) => t.userId)] as string[]) : [];
  const scheduleTeam = useSchedule(sp ? { space: sp.id, lane: 'team' } : null, sp ? sp.team.map((t) => t.userId) : []);
  const scheduleClient = useSchedule(sp ? { space: sp.id, lane: 'client' } : null, peopleHere);
  const side = <ClientList live={live} current={sp} onOpen={open} waits={waits} onNew={() => setNewClient(true)} />;

  if (!sp) {
    return (
      <Shell active="clients" side={side}>
        <MainHeader title="Clients" sub="One space per client" />
        <div className="pg">
          {live.ready ? (
            <div className="empty">
              <b style={{ display: 'block', fontSize: 17, color: 'var(--ink)' }}>No clients yet</b>
              Each client gets their own space: a Client chat they can see, Team notes they never do, and a short getting-started checklist.
              <br />
              <br />
              <NewClientButton className="btn pri" onNew={() => setNewClient(true)}>
                <Ic n="plus" size={14} /> New client
              </NewClientButton>
            </div>
          ) : (
            <p className="sub">Loading…</p>
          )}
          <HowSpacesWork />
        </div>
        {newDialog}
      </Shell>
    );
  }

  const clients = sp.people;
  const joined = clients.filter((p) => p.userId);
  const readers = namesOf(joined.length ? joined : clients);
  const team = tab === 'Team notes';
  const lane = team ? 'team' : 'client';
  const key = laneKey(sp.id, lane);
  const feed: FeedRef = { get: (d) => ((d.lc ||= {})[key] ||= []), where: sp.code, clientVisible: !team };
  const teamKeys = sp.team.map((t) => (t.userId === live.me ? 'AH' : t.userId)) as PersonKey[];
  const clientKeys = joined.map((p) => p.userId as PersonKey);
  const prog = progress(sp);
  const approvers: Approver[] = sp.people.filter((p) => p.role === 'approver' && p.userId).map((p) => ({ userId: p.userId!, name: personName(p) }));
  const waiting = (appr.list ?? []).filter((a) => a.status === 'requested');

  const tabBadge = (t: ClientTab) =>
    t === 'Status' && sp.status === 'onboarding' && prog.total > 0 ? (
      <span className="badge">{`${prog.done}/${prog.total}`}</span>
    ) : t === 'Approvals' && waiting.length > 0 ? (
      <span className="badge gold">{waiting.length}</span>
    ) : null;
  const tabs = <SpaceTabs tabs={TABS} tab={tab} setTab={setTab} badge={tabBadge} />;
  const sees = clients.length > 1 || !clients.length ? 'see' : 'sees';
  const handle = channelHandle(sp.name, sp.project);
  // still to join: open invitations (Add people), plus people listed before invitations existed who haven't signed in
  const openInvites = (invites.list ?? []).filter((i) => i.status === 'pending');
  const toJoin = pending(sp).length + openInvites.length;
  // Slack's "Only visible to you" nudge: someone is invited and nothing has been said in Client chat yet
  const nudge = toJoin > 0 && !(s.lc?.[laneKey(sp.id, 'client')]?.length ?? 0) ? <ConnectHint spaceId={sp.id} /> : null;

  let body: React.ReactNode;
  if (tab === 'Client chat' || team) {
    body = (
      <>
        <Feed
          key={key}
          feed={feed}
          banner={
            team ? (
              <SpaceHint id={sp.id + ':team'} tone="v" icon="lock">
                <b>Private to your team.</b> {readers} never {clients.length > 1 || !clients.length ? 'see' : 'sees'} Team notes.
              </SpaceHint>
            ) : (
              <>
                <SpaceHint id={sp.id + ':client'} tone="gold" icon="eye">
                  <b>{readers}</b> {sees} everything in #{handle}
                  {toJoin ? ` (${toJoin} still to join)` : ''}. For internal talk, use{' '}
                  <button type="button" className="linkbtn" onClick={() => setTab('Team notes')}>
                    Team notes
                  </button>
                  .
                </SpaceHint>
                {nudge}
              </>
            )
          }
          empty={
            team ? (
              <ConvStart mark={<Ic n="lock" size={22} />} title={<>Team notes for {sp.name}</>}>
                Only your team sees this; {readers} never {clients.length > 1 || !clients.length ? 'do' : 'does'}. Plan the work, share drafts and agree on replies before they go to the client.
              </ConvStart>
            ) : (
              <ConvStart
                mark={<SpaceMark sp={sp} size={52} />}
                title={<>Start the conversation with {sp.name}</>}
                actions={
                  <>
                    {!clients.length && !openInvites.length && (
                      <button type="button" className="btn sm pri" onClick={() => setAdding(true)}>
                        <AddPeopleIc size={14} /> Add people
                      </button>
                    )}
                    <button type="button" className="btn sm" onClick={() => setScheduling(true)}>
                      <Ic n="calendar" size={14} /> Schedule a call
                    </button>
                    <button type="button" className="btn sm" onClick={() => setTab('Team notes')}>
                      <Ic n="lock" size={14} /> Open Team notes
                    </button>
                  </>
                }
              >
                <b>{readers}</b> {sees} everything in #{handle}
                {toJoin ? ` (${toJoin} still to join)` : ''}. Say hello, share a file or book a first call.
              </ConvStart>
            )
          }
        />
        {team ? (
          <Composer
            key={'team' + sp.id}
            placeholder="Note for the team…"
            note={<>Team notes · only your team</>}
            people={teamKeys}
            onSend={(t) => live.send(sp.id, 'team', t)}
            onAttach={attachTeam}
            onSchedule={scheduleTeam}
          />
        ) : (
          <Composer
            key={'client' + sp.id}
            placeholder={`Message ${sp.name}…`}
            gold
            note={
              <>
                Visible to <b>{readers}</b>
              </>
            }
            people={[...clientKeys, ...teamKeys]}
            onSend={(t) => {
              toast('Sent to ' + readers);
              return live.send(sp.id, 'client', t);
            }}
            onAttach={attachClient}
            onSchedule={scheduleClient}
          />
        )}
      </>
    );
  } else if (tab === 'Status') {
    const w = waitFor(waits.get(sp.id), sp.replyTarget, tzLabel);
    const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
    body = (
      <>
        <div className="pg" style={{ paddingBottom: 0 }}>
          <div className="stats">
            {(
              [
                [prog.total ? pct + '%' : '—', 'checklist complete'],
                [nextMeeting ? dayLabel(new Date(nextMeeting.startsAt)) + ' ' + clock(new Date(nextMeeting.startsAt), null) : '—', 'next meeting'],
                ...(SHOW_APPROVALS ? [[String(waiting.length), waiting.length === 1 ? 'open approval' : 'open approvals']] : []),
                [w ? w.label : 'replied', w ? 'client waiting' : 'reply timer'],
              ] as [string, string][]
            ).map(([a, b]) => (
              <div key={b} className="stat" style={b === 'client waiting' && w?.over ? { color: 'var(--red)' } : undefined}>
                <b>{a}</b>
                <span>{b}</span>
              </div>
            ))}
          </div>
        </div>
        <Checklist live={live} sp={sp} onEdit={() => setSettings('Checklist')} />
      </>
    );
  } else if (tab === 'Approvals') {
    body = (
      <ApprovalsTab
        space={sp.id}
        list={appr.list}
        reload={appr.reload}
        me={live.me}
        team
        approvers={approvers}
        pendingApprovers={sp.people.filter((p) => p.role === 'approver' && !p.userId).map(firstName)}
        onOpenMessage={(id) => {
          setTab('Client chat');
          flashMessage(toUiId(id));
        }}
      />
    );
  } else if (tab === 'Files') {
    body = (
      <div className="pg">
        <SpaceFiles space={sp.id} me={live.me} lanes />
      </div>
    );
  } else if (tab === 'Pins') {
    const pinnedHere = (['client', 'team'] as const).reduce((n, l) => n + (s.lc?.[laneKey(sp.id, l)] ?? []).filter((m) => m.kind === 'msg' && m.pinned).length, 0);
    body = (
      <div className="pg">
        <PinsList target={{ space: sp.id }} me={live.me} where={'this space'} reloadKey={pinnedHere} />
      </div>
    );
  } else {
    body = <PeopleTab live={live} sp={sp} onManageTeam={() => setSettings('Team')} invites={invites} onAdd={() => setAdding(true)} />;
  }

  const pane = ui.paneOpen ? (
    <Pane title="In this client space" className="sp-pane cs-pane" onClose={() => setPane(false)}>
      <section className="cs-sec" aria-labelledby="cs-people">
        <h4 className="cs-lbl" id="cs-people">
          People <span className="cs-n">{clients.length + teamKeys.length}</span>
        </h4>
        <div className="ppl cs-ppl">
          {clients.map((p) => (
            <div key={p.id}>
              {p.userId ? <Avatar k={p.userId} size={28} presence /> : <span className="av cs-av0" style={{ width: 28, height: 28, fontSize: 12 }}>{firstName(p)[0]?.toUpperCase()}</span>}
              <span>
                <b>
                  {personName(p)} <span className="cs-role">Client</span>
                </b>
                <small>
                  {p.role}
                  {p.userId ? <SeenText id={p.userId} prefix=" · " /> : ' · invited'}
                </small>
              </span>
            </div>
          ))}
          {teamKeys.map((k, i) => (
            <div key={k}>
              <Avatar k={k} size={28} presence />
              <span>
                <b>{nameOf(k)}</b>
                <small>
                  team{sp.team[i]?.isLead ? ' · lead' : ''}
                  <SeenText id={k} prefix=" · " />
                </small>
              </span>
            </div>
          ))}
        </div>
        {isOrgAdmin(s) && (
          <button type="button" className="linkbtn cs-link" onClick={() => setSettings('Team')}>
            Manage your team on this client
          </button>
        )}
      </section>
      {(() => {
        const w = waitFor(waits.get(sp.id), sp.replyTarget, tzLabel);
        return (
          <section className="cs-sec" aria-labelledby="cs-reply">
            <h4 className="cs-lbl" id="cs-reply">
              Reply target
            </h4>
            <div className={'cs-reply ' + (w ? (w.over ? 'late' : 'wait') : 'ok')} role="status">
              <span className="cs-dot" aria-hidden="true" />
              <div>
                <b>
                  {sp.replyTarget}
                  <span className="cs-st">{w ? (w.over ? ' · overdue' : ' · waiting') : ' · on track'}</span>
                </b>
                <small>
                  {w
                    ? `${readers} ${clients.length > 1 ? 'have' : 'has'} waited ${w.label} (working hours). The timer stops when anyone on the team replies in Client chat.`
                    : waits.get(sp.id)?.lastReply
                      ? 'Replied. Nobody is waiting.'
                      : 'Nobody is waiting. Shown to ' + readers + ' in their space.'}
                </small>
              </div>
            </div>
          </section>
        );
      })()}
      {((SHOW_APPROVALS && waiting.length > 0) || (sp.status === 'onboarding' && prog.total > 0)) && (
        <section className="cs-sec" aria-labelledby="cs-open">
          <h4 className="cs-lbl" id="cs-open">
            Open items
          </h4>
          {SHOW_APPROVALS && waiting.length > 0 && (
            <button type="button" className="cs-card" onClick={() => setTab('Approvals')}>
              <span className="cs-card-t">
                <b>Waiting for approval</b>
                <span className="cs-n">{waiting.length}</span>
              </span>
              {waiting.slice(0, 3).map((a) => (
                <small key={a.id}>
                  {a.title} · {PEOPLE[a.approver]?.name ?? 'client'}
                </small>
              ))}
              <span className="cs-card-a">
                Open approvals <Ic n="chevron" size={13} />
              </span>
            </button>
          )}
          {sp.status === 'onboarding' && prog.total > 0 && (
            <button type="button" className="cs-card" onClick={() => setTab('Status')}>
              <span className="cs-card-t">
                <b>Onboarding</b>
                <span className="cs-n">{`${prog.done}/${prog.total}`}</span>
              </span>
              <span className="cs-card-a">
                Open checklist <Ic n="chevron" size={13} />
              </span>
            </button>
          )}
        </section>
      )}
      <button type="button" className="btn pri cs-cta" onClick={() => setScheduling(true)}>
        <Ic n="calendar" /> Schedule a call
      </button>
    </Pane>
  ) : undefined;

  return (
    <Shell active="clients" side={side} pane={pane}>
      <MainHeader
        title={sp.name}
        sub={`Shared with ${sp.name} · #${handle}${sp.status === 'onboarding' ? ' · onboarding' : ''}`}
        right={
          <>
            <span className="stack hide-m">
              {clientKeys.slice(0, 3).map((k) => (
                <Avatar key={k} k={k} size={26} />
              ))}
            </span>
            <button type="button" className="btn sm" onClick={() => setAdding(true)} title={`Add people to #${handle}`} aria-label="Add people">
              <AddPeopleIc /> <span className="hide-m hide-n">Add people</span>
            </button>
            <button type="button" className="btn sm" onClick={() => setScheduling(true)} title="Schedule a call" aria-label="Schedule a call">
              <Ic n="calendar" /> <span className="hide-m hide-n">Schedule</span>
            </button>
            <button
              type="button"
              className={'btn sm' + (ui.paneOpen ? ' on' : '')}
              onClick={() => setPane(!ui.paneOpen)}
              aria-label="Space details"
              aria-pressed={ui.paneOpen}
              title={ui.paneOpen ? 'Hide space details' : 'Show space details'}
            >
              <Ic n="panel" />
            </button>
            {/* the rest, in one menu: AI catch-up on the open lane, the space's AI agents, and the client's settings */}
            <HeaderMore>
              <SpaceCatchUp space={sp.id} lane={lane} name={sp.name} className="hx-item" />
              <SpaceAgentsButton space={sp.id} ws={live.orgId} onOpen={() => setSettings('AI agents')} className="hx-item" />
              <button type="button" className="btn sm hx-item" onClick={() => setSettings('General')} title="Name, team, checklist, archive">
                <Ic n="settings" /> <span>Client settings</span>
              </button>
            </HeaderMore>
          </>
        }
        below={tabs}
      />
      {body}
      {scheduling && (
        <ScheduleDialog
          sp={sp}
          spaces={live.spaces}
          me={live.me}
          onClose={() => setScheduling(false)}
          onScheduled={(toClient) => setTab(toClient ? 'Client chat' : 'Team notes')}
        />
      )}
      {newDialog}
      {adding && (
        <ConnectInvite
          spaceId={sp.id}
          handle={handle}
          agency={s.ws.name || 'your agency'}
          agencyLogo={s.ws.logo}
          onClose={() => setAdding(false)}
          onSent={() => invites.reload()}
          onManage={manageInvites}
        />
      )}
      {settings && <SpaceSettings live={live} sp={sp} tab={settings} onClose={() => setSettings(null)} onArchived={() => setSettings(null)} />}
    </Shell>
  );
}

function HowSpacesWork() {
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <div className="ct">
        <b>How client spaces work</b>
      </div>
      <small style={{ color: 'var(--mu)', lineHeight: 1.7 }}>
        <b>Client chat</b> · the client sees every message here.
        <br />
        <b>Team notes</b> · only your team. The client never sees it.
        <br />
        <b>Onboarding</b> · steps the client completes in their space.
        <br />
        <b>Reply target</b> · how quickly your team aims to reply, shown to the client.
      </small>
    </div>
  );
}

/** The onboarding checklist (team view: both sides; client view: only their steps). */
function Checklist({ live, sp, client, onEdit }: { live: LiveClients; sp: Space; client?: boolean; /** team: opens Space settings → Checklist */ onEdit?: () => void }) {
  const { toast } = useSeek();
  const steps = client ? sp.steps.filter((x) => x.side === 'client') : sp.steps;
  const done = steps.filter((x) => x.doneAt).length;
  const next = steps.find((x) => !x.doneAt);
  return (
    <div className="pg">
      <div className="card">
        <div className="ct">
          <b>{client ? 'Getting started' : 'Onboarding'}</b>
          <span className={'tag ' + (done === steps.length && steps.length ? 'ok' : 'gold')}>{`${done} of ${steps.length} done`}</span>
          {!client && onEdit && (
            <button type="button" className="btn sm" onClick={onEdit}>
              <Ic n="edit" size={14} /> {steps.length ? 'Edit checklist' : 'Add steps'}
            </button>
          )}
        </div>
        {!client && (
          <small style={{ color: 'var(--mu)' }}>
            {sp.status === 'active'
              ? 'All steps are done. This client space is now ongoing.'
              : next
                ? `Next: ${next.title} · ${next.side === 'client' ? 'on the client' : 'on your team'}`
                : 'No steps yet. Add the things the client or your team must do to get started, and track them here.'}
          </small>
        )}
        {!steps.length && client && <small style={{ color: 'var(--sb)' }}>No steps for this client.</small>}
        {steps.map((x, i) => {
          const mine = client ? x.side === 'client' : true;
          return (
            <div key={x.id} className="trow" style={{ alignItems: 'center' }}>
              <div>
                <b style={{ textDecoration: x.doneAt ? 'line-through' : undefined, color: x.doneAt ? 'var(--sb)' : undefined }}>
                  {i + 1}. {x.title}
                </b>
                <small>
                  {x.detail || (x.side === 'client' ? 'client step' : 'team step')}
                  {x.doneAt ? ' · done ' + new Date(x.doneAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}
                </small>
              </div>
              {!client && <span className={'tag' + (x.side === 'client' ? ' gold' : '')}>{x.side}</span>}
              {mine && x.kind !== 'profile' && (
                <button
                  type="button"
                  className={'btn sm' + (x.doneAt ? '' : client ? ' gold' : ' pri')}
                  onClick={async () => {
                    await live.tick(x.id, !x.doneAt);
                    toast(x.doneAt ? 'Marked as not done' : 'Done');
                  }}
                >
                  {x.doneAt ? 'Undo' : 'Mark done'}
                </button>
              )}
              {x.kind === 'profile' && <span className={'tag' + (x.doneAt ? ' ok' : '')}>{x.doneAt ? <><Ic n="check" size={12} /> Done</> : 'When they sign in'}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * People at the client: who joined (role, channel permission, remove), the channel's invitations (Add people,
 * resend, revoke) and your team on this client. People listed before invitations existed and not signed in yet
 * keep their old Resend.
 */
/**
 * A ⋯ button that opens a small menu of less-used header actions. The menu stays mounted while closed (only hidden),
 * so a dialog an item opens (Catch up) stays open after the menu closes. On phones the header's own ⋯ already lists
 * the actions, so there the items sit in that list directly.
 */
function HeaderMore({ children, label, className = '' }: { children: React.ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  // a labelled menu sits in a tab strip that scrolls (and would clip it): placed on the page instead, under its button
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (label && r) setAt({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 220) });
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className={'hx ' + className} ref={ref}>
      {label ? (
        <button type="button" className={'tb hx-tab' + (open ? ' on' : '')} onClick={toggle} aria-expanded={open}>
          {label} <Ic n="caret" size={14} />
        </button>
      ) : (
        <button type="button" className={'btn sm hx-btn' + (open ? ' on' : '')} onClick={() => setOpen((o) => !o)} aria-label="More" aria-expanded={open} title="More">
          <Ic n="more" />
        </button>
      )}
      <div className={'hx-pop' + (open ? ' open' : '')} style={label && at ? { position: 'fixed', top: at.top, left: at.left, right: 'auto' } : undefined} role="menu" onClick={(e) => (e.target as HTMLElement).closest('button') && setOpen(false)}>
        {children}
      </div>
    </div>
  );
}

function PeopleTab({
  live,
  sp,
  onManageTeam,
  invites,
  onAdd,
}: {
  live: LiveClients;
  sp: Space;
  onManageTeam: () => void;
  invites: { list: ChannelInvite[] | null; reload: () => void };
  onAdd: () => void;
}) {
  const { s, toast } = useSeek();
  const [ask, confirmDialog] = useConfirm();
  // only owners and admins choose who is on this client (migration 43)
  const admin = isOrgAdmin(s);
  const keyOf = (id: string) => (id === live.me ? 'AH' : id) as PersonKey;
  const total = sp.people.length + sp.team.length;
  return (
    <div className="pg ppl-tab">
      <header className="ppl-head">
        <div>
          <h2>Members</h2>
          <p>
            {total} {total === 1 ? 'person' : 'people'} in this channel
          </p>
        </div>
        <div className="ppl-head-act">
          <button type="button" className="btn sm pri" onClick={onAdd}>
            <AddPeopleIc size={14} /> Invite {sp.name}
          </button>
          {admin && (
            <button type="button" className="btn sm" onClick={onManageTeam}>
              <Ic n="users" size={14} /> Add teammates
            </button>
          )}
        </div>
      </header>

      <div className="ppl-sec">
        <b>From {sp.name}</b>
        <span>{sp.people.length}</span>
      </div>
      {!sp.people.length && <p className="ppl-empty">Nobody from {sp.name} has joined yet.</p>}
      <div className="ppl-grid">
        {sp.people.map((p) => (
          <div key={p.id} className="ppl-card">
            {p.userId ? <Avatar k={keyOf(p.userId)} size={56} /> : <span className="av ppl-init">{personName(p).slice(0, 1).toUpperCase()}</span>}
            <b>{personName(p)}</b>
            <small>{p.email}</small>
            <span className={'ppl-badge' + (p.userId ? ' client' : ' wait')}>{p.userId ? 'Client' : 'Invited'}</span>
            <div className="ppl-card-act">
              {!p.userId && (
                <button type="button" className="btn sm" onClick={async () => toast(await live.resend(sp.id, p.email))}>
                  Resend
                </button>
              )}
              <button
                type="button"
                className="btn sm ghost"
                aria-label={'Remove ' + personName(p)}
                onClick={async () => {
                  if (!(await ask({ title: `Remove ${personName(p)}?`, body: `They are signed out of ${sp.name} at once. Their messages stay in the record.`, confirm: 'Remove', danger: true }))) return;
                  const err = await live.remove(p.id);
                  toast(err ?? personName(p) + ' removed');
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="ppl-sec">
        <b>Your team</b>
        <span>{sp.team.length}</span>
      </div>
      {!sp.team.length && <p className="ppl-empty">Nobody from your team is on this client yet.</p>}
      <div className="ppl-grid">
        {sp.team.map((t) => {
          const k = keyOf(t.userId);
          return (
            <div key={t.userId} className="ppl-card">
              <Avatar k={k} size={56} presence />
              <b>
                {nameOf(k)}
                {k === 'AH' && <span className="ppl-you"> (you)</span>}
              </b>
              <small>
                <SeenText id={k} />
              </small>
              <span className={'ppl-badge' + (t.isLead ? ' lead' : '')}>{t.isLead ? 'Lead' : 'Team'}</span>
            </div>
          );
        })}
      </div>

      <ChannelInvitations id="cx-invites" list={invites.list} reload={invites.reload} client={sp.name} />
      {confirmDialog}
    </div>
  );
}

function LiveMeetings({ live }: { live: LiveClients }) {
  const { s, update, setUI } = useSeek();
  const router = useRouter();
  const sp = live.spaces.find((x) => x.id === s.cs) ?? live.spaces[0] ?? null;
  const [list, setList] = useState<Upcoming[] | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void upcomingMeetings({ ws: live.side === 'team' ? live.orgId : null }).then((l) => alive && setList(l ?? []));
    return () => {
      alive = false;
    };
  }, [tick]);
  const openSpace = (id: string, toClient: boolean) => {
    update((d) => {
      d.cs = id;
      d.cTab = toClient ? 'Client chat' : 'Team notes';
    });
    router.push(ROUTES.clients);
  };
  return (
    <Shell
      active="meetings"
      side={
        <ClientList
          live={live}
          current={sp}
          onOpen={(id) => {
            update((d) => {
              d.cs = id;
            });
            setUI({ sideOpen: false });
          }}
        />
      }
    >
      <MainHeader
        title="Meetings"
        sub="Calls with your clients, in your time"
        right={
          sp ? (
            <button type="button" className="btn sm pri" onClick={() => setScheduling(true)}>
              <Ic n="calendar" /> Schedule a meeting
            </button>
          ) : undefined
        }
      />
      <div className="pg">
        {!list ? (
          <p className="sub">Loading…</p>
        ) : !list.length ? (
          <div className="empty">
            <b style={{ display: 'block', fontSize: 17, color: 'var(--ink)' }}>No meetings coming up</b>
            {sp ? 'Press Schedule a meeting and pick the client. The invite is posted in their Client chat with a calendar file.' : 'Add a client first, then schedule calls with them here.'}
          </div>
        ) : (
          <div className="flist">
            {list.map((m) => {
              const d = new Date(m.startsAt);
              const end = new Date(d.getTime() + m.minutes * 60e3);
              return (
                <div key={m.id} className="frow">
                  <span className="av" style={{ width: 36, height: 36, borderRadius: 9, background: m.color, fontSize: 13, flex: 'none' }}>
                    {m.code}
                  </span>
                  <span className="x">
                    <b>{m.title}</b>
                    <small>
                      {dayLabel(d)} {clock(d, null)}–{clock(end, null)} · {m.space} · {toolName(m.tool)}
                      {m.toClient ? '' : ' · team only'}
                    </small>
                  </span>
                  {m.link.startsWith('https://') && (
                    <a className="btn sm pri" href={m.link} target="_blank" rel="noopener noreferrer">
                      Join
                    </a>
                  )}
                  <button type="button" className="btn sm" onClick={() => openSpace(m.spaceId, m.toClient)}>
                    Open
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {scheduling && sp && (
        <ScheduleDialog
          sp={sp}
          spaces={live.spaces}
          me={live.me}
          onClose={() => setScheduling(false)}
          onScheduled={() => setTick((t) => t + 1)}
        />
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- the client's own view

type PortalTab = 'start' | 'chat' | 'status' | 'approvals' | 'files' | 'pins' | 'calls' | 'settings';
/** The channel's tabs under its header, like Slack's (Home and Settings are in the sidebar). */
/** tabs the client finds under More (the open one also shows in the strip) */
const PORTAL_MORE: PortalTab[] = ['pins', 'status'];
const CHANNEL_TABS: [PortalTab, string][] = ([
  ['chat', 'Messages'],
  ['files', 'Files'],
  ['pins', 'Pins'],
  ['approvals', 'Approvals'],
  ['calls', 'Calls'],
  ['status', 'Status'],
] as [PortalTab, string][]).filter(([k]) => SHOW_APPROVALS || k !== 'approvals');

function ClientPortal({ live }: { live: LiveClients }) {
  const { s, update, setUI, toast } = useSeek();
  const [tab, setTab] = useState<PortalTab>('start');
  const [ask, confirmDialog] = useConfirm();
  const sp = live.spaces.find((x) => x.id === s.cs) ?? live.spaces[0] ?? null;
  const me = sp?.people.find((p) => p.userId === live.me) ?? null;
  const canWrite = !!me && me.role !== 'viewer';
  const agency = s.ws.name || 'your agency';
  const appr = useApprovals(sp?.id ?? null);
  const attach = useAttach(sp && canWrite ? { space: sp.id, lane: 'client' } : null);
  const mineWaiting = (appr.list ?? []).filter((a) => a.status === 'requested' && a.approver === live.me).length;
  // the space's calls (upcoming and past); undefined while loading
  const calls = useSpaceCalls(sp?.id ?? null);
  const nextCall = calls ? (calls.upcoming[0] ?? null) : undefined;
  const [focusAppr, setFocusAppr] = useState<number | null>(null);
  // a notification about an approval opens the Approvals tab
  useEffect(() => {
    if (s.cTab === 'Approvals') {
      if (SHOW_APPROVALS) setTab('approvals');
      update((d) => {
        d.cTab = 'Client chat';
      });
    }
  }, [s.cTab]); // eslint-disable-line react-hooks/exhaustive-deps
  // /clients?tab=settings (the link in reminder emails) opens Settings
  useEffect(() => {
    if (new URLSearchParams(location.search).get('tab') === 'settings') setTab('settings');
  }, []);

  // the profile step is done once they've signed in and set up their profile
  const profileStep = sp?.steps.find((x) => x.kind === 'profile' && !x.doneAt)?.id;
  useEffect(() => {
    if (profileStep && live.ready) void live.tick(profileStep, true);
  }, [profileStep, live.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (t: PortalTab) => {
    setTab(t);
    if (t !== 'approvals') setFocusAppr(null);
    setUI({ sideOpen: false });
  };
  /** Opens one approval (from "Waiting for you" or Project status). */
  const openApproval = (id: number) => {
    setTab('approvals');
    setFocusAppr(id);
    setUI({ sideOpen: false });
  };
  const prog = sp ? progress(sp, 'client') : { done: 0, total: 0 };
  // a simple invite has no getting-started checklist: open straight on the conversation (once; Home stays in the
  // sidebar for "Waiting for you")
  const noSteps = !!sp && live.ready && prog.total === 0;
  const landed = useRef(false);
  useEffect(() => {
    if (!sp || !live.ready || landed.current) return;
    landed.current = true;
    if (noSteps && tab === 'start') setTab('chat');
  }, [sp, live.ready, noSteps, tab]);
  const startLabel = prog.total > prog.done ? 'Getting started' : 'Home';
  const agencyMark = <OrgMark name={agency} logo={s.ws.logo} size={30} />;
  // a client inviting their own coworkers (only with "Post and invite"; a missing value counts as allowed)
  const [inviting, setInviting] = useState(false);
  const inChannel = CHANNEL_TABS.some(([k]) => k === tab);

  // Like Slack for someone from another company: the agency on top (their "workspace"), the shared channels they're
  // in, then their own Home and Settings.
  const side = (
    <Sidebar title={agency} sub={live.spaces.length === 1 ? '1 shared channel' : `${live.spaces.length} shared channels`}>
      <div className="cagency">
        <OrgMark name={agency} logo={s.ws.logo} size={36} />
        <span>
          <b>{agency}</b>
          <small>Your agency on Seek</small>
        </span>
      </div>
      <div className="sg lbl">Channels</div>
      {live.spaces.length ? (
        live.spaces.map((x) => {
          const on = x.id === sp?.id && inChannel;
          const n = x.id === sp?.id && tab === 'chat' ? 0 : (s.spUnread?.[laneKey(x.id, 'client')] ?? 0);
          return (
            <button
              key={x.id}
              type="button"
              className={'si cx-chan' + (on ? ' on' : '') + (n ? ' unread' : '')}
              aria-current={on ? 'page' : undefined}
              onClick={() => {
                update((d) => {
                  d.cs = x.id;
                });
                open(inChannel && x.id === sp?.id ? tab : 'chat');
              }}
            >
              <span className="h">
                <Ic n="hash" size={14} />
              </span>
              <span className="x">
                <b>{channelHandle(x.name, x.project)}</b>
              </span>
              {n > 0 && (
                <span className="badge">
                  {n > 99 ? '99+' : n}
                  <span className="sr-only"> unread</span>
                </span>
              )}
            </button>
          );
        })
      ) : (
        <div className="si" style={{ cursor: 'default' }}>
          <span className="x">
            <small>{live.ready ? 'No channels yet' : 'Loading…'}</small>
          </span>
        </div>
      )}
      <div className="sg lbl">Your space</div>
      {(
        [
          ['start', startLabel, prog.total > prog.done ? `${prog.done}/${prog.total}` : ''],
          ['settings', 'Settings', ''],
        ] as [PortalTab, string, string][]
      ).map(([k, l, b]) => (
        <button key={k} type="button" className={'si' + (tab === k ? ' on' : '')} aria-current={tab === k ? 'page' : undefined} onClick={() => open(k)}>
          <span className="h">
            <Ic n={k === 'settings' ? 'settings' : 'list'} size={14} />
          </span>
          <span className="x">
            <b>{l}</b>
          </span>
          {b && <span className="tag">{b}</span>}
        </button>
      ))}
    </Sidebar>
  );

  if (!sp) {
    // left every channel (or none yet): a calm place to start from
    if (live.ready && !live.spaces.length)
      return (
        <Shell active="clients" side={null} wide rail={<ClientRail />}>
          <div className="pg">
            <div className="empty cx-none">
              <b>You’re not in any client channels</b>
              <p>When an agency invites you to a channel, it shows up here. You can also run your own agency on Seek.</p>
              <div className="cx-none-b">
                <button type="button" className="btn pri" onClick={setUpAgency}>
                  Set up your own agency
                </button>
                <button type="button" className="btn ghost" onClick={() => void signOut().then(() => location.assign(ROUTES.signin))}>
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </Shell>
      );
    return (
      <Shell active="clients" side={side} rail={<ClientRail />}>
        <MainHeader title="Your project" sub={agency} mark={agencyMark} />
        <div className="pg">
          <div className="empty">{live.ready ? 'You aren’t in a shared channel yet. Use the link in your invitation email.' : 'Loading…'}</div>
        </div>
      </Shell>
    );
  }
  const handle = channelHandle(sp.name, sp.project);

  /** Leave this channel (like leaving a Slack Connect channel): then the agency's next channel, your own workspace,
   * another agency, or the empty state. A full load, so everything is read again for where you land. */
  const leave = async () => {
    if (!(await ask({ title: `Leave #${handle}?`, body: `You won’t get new messages from ${agency} here. They can invite you again.`, confirm: 'Leave', danger: true }))) return;
    const err = await leaveClientSpace(sp.id);
    if (err) return toast(err);
    toast(`You left #${handle}`);
    const fresh = await currentAccount(true).catch(() => null);
    if (!fresh) return location.assign(ROUTES.clients);
    const tile = (s.clientOrgs ?? []).find((g) => g.spaces.includes(sp.id))?.id;
    const here = fresh.clientSpaces.find((c) => (tile ? agencyKey(c) === tile : c.agency === agency));
    if (here) {
      preferClientView({ agency: agencyKey(here), space: here.id });
      return location.assign(ROUTES.clients);
    }
    if (fresh.workspace) {
      preferClientView(null);
      return location.assign(ROUTES.channels);
    }
    const next = fresh.clientSpaces[0];
    preferClientView(next ? { agency: agencyKey(next), space: next.id } : null);
    location.assign(ROUTES.clients);
  };

  const team = sp.team.map((t) => t.userId as PersonKey);
  const others = sp.people.filter((p) => p.userId && p.userId !== live.me).map((p) => p.userId as PersonKey);
  const key = laneKey(sp.id, 'client');
  const feed: FeedRef = { get: (d) => ((d.lc ||= {})[key] ||= []), where: sp.code, clientVisible: true };
  const replyLine = `The ${agency} team replies within ${sp.replyTarget}.`;

  let body: React.ReactNode;
  if (tab === 'chat') {
    body = (
      <>
        <Feed
          key={key}
          feed={feed}
          banner={
            <>
              <WaitingBanner approvals={SHOW_APPROVALS ? appr.list : []} me={live.me} next={nextCall} onOpenApprovals={() => open('approvals')} />
              <div className="fnote gold">
                <Ic n="clock" size={12} /> {replyLine}
              </div>
            </>
          }
          empty={
            <ConvStart mark={<OrgMark name={agency} logo={s.ws.logo} size={52} />} title={<>Say hello to the {agency} team</>}>
              Ask a question, share a file or check what’s next. {replyLine}
            </ConvStart>
          }
        />
        {canWrite ? (
          <Composer key={'c' + sp.id} placeholder={`Message the ${agency} team…`} people={[...team, ...others]} onSend={(t) => live.send(sp.id, 'client', t)} onAttach={attach} />
        ) : (
          <div className="banner">You can read this conversation. Ask the team if you need to write here.</div>
        )}
      </>
    );
  } else if (tab === 'approvals') {
    body = (
      <ApprovalsTab
        space={sp.id}
        list={appr.list}
        reload={appr.reload}
        me={live.me}
        team={false}
        approvers={[]}
        focus={focusAppr}
        onOpenMessage={(id) => {
          open('chat');
          flashMessage(toUiId(id));
        }}
      />
    );
  } else if (tab === 'calls') {
    body = (
      <div className="pg">
        <UpcomingCalls space={sp.id} />
      </div>
    );
  } else if (tab === 'settings') {
    body = (
      <div className="pg csset dk">
        <ClientSettings agency={agency} />
        <section className="sgrp">
          <header>
            <h3>Sound</h3>
          </header>
          <div className="sbox pad">
            <SoundSettings bare />
          </div>
        </section>
      </div>
    );
  } else if (tab === 'pins') {
    body = (
      <div className="pg">
        <PinsList target={{ space: sp.id, lane: 'client' }} me={live.me} where={'your conversation'} canUnpin={false} />
      </div>
    );
  } else if (tab === 'files') {
    body = (
      <div className="pg">
        <SpaceFiles space={sp.id} me={live.me} />
      </div>
    );
  } else if (tab === 'status') {
    body = <ClientStatus sp={sp} approvals={SHOW_APPROVALS ? appr.list : []} calls={calls} onOpenSteps={() => open('start')} onOpenApproval={openApproval} />;
  } else {
    body = (
      <>
        <div className="pg" style={{ paddingBottom: 0 }}>
          <div>
            <h2 style={{ margin: '0 0 4px' }}>Welcome{me?.name ? ', ' + firstName(me) : ''}</h2>
            <p style={{ margin: 0, color: 'var(--mu)' }}>
              {prog.total > prog.done ? `A few quick steps so the ${agency} team can get started. Your progress saves as you go.` : `Your project with ${agency}, all in one place.`}
            </p>
          </div>
          <WaitingForYou approvals={SHOW_APPROVALS ? appr.list : []} me={live.me} next={nextCall} onOpenApproval={openApproval} onOpenCalls={() => open('calls')} />
        </div>
        {prog.total > 0 && <Checklist live={live} sp={sp} client />}
        <div className="pg" style={{ paddingTop: 0 }}>
          <div className="card">
            <div className="ct">
              <b>Your team at {agency}</b>
            </div>
            <div className="ppl">
              {sp.team.map((t) => (
                <div key={t.userId}>
                  <Avatar k={t.userId} size={32} presence />
                  <span>
                    <b>{nameOf(t.userId)}</b>
                    <small>
                      {t.isLead ? 'your project lead' : 'team'}
                      <SeenText id={t.userId} prefix=" · " />
                    </small>
                  </span>
                </div>
              ))}
            </div>
            <small style={{ color: 'var(--mu)' }}>{replyLine}</small>
            <button type="button" className="btn gold" onClick={() => open('chat')}>
              Say hello
            </button>
          </div>
        </div>
      </>
    );
  }

  const members = [...team, ...others];
  // "Post and invite" (Slack Connect): they can add their own coworkers to this channel
  const mayInvite = !!me && me.canInvite !== false;
  const channelTabs = (
    <div className="tabs cx-tabs" role="tablist" aria-label={'#' + handle}>
      {CHANNEL_TABS.filter(([k]) => !PORTAL_MORE.includes(k) || tab === k).map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} className={'tb' + (tab === k ? ' on' : '')} onClick={() => open(k)}>
          {l}
          {k === 'approvals' && mineWaiting > 0 && (
            <span className="badge gold" title={mineWaiting + ' waiting for your approval'}>
              {mineWaiting}
            </span>
          )}
        </button>
      ))}
      {/* Pins and Status: under More, so the client sees Messages, Files and Calls */}
      <HeaderMore label="More" className="hx-tabs">
        {CHANNEL_TABS.filter(([k]) => PORTAL_MORE.includes(k)).map(([k, l]) => (
          <button key={k} type="button" role="menuitemradio" aria-checked={tab === k} className={'btn sm hx-item' + (tab === k ? ' on' : '')} onClick={() => open(k)}>
            <span>{l}</span>
          </button>
        ))}
      </HeaderMore>
    </div>
  );

  return (
    <Shell active="clients" side={side} rail={<ClientRail />}>
      <MainHeader
        mark={agencyMark}
        title={
          inChannel ? (
            <span className="cx-title">
              <Ic n="hash" size={17} />
              <span>{handle}</span>
            </span>
          ) : tab === 'settings' ? (
            'Settings'
          ) : (
            startLabel
          )
        }
        sub={
          inChannel ? (
            <span className="cx-shared">
              <Ic n="globe" size={13} label="Shared channel" />
              Shared with {agency}
            </span>
          ) : (
            `#${handle} · shared with ${agency}`
          )
        }
        right={
          <>
            <span className="stack hide-m" title={members.map((k) => nameOf(k)).join(', ')}>
              {members.slice(0, 3).map((k) => (
                <Avatar key={k} k={k} size={26} />
              ))}
              {members.length > 3 && <span className="cx-more">+{members.length - 3}</span>}
            </span>
            {mayInvite && (
              <button type="button" className="btn sm" onClick={() => setInviting(true)} title={`Invite your coworkers to #${handle}`} aria-label="Add people">
                <AddPeopleIc /> <span className="hide-m hide-n">Add people</span>
              </button>
            )}
            <ChannelMenu handle={handle} onLeave={() => void leave()} />
          </>
        }
        below={inChannel ? channelTabs : undefined}
      />
      {body}
      {inviting && <ConnectInvite client spaceId={sp.id} handle={handle} agency={agency} agencyLogo={s.ws.logo} onClose={() => setInviting(false)} />}
      {confirmDialog}
    </Shell>
  );
}

/** Every file shared in a client space that you can see (clients: only Client chat), newest first. */
function SpaceFiles({ space, me, lanes }: { space: string; me: string | null; lanes?: boolean }) {
  const { s } = useSeek();
  const [files, setFiles] = useState<SharedFile[] | null>(null);
  // reload when a message with files arrives in either lane
  const count = (['client', 'team'] as const).reduce((n, l) => n + (s.lc?.[laneKey(space, l)] ?? []).filter((m) => m.kind === 'msg' && m.files?.length).length, 0);
  useEffect(() => {
    let alive = true;
    void spaceFiles(space).then((f) => alive && setFiles(f ?? []));
    return () => {
      alive = false;
    };
  }, [space, count]);
  return (
    <FileList
      files={files}
      me={me}
      lanes={lanes}
      empty={lanes ? 'No files yet. Share one with the + button in Client chat (the client sees it) or Team notes (they never do).' : 'No files yet. Files you and the team share in the conversation show here.'}
    />
  );
}

/** The client's upcoming calls with the agency (only the ones sent to them), with Join and Add to calendar. */
function UpcomingCalls({ space }: { space: string }) {
  const { s } = useSeek();
  const [list, setList] = useState<Upcoming[] | null>(null);
  const msgs = s.lc?.[laneKey(space, 'client')]?.length ?? 0;
  useEffect(() => {
    let alive = true;
    void upcomingMeetings({ space }).then((l) => alive && setList((l ?? []).filter((m) => m.spaceId === space)));
    return () => {
      alive = false;
    };
  }, [space, msgs]);
  if (!list) return <p className="sub">Loading…</p>;
  if (!list.length) return <div className="empty">No calls booked. When the team schedules one with you, it shows here and in your conversation.</div>;
  return (
    <div className="flist">
      {list.map((m) => {
        const d = new Date(m.startsAt);
        const end = new Date(d.getTime() + m.minutes * 60e3);
        return (
          <div key={m.id} className="frow">
            <span className="av" style={{ width: 36, height: 36, borderRadius: 9, background: 'var(--v)', fontSize: 16, flex: 'none' }}>
              <Ic n="calendar" />
            </span>
            <span className="x">
              <b>{m.title}</b>
              <small>
                {dayLabel(d)} {clock(d, null)}–{clock(end, null)} (your time) · {toolName(m.tool)}
              </small>
            </span>
            {m.link.startsWith('https://') && (
              <a className="btn sm pri" href={m.link} target="_blank" rel="noopener noreferrer">
                Join
              </a>
            )}
            <button
              type="button"
              className="btn sm"
              onClick={() => downloadIcs({ id: m.id, title: m.title, starts_at: m.startsAt, duration: m.minutes, tool: m.tool, link: m.link, agenda: '' }, s.ws.name || 'Seek')}
            >
              Add to calendar
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The client's own settings: their name and title, how often they get email, desktop alerts, sign out. */
function ClientSettings({ agency }: { agency: string }) {
  const { s, update, toast } = useSeek();
  const [name, setName] = useState(s.me.name);
  const [title, setTitle] = useState(s.me.title);
  const [notify, setNotify] = useState<'instant' | 'daily' | 'off'>(s.me.notifyEmail ?? 'instant');
  const [busy, setBusy] = useState(false);
  return (
    <>
    <section className="sgrp">
      <header>
        <h3>Your details</h3>
      </header>
      <div className="sbox">
        <div className="srow">
          <Tile n="user" t="blue" />
          <div className="srow-l">
            <label htmlFor="cs-n">Your name</label>
          </div>
          <div className="srow-c">
            <input id="cs-n" className="inp" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <div className="srow">
          <Tile n="bookmark" t="v" />
          <div className="srow-l">
            <label htmlFor="cs-t">Your role</label>
          </div>
          <div className="srow-c">
            <input id="cs-t" className="inp" value={title} maxLength={60} placeholder="e.g. Marketing lead" onChange={(e) => setTitle(e.target.value)} />
          </div>
        </div>
      </div>
    </section>
    <section className="sgrp">
      <header>
        <h3>Email</h3>
      </header>
      <div className="sbox">
        <div className="srow">
          <Tile n="mail" t="blue" />
          <div className="srow-l">
            <label htmlFor="cs-e">Email me about replies, approvals and calls</label>
            <small>You always see updates here and under the bell too.</small>
          </div>
          <div className="srow-c">
            <select id="cs-e" className="inp" value={notify} onChange={(e) => setNotify(e.target.value as typeof notify)}>
              <option value="instant">As they happen</option>
              <option value="daily">Once a day (summary)</option>
              <option value="off">Never (I’ll check Seek)</option>
            </select>
          </div>
        </div>
        <ReplyReminders />
      </div>
    </section>
      <div className="cs-setbar">
        <button
          type="button"
          className="btn pri"
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true);
            const err = await saveProfile({ name: name.trim(), title: title.trim(), notifyEmail: notify, onboarded: true });
            setBusy(false);
            if (err) return toast(err);
            update((d) => {
              d.me.name = name.trim();
              d.me.title = title.trim();
              d.me.notifyEmail = notify;
            });
            toast('Settings saved');
          }}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <span style={{ flex: 1 }}></span>
        <button type="button" className="btn ghost" onClick={setUpAgency}>
          Set up your own agency
        </button>
        <button type="button" className="btn ghost" onClick={() => void signOut().then(() => location.assign('/signin'))}>
          Sign out
        </button>
      </div>
    </>
  );
}

/** A client sets up their own agency (a workspace of theirs); their client channels stay. A full load, so setup opens
 * with ?new=1 already in the address (signed-in people may only open it so). */
function setUpAgency() {
  location.assign(ROUTES.setup + '?new=1');
}

/** The channel's "More" menu in the client portal: Leave channel, at the bottom, in red. */
function ChannelMenu({ handle, onLeave }: { handle: string; onLeave: () => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('touchstart', down);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('touchstart', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const move = (e: React.KeyboardEvent) => {
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : null;
    if (to == null) {
      if (e.key === 'Tab') setOpen(false);
      return;
    }
    e.preventDefault();
    items[(to + items.length) % items.length]?.focus();
  };
  const pick = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  return (
    <span className="nmenu-w">
      <button ref={btn} type="button" className="btn sm" aria-haspopup="menu" aria-expanded={open} aria-label={`More for #${handle}`} title="More" onClick={() => setOpen((o) => !o)}>
        <Ic n="more" />
      </button>
      {open && (
        <div ref={box} className="nmenu cx-menu" role="menu" aria-label={`#${handle}`} onKeyDown={move}>
          <button type="button" role="menuitem" onClick={() => pick(setUpAgency)}>
            <span className="x">
              <b>Set up your own agency</b>
              <small>Your own workspace, next to this channel</small>
            </span>
          </button>
          <span className="cx-menu-sep" aria-hidden="true"></span>
          <button type="button" role="menuitem" className="danger" onClick={() => pick(onLeave)}>
            <span className="x">
              <b>Leave channel</b>
            </span>
          </button>
        </div>
      )}
    </span>
  );
}

/** "＋ New client": opens the invite pop-up where it can, otherwise goes to the invite screen. */
function NewClientButton({ className, onNew, children }: { className: string; onNew?: () => void; children: React.ReactNode }) {
  const { s } = useSeek();
  // only owners and admins onboard a client (migration 43)
  if (!isOrgAdmin(s)) return null;
  return onNew ? (
    <button type="button" className={className} onClick={onNew} title="New client space">
      {children}
    </button>
  ) : (
    <Link className={className} href={ROUTES.invite} title="New client space">
      {children}
    </Link>
  );
}
