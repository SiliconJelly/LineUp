-- Facebook and Apple sign-ins carry no phone number. Owners and referees are
-- matched by phone (claim_turf, link_referee), so the number they verify by
-- SMS after signing in has to reach their profile.
--
-- A profile made after the number is verified already gets it from the
-- profiles_phone trigger. This covers a number verified later: it copies the
-- verified number from auth.users to the profile and links any referee record
-- a turf added under it.

create function public.sync_phone() returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  p text;
begin
  select case when x.phone is null or x.phone = '' then null else '+' || ltrim(x.phone, '+') end
  into p from auth.users x where x.id = u;
  if p is null then
    raise exception 'Verify your phone number first' using errcode = '22023';
  end if;
  update public.profiles set phone = p where id = u;
  if found then
    update public.referees set profile_id = u where phone = p and profile_id is null;
  end if;
  return p;
end $$;

revoke execute on function public.sync_phone() from public, anon, authenticated;
grant execute on function public.sync_phone() to authenticated;
