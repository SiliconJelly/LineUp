-- LineUp, part 7: a photo on your player card.
--
-- Optional, and yours: you add it from Me, everyone who can see your card
-- sees it, and deleting your account takes it with you. Photos live in a
-- public bucket, one folder per person, so cards load fast without signed
-- links; only you can write to your folder.

alter table public.profiles add column photo_url text
  check (photo_url is null or (photo_url ~ '^https://' and char_length(photo_url) <= 500));
grant select (photo_url) on public.profiles to anon, authenticated;
grant update (photo_url) on public.profiles to authenticated;

-- Only Supabase has a storage schema; local tests skip this.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    execute $p$create policy "Players upload their own card photo" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Players replace their own card photo" on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Players remove their own card photo" on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end $$;
