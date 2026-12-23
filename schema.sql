create table staff (email text primary key);
create table laboratories (
  lab_id bigint generated always as identity primary key,
  lab_name text not null, building_room text not null, in_charge text,
  created_at timestamptz default now());
create table equipment (
  equipment_id bigint generated always as identity primary key,
  asset_tag text not null unique, name text not null, category text not null,
  lab_id bigint not null references laboratories, serial_number text,
  quantity int not null default 1 check (quantity >= 0), item_condition text not null default 'Good',
  status text not null check (status in ('Operational','Operational with Restrictions','Under Maintenance','Out of Service','Planned','Retired')),
  availability_year int not null check (availability_year between 1990 and 2100),
  expected_arrival_date date, last_maintenance_date date, next_calibration_date date, notes text,
  updated_at timestamptz default now());
create table maintenance_logs (
  log_id bigint generated always as identity primary key,
  equipment_id bigint not null references equipment on delete cascade,
  log_type text not null, log_date date not null, next_due_date date,
  performed_by text not null, outcome text not null, remarks text,
  created_at timestamptz default now());
create table status_history (
  history_id bigint generated always as identity primary key,
  equipment_id bigint not null references equipment on delete cascade,
  previous_status text, new_status text, previous_year int, new_year int,
  changed_at timestamptz default now(), note text);

create function is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from staff where lower(email) = lower(auth.jwt() ->> 'email')) $$;

alter table staff enable row level security;
alter table laboratories enable row level security;
alter table equipment enable row level security;
alter table maintenance_logs enable row level security;
alter table status_history enable row level security;
create policy labs_all on laboratories for all to authenticated using (is_staff()) with check (is_staff());
create policy equipment_all on equipment for all to authenticated using (is_staff()) with check (is_staff());
create policy logs_read on maintenance_logs for select to authenticated using (is_staff());
create policy logs_add on maintenance_logs for insert to authenticated with check (is_staff());
create policy history_read on status_history for select to authenticated using (is_staff());

create function track_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into status_history (equipment_id, new_status, new_year, note) values (new.equipment_id, new.status, new.availability_year, 'Created');
  elsif (old.status, old.availability_year) is distinct from (new.status, new.availability_year) then
    insert into status_history (equipment_id, previous_status, new_status, previous_year, new_year, note)
    values (new.equipment_id, old.status, new.status, old.availability_year, new.availability_year, 'Updated');
  end if;
  return new;
end $$;
create trigger equipment_history after insert or update on equipment for each row execute function track_status();

create function apply_log() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update equipment e set
    status = case
      when e.status in ('Planned','Retired') or exists (select 1 from maintenance_logs m where m.equipment_id = e.equipment_id and m.log_type in ('Breakdown','Repair') and m.log_date > new.log_date) then e.status
      when new.log_type = 'Breakdown' then 'Out of Service'
      when new.log_type = 'Repair' and new.outcome = 'Conforming' then 'Operational'
      when new.log_type = 'Repair' and new.outcome = 'Needs Attention' then 'Operational with Restrictions'
      else e.status end,
    last_maintenance_date = case when new.log_type in ('Maintenance','Calibration','Repair') then greatest(e.last_maintenance_date, new.log_date) else e.last_maintenance_date end,
    next_calibration_date = case when new.log_type = 'Calibration' then coalesce(new.next_due_date, e.next_calibration_date) else e.next_calibration_date end,
    updated_at = now()
  where e.equipment_id = new.equipment_id;
  return new;
end $$;
create trigger log_applied after insert on maintenance_logs for each row execute function apply_log();

create function mark_arrived(target bigint) returns void language plpgsql as $$
begin
  update equipment set status = 'Operational', availability_year = extract(year from now() at time zone 'Asia/Manila'), updated_at = now()
  where equipment_id = target and status = 'Planned';
  if found then
    insert into maintenance_logs (equipment_id, log_type, log_date, performed_by, outcome, remarks)
    values (target, 'Status Update', (now() at time zone 'Asia/Manila')::date, auth.jwt() ->> 'email', 'Conforming', 'Arrived');
  end if;
end $$;

alter publication supabase_realtime add table laboratories, equipment, maintenance_logs, status_history;
