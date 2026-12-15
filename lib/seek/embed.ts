'use client';

/**
 * Seek shown inside Convertt Space (its Messages panel): Space opens https://<seek>/?embed=1 (or /open?dm=…&embed=1)
 * in an iframe. Embed mode lasts for the tab's session, marks <html> with .seek-embed (styles in seek-space.css), and
 * tells Space the unread total so its badge stays current without asking Seek's server:
 *   window.parent.postMessage({ seek: 'unread', unread: <n> }, <Space's origin>)
 * Messages go only to the origins below; the frame-ancestors header in next.config.mjs keeps Seek out of anyone
 * else's frames.
 */
import { useEffect } from 'react';
import type { State } from './data';

const KEY = 'seek.embed';
const SPACE_ORIGINS = ['https://convertt-space.vercel.app', ...(process.env.NEXT_PUBLIC_SEEK_FRAME_ORIGINS || '').split(/[\s,]+/).filter(Boolean)];

export function inEmbed() {
  if (typeof window === 'undefined' || window.parent === window) return false;
  try {
    if (new URLSearchParams(location.search).get('embed') === '1') sessionStorage.setItem(KEY, '1');
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Space's origin, if Seek is framed by Space (the browser reports the framer's origin to the frame). */
function spaceOrigin() {
  try {
    const anc = (location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
    const o = anc?.length ? anc[0] : document.referrer ? new URL(document.referrer).origin : '';
    return SPACE_ORIGINS.includes(o) ? o : null;
  } catch {
    return null;
  }
}

export function unreadTotal(s: State) {
  const ws = s.workspaces[s.wsId];
  const ch = (ws?.channels ?? []).reduce((n, c) => n + (c.unread || 0), 0);
  const dm = Object.values(s.dms ?? {}).reduce((n, t) => n + (t?.unread || 0), 0);
  return ch + dm;
}

export function useEmbed(s: State) {
  const on = inEmbed();
  useEffect(() => {
    document.documentElement.classList.toggle('seek-embed', on);
  }, [on]);
  const total = on ? unreadTotal(s) : 0;
  useEffect(() => {
    if (!on) return;
    const o = spaceOrigin();
    if (o) window.parent.postMessage({ seek: 'unread', unread: total }, o);
  }, [on, total]);
}
