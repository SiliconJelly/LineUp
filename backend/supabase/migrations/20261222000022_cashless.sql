-- LineUp is cashless (client, Dec 2026): every payment goes through the app.
-- mark_booking_paid() and record_cash_payment() still take a method, but no
-- new payment may be recorded as cash. Old rows keep their history.

create function public.refuse_cash() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'LineUp is cashless. Pay with bKash, Nagad, Rocket, a card, a bank or Bangla QR.' using errcode = '22023';
end $$;

revoke execute on function public.refuse_cash() from public, anon, authenticated;

create trigger payments_cashless before insert on public.payments
  for each row when (new.method = 'Cash') execute function public.refuse_cash();
