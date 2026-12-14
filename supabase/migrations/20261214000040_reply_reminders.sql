-- Seek · "you haven't replied" email reminders (sent by the seek-reminders function, every hour)
-- In a conversation, when one side sent the last message and the other side hasn't replied for 3 days, the other side
-- gets ONE email about it:
--   · client channel (client lane of a client space): the team wrote last → the space's active clients; a client
--     wrote last → the team on that client (client_team), or whoever created the space when nobody is assigned.
--   · direct message (two teammates): the other person.
-- Not counted: Team notes (team lane), AI/assistant messages, "joined"/"left" lines, closed spaces, people who left
-- (removed clients, ex-members), blocked accounts, people without an email. Team channels (#general…) are never
-- included: too many people for one reminder to make sense.
-- One reminder per person per waiting period: seek.reply_reminders remembers (conversation, recipient, last
-- message); a newer message starts a new period. Only conversations whose last message is 3–7 days old are looked
-- at, so turning this on never emails about old, finished conversations.
-- Opt-out: profiles.notify_reply_reminders (on by default), in Account settings → Notifications → Email (team) and
-- the client portal's Settings.
-- Safe to run more than once.
--
--   seek.reply_reminders                          server only (no policies, no grants)
--   seek.reply_reminders_due(min_age, window, n)  -> table   service_role only
--   cron job 'seek-reply-reminders'               hourly, when pg_cron and pg_net are available (see the end)

-- ---------------------------------------------------------------- the opt-out
alter table seek.profiles add column if not exists notify_reply_reminders boolean not null default true;

-- ---------------------------------------------------------------- what was sent
create table if not exists seek.reply_reminders (
  conv_key        text not null check (conv_key ~ '^(space|dm):[0-9a-f-]{36}$'),
  recipient_id    uuid not null references auth.users (id) on delete cascade,
  last_message_id bigint not null,
  sent_at         timestamptz not null default now(),
  primary key (conv_key, recipient_id, last_message_id)
);
create index if not exists reply_reminders_sent_idx on seek.reply_reminders (sent_at);
alter table seek.reply_reminders enable row level security;
-- server only: the default privileges of the seek schema would give signed-in people access, so take it back
revoke all on seek.reply_reminders from anon, authenticated;

-- ---------------------------------------------------------------- who is due a reminder now
create or replace function seek.reply_reminders_due(
  p_min_age interval default interval '3 days',
  p_window  interval default interval '7 days',
  p_limit   int default 200
)
returns table (
  conv_key        text,
  kind            text,      -- 'space' | 'dm'
  workspace_id    uuid,
  space_id        uuid,
  dm_id           uuid,
  message_id      bigint,
  message_at      timestamptz,
  body            text,
  has_files       boolean,
  sender_id       uuid,
  sender_name     text,
  sender_side     text,      -- 'team' | 'client'
  recipient_id    uuid,
  recipient_email text,
  recipient_name  text,
  recipient_side  text,      -- 'team' | 'client'
  space_name      text,
  space_handle    text,
  agency_name     text,
  agency_logo     text,
  agency_accent   text
)
language sql
stable
security definer
set search_path = ''
as $$
  with recent as (
    -- the last week of messages that count, read per workspace through messages_ws_time_idx
    select m.id, m.workspace_id, m.space_id, m.dm_id, m.user_id, m.body, m.files, m.created_at
      from seek.workspaces w
      cross join lateral (
        select x.id, x.workspace_id, x.space_id, x.dm_id, x.user_id, x.body, x.files, x.created_at
          from seek.messages x
         where x.workspace_id = w.id
           and x.created_at > now() - p_window
           and (x.dm_id is not null or (x.space_id is not null and x.lane = 'client'))
           and x.agent is null
           and x.user_id is not null
           and coalesce(x.card ->> 'type', '') not in ('joined', 'left')
      ) m
  ),
  last_msg as (
    select distinct on (coalesce(r.space_id, r.dm_id)) r.*
      from recent r
     order by coalesce(r.space_id, r.dm_id), r.created_at desc, r.id desc
  ),
  due as (
    select l.* from last_msg l where l.created_at <= now() - p_min_age
  ),
  space_due as (
    select d.*, s.created_by as creator,
           exists (select 1 from seek.client_people cp where cp.space_id = d.space_id and cp.user_id = d.user_id) as from_client
      from due d
      join seek.client_spaces s on s.id = d.space_id
     where d.space_id is not null and s.status <> 'closed'
  ),
  targets as (
    -- the team wrote last: the space's active clients
    select sd.id as mid, 'space:' || sd.space_id as ckey, 'space' as kind, sd.workspace_id as ws, sd.space_id as sid, null::uuid as did,
           sd.user_id as sender, 'team' as sender_side, cp.user_id as rcpt, 'client' as rcpt_side
      from space_due sd
      join seek.client_people cp on cp.space_id = sd.space_id and cp.user_id is not null and cp.removed_at is null
     where not sd.from_client
    union all
    -- a client wrote last: the team on this client, else whoever created the space (still on the team)
    select sd.id, 'space:' || sd.space_id, 'space', sd.workspace_id, sd.space_id, null::uuid,
           sd.user_id, 'client', tm.uid, 'team'
      from space_due sd
      cross join lateral (
        select t.user_id as uid from seek.client_team t where t.space_id = sd.space_id
        union
        select sd.creator where not exists (select 1 from seek.client_team t2 where t2.space_id = sd.space_id)
      ) tm
      join seek.workspace_members wm on wm.workspace_id = sd.workspace_id and wm.user_id = tm.uid and wm.role <> 'guest'
     where sd.from_client
    union all
    -- a direct message between two people: the other one (still in the workspace)
    select d.id, 'dm:' || d.dm_id, 'dm', d.workspace_id, null::uuid, d.dm_id,
           d.user_id, 'team', dm.user_id, 'team'
      from due d
      join seek.dm_members dm on dm.thread_id = d.dm_id and dm.user_id <> d.user_id
      join seek.workspace_members wm on wm.workspace_id = d.workspace_id and wm.user_id = dm.user_id
     where d.dm_id is not null
       and (select count(*) from seek.dm_members c where c.thread_id = d.dm_id) = 2
  )
  select t.ckey, t.kind, t.ws, t.sid, t.did, t.mid, m.created_at, left(m.body, 1000),
         jsonb_array_length(coalesce(m.files, '[]'::jsonb)) > 0,
         t.sender,
         coalesce(nullif(trim(sp.name), ''), nullif(split_part(coalesce(nullif(trim(sp.email), ''), su.email, ''), '@', 1), ''), 'Someone'),
         t.sender_side,
         t.rcpt,
         coalesce(nullif(trim(rp.email), ''), ru.email),
         coalesce(nullif(trim(rp.name), ''), split_part(coalesce(nullif(trim(rp.email), ''), ru.email, ''), '@', 1)),
         t.rcpt_side,
         s.name,
         case when s.id is not null then seek.space_handle(s.name, s.project) end,
         w.name, w.logo_url, w.brand_accent
    from targets t
    join seek.messages m on m.id = t.mid
    join seek.workspaces w on w.id = t.ws
    left join seek.client_spaces s on s.id = t.sid
    left join seek.profiles sp on sp.id = t.sender
    left join auth.users su on su.id = t.sender
    left join seek.profiles rp on rp.id = t.rcpt
    join auth.users ru on ru.id = t.rcpt
   where t.rcpt <> t.sender
     and coalesce(rp.notify_reply_reminders, true)
     and coalesce(nullif(trim(rp.email), ''), ru.email, '') <> ''
     and ru.deleted_at is null
     and (ru.banned_until is null or ru.banned_until < now())
     and not exists (
       select 1 from seek.reply_reminders rr
        where rr.conv_key = t.ckey and rr.recipient_id = t.rcpt and rr.last_message_id = t.mid
     )
   order by m.created_at, t.ckey
   limit greatest(1, least(coalesce(p_limit, 200), 1000));
$$;
revoke all on function seek.reply_reminders_due(interval, interval, int) from public, anon, authenticated;
grant execute on function seek.reply_reminders_due(interval, interval, int) to service_role;

-- ---------------------------------------------------------------- every hour (pg_cron + pg_net)
-- The job calls the seek-reminders function with a shared secret. It reads two Vault secrets at run time, so no
-- address or secret is written in this file. Create them once (SQL Editor), with the same secret value as the
-- function's REMINDERS_SECRET (Edge Functions → Secrets):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1', 'seek_functions_url');
--   select vault.create_secret('<a long random string>', 'seek_reminders_secret');
-- When pg_cron or pg_net isn't available, this part is skipped with a notice; enable both under Database →
-- Extensions and run this file again.
do $do$
begin
  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net with schema extensions;
  exception when others then
    raise notice 'pg_cron / pg_net not available (%): enable them under Database → Extensions, then run this file again', sqlerrm;
    return;
  end;
  if exists (select 1 from cron.job where jobname = 'seek-reply-reminders') then
    perform cron.unschedule('seek-reply-reminders');
  end if;
  perform cron.schedule(
    'seek-reply-reminders',
    '17 * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'seek_functions_url') || '/seek-reminders',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-seek-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'seek_reminders_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      )
      where exists (select 1 from vault.decrypted_secrets where name = 'seek_functions_url')
    $job$
  );
end
$do$;
