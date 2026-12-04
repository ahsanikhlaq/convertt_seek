/**
 * "Schedule a call" from elsewhere in the app (a client's space, search): the Meetings page opens the scheduling
 * dialog when it mounts. Set it right before navigating to ROUTES.meetings; `/meetings?schedule` works too.
 */
let wanted = false;

export function requestSchedule() {
  wanted = true;
}

/** True once after requestSchedule() (or when the URL asks for it); clears the request. */
export function takeScheduleRequest() {
  const fromUrl = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('schedule');
  const hit = wanted || fromUrl;
  wanted = false;
  return hit;
}
