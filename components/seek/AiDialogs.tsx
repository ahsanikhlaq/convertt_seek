'use client';

import { useEffect, useState } from 'react';
import { sb } from '@/lib/seek/backend';
import { Modal } from './Dialogs';
import { Ic } from './icons';
import { RichText } from './ui';

/**
 * AI agents (testing on the free Gemini API, through the seek-ai server function). The server reads only what you
 * can see, answers only you, and logs every run in Apps → AI agents.
 */
async function ask<T>(body: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  const { data, error } = await sb().functions.invoke('seek-ai', { body });
  if (error) {
    // the function's own message (e.g. "AI isn't connected yet") is in the response body
    try {
      const j = await (error as { context?: Response }).context?.json();
      if (j?.error) return { error: j.error };
    } catch {}
    return { error: 'The AI couldn’t answer. Try again shortly' };
  }
  if (data?.error) return { error: data.error };
  return { data: data as T };
}

/** "Catch me up": a short AI summary of the latest messages in a conversation. */
export function CatchUpDialog({ conv, where, onClose }: { conv: string; where: string; onClose: () => void }) {
  const [res, setRes] = useState<{ text: string; sources: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void ask<{ text: string; sources: number }>({ action: 'summarise', conv }).then((r) => {
      if (!alive) return;
      if (r.error) setErr(r.error);
      else setRes(r.data!);
    });
    return () => {
      alive = false;
    };
  }, [conv]);
  return (
    <Modal title={'Catch up on ' + where} icon={<Ic n="ai" />} onClose={onClose} width={520} footer={<button type="button" className="btn" onClick={onClose}>Done</button>}>
      <div className="mb">
        {err ? (
          <div className="empty">{err}</div>
        ) : !res ? (
          <div className="aiwait">
            <Ic n="ai" /> Reading the latest messages…
          </div>
        ) : (
          <>
            <div className="aisum">
              <RichText text={res.text} />
            </div>
            <small className="aifoot">Summariser · based on the latest {res.sources} message{res.sources === 1 ? '' : 's'} · AI can make mistakes, so check the source messages</small>
          </>
        )}
      </div>
    </Modal>
  );
}
