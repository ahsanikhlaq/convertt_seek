-- Seek · Convertt Space integration (communication only)
--   Space (the HR app) tells Seek who works at the company and which teams and projects exist; Seek keeps one
--   workspace and its channels in step. Space never touches Seek's tables: it sends signed events to the seek-space
--   edge function, which calls seek.space_apply() below with the service role.
--   · member.joined / member.updated: the person is on the linked workspace (so in #general). Someone without a Seek
--     account yet gets an invite, taken up when they first sign in with that email.
--   · member.left: off the workspace, and so off every channel (seek.team_member_channels does that).
--   · group.upserted: a team's or project's private channel, created on first sight, renamed with the group, its
--     members exactly the people Space lists (people not on Seek yet get the channel through their invite).
--   · group.archived: the channel stays, with its history, marked archived.
--   Every event has a unique id, kept in seek.space_events, so a repeat changes nothing.
--   seek.space_apply(ev, dry => true) does all the work and then undoes it, and says what it would have done.

-- ---------------------------------------------------------------- tables (service role only: RLS on, no policies)
-- the one workspace Space feeds (one row)
create table if not exists seek.space_link (
  workspace_id  uuid primary key references seek.workspaces (id) on delete cascade,
  created_at    timestamptz not null default now()
);
create unique index if not exists space_link_one_row on seek.space_link ((true));

create table if not exists seek.space_events (
  id           text primary key check (char_length(id) between 1 and 200),
  type         text not null,
  received_at  timestamptz not null default now()
);

create table if not exists seek.space_groups (
  workspace_id  uuid not null references seek.workspaces (id) on delete cascade,
  group_id      text not null check (char_length(group_id) between 1 and 200),
  kind          text not null check (kind in ('team', 'project')),
  channel_id    uuid not null unique references seek.channels (id) on delete cascade,
  archived_at   timestamptz,
  primary key (workspace_id, group_id)
);

alter table seek.space_link enable row level security;
alter table seek.space_events enable row level security;
alter table seek.space_groups enable row level security;

-- ---------------------------------------------------------------- helpers
-- a group's name as a channel name: lowercase, dashes, at most 34 characters (room for -NN), never "general"
create or replace function seek.space_slug(label text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case s when '' then 'group' when 'general' then 'general-team' else s end
    from (select trim(both '-' from left(trim(both '-' from regexp_replace(lower(coalesce(label, '')), '[^a-z0-9]+', '-', 'g')), 34)) as s) t;
$$;

-- a free channel name in this workspace for that label (the slug, or the slug with -2, -3 …)
create or replace function seek.space_channel_name(ws uuid, label text, keep uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  base text := seek.space_slug(label);
  cand text;
  i int := 1;
begin
  cand := base;
  while exists (select 1 from seek.channels c where c.workspace_id = ws and c.name = cand and c.id is distinct from keep) loop
    i := i + 1;
    cand := base || '-' || i;
  end loop;
  return cand;
end;
$$;

-- names and titles set in Seek win; Space only fills blanks
create or replace function seek.space_fill_profile(uid uuid, d jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update seek.profiles p set
    name = case when p.name = '' and coalesce(d->>'name', '') <> '' then left(d->>'name', 80) else p.name end,
    title = case when p.title = '' and coalesce(d->>'title', '') <> '' then left(d->>'title', 80) else p.title end
  where p.id = uid;
$$;

-- ---------------------------------------------------------------- one event
create or replace function seek.space_apply_event(ws uuid, ev jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  typ     text := ev->>'type';
  d       jsonb := coalesce(ev->'data', '{}'::jsonb);
  owner   uuid := (select w.created_by from seek.workspaces w where w.id = ws);
  em      text;
  uid     uuid;
  gid     text;
  ch      uuid;
  ch_name text;
  is_new  boolean;
  want    text;
  emails  text[];
  added   int := 0;
  removed int := 0;
  invited int := 0;
  inv     record;
begin
  -- ---------------------------------------------------------- people
  if typ in ('member.joined', 'member.updated') then
    em := lower(trim(d->>'email'));
    if em is null or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_request: data.email'; end if;
    select u.id into uid from auth.users u where lower(u.email) = em;
    if uid is null then
      insert into seek.workspace_invites (workspace_id, email, role, invited_by)
      values (ws, em, 'member', owner)
      on conflict (workspace_id, email) do update set accepted_at = null
        where seek.workspace_invites.accepted_at is not null;
      return jsonb_build_object('person', em, 'result', 'invited: joins on first sign-in');
    end if;
    if exists (select 1 from seek.workspace_members m where m.workspace_id = ws and m.user_id = uid) then
      perform seek.space_fill_profile(uid, d);
      return jsonb_build_object('person', em, 'result', 'already on the workspace');
    end if;
    insert into seek.workspace_members (workspace_id, user_id, role) values (ws, uid, 'member') on conflict do nothing;
    -- channels Space gave them before they were on the workspace
    for inv in select * from seek.workspace_invites i where i.workspace_id = ws and lower(i.email) = em and i.accepted_at is null loop
      insert into seek.channel_members (channel_id, user_id, added_by)
      select c.id, uid, null from seek.channels c where c.id = any (inv.channels) and c.workspace_id = ws
      on conflict do nothing;
      update seek.workspace_invites set accepted_at = now() where id = inv.id;
    end loop;
    perform seek.space_fill_profile(uid, d);
    return jsonb_build_object('person', em, 'result', 'added to the workspace and #general');
  end if;

  if typ = 'member.left' then
    em := lower(trim(d->>'email'));
    if em is null or em = '' then raise exception 'bad_request: data.email'; end if;
    delete from seek.workspace_invites i where i.workspace_id = ws and lower(i.email) = em and i.accepted_at is null;
    select u.id into uid from auth.users u where lower(u.email) = em;
    if uid is null then return jsonb_build_object('person', em, 'result', 'invite withdrawn'); end if;
    -- the workspace owner is never removed from here
    delete from seek.workspace_members m where m.workspace_id = ws and m.user_id = uid and m.role <> 'owner';
    if found then return jsonb_build_object('person', em, 'result', 'removed from the workspace and its channels'); end if;
    return jsonb_build_object('person', em, 'result', 'not on the workspace (or its owner): nothing changed');
  end if;

  -- ---------------------------------------------------------- teams and projects
  if typ = 'group.upserted' then
    gid := d->>'group_id';
    if gid is null or gid = '' then raise exception 'bad_request: data.group_id'; end if;
    if coalesce(d->>'kind', '') not in ('team', 'project') then raise exception 'bad_request: data.kind'; end if;
    if coalesce(trim(d->>'name'), '') = '' then raise exception 'bad_request: data.name'; end if;
    if jsonb_typeof(d->'members') is distinct from 'array' then raise exception 'bad_request: data.members'; end if;
    select array_agg(distinct lower(trim(x))) into emails from jsonb_array_elements_text(d->'members') x where trim(x) <> '';
    emails := coalesce(emails, '{}');

    select g.channel_id, c.name into ch, ch_name
      from seek.space_groups g join seek.channels c on c.id = g.channel_id
     where g.workspace_id = ws and g.group_id = gid;
    is_new := ch is null;
    if is_new then
      insert into seek.channels (workspace_id, name, description, created_by, private)
      values (ws, seek.space_channel_name(ws, d->>'name', null),
              left(coalesce(nullif(d->>'description', ''), initcap(d->>'kind') || ' group from Convertt Space'), 250), null, true)
      returning id into ch;
      insert into seek.space_groups (workspace_id, group_id, kind, channel_id) values (ws, gid, d->>'kind', ch);
    else
      update seek.space_groups set kind = d->>'kind', archived_at = null where workspace_id = ws and group_id = gid;
      -- renamed in Space: rename here, unless the channel's name already comes from the same words
      want := seek.space_slug(d->>'name');
      if ch_name !~ ('^' || want || '(-[0-9]+)?$') then
        update seek.channels set name = seek.space_channel_name(ws, d->>'name', ch) where id = ch;
      end if;
    end if;

    -- members: exactly the people Space lists who are on the workspace
    insert into seek.channel_members (channel_id, user_id, added_by)
    select ch, m.user_id, null
      from seek.workspace_members m join auth.users u on u.id = m.user_id
     where m.workspace_id = ws and m.role <> 'guest' and lower(u.email) = any (emails)
    on conflict do nothing;
    get diagnostics added = row_count;
    delete from seek.channel_members cm
     where cm.channel_id = ch
       and not exists (select 1 from auth.users u where u.id = cm.user_id and lower(u.email) = any (emails));
    get diagnostics removed = row_count;
    -- people not on Seek yet: the channel goes with their invite (one is made if Space hadn't sent member.joined)
    for em in
      select e from unnest(emails) e
       where not exists (select 1 from seek.workspace_members m join auth.users u on u.id = m.user_id
                          where m.workspace_id = ws and lower(u.email) = e)
    loop
      insert into seek.workspace_invites (workspace_id, email, role, invited_by, channels)
      values (ws, em, 'member', owner, array[ch])
      on conflict (workspace_id, email) do update
        set channels = case when ch = any (seek.workspace_invites.channels) then seek.workspace_invites.channels
                            else array_append(seek.workspace_invites.channels, ch) end,
            accepted_at = null;
      invited := invited + 1;
    end loop;
    -- and off the invites of people Space no longer lists
    update seek.workspace_invites i set channels = array_remove(i.channels, ch)
     where i.workspace_id = ws and i.accepted_at is null and ch = any (i.channels) and not (lower(i.email) = any (emails));

    return jsonb_build_object('group', gid, 'channel', (select c.name from seek.channels c where c.id = ch),
      'result', case when is_new then 'channel created' else 'channel updated' end,
      'members_added', added, 'members_removed', removed, 'waiting_for_first_sign_in', invited);
  end if;

  if typ = 'group.archived' then
    gid := d->>'group_id';
    if gid is null or gid = '' then raise exception 'bad_request: data.group_id'; end if;
    select g.channel_id into ch from seek.space_groups g where g.workspace_id = ws and g.group_id = gid;
    if ch is null then return jsonb_build_object('group', gid, 'result', 'unknown group: nothing changed'); end if;
    update seek.space_groups set archived_at = coalesce(archived_at, now()) where workspace_id = ws and group_id = gid;
    update seek.channels set description = left('Archived in Convertt Space on ' || to_char(now(), 'DD Mon YYYY'), 250) where id = ch;
    return jsonb_build_object('group', gid, 'result', 'archived: channel and history kept');
  end if;

  raise exception 'bad_request: unknown type %', typ;
end;
$$;

-- ---------------------------------------------------------------- entry point (the edge function calls this)
create or replace function seek.space_apply(ev jsonb, dry boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ws  uuid := (select l.workspace_id from seek.space_link l limit 1);
  res jsonb;
begin
  if ws is null then return jsonb_build_object('ok', false, 'error', 'not_linked'); end if;
  if coalesce(ev->>'v', '') <> '1' then return jsonb_build_object('ok', false, 'error', 'bad_request: v must be 1'); end if;
  if coalesce(ev->>'id', '') = '' or coalesce(ev->>'type', '') = '' then
    return jsonb_build_object('ok', false, 'error', 'bad_request: id and type are required');
  end if;
  begin
    insert into seek.space_events (id, type) values (ev->>'id', ev->>'type') on conflict do nothing;
    if not found then
      res := jsonb_build_object('ok', true, 'duplicate', true);
    else
      res := jsonb_build_object('ok', true) || seek.space_apply_event(ws, ev);
    end if;
    -- a test run: everything above is undone
    if dry then raise exception 'seek_dry_run'; end if;
  exception when others then
    if sqlerrm = 'seek_dry_run' then
      return jsonb_build_object('ok', true, 'test', true, 'would', res - 'ok');
    end if;
    if sqlerrm like 'bad_request:%' then return jsonb_build_object('ok', false, 'error', sqlerrm); end if;
    raise;
  end;
  return res;
end;
$$;

-- ---------------------------------------------------------------- unread count for Space's badge
-- Unread messages in the linked workspace's channels and DMs for one person, and how many of them mention them.
create or replace function seek.space_unread_for(p_email text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ws as (select l.workspace_id as id from seek.space_link l limit 1),
  me as (
    select u.id, m.joined_at
      from auth.users u
      join seek.workspace_members m on m.user_id = u.id and m.workspace_id = (select id from ws)
     where lower(u.email) = lower(trim(p_email))
  ),
  unread as (
    select x.body, me.id as me_id
      from me
      join seek.channel_members cm on cm.user_id = me.id
      join seek.channels c on c.id = cm.channel_id and c.workspace_id = (select id from ws)
      left join seek.reads r on r.user_id = me.id and r.conv = 'ch:' || c.id
      join seek.messages x on x.channel_id = c.id and x.parent_id is null and x.user_id <> me.id
                          and x.created_at > coalesce(r.last_read_at, me.joined_at)
    union all
    select x.body, me.id
      from me
      join seek.dm_members d on d.user_id = me.id
      join seek.dm_threads t on t.id = d.thread_id and t.workspace_id = (select id from ws)
      left join seek.reads r on r.user_id = me.id and r.conv = 'dm:' || d.thread_id
      join seek.messages x on x.dm_id = d.thread_id and x.parent_id is null and x.user_id <> me.id
                          and x.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
  )
  select jsonb_build_object(
    'unread', (select count(*) from unread),
    'mentions', (select count(*) from unread u
                  where coalesce(u.body, '') like '%<@' || u.me_id::text || '>%' or coalesce(u.body, '') like '%@everyone%'));
$$;

-- ---------------------------------------------------------------- opening a Space group's chat from Space
-- For the signed-in person: the channel of a Space team or project, if they can see it.
create or replace function seek.space_group_channel(p_group text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select g.channel_id
    from seek.space_groups g
   where g.group_id = p_group
     and g.workspace_id = (select l.workspace_id from seek.space_link l limit 1)
     and g.channel_id in (select seek.my_channel_ids());
$$;

revoke all on function seek.space_slug(text) from public, anon, authenticated;
revoke all on function seek.space_channel_name(uuid, text, uuid) from public, anon, authenticated;
revoke all on function seek.space_fill_profile(uuid, jsonb) from public, anon, authenticated;
revoke all on function seek.space_apply_event(uuid, jsonb) from public, anon, authenticated;
revoke all on function seek.space_apply(jsonb, boolean) from public, anon, authenticated;
revoke all on function seek.space_unread_for(text) from public, anon, authenticated;
revoke all on function seek.space_group_channel(text) from public, anon;
grant execute on function seek.space_apply(jsonb, boolean) to service_role;
grant execute on function seek.space_unread_for(text) to service_role;
grant execute on function seek.space_group_channel(text) to authenticated;
