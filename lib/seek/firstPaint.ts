'use client';

/**
 * Loading the open conversation first. A signed-in tab asks the server for a lot when it starts (notifications,
 * presence, decisions, emoji, saved items, tasks, reminders, other organisations' unread counts…), and the browser
 * only sends a handful of requests at a time, so the one for the messages you're looking at used to wait behind
 * them. Anything that isn't needed for the first screen goes through afterFirstPaint(): it starts once the open
 * conversation's messages are on screen (markFirstPaint()), or FIRST_PAINT_MS after it was asked for, whichever
 * comes first, and then when the browser is idle. After the first paint, it runs (when idle) straight away.
 */

// screens with no conversation (Decisions, People, …) never mark a first paint; their background loads wait this long
const FIRST_PAINT_MS = 1500;
// an idle moment, but no later than this (a busy page has none for a while)
const IDLE_MAX_MS = 500;

let painted = false;
const waiting = new Set<() => void>();

/** The open conversation's messages are on screen: what waited for them can start. Only the first call counts. */
export function markFirstPaint() {
  if (painted || typeof window === 'undefined') return;
  painted = true;
  // after the browser has drawn them, not in the same task as the update that shows them
  requestAnimationFrame(() =>
    setTimeout(() => {
      const fns = [...waiting];
      waiting.clear();
      fns.forEach((f) => f());
    }, 0),
  );
}

/** Runs fn once the first messages are on screen (or after FIRST_PAINT_MS), when the browser is idle. Returns a cancel. */
export function afterFirstPaint(fn: () => void, maxWait = FIRST_PAINT_MS): () => void {
  if (typeof window === 'undefined') return () => {};
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;
  const run = () => {
    if (over) return;
    over = true;
    fn();
  };
  const start = () => {
    waiting.delete(start);
    clearTimeout(timer);
    if (over || idle !== undefined) return;
    if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run, { timeout: IDLE_MAX_MS });
    else timer = setTimeout(run, 0);
  };
  if (painted) start();
  else {
    waiting.add(start);
    timer = setTimeout(start, maxWait);
  }
  return () => {
    over = true;
    waiting.delete(start);
    clearTimeout(timer);
    if (idle !== undefined && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
  };
}
