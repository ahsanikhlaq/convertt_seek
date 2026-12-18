import type { RouteKey } from './routes';

/**
 * Phones work like Slack: Home, Clients and DMs open on their list (channels, client spaces, conversations), and
 * tapping one opens that chat full screen, with a back arrow to the list. Anything that opens a chat directly (a
 * notification, a link, a search result) skips the list.
 * Meetings, People, Files and Apps open straight on their content (everyone, every file, every meeting, every app):
 * their sidebar is only filters, which show as chips at the top of the page instead.
 */
export const LIST_FIRST: RouteKey[] = ['channels', 'clients', 'dms'];

export const phoneNow = () => typeof window !== 'undefined' && window.matchMedia('(max-width:760px)').matches;

// the app's first screen opens on its list too
let wish = true;

/** A bottom-bar tab was tapped: the next screen shows its list. */
export function wantList() {
  wish = true;
}

/** On each screen change: should the list show (phones, list screens, after a tab tap or at start)? */
export function takeListWish(route: RouteKey | null): boolean {
  const w = wish;
  wish = false;
  return w && !!route && LIST_FIRST.includes(route) && phoneNow();
}
