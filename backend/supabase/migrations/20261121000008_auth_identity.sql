-- LineUp, part 8: auth hardening for multi-method sign-in and identity linking.
--
-- Day 2 of the roadmap finalises the profile/role rules now that a person can
-- sign in by phone, email, Google or Apple and link those identities to one
-- account (docs/AUTH.md). Two things change at the database:
--
--   1. Your role is set once, when you onboard. You can still edit your name,
--      area and the rest of your card, but you can't promote yourself to owner
--      or referee by writing to your own row. Role only ever changes through a
--      server function that checked you earned it: register_turf / claim_turf /
--      review_kyc for owners, and the referee-by-number link for referees.
--   2. Linking a new identity keeps you one profile (the row is keyed by
--      auth.uid(), so a linked Google/Apple/email account is the same person).
--      If you add your phone after signing up another way, sync_my_identity()
--      backfills the verified number and picks up a referee invite a turf left
--      under it.

/* ---------- Role is set at onboarding, never self-raised ---------- */

-- Onboarding still inserts your chosen role (the insert grant keeps `role`);
-- this only takes away changing it afterwards with a direct write. The
-- security-definer functions that legitimately move someone to 'owner' run as
-- the table owner, so they are unaffected.
revoke update (role) on public.profiles from authenticated;

/* ---------- Identity linking keeps one profile ---------- */

-- After you link your phone to an account you first made with email, Google or
-- Apple, call this to copy the verified number onto your profile and link the
-- referee a turf added under that number. Safe to call any time: it only reads
-- your auth row and only writes your own profile (and an unclaimed referee that
-- matches your number). This mirrors the profile_from_auth / link_referee
-- triggers that run on first sign-in, for the case where the phone arrives later.
create function public.sync_my_identity() returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  p text;
  mine text;
begin
  select u2.phone into p from auth.users u2 where u2.id = u;
  update public.profiles
    set phone = case when p is null or p = '' then phone else '+' || ltrim(p, '+') end
    where id = u;
  select phone into mine from public.profiles where id = u;
  if mine is not null then
    update public.referees set profile_id = u where phone = mine and profile_id is null;
  end if;
end $$;

-- New functions are executable by PUBLIC by default; lock it down to the
-- caller's own session, same as the rest of the API (see migration 003).
revoke execute on function public.sync_my_identity() from public, anon, authenticated;
grant execute on function public.sync_my_identity() to authenticated, service_role;
