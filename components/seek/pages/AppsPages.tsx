'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { backendOn, currentAccount } from '@/lib/seek/backend';
import { AGENTS, agentLog, isAgentKey, levelName, LEVELS, loadAgents, loadTraining, previewAssistant, saveTraining, setAgent, setAiPaused, type AgentKey, type AgentState, type Level } from '@/lib/seek/liveAgents';
import { openConversation } from '@/lib/seek/liveExtras';
import { useConfirm } from '../Dialogs';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { MainHeader, Pane, Shell, Sidebar } from '../Shell';
import { Avatar, RichText, Switch } from '../ui';
import { Ic, type IconKey } from '../icons';
import { LiveApps } from '../LiveApps';

const ACTIVITY_ID = 'agent-activity';

/** Scrolls to an agent's card (and flashes it) or to the activity timeline. */
function scrollToId(id: string, smooth = true) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: id === ACTIVITY_ID ? 'start' : 'center' });
  if (id === ACTIVITY_ID) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

/** Apps and AI: the two pages, both agents with whether they're on (click to jump to one), and the activity. */
function AppsSide({ active, on, paused }: { active: 'apps' | 'agents'; on?: Partial<Record<AgentKey, boolean>>; paused?: boolean }) {
  const { setUI } = useSeek();
  const router = useRouter();
  const close = () => setUI({ sideOpen: false });
  const isOn = (k: AgentKey) => !paused && (on?.[k] ?? AGENTS.find((a) => a.key === k)!.on);
  const count = AGENTS.filter((a) => isOn(a.key)).length;
  const jump = (id: string) => {
    close();
    if (active !== 'agents') router.push(ROUTES.agents + '#' + id);
    else scrollToId(id);
  };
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
      <div className="sg lbl">Agents</div>
      {AGENTS.map((a) => (
        <button key={a.key} type="button" className="si apsi agsi" onClick={() => jump('agent-' + a.key)} title={a.does}>
          <span className={'agdot' + (isOn(a.key) ? ' on' : '')} aria-hidden="true" />
          <span className="x"><b>{a.name}</b></span>
          {isOn(a.key) && <span className="live">Live</span>}
        </button>
      ))}
      <div className="sg lbl">Activity</div>
      <button type="button" className="si apsi" onClick={() => jump(ACTIVITY_ID)}>
        <span className="h"><Ic n="recent" size={15} /></span>
        <span className="x"><b>Agent activity</b></span>
      </button>
    </Sidebar>
  );
}

/* ---------------------------------------------------------------- the agents page */

/** How each agent is shown: its glyph, colour, a plain sentence, and where people meet it. */
const META: Record<AgentKey, { icon: IconKey; tone: 'away' | 'sum'; blurb: string; facts: [IconKey, ReactNode][] }> = {
  away_assistant: {
    icon: 'moon',
    tone: 'away',
    blurb: 'Replies when nobody on the team is around, from what you teach it, or tells people when you’ll be back.',
    facts: [
      ['message', <>In channels you add it to, it answers while everyone is away, or when someone writes <b>@assistant</b>.</>],
      ['users', <>It can also answer clients, turned on per client in <b>Space settings → AI agents</b> (off by default). It never promises dates, prices or scope.</>],
    ],
  },
  summariser: {
    icon: 'summary',
    tone: 'sum',
    blurb: 'Turns a busy conversation into a short summary of what you missed.',
    facts: [
      ['summary', <>Press <b>Catch up</b> at the top of any channel, DM or client space, or type <b>/catchup</b> in a message box.</>],
      ['lock', <>Only you see your summary, and it only reads messages you can already see.</>],
    ],
  },
};

const SHORT: Record<Level, string> = { suggest: 'Suggest', ask: 'Ask first', act: 'Act' };

/** One entry in the activity timeline. */
type Item = { id: string | number; agent: string; at: Date; action: string; conv: string | null; sources: number };

const agentLabel = (k: string) => (isAgentKey(k) ? AGENTS.find((a) => a.key === k)!.name : k === 'all' ? 'All AI' : 'Earlier agent');
const agentTone = (k: string) => (k === 'away_assistant' ? 'away' : k === 'summariser' ? 'sum' : k === 'all' ? 'pause' : 'old');
const agentIcon = (k: string): IconKey => (isAgentKey(k) ? META[k].icon : k === 'all' ? 'pause' : 'bot');

function StatusPill({ state }: { state: 'on' | 'off' | 'paused' | 'loading' }) {
  return (
    <span className={'agx-pill ' + state}>
      <i aria-hidden="true" />
      {state === 'on' ? 'On' : state === 'off' ? 'Off' : state === 'paused' ? 'Paused' : 'Loading…'}
    </span>
  );
}

/** The permission level as a segmented control (a radio group: arrow keys move between levels). */
function LevelSeg({ agent, value, options, disabled, onPick }: { agent: AgentKey; value: Level; options: Level[]; disabled: boolean; onPick: (l: Level) => void }) {
  const id = 'agx-lv-' + agent;
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d || disabled) return;
    e.preventDefault();
    const i = Math.max(0, options.indexOf(value));
    const next = options[(i + d + options.length) % options.length];
    onPick(next);
    const btn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-l="${next}"]`);
    btn?.focus();
  };
  return (
    <div className="agx-level">
      <span className="agx-lbl" id={id}>
        Permission level
      </span>
      <div className="agx-seg" role="radiogroup" aria-labelledby={id} onKeyDown={keys}>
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
      <small>
        <b>{levelName(value)}.</b> {LEVELS.find((x) => x[0] === value)?.[2]}
      </small>
    </div>
  );
}

type CardProps = {
  agent: AgentKey;
  /** null while loading */
  state: AgentState | null;
  paused: boolean;
  /** may change the switch and level (admins) */
  canEdit: boolean;
  /** the small line at the bottom, e.g. what it runs on */
  note: string;
  onToggle: () => void;
  onLevel: (l: Level) => void;
  onActivity: () => void;
  children?: ReactNode;
};

function AgentCard({ agent, state, paused, canEdit, note, onToggle, onLevel, onActivity, children }: CardProps) {
  const a = AGENTS.find((x) => x.key === agent)!;
  const m = META[agent];
  const on = !!state?.enabled;
  const pill = !state ? 'loading' : paused ? 'paused' : on ? 'on' : 'off';
  const hid = 'agx-h-' + agent;
  return (
    <article id={'agent-' + agent} className={'agx-card ' + m.tone + (pill === 'on' || pill === 'loading' ? '' : ' dim')} aria-labelledby={hid}>
      <div className="agx-top">
        <span className="agx-ic" aria-hidden="true">
          <Ic n={m.icon} size={22} />
        </span>
        <div className="agx-id">
          <h3 id={hid}>{a.name}</h3>
          <div className="agx-meta">
            <StatusPill state={pill} />
            <span className="agx-scope">{a.client ? 'Can reply to clients' : 'Team only'}</span>
          </div>
        </div>
        <Switch
          on={on && !paused}
          disabled={paused || !canEdit || !state}
          label={(on ? 'Turn off ' : 'Turn on ') + a.name + (canEdit ? '' : ' (admins only)')}
          onClick={onToggle}
        />
      </div>
      <p className="agx-desc">{m.blurb}</p>
      <ul className="agx-facts">
        {m.facts.map(([i, t], k) => (
          <li key={k}>
            <Ic n={i} size={15} />
            <span>{t}</span>
          </li>
        ))}
      </ul>
      {state && (
        <LevelSeg
          agent={agent}
          value={state.level}
          options={LEVELS.map(([l]) => l).filter((l) => !(a.client && l === 'act'))}
          disabled={paused || !canEdit}
          onPick={onLevel}
        />
      )}
      {children}
      <div className="agx-foot">
        <span>
          <Ic n="ai" size={13} /> {note}
        </span>
        <button type="button" className="btn sm ghost" onClick={onActivity}>
          <Ic n="recent" size={14} /> Activity
        </button>
      </div>
    </article>
  );
}

/** The Away assistant's "Teach and test": opens inside its card. */
function TeachSection({ ws, canTeach }: { ws: string; canTeach: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={'agx-teach' + (open ? ' open' : '')}>
      <button type="button" className="agx-teachbtn" aria-expanded={open} aria-controls="agx-teach-body" onClick={() => setOpen(!open)}>
        <span className="agx-teachic" aria-hidden="true">
          <Ic n="edit" size={15} />
        </span>
        <span className="x">
          <b>Teach and test</b>
          <small>What it says, what it knows, and a safe place to try it</small>
        </span>
        <Ic n="caret" size={16} className="agx-caret" />
      </button>
      {open && (
        <div id="agx-teach-body" className="agx-teachbody">
          {canTeach ? <TeachPanel ws={ws} /> : <p className="agx-help agx-pad">Only workspace admins can teach the assistant. Ask an admin to add your team’s hours, FAQs and tone here.</p>}
        </div>
      )}
    </div>
  );
}

const fmtTime = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function dayLabel(d: Date) {
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(d)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}

/** Everything the agents did (and every change to them), newest first, grouped by day. */
function Activity({ items, filter, setFilter, onOpen }: { items: Item[] | null; filter: AgentKey | 'all'; setFilter: (f: AgentKey | 'all') => void; onOpen?: (conv: string) => void }) {
  const [all, setAll] = useState(false);
  const list = (items ?? []).filter((e) => filter === 'all' || e.agent === filter);
  const shown = all ? list : list.slice(0, 20);
  const groups: { day: string; items: Item[] }[] = [];
  for (const e of shown) {
    const day = dayLabel(e.at);
    const g = groups[groups.length - 1];
    if (g && g.day === day) g.items.push(e);
    else groups.push({ day, items: [e] });
  }
  const filters: [AgentKey | 'all', string][] = [['all', 'Everything'], ...AGENTS.map((a) => [a.key, a.name] as [AgentKey, string])];
  return (
    <section id={ACTIVITY_ID} className="agx-act" aria-labelledby="agx-act-h">
      <div className="agx-acthd">
        <div className="x">
          <h3 id="agx-act-h">Activity</h3>
          <p>Everything the agents do, and every change to them. Each one only sees what the person using it can see.</p>
        </div>
        <div className="agx-filter" role="group" aria-label="Show activity for">
          {filters.map(([k, n]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      {!items ? (
        <p className="agx-help agx-pad">Loading activity…</p>
      ) : !list.length ? (
        <div className="agx-empty">
          <span aria-hidden="true">
            <Ic n="recent" size={20} />
          </span>
          <b>Nothing yet</b>
          <p>{filter === 'all' ? 'When an agent replies, summarises or is changed, it shows up here with a link to the conversation.' : `Nothing from the ${agentLabel(filter)} yet.`}</p>
        </div>
      ) : (
        <>
          {groups.map((g) => (
            <div key={g.day}>
              <div className="agx-day">{g.day}</div>
              <ol className="agx-tl">
                {g.items.map((e) => (
                  <li key={e.id} className={'agx-ev ' + agentTone(e.agent)}>
                    <span className="agx-evic" aria-hidden="true">
                      <Ic n={agentIcon(e.agent)} size={15} />
                    </span>
                    <div className="agx-evx">
                      <div className="t">
                        <b>{agentLabel(e.agent)}</b>
                        <time dateTime={e.at.toISOString()}>{fmtTime(e.at)}</time>
                        {e.sources > 0 && <span>· {e.sources} source{e.sources === 1 ? '' : 's'}</span>}
                      </div>
                      <p>{e.action}</p>
                      {e.conv && onOpen && (
                        <button type="button" className="agx-open" onClick={() => onOpen(e.conv!)}>
                          Open conversation <Ic n="chevron" size={13} />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {list.length > shown.length && (
            <div className="agx-more">
              <button type="button" className="btn sm" onClick={() => setAll(true)}>
                Show {list.length - shown.length} more
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

type BoardProps = {
  /** settings have loaded */
  loaded: boolean;
  /** may change agents (workspace admins; the database checks too) */
  admin: boolean;
  paused: boolean;
  state: (k: AgentKey) => AgentState | null;
  note: (k: AgentKey) => string;
  onPause: () => void;
  onToggle: (k: AgentKey) => void;
  onLevel: (k: AgentKey, l: Level) => void;
  log: Item[] | null;
  onOpen?: (conv: string) => void;
  /** the workspace, for teaching the assistant ('demo' in the prototype) */
  ws: string;
};

/** The agents page body, shared by the live and demo pages. */
function AgentsBoard({ loaded, admin, paused, state, note, onPause, onToggle, onLevel, log, onOpen, ws }: BoardProps) {
  const [filter, setFilter] = useState<AgentKey | 'all'>('all');
  // arriving from the sidebar on another page (/agents#agent-…): show that agent or the activity
  useEffect(() => {
    if (!loaded) return;
    const id = location.hash.slice(1);
    if (id) scrollToId(id, false);
  }, [loaded]);
  const showActivity = (k: AgentKey) => {
    setFilter(k);
    scrollToId(ACTIVITY_ID);
  };
  return (
    <div className="pg agx">
      <section className="agx-head" aria-labelledby="agx-title">
        <div className="agx-hd">
          <h2 id="agx-title">AI agents</h2>
          <p>Two helpers that work alongside your team.</p>
        </div>
        <div className={'agx-pause' + (paused ? ' on' : '')} title={admin ? undefined : 'Only admins can pause AI'}>
          <span className="agx-pauseic" aria-hidden="true">
            <Ic n="pause" size={16} />
          </span>
          <span className="x">
            <b>{paused ? 'All AI paused' : 'Pause all AI'}</b>
            <small>{admin ? 'Stops both agents for everyone' : 'Admins only'}</small>
          </span>
          <Switch on={paused} disabled={!admin || !loaded} label="Pause all AI" onClick={onPause} />
        </div>
      </section>
      {paused && (
        <div className="agx-banner" role="status">
          <Ic n="pause" size={18} />
          <div>
            <b>All AI is paused for everyone.</b> <span>Both agents keep their settings and pick up again when an admin resumes them.</span>
          </div>
          {admin && (
            <button type="button" className="btn sm" onClick={onPause}>
              Resume
            </button>
          )}
        </div>
      )}
      <div className="agx-grid">
        {AGENTS.map((a) => (
          <AgentCard
            key={a.key}
            agent={a.key}
            state={loaded ? state(a.key) : null}
            paused={paused}
            canEdit={admin && loaded}
            note={note(a.key)}
            onToggle={() => onToggle(a.key)}
            onLevel={(l) => onLevel(a.key, l)}
            onActivity={() => showActivity(a.key)}
          >
            {a.key === 'away_assistant' && <TeachSection ws={ws} canTeach={admin} />}
          </AgentCard>
        ))}
      </div>
      <Activity items={log} filter={filter} setFilter={setFilter} onOpen={onOpen} />
      <RuleBoxes />
    </div>
  );
}

export function AgentsPage() {
  return backendOn ? <LiveAgentsPage /> : <DemoAgentsPage />;
}

const activityButton = (
  <button type="button" className="btn sm" onClick={() => scrollToId(ACTIVITY_ID)}>
    <Ic n="recent" size={15} /> Activity
  </button>
);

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

  return (
    <Shell active="agents" side={<AppsSide active="agents" on={onMap} paused={pa} />}>
      <MainHeader title="AI agents" sub="Each agent follows the same hard rules, keeps a log, and can be switched off." right={activityButton} />
      <AgentsBoard
        loaded={!!data}
        admin={admin}
        paused={pa}
        state={stateOf}
        note={() => 'Runs on Gemini (free tier, for testing)'}
        onPause={async () => {
          if (!ws) return;
          const err = await setAiPaused(ws, !pa);
          toast(err ?? (pa ? 'AI resumed' : 'All AI paused for everyone'));
          if (!err) await reload();
        }}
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

function RuleBoxes() {
  return (
    <div className="rulebox">
      <div className="card">
        <div className="ct">
          <b>Hard rules</b>
          <span className="tag">Always on</span>
        </div>
        <ul>
          <li>Never reads Team notes when talking to a client</li>
          <li>Never approves, prices or promises dates</li>
          <li>Always shows its sources</li>
          <li>Posts to clients only through What reaches clients</li>
        </ul>
      </div>
      <div className="card">
        <div className="ct">
          <b>Permission levels</b>
        </div>
        {LEVELS.map(([k, a, b]) => (
          <div key={k} className="lv">
            <b>{a}</b>
            <span>{b}</span>
          </div>
        ))}
      </div>
    </div>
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

  return (
    <Shell active="agents" side={<AppsSide active="agents" on={onMap} paused={pa} />}>
      <MainHeader title="AI agents" sub="Each agent follows the same hard rules, keeps a log, and can be switched off." right={activityButton} />
      <AgentsBoard
        loaded
        admin
        paused={pa}
        state={stateOf}
        note={(k) => find(k)?.st || 'Sample data'}
        onPause={() => {
          update((d) => {
            d.pauseAll = !d.pauseAll;
          });
          toast(pa ? 'AI resumed' : 'All AI paused');
        }}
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
        title={a.n}
        sub={'Installed by ' + a.by}
        icon={
          <span className="lg" style={{ background: a.c, width: 34, height: 34, borderRadius: 9, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 13, color: '#fff', flex: 'none' }}>
            {a.id}
          </span>
        }
        onClose={() => setUI({ paneOpen: false })}
      >
        <div className="kv">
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
            <b className={a.on ? 'oktxt' : undefined} style={a.on ? undefined : { color: 'var(--sb)' }}>{a.on ? '● On' : 'Off'}</b>
          </div>
        </div>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--mu)' }}>Digest waits for the next summary. Normal notifies as usual. Urgent can break through Focus.</p>
        <button type="button" className="btn" onClick={() => toast('Test post sent to ' + a.to)}>
          Send test post
        </button>
        <button
          type="button"
          className={'btn ' + (a.on ? 'danger' : 'pri')}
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

  return (
    <Shell active="apps" side={<AppsSide active="apps" />} pane={pane}>
      <MainHeader
        title="All apps"
        sub="Every connected tool, where it posts and on which tier. Apps never post to clients."
        right={
          backendOn ? undefined : (
            <button type="button" className="btn sm pri" onClick={() => toast('Opening the app directory')}>
              Browse directory
            </button>
          )
        }
      />
      <div className="pg">
        {backendOn && <LiveApps />}
        {!backendOn && <div className="stats">
          <div className="stat">
            <b>{s.apps.filter((x) => x.on).length}</b>
            <span>apps installed</span>
          </div>
          <div className="stat">
            <b>{s.apps.filter((x) => x.on && x.tier === 'Digest').length}</b>
            <span>post quietly on Digest</span>
          </div>
          <div className="stat ok">
            <b>0</b>
            <span>post to clients</span>
          </div>
          <div className="stat">
            <b>{s.reqs.length}</b>
            <span>requests to review</span>
          </div>
        </div>}
        {!backendOn && <div className="al">
          {apps.map((x) => (
            <button
              key={x.id}
              type="button"
              className={'ar' + (x.id === s.app ? ' on' : '') + (x.on ? '' : ' off')}
              aria-pressed={x.id === s.app}
              onClick={() => {
                update((d) => {
                  d.app = x.id;
                });
                setUI({ paneOpen: true });
              }}
            >
              <span className="lg" style={{ background: x.on ? x.c : '#c7bcc7' }}>
                {x.id}
              </span>
              <span className="x">
                <b>{x.n}</b>
                <small>{x.d}</small>
              </span>
              <span className="w">Posts to {x.to}</span>
              <span className={'tag' + (x.tier === 'Urgent' ? ' red' : x.tier === 'Normal' ? ' v' : '')}>{x.on ? x.tier : 'Off'}</span>
            </button>
          ))}
        </div>}
        <div className="banner v" style={{ margin: 0 }}>
          <Ic n="shield" size={14} />{' '}
          <span>
            Apps can't be given access to client spaces. Anything automatic that reaches a client is listed in <b>What reaches clients</b>.
          </span>
        </div>
        <div>
          <div className="lbl" style={{ marginBottom: 8 }}>
            Requests
          </div>
          <div className="al">
            {reqs.length ? (
              reqs.map((r) => (
                <div key={r.id} className="ar">
                  <span className="lg" style={{ background: r.c }}>
                    {r.id}
                  </span>
                  <span className="x">
                    <b>{r.n}</b>
                    <small>requested by {r.by}</small>
                  </span>
                  <button type="button" className="btn sm" onClick={() => decide(r.id, false)}>
                    Decline
                  </button>
                  <button type="button" className="btn sm pri" onClick={() => decide(r.id, true)}>
                    Approve
                  </button>
                </div>
              ))
            ) : (
              <div className="empty" style={{ padding: 16 }}>
                No requests to review.
              </div>
            )}
          </div>
        </div>
      </div>
    </Shell>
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

/** "1,234 / 4,000", amber near the limit. */
function Counter({ n, max, id }: { n: number; max: number; id: string }) {
  return (
    <span id={id} className={'agx-count' + (n > max * 0.9 ? ' near' : '')}>
      {n.toLocaleString()} / {max.toLocaleString()}
    </span>
  );
}

/** Teach the assistant (how to reply, what it knows) and try it, inside its card. Admins only (the database checks). */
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
  const useTemplate = async () => {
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
  if (!v) return <p className="agx-help agx-pad">Loading what it knows…</p>;
  return (
    <>
      <div className="agx-tptop">
        <p>It also knows who is in the channel, their working hours and when they were last active, so it can say when you’ll be back.</p>
        <button type="button" className="btn sm" onClick={() => void useTemplate()}>
          <Ic n="compose" size={14} /> Start from a template
        </button>
      </div>
      <div className="fld">
        <div className="agx-flbl">
          <label htmlFor="agx-ins">How it should reply</label>
          <Counter n={v.instructions.length} max={MAX_INS} id="agx-ins-n" />
        </div>
        <p id="agx-ins-help" className="agx-help">
          Tone, your working hours, and what to say when something is urgent.
        </p>
        <textarea
          id="agx-ins"
          className="inp"
          rows={4}
          maxLength={MAX_INS}
          aria-describedby="agx-ins-help agx-ins-n"
          placeholder={'e.g. Be friendly and brief. Our hours are Mon–Fri 9:00–18:00 (Lahore). For urgent issues tell people to email support@yourcompany.com.'}
          value={v.instructions}
          onChange={(e) => setV({ ...v, instructions: e.target.value })}
        />
      </div>
      <div className="fld">
        <div className="agx-flbl">
          <label htmlFor="agx-kn">What it knows</label>
          <Counter n={v.knowledge.length} max={MAX_KN} id="agx-kn-n" />
        </div>
        <p id="agx-kn-help" className="agx-help">
          Facts and FAQs. It only answers from this; for anything else it says the team will get back to them.
        </p>
        <textarea
          id="agx-kn"
          className="inp"
          rows={8}
          maxLength={MAX_KN}
          aria-describedby="agx-kn-help agx-kn-n"
          placeholder={'Facts and answers it can give, e.g.\n- Homepage launch: Friday 11:00\n- Revisions: 2 rounds are included\n- Invoices are sent on the 1st of each month'}
          value={v.knowledge}
          onChange={(e) => setV({ ...v, knowledge: e.target.value })}
        />
      </div>
      <div className="agx-tpact">
        <span className="agx-saved" aria-live="polite">
          {dirty ? 'Unsaved changes' : 'Saved'}
        </span>
        <button type="button" className="btn sm" disabled={!dirty || busy} onClick={() => saved && setV(saved)}>
          Discard
        </button>
        <button type="button" className="btn sm pri" disabled={!dirty || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      <div className="agx-try">
        <div className="hd">
          <b>Try it</b>
          <small>Ask what a client or teammate might ask. It uses what’s written above, even before you save. Nothing is posted.</small>
        </div>
        <form
          className="agx-tryrow"
          onSubmit={(e) => {
            e.preventDefault();
            void tryIt();
          }}
        >
          <label htmlFor="agx-q" className="sr-only">
            Question for the assistant
          </label>
          <input id="agx-q" className="inp" placeholder="e.g. How many revisions do we get?" value={q} maxLength={1000} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="btn pri" disabled={asking || !q.trim()}>
            {asking ? 'Thinking…' : 'Ask'}
          </button>
        </form>
        {answer && (
          <div className="agx-chat" aria-live="polite">
            <div className="agx-msg me">
              <div className="agx-bub">{answer.q}</div>
            </div>
            <div className="agx-msg bot">
              <Avatar k="AI" size={26} />
              {asking ? (
                <div className="agx-bub" aria-label="The assistant is writing">
                  <span className="agx-typing" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              ) : answer.error ? (
                <div className="agx-bub err">{answer.error}</div>
              ) : (
                <div className="agx-bub">
                  <RichText text={answer.text ?? ''} />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {confirmDialog}
    </>
  );
}
