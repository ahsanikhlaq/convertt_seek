-- A client can see the name and photo of anyone who has posted in the client chat of a channel they belong to.
-- Before this, a client only saw agency people listed on that channel's team, so a message from anyone else
-- showed as "Someone". Only the client lane counts: who wrote the agency's private team notes stays hidden.

create index if not exists messages_space_client_user_idx
  on seek.messages (space_id, user_id)
  where space_id is not null and lane = 'client';

drop policy if exists "profiles: read people who post in your client spaces" on seek.profiles;
create policy "profiles: read people who post in your client spaces" on seek.profiles
  for select to authenticated
  using (
    id in (
      select m.user_id
        from seek.messages m
       where m.lane = 'client'
         and m.space_id in (select seek.my_client_space_ids())
    )
  );
