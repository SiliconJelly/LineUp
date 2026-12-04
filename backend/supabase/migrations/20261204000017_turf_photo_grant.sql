-- module: turfs
-- LineUp, part 17: players can read a turf's photo.
-- turfs is readable column by column (part 2); part 14 added photo_url without its grant.

grant select (photo_url) on public.turfs to anon, authenticated;
