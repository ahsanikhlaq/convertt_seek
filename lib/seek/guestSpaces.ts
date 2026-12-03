'use client';

import { useSyncExternalStore } from 'react';

/**
 * The client spaces a client (signed in as a guest) is in. A guest's spaces can be in any agency's workspace, so their
 * live subscriptions (new messages, edits, decisions) can't be narrowed by workspace; they are narrowed to these
 * spaces instead, so a guest's tab isn't sent (and the database doesn't check) every message in every organisation.
 * Set by the Clients screen (lib/seek/liveClients.ts) from the spaces it shows; read by the subscriptions.
 */

// the space ids, sorted and joined by ','; null until the Clients screen knows them ('' means none)
let key: string | null = null;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

export function setGuestSpaces(ids: string[]) {
  const k = [...ids].sort().join(',');
  if (k === key) return;
  key = k;
  subs.forEach((f) => f());
}

/** The guest's space ids as "a,b,c" ('' for none), or null while not known yet. Re-renders when they change. */
export function useGuestSpaces(): string | null {
  return useSyncExternalStore(subscribe, () => key, () => null);
}

/** A realtime filter for rows in the guest's spaces, or null when it can't be narrowed (not known yet, or none). */
// (Realtime takes at most 100 values in an "in" filter; more than that stays unfiltered, as before)
export const guestFilter = (k: string | null) => (k && k.split(',').length <= 100 ? `space_id=in.(${k})` : null);
