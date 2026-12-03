-- Seek · Slack Connect–style share links for a project channel (client space)
-- Next to inviting people by email (20261201000036_slack_connect_invites.sql), the agency's team can share one link
-- to the channel, the way Slack Connect does it (clients can't: theirs would replace the agency's link):
--   · anyone with the link opens it, confirms their email with a 6-digit code, and presses "Accept and Join Channel";
--     they join with the email they confirmed, as an approver, and "<name> joined #channel." is posted;
--   · a channel has at most one active link: creating a new one turns the old one off; it works for 14 days and can be
--     turned off (deactivated) at any time;
--   · only the SHA-256 hash of the link's secret is stored (seek.invite_token_hash), so the link is shown once, when it
--     is created. The app shows "A link is active · expires in N days · used N times" without it afterwards.
-- Safe to run more than once.
--
--   seek.space_links                         the links (read: the space's team, or the link's creator; no writes)
--   seek.create_space_link(space, can_invite) -> text   the space's team only; returns the secret
--   seek.active_space_link(space)            -> table   the active link's state (no secret), through RLS
--   seek.revoke_space_link(space)            -> void    team, or the active link's creator
--   seek.space_link_view(token)              -> table   same columns as space_invite_view (anyone with the link)
--   seek.accept_space_link(token)            -> uuid    signed in; joins with your own (confirmed) email

-- ---------------------------------------------------------------- links
create table if not exists seek.space_links (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references seek.client_spaces (id) on delete cascade,
  token_hash  text not null unique,                        -- sha256 (hex) of the secret in the link
  can_invite  boolean not null default true,               -- Post and invite / Only post, for people who join with it
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  revoked_at  timestamptz,
  uses        int not null default 0                       -- people who joined with it
);
create index if not exists space_links_space_idx on seek.space_links (space_id);

alter table seek.space_links enable row level security;
-- the agency's team sees its channels' links; a client sees the ones they made themselves
drop policy if exists "space links: team and creator read" on seek.space_links;
create policy "space links: team and creator read" on seek.space_links
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or created_by = (select auth.uid())
  );
-- no insert/update/delete policies: links are created, turned off and used only through the functions below
grant select on seek.space_links to authenticated;

-- ---------------------------------------------------------------- Create link
-- The space's team (any permission), or a client in it who may invite (their link is always "Post and invite", like
-- their email invitations). Turns off the channel's other active link, so there's only ever one. Returns the secret:
-- the only time it is visible.
create or replace function seek.create_space_link(p_space uuid, p_can_invite boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me      uuid := auth.uid();
  sp      seek.client_spaces;
  team    boolean;
  tok     text;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  select * into sp from seek.client_spaces where id = p_space;
  if sp.id is null or sp.status = 'closed' then
    raise exception 'This channel is no longer active';
  end if;
  -- only the agency shares links: a client creating one would turn off the link the agency already sent out
  -- (one active link per channel). Clients who can invite still invite their coworkers by email.
  team := p_space in (select seek.my_team_space_ids());
  if not team then
    raise exception 'Only the agency can share a link to this channel';
  end if;

  -- 64 hex characters (244 random bits) from two v4 UUIDs: core Postgres, so it doesn't depend on which schema
  -- pgcrypto lives in; matches the app's ^[A-Za-z0-9_-]{20,100}$
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  update seek.space_links set revoked_at = now()
   where space_id = p_space and revoked_at is null;
  insert into seek.space_links (space_id, token_hash, can_invite, created_by)
  values (p_space, seek.invite_token_hash(tok), coalesce(p_can_invite, true), me);
  return tok;
end;
$$;
revoke all on function seek.create_space_link(uuid, boolean) from public, anon;
grant execute on function seek.create_space_link(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- the active link's state
-- Security invoker: the RLS above decides who sees it (the team, or the client who made it). Never the secret.
create or replace function seek.active_space_link(p_space uuid)
returns table (id uuid, can_invite boolean, expires_at timestamptz, uses int, created_by uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select l.id, l.can_invite, l.expires_at, l.uses, l.created_by
    from seek.space_links l
   where l.space_id = p_space
     and l.revoked_at is null
     and l.expires_at > now()
   order by l.created_at desc
   limit 1;
$$;
revoke all on function seek.active_space_link(uuid) from public, anon;
grant execute on function seek.active_space_link(uuid) to authenticated;

-- ---------------------------------------------------------------- Deactivate link
-- The space's team, or whoever made the active link. It stops working at once; nobody already in is removed.
create or replace function seek.revoke_space_link(p_space uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  if p_space in (select seek.my_team_space_ids()) then
    update seek.space_links set revoked_at = now() where space_id = p_space and revoked_at is null;
    return;
  end if;
  if not exists (select 1 from seek.space_links l where l.space_id = p_space and l.revoked_at is null and l.created_by = me) then
    raise exception 'You can’t turn off this link';
  end if;
  update seek.space_links set revoked_at = now() where space_id = p_space and revoked_at is null and created_by = me;
end;
$$;
revoke all on function seek.revoke_space_link(uuid) from public, anon;
grant execute on function seek.revoke_space_link(uuid) to authenticated;

-- ---------------------------------------------------------------- the link's page (anyone with the link)
-- Same columns as space_invite_view, so the app shows both the same way: the email is '' (a link isn't for one
-- address), the inviter is the link's creator and there is no note. Status: pending, expired or revoked (a link is
-- never "accepted"). Nothing is returned for a wrong link.
create or replace function seek.space_link_view(p_token text)
returns table (
  status        text,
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
      when l.revoked_at is not null then 'revoked'
      when l.expires_at < now() then 'expired'
      else 'pending'
    end,
    ''::text,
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
    ''::text,
    l.can_invite,
    l.expires_at,
    (select count(*)::int from seek.client_team t where t.space_id = s.id)
      + (select count(*)::int from seek.client_people p where p.space_id = s.id and p.user_id is not null and p.removed_at is null)
  from seek.space_links l
  join seek.client_spaces s on s.id = l.space_id and s.status <> 'closed'
  join seek.workspaces w on w.id = s.workspace_id
  left join seek.profiles ip on ip.id = l.created_by
  left join auth.users iu on iu.id = l.created_by
  where l.token_hash = seek.invite_token_hash(p_token);
$$;
revoke all on function seek.space_link_view(text) from public;
grant execute on function seek.space_link_view(text) to anon, authenticated;

-- ---------------------------------------------------------------- Accept and Join Channel (link)
-- Signed in (the code screen confirmed the email). You join with your own account's email, as an approver, with the
-- link's permission; "<name> joined #channel." is posted unless you were already in. A member of the agency's team
-- (not a guest) is already in the channel: they just get its id back, and no client row is made for them.
-- Returns the channel (space) id.
create or replace function seek.accept_space_link(p_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  lnk      seek.space_links;
  me       uuid := auth.uid();
  my_email text;
  my_name  text;
  sp       seek.client_spaces;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  select * into lnk from seek.space_links where token_hash = seek.invite_token_hash(p_token) for update;
  if not found then
    raise exception 'This invitation link isn’t valid';
  end if;
  select * into sp from seek.client_spaces where id = lnk.space_id;
  if sp.id is null or sp.status = 'closed' then
    raise exception 'This channel is no longer active';
  end if;
  -- the agency's own team: nothing to join
  if lnk.space_id in (select seek.my_team_space_ids()) then
    return lnk.space_id;
  end if;
  -- already in: just open the channel (even if the link has since been turned off)
  if exists (select 1 from seek.client_people p where p.space_id = lnk.space_id and p.user_id = me and p.removed_at is null) then
    return lnk.space_id;
  end if;
  if lnk.revoked_at is not null then
    raise exception 'This link was turned off. Ask the person who shared it for a new one';
  end if;
  if lnk.expires_at < now() then
    raise exception 'This link has expired. Links are only active for 14 days';
  end if;
  select lower(u.email) into my_email from auth.users u where u.id = me;
  if coalesce(my_email, '') = '' then
    raise exception 'Sign in with an email address to join';
  end if;

  select coalesce(nullif(trim(p.name), ''), split_part(my_email, '@', 1)) into my_name from seek.profiles p where p.id = me;
  my_name := coalesce(my_name, split_part(my_email, '@', 1));

  insert into seek.client_people (space_id, email, name, role, user_id, invited_by, invited_at, joined_at, can_invite)
  values (lnk.space_id, my_email, my_name, 'approver', me, lnk.created_by, lnk.created_at, now(), lnk.can_invite)
  on conflict (space_id, email) do update
    set user_id = me,
        joined_at = coalesce(seek.client_people.joined_at, now()),
        removed_at = null,
        can_invite = excluded.can_invite,
        name = case when trim(seek.client_people.name) = '' then excluded.name else seek.client_people.name end;

  update seek.space_links set uses = uses + 1 where id = lnk.id;
  -- open email invitations to this channel for the same address are done too
  update seek.space_invites set accepted_at = now(), accepted_by = me
   where space_id = lnk.space_id and lower(email) = my_email and accepted_at is null and revoked_at is null;

  insert into seek.messages (space_id, lane, body, card)
  values (lnk.space_id, 'client', my_name || ' joined #' || seek.space_handle(sp.name, sp.project) || '.', jsonb_build_object('type', 'joined'));
  return lnk.space_id;
end;
$$;
revoke all on function seek.accept_space_link(text) from public, anon;
grant execute on function seek.accept_space_link(text) to authenticated;
