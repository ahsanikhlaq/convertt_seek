'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { notifyOut } from './push';
import { accountFor, backendOn, DB_SCHEMA, sb, sendInvite } from './backend';
import { PEOPLE, type ChatMessage, type FeedItem, type FileRef, type MessageCard, type PersonKey } from './data';
import { initialsOf, channelId as toChannelName, isEmail } from './format';
import { dropEcho, hydrateReactions, keepLocal, markRead, messageSinks, SEND_TIMEOUT_MS, settle, showSending, spaceUnreadCounts, throttled, unreadCounts, viewingSpace, workspaceMembers } from './liveSync';
import { afterFirstPaint, markFirstPaint } from './firstPaint';
import { ROUTES } from './routes';
import { mentionIds } from './liveNotes';
import { useSeek } from './store';
import { onLiveStatus, useResync } from './resync';

/**
 * Real team chat for the Channels screen (backend mode only). Channels and messages come from Supabase, new
 * messages arrive live, and everything is written into the same app state the demo uses, so the existing feed,
 * thread pane and composer render it unchanged. You are always person 'AH'; teammates are keyed by user id.
 */

type Row = { id: number; channel_id: string; user_id: string | null; agent?: string | null; parent_id: number | null; body: string; created_at: string; files?: FileRef[]; pinned_at?: string | null; edited_at?: string | null; card?: MessageCard | null };
type ChannelRow = { id: string; name: string; description: string; private?: boolean; created_by?: string | null };
const COLS = 'id, channel_id, user_id, agent, parent_id, body, created_at, files, pinned_at, edited_at, card';
// a catch-up asks from a little before the newest message on screen, in case one was saved slowly
const OVERLAP_MS = 30_000;
// the team changes rarely (and new members arrive live), so catching up asks for it at most this often
const PEOPLE_EVERY_MS = 10 * 60_000;
// live changes to channels reload the channel list (5 requests) at most this often
const CHANNELS_GAP_MS = 4_000;

/** Database ids are offset so they never collide with ids the app hands out locally (decision cards, etc.). */
const OFFSET = 1_000_000_000;
export const toUiId = (dbId: number) => OFFSET + dbId;
export const toDbId = (uiId: number) => (uiId > OFFSET ? uiId - OFFSET : null);

/** When the newest saved message in this feed was written (ms), or null when there is none. */
function newestAt(list: FeedItem[] | undefined): number | null {
  let t = 0;
  for (const m of list ?? []) if (m.kind === 'msg' && toDbId(m.id) != null && m.at) t = Math.max(t, Date.parse(m.at) || 0);
  return t || null;
}

const COLORS = ['#6d4fc2', '#b4531f', '#b0306a', '#1f6b8a', '#8a5300', '#2f7a4f', '#4b154a', '#a03a3a'];
export const colorFor = (id: string) => COLORS[[...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];
export { initialsOf };
export const displayName = (name: string, email: string) => name.trim() || email.split('@')[0] || 'Someone';

export function timeLabel(iso: string) {
  const d = new Date(iso);
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return d.toDateString() === new Date().toDateString() ? hm : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + hm;
}

/** You are always person 'AH'; everyone else is keyed by their user id. */
export const keyFor = (userId: string, me: string | null): PersonKey => (userId === me ? 'AH' : userId);

const learned = new Set<string>();
// the AI assistant (an agent, not a person) shows as "Seek assistant" in real workspaces
if (backendOn) PEOPLE.AI = { name: 'Seek assistant', color: '#5a48c0', role: 'AI assistant', initials: 'AI' };

// agents that were removed from Seek may still have messages in old conversations: those keep showing under the
// agent's own name, keyed "agent:<key>" (no new ones are written)
const AGENT_NAMES: Record<string, [string, string]> = { scope_guard: ['Scope guard', 'SG'], retainer_watch: ['Retainer watch', 'RW'], status_drafter: ['Status drafter', 'SD'] };
/** The person key a message written by an agent shows as (the Away assistant is "Seek assistant", 'AI'). */
export function agentWho(agent: string | null | undefined): PersonKey {
  const a = agent ? AGENT_NAMES[agent] : undefined;
  if (!a) return 'AI';
  const k = 'agent:' + agent;
  PEOPLE[k] ??= { name: a[0], color: '#5a48c0', role: 'AI agent', initials: a[1] };
  return k;
}

// Names and photos of people you've seen, remembered on this device so saved chats show who wrote what at once
// (they're refreshed from the server once per visit).
const PEOPLE_KEY = 'seek:people';
type KnownPerson = { name: string; email: string; photo?: string };
function knownPeople(): Record<string, KnownPerson> {
  try {
    return JSON.parse(localStorage.getItem(PEOPLE_KEY) || '{}') as Record<string, KnownPerson>;
  } catch {
    return {};
  }
}
if (typeof window !== 'undefined')
  for (const [id, p] of Object.entries(knownPeople()))
    if (!PEOPLE[id]) PEOPLE[id] = { name: p.name, color: colorFor(id), role: p.email, initials: initialsOf(p.name), photo: p.photo };

// Profiles being fetched (id → the request that brings them). Team chat, DMs, notifications, presence and Clients all
// ask for names when they start, often for the same people at the same moment; an id that is already on its way is
// waited for instead of asked for again, and ids asked for in the same tick go in one request.
const learning = new Map<string, Promise<void>>();
const batches = new Map<string, { ids: Set<string>; p: Promise<void> }>(); // by `me`, filled during this tick

async function fetchProfiles(ids: string[], me: string | null) {
  const { data } = await sb().from('profiles').select('id, name, email, avatar_url').in('id', ids);
  const known = knownPeople();
  for (const p of (data ?? []) as { id: string; name: string; email: string; avatar_url: string | null }[]) {
    const name = displayName(p.name, p.email);
    const key = keyFor(p.id, me);
    PEOPLE[key] = { name, color: key === 'AH' ? PEOPLE.AH?.color ?? colorFor(p.id) : colorFor(p.id), role: key === 'AH' ? 'You' : p.email, initials: initialsOf(name), photo: key === 'AH' ? PEOPLE.AH?.photo : (p.avatar_url ?? undefined) };
    if (key !== 'AH') known[p.id] = { name, email: p.email, photo: p.avatar_url ?? undefined };
    learned.add(p.id);
  }
  try {
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(known));
  } catch {}
}

/** Makes sure these people have a name, colour and initials before their messages render (shared by every screen). */
export function learnProfiles(ids: string[], me: string | null): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => id && !learned.has(id));
  if (!missing.length) return Promise.resolve();
  const waits: Promise<void>[] = [];
  const fresh = missing.filter((id) => {
    const p = learning.get(id);
    if (p) waits.push(p);
    return !p;
  });
  if (fresh.length) {
    const bk = me ?? '';
    let b = batches.get(bk);
    if (!b) {
      const ids = new Set<string>();
      // sent once this tick is over, with every id asked for in it; a failed request is asked again next time
      const p = new Promise<void>((resolve) => setTimeout(resolve, 0))
        .then(() => {
          batches.delete(bk);
          return fetchProfiles([...ids], me);
        })
        .catch(() => {})
        .finally(() => {
          for (const id of ids) if (learning.get(id) === p) learning.delete(id);
        });
      b = { ids, p };
      batches.set(bk, b);
    }
    for (const id of fresh) {
      b.ids.add(id);
      learning.set(id, b.p);
    }
    waits.push(b.p);
  }
  return Promise.all(waits).then(() => {});
}

/** Saves an invite and emails the person a "Join" link (see sendInvite). Returns a message to show. */
export async function inviteByEmail(
  workspaceId: string | null,
  me: string | null,
  raw: string,
  opts: { role?: 'member' | 'admin'; channels?: string[] } = {},
): Promise<string> {
  const email = raw.trim().toLowerCase();
  if (!isEmail(email)) return 'Enter a valid email';
  if (!workspaceId || !me) return 'Still loading your workspace. Try again in a moment';
  return (await sendInvite(workspaceId, email, opts)).message;
}

export type ChannelInfo = { id: string; name: string; private: boolean; createdBy: string | null; description?: string; joined: boolean; assistant?: boolean };

export type LiveChat = {
  ready: boolean;
  /** everyone in the workspace, for @mentions and the header */
  people: PersonKey[];
  /** you're an owner or admin (see every channel, manage people) */
  admin: boolean;
  /** your user id */
  me: string | null;
  /** the channels you can see, by name */
  channels: Map<string, ChannelInfo>;
  send: (channel: string, text: string) => Promise<void>;
  reply: (channel: string, rootUiId: number, text: string, alsoToChannel: boolean) => Promise<void>;
  createChannel: (name: string, opts?: { private?: boolean; members?: string[]; description?: string }) => Promise<string | null>;
  invite: (email: string, opts?: { role?: 'member' | 'admin'; channels?: string[] }) => Promise<string>;
  /** people in a channel (user ids) */
  members: (channel: string) => Promise<string[]>;
  /** join a public channel (it appears in your sidebar and opens) */
  join: (channel: string) => Promise<string | null>;
  /** leave a channel (not #general) */
  leave: (channel: string) => Promise<string | null>;
  /** delete a channel and its messages (admins) */
  deleteChannel: (channel: string) => Promise<string | null>;
  /** add or remove the AI assistant (admins and the channel's creator) */
  setAssistant: (channel: string, on: boolean) => Promise<string | null>;
  addMember: (channel: string, userId: string) => Promise<string | null>;
  removeMember: (channel: string, userId: string) => Promise<string | null>;
  /** your notification level for a channel */
  setLevel: (channel: string, level: 'normal' | 'all' | 'digest' | 'mute') => Promise<string | null>;
};

/**
 * The team-chat engine. Mounted once for the whole app (lib/seek/liveProvider.tsx), so channels, people and the open
 * channel load once per session and stay live; screens read it with useLiveChat(). `viewing` is true while Home
 * shows the channel (only then is it marked read and are its unread counts cleared).
 */
export function useLiveChatEngine(viewing: boolean): LiveChat | null {
  const { s, update, toast } = useSeek();
  const enabled = backendOn && s.session === 'in';
  const viewingRef = useRef(viewing);
  viewingRef.current = viewing;
  const [ready, setReady] = useState(false);
  const sync = useResync();
  const [people, setPeople] = useState<PersonKey[]>([]);
  const [admin, setAdmin] = useState(false);
  const [info, setInfo] = useState(new Map<string, ChannelInfo>());
  // start from what this device saved last time (who you are, your channels), so the open channel loads at once
  const meRef = useRef<string | null>(s.meId ?? null);
  const wsRef = useRef<string | null>(s.orgId ?? null);
  const chans = useRef(new Map<string, string>(s.workspaces.C.channels.filter((c) => c.cid).map((c) => [c.id, c.cid!]))); // channel name → id
  const loadedFor = useRef('');
  const orgKey = s.orgId ?? null;
  const allChans = useRef(new Map<string, string>()); // every channel you can see (joined or not), name → id
  const agentChans = useRef(new Set<string>()); // channel ids that have the AI assistant
  const syncSeen = useRef(0);
  const peopleAt = useRef(0); // when the team was last asked for
  const current = s.workspaces.C.ch;
  const currentRef = useRef(current);
  currentRef.current = current;

  const keyOf = (userId: string): PersonKey => keyFor(userId, meRef.current);
  const learnPeople = useCallback((ids: string[]) => learnProfiles(ids, meRef.current), []);

  const whoOf = (r: { user_id: string | null; agent?: string | null }): PersonKey => (r.agent || !r.user_id ? agentWho(r.agent) : keyOf(r.user_id));

  const toFeed = useCallback((rows: Row[]): FeedItem[] => {
    const roots: ChatMessage[] = [];
    const byId = new Map<number, ChatMessage>();
    for (const r of rows) {
      if (r.parent_id == null) {
        const m: ChatMessage = { kind: 'msg', id: toUiId(r.id), who: whoOf(r), ai: !!r.agent || undefined, time: timeLabel(r.created_at), at: r.created_at, text: r.body, files: r.files?.length ? r.files : undefined, pinned: !!r.pinned_at, edited: !!r.edited_at, card: r.card ?? undefined };
        roots.push(m);
        byId.set(r.id, m);
      }
    }
    for (const r of rows) {
      if (r.parent_id == null) continue;
      const root = byId.get(r.parent_id);
      // dbId lets a deleted reply disappear live
      const reply = { who: whoOf(r), time: timeLabel(r.created_at), text: r.body, dbId: r.id };
      if (root) (root.thread ||= []).push(reply);
    }
    return roots;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Adds one message (from sending or from the live feed) unless it is already there. */
  const addRow = useCallback(
    (r: Row) => {
      const name = [...chans.current].find(([, id]) => id === r.channel_id)?.[0];
      if (!name) return;
      const onScreen = viewingRef.current;
      if (onScreen && name === currentRef.current) markRead('ch:' + r.channel_id);
      update((d) => {
        const w = d.workspaces.C;
        const unread = () => {
          if (r.user_id !== meRef.current && r.parent_id == null) {
            const c = w.channels.find((x) => x.id === name);
            if (c) c.unread = (c.unread || 0) + 1;
          }
        };
        if (name !== w.ch) {
          unread();
          return;
        }
        const list = (w.msgs[name] ||= []);
        if (r.parent_id == null) {
          if (list.some((m) => m.id === toUiId(r.id))) return;
          // the open channel stays up to date while you're on another screen, and counts as unread until you're back
          if (!onScreen) unread();
          // your own message: its "Sending…" (or "Not sent") copy goes
          if (r.user_id === meRef.current) dropEcho(list, r.body);
          list.push({ kind: 'msg', id: toUiId(r.id), who: whoOf(r), ai: !!r.agent || undefined, time: timeLabel(r.created_at), at: r.created_at, text: r.body, files: r.files?.length ? r.files : undefined, flash: r.user_id === meRef.current });
        } else {
          const root = list.find((m): m is ChatMessage => m.kind === 'msg' && m.id === toUiId(r.parent_id!));
          if (!root) return;
          const reply = { who: whoOf(r), time: timeLabel(r.created_at), text: r.body, dbId: r.id };
          root.thread ||= [];
          if (root.thread.some((x) => (x as { dbId?: number }).dbId === r.id)) return;
          root.thread.push(reply);
        }
      });
    },
    [update], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Unread messages in client spaces (for the Clients dot and the client list), from the server. */
  const loadSpaceUnread = useCallback(async () => {
    const ws = wsRef.current;
    if (!ws) return;
    const counts = await spaceUnreadCounts(ws).catch(() => ({}) as Record<string, number>);
    update((d) => {
      d.spUnread = counts;
      if (viewingSpace.key) delete d.spUnread[viewingSpace.key];
    });
  }, [update]);

  /** Everyone on the team (not client guests), for the header count and @mentions. Asked again if it comes back empty. */
  const loadPeople = useCallback(async (ws: string, retry = true): Promise<void> => {
    const members = await workspaceMembers(ws).catch(() => [] as { user_id: string; role: string }[]);
    const ids = members.filter((m) => m.role !== 'guest').map((m) => m.user_id);
    if (wsRef.current !== ws) return;
    // you are always a member: an empty list means it was asked before sign-in finished; ask again shortly
    if (!ids.length) {
      if (retry) setTimeout(() => void loadPeople(ws, false), 3500);
      return;
    }
    setPeople(ids.map((id) => keyFor(id, meRef.current)));
    await learnPeople(ids);
    if (wsRef.current === ws) setPeople(ids.map((id) => keyFor(id, meRef.current)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** (Re)loads the channels you can see, with unread counts saved on the server. */
  const loadChannels = useCallback(async () => {
    const ws = wsRef.current;
    if (!ws) return;
    const [{ data: channels }, counts, { data: prefs }, { data: mine }, { data: agents }] = await Promise.all([
      sb().from('channels').select('id, name, description, private, created_by').eq('workspace_id', ws).order('created_at'),
      unreadCounts(ws).catch(() => new Map<string, number>()),
      sb().from('channel_prefs').select('channel_id, level, muted_until'),
      sb().from('channel_members').select('channel_id').eq('user_id', meRef.current ?? ''),
      sb().from('channel_agents').select('channel_id'),
    ]);
    agentChans.current = new Set(((agents ?? []) as { channel_id: string }[]).map((a) => a.channel_id));
    // your channels are the ones you're a member of; the rest of the public ones are under Browse channels
    const joined = new Set(((mine ?? []) as { channel_id: string }[]).map((m) => m.channel_id));
    // your notification level per channel: Digest or Muted show as a tag
    const tierOf = new Map(
      ((prefs ?? []) as { channel_id: string; level: string; muted_until: string | null }[])
        .filter((p) => p.level !== 'mute' || !p.muted_until || new Date(p.muted_until) > new Date())
        .map((p) => [p.channel_id, p.level === 'digest' ? 'Digest' : p.level === 'mute' ? 'Muted' : p.level === 'all' ? 'Everything' : undefined]),
    );
    const all = (channels ?? []) as ChannelRow[];
    const list = all.filter((c) => joined.has(c.id));
    chans.current = new Map(list.map((c) => [c.name, c.id]));
    allChans.current = new Map(all.map((c) => [c.name, c.id]));
    setInfo(new Map(all.map((c) => [c.name, { id: c.id, name: c.name, private: !!c.private, createdBy: c.created_by ?? null, description: c.description, joined: joined.has(c.id), assistant: agentChans.current.has(c.id) }])));
    update((d) => {
      const w = d.workspaces.C;
      w.channels = list.map((c) => ({ id: c.name, cid: c.id, unread: c.name === w.ch && viewingRef.current ? 0 : counts.get('ch:' + c.id) ?? 0, desc: c.description, private: !!c.private, tier: tierOf.get(c.id) }));
      for (const k of Object.keys(w.msgs)) if (!chans.current.has(k)) delete w.msgs[k];
      if (!chans.current.has(w.ch)) w.ch = chans.current.has('general') ? 'general' : list[0]?.name ?? 'general';
    });
  }, [update]);

  // ---- start: who am I, which workspace, its people and channels; then listen for changes
  useEffect(() => {
    if (!enabled) return;
    let live: RealtimeChannel | null = null;
    let alive = true;
    // a burst of channel changes (someone adds several people, a channel and its members) reloads the list once, and
    // the list (5 requests) is never reloaded by live changes more than once every few seconds
    const channelsSoon = throttled(() => void loadChannels(), 400, CHANNELS_GAP_MS);
    // a delete only says which row went (channel id, and the user for a membership), from any organisation: only ones
    // about a channel you can see (or your own membership) reload the list
    const mineGone = (p: { old: Record<string, unknown> }) => {
      const cid = p.old?.channel_id ?? p.old?.id;
      const uid = p.old?.user_id;
      if (typeof cid !== 'string') return channelsSoon(); // not saying which: reload to be safe
      if (uid !== undefined && uid !== meRef.current) return; // someone else left or was removed: your list is the same
      if (uid === meRef.current || [...allChans.current.values()].includes(cid)) channelsSoon();
    };
    let stopLater = () => {};
    setReady(false);
    (async () => {
      // the workspace that is open (when you switch, everything here starts again for the new one)
      const acc = await accountFor(orgKey);
      if (!alive || !acc?.workspace) return;
      loadedFor.current = '';
      meRef.current = acc.id;
      wsRef.current = acc.workspace.id;
      setAdmin(['owner', 'admin'].includes(acc.workspace.role));
      const ws = acc.workspace.id;
      update((d) => {
        d.wsId = 'C';
        d.ws.name = acc.workspace!.name;
        d.ws.logo = acc.workspace!.logo ?? undefined;
      });

      // the team (names fill in as they load) and client-space unread counts don't hold up the channels; the unread
      // counts wait until the open conversation is on screen, unless Seek opened on Clients (where they show)
      peopleAt.current = Date.now();
      void loadPeople(ws);
      if (location.pathname.startsWith(ROUTES.clients)) void loadSpaceUnread();
      else stopLater = afterFirstPaint(() => void loadSpaceUnread());
      await loadChannels();
      if (!alive) return;
      setReady(true);

      live = sb()
        .channel('seek:' + ws)
        .on('postgres_changes', { event: 'INSERT', schema: DB_SCHEMA, table: 'messages', filter: `workspace_id=eq.${ws}` }, async (p) => {
          const r = p.new as Row & { dm_id?: string | null };
          // direct messages go to DMs (one subscription for both)
          if (r.dm_id) {
            messageSinks.dm?.(p.new as Record<string, unknown>);
            return;
          }
          // a client space message: one more unread there, unless it is yours or on screen; the Clients screen, when
          // open, adds it to the conversation (one subscription for both)
          const sp = p.new as { space_id?: string | null; lane?: string | null; parent_id?: number | null; user_id?: string | null };
          if (sp.space_id && sp.lane) {
            messageSinks.space?.(p.new as Record<string, unknown>);
            const k = sp.space_id + ':' + sp.lane;
            if (sp.parent_id == null && sp.user_id !== meRef.current && viewingSpace.key !== k)
              update((d) => {
                (d.spUnread ||= {})[k] = (d.spUnread[k] ?? 0) + 1;
              });
            return;
          }
          if (!r.channel_id) return;
          if (r.user_id) await learnPeople([r.user_id]);
          addRow(r);
        })
        // new channels you can see, and private channels you're added to or removed from
        .on('postgres_changes', { event: 'INSERT', schema: DB_SCHEMA, table: 'channels', filter: `workspace_id=eq.${ws}` }, channelsSoon)
        .on('postgres_changes', { event: '*', schema: DB_SCHEMA, table: 'channel_members', filter: `user_id=eq.${acc.id}` }, channelsSoon)
        // a channel deleted, or you removed from one (deletes can't be filtered on the server, so they arrive from
        // every organisation; mineGone keeps the ones about your channels). These stay: without them a deleted
        // channel, or one you were removed from, would stay in your sidebar until the next catch-up.
        .on('postgres_changes', { event: 'DELETE', schema: DB_SCHEMA, table: 'channels' }, mineGone)
        .on('postgres_changes', { event: 'DELETE', schema: DB_SCHEMA, table: 'channel_members' }, mineGone)
        // the AI assistant added to or removed from a channel (channel_agents has no workspace column to filter on)
        .on('postgres_changes', { event: '*', schema: DB_SCHEMA, table: 'channel_agents' }, (p) => {
          const cid = ((p.new as { channel_id?: string } | null)?.channel_id ?? (p.old as { channel_id?: string } | null)?.channel_id) || null;
          if (!cid || [...allChans.current.values()].includes(cid)) channelsSoon();
        })
        .on('postgres_changes', { event: 'INSERT', schema: DB_SCHEMA, table: 'workspace_members', filter: `workspace_id=eq.${ws}` }, async (p) => {
          const m = p.new as { user_id: string; role: string };
          if (m.role === 'guest') return;
          await learnPeople([m.user_id]);
          setPeople((xs) => (xs.includes(keyOf(m.user_id)) ? xs : [...xs, keyOf(m.user_id)]));
        })
        .subscribe(onLiveStatus());
    })();
    return () => {
      alive = false;
      channelsSoon.cancel();
      stopLater();
      if (live) sb().removeChannel(live);
    };
  }, [enabled, orgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the open channel's messages (latest 300, oldest first), its reactions, and mark it read (while on Home)
  useEffect(() => {
    if (!enabled || !viewing) return;
    const id = chans.current.get(current);
    if (!id) return;
    // catching up (back to the tab after a while, back online, reconnected) asks only for what is newer than the
    // newest message on screen; with none on screen, the channel loads again in full
    const catching = syncSeen.current !== sync;
    syncSeen.current = sync;
    const newest = catching && loadedFor.current === id ? newestAt(s.workspaces.C.msgs[current]) : null;
    if (catching && newest == null) loadedFor.current = '';
    // loaded as soon as we know the channel (from this device's saved list); not again when the list refreshes,
    // nor when you come back to Home (it stayed live meanwhile): then it is only marked read
    if (loadedFor.current === id) {
      markRead('ch:' + id);
      update((d) => {
        const c = d.workspaces.C.channels.find((x) => x.id === current);
        if (c?.unread) c.unread = 0;
      });
      if (newest != null) void catchUp(id, current, newest);
      return;
    }
    loadedFor.current = id;
    markRead('ch:' + id);
    let alive = true;
    let done = false;
    (async () => {
      const { data, error } = await sb().from('messages').select(COLS).eq('channel_id', id).order('created_at', { ascending: false }).limit(300);
      if (!alive) return;
      if (error) {
        loadedFor.current = '';
        toast('Couldn’t load messages. Check your connection');
        return;
      }
      const rows = ((data ?? []) as Row[]).reverse();
      const feed = toFeed(rows);
      update((d) => {
        // your messages still sending (or not sent) stay
        d.workspaces.C.msgs[current] = keepLocal(d.workspaces.C.msgs[current], feed);
        const c = d.workspaces.C.channels.find((x) => x.id === current);
        if (c) c.unread = 0;
      });
      done = true;
      // the open channel is on screen: the rest of Seek's start-up loads can go (lib/seek/firstPaint.ts)
      markFirstPaint();
      // names and reactions load together, after the messages are on screen
      await Promise.all([learnPeople(rows.map((r) => r.user_id).filter((x): x is string => !!x)), hydrateReactions(update, feed.map((m) => m.id), meRef.current)]);
      if (alive) update(() => {});
    })();
    return () => {
      alive = false;
      // a finished load stays loaded; an unfinished one is tried again
      if (!done && loadedFor.current === id) loadedFor.current = '';
    };
  }, [enabled, ready, current, sync, viewing]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Catching up the open channel: the messages saved since the newest one on screen (from a little before it), added
   * in time order with their replies, each once. As many as a full load replaces the feed, as a full load would.
   */
  const catchUp = async (id: string, name: string, newest: number) => {
    const since = new Date(newest - OVERLAP_MS).toISOString();
    const { data, error } = await sb().from('messages').select(COLS).eq('channel_id', id).gt('created_at', since).order('created_at', { ascending: false }).limit(300);
    if (error || !data?.length || chans.current.get(name) !== id) return;
    const rows = (data as Row[]).reverse();
    await learnPeople(rows.map((r) => r.user_id).filter((x): x is string => !!x));
    const fresh = toFeed(rows) as ChatMessage[];
    update((d) => {
      const w = d.workspaces.C;
      const list = w.msgs[name];
      if (!list) return;
      if (rows.length >= 300) {
        w.msgs[name] = keepLocal(list, fresh);
        return;
      }
      const have = new Map(list.filter((x): x is ChatMessage => x.kind === 'msg').map((m) => [m.id, m]));
      for (const m of fresh) {
        if (have.has(m.id)) continue;
        if (m.who === 'AH') dropEcho(list, m.text);
        const at = Date.parse(m.at!);
        const i = list.findIndex((x) => x.kind === 'msg' && toDbId(x.id) != null && !!x.at && Date.parse(x.at) > at);
        list.splice(i < 0 ? list.length : i, 0, m);
      }
      // new replies to messages that were already on screen (new messages came with theirs)
      for (const r of rows) {
        const root = r.parent_id != null ? have.get(toUiId(r.parent_id)) : undefined;
        if (!root) continue;
        root.thread ||= [];
        if (root.thread.some((x) => (x as { dbId?: number }).dbId === r.id)) continue;
        const reply = { who: whoOf(r), time: timeLabel(r.created_at), text: r.body, dbId: r.id };
        root.thread.push(reply);
      }
    });
    void hydrateReactions(update, fresh.map((m) => m.id), meRef.current);
  };

  // catching up (back to the tab after a while, back online, reconnected): the channel list and unread counts (the
  // open channel catches up above); the team at most every 10 minutes
  useEffect(() => {
    if (!enabled || !sync) return;
    void loadChannels();
    void loadSpaceUnread();
    if (wsRef.current && Date.now() - peopleAt.current > PEOPLE_EVERY_MS) {
      peopleAt.current = Date.now();
      void loadPeople(wsRef.current);
    }
  }, [sync]); // eslint-disable-line react-hooks/exhaustive-deps

  const insert = async (channel: string, body: string, parent: number | null): Promise<void> => {
    const channel_id = chans.current.get(channel);
    if (!channel_id) return;
    // a message shows at once, marked "Sending…" (a thread reply shows when it is saved)
    const local = parent == null ? showSending(update, (d) => (d.workspaces.C.msgs[channel] ||= []), body) : null;
    let data: unknown = null;
    let error: unknown = null;
    try {
      // a send that hangs (a busy server) gives up after 20 seconds and shows as "Not sent"
      ({ data, error } = await sb()
        .from('messages')
        .insert({ channel_id, body, parent_id: parent, mentions: mentionIds(body, people.filter((k) => k !== 'AH')) })
        .select(COLS)
        .abortSignal(AbortSignal.timeout(SEND_TIMEOUT_MS))
        .single());
    } catch (e) {
      error = e;
    }
    if (error || !data) {
      if (local != null) settle(update, local, () => insert(channel, body, null));
      else toast('Reply not sent. Check your connection and try again');
      return;
    }
    addRow(data as Row);
    if (local != null) settle(update, local);
    notifyOut();
    if (parent == null && agentChans.current.has(channel_id))
      void sb()
        .functions.invoke('seek-ai', { body: { action: 'away', message_id: (data as Row).id } })
        .then(() => {});
  };

  const idOf = (channel: string) => chans.current.get(channel) ?? allChans.current.get(channel) ?? null;

  if (!enabled) return null;
  return {
    ready,
    people,
    admin,
    me: meRef.current,
    channels: info,
    send: (channel, text) => insert(channel, text, null),
    reply: async (channel, rootUiId, text, also) => {
      const parent = toDbId(rootUiId);
      if (parent == null) return;
      await insert(channel, text, parent);
      if (also) await insert(channel, text, null);
    },
    createChannel: async (raw, opts = {}) => {
      const name = toChannelName(raw);
      if (!name) return 'Use letters, numbers and dashes';
      if (chans.current.has(name)) return '#' + name + ' already exists';
      const { data, error } = await sb()
        .from('channels')
        .insert({ workspace_id: wsRef.current, name, created_by: meRef.current, private: !!opts.private, description: opts.description?.trim() ?? '' })
        .select('id, name, description, private, created_by')
        .single();
      if (error) return error.code === '23505' ? '#' + name + ' already exists' : 'Couldn’t create the channel';
      const c = data as ChannelRow;
      // private: the people you picked; public: the whole team (anyone can leave it later)
      const add = opts.private ? (opts.members ?? []) : people.filter((k) => k !== 'AH');
      const others = [...new Set(add)].filter((u) => u !== meRef.current);
      if (others.length) await sb().from('channel_members').insert(others.map((u) => ({ channel_id: c.id, user_id: u, added_by: meRef.current })));
      await loadChannels();
      update((d) => {
        d.workspaces.C.ch = c.name;
      });
      return null;
    },
    invite: (raw, opts) => inviteByEmail(wsRef.current, meRef.current, raw, opts),
    members: async (channel) => {
      const id = idOf(channel);
      if (!id) return [];
      const { data } = await sb().from('channel_members').select('user_id').eq('channel_id', id);
      const ids = ((data ?? []) as { user_id: string }[]).map((m) => m.user_id);
      await learnPeople(ids);
      return ids;
    },
    addMember: async (channel, userId) => {
      const id = idOf(channel);
      if (!id) return 'Channel not found';
      const { error } = await sb().from('channel_members').insert({ channel_id: id, user_id: userId, added_by: meRef.current });
      return error && error.code !== '23505' ? 'Only admins, the channel’s creator and its members can add people' : null;
    },
    setLevel: async (channel, level) => {
      const id = idOf(channel);
      if (!id) return 'Channel not found';
      const { error } = await sb().from('channel_prefs').upsert({ channel_id: id, level, muted_until: null }, { onConflict: 'user_id,channel_id' });
      if (error) return 'Couldn’t save that. Try again';
      update((d) => {
        const c = d.workspaces.C.channels.find((x) => x.id === channel);
        if (c) c.tier = level === 'digest' ? 'Digest' : level === 'mute' ? 'Muted' : level === 'all' ? 'Everything' : undefined;
      });
      return null;
    },
    removeMember: async (channel, userId) => {
      const id = idOf(channel);
      if (!id) return 'Channel not found';
      const { data, error } = await sb().from('channel_members').delete().eq('channel_id', id).eq('user_id', userId).select('user_id');
      if (error) return /general/i.test(error.message) ? 'Everyone on the team is in #general' : 'Couldn’t remove them. Try again';
      if (!data?.length) return 'Only admins and the channel’s creator can remove people';
      if (userId === meRef.current) await loadChannels();
      return null;
    },
    join: async (channel) => {
      const id = idOf(channel);
      if (!id || !meRef.current) return 'Channel not found';
      const { error } = await sb().from('channel_members').insert({ channel_id: id, user_id: meRef.current, added_by: meRef.current });
      if (error && error.code !== '23505') return 'Couldn’t join #' + channel + '. Private channels need someone in them to add you';
      await loadChannels();
      update((d) => {
        d.workspaces.C.ch = channel;
      });
      return null;
    },
    leave: async (channel) => {
      const id = idOf(channel);
      if (!id || !meRef.current) return 'Channel not found';
      if (channel === 'general') return 'Everyone on the team is in #general';
      const { error } = await sb().from('channel_members').delete().eq('channel_id', id).eq('user_id', meRef.current);
      if (error) return /general/i.test(error.message) ? 'Everyone on the team is in #general' : 'Couldn’t leave. Try again';
      await loadChannels();
      return null;
    },
    setAssistant: async (channel, on) => {
      const id = idOf(channel);
      if (!id) return 'Channel not found';
      const q = on
        ? sb().from('channel_agents').insert({ channel_id: id, agent: 'away_assistant', added_by: meRef.current }).select('channel_id')
        : sb().from('channel_agents').delete().eq('channel_id', id).eq('agent', 'away_assistant').select('channel_id');
      const { data, error } = await q;
      if ((error && error.code !== '23505') || (!error && !data?.length && !on)) return 'Only admins and the channel’s creator can change the assistant';
      await loadChannels();
      return null;
    },
    deleteChannel: async (channel) => {
      const id = idOf(channel);
      if (!id) return 'Channel not found';
      const { data, error } = await sb().from('channels').delete().eq('id', id).select('id');
      if (error) return /general/i.test(error.message) ? 'Only admins can delete #general' : 'Couldn’t delete the channel. Try again';
      if (!data?.length) return 'Only admins can delete channels';
      await loadChannels();
      return null;
    },
  };
}
