'use client';

import type { State } from './data';
import type { NotifySchedule } from './backend';

/** Whether now is inside your notification schedule (always, when you have none). Uses your time zone. */
export function inSchedule(sch: NotifySchedule | null | undefined, tz?: string) {
  if (!sch || !sch.days?.length) return true;
  let day = new Date().getDay();
  let mins = new Date().getHours() * 60 + new Date().getMinutes();
  try {
    if (tz && tz.includes('/')) {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
      day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
      mins = Number(get('hour')) * 60 + Number(get('minute'));
    }
  } catch {}
  const toM = (x: string) => {
    const [h, m] = x.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const a = toM(sch.from);
  const b = toM(sch.to);
  if (!sch.days.includes(day)) return false;
  return a <= b ? mins >= a && mins < b : mins >= a || mins < b;
}

/** Whether your notifications are paused right now (a pause ends by itself at its time). */
export function isPaused(me: State['me']) {
  if (!me.dnd) return false;
  return !me.dndUntil || new Date(me.dndUntil).getTime() > Date.now();
}

/** How long you can pause notifications for: [value, label, minutes]. */
export const PAUSE_FOR: [string, string, number][] = [
  ['30m', '30 minutes', 30],
  ['1h', '1 hour', 60],
  ['2h', '2 hours', 120],
  ['4h', '4 hours', 240],
  ['1d', '1 day', 24 * 60],
  ['1w', '1 week', 7 * 24 * 60],
];

/** "until 4:30 PM" or "until Fri 9:00 AM" for a pause end time. */
export function untilLabel(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return 'until ' + (sameDay ? time : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + time);
}

// Settings that belong to this device only (like Slack's per-device preferences).
const ENTER = 'seek:enterSends';
const PREVIEWS = 'seek:previews';
function read(k: string, fallback: string) {
  try {
    return localStorage.getItem(k) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}

/** true: Enter sends and Shift+Enter starts a new line. false: Enter starts a new line and Ctrl/⌘+Enter sends. */
export const enterSends = () => read(ENTER, '1') === '1';
export const setEnterSends = (on: boolean) => write(ENTER, on ? '1' : '0');

/** Whether pictures in messages show as previews (otherwise as file cards). */
export const showPreviews = () => read(PREVIEWS, '1') === '1';
export const setShowPreviews = (on: boolean) => write(PREVIEWS, on ? '1' : '0');

// Display (this device): message text size and density. Applied to <html> as data attributes the CSS reads.
const MSGSIZE = 'seek:msgSize';
const DENSITY = 'seek:density';
export type MsgSize = 's' | 'm' | 'l';
export type Density = 'comfy' | 'compact';
export const msgSize = (): MsgSize => {
  const v = read(MSGSIZE, 'm');
  return v === 's' || v === 'l' ? v : 'm';
};
export const density = (): Density => (read(DENSITY, 'comfy') === 'compact' ? 'compact' : 'comfy');
/** Puts this device's display settings on the page (on load, and after each change). */
export function applyDisplay() {
  if (typeof document === 'undefined') return;
  const h = document.documentElement;
  const sz = msgSize();
  if (sz === 'm') h.removeAttribute('data-msgsize');
  else h.setAttribute('data-msgsize', sz);
  if (density() === 'compact') h.setAttribute('data-density', 'compact');
  else h.removeAttribute('data-density');
}
export const setMsgSize = (v: MsgSize) => {
  write(MSGSIZE, v);
  applyDisplay();
};
export const setDensity = (v: Density) => {
  write(DENSITY, v);
  applyDisplay();
};
