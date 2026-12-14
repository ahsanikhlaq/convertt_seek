'use client';

import { backendOn, saveStatus } from '@/lib/seek/backend';
import { isPaused, PAUSE_FOR, untilLabel } from '@/lib/seek/prefs';
import { useSeek } from '@/lib/seek/store';
import { Tile } from './ui';

const HINT = 'No sounds or desktop alerts while paused; everything still shows under the bell. They come back on by themselves.';

/**
 * Pause notifications for a while (a dropdown), or turn them back on. Saved so it follows you to other devices.
 * `field`: label above the select (default). `row`: a settings row, label and hint left, select right.
 * `compact`: just the select and one short hint line (the section heading is the label, kept for screen readers).
 */
export function PauseSelect({ id = 'pause', variant = 'field' }: { id?: string; variant?: 'field' | 'row' | 'compact' }) {
  const { s, update, toast } = useSeek();
  const paused = isPaused(s.me);
  const pick = async (v: string) => {
    const opt = PAUSE_FOR.find((o) => o[0] === v);
    const until = opt ? new Date(Date.now() + opt[2] * 60_000).toISOString() : null;
    if (backendOn) {
      const err = await saveStatus({ dndUntil: until });
      if (err) return toast(err);
    }
    update((d) => {
      d.me.dnd = !!until;
      d.me.dndUntil = until;
    });
    toast(opt ? 'Notifications paused for ' + opt[1] : 'Notifications are on');
  };
  const select = (
    <select id={id} className="inp" value={paused ? 'paused' : 'on'} onChange={(e) => void pick(e.target.value)}>
      {paused ? <option value="paused">Paused {untilLabel(s.me.dndUntil) || ''}</option> : <option value="on">Not paused</option>}
      {paused && <option value="on">Turn notifications back on</option>}
      {PAUSE_FOR.map(([v, l]) => (
        <option key={v} value={v}>
          {(paused ? 'Pause for ' : 'For ') + l}
        </option>
      ))}
    </select>
  );
  if (variant === 'row')
    return (
      <div className="srow">
        <Tile n="pause" t="amber" />
        <div className="srow-l">
          <label htmlFor={id}>Pause notifications</label>
          <small>{HINT}</small>
        </div>
        <div className="srow-c">{select}</div>
      </div>
    );
  if (variant === 'compact')
    return (
      <div className="fld">
        <label htmlFor={id} className="sr-only">
          Pause notifications
        </label>
        {select}
        <em>Alerts stay under the bell and turn back on by themselves.</em>
      </div>
    );
  return (
    <div className="fld">
      <label htmlFor={id}>Pause notifications</label>
      {select}
      <em>{HINT}</em>
    </div>
  );
}
