-- The drinks cooler: where it stands at the turf and how cold it is inside,
-- for the header players see before they buy. And Monster Energy Ultra
-- joins Red Bull as a product photo.

alter table public.vending_machines
  add column spot text check (char_length(spot) between 2 and 60),
  -- Reported by the machine with its heartbeat. Null until it reports.
  add column temp_c numeric(4, 1) check (temp_c between -10 and 40);
grant update (spot) on public.vending_machines to authenticated;

alter table public.turf_items drop constraint turf_items_art_check;
alter table public.turf_items add constraint turf_items_art_check
  check (art in ('boot', 'shirt', 'ball', 'gloves', 'bib', 'can', 'bottle', 'cone', 'redbull', 'monster'));
