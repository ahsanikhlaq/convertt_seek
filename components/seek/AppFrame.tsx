'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { applyDisplay } from '@/lib/seek/prefs';
import { PEOPLE, SHOW_DECISIONS, STATUSES, WORKSPACES, type PersonKey } from '@/lib/seek/data';
import { now } from '@/lib/seek/format';
import { googleSignOut } from '@/lib/seek/google';
import { backendOn, currentAccount, saveLook, saveProfile, saveStatus, signOut, uploadAvatar } from '@/lib/seek/backend';
import { prototypeName, ROUTES, routeFromPrototype, routeOf, type RouteKey } from '@/lib/seek/routes';
import { requestSchedule } from '@/lib/seek/meetingsIntent';
import { setMe, useSeek } from '@/lib/seek/store';
import { useLiveSync } from '@/lib/seek/liveSync';
import { useLiveNotes } from '@/lib/seek/liveNotes';
import { usePresence } from '@/lib/seek/presence';
import { useLiveDecisions } from '@/lib/seek/liveDecisions';
import { useLiveSaved, useLiveTasks, useReminders } from '@/lib/seek/liveExtras';
import { useWorkspaceEmoji } from '@/lib/seek/liveEmoji';
import { SEARCH_KINDS, searchSeek, type Found, type SearchKind } from '@/lib/seek/liveSearch';
import { dmThreadWith, openConversation } from '@/lib/seek/liveExtras';
import { flashMessage } from '@/lib/seek/liveDecisions';
import { toUiId } from '@/lib/seek/live';
import { installCommands } from '@/lib/seek/commands';
import { notifyOut, registerWorker } from '@/lib/seek/push';
import { afterFirstPaint } from '@/lib/seek/firstPaint';
import { useEmbed } from '@/lib/seek/embed';
import { takeListWish } from '@/lib/seek/listFirst';
import { hasConvParam, useConversationUrl } from '@/lib/seek/convUrl';
import { useTabRows } from '@/lib/seek/tabRows';

// how often an open, visible Seek asks seek-notify to deliver what's waiting (push and email)
const FLUSH_MS = 5 * 60_000;
import { useOpenFile } from './Files';
import { ConfirmDialog, Modal } from './Dialogs';
import dynamic from 'next/dynamic';
import { LiveProvider } from '@/lib/seek/liveProvider';
import { PauseSelect } from './PauseSelect';
import { usePopovers } from './Popovers';
import { useFocusTrap } from './a11y';
import { spacesOnDevice } from '@/lib/seek/liveClients';
import { Avatar, OrgMark } from './ui';
import { Ic, StatusMark } from './icons';

// opened from the profile drawer only, so loaded when first opened
const WorkspaceSettings = dynamic(() => import('./WorkspaceSettings').then((m) => m.WorkspaceSettings), { ssr: false });

/**
 * Wraps every screen and hosts the palette, profile and shortcuts. In demo mode, as in the product prototype,
 * every screen opens directly; with a real backend (lib/seek/backend.ts) signed-out people go to sign-in.
 */
export function AppFrame({ children }: { children: React.ReactNode }) {
  const { s, ui, setUI } = useSeek();
  const router = useRouter();
  const pathname = usePathname();
  const route = routeOf(pathname);

  // live reactions and deletions, wherever they happen. Who you are comes from the account saved on this device
  // (s.meId), so these start at once instead of waiting for the account to load from the server.
  const meId = backendOn && (s.session === 'in' || s.session === 'client') ? (s.meId ?? null) : null;
  useLiveSync(meId);
  useLiveNotes(meId);
  usePresence(meId);
  useLiveDecisions(meId);
  useWorkspaceEmoji(meId);
  useSaveLook();
  useEmbed(s);
  const online = useOnline();
  useLiveSaved(meId);
  useLiveTasks(meId);
  useReminders(meId);
  // each conversation's own address (/channels?c=…, /dms?with=…, /clients?space=…)
  useConversationUrl(route);
  // sideways tab rows on phones: a fade where there are more, the selected tab in view
  useTabRows();

  // with a real backend, screens need a signed-in account with a profile; demo mode keeps every screen open like
  // the prototype. The welcome and join screens are always open: invite emails and invite links land there,
  // signed in or not. Signed-out visits to any other screen go to Sign in (sign-up is for new agencies).
  const allowed: Record<typeof s.session, RouteKey[] | null> = {
    in: null,
    profile: ['welcome'],
    setup: ['setup', 'signup', 'signin', 'welcome'],
    out: ['signin', 'signup', 'welcome'],
    // a client only ever sees their own client space
    client: ['clients', 'open', 'account'],
  };
  const home = { in: ROUTES.channels, profile: ROUTES.welcome, setup: ROUTES.setup, out: ROUTES.signin, client: ROUTES.clients }[s.session];
  const ok = allowed[s.session];
  // "/" signed out is the landing page (app/page.tsx decides between it and Sign in)
  const landing = s.session === 'out' && (pathname || '/').replace(/\/+$/, '') === '';
  const target: string | null =
    !backendOn || landing || route === 'welcome' || route === 'join' || route === 'connect' || route === 'privacy' || route === 'terms' || route === 'download'
      ? null
      : ok
        ? (route && ok.includes(route)) ||
          // a client setting up their own agency (Set up your own agency): their client channels stay
          (s.session === 'client' && route === 'setup' && typeof location !== 'undefined' && /[?&]new=1/.test(location.search))
          ? null
          : home
        : route === 'signup' || route === 'signin' || (route === 'setup' && !(typeof location !== 'undefined' && /[?&]new=1/.test(location.search)))
          ? home
          : null;
  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);
  // this device's display settings (message text size, density), from Account settings → Appearance
  useEffect(() => applyDisplay(), []);

  // prototype links (`#client`, `#schedule`, …) and its review page (`seekGo`) open the matching screen
  useEffect(() => {
    const open = (name: unknown) => {
      const r = typeof name === 'string' ? routeFromPrototype(name) : null;
      // the prototype's "#schedule" screen is the scheduling dialog: the Meetings page opens it
      if (r && (name as string).replace(/^#/, '') === 'schedule') requestSchedule();
      if (r) router.replace(ROUTES[r]);
      return !!r;
    };
    // the new path replaces the URL, hash included
    const onHash = () => open(location.hash);
    const onMsg = (e: MessageEvent) => {
      if (e.data && typeof e.data === 'object' && 'seekGo' in e.data) open(e.data.seekGo);
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    window.addEventListener('message', onMsg);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('message', onMsg);
    };
  }, [router]);

  // close transient UI when the screen changes, and tell a review page around us where we are
  useEffect(() => {
    // phones: a tab tapped in the bottom bar (or the first screen) opens on its list; anything else on its content
    // (an address that names a conversation, /channels?c=… and the like, opens it directly)
    const list = takeListWish(route);
    setUI({ sideOpen: list && !hasConvParam(route), menu: null, palette: false, logOf: null });
    document.querySelector('.feed,.dl,.pg,.inv,.auth,.acf,.acct')?.scrollTo?.(0, 0);
    if (route && window.parent !== window) {
      try {
        window.parent.postMessage({ seekRoute: prototypeName(route) }, '*');
      } catch {}
    }
  }, [pathname, route, setUI]);

  // keyboard: ⌘K / Ctrl+K search, Escape closes the top-most layer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setUI((u) => ({ palette: !u.palette }));
        return;
      }
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setUI((u) => {
          if (u.palette) return { palette: false };
          if (u.profile) return { profile: false };
          if (u.logOf) return { logOf: null };
          if (u.menu != null) return { menu: null };
          if (u.sideOpen) return { sideOpen: false };
          return {};
        });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setUI]);

  // "/" commands in every message box, and folding sidebar sections
  useEffect(() => installCommands(), []);

  // notifications outside Seek: the service worker, and a delivery round once the open conversation is on screen,
  // then every 5 minutes while Seek is on screen (a hidden tab skips them, and does one when shown again if one is
  // due). Sending a message also starts a round (notifyOut in the senders).
  const signedIn = backendOn && (s.session === 'in' || s.session === 'client');
  useEffect(() => {
    if (!signedIn) return;
    let last = 0;
    const round = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < FLUSH_MS - 5_000) return;
      last = Date.now();
      notifyOut();
    };
    let t: ReturnType<typeof setInterval> | undefined;
    const stopLater = afterFirstPaint(() => {
      void registerWorker();
      round();
      t = setInterval(round, FLUSH_MS);
      document.addEventListener('visibilitychange', round);
    });
    return () => {
      stopLater();
      clearInterval(t);
      document.removeEventListener('visibilitychange', round);
    };
  }, [signedIn]);

  // the desktop app's menu (and the / commands) navigate by dispatching this event
  useEffect(() => {
    const onNav = (e: Event) => {
      const to = (e as CustomEvent<string>).detail;
      if (typeof to === 'string' && to.startsWith('/')) router.push(to);
    };
    window.addEventListener('seek:navigate', onNav);
    return () => window.removeEventListener('seek:navigate', onNav);
  }, [router]);

  // team chat and DMs load once per app session here (and stay live), not again on every visit to Home or DMs
  return (
    <LiveProvider>
      {target ? null : (
        <>
          {backendOn && !online && (
            <div className="offline" role="status">
              You&apos;re offline. Messages that don&apos;t send are kept and go when you&apos;re back.
            </div>
          )}
          {children}
          {ui.palette && <Palette />}
          {ui.profile && <ProfileDrawer />}
          {backendOn && s.session === 'in' && <NamePrompt />}
        </>
      )}
    </LiveProvider>
  );
}

/* ---------------- ⌘K palette ---------------- */

type Hit = { label: string; group: string; go: () => void; sub?: string; key?: string; live?: boolean };

// the palette's groups, in the order they are shown
const GROUPS = ['Recent', 'Channels', 'Direct messages', 'Clients', 'People', 'Messages', 'Files', 'Decisions', 'Go to'] as const;
// what you last opened from the palette (this device only), shown as "Recent" before you type
const RECENT_KEY = 'seek.palette.recent';
const hitId = (h: Hit) => h.key ?? h.label;
const readRecent = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
};
const pushRecent = (id: string) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 5)));
  } catch {
    /* private mode: no recents */
  }
};

function Palette() {
  const { s, update, setUI } = useSeek();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // backend mode: real search over messages, files, decisions, people and client spaces
  const [kind, setKind] = useState<SearchKind>('all');
  const [found, setFound] = useState<Found[] | null>(null);
  const toast = useSeek().toast;
  const openFile = useOpenFile();
  const searching = backendOn && q.trim().length >= 2;
  useEffect(() => {
    if (!searching) {
      setFound(null);
      return;
    }
    let alive = true;
    const id = setTimeout(() => {
      void searchSeek(q.trim(), s.session === 'in' ? (s.orgId ?? null) : null, kind).then((r) => alive && setFound(r ?? []));
    }, 220);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q, kind, searching]); // eslint-disable-line react-hooks/exhaustive-deps
  const openFound = async (f: Found) => {
    setUI({ palette: false, thread: null, chTab: 'Messages' });
    if (f.kind === 'file') {
      void openFile({ path: f.ref, name: f.title, size: 0, type: '' });
      return;
    }
    if (f.kind === 'person') {
      if (!f.userId) return;
      const thread = await dmThreadWith(f.userId);
      if (!thread) return toast('You can message people on your team');
      router.push(await openConversation('dm:' + thread, update, s.meId ?? null));
      return;
    }
    if (!f.conv) return;
    router.push(await openConversation(f.conv, update, s.meId ?? null));
    if (f.messageId != null) flashMessage(toUiId(f.messageId));
  };

  const hits = useMemo<Hit[]>(() => {
    // with a backend only your real team's channels are listed (the sample workspace and client spaces are not)
    const ws = backendOn ? s.workspaces.C : s.workspaces[s.wsId];
    const to = (r: RouteKey, fn?: () => void) => () => {
      if (fn) fn();
      setUI({ palette: false, thread: null, chTab: 'Messages' });
      router.push(ROUTES[r]);
    };
    const all: Hit[] = [
      ...ws.channels.map((c) => ({
        label: '# ' + c.id,
        group: 'Channels',
        go: to('channels', () =>
          update((d) => {
            if (backendOn) d.wsId = 'C';
            d.workspaces[d.wsId].ch = c.id;
            const x = d.workspaces[d.wsId].channels.find((y) => y.id === c.id);
            if (x) x.unread = 0;
          }),
        ),
      })),
      ...(Object.keys(s.dms) as PersonKey[]).map((k) => ({
        label: PEOPLE[k]?.name ?? 'Someone',
        group: 'Direct messages',
        go: to('dms', () =>
          update((d) => {
            d.dm = k;
            d.dms[k]!.unread = 0;
          }),
        ),
      })),
      ...(backendOn ? [] : s.spaces).map((sp) => ({
        label: sp.name + ' · Client chat',
        group: 'Clients',
        go: to('clients', () =>
          update((d) => {
            d.cs = sp.id;
            d.cTab = 'Client chat';
          }),
        ),
      })),
      // your clients (as this device last loaded them): straight to their Client chat or Team notes
      ...(backendOn && s.session === 'in' ? spacesOnDevice(s.meId, s.orgId) : []).flatMap((sp) =>
        (['Client chat', 'Team notes'] as const).map((t) => ({
          key: 'sp:' + sp.id + ':' + t,
          label: sp.name + ' · ' + t,
          group: 'Clients',
          go: to('clients', () =>
            update((d) => {
              d.cs = sp.id;
              d.cTab = t;
            }),
          ),
        })),
      ),
      // screens of the app (sign-in, sign-up and workspace setup are not places you jump to)
      { label: 'Schedule a call', group: 'Go to', go: to('meetings', requestSchedule) },
      { label: 'People directory', group: 'Go to', go: to('people') },
      { label: 'Files', group: 'Go to', go: to('files') },
      ...(SHOW_DECISIONS ? [{ label: 'Decisions log', group: 'Go to', go: to('decisions') }] : []),
      { label: 'AI agents', group: 'Go to', go: to('agents') },
      { label: 'All apps', group: 'Go to', go: to('apps') },
      { label: 'Invite a client', group: 'Go to', go: to('invite') },
      { label: 'Account settings', group: 'Go to', go: to('account') },
    ];
    const ql = q.trim().toLowerCase();
    // a client only ever gets their own space, so the team's screens aren't offered
    let base = s.session === 'client' ? [] : ql ? all.filter((h) => (h.label + ' ' + h.group).toLowerCase().includes(ql)) : all;
    // before you type: what you opened last comes first, once
    if (!ql && base.length) {
      const ids = readRecent();
      const rec = ids.map((id) => base.find((h) => hitId(h) === id)).filter((h): h is Hit => !!h);
      if (rec.length) base = [...rec.map((h) => ({ ...h, group: 'Recent' })), ...base.filter((h) => !rec.includes(h))];
    }
    const KIND: Record<Found['kind'], string> = { message: 'Messages', file: 'Files', decision: 'Decisions', person: 'People', space: 'Clients' };
    const live: Hit[] = (found ?? []).filter((f) => SHOW_DECISIONS || f.kind !== 'decision').map((f) => ({
      key: f.kind + ':' + f.ref,
      label: f.kind === 'message' ? (f.snippet ?? '') : f.title,
      sub:
        f.kind === 'message'
          ? (PEOPLE[f.userId === s.meId ? 'AH' : (f.userId ?? '')]?.name ?? 'Someone') + ' · ' + (f.conv?.startsWith('ch:') ? '#' : '') + f.title + (f.at ? ' · ' + new Date(f.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '')
          : f.kind === 'space' && f.at
            ? // client spaces that share a name: when each was created tells them apart
              [f.snippet, 'created ' + new Date(f.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')
            : (f.snippet ?? undefined),
      group: KIND[f.kind],
      live: true,
      go: () => void openFound(f),
    }));
    const list = kind === 'all' ? [...base, ...live] : live;
    // grouped in a fixed order; the arrow keys walk this same order, across groups
    return GROUPS.flatMap((g) => list.filter((h) => h.group === g));
  }, [q, s, update, setUI, router, found, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setSel(0), [q]);
  const run = (h: Hit) => {
    if (!h.live) pushRecent(hitId(h));
    h.go();
  };
  const listId = useId();
  const optId = (i: number) => listId + '-o' + i;
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  return (
    <Modal onClose={() => setUI({ palette: false })} width={520} top>
      <div className="mhd">
        <input
          className="inp"
          placeholder={backendOn ? 'Search messages, files, decisions, people…' : 'Jump to a channel, person or screen…'}
          aria-label="Search"
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={hits[sel] ? optId(sel) : undefined}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (hits.length) setSel((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (hits[sel]) run(hits[sel]);
            }
          }}
          style={{ border: 0, boxShadow: 'none', height: 36, padding: 0 }}
        />
        <kbd className="hide-m">esc</kbd>
      </div>
      {searching && (
        <div className="chips" style={{ padding: '0 12px 6px', flexWrap: 'wrap' }}>
          {SEARCH_KINDS.filter(([k]) => s.session !== 'client' || (k !== 'person' && k !== 'space')).map(([k, l]) => (
            <button key={k} type="button" className={'chip' + (kind === k ? ' on' : '')} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
      )}
      <div className="mb" style={{ gap: 2, padding: 8 }} ref={listRef} id={listId} role="listbox" aria-label="Results">
        {hits.length ? (
          GROUPS.map((g) => {
            const first = hits.findIndex((h) => h.group === g);
            if (first < 0) return null;
            const items = hits.filter((h) => h.group === g);
            return (
              <div key={g} className="pal-g" role="group" aria-labelledby={listId + '-g' + first}>
                <div className="pal-h" id={listId + '-g' + first} role="presentation">
                  {g}
                </div>
                {items.map((h, j) => {
                  const i = first + j;
                  return (
                    <button key={g + ':' + hitId(h)} id={optId(i)} type="button" role="option" tabIndex={-1} aria-selected={i === sel} className={'si' + (i === sel ? ' on' : '')} onMouseEnter={() => setSel(i)} onClick={() => run(h)}>
                      <span className="x">
                        <b style={h.sub ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' } : undefined}>{h.label}</b>
                        {h.sub && <small>{h.sub}</small>}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })
        ) : (
          <div className="empty">{searching && !found ? 'Searching…' : searching ? 'No results for “' + q.trim() + '”' + (kind !== 'all' ? ' in ' + SEARCH_KINDS.find((x) => x[0] === kind)![1].toLowerCase() : '') : 'No results'}</div>
        )}
      </div>
    </Modal>
  );
}

/* ---------------- profile drawer ---------------- */

function ProfileDrawer() {
  const { s, update, setUI, toast, resetAll } = useSeek();
  const router = useRouter();
  const pop = usePopovers();
  const [name, setName] = useState(s.me.name);
  const [title, setTitle] = useState(s.me.title);
  const [confirmReset, setConfirmReset] = useState(false);
  const close = () => setUI({ profile: false });
  const st = STATUSES.find((x) => x[0] === s.status.k)!;
  // admins open workspace settings (name, logo, …) from here
  const [org, setOrg] = useState<{ id: string; admin: boolean } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  // a modal dialog: Tab stays inside, focus moves in when it opens and back to where it was when it closes
  const drawer = useRef<HTMLElement>(null);
  useFocusTrap(drawer, !wsOpen && !confirmReset);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    drawer.current?.querySelector<HTMLElement>('.pd-x')?.focus();
    return () => {
      if (prev?.isConnected) prev.focus();
    };
  }, []);
  useEffect(() => {
    if (!backendOn) return;
    void currentAccount().then((a) => a?.workspace && setOrg({ id: a.workspace.id, admin: ['owner', 'admin'].includes(a.workspace.role) }));
  }, []);
  const photoIn = useRef<HTMLInputElement>(null);
  const changePhoto = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type) || f.size > 5 * 1024 * 1024) {
      toast('Choose a PNG, JPG or WebP image up to 5 MB');
      return;
    }
    setUploading(true);
    const r = await uploadAvatar(f);
    setUploading(false);
    if (r.error || !r.url) {
      toast(r.error ?? 'Couldn’t upload the photo');
      return;
    }
    PEOPLE.AH = { ...PEOPLE.AH, photo: r.url };
    update(() => {});
    toast('Photo updated');
  };

  const dirty = name !== s.me.name || title !== s.me.title;
  const save = () => {
    const n = name.trim() || s.me.name;
    const ti = title.trim() || s.me.title;
    const was = { name: s.me.name, title: s.me.title };
    // shown and closed at once; saved in the background (put back if the save fails)
    setMe(n);
    update((d) => {
      d.me.name = n;
      d.me.title = ti;
    });
    close();
    toast('Profile saved');
    if (backendOn)
      void saveProfile({ name: n, title: ti, onboarded: s.session === 'in' || s.session === 'client' }).then((err) => {
        if (!err) return;
        setMe(was.name);
        update((d) => {
          d.me.name = was.name;
          d.me.title = was.title;
        });
        toast(err);
      });
  };

  return (
    <>
      <div className="scrim" style={{ background: 'rgba(20,10,20,.35)' }} onClick={close}></div>
      <aside ref={drawer} className="drawer prof pd" role="dialog" aria-modal="true" aria-labelledby="pd-title" tabIndex={-1}>
        <div className="pd-hd">
          <b id="pd-title">Profile</b>
          <button type="button" className="pd-x" onClick={close} aria-label="Close profile">
            <Ic n="close" size={16} />
          </button>
        </div>
        <div className="pd-body">
          <div className="pd-id">
            <span className={'pd-av' + (uploading ? ' busy' : '')}>
              <Avatar k="AH" size={60} />
              {backendOn && (
                <>
                  <button type="button" className="pd-av-ch" disabled={uploading} onClick={() => photoIn.current?.click()} aria-label="Change your photo" title="Change your photo">
                    {uploading ? '…' : 'Change'}
                  </button>
                  <input
                    ref={photoIn}
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      void changePhoto(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </>
              )}
            </span>
            <div className="pd-who">
              <b>{s.me.name}</b>
              {s.me.title && <small>{s.me.title}</small>}
              <small title={s.me.email}>{s.me.email}</small>
              <span className="pd-pill">
                <StatusMark k={s.status.k} /> {s.status.t}
              </span>
            </div>
          </div>

          <section className="pd-sec" aria-labelledby="pd-st-h">
            <h3 id="pd-st-h">Status</h3>
            <div className="pd-st" role="radiogroup" aria-labelledby="pd-st-h">
              {STATUSES.map(([k, t]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={s.status.k === k}
                  className={s.status.k === k ? 'on' : ''}
                  onClick={() => {
                    update((d) => {
                      d.status = { k, t };
                    });
                    if (backendOn) void saveStatus({ status: k });
                    toast('Status: ' + t);
                  }}
                >
                  <StatusMark k={k} />
                  <span>{t}</span>
                  {s.status.k === k && <Ic n="check" size={16} />}
                </button>
              ))}
            </div>
          </section>

          <section className="pd-sec">
            <h3>Profile</h3>
            <div className="fld">
              <label htmlFor="pfn">Display name</label>
              <input className="inp" id="pfn" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="fld">
              <label htmlFor="pft">Title</label>
              <input className="inp" id="pft" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          </section>

          <section className="pd-sec">
            <h3>Notifications</h3>
            <PauseSelect id="pf-pause" variant="compact" />
          </section>

          <dl className="pd-facts">
            <div>
              <dt>Local time</dt>
              <dd>
                {now()} · {s.me.tz}
              </dd>
            </div>
            <div>
              <dt>Workspace</dt>
              <dd>
                {backendOn && <OrgMark name={s.ws.name} logo={s.ws.logo} size={18} />}
                <span>{backendOn ? s.ws.name : WORKSPACES[s.wsId].name}</span>
              </dd>
            </div>
          </dl>

          <nav className="pd-links" aria-label="More settings">
            <button type="button" onClick={(e) => pop.toggleTheme(e.currentTarget)}>
              <Ic n="palette" size={16} />
              <span>Theme &amp; branding</span>
              <Ic n="chevron" size={16} />
            </button>
            {backendOn && org && (
              <button type="button" onClick={() => setWsOpen(true)}>
                <Ic n="users" size={16} />
                <span>Workspace settings</span>
                <Ic n="chevron" size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                close();
                router.push(ROUTES.account);
              }}
            >
              <Ic n="settings" size={16} />
              <span>
                Account settings
                <small>Notifications, sounds, time zone, sign-in</small>
              </span>
              <Ic n="chevron" size={16} />
            </button>
            {!backendOn && (
              <button type="button" className="danger" onClick={() => setConfirmReset(true)}>
                <Ic n="reset" size={16} />
                <span>Reset workspace data</span>
              </button>
            )}
          </nav>
        </div>
        <div className="pd-ft">
          <button
            type="button"
            className="btn ghost pd-out"
            onClick={async () => {
              if (backendOn) await signOut();
              update((d) => {
                d.session = 'out';
              });
              googleSignOut();
              close();
              router.push(ROUTES.signin);
              toast('Signed out');
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3M16 17l5-5-5-5M21 12H9" />
            </svg>
            Sign out
          </button>
          <button type="button" className="btn pri pd-save" disabled={!dirty} onClick={save}>
            Save
          </button>
        </div>
      </aside>
      {wsOpen && <WorkspaceSettings onClose={() => setWsOpen(false)} />}
      {confirmReset && (
        <ConfirmDialog
          title="Reset workspace data?"
          body="Messages, decisions, settings and theme on this device go back to the start. You will be signed out."
          confirm="Reset"
          danger
          onCancel={() => setConfirmReset(false)}
          onConfirm={async () => {
            if (backendOn) await signOut();
            resetAll();
            router.push(ROUTES.signin);
          }}
        />
      )}
    </>
  );
}

/** Whether the browser is online (for the "You're offline" banner). */
function useOnline() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const sync = () => setOn(navigator.onLine);
    sync();
    addEventListener('online', sync);
    addEventListener('offline', sync);
    return () => {
      removeEventListener('online', sync);
      removeEventListener('offline', sync);
    };
  }, []);
  return on;
}

/** Saves your theme and light/dark mode to your account (a moment after you change them). */
function useSaveLook() {
  const { s, update } = useSeek();
  const on = backendOn && (s.session === 'in' || s.session === 'client');
  const look = JSON.stringify({ theme: s.theme, mode: s.mode });
  useEffect(() => {
    if (!on || !s.savedLook || look === s.savedLook) return;
    const id = setTimeout(() => {
      void saveLook({ theme: s.theme as unknown as Record<string, string>, mode: s.mode });
      update((d) => {
        d.savedLook = look;
      });
    }, 1200);
    return () => clearTimeout(id);
  }, [on, look, s.savedLook]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * After setup: while your name is still the start of your email ("ahsan.raza"), a small card asks for your real
 * name, so teammates and clients see who is writing. "Not now" hides it on this device.
 */
function NamePrompt() {
  const { s, update, toast } = useSeek();
  const key = 'seek:name-asked:' + (s.meId ?? '');
  const [hidden, setHidden] = useState(true);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const prefix = (s.email || s.me.email || '').split('@')[0] ?? '';
  const needs = !!s.meId && !!prefix && s.me.name.trim().toLowerCase() === prefix.toLowerCase();
  useEffect(() => {
    try {
      setHidden(!!localStorage.getItem(key));
    } catch {
      setHidden(false);
    }
  }, [key]);
  if (!needs || hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(key, '1');
    } catch {}
  };
  const save = async () => {
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    const err = await saveProfile({ name: n, title: s.me.title, onboarded: true });
    setBusy(false);
    if (err) return toast(err);
    setMe(n);
    update((d) => {
      d.me.name = n;
    });
    dismiss();
    toast('Thanks, ' + n.split(' ')[0] + '. Your name is saved');
  };
  return (
    <form
      className="nameprompt"
      role="region"
      aria-label="Add your name"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <b>What should people call you?</b>
      <small>Your team and clients see “{s.me.name}” for now. Add your name so they know who is writing.</small>
      <div className="copyrow">
        <input className="inp" aria-label="Your name" autoComplete="name" placeholder="e.g. Ahsan Raza" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn pri" disabled={!name.trim() || busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      <button type="button" className="linkbtn" onClick={dismiss}>
        Not now
      </button>
    </form>
  );
}
