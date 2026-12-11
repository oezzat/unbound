-- UNBOUND M0 foundation: helpers, profiles, preferences, availability, audit log.
-- See docs/DATA_MODEL.md §3.1 and §3.11.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.bump_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;

create or replace function public.is_valid_timezone(tz text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = tz);
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  user_id uuid not null generated always as (id) stored,
  display_name text check (char_length(display_name) <= 100),
  timezone text not null default 'UTC' check (public.is_valid_timezone(timezone)),
  onboarding_completed_at timestamptz,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_user_id_idx on public.profiles (user_id);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- user_preferences
-- ---------------------------------------------------------------------------
create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  autonomy_level text not null default 'consequential_only'
    check (autonomy_level in ('ask_always', 'consequential_only')),
  communication_style text not null default 'concise'
    check (communication_style in ('concise', 'detailed', 'encouraging', 'direct')),
  working_hours_start time not null default '09:00',
  working_hours_end time not null default '17:00',
  weekly_available_minutes integer check (weekly_available_minutes between 0 and 10080),
  max_daily_load_pct integer not null default 80 check (max_daily_load_pct between 10 and 100),
  primary_objectives text[] not null default '{}'
    check (cardinality(primary_objectives) <= 5),
  week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6),
  weekly_review_dow smallint not null default 0 check (weekly_review_dow between 0 and 6),
  weekly_review_time time not null default '18:00',
  email_notifications boolean not null default true,
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '08:00',
  daily_plan_enabled boolean not null default true,
  daily_plan_time time not null default '08:00',
  notification_overrides jsonb not null default '{}'::jsonb,
  email_bounced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint working_hours_order check (working_hours_end > working_hours_start)
);

create trigger user_preferences_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- availability_windows
-- ---------------------------------------------------------------------------
create table public.availability_windows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  kind text not null default 'focus' check (kind in ('focus', 'light')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_window_order check (end_time > start_time)
);
create index availability_windows_user_idx on public.availability_windows (user_id, day_of_week);

create trigger availability_windows_set_updated_at
  before update on public.availability_windows
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- audit_logs (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  actor text not null check (actor ~ '^(user|agent:[a-z_]+|system:[a-z_.-]+)$'),
  action text not null check (char_length(action) between 1 and 100),
  subject_type text,
  subject_id uuid,
  before jsonb,
  after jsonb,
  agent_run_id uuid,
  approval_request_id uuid,
  request_id text,
  created_at timestamptz not null default now()
);
create index audit_logs_user_created_idx on public.audit_logs (user_id, created_at desc);
create index audit_logs_subject_idx on public.audit_logs (subject_type, subject_id);

-- ---------------------------------------------------------------------------
-- New-user bootstrap: profile + preferences rows
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''));
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Onboarding: one transaction for profile, preferences, availability, audit
-- ---------------------------------------------------------------------------
create or replace function public.complete_onboarding(
  p_timezone text,
  p_working_hours_start time,
  p_working_hours_end time,
  p_working_days smallint[],
  p_weekly_available_minutes integer,
  p_communication_style text,
  p_primary_objectives text[],
  p_display_name text default null
)
returns public.profiles
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.profiles;
  v_day smallint;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_working_days is null or cardinality(p_working_days) = 0 then
    raise exception 'working_days_required' using errcode = '22023';
  end if;

  update public.profiles
     set timezone = p_timezone,
         display_name = coalesce(nullif(trim(p_display_name), ''), display_name),
         onboarding_completed_at = coalesce(onboarding_completed_at, now())
   where id = v_user
  returning * into v_profile;

  if v_profile.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  update public.user_preferences
     set working_hours_start = p_working_hours_start,
         working_hours_end = p_working_hours_end,
         weekly_available_minutes = p_weekly_available_minutes,
         communication_style = p_communication_style,
         primary_objectives = p_primary_objectives
   where user_id = v_user;

  delete from public.availability_windows where user_id = v_user;
  foreach v_day in array p_working_days loop
    insert into public.availability_windows (user_id, day_of_week, start_time, end_time)
    values (v_user, v_day, p_working_hours_start, p_working_hours_end);
  end loop;

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, after)
  values (
    v_user, 'user', 'profile.onboarding_completed', 'profile', v_user,
    jsonb_build_object(
      'timezone', p_timezone,
      'working_days', p_working_days,
      'communication_style', p_communication_style,
      'objective_count', cardinality(p_primary_objectives)
    )
  );

  return v_profile;
end;
$$;
revoke all on function public.complete_onboarding(text, time, time, smallint[], integer, text, text[], text) from public, anon;
grant execute on function public.complete_onboarding(text, time, time, smallint[], integer, text, text[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.user_preferences enable row level security;
alter table public.user_preferences force row level security;
alter table public.availability_windows enable row level security;
alter table public.availability_windows force row level security;
alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;

-- profiles: created by trigger only; users read/update their own.
create policy profiles_select_own on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- user_preferences: created by trigger only; users read/update their own.
create policy user_preferences_select_own on public.user_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy user_preferences_update_own on public.user_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- availability_windows: full CRUD on own rows.
create policy availability_windows_select_own on public.availability_windows
  for select to authenticated using (user_id = (select auth.uid()));
create policy availability_windows_insert_own on public.availability_windows
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy availability_windows_update_own on public.availability_windows
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy availability_windows_delete_own on public.availability_windows
  for delete to authenticated using (user_id = (select auth.uid()));

-- audit_logs: append-only; users read and insert their own, never update/delete.
create policy audit_logs_select_own on public.audit_logs
  for select to authenticated using (user_id = (select auth.uid()));
create policy audit_logs_insert_own on public.audit_logs
  for insert to authenticated with check (user_id = (select auth.uid()) and actor = 'user');

-- Column/table privileges: anon gets nothing.
revoke all on public.profiles, public.user_preferences, public.availability_windows, public.audit_logs from anon;
revoke update, delete, truncate on public.audit_logs from authenticated;
revoke insert, delete, truncate on public.profiles from authenticated;
revoke insert, delete, truncate on public.user_preferences from authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name, timezone, onboarding_completed_at, deletion_requested_at) on public.profiles to authenticated;
revoke update on public.user_preferences from authenticated;
grant update (
  autonomy_level, communication_style, working_hours_start, working_hours_end,
  weekly_available_minutes, max_daily_load_pct, primary_objectives, week_starts_on,
  weekly_review_dow, weekly_review_time, email_notifications, quiet_hours_start,
  quiet_hours_end, daily_plan_enabled, daily_plan_time, notification_overrides
) on public.user_preferences to authenticated;
