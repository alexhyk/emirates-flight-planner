create table if not exists public.flight_sector_history (
 id uuid primary key default gen_random_uuid(),
 roster_id uuid not null references public.rosters(id) on delete cascade,
 source_fingerprint text not null, source_event_id text, flight_number text not null,
 origin text not null check (origin ~ '^[A-Z]{3}$'),
 destination text not null check (destination ~ '^[A-Z]{3}$'),
 scheduled_departure_utc timestamptz not null, scheduled_arrival_utc timestamptz not null,
 origin_timezone text, destination_timezone text,
 source_system text not null default 'apple_calendar_emirates',
 imported_at timestamptz not null default now(),
 constraint flight_sector_history_valid_times check (scheduled_arrival_utc > scheduled_departure_utc),
 constraint flight_sector_history_unique_source unique (roster_id, source_fingerprint)
);
create index if not exists flight_sector_history_roster_departure_idx on public.flight_sector_history (roster_id, scheduled_departure_utc);
alter table public.flight_sector_history enable row level security;
drop policy if exists flight_sector_history_read_members on public.flight_sector_history;
create policy flight_sector_history_read_members on public.flight_sector_history for select to authenticated using (public.can_read_roster(roster_id));
revoke all on public.flight_sector_history from anon, authenticated;
grant select on public.flight_sector_history to authenticated;
create or replace function public.import_flight_sector_history(p_roster_id uuid, p_sectors jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare item jsonb; v_count integer := 0; v_inserted integer := 0; v_updated integer := 0;
 v_fingerprint text; v_dep timestamptz; v_arr timestamptz; v_existing public.flight_sector_history%rowtype;
begin
 if auth.uid() is null or not public.is_roster_owner(p_roster_id) then raise exception 'Not authorized to import history for this roster'; end if;
 if jsonb_typeof(p_sectors) <> 'array' then raise exception 'p_sectors must be a JSON array'; end if;
 if jsonb_array_length(p_sectors) > 2000 then raise exception 'Too many historical sectors in one request'; end if;
 for item in select value from jsonb_array_elements(p_sectors) loop
  v_fingerprint := nullif(item->>'source_fingerprint','');
  if v_fingerprint is null or nullif(item->>'flight_number','') is null then raise exception 'Historical sector missing fingerprint or flight number'; end if;
  v_dep := (item->>'scheduled_departure_utc')::timestamptz; v_arr := (item->>'scheduled_arrival_utc')::timestamptz;
  if v_arr <= v_dep or v_dep < now() - interval '365 days' or v_arr > now() then raise exception 'Historical sector outside completed rolling 365-day window'; end if;
  if coalesce(item->>'origin','') !~ '^[A-Z]{3}$' or coalesce(item->>'destination','') !~ '^[A-Z]{3}$' then raise exception 'Invalid IATA airport code in historical sector'; end if;
  select * into v_existing from public.flight_sector_history where roster_id=p_roster_id and source_fingerprint=v_fingerprint;
  insert into public.flight_sector_history (roster_id,source_fingerprint,source_event_id,flight_number,origin,destination,scheduled_departure_utc,scheduled_arrival_utc,origin_timezone,destination_timezone)
  values (p_roster_id,v_fingerprint,nullif(item->>'source_event_id',''),item->>'flight_number',item->>'origin',item->>'destination',v_dep,v_arr,nullif(item->>'origin_timezone',''),nullif(item->>'destination_timezone',''))
  on conflict (roster_id,source_fingerprint) do update set source_event_id=excluded.source_event_id,flight_number=excluded.flight_number,origin=excluded.origin,destination=excluded.destination,scheduled_departure_utc=excluded.scheduled_departure_utc,scheduled_arrival_utc=excluded.scheduled_arrival_utc,origin_timezone=excluded.origin_timezone,destination_timezone=excluded.destination_timezone
  where (public.flight_sector_history.flight_number,public.flight_sector_history.origin,public.flight_sector_history.destination,public.flight_sector_history.scheduled_departure_utc,public.flight_sector_history.scheduled_arrival_utc,public.flight_sector_history.origin_timezone,public.flight_sector_history.destination_timezone)
  is distinct from (excluded.flight_number,excluded.origin,excluded.destination,excluded.scheduled_departure_utc,excluded.scheduled_arrival_utc,excluded.origin_timezone,excluded.destination_timezone);
  if found then v_count:=v_count+1; if v_existing.id is null then v_inserted:=v_inserted+1; else v_updated:=v_updated+1; end if; end if;
 end loop;
 return jsonb_build_object('processed',v_count,'inserted',v_inserted,'updated',v_updated);
end; $$;
revoke all on function public.import_flight_sector_history(uuid,jsonb) from public,anon;
grant execute on function public.import_flight_sector_history(uuid,jsonb) to authenticated;