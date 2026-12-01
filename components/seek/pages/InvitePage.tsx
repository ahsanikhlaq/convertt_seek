'use client';

import Link from 'next/link';
import { useState } from 'react';
import { channelHandle, type SendResult } from '@/lib/seek/connect';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { backendOn } from '@/lib/seek/backend';
import { AddPeopleIc, ConnectInvite } from '../ConnectInvite';
import { LiveClientsPage } from './LiveClientPages';
import { Ic } from '../icons';
import { OrgMark } from '../ui';

export function InvitePage() {
  // with a backend: the Clients screen with the invite pop-up open; the demo walks through Add people on a demo channel
  return backendOn ? <LiveClientsPage inviting /> : <DemoInvitePage />;
}

const DEMO_CLIENT = { name: 'Hollow & Bright', project: 'Website' };

/**
 * Demo mode (no Supabase): the agency side of Slack Connect–style invitations on a demo channel, so every step can be
 * clicked through locally (sending is simulated in lib/seek/connect.ts). The client's side of the same invitation is
 * the demo link /connect?t=demo.
 */
function DemoInvitePage() {
  const { s } = useSeek();
  const agency = s.ws.name || 'Convertt';
  const handle = channelHandle(DEMO_CLIENT.name, DEMO_CLIENT.project); // hollow-bright-website
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<SendResult[]>([]);

  return (
    <main className="inv cx-demo">
      <div className="hd">
        <Link className="btn sm" href={ROUTES.clients}>
          <Ic n="back" size={14} /> Clients
        </Link>
        <h1>Add people to a channel</h1>
      </div>
      <div className="card cx-demo-card">
        <div className="cx-demo-ch">
          <span className="cx-mk lg" aria-hidden="true">
            <Ic n="hash" size={22} />
          </span>
          <div>
            <b>#{handle}</b>
            <small>
              <Ic n="globe" size={13} /> Shared channel · {agency} and {DEMO_CLIENT.name}
            </small>
          </div>
          <OrgMark name={agency} logo={s.ws.logo} size={34} />
        </div>
        <p>Each client gets a shared channel. Invite people from the client by email: they get an invitation to just this channel, accept it, and land in the conversation with your team.</p>
        <div className="cx-demo-act">
          <button type="button" className="btn pri" onClick={() => setOpen(true)} autoFocus>
            <AddPeopleIc /> Add people
          </button>
          <Link className="btn" href="/connect?t=demo">
            <Ic n="eye" size={14} /> See what the client sees
          </Link>
        </div>
        <small className="cx-demo-note">Demo mode: nothing is emailed. Every step works as it will with your real clients.</small>
      </div>
      {sent.length > 0 && (
        <div className="card cx-demo-card">
          <div className="ct">
            <b>Invitations</b>
            <span className="tag gold">{sent.length} pending</span>
          </div>
          {sent.map((r) => (
            <div key={r.email} className="trow cx-irow">
              <span className="av cx-ini" aria-hidden="true">
                {r.email[0]?.toUpperCase()}
              </span>
              <div>
                <b>{r.email}</b>
                <small>
                  <span className="cx-st pending">Pending · Expires in 14 days</span>
                </small>
              </div>
            </div>
          ))}
        </div>
      )}
      {open && (
        <ConnectInvite
          spaceId="demo-space"
          handle={handle}
          agency={agency}
          agencyLogo={s.ws.logo}
          onClose={() => setOpen(false)}
          onSent={(rs) => setSent((xs) => [...rs.filter((r) => r.status === 'sent' && !xs.some((x) => x.email === r.email)), ...xs])}
        />
      )}
    </main>
  );
}
