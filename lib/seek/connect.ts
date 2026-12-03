'use client';

import { backendOn, sb } from './backend';

/**
 * Slack Connect–style invitations to a project channel (a client space).
 *   Agency side: send (Add people → An external organization → Channel permissions → Ready to invite), list the
 *   channel's invitations, resend and revoke them.
 *   Client side: view an invitation from its link (/connect?t=…) and Accept and Join Channel.
 * The seek-invite edge function creates and emails invitations; the database functions in
 * supabase/migrations/20261201000036_slack_connect_invites.sql show and accept them.
 * In demo mode (no Supabase) everything is simulated, so every screen can be tried locally.
 */

export const INVITE_DAYS = 14;
export const NOTE_MAX = 560;

/** "#hollow-bright-website" style channel handle, from the client's name and the project (same as the database). */
export function channelHandle(name: string, project = '') {
  const h = (name.trim() + (project.trim() ? ' ' + project.trim() : ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return h || 'shared-channel';
}

// ---------------------------------------------------------------- agency side

export type SendResult = { email: string; status: 'sent' | 'failed' | 'member' | 'team' | 'self'; error?: string; id?: string };

async function call<T>(body: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await sb().functions.invoke('seek-invite', { body: { ...body, origin: location.origin } });
  if (error) {
    let msg = '';
    try {
      msg = (await (error as { context?: Response }).context?.json())?.error ?? '';
    } catch {}
    return { data: null, error: msg || 'Couldn’t reach Seek. Try again in a moment' };
  }
  return { data: data as T, error: null };
}

/** Sends invitations to a channel. canInvite: "Post and invite" (true) or "Only post" (false). */
export async function sendChannelInvites(spaceId: string, emails: string[], canInvite: boolean, note: string): Promise<{ results: SendResult[]; error: string | null }> {
  if (!backendOn) {
    await new Promise((r) => setTimeout(r, 500));
    return { results: emails.map((email) => ({ email, status: 'sent' as const, id: 'demo-' + email })), error: null };
  }
  const { data, error } = await call<{ results?: SendResult[]; error?: string }>({ action: 'connect', space_id: spaceId, emails, can_invite: canInvite, note: note.slice(0, NOTE_MAX) });
  return { results: data?.results ?? [], error: error ?? data?.error ?? null };
}

/** Sends a pending invitation again: a new link and a fresh 14 days. Returns an error message, or null. */
export async function resendChannelInvite(inviteId: string): Promise<string | null> {
  if (!backendOn) return null;
  const { data, error } = await call<{ status?: string; error?: string }>({ action: 'resend', invite_id: inviteId });
  if (error) return error;
  return data?.status === 'sent' ? null : (data?.error ?? 'The email couldn’t be sent');
}

/** Cancels (revokes) an invitation: its link stops working at once. */
export async function revokeChannelInvite(inviteId: string): Promise<string | null> {
  if (!backendOn) return null;
  const { error } = await sb().rpc('revoke_space_invite', { p_invite: inviteId });
  return error ? error.message : null;
}

export type ChannelInvite = {
  id: string;
  spaceId: string;
  email: string;
  canInvite: boolean;
  note: string;
  invitedBy: string | null;
  sentAt: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
};

/** A channel's invitations, newest first (the agency's team sees all; a client sees the ones they sent). */
export async function listChannelInvites(spaceId: string): Promise<ChannelInvite[]> {
  if (!backendOn) return [];
  const { data } = await sb()
    .from('space_invites')
    .select('id, space_id, email, can_invite, note, invited_by, sent_at, expires_at, accepted_at, revoked_at')
    .eq('space_id', spaceId)
    .order('sent_at', { ascending: false });
  type R = { id: string; space_id: string; email: string; can_invite: boolean; note: string; invited_by: string | null; sent_at: string; expires_at: string; accepted_at: string | null; revoked_at: string | null };
  return ((data ?? []) as R[]).map((r) => ({
    id: r.id,
    spaceId: r.space_id,
    email: r.email,
    canInvite: r.can_invite,
    note: r.note,
    invitedBy: r.invited_by,
    sentAt: r.sent_at,
    expiresAt: r.expires_at,
    status: r.revoked_at ? 'revoked' : r.accepted_at ? 'accepted' : new Date(r.expires_at).getTime() < Date.now() ? 'expired' : 'pending',
  }));
}

/** "Expires in 13 days", "Expires today", "Expired". */
export function expiresLabel(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'Expired';
  // whole days left, rounded up: a fresh invitation reads "14 days", like Slack's
  const days = Math.ceil(ms / 864e5 - 0.01);
  return days >= 1 ? `Expires in ${days} day${days === 1 ? '' : 's'}` : 'Expires today';
}

// ---------------------------------------------------------------- share links (one per channel)

export type ShareLink = { id: string; canInvite: boolean; expiresAt: string; uses: number; createdBy: string | null };

/** demo mode: the channel's one active link, kept for this page load */
const demoLinks = new Map<string, ShareLink>();

/**
 * Creates the channel's share link (turning off the one before). canInvite: "Post and invite" or "Only post"; a
 * client's link is always "Post and invite" (the database decides). Returns the full URL: the only time it's known.
 */
export async function createShareLink(spaceId: string, canInvite: boolean): Promise<{ url: string | null; error: string | null }> {
  if (!backendOn) {
    await new Promise((r) => setTimeout(r, 300));
    demoLinks.set(spaceId, { id: 'demo-link', canInvite, expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(), uses: 0, createdBy: null });
    return { url: `${location.origin}/connect?l=demo`, error: null };
  }
  const { data, error } = await sb().rpc('create_space_link', { p_space: spaceId, p_can_invite: canInvite });
  if (error || typeof data !== 'string') return { url: null, error: error ? error.message.replace(/^.*?:\s*(?=You|This|Sign)/, '') : 'Couldn’t create the link. Try again' };
  return { url: `${location.origin}/connect?l=${data}`, error: null };
}

/** The channel's active share link (without its secret), or null. */
export async function activeShareLink(spaceId: string): Promise<ShareLink | null> {
  if (!backendOn) {
    const l = demoLinks.get(spaceId);
    return l && new Date(l.expiresAt).getTime() > Date.now() ? l : null;
  }
  const { data, error } = await sb().rpc('active_space_link', { p_space: spaceId });
  type R = { id: string; can_invite: boolean; expires_at: string; uses: number; created_by: string | null };
  const r = error ? null : (data as R[] | null)?.[0];
  return r ? { id: r.id, canInvite: r.can_invite, expiresAt: r.expires_at, uses: r.uses, createdBy: r.created_by } : null;
}

/** Turns off the channel's share link: it stops working at once. Returns an error message, or null. */
export async function revokeShareLink(spaceId: string): Promise<string | null> {
  if (!backendOn) {
    demoLinks.delete(spaceId);
    return null;
  }
  const { error } = await sb().rpc('revoke_space_link', { p_space: spaceId });
  return error ? error.message.replace(/^.*?:\s*(?=You|This|Sign)/, '') : null;
}

// ---------------------------------------------------------------- client side (the link)

/** An email invitation (/connect?t=…) or a channel's share link (/connect?l=…). */
export type InviteKind = 'email' | 'link';

export type InviteView = {
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  email: string;
  spaceId: string;
  space: string;
  project: string;
  handle: string;
  agency: string;
  agencyLogo: string | null;
  agencyAccent: string | null;
  agencyDomain: string;
  invitedBy: string;
  inviterEmail: string;
  note: string;
  canInvite: boolean;
  expiresAt: string;
  members: number;
};

/** The demo invitation (demo mode, /connect?t=demo): every client screen works without a backend. */
export const DEMO_INVITE: InviteView = {
  status: 'pending',
  email: 'chris@hollowbright.com',
  spaceId: 'demo-space',
  space: 'Hollow & Bright',
  project: 'Website',
  handle: 'hollow-bright-website',
  agency: 'Convertt',
  agencyLogo: null,
  agencyAccent: '#4b154a',
  agencyDomain: 'convertt.co',
  invitedBy: 'Ahsan Ikhlaq',
  inviterEmail: 'ahsan@convertt.co',
  note: 'Let’s use this channel for the website project: drafts, feedback and approvals in one place.',
  canInvite: true,
  expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(),
  members: 3,
};

/** The demo share link (demo mode, /connect?l=demo): not for one address, no note. */
export const DEMO_LINK: InviteView = { ...DEMO_INVITE, email: '', note: '' };

/** What an invitation (or share) link shows; null for a link that isn't valid. A share link's email is ''. */
export async function viewInvite(token: string, kind: InviteKind = 'email'): Promise<InviteView | null> {
  if (!backendOn) return token ? (kind === 'link' ? { ...DEMO_LINK, expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString() } : DEMO_INVITE) : null;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const { data, error } = await sb().rpc(kind === 'link' ? 'space_link_view' : 'space_invite_view', { p_token: token });
  type R = {
    status: InviteView['status'];
    email: string;
    space_id: string;
    space: string;
    project: string;
    handle: string;
    agency: string;
    agency_logo: string | null;
    agency_accent: string | null;
    agency_domain: string;
    invited_by: string;
    inviter_email: string;
    note: string;
    can_invite: boolean;
    expires_at: string;
    members: number;
  };
  const r = error ? null : (data as R[] | null)?.[0];
  if (!r) return null;
  return {
    status: r.status,
    email: r.email,
    spaceId: r.space_id,
    space: r.space,
    project: r.project,
    handle: r.handle,
    agency: r.agency,
    agencyLogo: r.agency_logo,
    agencyAccent: r.agency_accent,
    agencyDomain: r.agency_domain,
    invitedBy: r.invited_by,
    inviterEmail: r.inviter_email,
    note: r.note,
    canInvite: r.can_invite,
    expiresAt: r.expires_at,
    members: r.members,
  };
}

/** Accept and Join Channel (an email invitation: signed in with the invited email; a share link: signed in with any
 * confirmed email). Returns the channel (space) id, or an error. */
export async function acceptChannelInvite(token: string, kind: InviteKind = 'email'): Promise<{ spaceId: string | null; error: string | null }> {
  if (!backendOn) return { spaceId: DEMO_INVITE.spaceId, error: null };
  const { data, error } = await sb().rpc(kind === 'link' ? 'accept_space_link' : 'accept_space_invite', { p_token: token });
  if (error) return { spaceId: null, error: error.message.replace(/^.*?:\s*(?=This|Sign)/, '') };
  return { spaceId: data as string, error: null };
}

/** The email you're signed in with, or null when signed out. */
export async function signedInEmail(): Promise<string | null> {
  if (!backendOn) return null;
  const { data } = await sb().auth.getSession();
  return data.session?.user.email?.toLowerCase() ?? null;
}
