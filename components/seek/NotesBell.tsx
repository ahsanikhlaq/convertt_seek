'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { backendOn, currentAccount, forgetAccount, preferOrg } from '@/lib/seek/backend';
import type { Note } from '@/lib/seek/data';
import { markNotesRead, openNote } from '@/lib/seek/liveNotes';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { Avatar } from './ui';
import { desktopAlertsOn } from '@/lib/seek/features';
import { Ic, type IconKey } from './icons';
import { localMeetingText } from '@/lib/seek/format';

const ICON: Record<Note['kind'], IconKey> = { dm: 'mail', mention: 'at', reply: 'reply', client: 'users', team: 'users', approval: 'check', task: 'task', reminder: 'alarm', channel: 'hash', keyword: 'star', huddle: 'huddle' };

type Filter = 'all' | 'unread' | 'mentions';
const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['unread', 'Unread'],
  ['mentions', 'Mentions'],
];
const isMention = (n: Note) => n.kind === 'mention' || n.kind === 'keyword' || n.kind === 'reply';
const EMPTY: Record<Filter, string> = {
  all: 'Nothing yet. Mentions, DMs, thread replies and client messages show here.',
  unread: 'You’re all caught up.',
  mentions: 'No mentions or thread replies yet.',
};

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return m + 'm';
  const h = Math.round(m / 60);
  return h < 24 ? h + 'h' : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// demo mode (no backend): a few sample notifications, so the bell looks and behaves as it does for real
const minsAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();
const DEMO: Note[] = [
  { id: -1, kind: 'mention', title: 'Syed mentioned you in #launch-squad', body: 'Can you take the Safari menu bug today?', conv: 'ch:x', actor: 'SY', at: minsAgo(4), read: false },
  { id: -2, kind: 'dm', title: 'Momina', body: 'Staging is green again. Have a look when you can.', conv: 'dm:x', actor: 'MO', at: minsAgo(26), read: false },
  { id: -3, kind: 'reply', title: 'Zara replied to your thread', body: 'Done, the new hero image is in Files.', conv: 'ch:x', actor: 'ZA', at: minsAgo(95), read: false },
  { id: -4, kind: 'client', title: 'Chris Hale in hollow-bright-website-relaunch', body: 'Approved the homepage. Go ahead with the inner pages.', conv: 'sp:x:client', actor: 'CH', at: minsAgo(60 * 5), read: true },
  { id: -5, kind: 'reminder', title: 'Reminder', body: 'Send the weekly report to Northline Legal', conv: 'ch:x', actor: null, at: minsAgo(60 * 26), read: true },
];

/** The 🔔 button with its unread count, and the list it opens: a dropdown on computers, a sheet on phones. */
export function NotesBell({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [perm, setPerm] = useState<NotificationPermission | 'none'>('none');
  const box = useRef<HTMLDivElement>(null);
  const [demoRead, setDemoRead] = useState<Set<number>>(new Set());
  const notes: Note[] = backendOn ? (s.notes ?? []) : DEMO.map((n) => (demoRead.has(n.id) ? { ...n, read: true } : n));
  const unread = notes.filter((n) => !n.read).length;
  const shown = notes.filter((n) => (filter === 'unread' ? !n.read : filter === 'mentions' ? isMention(n) : true));

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) setPerm(Notification.permission);
  }, [open]);

  // close on a click outside or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const go = async (n: Note) => {
    setOpen(false);
    if (!backendOn) {
      setDemoRead((r) => new Set(r).add(n.id));
      return;
    }
    // from another workspace you're in: switch to it and open the message there
    if (n.ws && s.orgId && n.ws !== s.orgId && (s.orgs ?? []).some((o) => o.id === n.ws)) {
      if (!n.read) await markNotesRead([n.id]);
      preferOrg(n.ws);
      forgetAccount();
      location.assign(n.messageId ? '/open?m=' + n.messageId : '/channels');
      return;
    }
    const me = (await currentAccount())?.id ?? null;
    let to = '';
    update((d) => {
      to = openNote(n, d, me);
      const x = d.notes?.find((y) => y.id === n.id);
      if (x) x.read = true;
    });
    if (!n.read) void markNotesRead([n.id]);
    router.push(to || '/channels');
  };

  const readAll = () => {
    if (!backendOn) {
      setDemoRead(new Set(DEMO.map((n) => n.id)));
      return;
    }
    update((d) => {
      for (const n of d.notes ?? []) n.read = true;
    });
    void markNotesRead('all');
  };

  const askDesktop = async () => {
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      toast(p === 'granted' ? 'Desktop alerts are on' : 'Desktop alerts are blocked in your browser settings');
    } catch {
      toast('This browser doesn’t support desktop alerts');
    }
  };

  return (
    <div ref={box} className="nbell">
      <button
        type="button"
        className={'btn ' + (size === 'sm' ? 'sm ' : '') + 'ghost nbtn' + (open ? ' on' : '')}
        onClick={() => setOpen((o) => !o)}
        aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Ic n="bell" size={18} />
        {unread > 0 && <span className="nbadge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="notes-scrim" aria-hidden="true" onMouseDown={() => setOpen(false)} />
          <div className="notes" role="dialog" aria-label="Notifications">
            <div className="nh">
              <b>Notifications</b>
              {unread > 0 && (
                <button type="button" className="linkbtn" onClick={readAll}>
                  Mark all read
                </button>
              )}
              <button type="button" className="nclose" onClick={() => setOpen(false)} aria-label="Close notifications">
                <Ic n="close" size={16} />
              </button>
            </div>
            <div className="nf" role="tablist" aria-label="Show">
              {FILTERS.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={filter === k} className={'nfb' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>
                  {label}
                  {k === 'unread' && unread > 0 && <span className="nfc">{unread > 99 ? '99+' : unread}</span>}
                </button>
              ))}
            </div>
            {perm === 'default' && desktopAlertsOn() && (
              <button type="button" className="ndesk" onClick={askDesktop}>
                <Ic n="monitor" /> Get desktop alerts when Seek isn’t in front
              </button>
            )}
            <div className="nl">
              {shown.length ? (
                shown.map((n) => (
                  <button key={n.id} type="button" className={'ni' + (n.read ? '' : ' unread')} onClick={() => void go(n)}>
                    <span className="nav">
                      {n.actor ? <Avatar k={n.actor} size={36} /> : <span className="nicon"><Ic n={ICON[n.kind]} size={18} /></span>}
                      {n.actor && (
                        <span className="nkind" aria-hidden="true">
                          <Ic n={ICON[n.kind]} size={11} />
                        </span>
                      )}
                    </span>
                    <span className="x">
                      <b>{n.title}</b>
                      {n.ws && s.orgId && n.ws !== s.orgId && <small className="notews">in {(s.orgs ?? []).find((o) => o.id === n.ws)?.name ?? 'another workspace'}</small>}
                      <small>{localMeetingText(n.body, n.at)}</small>
                    </span>
                    <span className="t">
                      {ago(n.at)}
                      {!n.read && <i className="ndot" aria-label="Unread" />}
                    </span>
                  </button>
                ))
              ) : (
                <div className="nempty">
                  <Ic n="bell" size={22} />
                  <p>{EMPTY[filter]}</p>
                </div>
              )}
            </div>
            <Link href={ROUTES.account + '?tab=notifications'} className="nfoot" onClick={() => setOpen(false)}>
              <Ic n="settings" size={15} /> Notification settings
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
