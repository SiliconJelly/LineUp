-- Every account has a verified phone number and an email.
--
-- People sign in with Google, Facebook or Apple, then confirm a mobile number
-- by SMS (and an email, when the sign-in didn't come with one) before their
-- profile exists. Both are what keeps one person to one account
-- (claim_identity), so a profile can't be made without them.
--
-- Supabase writes auth.users.phone and .email only once each is confirmed
-- (until then they wait in phone_change / email_change), so non-empty means
-- verified.

create function public.contact_verified(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users x
    where x.id = who and coalesce(x.phone, '') <> '' and coalesce(x.email, '') <> ''
  );
$$;

-- Only when a person makes their own profile; the server and seed data are exempt.
create function public.profile_needs_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = new.id and not public.contact_verified(new.id) then
    raise exception 'Verify your phone number and email to finish signing up' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_need_contact before insert on public.profiles
  for each row execute function public.profile_needs_contact();

-- What's still missing, for the sign-up screens.
create function public.signup_needs() returns table (phone boolean, email boolean)
language sql stable security definer set search_path = '' as $$
  select coalesce(x.phone, '') = '', coalesce(x.email, '') = '' from auth.users x where x.id = auth.uid();
$$;

revoke execute on function public.contact_verified(uuid), public.profile_needs_contact(), public.signup_needs() from public, anon, authenticated;
grant execute on function public.signup_needs() to authenticated;
grant execute on all functions in schema public to service_role;
