'use client';

import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { notifyOut } from './push';
import { accountFor, backendOn, DB_SCHEMA, sb } from './backend';
import type { ChatMessage, FileRef, MessageCard, PersonKey } from './data';
import { inviteByEmail, keyFor, learnProfiles, timeLabel, toUiId } from './live';
import { dropEcho, hydrateReactions, keepLocal, markRead, messageSinks, SEND_TIMEOUT_MS, settle, showSending, unreadCounts, workspaceMembers } from './liveSync';
import { markFirstPaint } from './firstPaint';
import { useSeek } from './store';
import { onLiveStatus, useResync } from './resync';

/**
 * Real direct messages for the DMs screen (backend mode only). Conversations live in seek.dm_threads, their
 * messages in seek.messages, and both arrive live. Data is written into the app state the demo uses
 * (s.dms keyed by the other person, s.dm = the open one), so the existing feed and composer render it.
 */

type Row = { id: number; dm_id: string | null; user_id: string; parent_id: number | null; body: string; created_at: string; files?: FileRef[]; pinned_at?: string | null; edited_at?: string | null; card?: MessageCard | null };

export type LiveDms = {
  ready: boolean;
  /** teammates you can message (everyone in the workspace but you) */
  people: PersonKey[];
  /** opens (or starts) the conversation with a teammate, keyed by their user id */
  open: (k: PersonKey) => Promise<void>;
  send: (text: string) => Promise<void>;
  invite: (email: string, opts?: { role?: 'member' | 'admin'; channels?: string[] }) => Promise<string>;
};

// who your DMs are with (user id → conversation id), remembered on this device so a reload opens the last
// conversation straight away; refreshed from the server on every visit and removed with the rest on sign-out
const THREADS = 'seek:dmThreads';
function savedThreads(me: string | null): [string, string][] {
  try {
    const v = JSON.parse(localStorage.getItem(THREADS) || 'null') as { me: string; pairs: [string, string][] } | null;
    return v && me && v.me === me ? v.pairs : [];
  } catch {
    return [];
  }
}
function keepThreads(me: string | null, pairs: [string, string][]) {
  try {
    if (me) localStorage.setItem(THREADS, JSON.stringify({ me, pairs }));
  } catch {}
}

type DmThread = { thread: string; other: string; last: string };
// the database doesn't have dm_list yet (it comes with migration 20261203000037): the older queries are used instead
let noDmList = false;

/**
 * Your conversations in this workspace, newest first: who each one is with and its latest message. One call to
 * seek.dm_list; until that exists, your memberships (filtered to you, so the database doesn't check every DM row
 * there is), the other member of each, and the workspace's latest direct messages.
 */
async function dmList(ws: string, me: string): Promise<DmThread[]> {
  if (!noDmList) {
    const { data, error } = await sb().rpc('dm_list', { p_ws: ws });
    if (!error) {
      const rows = (data ?? []) as { thread_id: string; other_id: string | null; last_body: string | null; last_at: string | null; last_user: string | null }[];
      // newest message first; conversations with none yet after them
      const at = (r: (typeof rows)[number]) => (r.last_at ? Date.parse(r.last_at) || 0 : 0);
      return uniqueOthers(
        [...rows]
          .sort((a, b) => at(b) - at(a))
          .filter((r) => r.other_id && r.other_id !== me)
          .map((r) => ({ thread: r.thread_id, other: r.other_id!, last: r.last_body ?? '' })),
      );
    }
    // PGRST202: not in PostgREST's schema cache; 42883: no such function
    if (error.code === 'PGRST202' || error.code === '42883' || /function .* does not exist|could not find the function/i.test(error.message)) noDmList = true;
  }
  const [{ data: mine }, { data: recent }] = await Promise.all([
    sb().from('dm_members').select('thread_id').eq('user_id', me),
    sb().from('messages').select('dm_id, body, created_at').eq('workspace_id', ws).not('dm_id', 'is', null).is('parent_id', null).order('created_at', { ascending: false }).limit(400),
  ]);
  const ids = ((mine ?? []) as { thread_id: string }[]).map((m) => m.thread_id);
  // the other member of each of your conversations (both members' rows are needed: yours says which threads are yours)
  const { data: all } = ids.length ? await sb().from('dm_members').select('thread_id, user_id').in('thread_id', ids).neq('user_id', me) : { data: [] };
  const otherOf = new Map(((all ?? []) as { thread_id: string; user_id: string }[]).map((p) => [p.thread_id, p.user_id]));
  const lasts = (recent ?? []) as { dm_id: string; body: string }[];
  const lastOf = new Map<string, string>();
  for (const r of lasts) if (!lastOf.has(r.dm_id)) lastOf.set(r.dm_id, r.body);
  // newest conversation first, then the ones with no recent messages
  const order = [...new Set([...lasts.map((r) => r.dm_id), ...ids])];
  return uniqueOthers(order.filter((t) => otherOf.has(t)).map((t) => ({ thread: t, other: otherOf.get(t)!, last: lastOf.get(t) ?? '' })));
}
/** One conversation per person (the newest, if there were ever two). */
function uniqueOthers(list: DmThread[]): DmThread[] {
  const seen = new Set<string>();
  return list.filter((t) => !seen.has(t.other) && !!seen.add(t.other));
}

/**
 * The DMs engine. Mounted once for the whole app (lib/seek/liveProvider.tsx), so your conversations load once per
 * session and stay live; screens read it with useLiveDms(). `viewing` is true while the DMs screen is open (only then
 * is the open conversation marked read and its unread count cleared).
 */
export function useLiveDmsEngine(viewing: boolean): LiveDms | null {
  const { s, update, toast } = useSeek();
  const enabled = backendOn && s.session === 'in';
  const viewingRef = useRef(viewing);
  viewingRef.current = viewing;
  const [ready, setReady] = useState(false);
  const sync = useResync();
  const [people, setPeople] = useState<PersonKey[]>([]);
  // start from what this device saved last time, so the open conversation loads at once
  const me = useRef<string | null>(s.meId ?? null);
  const ws = useRef<string | null>(s.orgId ?? null);
  const saved = savedThreads(s.meId ?? null);
  const threadOf = useRef(new Map<string, string>(saved)); // other user id → thread id
  const otherOf = useRef(new Map<string, string>(saved.map(([u, t]) => [t, u]))); // thread id → other user id
  const loadedFor = useRef('');
  const orgKey = s.orgId ?? null;
  const syncSeen = useRef(0);
  const current = s.dm;
  const currentRef = useRef(current);
  currentRef.current = current;

  const key = (userId: string) => keyFor(userId, me.current);
  const toMsg = (r: Row, flash = false): ChatMessage => ({ kind: 'msg', id: toUiId(r.id), who: key(r.user_id), time: timeLabel(r.created_at), at: r.created_at, text: r.body, files: r.files?.length ? r.files : undefined, pinned: !!r.pinned_at, edited: !!r.edited_at, card: r.card ?? undefined, flash });

  /** Registers a conversation so it shows in the list (with no messages loaded yet). */
  const remember = (thread: string, other: string, last = '') => {
    threadOf.current.set(other, thread);
    otherOf.current.set(thread, other);
    update((d) => {
      const k = key(other);
      if (!d.dms[k]) d.dms[k] = { last, unread: 0, msgs: [] };
      else if (last) d.dms[k]!.last = last;
    });
  };

  /** Finds who a conversation is with (for DMs someone else just started with you). */
  const learnThread = async (thread: string) => {
    if (otherOf.current.has(thread)) return otherOf.current.get(thread)!;
    const { data } = await sb().from('dm_members').select('user_id').eq('thread_id', thread);
    const other = ((data ?? []) as { user_id: string }[]).map((m) => m.user_id).find((id) => id !== me.current);
    if (!other) return null;
    await learnProfiles([other], me.current);
    remember(thread, other);
    return other;
  };

  /** Adds a message (sent here or arriving live) to its conversation, once. */
  const addRow = async (r: Row) => {
    if (!r.dm_id || r.parent_id != null) return;
    const other = await learnThread(r.dm_id);
    if (!other) return;
    await learnProfiles([r.user_id], me.current);
    const onScreen = viewingRef.current;
    if (onScreen && key(other) === currentRef.current) markRead('dm:' + r.dm_id);
    update((d) => {
      const k = key(other);
      const t = (d.dms[k] ||= { last: '', unread: 0, msgs: [] });
      t.last = r.body;
      if (d.dm === k) {
        if (t.msgs.some((m) => m.id === toUiId(r.id))) return;
        // your own message: its "Sending…" (or "Not sent") copy goes
        if (r.user_id === me.current) dropEcho(t.msgs, r.body);
        t.msgs.push(toMsg(r, r.user_id === me.current));
        // the open conversation stays up to date on other screens, and counts as unread until you're back
        if (!onScreen && r.user_id !== me.current) t.unread = (t.unread || 0) + 1;
      } else if (r.user_id !== me.current) {
        t.unread = (t.unread || 0) + 1;
      }
    });
  };

  // ---- start: workspace, teammates, your conversations and their last messages; then listen live
  useEffect(() => {
    if (!enabled) return;
    let live: RealtimeChannel | null = null;
    let alive = true;
    const cleanups: (() => void)[] = [];
    setReady(false);
    (async () => {
      // the workspace that is open (when you switch, everything here starts again for the new one)
      const acc = await accountFor(orgKey);
      if (!alive || !acc?.workspace) return;
      loadedFor.current = '';
      me.current = acc.id;
      ws.current = acc.workspace.id;

      // everything in one round trip: teammates, your conversations (who with, newest first, each one's latest
      // message), unread counts
      // (the member list and unread counts are shared with team chat, which asks for them at the same time)
      const [members, list, counts] = await Promise.all([
        workspaceMembers(ws.current).catch(() => []),
        dmList(ws.current, acc.id),
        unreadCounts(ws.current).catch(() => new Map<string, number>()),
      ]);
      const team = members.filter((m) => m.role !== 'guest').map((m) => m.user_id);
      const pairs = list.map((t) => ({ thread_id: t.thread, user_id: t.other }));
      if (!alive) return;

      threadOf.current = new Map(pairs.map((p) => [p.user_id, p.thread_id]));
      otherOf.current = new Map(pairs.map((p) => [p.thread_id, p.user_id]));
      keepThreads(me.current, pairs.map((p) => [p.user_id, p.thread_id]));
      setPeople(team.filter((id) => id !== me.current).map(key));
      update((d) => {
        // keep the messages already on screen; drop conversations that aren't yours (or the demo's samples)
        const prev = d.dms;
        d.dms = {};
        // newest conversation first (dmList's order)
        for (const t of list) {
          const k = key(t.other);
          d.dms[k] = { last: t.last, unread: counts.get('dm:' + t.thread) ?? 0, msgs: prev[k]?.msgs ?? [] };
        }
        if (!d.dms[d.dm]) d.dm = (Object.keys(d.dms)[0] as PersonKey) ?? '';
      });
      // names and photos fill in afterwards (most are already remembered on this device)
      void learnProfiles([...team, ...pairs.map((p) => p.user_id)], me.current).then(() => alive && update(() => {}));

      // new DMs arrive through team chat's messages subscription (see messageSinks), not a second identical one
      const sink = (r: Record<string, unknown>) => void addRow(r as unknown as Row);
      messageSinks.dm = sink;
      cleanups.push(() => {
        if (messageSinks.dm === sink) messageSinks.dm = null;
      });
      live = sb()
        .channel('seek-dms:' + ws.current)
        .on('postgres_changes', { event: 'INSERT', schema: DB_SCHEMA, table: 'dm_members', filter: `user_id=eq.${me.current}` }, (p) => {
          void learnThread((p.new as { thread_id: string }).thread_id);
        })
        .on('postgres_changes', { event: 'INSERT', schema: DB_SCHEMA, table: 'workspace_members', filter: `workspace_id=eq.${ws.current}` }, async (p) => {
          const m = p.new as { user_id: string; role: string };
          if (m.role === 'guest' || m.user_id === me.current) return;
          await learnProfiles([m.user_id], me.current);
          setPeople((xs) => (xs.includes(key(m.user_id)) ? xs : [...xs, key(m.user_id)]));
        })
        .subscribe(onLiveStatus());
      setReady(true);
    })();
    return () => {
      alive = false;
      cleanups.forEach((f) => f());
      if (live) sb().removeChannel(live);
    };
  }, [enabled, orgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the open conversation's messages (latest 300, oldest first), while the DMs screen is open
  useEffect(() => {
    if (!enabled || !viewing || !current) return;
    const other = current === 'AH' ? null : current;
    const thread = other ? threadOf.current.get(other) : undefined;
    if (!thread) return;
    // catching up reloads the open conversation even if it was loaded already
    if (syncSeen.current !== sync) {
      syncSeen.current = sync;
      loadedFor.current = '';
    }
    // loaded as soon as we know the conversation (from this device); not again when the list refreshes, nor when
    // you come back to DMs (it stayed live meanwhile): then it is only marked read
    if (loadedFor.current === thread) {
      markRead('dm:' + thread);
      update((d) => {
        const t = d.dms[current];
        if (t?.unread) t.unread = 0;
      });
      return;
    }
    loadedFor.current = thread;
    markRead('dm:' + thread);
    let alive = true;
    let done = false;
    (async () => {
      const { data, error } = await sb()
        .from('messages')
        .select('id, dm_id, user_id, parent_id, body, created_at, files, pinned_at, edited_at, card')
        .eq('dm_id', thread)
        .is('parent_id', null)
        .order('created_at', { ascending: false })
        .limit(300);
      if (!alive) return;
      if (error) {
        loadedFor.current = '';
        toast('Couldn’t load messages. Check your connection');
        return;
      }
      const rows = ((data ?? []) as Row[]).reverse();
      const msgs = rows.map((r) => toMsg(r));
      update((d) => {
        const t = (d.dms[current] ||= { last: '', unread: 0, msgs: [] });
        // your messages still sending (or not sent) stay
        t.msgs = keepLocal(t.msgs, msgs);
        t.unread = 0;
      });
      done = true;
      // the open conversation is on screen: the rest of Seek's start-up loads can go (lib/seek/firstPaint.ts)
      markFirstPaint();
      await hydrateReactions(update, msgs.map((m) => m.id), me.current);
    })();
    return () => {
      alive = false;
      // a finished load stays loaded; an unfinished one is tried again
      if (!done && loadedFor.current === thread) loadedFor.current = '';
    };
  }, [enabled, ready, current, sync, viewing]); // eslint-disable-line react-hooks/exhaustive-deps

  // catching up (back to the tab, back online, reconnected): reload the open conversation and unread counts
  useEffect(() => {
    if (!enabled || !sync || !ws.current) return;
    void unreadCounts(ws.current).then((counts) =>
      update((d) => {
        for (const [other, thread] of threadOf.current) {
          const t = d.dms[key(other)];
          if (t && !(viewingRef.current && key(other) === d.dm)) t.unread = counts.get('dm:' + thread) ?? 0;
        }
      }),
    );
  }, [sync]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!enabled) return null;
  return {
    ready,
    people,
    open: async (k) => {
      // k is a teammate's user id (teammates are keyed by id); 'AH' is you
      if (k === 'AH') return;
      let thread = threadOf.current.get(k);
      if (!thread) {
        const { data, error } = await sb().rpc('open_dm', { p_other: k });
        if (error || !data) {
          toast('Couldn’t start the conversation');
          return;
        }
        thread = data as string;
        remember(thread, k);
      }
      update((d) => {
        d.dm = k;
        const t = (d.dms[k] ||= { last: '', unread: 0, msgs: [] });
        t.unread = 0;
      });
    },
    send: async function send(text: string) {
      const k = current;
      const thread = threadOf.current.get(k);
      if (!thread) return;
      // it shows at once, marked "Sending…"; a send that hangs gives up after 20 seconds and shows as "Not sent"
      const local = showSending(update, (d) => (d.dms[k] ||= { last: '', unread: 0, msgs: [] }).msgs, text);
      let data: unknown = null;
      let error: unknown = null;
      try {
        ({ data, error } = await sb()
          .from('messages')
          .insert({ dm_id: thread, body: text })
          .select('id, dm_id, user_id, parent_id, body, created_at, files, pinned_at, edited_at, card')
          .abortSignal(AbortSignal.timeout(SEND_TIMEOUT_MS))
          .single());
      } catch (e) {
        error = e;
      }
      if (error || !data) {
        settle(update, local, () => send(text));
        return;
      }
      notifyOut();
      await addRow(data as Row);
      settle(update, local);
    },
    invite: (email, opts) => inviteByEmail(ws.current, me.current, email, opts),
  };
}
