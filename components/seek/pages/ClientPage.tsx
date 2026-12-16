'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { backendOn } from '@/lib/seek/backend';
import { LiveClientsPage } from './LiveClientPages';
import { PEOPLE, SHOW_APPROVALS, SLOT_LABELS, SLOTS, type ClientTab, type PersonKey } from '@/lib/seek/data';
import { now } from '@/lib/seek/format';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { Modal } from '../Dialogs';
import { Composer, Feed, type FeedRef } from '../Messages';
import { MainHeader, Pane, Shell, Sidebar } from '../Shell';
import { Avatar, ComingSoon, Switch } from '../ui';
import { FEATURES, SOON_TOAST } from '@/lib/seek/features';
import { Ic } from '../icons';
import { SpaceHint, SpaceTabs } from '../SpaceChat';

const TABS: ClientTab[] = (['Client chat', 'Team notes', 'Status', 'Approvals', 'People'] as ClientTab[]).filter((t) => SHOW_APPROVALS || t !== 'Approvals');
const CLIENT_PEOPLE: PersonKey[] = ['CH', 'PR', 'AH', 'MO'];

export function ClientPage({ scheduling }: { scheduling?: boolean }) {
  // with a backend, client spaces are real (LiveClientPages); the demo below stays exactly like the prototype
  return backendOn ? <LiveClientsPage scheduling={scheduling} /> : <DemoClientPage scheduling={scheduling} />;
}

function DemoClientPage({ scheduling }: { scheduling?: boolean }) {
  const { s, ui, update, setUI, toast, nextId } = useSeek();
  const router = useRouter();
  const sp = s.spaces.find((x) => x.id === s.cs) || s.spaces[0];
  const isHB = sp.id === 'HB';
  const tab = s.cTab;
  const team = tab === 'Team notes';
  const chatTab = tab === 'Client chat' || team ? tab : 'Client chat';
  const feed: FeedRef = { get: (d) => d.cmsgs[chatTab], where: 'HB', clientVisible: !team };

  const setTab = (t: ClientTab) =>
    update((d) => {
      d.cTab = t;
    });

  const approve = () => {
    update((d) => {
      d.approval = 'done';
      d.decs.unshift({ id: nextId(), t: 'Hero B approved (desktop v4 + mobile v1)', by: 'Formal approval by Chris', where: 'HB', time: 'Just now', type: 'appr', client: true, a: 'Source message' });
    });
    toast('Chris approved · logged as a decision');
  };
  const nudge = () => toast('Nudge sent to Chris by email and in his space');

  const send = (text: string) => {
    const id = nextId();
    update((d) => {
      d.cmsgs[chatTab].push({ kind: 'msg', id, who: 'AH', time: now(), text, flash: true });
      if (!team) d.replied = true;
    });
    if (!team)
      toast('Sent to Chris and Priya', () =>
        update((d) => {
          d.cmsgs['Client chat'] = d.cmsgs['Client chat'].filter((x) => x.id !== id);
          d.replied = false;
        }),
      );
  };

  const side = (
    <Sidebar
      title="Clients"
      sub="one space per client"
      action={
        <Link className="btn sm" href={ROUTES.invite} title="New client space">
          <Ic n="plus" size={14} /> New
        </Link>
      }
    >
      <div className="sg lbl">Client spaces</div>
      {s.spaces.map((x) => (
        <button
          key={x.id}
          type="button"
          className={'si csi' + (x.id === sp.id ? ' on' : '')}
          aria-current={x.id === sp.id ? 'page' : undefined}
          // the wait lives in the tooltip; only a past-target wait shows (a small amber dot)
          title={x.name + '\n' + (x.id === 'HB' && s.replied ? 'Replied' : x.wait === 'onboarding' ? 'Onboarding' : 'Waiting for a reply · ' + x.wait + (x.id === 'HB' ? ' (past the reply target)' : ''))}
          onClick={() => {
            update((d) => {
              d.cs = x.id;
            });
            setUI({ sideOpen: false });
          }}
        >
          <span className="av" style={{ width: 28, height: 28, borderRadius: 8, background: x.color, fontSize: 11 }}>
            {x.id}
          </span>
          <span className="x">
            <b>{x.name}</b>
            <small>{x.desc}</small>
          </span>
          {x.id === 'HB' && !s.replied && (
            <span className="csi-wait">
              <span className="sr-only">{', waiting ' + x.wait + ', past the reply target'}</span>
            </span>
          )}
        </button>
      ))}
      <div className="sg lbl">Overview</div>
      <button type="button" className="si" onClick={() => toast('All clients: ' + s.spaces.length + ' active')}>
        All clients
      </button>
    </Sidebar>
  );

  const tabs = (
    <SpaceTabs
      tabs={TABS}
      tab={tab}
      setTab={setTab}
      badge={(t) => (t === 'Team notes' ? <span className="badge">2</span> : t === 'Approvals' && s.approval !== 'done' ? <span className="badge gold">1</span> : null)}
    />
  );

  let body: React.ReactNode;
  if (!isHB) {
    body = (
      <div className="empty">
        <b style={{ display: 'block', fontSize: 17, color: 'var(--ink)' }}>{sp.name}</b>
        {sp.desc} · Client chat is quiet.
        <br />
        <br />
        <button
          type="button"
          className="btn"
          onClick={() =>
            update((d) => {
              d.cs = 'HB';
            })
          }
        >
          Open Hollow & Bright
        </button>
      </div>
    );
  } else if (tab === 'Client chat' || team) {
    body = (
      <>
        <Feed
          key={tab}
          feed={feed}
          banner={
            team ? (
              <SpaceHint id="demo-HB:team" tone="v" icon="lock">
                <b>Private to your team.</b> Chris and Priya never see Team notes.
              </SpaceHint>
            ) : (
              <SpaceHint id="demo-HB:client" tone="gold" icon="eye">
                <b>Chris and Priya</b> see everything here. For internal talk, use{' '}
                <button type="button" className="linkbtn" onClick={() => setTab('Team notes')}>
                  Team notes
                </button>
                .
              </SpaceHint>
            )
          }
          footer={
            s.meeting && !team ? (
              <div className="dec" style={{ boxShadow: 'inset 4px 0 0 var(--v)' }}>
                <div className="k">
                  <span>Meeting</span>
                  <span className="tag v">{s.meeting.tool}</span>
                </div>
                <b>
                  {s.meeting.title} · {s.meeting.when}
                </b>
                <small>Invite sent to Chris and Priya with a calendar file</small>
              </div>
            ) : null
          }
        />
        {team ? (
          <Composer key="team" placeholder="Note for the team…" note="Team notes · only your team" people={['AH', 'SY', 'MO']} onSend={send} />
        ) : (
          <Composer
            key="client"
            placeholder="Message Hollow & Bright…"
            button="Send to client"
            gold
            note={
              <>
                Visible to <b>Chris and Priya</b>
              </>
            }
            people={CLIENT_PEOPLE}
            onSend={send}
          />
        )}
      </>
    );
  } else if (tab === 'Approvals') {
    body = (
      <div className="pg">
        <div className="card">
          <div className="ct">
            <b>Hero B · desktop v4 + mobile v1</b>
            <span className={'tag ' + (s.approval === 'done' ? 'ok' : 'gold')}>{s.approval === 'done' ? 'Approved' : s.approval === 'req' ? 'Requested' : 'Open'}</span>
          </div>
          <small style={{ color: 'var(--sb)' }}>Approver: Chris · due Thursday</small>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {s.approval === 'done' ? (
              <span className="tag ok"><Ic n="check" size={12} /> Approved by Chris · logged as decision</span>
            ) : (
              <>
                <button type="button" className="btn sm" onClick={nudge}>
                  Nudge Chris
                </button>
                <button type="button" className="btn sm gold" onClick={approve}>
                  Simulate: Chris approves
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  } else if (tab === 'Status') {
    body = (
      <div className="pg">
        <div className="stats">
          {[
            ['62%', 'complete'],
            ['Wed', 'launch'],
            [s.approval === 'done' ? '0' : '1', 'open approval'],
            [s.replied ? '0h' : '26h', 'longest wait'],
          ].map(([a, b]) => (
            <div key={b} className="stat">
              <b>{a}</b>
              <span>{b}</span>
            </div>
          ))}
        </div>
      </div>
    );
  } else {
    body = (
      <div className="pg">
        <div className="ppl">
          {CLIENT_PEOPLE.map((k) => (
            <div key={k}>
              <Avatar k={k} size={34} />
              <span>
                <b>{PEOPLE[k].name}</b>
                <small>{k === 'CH' || k === 'PR' ? PEOPLE[k].role : 'team'}</small>
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const pane =
    isHB && ui.paneOpen ? (
      <Pane title="In this client space" className="sp-pane cs-pane" onClose={() => setUI({ paneOpen: false })}>
        <section className="cs-sec" aria-labelledby="cs-people">
          <h4 className="cs-lbl" id="cs-people">
            People <span className="cs-n">{CLIENT_PEOPLE.length}</span>
          </h4>
          <div className="ppl cs-ppl">
            {CLIENT_PEOPLE.map((k) => (
              <div key={k}>
                <Avatar k={k} size={28} />
                <span>
                  <b>
                    {PEOPLE[k].name}
                    {(k === 'CH' || k === 'PR') && <span className="cs-role"> Client</span>}
                  </b>
                  <small>{k === 'CH' ? 'approver' : k === 'PR' ? 'copy' : k === 'AH' ? 'team · lead' : 'team'}</small>
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className="cs-sec" aria-labelledby="cs-reply">
          <h4 className="cs-lbl" id="cs-reply">
            Reply target
          </h4>
          <div className={'cs-reply ' + (s.replied ? 'ok' : 'late')} role="status">
            <span className="cs-dot" aria-hidden="true" />
            <div>
              <b>
                1 working day<span className="cs-st">{s.replied ? ' · replied' : ' · overdue'}</span>
              </b>
              <small>{s.replied ? 'Timer stopped when the team replied.' : 'Chris has waited 26h. The timer stops when anyone on the team replies.'}</small>
            </div>
          </div>
        </section>
        {SHOW_APPROVALS && (
        <section className="cs-sec" aria-labelledby="cs-open">
          <h4 className="cs-lbl" id="cs-open">
            Open approval
          </h4>
          <div className="cs-card">
            <span className="cs-card-t">
              <b>Hero B · desktop v4 + mobile v1</b>
              <span className={'cs-n' + (s.approval === 'done' ? ' ok' : '')}>{s.approval === 'done' ? 'Approved' : 'Due Thu'}</span>
            </span>
            <small>Chris · due Thursday</small>
            {s.approval !== 'done' && (
              <button type="button" className="btn sm cs-ghost" onClick={nudge}>
                Nudge Chris
              </button>
            )}
          </div>
        </section>
        )}
        <Link className="btn pri cs-cta" href={ROUTES.meetings + '?schedule=1'}>
          <Ic n="calendar" /> Schedule a call
        </Link>
      </Pane>
    ) : undefined;

  return (
    <Shell active={scheduling ? 'meetings' : 'clients'} side={side} pane={pane}>
      <MainHeader
        title={sp.name}
        sub={`Client space · ${sp.desc.toLowerCase()}`}
        right={
          <>
            <span className="stack hide-m">
              <Avatar k="CH" size={26} />
              <Avatar k="PR" size={26} />
            </span>
            <Link className="btn sm" href={ROUTES.meetings + '?schedule=1'}>
              <Ic n="calendar" /> <span className="hide-m">Schedule</span>
            </Link>
            <button
              type="button"
              className={'btn sm' + (ui.paneOpen ? ' on' : '')}
              onClick={() => setUI((u) => ({ paneOpen: !u.paneOpen }))}
              aria-label="Space details"
              aria-pressed={ui.paneOpen}
              title={ui.paneOpen ? 'Hide space details' : 'Show space details'}
            >
              <Ic n="panel" />
            </button>
          </>
        }
        below={isHB ? tabs : undefined}
      />
      {body}
      {scheduling && <ScheduleDialog onClose={() => router.push(ROUTES.clients)} />}
    </Shell>
  );
}

/** The demo's scheduling dialog (also opened from the Meetings page). */
export function ScheduleDialog({ onClose }: { onClose: () => void }) {
  const { s, update, toast } = useSeek();
  const x = s.sched;
  const [title, setTitle] = useState(x.title);
  const [agenda, setAgenda] = useState(x.agenda);
  const set = (fn: (y: typeof x) => void) =>
    update((d) => {
      fn(d.sched);
    });

  const schedule = () => {
    const t = title.trim() || 'Meeting';
    update((d) => {
      d.sched.title = t;
      d.sched.agenda = agenda;
      d.meeting = { title: t, when: SLOT_LABELS[d.sched.slot], tool: d.sched.tool };
      d.cTab = 'Client chat';
      d.cs = 'HB';
    });
    toast('Meeting scheduled · invite sent to Chris and Priya');
    onClose();
  };

  return (
    <Modal
      title="Schedule a meeting with Hollow & Bright"
      icon={
        <span className="av" style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--gold)', fontSize: 13 }}>
          HB
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn pri" onClick={schedule}>
            Schedule and invite
          </button>
        </>
      }
    >
      <div className="mb">
        <div className="fld">
          <label htmlFor="stt">Title</label>
          <input className="inp" id="stt" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="fld">
          <label>Who</label>
          <div className="tagin">
            <span style={{ background: 'var(--golds)', color: 'var(--gold)' }}>Chris (client)</span>
            <span style={{ background: 'var(--golds)', color: 'var(--gold)' }}>Priya (client)</span>
            <span>Momina</span>
            <input placeholder="Add people" aria-label="Add people" />
          </div>
        </div>
        <div className="fld">
          <label>Suggested times · inside everyone's working hours</label>
          <div className="slots" role="radiogroup" aria-label="Suggested times">
            {SLOTS.map((sl, i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={x.slot === i}
                className={'slot' + (x.slot === i ? ' on' : '')}
                onClick={() =>
                  set((y) => {
                    y.slot = i;
                  })
                }
              >
                <small>{sl[0]}</small>
                <b>{sl[1]}</b>
                <span>{sl[2]}</span>
              </button>
            ))}
          </div>
          <em>
            <button type="button" className="linkbtn" onClick={() => toast('Opens a calendar picker')}>
              Or pick another time
            </button>{' '}
            · 30 minutes
          </em>
        </div>
        <div className="fld">
          <label>Video</label>
          <div className="chips">
            {['Google Meet', 'Zoom', 'Seek video', 'In person'].map((t) =>
              t === 'Zoom' && !FEATURES.zoom ? (
                <button key={t} type="button" aria-disabled="true" title="Coming soon" className="chip is-soon" onClick={() => toast(SOON_TOAST.zoom)}>
                  {t}
                  <ComingSoon />
                </button>
              ) : (
                <button
                  key={t}
                  type="button"
                  aria-pressed={x.tool === t}
                  className={'chip' + (x.tool === t ? ' on' : '')}
                  onClick={() =>
                    set((y) => {
                      y.tool = t;
                    })
                  }
                >
                  {t}
                </button>
              ),
            )}
          </div>
        </div>
        <div className="fld">
          <label htmlFor="sag">Agenda</label>
          <textarea className="inp" id="sag" rows={2} value={agenda} onChange={(e) => setAgenda(e.target.value)} />
        </div>
        <div className="trow">
          <div>
            <b>Send the invite to the client's space and email</b>
            <small>Includes a calendar file.</small>
          </div>
          <Switch
            on={x.send}
            label="Send the invite"
            onClick={() =>
              set((y) => {
                y.send = !y.send;
              })
            }
          />
        </div>
        <div className="trow">
          <div>
            <b>Record and take AI notes</b>
            <small>Chris and Priya are told when recording starts. Notes go to Team notes first; you choose what to share.</small>
          </div>
          <Switch
            on={x.rec}
            label="Record and take AI notes"
            onClick={() =>
              set((y) => {
                y.rec = !y.rec;
              })
            }
          />
        </div>
      </div>
    </Modal>
  );
}
