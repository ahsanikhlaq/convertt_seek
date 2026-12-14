/**
 * Feature switches. A feature that is off still shows its controls, greyed out with a "Coming soon" pill (see
 * ComingSoon in components/seek/ui.tsx), and its code stays in place: flip it to true to bring it back.
 *  · huddles: channel huddles and DM calls (header buttons, /huddle and /call, Join on HUDDLE cards)
 *  · zoom: connecting Zoom in Apps and choosing Zoom when scheduling a meeting
 *  · webPush: browser push / desktop-alert prompts (the Seek desktop app keeps its own native notifications)
 */
export const FEATURES = {
  huddles: false,
  zoom: false,
  webPush: false,
} as const;

export type Feature = keyof typeof FEATURES;

/** True inside the Seek desktop app (Electron; its preload adds window.seekDesktop). */
export const inDesktopApp = () => typeof window !== 'undefined' && !!(window as unknown as { seekDesktop?: unknown }).seekDesktop;

/** Desktop alerts / push are offered in the browser only when webPush is on; the desktop app always has them. */
export const desktopAlertsOn = () => FEATURES.webPush || inDesktopApp();

export const SOON_TOAST: Record<Feature, string> = {
  huddles: 'Huddles and calls are coming soon',
  zoom: 'Zoom is coming soon',
  webPush: 'Push notifications are coming soon',
};
