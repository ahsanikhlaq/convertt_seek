'use client';

import { useEffect } from 'react';
import { backendOn, DB_SCHEMA, sb } from './backend';
import type { ChatMessage, FeedItem, State , MessageCard } from './data';
import { toDbId, toUiId } from './live';
import { useSeek } from './store';
import { guestFilter, useGuestSpaces } from './guestSpaces';

/**
 * What every live conversation shares (channels, DMs and client spaces): saved reactions, deleting your own
 * messages (removed for everyone, live), and each person's read position (so unread counts survive a reload).
 */

/** Every feed in the app state (channels, DMs, client spaces). */
function* feeds(d: State): Generator<FeedItem[]> {
  for (const list of Object.values(d.workspaces.C.msgs)) if (list) yield list;
  for (const t of Object.values(d.dms)) if (t) yield t.msgs;
  for (const list of Object.values(d.lc ?? {})) if (list) yield list;
}

// ---------------------------------------------------------------- messages on their way, and ones that didn't send
// Your message shows in its conversation at once, dimmed and marked "Sending…", while it is saved; the saved one
// replaces it when it arrives. A send that fails (or takes longer than SEND_TIMEOUT_MS) stays, marked "Not sent",
// with Retry; it is retried by itself when the connection comes back. Local ids are negative, so they never clash
// with saved messages (and start from the clock, so they don't clash with ones saved on this device last time).
const retries = new Map<number, () => Promise<void>>();
let localId = -1 - (Date.now() % 1_000_000_000);
// the local messages made since this page loaded (older ones saved on this device have nothing behind them)
const ours = new Set<number>();
type Update = (fn: (d: State) => void) => void;

/** A send that takes longer than this shows as "Not sent" (it may still be saved later; see dropEcho). */
export const SEND_TIMEOUT_MS = 20_000;

/** Shows your message in the feed straight away, marked "Sending…". Returns its local id, for settle(). */
export function showSending(update: Update, list: (d: State) => FeedItem[], text: string): number {
  const id = localId--;
  ours.add(id);
  const t = new Date();
  const time = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  update((d) => {
    list(d).push({ kind: 'msg', id, who: 'AH', time, text, sending: true });
  });
  return id;
}

/**
 * The send finished. Saved (no retry given): the "Sending…" copy goes, as the caller adds the saved message.
 * Failed: it turns into "Not sent", with Retry. Nothing happens if the saved copy already replaced it.
 */
export function settle(update: Update, id: number, retry?: () => Promise<void>) {
  update((d) => {
    if (!retry) {
      dropLocal(d, id);
      return;
    }
    onMessage(d, id, (m) => {
      delete m.sending;
      m.failed = true;
      retries.set(id, retry);
    });
  });
}

/**
 * Your own message has just been added to this conversation (live, or from the send): the local copy with the same
 * text ("Sending…" or "Not sent") goes, so it never shows twice. A send that timed out can still be saved later.
 * Call inside update(), only when the saved message was newly added.
 */
export function dropEcho(list: FeedItem[], text: string) {
  const i = list.findIndex((x) => x.kind === 'msg' && x.id < 0 && x.who === 'AH' && (x.sending || x.failed) && x.text === text);
  if (i < 0) return;
  retries.delete(list[i].id);
  list.splice(i, 1);
}

/**
 * A conversation was (re)loaded from the server: your messages still sending or not sent stay at the end, unless
 * their saved copy is among the messages that weren't there before.
 */
export function keepLocal(prev: FeedItem[] | undefined, next: FeedItem[]): FeedItem[] {
  const local = (prev ?? []).filter((x): x is ChatMessage => x.kind === 'msg' && ours.has(x.id) && (!!x.sending || !!x.failed));
  if (!local.length) return next;
  const had = new Set((prev ?? []).map((x) => x.id));
  const fresh = next.filter((x): x is ChatMessage => x.kind === 'msg' && x.who === 'AH' && !had.has(x.id)).map((x) => x.text);
  const out = [...next];
  for (const m of local) {
    const j = fresh.indexOf(m.text);
    if (j >= 0) {
      fresh.splice(j, 1);
      retries.delete(m.id);
    } else out.push(m);
  }
  return out;
}

/** Runs fn once, ms after the last call (calls in between are folded into that one). cancel() drops a pending one. */
export function debounced(fn: () => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | null = null;
  const call = () => {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn();
    }, ms);
  };
  call.cancel = () => {
    if (t) clearTimeout(t);
    t = null;
  };
  return call;
}

/**
 * Runs fn ms after a call, and never more than once every `gap` ms: calls while one is waiting are folded into it,
 * and a call within `gap` of the last run waits until the gap is over. cancel() drops a pending one.
 */
export function throttled(fn: () => void, ms: number, gap: number) {
  let t: ReturnType<typeof setTimeout> | null = null;
  let last = 0;
  const call = () => {
    if (t) return;
    t = setTimeout(() => {
      t = null;
      last = Date.now();
      fn();
    }, Math.max(ms, gap - (Date.now() - last)));
  };
  call.cancel = () => {
    if (t) clearTimeout(t);
    t = null;
  };
  return call;
}

function dropLocal(d: State, id: number) {
  for (const list of feeds(d)) {
    const i = list.findIndex((x) => x.kind === 'msg' && x.id === id);
    if (i >= 0) list.splice(i, 1);
  }
}

/** Sends a "Not sent" message again (it is removed first; it comes back marked if this fails too). */
export async function retryUnsent(update: (fn: (d: State) => void) => void, id: number) {
  const fn = retries.get(id);
  update((d) => dropLocal(d, id));
  retries.delete(id);
  if (fn) await fn();
}

export const canRetry = (id: number) => retries.has(id);

export function discardUnsent(update: (fn: (d: State) => void) => void, id: number) {
  retries.delete(id);
  update((d) => dropLocal(d, id));
}

/** Runs fn on the message with this UI id, wherever it is. */
export function onMessage(d: State, uiId: number, fn: (m: ChatMessage, list: FeedItem[]) => void) {
  for (const list of feeds(d)) {
    const m = list.find((x): x is ChatMessage => x.kind === 'msg' && x.id === uiId);
    if (m) {
      fn(m, list);
      return;
    }
  }
}

/** Loads saved reactions for these messages and writes the counts (and yours) onto them. */
export async function hydrateReactions(update: (fn: (d: State) => void) => void, uiIds: number[], me: string | null) {
  const ids = uiIds.map(toDbId).filter((x): x is number => x != null);
  if (!ids.length) return;
  const { data } = await sb().from('reactions').select('message_id, user_id, emoji').in('message_id', ids.slice(-400));
  const byMsg = new Map<number, { rx: Record<string, number>; mx: string[] }>();
  for (const r of (data ?? []) as { message_id: number; user_id: string; emoji: string }[]) {
    const e = byMsg.get(r.message_id) ?? { rx: {}, mx: [] };
    e.rx[r.emoji] = (e.rx[r.emoji] || 0) + 1;
    if (r.user_id === me) e.mx.push(r.emoji);
    byMsg.set(r.message_id, e);
  }
  if (!byMsg.size) return;
  update((d) => {
    for (const [id, e] of byMsg)
      onMessage(d, toUiId(id), (m) => {
        m.rx = e.rx;
        m.mx = e.mx;
      });
  });
}

/** Adds or removes your reaction (saved; others see it live). */
export async function setReaction(uiId: number, emoji: string, on: boolean): Promise<boolean> {
  const id = toDbId(uiId);
  if (id == null) return false;
  const q = on ? sb().from('reactions').insert({ message_id: id, emoji }) : sb().from('reactions').delete().eq('message_id', id).eq('emoji', emoji);
  const { error } = await q;
  return !error || error.code === '23505';
}

/** Deletes one of your own messages, for everyone. */
export async function deleteMessage(uiId: number): Promise<boolean> {
  const id = toDbId(uiId);
  if (id == null) return false;
  const { error } = await sb().from('messages').delete().eq('id', id);
  return !error;
}

// ---- read positions: 'ch:<channel>', 'dm:<thread>', 'sp:<space>:<lane>'
const lastMark = new Map<string, number>();
const trailing = new Map<string, ReturnType<typeof setTimeout>>();
/**
 * Saves that you've read this conversation up to now (at most every 3 seconds per conversation; a call inside that
 * window is saved once it ends, so the last message you saw always counts as read).
 */
export function markRead(conv: string) {
  if (!backendOn) return;
  const t = Date.now();
  const wait = 3000 - (t - (lastMark.get(conv) ?? 0));
  if (wait > 0) {
    if (!trailing.has(conv))
      trailing.set(
        conv,
        setTimeout(() => {
          trailing.delete(conv);
          markRead(conv);
        }, wait),
      );
    return;
  }
  lastMark.set(conv, t);
  // supabase-js only sends a query once it is awaited (or then-ed)
  void sb()
    .from('reads')
    .upsert({ conv, last_read_at: new Date().toISOString() }, { onConflict: 'user_id,conv' })
    .then(({ error }) => {
      if (error) lastMark.delete(conv);
    });
}

// ---- one request for the same data asked for at (nearly) the same time, e.g. team chat and DMs starting together
const sharedCalls = new Map<string, { at: number; p: Promise<unknown> }>();
export function shared<T>(key: string, fn: () => Promise<T>, ms = 3000): Promise<T> {
  const hit = sharedCalls.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.p as Promise<T>;
  const p = fn();
  sharedCalls.set(key, { at: Date.now(), p });
  p.catch(() => {
    if (sharedCalls.get(key)?.p === p) sharedCalls.delete(key);
  });
  return p;
}

/** Unread counts per conversation in this organisation (channels and DMs). */
export function unreadCounts(orgId: string): Promise<Map<string, number>> {
  return shared('unread:' + orgId, async () => {
    const { data } = await sb().rpc('unread_counts', { p_ws: orgId });
    return new Map(((data ?? []) as { conv: string; n: number }[]).map((r) => [r.conv, r.n]));
  }, 2000);
}

/**
 * The client space conversation on screen ("<space>:<client|team>"), set by the Clients screen. New messages there
 * don't count as unread (the screen marks them read).
 */
export const viewingSpace: { key: string | null } = { key: null };

/** Unread messages per client space conversation for the team ("<space>:<lane>" → count); empty if unavailable. */
// (shared: team chat and the Clients screen both ask for them when Seek starts on Clients)
export function spaceUnreadCounts(orgId: string): Promise<Record<string, number>> {
  return shared('spUnread:' + orgId, async () => {
    const { data, error } = await sb().rpc('space_unread_counts', { p_ws: orgId });
    if (error) return {};
    const out: Record<string, number> = {};
    for (const r of (data ?? []) as { space_id: string; lane: string; n: number }[]) if (r.n > 0) out[r.space_id + ':' + r.lane] = r.n;
    return out;
  }, 2000).then((out) => ({ ...out })); // each caller gets its own copy (they edit it)
}

/** The workspace's members (user id and role), shared by team chat and DMs. */
export function workspaceMembers(orgId: string): Promise<{ user_id: string; role: string }[]> {
  return shared('members:' + orgId, async () => {
    const { data, error } = await sb().from('workspace_members').select('user_id, role').eq('workspace_id', orgId);
    if (error) throw error;
    return (data ?? []) as { user_id: string; role: string }[];
  });
}

/**
 * New messages arrive on one live subscription (team chat's, filtered to the open organisation); the DM rows in it
 * are handed to DMs through here, so the two don't each subscribe to the same messages. Client space rows go to the
 * team's Clients screen the same way while it is open (a client, signed in as a guest, has its own subscription).
 */
export const messageSinks: { dm: ((row: Record<string, unknown>) => void) | null; space: ((row: Record<string, unknown>) => void) | null } = { dm: null, space: null };

/** Live reactions and deletions from everyone, applied to whatever is on screen. Mounted once, in the app frame. */
export function useLiveSync(me: string | null) {
  const { s, update } = useSeek();
  const on = backendOn && !!me && (s.session === 'in' || s.session === 'client');
  // the team only needs edits in the open organisation; a client's spaces can be in any agency's, so theirs are
  // narrowed to their spaces once the Clients screen knows them (unfiltered until then, as before)
  const ws = s.session === 'in' ? (s.orgId ?? null) : null;
  const guest = useGuestSpaces();
  const guestKey = s.session === 'client' ? guest : null;
  const edits = ws ? `workspace_id=eq.${ws}` : guestFilter(guestKey);
  // a client in no space has no messages to see edited
  const noEdits = s.session === 'client' && guestKey === '';
  useEffect(() => {
    if (!on) return;
    // back online: send whatever didn't go through
    const onOnline = () => {
      for (const id of [...retries.keys()]) void retryUnsent(update, id);
    };
    addEventListener('online', onOnline);
    // reactions and deletions can't be narrowed on the server (no workspace on a reaction; a delete only carries its
    // id), but they cost no request here: one for a message that isn't on screen changes nothing
    let ch = sb()
      .channel('seek-sync:' + me)
      .on('postgres_changes', { event: 'INSERT', schema: DB_SCHEMA, table: 'reactions' }, (p) => {
        const r = p.new as { message_id: number; user_id: string; emoji: string };
        if (r.user_id === me) return; // already shown when you reacted
        update((d) =>
          onMessage(d, toUiId(r.message_id), (m) => {
            m.rx = { ...(m.rx ?? {}), [r.emoji]: (m.rx?.[r.emoji] ?? 0) + 1 };
          }),
        );
      })
      .on('postgres_changes', { event: 'DELETE', schema: DB_SCHEMA, table: 'reactions' }, (p) => {
        const r = p.old as { message_id?: number; user_id?: string; emoji?: string };
        if (!r.message_id || !r.emoji || r.user_id === me) return;
        update((d) =>
          onMessage(d, toUiId(r.message_id!), (m) => {
            const n = (m.rx?.[r.emoji!] ?? 0) - 1;
            const rx = { ...(m.rx ?? {}) };
            if (n > 0) rx[r.emoji!] = n;
            else delete rx[r.emoji!];
            m.rx = rx;
          }),
        );
      })
      .on('postgres_changes', { event: 'DELETE', schema: DB_SCHEMA, table: 'messages' }, (p) => {
        const id = (p.old as { id?: number }).id;
        if (!id) return;
        update((d) => removeEverywhere(d, id));
      });
    // edits, pins and changed cards (e.g. a cancelled meeting), client spaces included (the Clients screen leaves
    // them to this one subscription)
    if (!noEdits)
      ch = ch.on('postgres_changes', { event: 'UPDATE', schema: DB_SCHEMA, table: 'messages', ...(edits ? { filter: edits } : {}) }, (p) => {
        const r = p.new as { id: number; body: string; edited_at: string | null; pinned_at: string | null; card: MessageCard | null };
        if (!r.id) return;
        update((d) =>
          onMessage(d, toUiId(r.id), (m) => {
            m.text = r.body;
            m.edited = !!r.edited_at;
            m.pinned = !!r.pinned_at;
            if (r.card) m.card = r.card;
          }),
        );
      });
    ch.subscribe();
    return () => {
      removeEventListener('online', onOnline);
      sb().removeChannel(ch);
    };
  }, [on, me, edits, noEdits]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Removes a deleted message (or thread reply) from every feed. */
export function removeEverywhere(d: State, dbId: number) {
  const ui = toUiId(dbId);
  for (const list of feeds(d)) {
    const i = list.findIndex((x) => x.kind === 'msg' && x.id === ui);
    if (i >= 0) list.splice(i, 1);
    for (const x of list)
      if (x.kind === 'msg' && x.thread?.length) x.thread = x.thread.filter((r) => (r as { dbId?: number }).dbId !== dbId);
  }
}
