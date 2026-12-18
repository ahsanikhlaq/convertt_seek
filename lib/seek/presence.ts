'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { backendOn, sb } from './backend';
import { PEOPLE } from './data';
import { afterFirstPaint } from './firstPaint';

/**
 * Who's active. While you have Seek open and on screen, the app tells the server "I'm here" about every 90 seconds
 * (seen_now()), and sooner when you click or type after a quiet spell; teammates count as active if that was in the
 * last 6 minutes. Everyone else shows when they were last seen. People you can see are re-checked every minute
 * while Seek is on screen (a hidden tab does nothing, and catches up as soon as it is shown again).
 */

/** Active means seen in the last 6 minutes (the heartbeat is every 90 s, so missed beats don't flicker). */
export const ACTIVE_MS = 6 * 60_000;
// under 2 minutes: seek-notify sends push to people it hasn't heard from for 2 minutes, so someone using Seek
// must be re-announced before that
const BEAT_MS = 90_000;
// clicking or typing re-announces you sooner, so push notifications (sent when you've been away a couple of
// minutes) don't reach someone who is actively using Seek
const ACTIVITY_BEAT_MS = 60_000;
type Seen = { at: number | null; status: string };
const seen = new Map<string, Seen>();
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function refresh(me: string) {
  // everyone whose name we know (teammates, DM partners, client contacts), except you
  const ids = Object.keys(PEOPLE).filter((k) => UUID.test(k) && k !== me);
  if (!ids.length) return;
  const { data } = await sb().from('profiles').select('id, last_seen_at, status').in('id', ids.slice(0, 300));
  for (const r of (data ?? []) as { id: string; last_seen_at: string | null; status: string }[]) keep(r.id, r.last_seen_at ? Date.parse(r.last_seen_at) : null, r.status);
  emit();
}

/** Keeps the newest sighting of someone, so a screen that loaded a fresher one never disagrees with another. */
function keep(id: string, at: number | null, status: string) {
  const cur = seen.get(id);
  if (cur && cur.at != null && (at == null || cur.at > at)) seen.set(id, { at: cur.at, status: cur.status });
  else seen.set(id, { at, status });
}

/**
 * One presence for every screen: a page that loads people's last-seen times itself (People) shares them here,
 * and then shows what this store says, like the DM header, avatars and everywhere else.
 */
export function notePresence(rows: { id: string; at: number | null; status: string }[]) {
  if (!rows.length) return;
  for (const r of rows) if (UUID.test(r.id)) keep(r.id, r.at, r.status);
  emit();
}

/** Mounted once (app frame): says "I'm here" while Seek is open and keeps everyone's presence fresh. */
export function usePresence(me: string | null) {
  useEffect(() => {
    if (!backendOn || !me) return;
    let last = 0;
    let refreshed = 0;
    const visible = () => document.visibilityState === 'visible';
    const beat = (gap = 20_000) => {
      if (!visible() || Date.now() - last < gap) return;
      last = Date.now();
      void sb().rpc('seen_now').then(() => {});
    };
    const look = (gap = 0) => {
      if (!visible() || Date.now() - refreshed < gap) return;
      refreshed = Date.now();
      void refresh(me);
    };
    // the first "I'm here" and look at everyone wait until the open conversation is on screen (lib/seek/firstPaint.ts)
    const stopLater = afterFirstPaint(() => {
      beat();
      look();
    });
    const b = setInterval(() => beat(BEAT_MS - 5_000), BEAT_MS);
    const r = setInterval(() => look(55_000), 60_000);
    // back on screen: say you're here and catch up at once
    const onShow = () => {
      beat();
      look(10_000);
    };
    const onActivity = () => beat(ACTIVITY_BEAT_MS);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    return () => {
      stopLater();
      clearInterval(b);
      clearInterval(r);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [me]);
}

/** "5 min ago", "2 h ago", "yesterday at 4:10 PM", "Mon 10 Nov". */
function ago(t: number) {
  const m = Math.floor((Date.now() - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return Math.floor(m / 60) + ' h ago';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'yesterday at ' + time;
  if (Date.now() - t < 6 * 86_400_000) return d.toLocaleDateString([], { weekday: 'long' }) + ' at ' + time;
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === y.getFullYear() ? undefined : 'numeric' });
}

export type Presence = { known: boolean; active: boolean; label: string };
const DEMO_SEEN: Record<string, 1> = { MO: 1, SY: 1, ZA: 1 };

/** Someone's presence: active (green dot), or when they were last seen. Re-renders when it changes. */
export function usePresenceOf(id: string | null | undefined): Presence {
  useSyncExternalStore(subscribe, () => version, () => 0);
  // demo mode: the sample teammates look like a real team (two online, one seen an hour ago)
  if (!backendOn && id && DEMO_SEEN[id]) return { known: true, active: id !== 'ZA', label: id !== 'ZA' ? 'Active now' : 'Last seen 1 h ago' };
  if (!backendOn || !id || id === 'AH') return { known: false, active: false, label: '' };
  const p = seen.get(id);
  if (!p) return { known: false, active: false, label: '' };
  const recent = p.at != null && Date.now() - p.at < ACTIVE_MS;
  if (recent && p.status !== 'aw') return { known: true, active: true, label: 'Active now' };
  if (recent) return { known: true, active: false, label: 'Away' };
  return { known: true, active: false, label: p.at ? 'Last seen ' + ago(p.at) : 'Not active yet' };
}
