-- Readora server schema (plan.md 14). Run in Supabase SQL editor.
-- Users read their own rows; only the server (service role) writes activity/unlocks/usage.

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text, created_at timestamptz default now()
);
create table if not exists preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  language text default 'en-IN', voice_id text default 'hana', speed numeric default 1,
  daily_goal_min int default 5, recall_on boolean default true, a11y_json jsonb default '{}',
  updated_at timestamptz default now()
);
create table if not exists daily_activity (
  user_id uuid references auth.users(id) on delete cascade,
  local_date date not null, seconds int default 0, goal_met boolean default false, rest_day boolean default false,
  primary key (user_id, local_date)
);
create table if not exists unlocks (
  user_id uuid references auth.users(id) on delete cascade,
  unlock_key text not null, unlocked_at timestamptz default now(),
  primary key (user_id, unlock_key)
);
create table if not exists usage_ledger (
  id bigint generated always as identity primary key,
  user_id uuid, kind text not null, units int not null, cost_inr numeric not null,
  status text default 'reserved', created_at timestamptz default now()
);
create table if not exists recall_attempts (
  id bigint generated always as identity primary key,
  user_id uuid, score int, total int, created_at timestamptz default now()
);

alter table profiles enable row level security;
alter table preferences enable row level security;
alter table daily_activity enable row level security;
alter table unlocks enable row level security;
alter table usage_ledger enable row level security;
alter table recall_attempts enable row level security;

create policy "own profile" on profiles for select using (auth.uid() = id);
create policy "own prefs" on preferences for select using (auth.uid() = user_id);
create policy "own prefs write" on preferences for insert with check (auth.uid() = user_id);
create policy "own prefs update" on preferences for update using (auth.uid() = user_id);
create policy "own activity" on daily_activity for select using (auth.uid() = user_id);
create policy "own unlocks" on unlocks for select using (auth.uid() = user_id);
create policy "own usage" on usage_ledger for select using (auth.uid() = user_id);
create policy "own recall" on recall_attempts for select using (auth.uid() = user_id);
-- No insert/update policies for activity/unlocks/usage/recall: service role only.
