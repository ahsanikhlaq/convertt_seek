// Seek · Convertt Space integration (communication only). Space, the HR app, sends signed events here; Seek keeps
// one workspace, #general and the team and project channels in step (the rules: seek.space_apply in
// supabase/migrations/20261215000042_space_integration.sql). Seek's site forwards /api/integrations/space/* here.
//   POST …/events   an event from Space, signed with SPACE_TO_SEEK_SECRET:
//                   X-Seek-Timestamp: unix seconds · X-Seek-Signature: v1=<hex HMAC-SHA256 of "<timestamp>.<raw body>">
//                   X-Seek-Test: 1 checks and works it out fully, changes nothing, and says what it would do.
//   GET  …/unread?email=…   unread messages and mentions for one person, for Space's badge.
//                   Authorization: Bearer <SEEK_API_KEY>. Space's server only, never the browser.
// Secrets: SPACE_TO_SEEK_SECRET, SEEK_API_KEY (each may hold "new,old" while one is being changed).
// Deploy with "Verify JWT" off: this function checks every caller itself.
import { createClient } from 'npm:@supabase/supabase-js@2';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const secrets = (name: string) =>
  (Deno.env.get(name) ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 32);

/** Constant-time compare. */
function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmacHex(key: string, text: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

const admin = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
    db: { schema: 'seek' },
  });

const TYPES = new Set(['member.joined', 'member.updated', 'member.left', 'group.upserted', 'group.archived']);

async function onEvent(req: Request) {
  const keys = secrets('SPACE_TO_SEEK_SECRET');
  if (!keys.length) return json({ ok: false, error: 'not_configured' }, 503);
  const raw = await req.text();
  if (raw.length > 256_000) return json({ ok: false, error: 'too_large' }, 413);

  const ts = req.headers.get('x-seek-timestamp') ?? '';
  const got = (req.headers.get('x-seek-signature') ?? '').replace(/^v1=/, '');
  if (!/^\d{9,11}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return json({ ok: false, error: 'bad_timestamp' }, 401);
  let valid = false;
  for (const k of keys) if (same(got, await hmacHex(k, ts + '.' + raw))) valid = true;
  if (!valid) return json({ ok: false, error: 'bad_signature' }, 401);

  let ev: { v?: unknown; id?: unknown; type?: unknown; data?: unknown };
  try {
    ev = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: 'bad_request: body is not JSON' }, 400);
  }
  if (ev?.v !== 1) return json({ ok: false, error: 'bad_request: v must be 1' }, 400);
  if (typeof ev.id !== 'string' || !ev.id || ev.id.length > 200) return json({ ok: false, error: 'bad_request: id' }, 400);
  if (typeof ev.type !== 'string' || !TYPES.has(ev.type)) return json({ ok: false, error: 'bad_request: unknown type' }, 400);
  if (!ev.data || typeof ev.data !== 'object' || Array.isArray(ev.data)) return json({ ok: false, error: 'bad_request: data' }, 400);

  const dry = req.headers.get('x-seek-test') === '1';
  const { data, error } = await admin().rpc('space_apply', { ev, dry });
  if (error) {
    console.error('space_apply', ev.type, error.message);
    return json({ ok: false, error: 'server_error' }, 500);
  }
  const res = data as { ok: boolean; error?: string };
  if (!res.ok) return json(res, res.error === 'not_linked' ? 503 : 400);
  return json(res);
}

async function onUnread(req: Request, url: URL) {
  const keys = secrets('SEEK_API_KEY');
  if (!keys.length) return json({ ok: false, error: 'not_configured' }, 503);
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!keys.some((k) => same(bearer, k))) return json({ ok: false, error: 'unauthorized' }, 401);
  const email = (url.searchParams.get('email') ?? '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: 'bad_request: email' }, 400);
  const { data, error } = await admin().rpc('space_unread_for', { p_email: email });
  if (error) {
    console.error('space_unread_for', error.message);
    return json({ ok: false, error: 'server_error' }, 500);
  }
  return json(data ?? { unread: 0, mentions: 0 });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  try {
    if (req.method === 'POST' && path.endsWith('/events')) return await onEvent(req);
    if (req.method === 'GET' && path.endsWith('/unread')) return await onUnread(req, url);
    return json({ ok: false, error: 'not_found' }, 404);
  } catch (e) {
    console.error('seek-space', e instanceof Error ? e.message : e);
    return json({ ok: false, error: 'server_error' }, 500);
  }
});
