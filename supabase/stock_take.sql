-- Stock Take (Engineering Tools) – run this once in the Supabase SQL Editor
-- (Dashboard → SQL Editor → New query → paste → Run). Safe to re-run.
-- Needs equipment_inventory.sql to have been run first (items are counted against that catalogue).

-- 1. Locations (warehouse, vehicles, site stores …) ----------------------
create table if not exists stock_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into stock_locations (name, description)
values ('Main Warehouse', 'Default stock location')
on conflict (name) do nothing;

-- 2. Stock take sessions ---------------------------------------------------
create table if not exists stock_takes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  location_id uuid not null references stock_locations(id) on delete restrict,
  count_date date not null default current_date,
  status text not null default 'draft' check (status in ('draft', 'final')),
  counted_by text,
  notes text,
  created_by text,
  finalised_by text,
  finalised_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stock_takes_location_idx on stock_takes (location_id, count_date desc);

-- 3. Counted lines -----------------------------------------------------------
-- item_name / category / unit_cost / currency are copied from the inventory when the
-- line is added, so a finalised count keeps its values even if the catalogue changes later.
create table if not exists stock_take_lines (
  id uuid primary key default gen_random_uuid(),
  stock_take_id uuid not null references stock_takes(id) on delete cascade,
  equipment_id uuid references equipment_inventory(id) on delete set null,
  item_name text not null,
  category text not null default 'Other Accessories',
  unit text not null default 'No.',
  unit_cost numeric,
  currency text not null default 'ZAR',
  expected_qty numeric,
  counted_qty numeric,
  notes text,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists stock_take_lines_take_idx on stock_take_lines (stock_take_id);

-- keep updated_at current
create or replace function stock_take_set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists stock_takes_set_updated_at on stock_takes;
create trigger stock_takes_set_updated_at
before update on stock_takes
for each row execute function stock_take_set_updated_at();

drop trigger if exists stock_take_lines_set_updated_at on stock_take_lines;
create trigger stock_take_lines_set_updated_at
before update on stock_take_lines
for each row execute function stock_take_set_updated_at();

-- 4. Access: signed-in portal users only ---------------------------------------
alter table stock_locations enable row level security;
alter table stock_takes enable row level security;
alter table stock_take_lines enable row level security;

drop policy if exists "Signed-in users manage stock locations" on stock_locations;
create policy "Signed-in users manage stock locations"
on stock_locations for all to authenticated using (true) with check (true);

drop policy if exists "Signed-in users manage stock takes" on stock_takes;
create policy "Signed-in users manage stock takes"
on stock_takes for all to authenticated using (true) with check (true);

drop policy if exists "Signed-in users manage stock take lines" on stock_take_lines;
create policy "Signed-in users manage stock take lines"
on stock_take_lines for all to authenticated using (true) with check (true);
