'use client';

import { sb } from './backend';

/**
 * Which side this app is sending from, and the Away assistant's hook on client messages (backend mode).
 * After a client posts in Client chat, their app asks the server whether the Away assistant should answer
 * (the server does all the checks again).
 */

// which side this app is on ('client' when a client is signed in), set by useLiveClients
let clientSide = false;
export function setSenderSide(side: 'team' | 'client') {
  clientSide = side === 'client';
}

/**
 * Fire and forget: the Away assistant may answer a Client chat message the client just sent, if it's on for this
 * space and nobody on the team is available (the server checks all of that; clients can't see whether it's on).
 */
export function askAwayAssistant(messageId: number) {
  if (!clientSide) return;
  // nothing is shown to the client either way; a failure goes to the console (and the server writes it to the
  // agent log for the team's admins)
  void sb()
    .functions.invoke('seek-ai', { body: { action: 'away', message_id: messageId } })
    .then(
      async ({ data, error }) => {
        if (!error) {
          if (data?.error) console.warn('Seek assistant:', data.error);
          return;
        }
        let why = '';
        try {
          why = String((await (error as { context?: Response }).context?.json())?.error ?? '');
        } catch {}
        console.warn('Seek assistant:', why || error.message);
      },
      (e) => console.warn('Seek assistant:', e instanceof Error ? e.message : e),
    );
}
