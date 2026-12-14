// Seek · "you haven't replied" reminders, by email (Brevo), run every hour by pg_cron (see
// supabase/migrations/20261214000040_reply_reminders.sql for the rules and the schedule).
//   · Who is due comes from one query, seek.reply_reminders_due(): conversations whose last message is 3+ days old
//     and whose other side hasn't replied, with each recipient's email and opt-out already applied.
//   · Each send is claimed first in seek.reply_reminders (conversation, recipient, last message), so a reminder is
//     never sent twice, even when two runs overlap; a failed send gives its claim back for the next run.
//   · ?dry=1 (or { "dry": true }) lists who WOULD be emailed, without sending or recording anything.
// Only the scheduler or the server may call it: the x-seek-cron header must equal the REMINDERS_SECRET secret, or
// the Authorization bearer must be the service-role key. Deploy with "Verify JWT" off (the function checks itself).
// Secrets: BREVO_API_KEY, NOTIFY_FROM (sender, same as the other emails), SITE_URL (optional), REMINDERS_SECRET,
// REMINDERS_MAX_PER_RUN (optional, default 60: Brevo's free plan sends 300 a day).
import { createClient } from 'npm:@supabase/supabase-js@2';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const SITE = (Deno.env.get('SITE_URL') || 'https://convertt-seek.vercel.app').replace(/\/+$/, '');
const FROM = Deno.env.get('NOTIFY_FROM') || '';
const SEEK_PURPLE = '#4b154a';
const MAX_PER_RUN = Math.max(1, Math.min(500, Number(Deno.env.get('REMINDERS_MAX_PER_RUN')) || 60));

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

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
const buttonColour = (hex: string | null | undefined) => (hex && /^#[0-9a-fA-F]{6}$/.test(hex) && whiteContrast(hex) >= 4.5 ? hex : SEEK_PURPLE);
const safeLogo = (url: string | null | undefined) => (url && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : '');

/** Constant-time string compare (for the shared secret). */
function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

type Due = {
  conv_key: string;
  kind: 'space' | 'dm';
  workspace_id: string;
  space_id: string | null;
  dm_id: string | null;
  message_id: number;
  message_at: string;
  body: string | null;
  has_files: boolean;
  sender_id: string;
  sender_name: string;
  sender_side: 'team' | 'client';
  recipient_id: string;
  recipient_email: string;
  recipient_name: string | null;
  recipient_side: 'team' | 'client';
  space_name: string | null;
  space_handle: string | null;
  agency_name: string | null;
  agency_logo: string | null;
  agency_accent: string | null;
};

/** The last message as one plain line of at most ~200 characters (markdown marks and mention ids taken out). */
function snippet(r: Due) {
  let t = String(r.body ?? '')
    .replace(/<@[0-9a-f-]{36}>/gi, '@someone')
    .replace(/[*_~`>#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) t = r.has_files ? 'Sent a file' : 'Sent a message';
  return t.length > 200 ? t.slice(0, 199).trimEnd() + '…' : t;
}

const daysAgo = (at: string) => Math.max(3, Math.floor((Date.now() - new Date(at).getTime()) / 864e5));

function reminderEmail(r: Due) {
  const toClient = r.recipient_side === 'client';
  const agency = r.agency_name || 'Your agency';
  const handle = r.space_handle || 'your-channel';
  const subject =
    r.kind === 'dm'
      ? `${r.sender_name} is waiting for your reply`
      : toClient
        ? `${agency} is waiting for your reply in #${handle}`
        : `${r.space_name || 'Your client'} is waiting for a reply in #${handle}`;
  const link = `${SITE}/open?m=${r.message_id}&w=${r.workspace_id}`;
  const settings = toClient ? `${SITE}/clients?tab=settings` : `${SITE}/account?tab=notifications`;
  const button = toClient ? buttonColour(r.agency_accent) : SEEK_PURPLE;
  const logo = toClient ? safeLogo(r.agency_logo) : '';
  const first = (r.recipient_name || '').trim().split(/\s+/)[0] || 'there';
  const days = daysAgo(r.message_at);
  const where = r.kind === 'dm' ? 'your direct messages' : `#${handle}`;
  const text1 = snippet(r);
  // the agency's logo and name for a client; Seek's mark for the team (as in the other Seek emails)
  const head = toClient
    ? `<tr><td style="padding-bottom:16px">${logo ? `<img src="${esc(logo)}" width="30" height="30" alt="" style="display:inline-block;width:30px;height:30px;border:0;border-radius:8px;vertical-align:middle">` : ''}
<span style="font-weight:700;font-size:16px;color:#261325;vertical-align:middle;margin-left:${logo ? 8 : 0}px">${esc(agency)}</span> <span style="font-size:13px;color:#7a6179;vertical-align:middle">on Seek</span></td></tr>`
    : `<tr><td style="padding-bottom:16px"><span style="display:inline-block;width:30px;height:30px;line-height:30px;text-align:center;border-radius:8px;background:${SEEK_PURPLE};color:#fff;font-weight:800">S</span>
<span style="font-weight:700;font-size:16px;color:#261325;vertical-align:middle;margin-left:8px">Seek</span></td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f8f4f8;font-family:Inter,-apple-system,Segoe UI,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${esc(r.sender_name)}: ${esc(text1)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f4f8;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px 28px 22px">
${head}
<tr><td style="font-size:20px;font-weight:700;color:#261325;padding-bottom:6px">${esc(subject)}</td></tr>
<tr><td style="font-size:14px;color:#7a6179;padding-bottom:14px">Hi ${esc(first)}, the last message in ${esc(where)} has had no reply for ${days} days.</td></tr>
<tr><td style="padding:14px 0;border-top:1px solid #eee3ee">
  <div style="font-weight:600;color:#261325;font-size:15px">${esc(r.sender_name)}</div>
  <div style="color:#5f4a5e;font-size:14px;margin-top:4px;line-height:1.45">${esc(text1)}</div>
</td></tr>
<tr><td style="padding-top:12px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${button}" style="border-radius:10px;background:${button}"><a href="${esc(link)}" style="display:inline-block;color:#fff;font-weight:600;font-size:15px;padding:11px 20px;border-radius:10px;text-decoration:none">Reply in Seek</a></td></tr></table></td></tr>
</table>
<div style="max-width:520px;font-size:12px;color:#9a8599;padding:14px 8px;line-height:1.5">You can turn these reminders off in <a href="${esc(settings)}" style="color:#9a8599">Seek → Settings → Notifications</a>.</div>
</td></tr></table></body></html>`;
  const text = [subject, '', `Hi ${first}, the last message in ${where} has had no reply for ${days} days.`, '', `${r.sender_name}: ${text1}`, '', `Reply in Seek: ${link}`, '', `You can turn these reminders off in Seek → Settings → Notifications: ${settings}`].join('\n');
  return { subject, html, text };
}

async function sendEmail(to: { email: string; name: string }, mail: { subject: string; html: string; text: string }): Promise<string | null> {
  const key = Deno.env.get('BREVO_API_KEY');
  if (!key) return 'The BREVO_API_KEY secret isn’t set in Supabase';
  if (!FROM) return 'The NOTIFY_FROM secret (the sender email) isn’t set in Supabase';
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'Seek', email: FROM }, to: [to], subject: mail.subject, htmlContent: mail.html, textContent: mail.text, tags: ['seek-reminder'] }),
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

Deno.serve(async (req) => {
  if (req.method !== 'POST' && req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // only the scheduler (shared secret) or the server (service-role key)
  const secret = (Deno.env.get('REMINDERS_SECRET') || '').trim();
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!same((req.headers.get('x-seek-cron') ?? '').trim(), secret) && !same(bearer, service)) return json({ error: 'Not allowed' }, 401);

  let body: { dry?: boolean } = {};
  if (req.method === 'POST') {
    try {
      body = await req.json();
    } catch {}
  }
  const dry = new URL(req.url).searchParams.get('dry') === '1' || body.dry === true;

  const admin = createClient(url, service, { db: { schema: 'seek' }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.rpc('reply_reminders_due', { p_limit: dry ? 1000 : MAX_PER_RUN });
  if (error) return json({ error: error.message }, 500);
  const due = (data ?? []) as Due[];

  const counts = {
    due: due.length,
    conversations: new Set(due.map((r) => r.conv_key)).size,
    to_clients: due.filter((r) => r.kind === 'space' && r.recipient_side === 'client').length,
    to_team_from_clients: due.filter((r) => r.kind === 'space' && r.recipient_side === 'team').length,
    dms: due.filter((r) => r.kind === 'dm').length,
  };
  if (dry) {
    // who would be emailed, without addresses
    return json({
      dry: true,
      ...counts,
      would_email: due.map((r) => ({ conversation: r.conv_key, recipient_id: r.recipient_id, recipient: r.recipient_name, side: r.recipient_side, subject: reminderEmail(r).subject, last_message_at: r.message_at })),
    });
  }

  let sent = 0;
  let skipped = 0;
  const failures: string[] = [];
  for (const r of due) {
    // claim it first: a row that's already there means it was sent (or is being sent by another run)
    const { data: claimed, error: claimErr } = await admin
      .from('reply_reminders')
      .upsert({ conv_key: r.conv_key, recipient_id: r.recipient_id, last_message_id: r.message_id }, { onConflict: 'conv_key,recipient_id,last_message_id', ignoreDuplicates: true })
      .select('conv_key');
    if (claimErr) {
      failures.push(claimErr.message);
      continue;
    }
    if (!claimed?.length) {
      skipped++;
      continue;
    }
    const err = await sendEmail({ email: r.recipient_email, name: r.recipient_name || r.recipient_email }, reminderEmail(r));
    if (err) {
      failures.push(err);
      // give the claim back so the next run tries again
      await admin.from('reply_reminders').delete().eq('conv_key', r.conv_key).eq('recipient_id', r.recipient_id).eq('last_message_id', r.message_id);
      // a missing key or sender won't fix itself within this run
      if (/secret isn’t set/.test(err)) break;
      continue;
    }
    sent++;
  }
  return json({ ...counts, sent, skipped, failed: failures.length, errors: [...new Set(failures)].slice(0, 5) });
});
