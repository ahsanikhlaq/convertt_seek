'use client';

import { useEffect, useRef } from 'react';
import type { PersonKey } from './data';
import type { RouteKey } from './routes';
import { useSeek } from './store';

/**
 * Every conversation has its own address: /channels?c=<channel>, /dms?with=<person>, /clients?space=<space>.
 * The open conversation is kept in the address bar (a new history entry each time you switch, so Back returns to
 * the previous one), and an address with one of these opens that conversation (links, bookmarks, notifications).
 */
export const CONV_PARAM: Partial<Record<RouteKey, string>> = { channels: 'c', dms: 'with', clients: 'space' };

/** True when the address names a conversation (phones then open it directly instead of the list). */
export function hasConvParam(route: RouteKey | null): boolean {
  const k = route ? CONV_PARAM[route] : undefined;
  return !!k && typeof location !== 'undefined' && !!new URLSearchParams(location.search).get(k);
}

/** Keeps the open conversation and the address in step, both ways. */
export function useConversationUrl(route: RouteKey | null) {
  const { s, update } = useSeek();
  const key = route ? CONV_PARAM[route] : undefined;
  const cur = key === 'c' ? s.workspaces[s.wsId]?.ch : key === 'with' ? s.dm : key === 'space' ? s.cs : undefined;
  // the conversation the address asked for, until the state has caught up with it
  const asked = useRef<string | null>(null);

  // address → conversation: on arrival, and on Back / Forward
  useEffect(() => {
    if (!key) return;
    const read = () => {
      const v = new URLSearchParams(location.search).get(key);
      if (!v) return;
      asked.current = v;
      update((d) => {
        if (key === 'c') {
          const w = d.workspaces[d.wsId];
          if (w && w.ch !== v) w.ch = v;
        } else if (key === 'with') {
          if (d.dm !== v) d.dm = v as PersonKey;
        } else if (d.cs !== v) d.cs = v;
      });
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, [key, update]);

  // conversation → address: switching adds a history entry; the first one only fills in the address
  useEffect(() => {
    if (!key || !cur) return;
    if (asked.current !== null) {
      if (cur !== asked.current) return;
      asked.current = null;
    }
    const u = new URL(location.href);
    const was = u.searchParams.get(key);
    if (was === cur) return;
    u.searchParams.set(key, cur);
    if (was) history.pushState(history.state, '', u);
    else history.replaceState(history.state, '', u);
  }, [key, cur]);
}
