// Seek · invite a teammate, or a client to their client space, by email.
// Called from the app by a signed-in person: { workspace_id | space_id, email, redirect_to }. A client invite
// (space_id) needs the person to be listed in that space already; the email then reads "X invited you to
// <client>'s project space". A teammate invite (workspace_id) saves the invite as the caller (so row-level
// security decides whether they may invite to the workspace). Both are emailed with Supabase's "Invite user" template
// (supabase/templates/invite-user.html). Its Join link signs them in with one click on the app's welcome screen:
// a teammate sets up their profile and lands in #general; a client sees their agency's name and logo, adds their
// name and lands in their space. Client emails carry the agency's logo, name and (when readable) brand colour.
// People who already have a Seek account get a sign-in email instead and join the next time they sign in.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** WCAG contrast of white text on a hex colour. */
function whiteContrast(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * ch(n >> 16) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  return 1.05 / (l + 0.05);
}
/** The agency's brand colour for the email's button, only when white text on it is readable (4.5:1); else empty. */
const buttonColour = (hex: string | null | undefined) => (hex && /^#[0-9a-fA-F]{6}$/.test(hex) && whiteContrast(hex) >= 4.5 ? hex : '');
/** A logo the email may show: an https image URL, else empty. */
const safeLogo = (url: string | null | undefined) => (url && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const opts = { db: { schema: 'seek' }, auth: { persistSession: false, autoRefreshToken: false } };

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const admin = createClient(url, service, opts);
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user;
  if (!user) return json({ error: 'Please sign in again' }, 401);

  let body: { action?: string; workspace_id?: string; space_id?: string; email?: string; redirect_to?: string; role?: string; channels?: unknown[]; message?: string; emails?: unknown[]; can_invite?: boolean; note?: string; invite_id?: string; origin?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  // Slack Connect–style invitations to a project channel (client space): see connect() below
  if (body.action === 'connect' || body.action === 'resend') return connect(admin, user, body);
  const email = String(body.email ?? '').trim().toLowerCase();
  const workspaceId = String(body.workspace_id ?? '');
  const spaceId = String(body.space_id ?? '');
  const redirectTo = String(body.redirect_to ?? '') || undefined;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || (!workspaceId && !spaceId)) return json({ error: 'Enter a valid email' }, 400);
  if (email === (user.email ?? '').toLowerCase()) return json({ error: 'That’s your own email' }, 400);

  // checked as the caller, so row-level security decides who may invite
  const asCaller = createClient(url, anon, { ...opts, global: { headers: { Authorization: 'Bearer ' + token } } });
  const { data: me } = await admin.from('profiles').select('name, email').eq('id', user.id).single();
  const inviter = (me?.name ?? '').trim() || (me?.email ?? user.email ?? '').split('@')[0] || 'A teammate';
  let data: Record<string, string>;

  if (spaceId) {
    // a client: the person must already be listed in the space (the New client wizard or the People tab adds them)
    const { data: person } = await asCaller.from('client_people').select('id, name').eq('space_id', spaceId).eq('email', email).maybeSingle();
    if (!person) return json({ error: 'Add this person to the client space first' }, 403);
    const { data: sp } = await admin.from('client_spaces').select('name, project, reply_target, workspaces ( name, logo_url, brand_accent )').eq('id', spaceId).single();
    const ws = sp?.workspaces as { name?: string; logo_url?: string | null; brand_accent?: string | null } | null;
    const agency = ws?.name ?? 'your agency';
    data = {
      invited_by: inviter,
      workspace: sp?.name ?? 'your project space',
      space: sp?.name ?? '',
      project: sp?.project ?? '',
      agency,
      reply_target: sp?.reply_target ?? '',
      name: person.name ?? '',
      // the Join link opens this space's welcome screen (agency, inviter, the client's name), signed in in one click
      space_id: spaceId,
      // the agency's brand in the email: logo (https only) and button colour (only when readable)
      agency_logo: safeLogo(ws?.logo_url),
      button: buttonColour(ws?.brand_accent),
      // the welcome message from the invite form (plain text; the email shows it instead of the default line)
      message: String(body.message ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 500),
    };
  } else {
    // a teammate: saved as an invite with their role and the private channels they'll see (row-level security
    // checks the caller may invite, may give that role and can see those channels)
    const role = body.role === 'admin' ? 'admin' : 'member';
    const channels = Array.isArray(body.channels) ? body.channels.filter((c) => typeof c === 'string').slice(0, 200) : [];
    const { error: saveErr } = await asCaller.from('workspace_invites').insert({ workspace_id: workspaceId, email, invited_by: user.id, role, channels });
    if (saveErr?.code === '23505') {
      const { error: upErr } = await asCaller.from('workspace_invites').update({ role, channels }).eq('workspace_id', workspaceId).eq('email', email).is('accepted_at', null);
      if (upErr) return json({ error: 'You can’t invite people with that role or to those channels' }, 403);
    } else if (saveErr) return json({ error: role === 'admin' ? 'Only admins can invite admins' : 'You can’t invite people to this workspace' }, 403);
    const { data: ws } = await admin.from('workspaces').select('name').eq('id', workspaceId).single();
    data = { invited_by: inviter, workspace: ws?.name ?? 'their workspace' };
  }

  const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data });
  if (!error) return json({ status: 'invited' });

  if ((error as { code?: string }).code === 'email_exists' || /already (been )?registered|already exists/i.test(error.message)) {
    // They already have an account: send the sign-in email dressed as an invite. The account carries the invite
    // details only while that one email is written (the "Magic link" template checks .Data.invite_org), and the
    // Join link opens the workspace they were invited to.
    const { data: uid } = await admin.rpc('user_id_by_email', { p_email: email });
    const link = redirectTo && workspaceId ? `${redirectTo}${redirectTo.includes('?') ? '&' : '?'}org=${workspaceId}` : redirectTo;
    // a client invite also carries the agency's name, logo and button colour for that one email
    const brand = spaceId ? { invite_agency: data.agency ?? '', invite_logo: data.agency_logo ?? '', invite_button: data.button ?? '' } : {};
    const cleared = spaceId ? { invite_agency: null, invite_logo: null, invite_button: null } : {};
    if (uid) await admin.auth.admin.updateUserById(uid as string, { user_metadata: { invite_by: data.invited_by, invite_org: data.workspace, ...brand } });
    const { error: otpErr } = await createClient(url, anon, opts).auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: link } });
    if (uid) await admin.auth.admin.updateUserById(uid as string, { user_metadata: { invite_by: null, invite_org: null, ...cleared } });
    return json(otpErr ? { status: 'saved', error: otpErr.message } : { status: 'existing' });
  }
  return json({ status: 'saved', error: error.message });
});

// ================================================================ Slack Connect–style channel invitations
// { action: 'connect', space_id, emails[], can_invite, note, origin } invites people from another company to a
// project channel (client space), like Slack Connect's Add people → An external organization → Channel permissions
// → Ready to invite. Each person gets their own secret link (only its hash is stored), valid for 14 days, and an
// email like Slack's: "<inviter> from <agency> invited you to work together", "You'll be working in #channel",
// "Invited by <email> from <agency>", an ACCEPT INVITATION button and "This invitation expires in 14 days".
// { action: 'resend', invite_id, origin } sends a pending invitation again with a new link and a fresh 14 days.
// Who may invite: the agency's team, or a client in that channel who can "post and invite".

type Admin = ReturnType<typeof createClient>;
const DAYS = 14;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const handleOf = (name: string, project: string) =>
  (name.trim() + (project.trim() ? ' ' + project.trim() : '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'shared-channel';

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function hashOf(token: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** Where links point: the SITE_URL secret, else the app's own address (http only for localhost). */
function siteOrigin(fromApp: unknown) {
  const env = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '');
  if (/^https:\/\/[^\s/]+$/i.test(env)) return env;
  const o = String(fromApp ?? '').replace(/\/+$/, '');
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)) return o;
  return 'https://convertt-seek.vercel.app';
}

type Channel = { id: string; name: string; project: string; workspace_id: string; agency: string; logo: string; accent: string };
async function channelOf(admin: Admin, spaceId: string): Promise<Channel | null> {
  if (!/^[0-9a-f-]{36}$/i.test(spaceId)) return null;
  const { data } = await admin.from('client_spaces').select('id, name, project, status, workspace_id, workspaces ( name, logo_url, brand_accent )').eq('id', spaceId).maybeSingle();
  const r = data as { id: string; name: string; project: string; status: string; workspace_id: string; workspaces: { name: string; logo_url: string | null; brand_accent: string | null } | null } | null;
  if (!r || r.status === 'closed') return null;
  return { id: r.id, name: r.name, project: r.project ?? '', workspace_id: r.workspace_id, agency: r.workspaces?.name ?? 'your agency', logo: safeLogo(r.workspaces?.logo_url), accent: buttonColour(r.workspaces?.brand_accent) };
}
/** 'team', 'client' (a client in the channel who may invite) or null. */
async function mayInvite(admin: Admin, uid: string, ch: Channel): Promise<'team' | 'client' | null> {
  const { data: m } = await admin.from('workspace_members').select('role').eq('workspace_id', ch.workspace_id).eq('user_id', uid).maybeSingle();
  if (m && (m as { role: string }).role !== 'guest') return 'team';
  const { data: p } = await admin.from('client_people').select('can_invite').eq('space_id', ch.id).eq('user_id', uid).is('removed_at', null).maybeSingle();
  return p && (p as { can_invite: boolean }).can_invite ? 'client' : null;
}

function inviteEmail(o: { inviter: string; inviterEmail: string; agency: string; logo: string; accent: string; handle: string; note: string; link: string; to: string }) {
  const btn = o.accent || '#4b154a';
  const mark = o.logo
    ? `<img src="${esc(o.logo)}" width="60" height="60" alt="${esc(o.agency)}" style="display:block;margin:0 auto;width:60px;height:60px;border-radius:12px;object-fit:cover">`
    : `<div style="margin:0 auto;width:60px;height:60px;border-radius:12px;background:${btn};color:#fff;font:700 30px/60px Arial,Helvetica,sans-serif;text-align:center">${esc((o.agency.trim()[0] ?? 'S').toUpperCase())}</div>`;
  const note = o.note
    ? `<tr><td></td><td style="padding:0 0 18px"><div style="border-left:3px solid #ddd;padding:6px 12px;color:#444;font:15px/1.5 Arial,Helvetica,sans-serif;white-space:pre-wrap">${esc(o.note)}</div></td></tr>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden">${esc(o.inviter)} from ${esc(o.agency)} invited you to work together in #${esc(o.handle)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="padding:0 0 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:30px;height:30px;border-radius:8px;background:#4b154a;color:#fff;font:700 17px/30px Arial,Helvetica,sans-serif;text-align:center">S</td>
<td style="padding-left:8px;font:700 24px Arial,Helvetica,sans-serif;color:#1d1c1d">seek<div style="font:11px Arial,Helvetica,sans-serif;color:#616061">by Convertt</div></td>
</tr></table></td></tr>
<tr><td align="center" style="padding:0 0 18px">${mark}</td></tr>
<tr><td align="center" style="padding:0 0 26px;font:700 22px/1.35 Arial,Helvetica,sans-serif;color:#1d1c1d"><span style="color:#7c3085">${esc(o.inviter)}</span> from <span style="color:#7c3085">${esc(o.agency)}</span> invited you to work together</td></tr>
<tr><td align="center"><table role="presentation" cellpadding="0" cellspacing="0" style="max-width:420px;text-align:left">
<tr><td valign="top" style="padding:0 12px 14px 0;font:700 20px Arial,Helvetica,sans-serif;color:#4b154a">#</td><td style="padding:0 0 14px;font:17px/1.5 Arial,Helvetica,sans-serif;color:#1d1c1d">You’ll be working in <b>#${esc(o.handle)}</b></td></tr>
<tr><td valign="top" style="padding:2px 12px 14px 0;font:18px Arial,Helvetica,sans-serif;color:#4b154a">&#10148;</td><td style="padding:0 0 14px;font:17px/1.5 Arial,Helvetica,sans-serif;color:#1d1c1d">Invited by <a href="mailto:${esc(o.inviterEmail)}" style="color:#1264a3;text-decoration:none">${esc(o.inviterEmail)}</a> from <span style="color:#1264a3">${esc(o.agency)}</span></td></tr>
${note}
</table></td></tr>
<tr><td align="center" style="padding:10px 0 14px"><a href="${esc(o.link)}" style="display:inline-block;background:${btn};color:#ffffff;font:700 18px Arial,Helvetica,sans-serif;letter-spacing:.5px;text-decoration:none;padding:16px 30px;border-radius:4px">ACCEPT INVITATION</a></td></tr>
<tr><td align="center" style="font:14px/1.6 Arial,Helvetica,sans-serif;color:#1d1c1d">Free and no setup required.<br>This invitation expires in <b>${DAYS} days</b>.</td></tr>
<tr><td style="padding:28px 0 0"><div style="border-top:1px solid #ddd"></div></td></tr>
<tr><td align="center" style="padding:16px 0 0;font:12px/1.6 Arial,Helvetica,sans-serif;color:#616061">Seek is where ${esc(o.agency)} and its clients work together: messages, files, approvals and calls in one channel.<br>This invitation was sent to ${esc(o.to)}. If you weren’t expecting it, you can ignore this email.<br>Seek by Convertt</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${o.inviter} from ${o.agency} invited you to work together\n\nYou'll be working in #${o.handle}\nInvited by ${o.inviterEmail} from ${o.agency}\n${o.note ? '\n"' + o.note + '"\n' : ''}\nAccept invitation: ${o.link}\n\nFree and no setup required. This invitation expires in ${DAYS} days.`;
  return { subject: `${o.inviter} invited you to work together in Seek`, html, text };
}

async function brevo(to: string, mail: { subject: string; html: string; text: string }): Promise<string | null> {
  const key = Deno.env.get('BREVO_API_KEY');
  const from = Deno.env.get('NOTIFY_FROM') || '';
  if (!key) return 'The BREVO_API_KEY secret isn’t set in Supabase';
  if (!from) return 'The NOTIFY_FROM secret (the sender email) isn’t set in Supabase';
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'Seek', email: from }, to: [{ email: to }], subject: mail.subject, htmlContent: mail.html, textContent: mail.text, tags: ['seek-invite'] }),
  });
  if (res.ok) {
    await res.body?.cancel();
    return null;
  }
  const why = await res.text().catch(() => '');
  let msg = why;
  try {
    msg = JSON.parse(why).message ?? why;
  } catch {}
  return 'Brevo said: ' + (msg || 'error ' + res.status).slice(0, 200);
}

async function connect(admin: Admin, user: { id: string; email?: string }, body: { action?: string; space_id?: string; emails?: unknown[]; can_invite?: boolean; note?: string; invite_id?: string; origin?: string }) {
  const origin = siteOrigin(body.origin);
  const { data: me } = await admin.from('profiles').select('name, email').eq('id', user.id).maybeSingle();
  const myEmail = ((me as { email?: string } | null)?.email || user.email || '').toLowerCase();
  const inviter = ((me as { name?: string } | null)?.name ?? '').trim() || myEmail.split('@')[0] || 'Someone';
  const mailTo = (ch: Channel, email: string, token: string, note: string) =>
    brevo(email, inviteEmail({ inviter, inviterEmail: myEmail, agency: ch.agency, logo: ch.logo, accent: ch.accent, handle: handleOf(ch.name, ch.project), note, link: `${origin}/connect?t=${token}`, to: email }));

  if (body.action === 'resend') {
    const { data: inv } = await admin.from('space_invites').select('id, space_id, email, note, invited_by, accepted_at, revoked_at').eq('id', String(body.invite_id ?? '')).maybeSingle();
    const i = inv as { id: string; space_id: string; email: string; note: string; invited_by: string | null; accepted_at: string | null; revoked_at: string | null } | null;
    if (!i) return json({ error: 'Invitation not found' }, 404);
    const ch = await channelOf(admin, i.space_id);
    if (!ch) return json({ error: 'This channel is no longer active' }, 400);
    const side = await mayInvite(admin, user.id, ch);
    if (!(side === 'team' || i.invited_by === user.id)) return json({ error: 'You can’t resend this invitation' }, 403);
    if (i.accepted_at) return json({ error: 'They already joined' }, 400);
    if (i.revoked_at) return json({ error: 'This invitation was cancelled. Invite them again instead' }, 400);
    const token = newToken();
    const now = Date.now();
    await admin
      .from('space_invites')
      .update({ token_hash: await hashOf(token), sent_at: new Date(now).toISOString(), expires_at: new Date(now + DAYS * 864e5).toISOString() })
      .eq('id', i.id);
    const err = await mailTo(ch, i.email, token, i.note);
    return json(err ? { status: 'failed', error: err } : { status: 'sent' });
  }

  const ch = await channelOf(admin, String(body.space_id ?? ''));
  if (!ch) return json({ error: 'This channel is no longer active' }, 400);
  const side = await mayInvite(admin, user.id, ch);
  if (!side) return json({ error: 'You can’t invite people to this channel' }, 403);
  const emails = [...new Set((Array.isArray(body.emails) ? body.emails : []).map((e) => String(e ?? '').trim().toLowerCase()))]
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
    .slice(0, 20);
  if (!emails.length) return json({ error: 'Enter an email address' }, 400);
  const note = String(body.note ?? '').replace(/[<>]/g, '').trim().slice(0, 560);
  const canInvite = body.can_invite !== false;

  const results: { email: string; status: 'sent' | 'failed' | 'member' | 'team' | 'self'; error?: string; id?: string }[] = [];
  for (const email of emails) {
    if (email === myEmail) {
      results.push({ email, status: 'self' });
      continue;
    }
    const { data: inCh } = await admin.from('client_people').select('id').eq('space_id', ch.id).eq('email', email).not('user_id', 'is', null).is('removed_at', null).maybeSingle();
    if (inCh) {
      results.push({ email, status: 'member' });
      continue;
    }
    const { data: uid } = await admin.rpc('user_id_by_email', { p_email: email });
    if (uid) {
      const { data: tm } = await admin.from('workspace_members').select('role').eq('workspace_id', ch.workspace_id).eq('user_id', uid as string).maybeSingle();
      if (tm && (tm as { role: string }).role !== 'guest') {
        results.push({ email, status: 'team' });
        continue;
      }
    }
    // a new invitation replaces any open one to this channel for the same person
    await admin.from('space_invites').update({ revoked_at: new Date().toISOString() }).eq('space_id', ch.id).eq('email', email).is('accepted_at', null).is('revoked_at', null);
    const token = newToken();
    const { data: row, error: insErr } = await admin
      .from('space_invites')
      .insert({ space_id: ch.id, email, token_hash: await hashOf(token), can_invite: canInvite, note, invited_by: user.id })
      .select('id')
      .single();
    if (insErr || !row) {
      results.push({ email, status: 'failed', error: 'Couldn’t save the invitation' });
      continue;
    }
    const id = (row as { id: string }).id;
    const err = await mailTo(ch, email, token, note);
    results.push(err ? { email, status: 'failed', error: err, id } : { email, status: 'sent', id });
  }
  return json({ results });
}
