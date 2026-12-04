-- Seek · leave a client channel, and one email in many places
-- Like Slack Connect, a client can leave a channel an agency shared with them, and the same person (one email) can
-- be on an agency's team and a client of other agencies at the same time:
--   1. seek.leave_client_space(space): an active client of the channel leaves it. Their client_people row is marked
--      removed (removed_at), any open email invitations to their address for that channel are cancelled, and
--      "<name> left #channel." is posted in the client lane (card {type:'left'}). The agency can invite them again:
--      accept_space_invite / accept_space_link both clear removed_at when they re-join. Team members leave a channel
--      the team way, not with this.
--   2. my_client_spaces also returns the agency's workspace id (agency_id), so the app can show one tile per agency
--      in the workspace switcher. Same rows as before, one more column at the end.
-- No policy changes: what a client can read is still decided by their active client_people row.
-- Safe to run more than once.
--
--   seek.leave_client_space(space)  -> void    signed in; an active client of that channel only
--   seek.my_client_spaces()         -> table   (+ agency_id)

-- ---------------------------------------------------------------- 1. leave a client channel
create or replace function seek.leave_client_space(p_space uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me       uuid := (select auth.uid());
  my_email text;
  my_name  text;
  cp       seek.client_people;
  sp       seek.client_spaces;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  -- only an active client of this channel (not the agency's team: they leave the team way)
  select * into cp from seek.client_people p
   where p.space_id = p_space and p.user_id = me and p.removed_at is null
   order by p.joined_at nulls last
   limit 1
   for update;
  if not found then
    raise exception 'You’re not a client in this channel';
  end if;
  select * into sp from seek.client_spaces where id = p_space;

  select lower(u.email) into my_email from auth.users u where u.id = me;
  select coalesce(nullif(trim(p.name), ''), nullif(trim(cp.name), ''), split_part(coalesce(my_email, cp.email), '@', 1))
    into my_name from seek.profiles p where p.id = me;
  my_name := coalesce(my_name, nullif(trim(cp.name), ''), split_part(coalesce(my_email, cp.email), '@', 1));

  -- every active row for you in this channel (one per email, normally just one)
  update seek.client_people set removed_at = now()
   where space_id = p_space and user_id = me and removed_at is null;

  -- open invitations to your address for this channel would put you straight back: cancel them
  update seek.space_invites set revoked_at = now()
   where space_id = p_space
     and lower(email) in (lower(cp.email), coalesce(my_email, lower(cp.email)))
     and accepted_at is null and revoked_at is null;

  insert into seek.messages (space_id, lane, body, card)
  values (p_space, 'client', my_name || ' left #' || seek.space_handle(sp.name, sp.project) || '.', jsonb_build_object('type', 'left'));
end;
$$;
revoke all on function seek.leave_client_space(uuid) from public, anon;
grant execute on function seek.leave_client_space(uuid) to authenticated;

-- ---------------------------------------------------------------- 2. the agency's id, for the switcher
-- the return type changes, so the function is dropped and made again
drop function if exists seek.my_client_spaces();
create function seek.my_client_spaces()
returns table (space_id uuid, name text, project text, code text, color text, agency text, agency_logo text, role text, invited_by text, agency_accent text, agency_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, s.project, s.code, s.color, w.name, w.logo_url, p.role,
         coalesce(nullif(trim(ip.name), ''), split_part(ip.email, '@', 1)),
         w.brand_accent,
         w.id
  from seek.client_people p
  join seek.client_spaces s on s.id = p.space_id
  join seek.workspaces w on w.id = s.workspace_id
  left join seek.profiles ip on ip.id = p.invited_by
  where p.user_id = (select auth.uid()) and p.removed_at is null and s.status <> 'closed'
  order by p.invited_at;
$$;
revoke all on function seek.my_client_spaces() from public, anon;
grant execute on function seek.my_client_spaces() to authenticated;
