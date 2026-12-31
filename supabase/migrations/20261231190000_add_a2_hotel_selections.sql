-- Persist the A2 hotel choice per roster + flight number + destination.
create table if not exists public.a2_hotel_selections (
  id uuid primary key default gen_random_uuid(),
  roster_id uuid not null references public.rosters(id) on delete cascade,
  flight_number text not null,
  destination text not null check (destination ~ '^[A-Z]{3}$'),
  catalog_id uuid not null references public.a2_hotel_catalog(id),
  selected_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (roster_id, flight_number, destination)
);
create index if not exists a2_hotel_selections_lookup_idx
  on public.a2_hotel_selections (roster_id, destination, flight_number);
alter table public.a2_hotel_selections enable row level security;
drop policy if exists a2_hotel_selections_read_members on public.a2_hotel_selections;
create policy a2_hotel_selections_read_members
  on public.a2_hotel_selections for select to authenticated
  using (public.can_read_roster(roster_id));
drop policy if exists a2_hotel_selections_insert_owner on public.a2_hotel_selections;
create policy a2_hotel_selections_insert_owner
  on public.a2_hotel_selections for insert to authenticated
  with check (public.is_roster_owner(roster_id) and selected_by = auth.uid());
drop policy if exists a2_hotel_selections_update_owner on public.a2_hotel_selections;
create policy a2_hotel_selections_update_owner
  on public.a2_hotel_selections for update to authenticated
  using (public.is_roster_owner(roster_id))
  with check (public.is_roster_owner(roster_id) and selected_by = auth.uid());
grant select, insert, update on public.a2_hotel_selections to authenticated;
