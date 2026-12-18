'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { backendOn, currentAccount } from '@/lib/seek/backend';
import { AGENTS, agentLog, isAgentKey, levelName, LEVELS, loadAgents, LOG_LIMIT, loadTraining, previewAssistant, saveTraining, setAgent, setAiPaused, type AgentKey, type AgentState, type Level } from '@/lib/seek/liveAgents';
import { openConversation } from '@/lib/seek/liveExtras';
import { Modal, useConfirm } from '../Dialogs';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { MainHeader, Pane, Shell, Sidebar } from '../Shell';
import { Avatar, Icon, RichText, Switch } from '../ui';
import { Ic, type IconKey } from '../icons';
import { LiveApps } from '../LiveApps';

const ACTIVITY_ID = 'agent-activity';

/** Apps and AI: the two pages, with how many agents are on. */
function AppsSide({ active, on, paused }: { active: 'apps' | 'agents'; on?: Partial<Record<AgentKey, boolean>>; paused?: boolean }) {
  const { setUI } = useSeek();
  const close = () => setUI({ sideOpen: false });
  const count = AGENTS.filter((a) => on?.[a.key] ?? a.on).length;
  return (
    <Sidebar title="Apps" sub="Tools and AI for your team">
      <div className="sg lbl">Overview</div>
      <Link href={ROUTES.apps} className={'si apsi' + (active === 'apps' ? ' on' : '')} aria-current={active === 'apps' ? 'page' : undefined} onClick={close}>
        <span className="h"><Ic n="system" size={15} /></span>
        <span className="x"><b>All apps</b></span>
      </Link>
      <Link href={ROUTES.agents} className={'si apsi' + (active === 'agents' ? ' on' : '')} aria-current={active === 'agents' ? 'page' : undefined} onClick={close}>
        <span className="h"><Ic n="ai" size={15} /></span>
        <span className="x"><b>AI agents</b></span>
        <span className="tag">{paused ? 'Paused' : count + ' on'}</span>
      </Link>
    </Sidebar>
  );
}

/** Phones: All apps and AI agents as chips at the top (each page opens on its own content). */
function AppsChips({ active }: { active: 'apps' | 'agents' }) {
  return (
    <nav className="chips show-m fix-chips" aria-label="Apps">
      <Link href={ROUTES.apps} className={'chip' + (active === 'apps' ? ' on' : '')} aria-current={active === 'apps' ? 'page' : undefined}>
        All apps
      </Link>
      <Link href={ROUTES.agents} className={'chip' + (active === 'agents' ? ' on' : '')} aria-current={active === 'agents' ? 'page' : undefined}>
        AI agents
      </Link>
    </nav>
  );
}

/* ---------------------------------------------------------------- the agents page */

/** How each agent is shown in the list: its glyph and one plain line. */
const META: Record<AgentKey, { icon: IconKey; line: string }> = {
  away_assistant: { icon: 'moon', line: 'Replies for your team when nobody’s around.' },
  summariser: { icon: 'list', line: 'Summarises any channel, DM or client chat on request.' },
};

const SHORT: Record<Level, string> = { suggest: 'Suggest', ask: 'Ask first', act: 'Act' };
/** The levels an agent supports today: agents that can reach clients never act on their own. */
const levelsFor = (k: AgentKey) => LEVELS.map(([l]) => l).filter((l) => !(AGENTS.find((a) => a.key === k)!.client && l === 'act'));

/** One entry in the activity list. */
type Item = { id: string | number; agent: string; at: Date; action: string; conv: string | null; sources: number };

const agentLabel = (k: string) => (isAgentKey(k) ? AGENTS.find((a) => a.key === k)!.name : k === 'all' ? 'All AI' : 'Earlier agent');
const agentIcon = (k: string): IconKey => (isAgentKey(k) ? META[k].icon : k === 'all' ? 'pause' : 'bot');

function relTime(d: Date) {
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return m + 'm ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + 'h ago';
  const days = Math.round(h / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return days + 'd ago';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}

type Status = 'on' | 'off' | 'paused' | 'loading';

/** Plain status text with a small dot: On / Off / Paused. */
function StatusText({ state }: { state: Status }) {
  // while the settings load, a quiet placeholder of the same size (an "Off" here would read as "turned off")
  if (state === 'loading') return <span className="agl-skel agl-skel-badge" aria-hidden="true" />;
  return <span className={'agl-st ' + state}>{state === 'on' ? 'On' : state === 'off' ? 'Off' : 'Paused'}</span>;
}

/** A small labelled section inside an expanded row. */
function Sect({ id, label, aside, children }: { id: string; label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="agl-sect" aria-labelledby={id}>
      <div className="agl-sl">
        <h4 id={id}>{label}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The permission level as a segmented control (a radio group: arrow keys move between levels). */
function LevelSeg({ labelId, value, options, disabled, onPick }: { labelId: string; value: Level; options: Level[]; disabled: boolean; onPick: (l: Level) => void }) {
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d || disabled) return;
    e.preventDefault();
    const i = Math.max(0, options.indexOf(value));
    const next = options[(i + d + options.length) % options.length];
    onPick(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-l="${next}"]`)?.focus();
  };
  return (
    <>
      <div className="agl-seg" role="radiogroup" aria-labelledby={labelId} aria-describedby={labelId + '-h'} onKeyDown={keys}>
        {options.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            data-l={l}
            aria-checked={value === l}
            tabIndex={value === l ? 0 : -1}
            className={value === l ? 'on' : undefined}
            disabled={disabled}
            title={levelName(l)}
            onClick={() => value !== l && onPick(l)}
          >
            {SHORT[l]}
          </button>
        ))}
      </div>
      <p className="agl-hint" id={labelId + '-h'}>
        {LEVELS.find((x) => x[0] === value)?.[2]}
        {disabled ? ' Only admins can change this.' : ''}
      </p>
    </>
  );
}

type RowProps = {
  agent: AgentKey;
  /** null while loading */
  state: AgentState | null;
  paused: boolean;
  /** may change the switch (admins) */
  canEdit: boolean;
  /** its settings are showing in the detail pane */
  selected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  /** when it last did some work: a date, null if never, undefined if not known (still loading, or older than the log) */
  lastRun?: Date | null;
};

const statusOf = (state: AgentState | null, paused: boolean): Status => (!state ? 'loading' : paused ? 'paused' : state.enabled ? 'on' : 'off');

/** "Last active 2h ago" / "Not used yet", from the activity log. */
function LastRun({ at }: { at: Date | null | undefined }) {
  if (at === undefined) return null;
  if (!at) return <span className="agl-last">Not used yet</span>;
  const t = relTime(at);
  return (
    <span className="agl-last">
      Last active <time dateTime={at.toISOString()}>{/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t}</time>
    </span>
  );
}

/** One row of the grouped list: icon tile, name and line, status and last active, the switch. Selecting it shows its settings. */
function AgentRow({ agent, state, paused, canEdit, selected, onSelect, onToggle, lastRun }: RowProps) {
  const a = AGENTS.find((x) => x.key === agent)!;
  const m = META[agent];
  const on = !!state?.enabled;
  const st = statusOf(state, paused);
  return (
    <li
      id={'agent-' + agent}
      className={'agl-row' + (selected ? ' sel' : '') + (st === 'on' || st === 'loading' ? '' : ' dim')}
      // the whole row selects it (the switch excepted); the name button is the keyboard and screen-reader control
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.sw,.agl-main')) return;
        onSelect();
      }}
    >
      <button type="button" className="agl-main" aria-current={selected ? 'true' : undefined} aria-controls="agl-detail" onClick={onSelect}>
        <span className="agl-ic" aria-hidden="true">
          <Ic n={m.icon} size={16} />
        </span>
        <span className="agl-tx">
          <b className="agl-nm">{a.name}</b>
          <span className="agl-ln">{m.line}</span>
        </span>
        <span className="agl-meta">
          <StatusText state={st} />
          <LastRun at={lastRun} />
        </span>
      </button>
      {state ? (
        <Switch on={on && !paused} disabled={paused || !canEdit} label={(on ? 'Turn off ' : 'Turn on ') + a.name + (canEdit ? '' : ' (admins only)')} onClick={onToggle} />
      ) : (
        // not loaded yet: a placeholder instead of a switch that would show "off" for a moment
        <span className="agl-skel agl-skel-sw" role="status" aria-label={'Loading ' + a.name} />
      )}
    </li>
  );
}

/** The hard rules and the permission levels, in a small dialog. */
function HowDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How agents work" onClose={onClose} width={460}>
      <div className="mb agl-how">
        <div>
          <h4>Always, for every agent</h4>
          <ul>
            <li>Only sees what the person using it can see</li>
            <li>Never reads Team notes when talking to a client</li>
            <li>Never approves, prices or promises dates</li>
            <li>Always shows its sources and logs what it does</li>
            <li>Posts to clients only through What reaches clients</li>
          </ul>
        </div>
        <div>
          <h4>Permission levels</h4>
          <dl>
            {LEVELS.map(([k, a, b]) => (
              <div key={k}>
                <dt>{a}</dt>
                <dd>{b}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Modal>
  );
}

/** Activity rows as a compact table: time, agent (optional), what it did, Open. */
function EvList({ items, agentCol, onOpen }: { items: Item[]; agentCol: boolean; onOpen?: (conv: string) => void }) {
  return (
    <ul className={'agl-evs' + (agentCol ? '' : ' noag')}>
      {items.map((e) => (
        <li key={e.id} className="agl-ev">
          <time className="agl-evtm" dateTime={e.at.toISOString()} title={e.at.toLocaleString('en-GB')}>
            {relTime(e.at)}
          </time>
          {agentCol && (
            <span className="agl-evag">
              <Ic n={agentIcon(e.agent)} size={13} />
              {agentLabel(e.agent)}
            </span>
          )}
          <span className="agl-evt" title={e.action}>
            {e.action}
            {e.sources > 0 && <span className="agl-src"> · {e.sources} source{e.sources === 1 ? '' : 's'}</span>}
          </span>
          <span className="agl-evx">
            {e.conv && onOpen && (
              <button type="button" className="agl-link" onClick={() => onOpen(e.conv!)}>
                Open
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Everything the agents did (and every change to them), newest first. */
function Activity({ items, filter, setFilter, onOpen }: { items: Item[] | null; filter: AgentKey | 'all'; setFilter: (k: AgentKey | 'all') => void; onOpen?: (conv: string) => void }) {
  const [n, setN] = useState(10);
  const list = (items ?? []).filter((e) => filter === 'all' || e.agent === filter);
  const shown = list.slice(0, n);
  const filters: [AgentKey | 'all', string][] = [['all', 'All'], ...AGENTS.map((a) => [a.key, a.name] as [AgentKey, string])];
  return (
    <section id={ACTIVITY_ID} className="agl-act" aria-labelledby="agl-act-h">
      <div className="agl-gh">
        <h2 id="agl-act-h">
          Activity
          {items && <span className="agl-n">{items.length}</span>}
        </h2>
        <div className="agl-seg agl-filt" role="group" aria-label="Show activity for">
          {filters.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              className={filter === k ? 'on' : undefined}
              onClick={() => {
                setFilter(k);
                setN(10);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!items ? (
        <p className="agl-empty">Loading…</p>
      ) : !list.length ? (
        <p className="agl-empty">{filter === 'all' ? 'Nothing yet. Replies, summaries and changes show up here.' : `Nothing from the ${agentLabel(filter)} yet.`}</p>
      ) : (
        <div className="agl-tbl">
          <div className="agl-evhd" aria-hidden="true">
            <span>Time</span>
            <span>Agent</span>
            <span>Action</span>
          </div>
          <EvList items={shown} agentCol onOpen={onOpen} />
        </div>
      )}
      {list.length > shown.length && (
        <button type="button" className="agl-link agl-more" onClick={() => setN(n + 10)}>
          Show more
        </button>
      )}
    </section>
  );
}

/** The page header: one title, Pause all AI on the right, and a slim notice while paused. */
function AgentsHeader({ paused, admin, loaded, onPause, count }: { paused: boolean; admin: boolean; loaded: boolean; onPause: () => void; /** agents switched on */ count: number }) {
  return (
    <MainHeader
      className="dkh"
      title={
        <span className="mtl">
          <Ic n="ai" size={16} />
          AI agents
        </span>
      }
      sub={!loaded ? 'Loading…' : paused ? 'All AI paused' : count + ' of ' + AGENTS.length + ' on'}
      right={
        <label className={'agl-pause' + (paused ? ' on' : '')} title={admin ? undefined : 'Only admins can pause AI'}>
          <span className="agl-pausel">Pause all AI</span>
          <Ic n="pause" size={16} className="agl-pausei" />
          {loaded ? (
            <Switch on={paused} disabled={!admin} label={'Pause all AI' + (admin ? '' : ' (admins only)')} onClick={onPause} />
          ) : (
            <span className="agl-skel agl-skel-sw" aria-hidden="true" />
          )}
        </label>
      }
      below={
        paused ? (
          <div className="agl-paused" role="status">
            <Ic n="pause" size={16} />
            <span>All AI is paused. Agents won’t reply or summarise.</span>
            {admin && (
              <button type="button" className="agl-link" onClick={onPause}>
                Resume
              </button>
            )}
          </div>
        ) : undefined
      }
    />
  );
}

type BoardProps = {
  /** settings have loaded */
  loaded: boolean;
  /** may change agents (workspace admins; the database checks too) */
  admin: boolean;
  paused: boolean;
  state: (k: AgentKey) => AgentState | null;
  onToggle: (k: AgentKey) => void;
  onLevel: (k: AgentKey, l: Level) => void;
  log: Item[] | null;
  onOpen?: (conv: string) => void;
  /** the workspace, for teaching the assistant ('demo' in the prototype) */
  ws: string;
};

/** The agents page body, shared by the live and demo pages. */
function AgentsBoard({ loaded, admin, paused, state, onToggle, onLevel, log, onOpen, ws }: BoardProps) {
  // the agent whose settings show in the detail pane (the first one until another is picked)
  const [sel, setSel] = useState<AgentKey>(AGENTS[0].key);
  const [filter, setFilter] = useState<AgentKey | 'all'>('all');
  const [how, setHow] = useState(false);
  // arriving with /agents#agent-… or #agent-activity: select that agent or scroll to the activity
  useEffect(() => {
    if (!loaded) return;
    const id = location.hash.slice(1);
    if (!id) return;
    const k = id.replace(/^agent-/, '');
    if (isAgentKey(k)) setSel(k);
    else if (id !== ACTIVITY_ID) return;
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  }, [loaded]);
  const select = (k: AgentKey) => {
    setSel(k);
    // stacked layout (narrow): bring the detail into view when it's below the fold
    requestAnimationFrame(() => {
      const d = document.getElementById('agl-detail');
      if (d && d.getBoundingClientRect().top > window.innerHeight - 80) d.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };
  const viewAll = (k: AgentKey) => {
    setFilter(k);
    requestAnimationFrame(() => document.getElementById(ACTIVITY_ID)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const perm = (k: AgentKey) => {
    const st = loaded ? state(k) : null;
    if (!st) return null;
    const id = 'agl-perm-' + k;
    return (
      <Sect id={id} label="Permission">
        <LevelSeg labelId={id} value={st.level} options={levelsFor(k)} disabled={paused || !admin} onPick={(l) => onLevel(k, l)} />
      </Sect>
    );
  };
  // an agent's own work always cites sources; setting changes don't
  const lastRun = (k: AgentKey): Date | null | undefined => {
    if (!log) return undefined;
    const t = log.reduce((m, e) => (e.agent === k && e.sources > 0 && e.at.getTime() > m ? e.at.getTime() : m), 0);
    if (t) return new Date(t);
    // a full log may have cut off older work: then it's not known
    return log.length < LOG_LIMIT ? null : undefined;
  };
  const bodies: Record<AgentKey, ReactNode> = {
    away_assistant: (
      <>
        {perm('away_assistant')}
        <Sect id="agl-clients" label="Clients">
          <p className="agl-p">
            Off for clients by default. Turn it on per client in <b>Space settings → AI agents</b>.
          </p>
        </Sect>
        {admin ? (
          <TeachPanel ws={ws} />
        ) : (
          <Sect id="agl-teach" label="Teach">
            <p className="agl-p">Only workspace admins can teach the assistant.</p>
          </Sect>
        )}
      </>
    ),
    summariser: (
      <>
        <Sect id="agl-where" label="Where to find it">
          <ul className="agl-where">
            <li>
              The <kbd>Catch up</kbd> button in channels, DMs and client spaces
            </li>
            <li>
              The <kbd>/catchup</kbd> command in any message box
            </li>
          </ul>
        </Sect>
        {perm('summariser')}
      </>
    ),
  };

  return (
    <div className="pg agp">
      <div className="agl">
        <div className="agl-l">
        <section className="agl-agents" aria-labelledby="agl-h">
          <div className="agl-gh">
            <h2 id="agl-h">Agents</h2>
            <button type="button" className="agl-link" onClick={() => setHow(true)}>
              <Ic n="info" size={14} /> How agents work
            </button>
          </div>
          <ul className="agl-list">
            {AGENTS.map((a) => (
              <AgentRow
                key={a.key}
                agent={a.key}
                state={loaded ? state(a.key) : null}
                paused={paused}
                canEdit={admin && loaded}
                selected={sel === a.key}
                onSelect={() => select(a.key)}
                onToggle={() => onToggle(a.key)}
                lastRun={lastRun(a.key)}
              />
            ))}
          </ul>
        </section>
        <Activity items={log} filter={filter} setFilter={setFilter} onOpen={onOpen} />
        </div>
        {/* every agent's settings stay mounted (unsaved Teach text survives switching); only the selected one shows */}
        <div id="agl-detail" className="agl-d">
          {AGENTS.map((a) => {
            const recent = (log ?? []).filter((e) => e.agent === a.key).slice(0, 5);
            return (
              <section key={a.key} className="agl-dp" hidden={sel !== a.key} aria-labelledby={'agl-dh-' + a.key}>
                <div className="agl-dh">
                  <span className="agl-ic" aria-hidden="true">
                    <Ic n={META[a.key].icon} size={16} />
                  </span>
                  <div className="agl-dt">
                    <h2 id={'agl-dh-' + a.key}>{a.name}</h2>
                    <p>{META[a.key].line}</p>
                  </div>
                  <StatusText state={statusOf(loaded ? state(a.key) : null, paused)} />
                </div>
                <div className="agl-db">
                  {bodies[a.key]}
                  <Sect
                    id={'agl-recent-' + a.key}
                    label="Recent activity"
                    aside={
                      recent.length > 0 && (
                        <button type="button" className="agl-link" onClick={() => viewAll(a.key)}>
                          View all
                        </button>
                      )
                    }
                  >
                    {!log ? <p className="agl-empty">Loading…</p> : recent.length ? <EvList items={recent} agentCol={false} onOpen={onOpen} /> : <p className="agl-empty">Nothing yet.</p>}
                  </Sect>
                </div>
              </section>
            );
          })}
        </div>
      </div>
      {how && <HowDialog onClose={() => setHow(false)} />}
    </div>
  );
}

export function AgentsPage() {
  return backendOn ? <LiveAgentsPage /> : <DemoAgentsPage />;
}

/** Backend mode: real settings. Admins switch agents, set levels and pause all AI; everyone sees the activity. */
function LiveAgentsPage() {
  const { s, toast, update } = useSeek();
  const router = useRouter();
  const ws = s.orgId ?? null;
  const [admin, setAdmin] = useState(false);
  const [data, setData] = useState<{ settings: Map<AgentKey, AgentState>; paused: boolean } | null>(null);
  const [log, setLog] = useState<Item[] | null>(null);
  const reload = async () => {
    if (!ws) return;
    const [d, l] = await Promise.all([loadAgents(ws), agentLog(ws, 'all')]);
    if (d) setData(d);
    setLog((l ?? []).map((e) => ({ id: e.id, agent: e.agent, at: new Date(e.at), action: e.action, conv: e.conv, sources: e.sources.length })));
  };
  useEffect(() => {
    void currentAccount().then((a) => setAdmin(!!a?.workspace && ['owner', 'admin'].includes(a.workspace.role)));
    void reload();
  }, [ws]); // eslint-disable-line react-hooks/exhaustive-deps

  const pa = !!data?.paused;
  const stateOf = (k: AgentKey): AgentState => {
    const d = AGENTS.find((a) => a.key === k)!;
    return data?.settings.get(k) ?? { enabled: d.on, level: d.level };
  };
  const onMap = Object.fromEntries(AGENTS.map((a) => [a.key, stateOf(a.key).enabled])) as Record<AgentKey, boolean>;
  const change = async (key: AgentKey, next: AgentState, msg: string) => {
    if (!ws) return;
    const err = await setAgent(ws, key, next.enabled, next.level);
    toast(err ?? msg);
    if (!err) await reload();
  };
  const name = (k: AgentKey) => AGENTS.find((a) => a.key === k)!.name;
  const onPause = async () => {
    if (!ws) return;
    const err = await setAiPaused(ws, !pa);
    toast(err ?? (pa ? 'AI resumed' : 'All AI paused for everyone'));
    if (!err) await reload();
  };

  return (
    <Shell active="agents" side={<AppsSide active="agents" on={onMap} paused={pa} />}>
      <AgentsHeader paused={pa} admin={admin} loaded={!!data} onPause={() => void onPause()} count={Object.values(onMap).filter(Boolean).length} />
      <AppsChips active="agents" />
      <AppsTabs active="agents" />
      <AgentsBoard
        loaded={!!data}
        admin={admin}
        paused={pa}
        state={stateOf}
        onToggle={(k) => {
          const st = stateOf(k);
          void change(k, { ...st, enabled: !st.enabled }, name(k) + (st.enabled ? ' turned off' : ' turned on'));
        }}
        onLevel={(k, l) => void change(k, { ...stateOf(k), level: l }, name(k) + ': ' + levelName(l))}
        log={log}
        onOpen={async (conv) => {
          const route = await openConversation(conv, update, s.meId ?? null);
          router.push(route);
        }}
        ws={ws ?? ''}
      />
    </Shell>
  );
}

/** The prototype's sample activity (minutes ago, so it always reads as recent). */
const DEMO_LOG: [AgentKey | 'all', number, string, number][] = [
  ['summariser', 35, 'Summarised #launch-squad for Ahsan', 9],
  ['away_assistant', 11 * 60, 'Replied to Chris in Hollow & Bright · Client chat while the team was away', 1],
  ['summariser', 26 * 60, 'Summarised Hollow & Bright · Team notes for Syed', 14],
  ['away_assistant', 27 * 60, 'Replied in #general to Priya (asked directly)', 1],
  ['all', 3 * 24 * 60, 'All AI resumed by Ahsan', 0],
];

/** Prototype mode (no backend): the same page on sample data, saved in this browser. */
function DemoAgentsPage() {
  const { s, update, toast } = useSeek();
  const pa = s.pauseAll;
  const [log, setLog] = useState<Item[] | null>(null);
  // built after mount so the server render and the browser agree on the times
  useEffect(() => {
    const now = Date.now();
    setLog(DEMO_LOG.map(([agent, ago, action, sources], i) => ({ id: i, agent, at: new Date(now - ago * 60000), action, conv: null, sources })));
  }, []);
  const def = (k: AgentKey) => AGENTS.find((a) => a.key === k)!;
  const find = (k: AgentKey) => s.agents.find((a) => a.n === def(k).name);
  const stateOf = (k: AgentKey): AgentState => {
    const a = find(k);
    return a ? { enabled: a.on, level: LEVELS.find((l) => l[1] === a.lv)?.[0] ?? def(k).level } : { enabled: def(k).on, level: def(k).level };
  };
  const edit = (k: AgentKey, fn: (a: { on: boolean; lv: string }) => void) =>
    update((d) => {
      let a = d.agents.find((x) => x.n === def(k).name);
      if (!a) {
        a = { n: def(k).name, d: def(k).does, lv: levelName(def(k).level), sc: def(k).client ? 'Client-visible only' : 'Team side', on: def(k).on, st: '' };
        d.agents.push(a);
      }
      fn(a);
    });
  const onMap = Object.fromEntries(AGENTS.map((a) => [a.key, stateOf(a.key).enabled])) as Record<AgentKey, boolean>;
  const onPause = () => {
    update((d) => {
      d.pauseAll = !d.pauseAll;
    });
    toast(pa ? 'AI resumed' : 'All AI paused');
  };

  return (
    <Shell active="agents" side={<AppsSide active="agents" on={onMap} paused={pa} />}>
      <AgentsHeader paused={pa} admin loaded onPause={onPause} count={Object.values(onMap).filter(Boolean).length} />
      <AppsChips active="agents" />
      <AppsTabs active="agents" reqs={s.reqs.length} />
      <AgentsBoard
        loaded
        admin
        paused={pa}
        state={stateOf}
        onToggle={(k) => {
          const on = stateOf(k).enabled;
          edit(k, (a) => {
            a.on = !on;
          });
          toast(def(k).name + (on ? ' turned off' : ' turned on'));
        }}
        onLevel={(k, l) => {
          edit(k, (a) => {
            a.lv = levelName(l);
          });
          toast(def(k).name + ': ' + levelName(l));
        }}
        log={log}
        ws="demo"
      />
    </Shell>
  );
}

export function AppsPage() {
  const { s, ui, update, setUI, toast } = useSeek();
  // with a backend, no apps can be connected yet, so the prototype's sample apps and requests never show
  const apps = backendOn ? [] : s.apps;
  const reqs = backendOn ? [] : s.reqs;
  const a = apps.find((x) => x.id === s.app);

  const pane =
    a && ui.paneOpen ? (
      <Pane
        className="apl-pane dk-insp"
        title={a.n}
        sub={'Installed by ' + a.by}
        icon={
          <span className="lg" style={{ background: a.c, width: 44, height: 44, borderRadius: 12, display: 'grid', placeItems: 'center', fontWeight: 600, fontSize: 15, color: '#fff', flex: 'none' }}>
            {a.id}
          </span>
        }
        onClose={() => setUI({ paneOpen: false })}
      >
        <div className="kv apl-kv">
          <div>
            <span>Posts to</span>
            <b>{a.to}</b>
          </div>
          <div>
            <span>Tier</span>
            <b>
              <select
                className="tierSel"
                aria-label="Tier"
                value={a.tier}
                onChange={(e) => {
                  const v = e.target.value;
                  update((d) => {
                    d.apps.find((y) => y.id === a.id)!.tier = v;
                  });
                  toast(a.n + ' now posts on ' + v);
                }}
              >
                {['Digest', 'Normal', 'Urgent'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </b>
          </div>
          <div>
            <span>Access</span>
            <b>{a.acc}</b>
          </div>
          <div>
            <span>Status</span>
            <b>
              <span className={'agl-st ' + (a.on ? 'on' : 'off')}>{a.on ? 'On' : 'Off'}</span>
            </b>
          </div>
        </div>
        <p className="apl-p">Digest waits for the next summary. Normal notifies as usual. Urgent can break through Focus.</p>
        <div className="apl-pa">
          <button type="button" className="btn sm" onClick={() => toast('Test post sent to ' + a.to)}>
            Send test post
          </button>
          <button
            type="button"
            className={'btn sm ' + (a.on ? 'danger' : 'pri')}
            onClick={() => {
              update((d) => {
                const x = d.apps.find((y) => y.id === a.id)!;
                x.on = !x.on;
              });
              toast(a.n + (a.on ? ' turned off' : ' turned on'));
            }}
          >
            {a.on ? 'Turn off' : 'Turn on'}
          </button>
        </div>
      </Pane>
    ) : undefined;

  const decide = (id: string, approve: boolean) => {
    const r = s.reqs.find((x) => x.id === id)!;
    update((d) => {
      d.reqs = d.reqs.filter((x) => x.id !== id);
      if (approve) {
        d.apps.push({ id: r.id, n: r.n, d: 'Newly installed', to: 'Team notes', tier: 'Digest', c: r.c, by: 'Ahsan · today', acc: 'Post messages', on: true });
        d.app = r.id;
      }
    });
    if (approve) setUI({ paneOpen: true });
    toast(r.n + (approve ? ' approved and installed on Digest' : ' request declined'));
  };

  const [view, setView] = useState<'installed' | 'requests'>('installed');
  const [q, setQ] = useState('');
  // /apps#requests (from the AI agents screen's tabs) opens Requests
  useEffect(() => {
    if (location.hash === '#requests') setView('requests');
  }, []);
  const needle = q.trim().toLowerCase();
  const shownApps = apps.filter((x) => !needle || (x.n + ' ' + x.d + ' ' + x.to).toLowerCase().includes(needle));
  const shownReqs = reqs.filter((r) => !needle || (r.n + ' ' + r.by).toLowerCase().includes(needle));
  const installed = apps.filter((x) => x.on).length;

  return (
    <Shell active="apps" side={<AppsSide active="apps" />} pane={pane}>
      <MainHeader
        className="dkh"
        title={
          <span className="mtl">
            <Icon name="ap" />
            Apps
          </span>
        }
        sub={backendOn ? 'Connected apps' : `${installed} on · ${apps.length} installed`}
        right={
          <>
            <label className="dk-search hide-m">
              <Ic n="search" size={14} />
              <input type="search" placeholder="Search apps" aria-label="Search apps" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            {!backendOn && (
              <button type="button" className="btn sm" onClick={() => toast('Opening the app directory')}>
                Browse directory
              </button>
            )}
          </>
        }
      />
      <AppsTabs active={view} reqs={reqs.length} onPick={setView} />
      <AppsChips active="apps" />
      <div className="pg dk apl">
        <div className="dk-col">
          {view === 'installed' ? (
            backendOn ? (
              <LiveApps filter={needle} />
            ) : (
              <section className="gl" aria-labelledby="apl-installed">
                <h2 className="gl-lbl" id="apl-installed">
                  Installed <span className="gl-n">{apps.length}</span>
                </h2>
                {shownApps.length ? (
                  <ul className="gl-card">
                    {shownApps.map((x) => (
                      <li key={x.id} className={'gl-row ap-row' + (x.id === s.app && ui.paneOpen ? ' sel' : '') + (x.on ? '' : ' dim')}>
                        <button
                          type="button"
                          className="ap-main"
                          aria-pressed={x.id === s.app && ui.paneOpen}
                          onClick={() => {
                            update((d) => {
                              d.app = x.id;
                            });
                            setUI({ paneOpen: true });
                          }}
                        >
                          <span className="ap-logo" style={x.on ? { background: x.c } : undefined} aria-hidden="true">
                            {x.id}
                          </span>
                          <span className="gl-tx">
                            <b>{x.n}</b>
                            <small>{x.d}</small>
                          </span>
                          <span className="ap-meta hide-m">
                            {x.to} · <span className={'apl-tier ' + (x.on ? x.tier.toLowerCase() : 'off')}>{x.tier}</span>
                          </span>
                          <span className={'ap-st' + (x.on ? ' on' : '')}>{x.on ? 'On' : 'Off'}</span>
                          <Ic n="chevron" size={14} className="gl-chev" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="gl-empty">No installed apps match “{q.trim()}”.</p>
                )}
              </section>
            )
          ) : (
            <section className="gl" aria-labelledby="apl-reqs">
              <h2 className="gl-lbl" id="apl-reqs">
                Requests {reqs.length > 0 && <span className="gl-n">{reqs.length}</span>}
              </h2>
              {shownReqs.length ? (
                <ul className="gl-card">
                  {shownReqs.map((r) => (
                    <li key={r.id} className="gl-row ap-row req">
                      <span className="ap-logo" style={{ background: r.c }} aria-hidden="true">
                        {r.id}
                      </span>
                      <span className="gl-tx">
                        <b>{r.n}</b>
                        <small>Requested by {r.by}</small>
                      </span>
                      <span className="ap-acts">
                        <button type="button" className="btn sm ghost" onClick={() => decide(r.id, false)}>
                          Decline
                        </button>
                        <button type="button" className="btn sm pri" onClick={() => decide(r.id, true)}>
                          Approve
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="gl-empty">{needle && reqs.length ? 'No requests match “' + q.trim() + '”.' : 'No requests to review.'}</p>
              )}
            </section>
          )}
        </div>
      </div>
    </Shell>
  );
}

/** Installed · Requests · AI agents: the segmented tabs under the Apps and AI agents headers. */
function AppsTabs({ active, reqs, onPick }: { active: 'installed' | 'requests' | 'agents'; reqs?: number; onPick?: (v: 'installed' | 'requests') => void }) {
  const tab = (k: 'installed' | 'requests', label: ReactNode) =>
    onPick ? (
      <button type="button" aria-pressed={active === k} className={active === k ? 'on' : undefined} onClick={() => onPick(k)}>
        {label}
      </button>
    ) : (
      <Link href={ROUTES.apps + (k === 'requests' ? '#requests' : '')}>{label}</Link>
    );
  return (
    <div className="dk-bar">
      <nav className="dseg dtabs" aria-label="Apps">
        {tab('installed', 'Installed')}
        {tab(
          'requests',
          <>
            Requests{!!reqs && <span className="dseg-n">{reqs}</span>}
          </>,
        )}
        <Link href={ROUTES.agents} className={active === 'agents' ? 'on' : undefined} aria-current={active === 'agents' ? 'page' : undefined}>
          <Ic n="ai" size={13} /> AI agents
        </Link>
      </nav>
    </div>
  );
}


/** A starting point for teaching the Away assistant (replaces what is written, after asking). */
const TEMPLATE = (org: string) => ({
  instructions: [
    `You represent ${org || 'our agency'}. Reply like our account manager: friendly, confident and brief.`,
    'Our working hours are Monday to Friday, 09:00–18:00 (Pakistan time). Outside those hours, say we will reply on the next working day.',
    'For anything urgent (site down, payment problem), ask them to email support@yourcompany.com with URGENT in the subject.',
    'Never quote prices or agree to new work or deadlines; say the account manager will confirm.',
  ].join('\n'),
  knowledge: [
    'ABOUT US',
    '- Services: website design and development, SEO, paid ads, branding',
    '- Usual response time: within 4 working hours',
    '',
    'HOW WE WORK',
    '- Revisions: 2 rounds are included in every design phase',
    '- Feedback: post it in your project channel; we review it every working day',
    '- Invoices go out on the 1st of each month; payment terms are 14 days',
    '',
    'FAQ',
    'Q: Can you make a small change today?',
    'A: Small text or image changes are usually done within one working day.',
  ].join('\n'),
});

const MAX_INS = 4000;
const MAX_KN = 20000;

/** "3,400 / 4,000", shown only once more than 80% is used; amber above 90%. */
function Counter({ n, max, id }: { n: number; max: number; id: string }) {
  if (n <= max * 0.8) return null;
  return (
    <span id={id} className={'agl-count' + (n > max * 0.9 ? ' near' : '')}>
      {n.toLocaleString()} / {max.toLocaleString()}
    </span>
  );
}

/** Teach the Away assistant (how to reply, what it knows) and try it. Admins only (the database checks). */
function TeachPanel({ ws }: { ws: string }) {
  const { s, toast } = useSeek();
  const [ask, confirmDialog] = useConfirm();
  const [v, setV] = useState<{ instructions: string; knowledge: string } | null>(null);
  const [saved, setSaved] = useState<{ instructions: string; knowledge: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<{ q: string; text?: string; error?: string } | null>(null);
  useEffect(() => {
    void loadTraining(ws, 'away_assistant')
      .catch(() => ({ instructions: '', knowledge: '' }))
      .then((t) => {
        setV(t);
        setSaved(t);
      });
  }, [ws]);
  const dirty = !!v && !!saved && (v.instructions !== saved.instructions || v.knowledge !== saved.knowledge);
  const tryIt = async () => {
    if (!v || !q.trim() || asking) return;
    const question = q.trim();
    setAsking(true);
    setAnswer({ q: question });
    const r = await previewAssistant(ws, question, v.instructions, v.knowledge).catch(() => ({ error: 'In the demo the assistant can’t answer. It does in the live app.' }));
    setAsking(false);
    setAnswer({ q: question, ...r });
    setQ('');
  };
  const applyTemplate = async () => {
    if (!v) return;
    if ((v.instructions.trim() || v.knowledge.trim()) && !(await ask({ title: 'Use the template?', body: 'It replaces what is written now.', confirm: 'Replace' }))) return;
    setV(TEMPLATE(s.ws.name));
  };
  const save = async () => {
    if (!v) return;
    const next = { instructions: v.instructions.trim(), knowledge: v.knowledge.trim() };
    setBusy(true);
    const err = await saveTraining(ws, 'away_assistant', next.instructions, next.knowledge).catch(() => null);
    setBusy(false);
    toast(err ?? 'Saved. The assistant uses this from its next reply');
    if (!err) {
      setV(next);
      setSaved(next);
    }
  };
  if (!v)
    return (
      <Sect id="agl-teach" label="Teach">
        <p className="agl-p">Loading…</p>
      </Sect>
    );
  return (
    <>
      <Sect
        id="agl-teach"
        label="Teach"
        aside={
          <button type="button" className="agl-link" onClick={() => void applyTemplate()}>
            Start from a template
          </button>
        }
      >
        <div className="agl-fld">
          <div className="agl-flbl">
            <label htmlFor="agl-ins">How it should reply</label>
            <Counter n={v.instructions.length} max={MAX_INS} id="agl-ins-n" />
          </div>
          <textarea
            id="agl-ins"
            className="inp"
            rows={4}
            maxLength={MAX_INS}
            aria-describedby="agl-ins-n"
            placeholder={'Tone, working hours, what to say when something is urgent. e.g. Be friendly and brief. Our hours are Mon–Fri 9:00–18:00.'}
            value={v.instructions}
            onChange={(e) => setV({ ...v, instructions: e.target.value })}
          />
        </div>
        <div className="agl-fld">
          <div className="agl-flbl">
            <label htmlFor="agl-kn">What it knows</label>
            <Counter n={v.knowledge.length} max={MAX_KN} id="agl-kn-n" />
          </div>
          <textarea
            id="agl-kn"
            className="inp"
            rows={6}
            maxLength={MAX_KN}
            aria-describedby="agl-kn-n"
            placeholder={'Facts and FAQs. It only answers from these, e.g.\n- Revisions: 2 rounds are included\n- Invoices are sent on the 1st of each month'}
            value={v.knowledge}
            onChange={(e) => setV({ ...v, knowledge: e.target.value })}
          />
        </div>
        <div className="agl-save">
          <span className="agl-state" aria-live="polite">
            {busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
          {dirty && (
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => saved && setV(saved)}>
              Discard
            </button>
          )}
          <button type="button" className="btn sm pri" disabled={!dirty || busy} onClick={() => void save()}>
            Save
          </button>
        </div>
      </Sect>
      <Sect id="agl-try-l" label="Try it">
        <form
          className="agl-try"
          onSubmit={(e) => {
            e.preventDefault();
            void tryIt();
          }}
        >
          <input id="agl-q" className="inp" aria-labelledby="agl-try-l" aria-describedby="agl-try-h" placeholder="Ask what a client might ask…" value={q} maxLength={1000} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="btn pri" disabled={asking || !q.trim()}>
            Send
          </button>
        </form>
        <p className="agl-hint" id="agl-try-h">
          Uses the text above, even unsaved. Nothing is posted.
        </p>
        {answer && (
          <div className="agl-chat" aria-live="polite">
            <div className="agl-msg me">
              <div className="agl-bub">{answer.q}</div>
            </div>
            <div className="agl-msg bot">
              <Avatar k="AI" size={28} />
              {asking ? (
                <div className="agl-bub" aria-label="The assistant is writing">
                  <span className="agl-typing" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              ) : answer.error ? (
                <div className="agl-bub err">{answer.error}</div>
              ) : (
                <div className="agl-bub">
                  <RichText text={answer.text ?? ''} />
                </div>
              )}
            </div>
          </div>
        )}
      </Sect>
      {confirmDialog}
    </>
  );
}
