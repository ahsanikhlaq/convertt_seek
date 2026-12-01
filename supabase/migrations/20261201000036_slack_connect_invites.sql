-- Seek · Slack Connect–style client invitations
-- A project channel (client space) is shared with people from another company the way Slack Connect does it:
--   · the agency (or a client allowed to "post and invite") adds people by email, picks what they can do
--     ("Post and invite" or "Only post") and may add a note (up to 560 characters);
--   · each invitation has its own secret link (only its SHA-256 hash is stored), expires after 14 days, and can be
--     cancelled (revoked) or re-sent (which issues a new link and restarts the 14 days);
--   · the invited person opens the link, confirms their email, and presses "Accept and Join Channel". Only then are
--     they added to the channel, and "<name> joined #channel." is posted so the team is told.
-- The seek-invite edge function creates and emails invitations (service role); the app reads them through the
-- functions below. Older invites (client_people rows from before this change) keep working as before.

-- ---------------------------------------------------------------- what a client may do
-- "Post and invite" (true) or "Only post" (false), like Slack Connect's channel permissions
alter table seek.client_people add column if not exists can_invite boolean not null default true;

-- ---------------------------------------------------------------- invitations
create table if not exists seek.space_invites (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references seek.client_spaces (id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  token_hash   text not null unique,                       -- sha256 (hex) of the secret in the link
  can_invite   boolean not null default true,              -- Post and invite / Only post
  note         text not null default '' check (char_length(note) <= 560),
  invited_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz not null default now(),         -- last (re)send
  expires_at   timestamptz not null default now() + interval '14 days',
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users (id) on delete set null,
  revoked_at   timestamptz
);
create index if not exists space_invites_space_idx on seek.space_invites (space_id, created_at desc);
create index if not exists space_invites_email_idx on seek.space_invites (lower(email));

alter table seek.space_invites enable row level security;
-- the agency's team sees every invitation to its channels; a client sees the ones they sent themselves
drop policy if exists "team and sender read" on seek.space_invites;
create policy "team and sender read" on seek.space_invites for select to authenticated
  using (seek.space_side(space_id) = 'team' or invited_by = auth.uid());
-- no insert/update/delete policies: invitations are created by the seek-invite function and changed only through
-- the functions below
grant select on seek.space_invites to authenticated;

-- ---------------------------------------------------------------- helpers
-- "#hollow-bright-website" style handle for a channel, from the client's name and the project
create or replace function seek.space_handle(p_name text, p_project text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(left(trim(both '-' from regexp_replace(lower(
    trim(coalesce(p_name, '')) || case when coalesce(trim(p_project), '') <> '' then ' ' || trim(p_project) else '' end
  ), '[^a-z0-9]+', '-', 'g')), 80), ''), 'shared-channel');
$$;

create or replace function seek.invite_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

-- ---------------------------------------------------------------- the invitation page (anyone with the link)
-- What the link shows before and after sign-in: who invited you, from which agency, to which channel, the note,
-- what you'll be able to do, and whether the invitation is still active. Nothing is returned for a wrong link.
create or replace function seek.space_invite_view(p_token text)
returns table (
  status        text,      -- pending, accepted, expired, revoked
  email         text,
  space_id      uuid,
  space         text,
  project       text,
  handle        text,
  agency        text,
  agency_logo   text,
  agency_accent text,
  agency_domain text,
  invited_by    text,
  inviter_email text,
  note          text,
  can_invite    boolean,
  expires_at    timestamptz,
  members       int
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when i.revoked_at is not null then 'revoked'
      when i.accepted_at is not null then 'accepted'
      when i.expires_at < now() then 'expired'
      else 'pending'
    end,
    i.email,
    s.id,
    s.name,
    s.project,
    seek.space_handle(s.name, s.project),
    w.name,
    w.logo_url,
    w.brand_accent,
    split_part(coalesce(ip.email, iu.email, ''), '@', 2),
    coalesce(nullif(trim(ip.name), ''), split_part(coalesce(ip.email, iu.email, ''), '@', 1), 'Someone'),
    coalesce(ip.email, iu.email, ''),
    i.note,
    i.can_invite,
    i.expires_at,
    (select count(*)::int from seek.client_team t where t.space_id = s.id)
      + (select count(*)::int from seek.client_people p where p.space_id = s.id and p.user_id is not null and p.removed_at is null)
  from seek.space_invites i
  join seek.client_spaces s on s.id = i.space_id and s.status <> 'closed'
  join seek.workspaces w on w.id = s.workspace_id
  left join seek.profiles ip on ip.id = i.invited_by
  left join auth.users iu on iu.id = i.invited_by
  where i.token_hash = seek.invite_token_hash(p_token);
$$;
revoke all on function seek.space_invite_view(text) from public;
grant execute on function seek.space_invite_view(text) to anon, authenticated;

-- ---------------------------------------------------------------- Accept and Join Channel
-- Signed in with the invited email only. Adds you to the channel (again, if you were removed before), marks the
-- invitation accepted and posts "<name> joined #channel." in the channel. Returns the channel (space) id.
create or replace function seek.accept_space_invite(p_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  inv    seek.space_invites;
  me     uuid := auth.uid();
  my_email text;
  my_name  text;
  sp     seek.client_spaces;
  was_in boolean;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  select * into inv from seek.space_invites where token_hash = seek.invite_token_hash(p_token) for update;
  if not found then
    raise exception 'This invitation link isn’t valid';
  end if;
  select * into sp from seek.client_spaces where id = inv.space_id;
  if sp.id is null or sp.status = 'closed' then
    raise exception 'This channel is no longer active';
  end if;
  select lower(u.email) into my_email from auth.users u where u.id = me;
  if my_email is distinct from lower(inv.email) then
    raise exception 'This invitation was sent to %. Sign in with that email to accept it', inv.email;
  end if;
  -- already in (accepted before): just open the channel
  if inv.accepted_at is not null then
    if exists (select 1 from seek.client_people p where p.space_id = inv.space_id and p.user_id = me and p.removed_at is null) then
      return inv.space_id;
    end if;
    raise exception 'This invitation has already been used';
  end if;
  if inv.revoked_at is not null then
    raise exception 'This invitation was cancelled by the sender';
  end if;
  if inv.expires_at < now() then
    raise exception 'This invitation has expired. Invitations are only active for 14 days';
  end if;

  select coalesce(nullif(trim(p.name), ''), split_part(my_email, '@', 1)) into my_name from seek.profiles p where p.id = me;
  my_name := coalesce(my_name, split_part(my_email, '@', 1));
  select exists (select 1 from seek.client_people p where p.space_id = inv.space_id and p.user_id = me and p.removed_at is null) into was_in;

  insert into seek.client_people (space_id, email, name, role, user_id, invited_by, invited_at, joined_at, can_invite)
  values (inv.space_id, lower(inv.email), my_name, 'approver', me, inv.invited_by, inv.created_at, now(), inv.can_invite)
  on conflict (space_id, email) do update
    set user_id = me,
        joined_at = coalesce(seek.client_people.joined_at, now()),
        removed_at = null,
        can_invite = excluded.can_invite,
        name = case when trim(seek.client_people.name) = '' then excluded.name else seek.client_people.name end;

  update seek.space_invites set accepted_at = now(), accepted_by = me where id = inv.id;
  -- any other open invitations to this channel for the same email are done too
  update seek.space_invites set accepted_at = now(), accepted_by = me
   where space_id = inv.space_id and lower(email) = lower(inv.email) and id <> inv.id and accepted_at is null and revoked_at is null;

  if not was_in then
    insert into seek.messages (space_id, lane, body, card)
    values (inv.space_id, 'client', my_name || ' joined #' || seek.space_handle(sp.name, sp.project) || '.', jsonb_build_object('type', 'joined'));
  end if;
  return inv.space_id;
end;
$$;
revoke all on function seek.accept_space_invite(text) from public;
grant execute on function seek.accept_space_invite(text) to authenticated;

-- ---------------------------------------------------------------- Revoke (cancel) an invitation
-- The agency's team, or the person who sent it. The link stops working at once.
create or replace function seek.revoke_space_invite(p_invite uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  inv seek.space_invites;
begin
  select * into inv from seek.space_invites where id = p_invite;
  if not found then
    raise exception 'Invitation not found';
  end if;
  if not (seek.space_side(inv.space_id) = 'team' or inv.invited_by = auth.uid()) then
    raise exception 'You can’t cancel this invitation';
  end if;
  if inv.accepted_at is not null then
    raise exception 'They already joined. Remove them from the channel instead';
  end if;
  update seek.space_invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite;
end;
$$;
revoke all on function seek.revoke_space_invite(uuid) from public;
grant execute on function seek.revoke_space_invite(uuid) to authenticated;

-- ---------------------------------------------------------------- the joined line in the channel
-- A message can be a "joined" line (card {type: 'joined'}). It is not the client asking something, so it never
-- starts the reply timer. (Same function as in 20261127000034_space_agents.sql; only joined lines are skipped.)
create or replace function seek.space_waits(p_ws uuid)
returns table (space_id uuid, waiting_since timestamptz, last_team_reply timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with team_last as (
    select s.id as sid,
           (select max(t.created_at) from seek.messages t
             where t.space_id = s.id and t.lane = 'client' and t.agent is null and t.user_id is not null
               and not exists (select 1 from seek.client_people p where p.space_id = s.id and p.user_id = t.user_id)) as last_reply
      from seek.client_spaces s
     where s.workspace_id = p_ws and seek.space_side(s.id) = 'team'
  )
  select tl.sid,
         (select min(m.created_at) from seek.messages m
           where m.space_id = tl.sid and m.lane = 'client'
             and coalesce(m.card ->> 'type', '') <> 'joined'
             and exists (select 1 from seek.client_people p where p.space_id = tl.sid and p.user_id = m.user_id)
             and m.created_at > coalesce(tl.last_reply, '-infinity'::timestamptz)),
         tl.last_reply
    from team_last tl;
$$;
revoke all on function seek.space_waits(uuid) from public, anon;
grant execute on function seek.space_waits(uuid) to authenticated;

-- invitations change live on the agency's People tab
alter publication supabase_realtime add table seek.space_invites;
