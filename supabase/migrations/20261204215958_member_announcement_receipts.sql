-- Per-member acknowledgement only; this is not an RSVP or attendance record.
create table public.member_announcement_receipts (
  member_id uuid not null references public.members(id) on delete cascade,
  announcement_id text not null check (announcement_id in ('christmas-2027-01-08-v1')),
  read_at timestamptz not null default now(),
  primary key (member_id, announcement_id)
);

alter table public.member_announcement_receipts enable row level security;
alter table public.member_announcement_receipts force row level security;
revoke all on public.member_announcement_receipts from public, anon, authenticated;
grant select on public.member_announcement_receipts to authenticated;
grant insert (member_id, announcement_id) on public.member_announcement_receipts to authenticated;

create policy "Members read only their own acknowledgements"
  on public.member_announcement_receipts for select to authenticated
  using (member_id = (select auth.uid()) and (select public.is_member()));
create policy "Members acknowledge only for themselves"
  on public.member_announcement_receipts for insert to authenticated
  with check (member_id = (select auth.uid()) and (select public.is_member()));

comment on table public.member_announcement_receipts is
  'Read acknowledgements for member invitations. No participation or attendance tracking.';
