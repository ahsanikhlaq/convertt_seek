'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { flashMessage } from '@/lib/seek/liveDecisions';
import { convOfMessage, dmThreadWith, openConversation } from '@/lib/seek/liveExtras';
import { toUiId } from '@/lib/seek/live';
import { ROUTES } from '@/lib/seek/routes';
import { useSeek } from '@/lib/seek/store';
import { forgetAccount, preferOrg, sb } from '@/lib/seek/backend';

/**
 * Links from Convertt Space: ?dm=<email> opens a DM with that teammate; ?group=<Space team or project id> opens that
 * group's channel (seek.space_group_channel, only if you're in it). Returns the conversation, or null.
 */
async function spaceTarget(q: URLSearchParams, me: string | null): Promise<string | null> {
  const email = (q.get('dm') ?? '').trim().toLowerCase();
  if (email) {
    const { data } = await sb().from('profiles').select('id').ilike('email', email.replace(/[\\%_]/g, (c) => '\\' + c)).limit(1);
    const other = (data as { id: string }[] | null)?.[0]?.id;
    if (!other || other === me) return null;
    const thread = await dmThreadWith(other);
    return thread ? 'dm:' + thread : null;
  }
  const group = (q.get('group') ?? '').trim();
  if (group) {
    const { data } = await sb().rpc('space_group_channel', { p_group: group });
    return data ? 'ch:' + (data as string) : null;
  }
  return null;
}

/**
 * Where a copied message link lands (/open?m=<id>): opens the conversation and highlights the message. Also where
 * Convertt Space's Message and Open chat buttons land (/open?dm=<email>, /open?group=<id>).
 */
export function OpenPage() {
  const { s, update, setUI } = useSeek();
  const router = useRouter();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (s.session !== 'in' && s.session !== 'client') return;
    const q = new URLSearchParams(location.search);
    const id = Number(q.get('m'));
    // from an email or a phone notification about another of your workspaces: switch to it first
    const w = q.get('w');
    if (w && w !== s.orgId && (s.orgs ?? []).some((o) => o.id === w)) {
      preferOrg(w);
      forgetAccount();
      location.replace('/open?m=' + id);
      return;
    }
    if (q.has('dm') || q.has('group')) {
      void (async () => {
        const conv = await spaceTarget(q, s.meId ?? null);
        if (!conv) {
          setMissing(true);
          return;
        }
        const route = await openConversation(conv, update, s.meId ?? null);
        setUI({ chTab: 'Messages', thread: null });
        router.replace(route);
      })();
      return;
    }
    if (!Number.isInteger(id) || id <= 0) {
      router.replace(s.session === 'client' ? ROUTES.clients : ROUTES.channels);
      return;
    }
    void (async () => {
      const conv = await convOfMessage(id);
      if (!conv) {
        setMissing(true);
        return;
      }
      const route = await openConversation(conv, update, s.meId ?? null);
      setUI({ chTab: 'Messages', thread: null });
      router.replace(route);
      flashMessage(toUiId(id));
    })();
  }, [s.session]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pg" style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
      {missing ? (
        <div className="empty">
          {/[?&](dm|group)=/.test(typeof location !== 'undefined' ? location.search : '')
            ? 'That person or group isn\u2019t in your Seek workspace yet, or you don\u2019t have access to it.'
            : 'This message was deleted, or you don\u2019t have access to its conversation.'}
          <br />
          <br />
          <button type="button" className="btn pri" onClick={() => router.replace(s.session === 'client' ? ROUTES.clients : ROUTES.channels)}>
            Go to Seek
          </button>
        </div>
      ) : (
        <p className="sub">Opening…</p>
      )}
    </div>
  );
}
