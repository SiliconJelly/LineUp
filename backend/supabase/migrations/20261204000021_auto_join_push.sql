-- module: matchmaking
-- LineUp, part 21: the matcher says which asks it made, so the server can
-- push each one to its booker straight away (an auto-join's ask used to show
-- only to a booker with the app open).

drop function public.fire_auto_joins();

-- tick (and the server, right after a game is held): searches whose night is
-- over expire; the rest are matched. Returns the ids of the asks it made.
create function public.fire_auto_joins() returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_joins;
  asked text[] := '{}';
begin
  update public.auto_joins set status = 'expired' where status = 'waiting' and public.slot_start(night, 5::smallint) <= now();
  for a in select * from public.auto_joins where status = 'waiting' order by created_at for update skip locked loop
    if public.fire_auto_join(a) then
      asked := asked || (select x.request_id from public.auto_joins x where x.id = a.id);
    end if;
  end loop;
  return asked;
end $$;

revoke execute on function public.fire_auto_joins() from public, anon, authenticated;
grant execute on function public.fire_auto_joins() to service_role;
