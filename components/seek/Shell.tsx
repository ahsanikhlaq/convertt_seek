'use client';

import { useEffect, useRef, useState } from 'react';

import { backendOn, forgetAccount, preferClientView, preferOrg } from '@/lib/seek/backend';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { WORKSPACES, type WorkspaceId } from '@/lib/seek/data';
import { ROUTES, routeOf, type RouteKey } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { NotesBell } from './NotesBell';
import { usePopovers } from './Popovers';
import { Avatar, Icon, Logo, ModeSeg, OrgMark, SearchKey, StatusDot, type IconName } from './ui';
import { BrandMark } from './BrandMark';
import { Ic } from './icons';
import { HelpDialog } from './HelpDialog';
import { useResync } from '@/lib/seek/resync';
import { unreadCounts } from '@/lib/seek/liveSync';
import { afterFirstPaint } from '@/lib/seek/firstPaint';
import { usePhone } from './a11y';
import { Modal } from './Dialogs';
import { createPortal } from 'react-dom';
import { LIST_FIRST, phoneNow, wantList } from '@/lib/seek/listFirst';

export function useWorkspaceSwitch() {
  const { s, update, setUI, toast } = useSeek();
  const router = useRouter();
  return (w: WorkspaceId) => {
    if (w === s.wsId) {
      toast('You are in ' + (backendOn ? s.ws.name : WORKSPACES[w].name));
      return;
    }
    update((d) => {
      d.wsId = w;
    });
    setUI({ thread: null, sideOpen: false, chTab: 'Messages' });
    router.push(ROUTES.channels);
    toast('Switched to ' + WORKSPACES[w].name);
  };
}

/** The People rail icon: two heads, drawn like the rail's other line icons. */
function PeopleIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
      <path d="M15.5 4.8a3.4 3.4 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2" />
    </svg>
  );
}

const NAV: [RouteKey, IconName | 'people', string][] = [
  ['channels', 'team', 'Home'],
  ['clients', 'cl', 'Clients'],
  ['dms', 'dm', 'DMs'],
  ['meetings', 'mt', 'Meetings'],
  ['people', 'people', 'People'],
  ['files', 'fl', 'Files'],
  ['agents', 'ap', 'Apps'],
];
/** On phones the tab bar keeps five: these move into More (the desktop rail shows them all). */
const IN_MORE: RouteKey[] = ['decisions', 'people', 'files', 'agents'];

type WsItem = {
  key: string;
  /** the organisation's own name */
  name: string;
  logo?: string | null;
  /** your role there, as the switcher shows it: Owner, Admin, Member or Client */
  role: string;
  on: boolean;
  open: () => void;
  unread?: number;
  /** an agency you're a client of */
  client?: boolean;
};

const roleLabel = (r?: string) => (r === 'owner' ? 'Owner' : r === 'admin' ? 'Admin' : 'Member');

// the last counts, kept across screens (the rail is on every screen), so moving around doesn't ask again each time
let lastOther: { key: string; sync: number; at: number; counts: Map<string, number> } | null = null;
/** Unread messages in your other organisations (checked every minute, and when you come back to Seek). */
function useOtherOrgUnread(ids: string[]) {
  const key = ids.join(',');
  const [counts, setCounts] = useState<Map<string, number>>(() => (lastOther?.key === key ? lastOther.counts : new Map()));
  const sync = useResync();
  useEffect(() => {
    if (!backendOn || !ids.length) return;
    let alive = true;
    const check = async () => {
      const res = await Promise.all(ids.map((id) => unreadCounts(id).then((m) => [id, [...m.values()].reduce((a, b) => a + b, 0)] as const).catch(() => [id, 0] as const)));
      lastOther = { key, sync, at: Date.now(), counts: new Map(res) };
      if (alive) setCounts(lastOther.counts);
    };
    // checked less than a minute ago (and no catching up since): use that. Otherwise checked once the open
    // conversation is on screen (lib/seek/firstPaint.ts): the badges on other organisations can wait a moment
    const fresh = lastOther && lastOther.key === key && lastOther.sync === sync && Date.now() - lastOther.at < 60_000;
    const stopLater = fresh ? () => {} : afterFirstPaint(() => void check());
    // only while Seek is on screen; coming back after a while catches up at once (sync)
    const t = setInterval(() => document.visibilityState === 'visible' && void check(), 60_000);
    return () => {
      alive = false;
      stopLater();
      clearInterval(t);
    };
  }, [key, sync]); // eslint-disable-line react-hooks/exhaustive-deps
  return counts;
}

/** The workspaces to list: the two samples in demo mode, or every organisation you belong to with a backend. */
function useWorkspaceList(): { items: WsItem[] } {
  const { s, toast } = useSeek();
  const sw = useWorkspaceSwitch();
  const other = useOtherOrgUnread(backendOn ? (s.orgs ?? []).filter((o) => s.session === 'client' || o.id !== s.orgId).map((o) => o.id) : []);
  if (!backendOn)
    return {
      // the sample: you own Convertt and are a member of Kites Studio
      items: (Object.keys(WORKSPACES) as WorkspaceId[]).map((w) => ({ key: w, name: WORKSPACES[w].name, role: w === 'C' ? 'Owner' : 'Member', on: s.wsId === w, open: () => sw(w) })),
    };
  // your own workspaces (none when you're only a client), then one tile per agency you're a client of
  const asClient = s.session === 'client';
  const orgs: { id: string; name: string; logo?: string; role?: string }[] = s.orgs?.length ? s.orgs : asClient ? [] : [{ id: s.orgId ?? 'current', name: s.ws.name || 'Workspace', logo: s.ws.logo }];
  const agencies = s.clientOrgs ?? [];
  const clientItems: WsItem[] = agencies.map((g) => {
    const on = asClient && (g.spaces.includes(s.cs) || agencies.length === 1);
    return {
      key: 'client:' + g.id,
      name: g.name,
      role: 'Client',
      client: true,
      logo: on ? (s.ws.logo ?? g.logo) : g.logo,
      on,
      open: () => {
        if (on) {
          toast('You are in ' + g.name);
          return;
        }
        // that agency's client portal: everything reloads for it (what you can read is still checked on the server)
        preferClientView({ agency: g.id, space: g.spaces.includes(s.cs) ? s.cs : g.spaces[0] });
        forgetAccount();
        toast('Switching to ' + g.name + '…');
        location.assign(ROUTES.clients);
      },
    };
  });
  return {
    items: [
      ...orgs.map((o): WsItem => {
      const on = !asClient && (o.id === s.orgId || orgs.length === 1);
      return {
        unread: on ? 0 : (other.get(o.id) ?? 0),
        key: o.id,
        name: o.name,
        role: roleLabel(o.role),
        logo: on ? s.ws.logo ?? o.logo : o.logo,
        on,
        open: () => {
          if (on) {
            toast('You are in ' + o.name);
            return;
          }
          // open the other organisation (or back from a client portal to your own): everything reloads for it
          preferOrg(o.id);
          preferClientView(null);
          forgetAccount();
          toast('Switching to ' + o.name + '…');
          location.assign(ROUTES.channels);
        },
      };
    }),
      ...clientItems,
    ],
  };
}

/** Set up another workspace of your own (a full page load, so setup opens with ?new=1 already in the address:
 * signed-in people may only open it so). */
function addWorkspace(toast: (m: string) => void) {
  if (!backendOn) return toast('Create or join another workspace');
  location.assign(ROUTES.setup + '?new=1');
}

/**
 * The company switcher (Space's): the open workspace's mark, name and your role, opening a menu of every workspace
 * and agency you belong to, "New agency" and search. At the top of the list column on every screen (and of the
 * drawer on phones); `compact` is the rail's mark-only version, for the wide screens without a list column.
 */
/** `onSettings`: adds a workspace settings row to the menu (`settingsLabel` names it) */
export function WsSwitcher({ compact, onSettings, settingsLabel }: { compact?: boolean; onSettings?: () => void; settingsLabel?: string }) {
  const { s, setUI, toast } = useSeek();
  const { items } = useWorkspaceList();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const cur = items.find((w) => w.on);
  const name = cur?.name ?? (backendOn ? s.ws.name || 'Seek' : WORKSPACES[s.wsId].name);
  const role = cur?.role ?? (s.session === 'client' ? 'Client' : 'Member');
  const logo = cur ? cur.logo : s.ws.logo;
  const otherUnread = items.reduce((a, w) => a + (w.on ? 0 : (w.unread ?? 0)), 0);
  // a client of a single agency has nowhere else to go (as before: no "+" for them)
  const canAdd = s.session !== 'client' || (backendOn && items.length > 1);
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };
  const toggle = () => {
    if (open) return close(false);
    if (compact && btn.current) {
      const r = btn.current.getBoundingClientRect();
      setAt({ top: Math.max(8, r.top), left: r.right + 8 });
    }
    setOpen(true);
  };
  // opened: focus the current workspace; a click anywhere else closes it
  useEffect(() => {
    if (!open) return;
    const m = menu.current;
    (m?.querySelector<HTMLElement>('[aria-checked="true"]') ?? m?.querySelector<HTMLElement>('[role^="menuitem"]'))?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    const list = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => list[(n + list.length) % list.length]?.focus();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      go(i + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      go(i - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      go(list.length - 1);
    }
  };
  const run = (f: () => void) => () => {
    close();
    f();
  };
  const body = open && (
    <div
      ref={menu}
      className={'wsmenu' + (compact ? ' fixed' : '')}
      role="menu"
      aria-label="Switch workspace"
      onKeyDown={onKey}
      style={compact && at ? { top: at.top, left: at.left } : undefined}
    >
      <div className="wsm-h" role="presentation">
        Your agencies
      </div>
      {items.map((w) => (
        <button
          key={w.key}
          type="button"
          role="menuitemradio"
          aria-checked={w.on}
          tabIndex={-1}
          className={'wsm-i' + (w.on ? ' on' : '')}
          onClick={run(w.open)}
          aria-label={(w.client ? 'Agency ' : 'Workspace ') + w.name + ', ' + w.role + (w.unread ? ', ' + w.unread + ' unread' : '')}
        >
          <OrgMark name={w.name} logo={w.logo} size={26} radius={7} />
          <span className="x">
            <b>{w.name}</b>
            <small>{w.role}</small>
          </span>
          {w.client && <Ic n="globe" size={14} className="wsm-ext" />}
          {!!w.unread && <span className="badge">{w.unread > 99 ? '99+' : w.unread}</span>}
          {w.on && <Ic n="check" size={16} className="wsm-ck" />}
        </button>
      ))}
      <span className="wsm-sep" role="separator"></span>
      {onSettings && (
        <button type="button" role="menuitem" tabIndex={-1} className="wsm-i add" onClick={run(onSettings)}>
          <span className="wsm-ic" aria-hidden="true">
            <Ic n="settings" size={16} />
          </span>
          <span className="x">
            <b>{settingsLabel || 'Workspace settings'}</b>
            <small>Name, logo and members</small>
          </span>
        </button>
      )}
      {canAdd && (
        <button type="button" role="menuitem" tabIndex={-1} className="wsm-i add" onClick={run(() => addWorkspace(toast))}>
          <span className="wsm-ic" aria-hidden="true">
            <Ic n="plus" size={16} />
          </span>
          <span className="x">
            <b>New agency</b>
            <small>Set up another workspace. You&apos;ll be its owner.</small>
          </span>
        </button>
      )}
      <button type="button" role="menuitem" tabIndex={-1} className="wsm-i srch" onClick={run(() => setUI({ palette: true, sideOpen: false }))}>
        <span className="wsm-ic" aria-hidden="true">
          <Ic n="search" size={16} />
        </span>
        <span className="x">
          <b>Search or jump to…</b>
        </span>
        <SearchKey />
      </button>
    </div>
  );
  return (
    <div className={'wsw' + (compact ? ' mini' : '')}>
      <button
        ref={btn}
        type="button"
        className="wsw-b"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={'Workspace ' + name + ', ' + role + (otherUnread ? ', ' + otherUnread + ' unread elsewhere' : '') + '. Switch workspace'}
        title={compact ? name + ' · ' + role : undefined}
        onClick={toggle}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <span className="wsw-mk">
          <OrgMark name={name} logo={logo} size={compact ? 36 : 28} radius={compact ? 10 : 8} />
        </span>
        {!compact && (
          <>
            <span className="wsw-t">
              <b>{name}</b>
            </span>
            <Ic n="caret" size={16} className="wsw-cv" />
          </>
        )}
        {otherUnread > 0 && <span className="wsw-dot" aria-hidden="true"></span>}
      </button>
      {body && (compact ? createPortal(body, document.body) : body)}
    </div>
  );
}

function Rail({ active }: { active: RouteKey }) {
  const { s, ui, setUI } = useSeek();
  const [more, setMore] = useState(false);
  const dot: Partial<Record<RouteKey, boolean>> = {
    dms: Object.values(s.dms).some((d) => d && d.unread > 0),
    // unread Client chat or Team notes in any client space (cleared as you read them)
    clients: backendOn ? Object.values(s.spUnread ?? {}).some((n) => n > 0) : !s.replied,
  };
  // Seek desktop app: mirror the unread total onto the taskbar/dock badge (no-op in browsers)
  const totalUnread =
    Object.values(s.dms).reduce((a, d) => a + (d && d.unread > 0 ? d.unread : 0), 0) +
    (backendOn ? Object.values(s.spUnread ?? {}).reduce((a, n) => a + (n > 0 ? n : 0), 0) : 0);
  useEffect(() => {
    try {
      (window as unknown as { seekDesktop?: { setBadge?: (n: number) => void } }).seekDesktop?.setBadge?.(totalUnread);
    } catch {}
  }, [totalUnread]);
  const inMore = IN_MORE.includes(active) || active === 'apps' || active === 'account';
  return (
    <nav className="rail" aria-label="Main">
      {/* an empty top-left corner, level with the top bar, so Home lines up with the list column's agency switcher */}
      <span className="rlogo" aria-hidden="true"></span>
      {/* the workspaces live in the list column's switcher; screens without one (Account) get the mark here */}
      <WsSwitcher compact />
      <span className="sep wsw-sep"></span>
      {NAV.map(([r, i, l]) => {
        const on = r === 'channels' ? active === 'channels' || (active === 'dms' && ui.home) : r === 'dms' ? active === 'dms' && !ui.home : active === r || (r === 'agents' && active === 'apps');
        return (
          <Link key={r} href={ROUTES[r]} className={'ri' + (on ? ' on' : '') + (IN_MORE.includes(r) ? ' hm' : '')} aria-current={on ? 'page' : undefined} onClick={() => {
              // phones: a list tab opens on its list (tapped again from a chat, it goes back to the list)
              const list = LIST_FIRST.includes(r) && phoneNow();
              if (list && active !== r) wantList();
              setUI({ sideOpen: list, home: false });
            }}>
            {i === 'people' ? <PeopleIcon /> : <Icon name={i} />}
            {l}
            {dot[r] && (
              <span className="dot">
                <span className="sr-only">, unread</span>
              </span>
            )}
          </Link>
        );
      })}
      <button type="button" className={'ri pm' + (inMore ? ' on' : '')} aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)}>
        <Ic n="more" size={20} />
        More
      </button>
      <button type="button" className="me" onClick={() => setUI((u) => ({ profile: !u.profile }))} aria-label="Your profile">
        <Avatar k="AH" size={34} />
        <StatusDot />
      </button>
      {more && createPortal(<MoreSheet active={active} onClose={() => setMore(false)} />, document.body)}
    </nav>
  );
}

/** Phones: the tabs that don't fit in the bottom bar, and Settings. */
function MoreSheet({ active, onClose }: { active: RouteKey; onClose: () => void }) {
  const { setUI } = useSeek();
  const go = () => {
    // phones: a screen with a list (People, Files, Apps) opens on that list, as from the bottom bar
    wantList();
    setUI({ sideOpen: false, home: false });
    onClose();
  };
  const rows: [RouteKey, React.ReactNode, string, string][] = [
    ['people', <PeopleIcon key="i" />, 'People', 'Your team and their local time'],
    ['files', <Icon key="i" name="fl" />, 'Files', 'Everything shared in channels, DMs and client spaces'],
    ['agents', <Icon key="i" name="ap" />, 'Apps', 'AI agents and connected apps'],
    ['account', <Ic key="i" n="settings" size={20} />, 'Settings', 'Notifications, sounds, time zone, sign-in'],
  ];
  return (
    <Modal title="More" onClose={onClose} width={420}>
      <div className="mb morel" style={{ gap: 4, padding: 8 }}>
        {rows.map(([r, icon, label, sub]) => {
          const on = active === r || (r === 'agents' && active === 'apps');
          return (
            <Link key={r} href={ROUTES[r]} className={'si' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={go}>
              <span className="h">{icon}</span>
              <span className="x">
                <b>{label}</b>
                <small>{sub}</small>
              </span>
              <Ic n="chevron" size={14} />
            </Link>
          );
        })}
      </div>
    </Modal>
  );
}

function TopBar() {
  const [help, setHelp] = useState(false);
  const { s, dark, update, setUI, toast } = useSeek();
  return (
    <header className="tbar">
      {/* Theme & branding opens from the profile drawer and Account settings → Appearance; light/dark is the moon button */}
      <button type="button" className="tsearch" onClick={() => setUI({ palette: true })}>
        <Ic n="search" /> <span>Search {backendOn ? s.ws.name || 'Seek' : WORKSPACES[s.wsId].name}</span>
        <SearchKey />
      </button>
      <div className="tr">
        <button
          type="button"
          className="tmode"
          title="Switch light / dark"
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={() => {
            update((d) => {
              d.mode = dark ? 'light' : 'dark';
            });
            toast(dark ? 'Light mode on' : 'Dark mode on');
          }}
        >
          {dark ? <Ic n="sun" /> : <Ic n="moon" />}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => setHelp(true)}>
          <Ic n="help" /> Help
        </button>
        {help && <HelpDialog onClose={() => setHelp(false)} />}
        <NotesBell />
        <button type="button" className="tme" onClick={() => setUI((u) => ({ profile: !u.profile }))} aria-label="Your profile">
          <Avatar k="AH" size={30} />
          <StatusDot />
        </button>
      </div>
    </header>
  );
}

/** Left list column (becomes a full-screen drawer on phones). */
export function Sidebar({
  title,
  sub,
  action,
  children,
  mark,
  onTitle,
  titleHint,
  hideHead,
}: {
  title: string;
  sub: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  /** a letter shown before the title (the workspace's initial) */
  mark?: string;
  /** makes the title a button (the workspace name opens workspace settings) */
  onTitle?: () => void;
  /** what the title button does, for its tooltip and screen readers */
  titleHint?: string;
  /** no heading and line under the switcher (Home, where they'd only repeat the workspace) */
  hideHead?: boolean;
}) {
  const { s, ui, setUI } = useSeek();
  const pop = usePopovers();
  // phones: the list is a drawer. Closed, it is inert (no Tab stops off-screen); opened, focus moves to its Close button
  const phone = usePhone();
  const closed = phone && !ui.sideOpen;
  const closeBtn = useRef<HTMLButtonElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!phone || !ui.sideOpen) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.scrim')) setUI({ sideOpen: false });
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // back to the Menu button, unless something else (a page that opened) has taken focus
      const f = document.activeElement;
      if (prev?.isConnected && (!f || f === document.body || sideRef.current?.contains(f))) prev.focus();
    };
  }, [phone, ui.sideOpen, setUI]);
  return (
    <aside ref={sideRef} className="side" aria-label={title} inert={closed || undefined}>
      <div className="sh">
        {/* Space's company row: the workspace switcher, then this list's own action as a square button */}
        <div className="corow">
          <WsSwitcher onSettings={onTitle} settingsLabel={titleHint} />
          {action && <span className="coact">{action}</span>}
          {/* phones, where the list is its own screen: notifications and your profile, as in the chat's header */}
          <span className="sphone">
            <NotesBell />
            <button type="button" className="mprof" onClick={() => setUI((u) => ({ profile: !u.profile }))} aria-label="Your profile">
              <Avatar k="AH" size={32} />
              <StatusDot />
            </button>
          </span>
          <button ref={closeBtn} type="button" className="btn sm ghost close" style={{ display: 'none' }} onClick={() => setUI({ sideOpen: false })} aria-label="Close menu">
            <Ic n="close" />
          </button>
        </div>
        <button type="button" className="search" onClick={() => setUI({ palette: true, sideOpen: false })} style={{ width: '100%', textAlign: 'left' }} title={'Search ' + (backendOn ? s.ws.name || 'Seek' : WORKSPACES[s.wsId].name)}>
          <Ic n="search" /> <span className="sq">Search or jump to…</span> <SearchKey />
        </button>
        {!hideHead && (
          <>
            <div className="t">
              <b role="heading" aria-level={1}>
                {onTitle ? (
                  <button type="button" className="wstitle" onClick={onTitle} title={titleHint} aria-label={title + (titleHint ? ': ' + titleHint : '')}>
                    {mark ? (
                      <i className="wmk" aria-hidden="true">
                        {mark}
                      </i>
                    ) : null}
                    <span className="wsn">{title}</span>
                    <Ic n="down" size={14} />
                  </button>
                ) : (
                  <>
                    {mark ? (
                      <i className="wmk" aria-hidden="true">
                        {mark}
                      </i>
                    ) : null}
                    {title}
                  </>
                )}
              </b>
            </div>
            <small>{sub}</small>
              </>
        )}
        <div className="dbrand">
          <Logo />
          <button type="button" className="btn sm" style={{ marginLeft: 'auto' }} onClick={(e) => pop.toggleTheme(e.currentTarget)}>
            <Ic n="palette" /> Theme
          </button>
        </div>
        <div className="mrow">
          <ModeSeg />
        </div>
      </div>
      <div className="sl">{children}</div>
    </aside>
  );
}

/** Header row of the main column. */
/** `mark`: shown instead of Seek's "S" on phones (a client sees their agency's logo). */
export function MainHeader({ title, sub, right, below, mark, className }: { title: React.ReactNode; sub: React.ReactNode; right?: React.ReactNode; below?: React.ReactNode; mark?: React.ReactNode; /** extra classes (`dkh`: the 52px desktop pane header) */ className?: string }) {
  const { setUI } = useSeek();
  // phones, on Home / Clients / DMs: the list is its own screen, so this button goes back to it
  const route = routeOf(usePathname());
  const listFirst = !!route && LIST_FIRST.includes(route);
  // phones: the header's actions (notifications level, members, canvas, huddle…) fold into one "more" menu, so the
  // title keeps its room; on computers they stay in the row as before
  const [more, setMore] = useState(false);
  const moreBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const onDown = (e: MouseEvent) => {
      if (!moreBox.current?.contains(e.target as Node)) setMore(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [more]);
  return (
    <>
      <div className={'mh' + (className ? ' ' + className : '')}>
        <button type="button" className={'menu' + (listFirst ? ' back' : '')} onClick={() => setUI((u) => ({ sideOpen: !u.sideOpen }))} aria-label={listFirst ? 'Back to the list' : 'Menu'}>
          <Ic n={listFirst ? 'back' : 'menu'} size={20} />
        </button>
        {mark ? (
          <span className="mlogo brand" aria-hidden="true">
            {mark}
          </span>
        ) : (
          <span className="mlogo brand" aria-hidden="true">
            <BrandMark size={30} />
          </span>
        )}
        <div className="tt">
          <b>{title}</b>
          <small>{sub}</small>
        </div>
        {right ? (
          <div ref={moreBox} className={'mhr' + (more ? ' open' : '')}>
            <button type="button" className="mmore" onClick={() => setMore((m) => !m)} aria-label="More actions" aria-expanded={more}>
              <Ic n="more" size={18} />
            </button>
            <div
              className="mhr-acts"
              onClick={(e) => {
                // an action was picked: close the menu (the notifications-level button opens its own list first)
                const t = e.target as HTMLElement;
                if (t.closest('.nmenu-w > .btn')) return;
                if (t.closest('button,a')) setMore(false);
              }}
            >
              {right}
            </div>
          </div>
        ) : null}
        <span className="mbell">
          <NotesBell />
        </span>
        <button type="button" className="mprof" onClick={() => setUI((u) => ({ profile: !u.profile }))} aria-label="Your profile">
          <Avatar k="AH" size={32} />
          <StatusDot />
        </button>
      </div>
      {below}
    </>
  );
}

/** Right-hand detail pane (full screen on phones). */
export function Pane({ title, sub, icon, onClose, children, className }: { title: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; onClose: () => void; children: React.ReactNode; className?: string }) {
  return (
    <aside className={'pane' + (className ? ' ' + className : '')} aria-label={typeof title === 'string' ? title : undefined}>
      <div className="ph">
        {icon}
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{title}</b>
          {sub && <small>{sub}</small>}
        </div>
        <button type="button" className="x" onClick={onClose} aria-label="Close panel">
          <Ic n="close" size={16} />
        </button>
      </div>
      <div className="pb">{children}</div>
    </aside>
  );
}

/** The left rail for a client: their profile, nothing of the agency's team (the agency, and any other places they
 * belong to, are in the list column's switcher; the wide screens get its mark here). */
export function ClientRail() {
  const { setUI } = useSeek();
  return (
    <nav className="rail" aria-label="Main">
      {/* the same empty corner as the team's rail, so Project lines up with the list column's switcher */}
      <span className="rlogo" aria-hidden="true"></span>
      <WsSwitcher compact />
      <span className="sep wsw-sep"></span>
      <span className="ri on" aria-current="page">
        <Icon name="cl" />
        Project
      </span>
      <button type="button" className="me" onClick={() => setUI((u) => ({ profile: !u.profile }))} aria-label="Your profile">
        <Avatar k="AH" size={34} />
        <StatusDot />
      </button>
    </nav>
  );
}

/** `wide`: no list column; the page uses the full width (Account settings). */
export function Shell({ active, side, pane, rail, wide, children }: { active: RouteKey; side: React.ReactNode; pane?: React.ReactNode; rail?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  const { ui } = useSeek();
  return (
    <div className={'app' + (ui.sideOpen ? ' side-open' : '') + (pane ? ' has-pane' : '') + (wide ? ' wide' : '') + (LIST_FIRST.includes(active) ? ' lf' : '')}>
      {rail ?? <Rail active={active} />}
      <TopBar />
      {side}
      <main className="main">{children}</main>
      {pane}
    </div>
  );
}
