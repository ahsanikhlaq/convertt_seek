'use client';

/**
 * Zoom meetings for the person signed in (through the seek-zoom server function).
 *  · Connect once in Apps → Zoom. Seek can then create Zoom meetings in your Zoom account.
 *  · Scheduling a meeting with "Zoom" creates the Zoom meeting and puts its join link on the Seek meeting.
 *    Cancelling it in Seek deletes it in Zoom.
 *  · Huddles use a Zoom link when Google isn't connected but Zoom is.
 */
import { backendOn, knownUserId, openConsent, sb } from './backend';

export type ZoomStatus = { configured: boolean; connected: boolean; email: string };

async function call<T>(body: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  const { data, error } = await sb().functions.invoke('seek-zoom', { body });
  if (error) {
    try {
      const j = await (error as { context?: Response }).context?.json();
      if (j?.error) return { error: j.error };
    } catch {}
    return { error: 'Couldn’t reach Zoom. Check your connection' };
  }
  if (data?.error) return { error: data.error };
  return { data: data as T };
}

// the last status seen on this device, per person, so Apps and huddles don't wait for the server function
const SAVED = 'seek:zoomStatus:';
/** Your last-known Zoom status on this device (no network), or null when not checked here yet. */
export function knownZoomStatus(): ZoomStatus | null {
  const uid = knownUserId();
  if (!uid) return null;
  try {
    return JSON.parse(localStorage.getItem(SAVED + uid) || 'null') as ZoomStatus | null;
  } catch {
    return null;
  }
}
function keepStatus(st: ZoomStatus | null) {
  const uid = knownUserId();
  try {
    if (uid && st) localStorage.setItem(SAVED + uid, JSON.stringify(st));
    else if (uid) localStorage.removeItem(SAVED + uid);
  } catch {}
}

let cached: { at: number; p: Promise<ZoomStatus | null> } | null = null;
/** Whether Zoom is set up for Seek and connected for you (remembered for a minute, and on this device). */
export function zoomStatus(fresh = false): Promise<ZoomStatus | null> {
  if (!backendOn) return Promise.resolve(null);
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.p;
  const p = call<ZoomStatus>({ action: 'status' }).then((r) => {
    if (r.data) keepStatus(r.data);
    return r.data ?? null;
  });
  cached = { at: Date.now(), p };
  return p;
}

/** Sends you to Zoom's consent screen; it comes back to Apps. */
export async function connectZoom(): Promise<string | null> {
  // the consent screen comes back to Apps; remember where you were, to go back there afterwards, and which app is
  // connecting (a refusal can come back without a state saying whose it is)
  try {
    sessionStorage.setItem('seek.connecting', 'zoom');
    if (!location.pathname.startsWith('/apps')) sessionStorage.setItem('seek.afterConnect', location.pathname + location.search);
    else sessionStorage.removeItem('seek.afterConnect');
  } catch {}
  const r = await call<{ url: string }>({ action: 'start' });
  if (!r.data?.url) {
    try {
      sessionStorage.removeItem('seek.connecting');
      sessionStorage.removeItem('seek.afterConnect');
    } catch {}
    return r.error ?? 'Couldn’t start connecting Zoom';
  }
  openConsent(r.data.url);
  return null;
}

/**
 * Back on Apps from Zoom with ?code&state (state starts with "zoom."): saves the connection. Returns the error
 * message, or the account's email.
 */
export async function finishZoom(code: string, state: string): Promise<{ error: string | null; email: string }> {
  const r = await call<{ email: string }>({ action: 'finish', code, state });
  cached = null;
  if (r.error || !r.data) {
    keepStatus(null);
    return { error: r.error ?? 'Couldn’t connect Zoom. Try again', email: '' };
  }
  const email = String(r.data.email ?? '');
  keepStatus({ configured: true, connected: true, email });
  return { error: null, email };
}

export async function disconnectZoom(): Promise<string | null> {
  const r = await call({ action: 'disconnect' });
  cached = null;
  keepStatus(null);
  return r.error ?? null;
}

/** A scheduled Zoom meeting in your Zoom account. */
export function zoomMeeting(m: { space: string; title: string; startsAt: Date; minutes: number; agenda: string }) {
  return call<{ link: string; zoomId: string }>({ action: 'meeting', space: m.space, title: m.title, startsAt: m.startsAt.toISOString(), minutes: m.minutes, agenda: m.agenda });
}

export function attachZoomMeeting(meeting: number, zoomId: string) {
  return call({ action: 'attach', meeting, zoomId });
}

export function cancelZoomMeeting(meeting: number) {
  return call({ action: 'cancel', meeting });
}

/**
 * A Zoom link for right now, or null when you haven't connected Zoom. `connected`: already known to be connected
 * (saved on this device), so the status check is skipped.
 */
export async function instantZoom(title: string, connected = false): Promise<string | null> {
  if (!connected) {
    const st = await zoomStatus();
    if (!st?.connected) return null;
  }
  const r = await call<{ link: string }>({ action: 'instant', title });
  // check again next time (it may have been disconnected elsewhere)
  if (!r.data?.link && connected) keepStatus(null);
  return r.data?.link ?? null;
}
