-- Client spaces belong to the people put on them.
--
-- Before: anyone on the agency's team (any non-guest workspace member) could open every client space, write in it
-- and change who was on it, and any of them could onboard a new client.
-- Now:
--   * onboarding a client (create_client_space) is for the workspace's owners and admins;
--   * adding or removing team members on a client (client_team) is for owners and admins;
--   * on the agency's side a client space is open to the owners and admins, and to the members put on it
--     (client_team). Everyone else on the team no longer sees it, its messages, files, approvals or meetings.
-- Clients themselves are unchanged.
--
-- space_side() and my_team_space_ids() are the two checks every client-space policy and function uses, so changing
-- them changes access everywhere at once.

-- ---------------------------------------------------------------- 1. who is "the team" of a client space
create or replace function seek.space_side(sp uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1
        from seek.client_spaces s
        join seek.workspace_members w
          on w.workspace_id = s.workspace_id
         and w.user_id = auth.uid()
         and w.role <> 'guest'
       where s.id = sp
         and (w.role in ('owner', 'admin')
              or exists (select 1 from seek.client_team t where t.space_id = sp and t.user_id = auth.uid()))
    ) then 'team'
    when exists (select 1 from seek.client_people p where p.space_id = sp and p.user_id = auth.uid() and p.removed_at is null) then 'client'
  end;
$$;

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
     and w.role <> 'guest'
   where w.role in ('owner', 'admin')
      or exists (select 1 from seek.client_team t where t.space_id = s.id and t.user_id = (select auth.uid()));
$$;

-- the list of client spaces: only the ones you're on (or all of them, for owners and admins), and your own as a client
drop policy if exists "client spaces: team and its clients read" on seek.client_spaces;
create policy "client spaces: team and its clients read" on seek.client_spaces
  for select to authenticated
  using (
    id in (select seek.my_team_space_ids())
    or id in (select seek.my_client_space_ids())
  );

-- ---------------------------------------------------------------- 2. only owners and admins put people on a client
drop policy if exists "client team: team manages" on seek.client_team;
create policy "client team: admins manage" on seek.client_team
  for all to authenticated
  using (exists (select 1 from seek.client_spaces s where s.id = space_id and seek.is_admin(s.workspace_id)))
  with check (
    exists (select 1 from seek.client_spaces s where s.id = space_id and seek.is_admin(s.workspace_id))
    and seek.in_space_workspace(space_id, user_id)
  );

-- ---------------------------------------------------------------- 3. only owners and admins onboard a client
create or replace function seek.only_admins_onboard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- signed-in people only: server code (service role, e.g. the Convertt Space link) has no auth.uid() and is not limited
  if auth.uid() is not null and not seek.is_admin(new.workspace_id) then
    raise exception 'only owners and admins can onboard a client';
  end if;
  return new;
end;
$$;

drop trigger if exists client_spaces_only_admins on seek.client_spaces;
create trigger client_spaces_only_admins
  before insert on seek.client_spaces
  for each row execute function seek.only_admins_onboard();

revoke all on function seek.only_admins_onboard() from public, anon;
