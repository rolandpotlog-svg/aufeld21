-- AUFELD21: date-only calculation. Never update issued rows or their archived originals.
create schema invoice_calendar;
revoke all on schema invoice_calendar from public, anon, authenticated;
grant usage on schema invoice_calendar to authenticated, service_role;

-- Austrian nationwide holidays, Gregorian Easter (Meeus/Jones/Butcher).
-- Keep in sync with lib/invoices/deadline.ts.
create function invoice_calendar.deadline(nominal date) returns date
language plpgsql immutable strict security invoker set search_path = '' as $$
declare
  d date := nominal;
  y integer := extract(year from d)::int;
  a integer := y % 19;
  b integer := y / 100;
  c integer := y % 100;
  h integer := (19*a+b-b/4-(b-(b+8)/25+1)/3+15) % 30;
  l integer := (32+2*(b%4)+2*(c/4)-h-(c%4)) % 7;
  n integer := h+l-7*((a+11*h+22*l)/451)+114;
  easter date := make_date(y,n/31,(n%31)+1);
begin
  while extract(isodow from d) >= 6
     or extract(month from d)*100 + extract(day from d) in (101,106,501,815,1026,1101,1208,1225,1226)
     or (d-easter) in (1,39,50,60)
  loop
    d := d+1;
  end loop;
  return d;
end $$;
revoke all on function invoice_calendar.deadline(date) from public, anon, authenticated;
grant execute on function invoice_calendar.deadline(date) to authenticated, service_role;

-- The monthly generator inserts a draft, then finalizes it. Apply the deadline
-- before PDF / e-mail snapshots and without touching any payment transitions.
create function invoice_calendar.set_deadline() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.due_date := invoice_calendar.deadline(new.due_date);
  return new;
end $$;
revoke all on function invoice_calendar.set_deadline() from public, anon, authenticated;
create trigger invoice_deadline_at before insert on public.invoices
  for each row execute function invoice_calendar.set_deadline();
create trigger invoice_draft_deadline_at before update of due_date, status on public.invoices
  for each row when (old.status = 'draft') execute function invoice_calendar.set_deadline();

-- Preview is also called by queue_invoice_reminder on confirmation. Both must
-- account for previously issued invoices with a printed non-working day.
create or replace function public.invoice_reminder_preview(p_invoice uuid,p_admin uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare i public.invoices%rowtype; m public.members%rowtype; body jsonb; today date:=(now() at time zone 'Europe/Vienna')::date;
begin
  if not exists(select 1 from public.members where id=p_admin and active and role='admin') then raise exception 'NOT_ADMIN'; end if;
  select * into i from public.invoices where id=p_invoice;
  if not found or i.status<>'final' or i.issue_date>today or invoice_calendar.deadline(i.due_date)>=today or i.invoice_number is null then raise exception 'NOT_OVERDUE'; end if;
  if coalesce((select sum(quantity*unit_price_net*(1+vat_rate/100)) from public.invoice_items where invoice_id=i.id),0)<=0 then raise exception 'NOT_OVERDUE'; end if;
  select * into m from public.members where id=i.member_id and active and role<>'employee';
  if not found or coalesce(m.email,'')='' then raise exception 'NO_RECIPIENT'; end if;
  if not exists(select 1 from public.invoice_snapshots where invoice_id=i.id and pdf_version in(1,2)) then raise exception 'NO_ORIGINAL'; end if;
  if exists(select 1 from public.invoice_reminders r join public.email_notifications n on n.kind='reminder' and n.source_id=r.id
    where r.invoice_id=i.id and (n.status in('pending','processing','review') or (n.status='accepted' and n.accepted_at>now()-interval '7 days'))) then raise exception 'REMINDER_EXISTS'; end if;
  body:=jsonb_build_object('from','AUFELD21 <noreply@aufeld21.at>','to',jsonb_build_array(m.email),
    'subject','AUFELD21: Freundliche Zahlungserinnerung – '||i.invoice_number,
    'text',E'Hallo,\n\nunsere Rechnung '||i.invoice_number||' (zahlbar bis '||to_char(invoice_calendar.deadline(i.due_date),'DD.MM.YYYY')||E') ist im Portal noch als offen vermerkt.\nBitte prüfe kurz, ob die Überweisung bereits erfolgt ist. Falls du schon bezahlt hast, kannst du diese Erinnerung ignorieren – vielen Dank!\n\nDie Rechnung findest du hier:\nhttps://www.aufeld21.at/portal\n\nBei Fragen melde dich gerne bei uns.\n\nLiebe Grüße\nJulia & Roland\nAUFELD21');
  return jsonb_build_object('recipient',m.email,'subject',body->>'subject','text',body->>'text','fingerprint',md5(body::text),'payload',body);
end $$;
