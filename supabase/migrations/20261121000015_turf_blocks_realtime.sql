-- The owner's week calendar listens for calendar blocks as well as bookings,
-- so time blocked in Google Calendar or by other staff shows up straight away.
-- Row level security still limits what each person hears to their own turfs.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'turf_blocks') then
    alter publication supabase_realtime add table public.turf_blocks;
  end if;
end $$;
