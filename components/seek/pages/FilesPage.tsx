'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { backendOn } from '@/lib/seek/backend';
import { PEOPLE, WORKSPACES, type PersonKey, type State } from '@/lib/seek/data';
import { extOf, sizeLabel, workspaceFiles, type WorkspaceFile } from '@/lib/seek/liveFiles';
import { useResync } from '@/lib/seek/resync';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { Thumb, useOpenFile } from '../Files';
import { Ic, type IconKey } from '../icons';
import { MainHeader, Shell, Sidebar } from '../Shell';
import { Avatar, Seg } from '../ui';

/**
 * Files: everything shared in channels, DMs and client spaces, in one desktop table (or a grid with picture previews).
 * Backend mode reads the messages you can see that carry files (row-level security decides: a DM you're not in, or a
 * client space you aren't on, never comes back). Demo mode collects the sample conversations' attachments.
 */

type Src = 'channel' | 'dm' | 'client';
type Show = 'all' | Src | 'mine';
type Kind = 'image' | 'doc' | 'pdf' | 'other';

type Row = {
  key: string;
  name: string;
  kind: Kind;
  ext: string;
  size: string;
  /** for sorting, newest first */
  t: number;
  /** shown in the Date column */
  when: string;
  whenFull?: string;
  by: PersonKey | null;
  byName: string;
  src: Src;
  where: string;
  whereIc: IconKey;
  mine: boolean;
  /** backend mode: the real file */
  file?: WorkspaceFile;
  /** demo mode: open its conversation */
  go?: (d: State) => void;
  route?: string;
};

const IMG = /^(png|jpe?g|gif|webp|svg|heic|avif)$/i;
const DOC = /^(docx?|txt|md|rtf|odt|pages|pptx?|key|xlsx?|csv|numbers)$/i;
const kindOf = (name: string): Kind => {
  const e = (name.split('.').pop() || '').toLowerCase();
  return e === 'pdf' ? 'pdf' : IMG.test(e) ? 'image' : DOC.test(e) ? 'doc' : 'other';
};
/** The tile colour for a file type. */
const tintOf = (name: string) => {
  const e = (name.split('.').pop() || '').toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (IMG.test(e)) return 'img';
  if (/^(fig|sketch|xd|psd|ai)$/.test(e)) return 'fig';
  if (/^(xlsx?|csv|numbers)$/.test(e)) return 'sheet';
  if (/^(mov|mp4|webm|m4a|mp3|wav)$/.test(e)) return 'media';
  if (DOC.test(e)) return 'doc';
  return 'other';
};

const SHOW: [Show, string, IconKey][] = [
  ['all', 'All files', 'folder'],
  ['channel', 'From channels', 'hash'],
  ['dm', 'From DMs', 'message'],
  ['client', 'From clients', 'globe'],
  ['mine', 'Shared by me', 'user'],
];
const KINDS: [Kind | 'all', string][] = [
  ['all', 'All'],
  ['image', 'Images'],
  ['doc', 'Docs'],
  ['pdf', 'PDFs'],
  ['other', 'Other'],
];

/* ---------------------------------------------------------------- demo data */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "10:05", "Thu 14:40", "Yesterday", "Fri": roughly how many minutes ago (for sorting the sample files). */
function agoOf(time: string) {
  const hm = /(\d{1,2}):(\d{2})/.exec(time);
  const mins = hm ? 24 * 60 - (Number(hm[1]) * 60 + Number(hm[2])) : 12 * 60;
  if (/^yesterday/i.test(time)) return 24 * 60 + mins;
  const d = DAYS.findIndex((x) => time.startsWith(x));
  if (d >= 0) return (((new Date().getDay() - d + 7) % 7 || 7) * 24 * 60) + mins;
  return mins;
}
const sizeOf = (meta: string) => /[\d.]+\s?[KMG]B/i.exec(meta)?.[0] ?? '—';

/** A few more sample files, so the screen shows what it's for (the sample chats only attach three). */
const EXTRA: Record<string, { name: string; size: string; who: PersonKey; time: string; ch?: string; dm?: PersonKey; lane?: 'Client chat' | 'Team notes' }[]> = {
  C: [
    { name: 'launch-checklist.pdf', size: '310 KB', who: 'MO', time: '09:12', ch: 'launch-squad' },
    { name: 'brand-guidelines-v2.fig', size: '18 MB', who: 'SY', time: 'Thu 16:32', ch: 'design' },
    { name: 'icon-set-rounded.png', size: '640 KB', who: 'ZA', time: 'Thu 16:38', ch: 'design' },
    { name: 'sitemap-final.docx', size: '240 KB', who: 'AH', time: 'Wed 11:10', lane: 'Client chat' },
    { name: 'scope-notes.pdf', size: '1.1 MB', who: 'AH', time: 'Fri 09:35', lane: 'Team notes' },
    { name: 'q4-retainer.xlsx', size: '86 KB', who: 'SY', time: 'Yesterday 17:20', dm: 'SY' },
  ],
  K: [
    { name: 'logo-routes.png', size: '2.4 MB', who: 'SY', time: '09:06', ch: 'kites-general' },
    { name: 'tea-packaging-brief.pdf', size: '780 KB', who: 'ZA', time: 'Mon 10:02', ch: 'freelance-pool' },
  ],
};

function demoRows(s: State): Row[] {
  const ws = s.wsId;
  const space = s.spaces.find((x) => x.id === 'HB') ?? s.spaces[0];
  const rows: Row[] = [];
  const add = (r: Omit<Row, 'key' | 'kind' | 'ext' | 't' | 'byName' | 'mine'> & { ago: number }) =>
    rows.push({
      ...r,
      key: r.src + ':' + r.where + ':' + r.name,
      kind: kindOf(r.name),
      ext: extOf(r.name),
      t: -r.ago,
      byName: r.by === 'AH' ? 'You' : (PEOPLE[r.by ?? '']?.name ?? 'Someone'),
      mine: r.by === 'AH',
    });
  const chGo = (id: string) => (d: State) => {
    d.wsId = ws;
    d.workspaces[ws].ch = id;
  };
  const dmGo = (k: PersonKey) => (d: State) => {
    d.dm = k;
  };
  const csGo = (lane: 'Client chat' | 'Team notes') => (d: State) => {
    d.cs = space?.id ?? d.cs;
    d.cTab = lane;
  };
  // the sample conversations' own attachments
  for (const [ch, items] of Object.entries(s.workspaces[ws]?.msgs ?? {}))
    for (const m of items)
      if (m.kind === 'msg' && m.file)
        add({ name: m.file[0], size: sizeOf(m.file[1]), when: m.time, by: m.who, src: 'channel', where: '#' + ch, whereIc: 'hash', go: chGo(ch), route: ROUTES.channels, ago: agoOf(m.time) });
  if (ws === 'C') {
    for (const [k, dm] of Object.entries(s.dms))
      for (const m of dm?.msgs ?? [])
        if (m.kind === 'msg' && m.file)
          add({ name: m.file[0], size: sizeOf(m.file[1]), when: m.time, by: m.who, src: 'dm', where: PEOPLE[k]?.name ?? k, whereIc: 'message', go: dmGo(k), route: ROUTES.dms, ago: agoOf(m.time) });
    for (const lane of ['Client chat', 'Team notes'] as const)
      for (const m of s.cmsgs[lane] ?? [])
        if (m.kind === 'msg' && m.file)
          add({ name: m.file[0], size: sizeOf(m.file[1]), when: m.time, by: m.who, src: 'client', where: (space?.name ?? 'Client') + ' · ' + lane, whereIc: 'globe', go: csGo(lane), route: ROUTES.clients, ago: agoOf(m.time) });
  }
  for (const x of EXTRA[ws] ?? []) {
    const base = { name: x.name, size: x.size, when: x.time, by: x.who, ago: agoOf(x.time) };
    if (x.ch) add({ ...base, src: 'channel', where: '#' + x.ch, whereIc: 'hash', go: chGo(x.ch), route: ROUTES.channels });
    else if (x.dm) add({ ...base, src: 'dm', where: PEOPLE[x.dm]?.name ?? x.dm, whereIc: 'message', go: dmGo(x.dm), route: ROUTES.dms });
    else if (x.lane) add({ ...base, src: 'client', where: (space?.name ?? 'Client') + ' · ' + x.lane, whereIc: 'globe', go: csGo(x.lane), route: ROUTES.clients });
  }
  return rows.sort((a, b) => b.t - a.t);
}

/* ---------------------------------------------------------------- backend data */

function liveRows(files: WorkspaceFile[], me: string | null): Row[] {
  const now = new Date();
  return files.map((f) => {
    const d = new Date(f.at);
    const today = d.toDateString() === now.toDateString();
    const p = f.place;
    const other = p.dmWith?.filter((u) => u !== me) ?? [];
    const where =
      p.kind === 'channel'
        ? '#' + p.name
        : p.kind === 'dm'
          ? other.length
            ? other.map((u) => PEOPLE[u]?.name ?? 'Someone').join(', ')
            : 'Just you'
          : p.name + (p.lane === 'team' ? ' · Team notes' : p.lane === 'client' ? ' · Client chat' : '');
    return {
      key: f.messageId + ':' + f.path,
      name: f.name,
      kind: kindOf(f.name),
      ext: extOf(f.name),
      size: sizeLabel(f.size),
      t: d.getTime(),
      when: today
        ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) }),
      whenFull: d.toLocaleString('en-GB'),
      by: f.by,
      byName: f.by === me ? 'You' : (PEOPLE[f.by]?.name ?? 'Someone'),
      src: p.kind === 'channel' ? 'channel' : p.kind === 'dm' ? 'dm' : 'client',
      where,
      whereIc: p.kind === 'channel' ? 'hash' : p.kind === 'dm' ? 'message' : 'globe',
      mine: f.by === me,
      file: f,
    };
  });
}

/* ---------------------------------------------------------------- the screen */

function TypeTile({ name, big }: { name: string; big?: boolean }) {
  return (
    <span className={'ft-ic k-' + tintOf(name) + (big ? ' big' : '')} aria-hidden="true">
      {extOf(name).slice(0, 4)}
    </span>
  );
}

export function FilesPage() {
  const { s, update, setUI, toast } = useSeek();
  const router = useRouter();
  const open = useOpenFile();
  const sync = useResync();
  const me = backendOn ? (s.meId ?? null) : 'AH';
  const ws = s.orgId ?? null;
  const [live, setLive] = useState<WorkspaceFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState<Show>('all');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'list' | 'grid'>('list');

  // backend mode: the files you can see (newest 200); demo mode needs nothing loaded
  useEffect(() => {
    if (!backendOn || !ws) return;
    let alive = true;
    // a client (should they reach this screen) only ever gets their own space's files
    void workspaceFiles(ws, s.session === 'client' ? s.cs : undefined).then((r) => {
      if (!alive) return;
      if (r) setLive(r);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [ws, sync]); // eslint-disable-line react-hooks/exhaustive-deps
  // the view (list or grid) is remembered on this device
  useEffect(() => {
    try {
      if (localStorage.getItem('seek:filesView') === 'grid') setView('grid');
    } catch {}
  }, []);
  const pickView = (v: 'list' | 'grid') => {
    setView(v);
    try {
      localStorage.setItem('seek:filesView', v);
    } catch {}
  };

  const all = useMemo<Row[] | null>(() => (backendOn ? (live ? liveRows(live, me) : failed ? [] : null) : demoRows(s)), [live, failed, me, s]);
  const counts = useMemo(() => {
    const c: Record<Show, number> = { all: 0, channel: 0, dm: 0, client: 0, mine: 0 };
    for (const r of all ?? []) {
      c.all++;
      c[r.src]++;
      if (r.mine) c.mine++;
    }
    return c;
  }, [all]);
  const needle = q.trim().toLowerCase();
  const list = (all ?? []).filter(
    (r) =>
      (show === 'all' || (show === 'mine' ? r.mine : r.src === show)) &&
      (kind === 'all' || r.kind === kind) &&
      (!needle || (r.name + ' ' + r.where + ' ' + r.byName).toLowerCase().includes(needle)),
  );

  const openRow = (r: Row, download?: boolean) => {
    if (r.file) return void open(r.file, download);
    // demo mode: there is no file behind the sample; go to where it was shared
    if (download) return toast('Sample file: downloads work once you sign in to a real workspace');
    showIn(r);
  };
  const showIn = (r: Row) => {
    if (r.file) {
      router.push(ROUTES.open + '?m=' + r.file.messageId);
      return;
    }
    if (r.go) update(r.go);
    setUI({ thread: null, sideOpen: false, chTab: 'Messages', home: false });
    if (r.route) router.push(r.route);
  };

  const title = SHOW.find((x) => x[0] === show)![1];
  const side = (
    <Sidebar title="Files" sub={'Shared in ' + (backendOn ? s.ws.name || 'your workspace' : WORKSPACES[s.wsId].name)}>
      <div className="sg lbl">Show</div>
      {SHOW.map(([k, l, i]) => (
        <button
          key={k}
          type="button"
          className={'si' + (show === k ? ' on' : '')}
          aria-pressed={show === k}
          onClick={() => {
            setShow(k);
            setUI({ sideOpen: false });
          }}
        >
          <span className="h">
            <Ic n={i} size={14} />
          </span>
          <span className="x">
            <b>{l}</b>
          </span>
          {all && <span className="tag">{counts[k]}</span>}
        </button>
      ))}
    </Sidebar>
  );

  const empty = !all ? null : !all.length ? (
    <div className="dk-empty">
      <span className="dk-empty-ic">
        <Ic n="clip" size={22} />
      </span>
      <b>No files yet</b>
      <span>{failed ? 'Couldn’t load your files. Check your connection and try again.' : 'Files shared in channels, DMs and client spaces show up here.'}</span>
    </div>
  ) : !list.length ? (
    <div className="dk-empty">
      <span className="dk-empty-ic">
        <Ic n="search" size={22} />
      </span>
      <b>{needle ? 'No files match “' + q.trim() + '”' : 'Nothing here'}</b>
      <span>Try another search, or show every file.</span>
      <button
        type="button"
        className="btn sm"
        onClick={() => {
          setQ('');
          setShow('all');
          setKind('all');
        }}
      >
        Show all files
      </button>
    </div>
  ) : null;

  return (
    <Shell active="files" side={side}>
      <MainHeader
        className="dkh"
        title={
          <span className="mtl">
            <Ic n="clip" size={16} />
            Files
          </span>
        }
        sub={all ? `${title} · ${list.length} ${list.length === 1 ? 'file' : 'files'}` : 'Loading…'}
        right={
          <>
            <label className="dk-search hide-m">
              <Ic n="search" size={14} />
              <input type="search" placeholder="Search files" aria-label="Search files" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <div className="dk-views" role="group" aria-label="View">
              <button type="button" aria-pressed={view === 'list'} className={view === 'list' ? 'on' : undefined} onClick={() => pickView('list')} title="List" aria-label="List view">
                <Ic n="list" size={15} />
              </button>
              <button type="button" aria-pressed={view === 'grid'} className={view === 'grid' ? 'on' : undefined} onClick={() => pickView('grid')} title="Grid" aria-label="Grid view">
                <Ic n="grid" size={15} />
              </button>
            </div>
          </>
        }
      />
      {/* phones: the sidebar's "Show" filters as chips (the page opens on every file) */}
      <div className="chips show-m fix-chips" role="group" aria-label="Show files">
        {SHOW.map(([k, l]) => (
          <button key={k} type="button" className={'chip' + (show === k ? ' on' : '')} aria-pressed={show === k} onClick={() => setShow(k)}>
            {l}
            {all && <span className="pp-n">{counts[k]}</span>}
          </button>
        ))}
      </div>
      <div className="dk-bar">
        <Seg label="File type" value={kind} options={KINDS} onPick={setKind} />
        <label className="dk-search show-m">
          <Ic n="search" size={14} />
          <input type="search" placeholder="Search files" aria-label="Search files" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="pg dk fl-pg">
        {!all ? (
          <div className="fl-tbl" aria-busy="true">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="fl-skel">
                <span className="sk sk-ic" />
                <span className="sk sk-l" />
                <span className="sk sk-s" />
              </div>
            ))}
          </div>
        ) : (
          empty ??
          (view === 'list' ? (
            <table className="fl-tbl">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col" className="c-where">Shared in</th>
                  <th scope="col" className="c-who">From</th>
                  <th scope="col" className="c-size">Size</th>
                  <th scope="col" className="c-date">Date</th>
                  <th scope="col" className="c-act">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.key}>
                    <td className="c-name">
                      <button type="button" className="fl-open" onClick={() => openRow(r)} title={r.file ? 'Open ' + r.name : 'Show where it was shared'}>
                        <TypeTile name={r.name} />
                        <span className="fl-nm">
                          <b>{r.name}</b>
                          <small className="show-m">
                            {r.where} · {r.byName} · {r.when}
                          </small>
                        </span>
                      </button>
                    </td>
                    <td className="c-where">
                      <button type="button" className="fl-where" onClick={() => showIn(r)} title="Show in conversation">
                        <Ic n={r.whereIc} size={13} />
                        <span>{r.where.replace(/^#/, '')}</span>
                      </button>
                    </td>
                    <td className="c-who">
                      <span className="fl-who">
                        {r.by && <Avatar k={r.by} size={18} />}
                        <span>{r.byName}</span>
                      </span>
                    </td>
                    <td className="c-size">{r.size}</td>
                    <td className="c-date">
                      <time title={r.whenFull}>{r.when}</time>
                    </td>
                    <td className="c-act">
                      <span className="fl-acts">
                        <button type="button" className="fl-act" onClick={() => openRow(r)} aria-label={'Open ' + r.name} title="Open">
                          <Ic n="external" size={14} />
                        </button>
                        <button type="button" className="fl-act" onClick={() => openRow(r, true)} aria-label={'Download ' + r.name} title="Download">
                          <Ic n="download" size={14} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <ul className="fl-grid">
              {list.map((r) => (
                <li key={r.key} className="fl-card">
                  <button type="button" className="fl-cb" onClick={() => openRow(r)} title={r.file ? 'Open ' + r.name : 'Show where it was shared'}>
                    <span className={'fl-thumb k-' + tintOf(r.name)}>
                      {r.kind === 'image' && r.file ? <Thumb f={r.file} /> : r.kind === 'image' ? <Ic n="image" size={28} /> : <TypeTile name={r.name} big />}
                    </span>
                    <span className="fl-cm">
                      <b>{r.name}</b>
                      <small>
                        {r.where} · <span className="mono">{r.size}</span>
                      </small>
                    </span>
                  </button>
                  <button type="button" className="fl-act fl-cdl" onClick={() => openRow(r, true)} aria-label={'Download ' + r.name} title="Download">
                    <Ic n="download" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ))
        )}
      </div>
    </Shell>
  );
}
