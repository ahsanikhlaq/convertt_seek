'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { backendOn, sb } from '@/lib/seek/backend';
import { channelHandle } from '@/lib/seek/connect';
import { PEOPLE, type DmThread, type PersonKey } from '@/lib/seek/data';
import { laneKey, spaceHint, spacesOnDevice } from '@/lib/seek/liveClients';
import { usePresenceOf } from '@/lib/seek/presence';
import { useResync } from '@/lib/seek/resync';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { Ic } from './icons';
import { Avatar } from './ui';

/**
 * Home, like Slack: one sidebar with your channels, your direct messages and your client channels. These lists are
 * shared by the Home (channels) screen and a DM opened from Home, so the sidebar stays the same while the chat changes.
 */
export function ChannelList({ active, onOpen }: { active: string | null; onOpen: (id: string) => void }) {
  const { s } = useSeek();
  const ws = s.workspaces[s.wsId];
  return (
    <>
      {ws.channels.map((x) => (
        <button key={x.id} type="button" className={'si' + (x.id === active ? ' on' : '') + (x.unread ? ' unread' : '')} data-sec="ch" aria-current={x.id === active ? 'page' : undefined} onClick={() => onOpen(x.id)}>
          <span className="h" title={x.private ? 'Private channel' : undefined}>
            {x.private ? <Ic n="lock" size={14} /> : <Ic n="hash" size={14} />}
          </span>
          <span className="x">
            <b>{x.id}</b>
          </span>
          {x.unread ? <span className="badge">{x.unread}</span> : x.tier ? <span className="tag">{x.tier}</span> : null}
        </button>
      ))}
    </>
  );
}

/** One direct message row: a small rounded-square face with a cut-out presence dot, the name, and an unread count. */
function DmRow({ k, t, on, onOpen }: { k: PersonKey; t: DmThread; on: boolean; onOpen: () => void }) {
  const pr = usePresenceOf(k);
  const away = pr.known && !pr.active;
  return (
    <button
      type="button"
      className={'si dmi' + (on ? ' on' : '') + (t.unread ? ' unread' : '') + (away ? ' away' : '')}
      data-sec="dm"
      aria-current={on ? 'page' : undefined}
      onClick={onOpen}
    >
      <span className="h dmav">
        <Avatar k={k} size={20} presence />
      </span>
      <span className="x">
        <b>{PEOPLE[k]?.name ?? 'Someone'}</b>
      </span>
      {t.unread ? (
        <span className="badge">
          {t.unread > 99 ? '99+' : t.unread}
          <span className="sr-only"> unread</span>
        </span>
      ) : null}
    </button>
  );
}

export function DmList({ active, onOpen }: { active: string | null; onOpen: (k: PersonKey) => void }) {
  const { s } = useSeek();
  const threads = (Object.entries(s.dms) as [PersonKey, DmThread][]).filter(([k]) => k !== 'AH');
  if (!threads.length) return null;
  return (
    <>
      {threads.map(([k, t]) => (
        <DmRow key={k} k={k} t={t} on={k === active} onOpen={() => onOpen(k)} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- client channels (Slack Connect–style, on Home)

type LightSpace = { id: string; name: string; project: string; code: string; color: string; createdAt?: string; people?: { email: string }[] };

// the light list of client spaces per "<me>:<org>", kept for this session so going back to Home doesn't ask again
const lightMemo = new Map<string, { at: number; list: LightSpace[] }>();
const FRESH_MS = 60_000;

/**
 * The client spaces you can see in the open workspace (team members only): first what this device already has (from
 * the Clients screen), then a light list (names and colours only; the database decides what you may see).
 */
function useClientChannels(): { list: LightSpace[]; ready: boolean } | null {
  const { s } = useSeek();
  const sync = useResync();
  const team = s.session === 'in';
  const meId = s.meId ?? null;
  const orgId = s.orgId ?? null;
  const key = (meId ?? '') + ':' + (orgId ?? '');
  const initial = (): LightSpace[] | null => {
    if (!backendOn) return null;
    const hit = lightMemo.get(key);
    if (hit) return hit.list;
    const cached = spacesOnDevice(meId, orgId);
    return cached.length ? cached.map(({ id, name, project, code, color, createdAt, people }) => ({ id, name, project, code, color, createdAt, people })) : null;
  };
  const [list, setList] = useState<LightSpace[] | null>(initial);

  useEffect(() => {
    if (!backendOn || !team || !meId || !orgId) return;
    const hit = lightMemo.get(key);
    if (hit) setList(hit.list);
    if (hit && Date.now() - hit.at < FRESH_MS) return;
    let alive = true;
    void (async () => {
      const { data, error } = await sb()
        .from('client_spaces')
        .select('id, name, project, code, color, created_at, client_people ( email, removed_at )')
        .eq('workspace_id', orgId)
        .neq('status', 'closed')
        .order('created_at', { ascending: false });
      if (error || !alive) return;
      const rows = ((data ?? []) as (LightSpace & { created_at?: string; client_people?: { email: string; removed_at: string | null }[] })[]).map((r) => ({
        id: r.id,
        name: r.name ?? '',
        project: r.project ?? '',
        code: r.code ?? '',
        color: r.color ?? '',
        createdAt: r.created_at,
        // who is in it, so two clients with the same name can be told apart (company domain or head count)
        people: (r.client_people ?? []).filter((p) => !p.removed_at).map((p) => ({ email: p.email })),
      }));
      lightMemo.set(key, { at: Date.now(), list: rows });
      setList(rows);
    })();
    return () => {
      alive = false;
    };
  }, [team, meId, orgId, key, sync]);

  if (!team && backendOn) return null;
  if (!backendOn) return { list: s.spaces.map((x) => ({ id: x.id, name: x.name, project: x.desc, code: x.id, color: x.color })), ready: true };
  return { list: list ?? [], ready: list != null };
}

/**
 * "Clients" on Home (Slack Connect style): each client space you can see, opening it on the Clients screen just as
 * its sidebar does. Team members only (never in a client's portal). `canCreate` adds "+ New client" at the end.
 */
export function ClientChannelList({ canCreate }: { canCreate?: boolean }) {
  const { s, update, setUI } = useSeek();
  const router = useRouter();
  const data = useClientChannels();
  if (!data || s.session === 'client') return null;
  const { list, ready } = data;
  if (ready && !list.length && !canCreate) return null;
  const unreadIn = (id: string) => (s.spUnread?.[laneKey(id, 'client')] ?? 0) + (s.spUnread?.[laneKey(id, 'team')] ?? 0);
  const open = (id: string) => {
    update((d) => {
      d.cs = id;
    });
    setUI({ sideOpen: false });
    router.push(ROUTES.clients);
  };
  // two clients with the same channel handle: add their short code so they can be told apart
  const handles = list.map((x) => channelHandle(x.name, x.project));
  const dupe = (h: string) => handles.filter((y) => y === h).length > 1;
  return (
    <>
      <button type="button" className="sg lbl sgb" data-sec="cl" title="Show or hide Clients" aria-label="Show or hide Clients">
        Clients
      </button>
      {list.map((x, i) => {
        const n = backendOn ? unreadIn(x.id) : 0;
        const h = handles[i];
        return (
          <button
            key={x.id}
            type="button"
            className={'si cli' + (n ? ' unread' : '')}
            data-sec="cl"
            onClick={() => open(x.id)}
            title={x.name + (x.project ? ' · ' + x.project : '') + ' · shared with a client'}
          >
            <span className="h">
              <span className="climk" style={{ background: x.color || undefined }} aria-hidden="true">
                {(x.code || x.name.trim()[0] || 'C').slice(0, 2).toUpperCase()}
              </span>
            </span>
            <span className="x">
              <b>
                {h}
                {dupe(h) ? <span className="clcode"> · {spaceHint(x, { sameProject: true })}</span> : null}
              </b>
            </span>
            <span className="clext" role="img" aria-label="External: shared with a client">
              <Ic n="globe" size={11} />
            </span>
            {n > 0 && (
              <span className="badge">
                {n > 99 ? '99+' : n}
                <span className="sr-only"> unread</span>
              </span>
            )}
          </button>
        );
      })}
      {!ready && (
        <div className="si cli" data-sec="cl" style={{ cursor: 'default' }}>
          <span className="x">
            <small>Loading…</small>
          </span>
        </div>
      )}
      {canCreate && (
        <Link href={ROUTES.invite} className="si util" data-sec="cl">
          <Ic n="plus" size={14} /> New client
        </Link>
      )}
    </>
  );
}
