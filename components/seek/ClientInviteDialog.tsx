'use client';

import { useEffect, useState } from 'react';
import { createClientSpace, currentAccount, sb } from '@/lib/seek/backend';
import { channelHandle } from '@/lib/seek/connect';
import { PEOPLE } from '@/lib/seek/data';
import { learnProfiles } from '@/lib/seek/live';
import { useSeek } from '@/lib/seek/store';
import { ConnectInvite } from './ConnectInvite';
import { Modal } from './Dialogs';
import { Ic } from './icons';

/**
 * New client (backend mode), the pop-up from Clients → ＋ New, like Slack's "Create a channel" followed by Slack
 * Connect's "Add people": first the client's company and an optional project (the channel name, previewed as
 * "#hollow-bright-website") and who on your team works on it; Next creates the client space (its shared channel),
 * then the same dialog flow carries on to inviting people from the client by email (or Skip for now).
 */

const codeOf = (name: string) =>
  name
    .split(/[\s&]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 2)
    .toUpperCase() || 'C';

export function ClientInviteDialog({
  onClose,
  onCreated,
  onManage,
}: {
  onClose: () => void;
  onCreated: (spaceId: string) => void;
  /** "Manage invitations" after sending: open the new space's People tab */
  onManage?: (spaceId: string) => void;
}) {
  const { s, toast } = useSeek();
  const [client, setClient] = useState('');
  const [project, setProject] = useState('');
  const [org, setOrg] = useState<string | null>(null);
  const [teammates, setTeammates] = useState<string[]>([]);
  const [team, setTeam] = useState<string[]>([]);
  const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState<string[]>([]);

  // your workspace and its team, to pick who works on this client
  useEffect(() => {
    void (async () => {
      const acc = await currentAccount();
      if (!acc?.workspace) return;
      setOrg(acc.workspace.id);
      // the channels this workspace already has, so a second one can't take the same name
      void sb()
        .from('client_spaces')
        .select('name, project')
        .eq('workspace_id', acc.workspace.id)
        .neq('status', 'closed')
        .then(({ data: sp }) => setTaken(((sp ?? []) as { name: string | null; project: string | null }[]).map((r) => channelHandle(r.name ?? '', r.project ?? ''))));
      const { data } = await sb().from('workspace_members').select('user_id, role').eq('workspace_id', acc.workspace.id);
      const ids = ((data ?? []) as { user_id: string; role: string }[]).filter((m) => m.role !== 'guest' && m.user_id !== acc.id).map((m) => m.user_id);
      await learnProfiles(ids, acc.id);
      setTeammates(ids);
    })();
  }, []);

  const name = client.trim();
  const proj = project.trim();
  const handle = channelHandle(name, proj);
  // two client channels with one name can't be told apart in the list or in search
  const dupe = !!name && taken.includes(handle);

  /** Creates the client space (the shared channel) once, then moves on to adding people. */
  const create = async () => {
    if (busy) return;
    setTried(true);
    if (!name) {
      document.getElementById('ci-c')?.focus();
      return;
    }
    if (dupe) {
      document.getElementById('ci-p')?.focus();
      return;
    }
    if (!org) return;
    setBusy(true);
    const { error, id } = await createClientSpace({
      orgId: org,
      name,
      project: proj,
      code: codeOf(name),
      color: '#8a5300',
      replyTarget: '1 working day',
      tone: '',
      neverMention: [],
      // nobody from the client yet: they're invited by email in the next step (Slack Connect invitations)
      people: [],
      team,
      steps: [],
      welcome: '',
    });
    setBusy(false);
    if (error || !id) {
      toast(error || 'Couldn’t create the channel. Try again');
      return;
    }
    setMade(id);
  };

  // step 2: the channel exists; add people to it (closing at any point opens the new space)
  if (made)
    return (
      <ConnectInvite
        spaceId={made}
        handle={handle}
        agency={s.ws.name || 'your agency'}
        agencyLogo={s.ws.logo}
        onClose={() => onCreated(made)}
        onSkip={() => onCreated(made)}
        onManage={onManage ? () => onManage(made) : undefined}
      />
    );

  return (
    <Modal
      title="Create a channel"
      icon={
        <span className="cx-mk" aria-hidden="true">
          <Ic n="hash" size={16} />
        </span>
      }
      onClose={onClose}
      width={520}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn pri" disabled={busy || !org || dupe} onClick={() => void create()}>
            {busy ? 'Creating…' : 'Next'}
          </button>
        </>
      }
    >
      <form
        className="mb"
        onSubmit={(ev) => {
          ev.preventDefault();
          void create();
        }}
      >
        <p style={{ margin: 0, color: 'var(--mu)', fontSize: 15 }}>Each client gets a shared channel: everyone from {s.ws.name || 'your team'} you pick, plus the people you invite from the client.</p>
        <div className="fld">
          <label htmlFor="ci-c">Client</label>
          <input
            className="inp"
            id="ci-c"
            placeholder="The client’s company, e.g. Hollow & Bright"
            maxLength={80}
            required
            aria-required="true"
            aria-invalid={tried && !name ? true : undefined}
            aria-describedby="ci-c-h"
            value={client}
            autoFocus
            onChange={(ev) => setClient(ev.target.value)}
          />
          {tried && !name && (
            <em id="ci-c-h" style={{ color: 'var(--red)' }}>
              Enter the client’s company.
            </em>
          )}
        </div>
        <div className="fld">
          <label htmlFor="ci-p">
            Channel name <span style={{ color: 'var(--sb)', fontWeight: 400 }}>(optional)</span>
          </label>
          <input className="inp" id="ci-p" placeholder="The project, e.g. Website" maxLength={60} aria-describedby="ci-p-h" value={project} onChange={(ev) => setProject(ev.target.value)} />
          <em id="ci-p-h" className="cx-handle">
            <Ic n="hash" size={13} />
            <span aria-live="polite">{name || proj ? handle : 'client-project'}</span>
          </em>
          {dupe && (
            <em role="alert" style={{ color: 'var(--red)' }}>
              There’s already a #{handle} channel. Add a project name so the two are easy to tell apart.
            </em>
          )}
        </div>
        <div className="fld">
          <label>
            Your team on this client <span style={{ color: 'var(--sb)', fontWeight: 400 }}>(you’re included)</span>
          </label>
          {teammates.length ? (
            <div className="chips">
              {teammates.map((id) => {
                const on = team.includes(id);
                return (
                  <button key={id} type="button" className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setTeam((t) => (on ? t.filter((x) => x !== id) : [...t, id]))}>
                    {on ? <Ic n="check" size={14} /> : null}
                    {PEOPLE[id]?.name ?? 'Teammate'}
                  </button>
                );
              })}
            </div>
          ) : (
            <em>Just you for now. Once teammates join {s.ws.name || 'your workspace'}, add them to this client from its Space settings (the gear at the top of the space).</em>
          )}
        </div>
        {/* Enter in a field creates the channel */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
