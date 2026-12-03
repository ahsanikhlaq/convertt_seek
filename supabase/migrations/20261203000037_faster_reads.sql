-- Seek · faster reads (same rules, computed once per query instead of once per row)
--
-- Why: row-level security called security-definer helpers (can_see_channel, is_dm_member, space_side, is_team,
-- is_member) once per row, and Postgres can't inline them; 45 policies used a bare auth.uid() (Supabase lint
-- "auth_rls_initplan"). Nobody can see or do anything they couldn't before: every rewritten condition below grants
-- exactly the same rows. Write policies (INSERT / UPDATE / DELETE WITH CHECK) keep their per-row helpers.
--
-- Safe to run more than once. The SQL Editor runs the whole file as one transaction, so it applies fully or not at all.
--
-- ---------------------------------------------------------------- 1. set helpers (computed once per statement)
--   seek.my_workspaces()        workspaces I'm a member of, any role              (= is_member)
--   seek.my_team_workspaces()   workspaces I'm a non-guest member of              (= is_team)
--   seek.my_channel_ids()       channels I can see                                (= can_see_channel)
--   seek.my_dm_ids()            DM threads I'm in                                 (= is_dm_member)
--   seek.my_team_space_ids()    client spaces whose workspace I'm on the team of  (= space_side = 'team')
--   seek.my_client_space_ids()  client spaces where I'm a client person (user_id = me, not removed)
--   space_side(sp) = 'client'  <=>  sp in my_client_space_ids() and sp not in my_team_space_ids()
--   space_side(sp) is not null <=>  sp in my_team_space_ids() or sp in my_client_space_ids()
--   "team or (X and side = 'client')"  ==  "team or (X and sp in client ids)"  (the "and not team" part is redundant
--   next to "team or ...", so it is dropped there; it is kept where there is no "team or" in front).
--
-- ---------------------------------------------------------------- 2. policies replaced (same name, cmd and roles)
--   workspaces       "workspaces: members read" (select)
--                    old: is_member(id)                       new: id in my_workspaces()
--   workspace_members "members: members read" (select)
--                    old: is_member(workspace_id)             new: workspace_id in my_workspaces()
--   profiles         "profiles: read self and teammates" (select)
--                    old: id = auth.uid() or exists(workspace_members mine join theirs on same workspace ...)
--                    new: id = (select auth.uid()) or id in (user_ids of workspace_members in my_workspaces())
--   profiles         "profiles: read people in your client spaces" (select)
--                    old: exists(client_people cp: cp.user_id = id and space_side(cp.space_id) is not null)
--                         or exists(client_team ct: ct.user_id = id and space_side(ct.space_id) = 'client')
--                    new: id in (client_people.user_id where space in team ids or client ids)
--                         or id in (client_team.user_id where space in client ids and not in team ids)
--   channels         "channels: read the ones you can see" (select)
--                    old: is_team(ws) and (not private or created_by = me or is_admin(ws) or exists(my channel_members row))
--                    new: id in my_channel_ids() or (created_by = me and workspace_id in my_team_workspaces())
--                    (my_channel_ids = team and (not private or admin or member); the only extra case the old
--                    policy allowed is "team and creator", kept explicitly so a channel you just made is returned)
--   channel_members  "channel members: read where you can see the channel" (select)
--                    old: can_see_channel(channel_id)         new: channel_id in my_channel_ids()
--   dm_threads       "dm threads: members read" (select)
--                    old: is_dm_member(id)                    new: id in my_dm_ids()
--   dm_members       "dm members: members read" (select)
--                    old: is_dm_member(thread_id)             new: thread_id in my_dm_ids()
--   messages         "messages: read where you belong" (select)
--                    old: (channel and can_see_channel) or (dm and is_dm_member)
--                         or (space and (side = 'team' or (lane = 'client' and side = 'client')))
--                    new: channel_id in my_channel_ids() or dm_id in my_dm_ids()
--                         or space_id in my_team_space_ids() or (lane = 'client' and space_id in my_client_space_ids())
--   reactions        "reactions: read on visible messages" (select): NOT replaced. It is exists(messages m where
--                    m.id = message_id) and the messages policy applied inside it is now set-based, so it gets
--                    faster without changing (see section 2).
--   client_spaces    "client spaces: team and its clients read" (select)
--                    old: space_side(id) is not null          new: workspace_id in my_team_workspaces() or id in my_client_space_ids()
--   client_people    "client people: both sides read" (select)
--                    old: space_side(space_id) is not null    new: space_id in team ids or client ids
--   client_team      "client team: both sides read" (select)
--                    old: space_side(space_id) is not null    new: space_id in team ids or client ids
--   client_team      "client team: team manages" (all)
--                    USING old: space_side(space_id) = 'team' new: space_id in my_team_space_ids()
--                    WITH CHECK unchanged (space_side(space_id) = 'team' and in_space_workspace(space_id, user_id))
--   client_steps     "client steps: read" (select)
--                    old: side(space) = 'team' or (side = 'client' and side(space) = 'client')
--                    new: space_id in team ids or (side = 'client' and space_id in client ids)
--   client_steps     "client steps: team manages" (all)
--                    USING old: space_side(space_id) = 'team' new: space_id in my_team_space_ids()
--                    WITH CHECK unchanged (space_side(space_id) = 'team')
--   decisions        "decisions: read where you can see the conversation" (select)   same rewrite as messages
--   tasks            "tasks: the team reads them" (select)
--                    old: is_team(workspace_id)               new: workspace_id in my_team_workspaces()
--   approvals        "approvals: the space reads them" (select)
--                    old: space_side(space_id) is not null    new: space_id in team ids or client ids
--   meetings         "meetings: the team, and clients for the ones sent to them" (select)
--                    old: side = 'team' or (send_to_client and side = 'client')
--                    new: space_id in team ids or (send_to_client and space_id in client ids)
--   canvases         "canvas: the channel reads it" (select)
--                    old: can_see_channel(channel_id)         new: channel_id in my_channel_ids()
--   channel_agents   "channel agents: read where you can see the channel" (select)    same as canvases
--   space_agents     "space agents: the team reads" (select)
--                    old: space_side(space_id) = 'team'       new: space_id in my_team_space_ids()
--   time_entries     "time entries: the space's team reads them" (select)            same as space_agents
--   space_invites    "team and sender read" (select)
--                    old: side = 'team' or invited_by = auth.uid()
--                    new: space_id in my_team_space_ids() or invited_by = (select auth.uid())
--   agent_settings   "agent settings: the team reads them" (select)
--                    old: is_team(workspace_id)               new: workspace_id in my_team_workspaces()
--   agent_log        "agent log: the team reads it" (select)  same as agent_settings
--   workspace_invites "invites: team reads" (select)          same as agent_settings
--   custom_emoji     "custom emoji: the workspace and its clients see them" (select)
--                    old: is_member(ws) or exists(client_spaces s join client_people p: s.workspace_id = ws,
--                         p.user_id = me, not removed)        (client_spaces / client_people RLS applied inside)
--                    new: ws in my_workspaces() or ws in (client_spaces.workspace_id where id in my_client_space_ids())
--
-- ---------------------------------------------------------------- 3. every other seek policy with a bare auth.uid()
--   auth.uid() -> (select auth.uid()) (and auth.jwt() likewise) via ALTER POLICY, which keeps name, command, roles
--   and permissive/restrictive. Same value, evaluated once per statement.
--
-- ---------------------------------------------------------------- 4–6. functions
--   seek.dm_list(p_ws uuid) -> table (thread_id uuid, other_id uuid, last_body text, last_at timestamptz, last_user uuid)  NEW
--   seek.space_unread_counts(p_ws uuid) -> table (space_id uuid, lane text, n int)   same output, index-friendly
--   seek.unread_counts(p_ws uuid) -> table (conv text, n int)                         same output, index-friendly
--
-- ---------------------------------------------------------------- 7–8. index and live updates
--   meetings_ws_starts_idx on meetings (workspace_id, starts_at) where cancelled_at is null
--   space_invites leaves the supabase_realtime publication (the app never subscribes to it)

-- ================================================================ 1. set helpers
create or replace function seek.my_workspaces()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.workspace_id
    from seek.workspace_members m
   where m.user_id = (select auth.uid());
$$;

create or replace function seek.my_team_workspaces()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.workspace_id
    from seek.workspace_members m
   where m.user_id = (select auth.uid())
     and m.role <> 'guest';
$$;

-- can_see_channel: is_team(ws) and (not private or is_admin(ws) or a channel_members row for me).
-- is_team and is_admin read the same (workspace, me) membership row, so one join covers both.
create or replace function seek.my_channel_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
    from seek.channels c
    join seek.workspace_members w
      on w.workspace_id = c.workspace_id
     and w.user_id = (select auth.uid())
     and w.role <> 'guest'
   where not c.private
      or w.role in ('owner', 'admin')
      or exists (select 1 from seek.channel_members cm where cm.channel_id = c.id and cm.user_id = (select auth.uid()));
$$;

create or replace function seek.my_dm_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.thread_id
    from seek.dm_members d
   where d.user_id = (select auth.uid());
$$;

-- space_side(sp) = 'team': the space's workspace has me as a non-guest member
create or replace function seek.my_team_space_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
    from seek.client_spaces s
    join seek.workspace_members w
      on w.workspace_id = s.workspace_id
     and w.user_id = (select auth.uid())
     and w.role <> 'guest';
$$;

-- a client person in the space (NB: space_side says 'team' instead when I'm also on that workspace's team)
create or replace function seek.my_client_space_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.space_id
    from seek.client_people p
   where p.user_id = (select auth.uid())
     and p.removed_at is null;
$$;

revoke all on function seek.my_workspaces() from public, anon;
revoke all on function seek.my_team_workspaces() from public, anon;
revoke all on function seek.my_channel_ids() from public, anon;
revoke all on function seek.my_dm_ids() from public, anon;
revoke all on function seek.my_team_space_ids() from public, anon;
revoke all on function seek.my_client_space_ids() from public, anon;
grant execute on function seek.my_workspaces() to authenticated;
grant execute on function seek.my_team_workspaces() to authenticated;
grant execute on function seek.my_channel_ids() to authenticated;
grant execute on function seek.my_dm_ids() to authenticated;
grant execute on function seek.my_team_space_ids() to authenticated;
grant execute on function seek.my_client_space_ids() to authenticated;

-- ================================================================ 2. read policies
-- ---------------------------------------------------------------- workspaces and members
drop policy if exists "workspaces: members read" on seek.workspaces;
create policy "workspaces: members read" on seek.workspaces
  for select to authenticated
  using (id in (select seek.my_workspaces()));

drop policy if exists "members: members read" on seek.workspace_members;
create policy "members: members read" on seek.workspace_members
  for select to authenticated
  using (workspace_id in (select seek.my_workspaces()));

-- ---------------------------------------------------------------- profiles
drop policy if exists "profiles: read self and teammates" on seek.profiles;
create policy "profiles: read self and teammates" on seek.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or id in (
      select theirs.user_id
        from seek.workspace_members theirs
       where theirs.workspace_id in (select seek.my_workspaces())
    )
  );

drop policy if exists "profiles: read people in your client spaces" on seek.profiles;
create policy "profiles: read people in your client spaces" on seek.profiles
  for select to authenticated
  using (
    id in (
      select cp.user_id
        from seek.client_people cp
       where cp.space_id in (select seek.my_team_space_ids())
          or cp.space_id in (select seek.my_client_space_ids())
    )
    or id in (
      select ct.user_id
        from seek.client_team ct
       where ct.space_id in (select seek.my_client_space_ids())
         and ct.space_id not in (select seek.my_team_space_ids())  -- never null: client_spaces.id
    )
  );

-- ---------------------------------------------------------------- channels
drop policy if exists "channels: read the ones you can see" on seek.channels;
create policy "channels: read the ones you can see" on seek.channels
  for select to authenticated
  using (
    id in (select seek.my_channel_ids())
    or (created_by = (select auth.uid()) and workspace_id in (select seek.my_team_workspaces()))
  );

drop policy if exists "channel members: read where you can see the channel" on seek.channel_members;
create policy "channel members: read where you can see the channel" on seek.channel_members
  for select to authenticated
  using (channel_id in (select seek.my_channel_ids()));

drop policy if exists "canvas: the channel reads it" on seek.canvases;
create policy "canvas: the channel reads it" on seek.canvases
  for select to authenticated
  using (channel_id in (select seek.my_channel_ids()));

drop policy if exists "channel agents: read where you can see the channel" on seek.channel_agents;
create policy "channel agents: read where you can see the channel" on seek.channel_agents
  for select to authenticated
  using (channel_id in (select seek.my_channel_ids()));

-- ---------------------------------------------------------------- DMs
drop policy if exists "dm threads: members read" on seek.dm_threads;
create policy "dm threads: members read" on seek.dm_threads
  for select to authenticated
  using (id in (select seek.my_dm_ids()));

drop policy if exists "dm members: members read" on seek.dm_members;
create policy "dm members: members read" on seek.dm_members
  for select to authenticated
  using (thread_id in (select seek.my_dm_ids()));

-- ---------------------------------------------------------------- messages and reactions
drop policy if exists "messages: read where you belong" on seek.messages;
create policy "messages: read where you belong" on seek.messages
  for select to authenticated
  using (
    channel_id in (select seek.my_channel_ids())
    or dm_id in (select seek.my_dm_ids())
    or space_id in (select seek.my_team_space_ids())
    or (lane = 'client' and space_id in (select seek.my_client_space_ids()))
  );

-- reactions: "reactions: read on visible messages" is deliberately left as it is:
--   exists (select 1 from seek.messages m where m.id = message_id)
-- Its cost was the messages policy applied inside it, which is now set-based (above). Kept as a primary-key lookup
-- per reaction it stays cheap for the app's ".in('message_id', <=400 ids)" read; "message_id in (select m.id from
-- seek.messages m)" would instead list every message the reader can see on each query.

drop policy if exists "decisions: read where you can see the conversation" on seek.decisions;
create policy "decisions: read where you can see the conversation" on seek.decisions
  for select to authenticated
  using (
    channel_id in (select seek.my_channel_ids())
    or dm_id in (select seek.my_dm_ids())
    or space_id in (select seek.my_team_space_ids())
    or (lane = 'client' and space_id in (select seek.my_client_space_ids()))
  );

-- ---------------------------------------------------------------- client spaces
drop policy if exists "client spaces: team and its clients read" on seek.client_spaces;
create policy "client spaces: team and its clients read" on seek.client_spaces
  for select to authenticated
  using (
    workspace_id in (select seek.my_team_workspaces())
    or id in (select seek.my_client_space_ids())
  );

drop policy if exists "client people: both sides read" on seek.client_people;
create policy "client people: both sides read" on seek.client_people
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or space_id in (select seek.my_client_space_ids())
  );

drop policy if exists "client team: both sides read" on seek.client_team;
create policy "client team: both sides read" on seek.client_team
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or space_id in (select seek.my_client_space_ids())
  );

-- USING is set-based; WITH CHECK is exactly the one from 20261126000033_team_fixes.sql
drop policy if exists "client team: team manages" on seek.client_team;
create policy "client team: team manages" on seek.client_team
  for all to authenticated
  using (space_id in (select seek.my_team_space_ids()))
  with check (seek.space_side(space_id) = 'team' and seek.in_space_workspace(space_id, user_id));

drop policy if exists "client steps: read" on seek.client_steps;
create policy "client steps: read" on seek.client_steps
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or (side = 'client' and space_id in (select seek.my_client_space_ids()))
  );

-- USING is set-based; WITH CHECK is exactly the one from 20261111000006_client_spaces.sql
drop policy if exists "client steps: team manages" on seek.client_steps;
create policy "client steps: team manages" on seek.client_steps
  for all to authenticated
  using (space_id in (select seek.my_team_space_ids()))
  with check (seek.space_side(space_id) = 'team');

drop policy if exists "approvals: the space reads them" on seek.approvals;
create policy "approvals: the space reads them" on seek.approvals
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or space_id in (select seek.my_client_space_ids())
  );

drop policy if exists "meetings: the team, and clients for the ones sent to them" on seek.meetings;
create policy "meetings: the team, and clients for the ones sent to them" on seek.meetings
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or (send_to_client and space_id in (select seek.my_client_space_ids()))
  );

drop policy if exists "space agents: the team reads" on seek.space_agents;
create policy "space agents: the team reads" on seek.space_agents
  for select to authenticated
  using (space_id in (select seek.my_team_space_ids()));

drop policy if exists "time entries: the space's team reads them" on seek.time_entries;
create policy "time entries: the space's team reads them" on seek.time_entries
  for select to authenticated
  using (space_id in (select seek.my_team_space_ids()));

drop policy if exists "team and sender read" on seek.space_invites;
create policy "team and sender read" on seek.space_invites
  for select to authenticated
  using (
    space_id in (select seek.my_team_space_ids())
    or invited_by = (select auth.uid())
  );

-- ---------------------------------------------------------------- team-only workspace tables
drop policy if exists "tasks: the team reads them" on seek.tasks;
create policy "tasks: the team reads them" on seek.tasks
  for select to authenticated
  using (workspace_id in (select seek.my_team_workspaces()));

drop policy if exists "agent settings: the team reads them" on seek.agent_settings;
create policy "agent settings: the team reads them" on seek.agent_settings
  for select to authenticated
  using (workspace_id in (select seek.my_team_workspaces()));

drop policy if exists "agent log: the team reads it" on seek.agent_log;
create policy "agent log: the team reads it" on seek.agent_log
  for select to authenticated
  using (workspace_id in (select seek.my_team_workspaces()));

drop policy if exists "invites: team reads" on seek.workspace_invites;
create policy "invites: team reads" on seek.workspace_invites
  for select to authenticated
  using (workspace_id in (select seek.my_team_workspaces()));

-- ---------------------------------------------------------------- custom emoji
-- (client_spaces RLS applies inside the subquery, as it did before; a space in my client ids always passes it)
drop policy if exists "custom emoji: the workspace and its clients see them" on seek.custom_emoji;
create policy "custom emoji: the workspace and its clients see them" on seek.custom_emoji
  for select to authenticated
  using (
    workspace_id in (select seek.my_workspaces())
    or workspace_id in (
      select s.workspace_id
        from seek.client_spaces s
       where s.id in (select seek.my_client_space_ids())
    )
  );

-- ================================================================ 3. auth.uid() / auth.jwt() once per statement
-- pg_policies prints "(select auth.uid())" as "( SELECT auth.uid() AS uid)". Those are masked first so they are never
-- wrapped twice, then every bare call is wrapped, then the masks are restored. The search path is emptied while this
-- runs, so the printed expressions are fully schema-qualified and re-parse to exactly the same thing.
do $$
declare
  p          record;
  old_path   text := current_setting('search_path');
  new_qual   text;
  new_check  text;
  changed    int := 0;
begin
  perform set_config('search_path', '', true);
  for p in
    select pol.schemaname, pol.tablename, pol.policyname, pol.qual, pol.with_check
      from pg_catalog.pg_policies pol
     where pol.schemaname = 'seek'
       and (coalesce(pol.qual, '') ~* 'auth\.(uid|jwt)\(\)' or coalesce(pol.with_check, '') ~* 'auth\.(uid|jwt)\(\)')
  loop
    -- mask the calls that are already wrapped (null stays null)
    new_qual := regexp_replace(regexp_replace(p.qual,
                  '\(\s*select\s+auth\.uid\(\)(\s+as\s+uid)?\s*\)', '__SEEK_UID__', 'gi'),
                  '\(\s*select\s+auth\.jwt\(\)(\s+as\s+jwt)?\s*\)', '__SEEK_JWT__', 'gi');
    new_check := regexp_replace(regexp_replace(p.with_check,
                  '\(\s*select\s+auth\.uid\(\)(\s+as\s+uid)?\s*\)', '__SEEK_UID__', 'gi'),
                  '\(\s*select\s+auth\.jwt\(\)(\s+as\s+jwt)?\s*\)', '__SEEK_JWT__', 'gi');

    -- nothing bare left in this policy
    if coalesce(new_qual, '') !~* 'auth\.(uid|jwt)\(\)' and coalesce(new_check, '') !~* 'auth\.(uid|jwt)\(\)' then
      continue;
    end if;

    -- wrap the bare calls, then put the masked ones back (wrapped)
    new_qual := replace(replace(
                  regexp_replace(regexp_replace(new_qual, 'auth\.uid\(\)', '(select auth.uid())', 'gi'),
                                 'auth\.jwt\(\)', '(select auth.jwt())', 'gi'),
                  '__SEEK_UID__', '(select auth.uid())'), '__SEEK_JWT__', '(select auth.jwt())');
    new_check := replace(replace(
                  regexp_replace(regexp_replace(new_check, 'auth\.uid\(\)', '(select auth.uid())', 'gi'),
                                 'auth\.jwt\(\)', '(select auth.jwt())', 'gi'),
                  '__SEEK_UID__', '(select auth.uid())'), '__SEEK_JWT__', '(select auth.jwt())');

    if new_qual is not null and new_check is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, new_qual, new_check);
    elsif new_qual is not null then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, new_qual);
    else
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, new_check);
    end if;
    changed := changed + 1;
  end loop;
  perform set_config('search_path', old_path, true);
  raise notice 'faster_reads: wrapped auth.uid()/auth.jwt() in % policies', changed;
end $$;

-- ================================================================ 4. the DM list in one call
-- One row per DM thread I'm in within the workspace: the other person (DMs are always two people, made by open_dm;
-- other_id is null if the other account was deleted) and the newest top-level message (null when it's empty).
-- Newest conversation first. Messages have no soft delete, so every message counts.
create or replace function seek.dm_list(p_ws uuid)
returns table (thread_id uuid, other_id uuid, last_body text, last_at timestamptz, last_user uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, o.user_id, lm.body, lm.created_at, lm.user_id
    from seek.dm_members mine
    join seek.dm_threads t on t.id = mine.thread_id and t.workspace_id = p_ws
    left join lateral (
      select d.user_id
        from seek.dm_members d
       where d.thread_id = t.id and d.user_id <> mine.user_id
       order by d.user_id
       limit 1
    ) o on true
    left join lateral (
      select x.body, x.created_at, x.user_id
        from seek.messages x
       where x.dm_id = t.id and x.parent_id is null
       order by x.created_at desc
       limit 1
    ) lm on true
   where mine.user_id = (select auth.uid())
   order by lm.created_at desc nulls last, t.created_at desc;
$$;
revoke all on function seek.dm_list(uuid) from public, anon;
grant execute on function seek.dm_list(uuid) to authenticated;

-- ================================================================ 5. unread counts in client spaces (team)
-- Same rules and output as 20261126000033_team_fixes.sql: team members of p_ws only (clients get no rows); open
-- spaces of p_ws; messages that are top-level and not mine (agent messages count); since my read position for
-- 'sp:<space>:<lane>', else since I joined the workspace. Only (space, lane) pairs with at least one unread.
-- Now one count per space × lane, each an index range on messages (space_id, lane, created_at).
create or replace function seek.space_unread_counts(p_ws uuid)
returns table (space_id uuid, lane text, n int)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select auth.uid() as id),
  joined as (
    select m.joined_at from seek.workspace_members m, me
     where m.workspace_id = p_ws and m.user_id = me.id and m.role <> 'guest'
  )
  select s.id, l.lane, u.cnt
    from seek.client_spaces s
   cross join me
   cross join joined j
   cross join (values ('client'::text), ('team'::text)) as l (lane)
    left join seek.reads r on r.user_id = me.id and r.conv = 'sp:' || s.id || ':' || l.lane
   cross join lateral (
     select count(*)::int as cnt
       from seek.messages x
      where x.space_id = s.id
        and x.lane = l.lane
        and x.parent_id is null
        and x.user_id is distinct from me.id
        and x.created_at > coalesce(r.last_read_at, j.joined_at, now())
   ) u
   where s.workspace_id = p_ws
     and s.status <> 'closed'
     and u.cnt > 0;
$$;
revoke all on function seek.space_unread_counts(uuid) from public, anon;
grant execute on function seek.space_unread_counts(uuid) to authenticated;

-- ================================================================ 6. unread counts in channels and DMs
-- Same rules and output as 20261112000007_org_channels_chat.sql: channels of p_ws I can see (count from my read
-- position, else from when I joined the workspace); my DMs in p_ws (from my read position, else everything);
-- top-level messages by someone else (user_id <> me, so agent messages without an author don't count, as before).
-- Only conversations with at least one unread. One count per conversation on the (channel_id | dm_id, created_at)
-- indexes; channel visibility is one set lookup instead of can_see_channel() per channel.
create or replace function seek.unread_counts(p_ws uuid)
returns table (conv text, n int)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select auth.uid() as id),
  joined as (select m.joined_at from seek.workspace_members m, me where m.workspace_id = p_ws and m.user_id = me.id)
  select 'ch:' || c.id, u.cnt
    from seek.channels c
   cross join me
    left join seek.reads r on r.user_id = me.id and r.conv = 'ch:' || c.id
   cross join lateral (
     select count(*)::int as cnt
       from seek.messages x
      where x.channel_id = c.id
        and x.parent_id is null
        and x.user_id <> me.id
        and x.created_at > coalesce(r.last_read_at, (select jn.joined_at from joined jn), now())
   ) u
   where c.workspace_id = p_ws
     and c.id in (select seek.my_channel_ids())
     and u.cnt > 0
  union all
  select 'dm:' || d.thread_id, u.cnt
    from seek.dm_members d
   cross join me
    join seek.dm_threads t on t.id = d.thread_id and t.workspace_id = p_ws
    left join seek.reads r on r.user_id = me.id and r.conv = 'dm:' || d.thread_id
   cross join lateral (
     select count(*)::int as cnt
       from seek.messages x
      where x.dm_id = d.thread_id
        and x.parent_id is null
        and x.user_id <> me.id
        and x.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
   ) u
   where d.user_id = me.id
     and u.cnt > 0;
$$;
revoke all on function seek.unread_counts(uuid) from public, anon;
grant execute on function seek.unread_counts(uuid) to authenticated;

-- ================================================================ 7. indexes
-- upcoming meetings per workspace (the app only ever lists meetings that aren't cancelled)
create index if not exists meetings_ws_starts_idx on seek.meetings (workspace_id, starts_at) where cancelled_at is null;
-- (every other lookup above already has an index: reads pkey (user_id, conv), dm_members pkey + user idx,
--  workspace_members pkey + user idx, channel_members pkey + user idx, client_people user idx, client_spaces ws idx,
--  channels (workspace_id, name), messages (channel_id, created_at) / (dm_id, created_at) / (space_id, lane, created_at))

-- ================================================================ 8. live updates
-- nobody subscribes to space_invites (the People tab reads it on demand), so its changes needn't be checked against
-- everyone's permissions
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'seek' and tablename = 'space_invites') then
    alter publication supabase_realtime drop table seek.space_invites;
  end if;
end $$;

analyze seek.messages;
analyze seek.reads;

-- ================================================================ 9. checking it (run by hand, not part of the migration)
-- Replace <uuid> with a real person's id, <ws> with their workspace, <channel> with a channel they can see.
-- Each block runs in its own transaction so the role and claims reset afterwards.
--
-- -- what changed
-- select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'seek' order by 1, 2;
-- -- should return no rows (no bare auth.uid() left)
-- select tablename, policyname from pg_policies
--  where schemaname = 'seek'
--    and (regexp_replace(coalesce(qual, '') || coalesce(with_check, ''), '\(\s*SELECT\s+auth\.uid\(\)\s+AS\s+uid\)', '', 'gi') ~ 'auth\.uid\(\)');
--
-- begin;
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}';
--   explain (analyze, buffers)
--     select id, user_id, parent_id, body, created_at from seek.messages
--      where channel_id = '<channel>' and parent_id is null
--      order by created_at desc limit 50;
--   explain (analyze, buffers) select * from seek.dm_list('<ws>');
--   explain (analyze, buffers) select * from seek.space_unread_counts('<ws>');
--   explain (analyze, buffers) select * from seek.unread_counts('<ws>');
--   select * from seek.dm_list('<ws>');
--   select * from seek.space_unread_counts('<ws>');
--   select * from seek.unread_counts('<ws>');
--   select count(*) from seek.messages;            -- compare with the same count taken before the migration
--   select count(*) from seek.reactions;
--   select count(*) from seek.profiles;
-- rollback;
--
-- -- then run supabase/tests/security_rules.sql: it should still say "RESULT: 35 passed, 0 failed".
