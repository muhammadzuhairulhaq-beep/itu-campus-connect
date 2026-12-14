-- ITU Campus Connect — Supabase schema
-- Run this in your Supabase project's SQL Editor (https://app.supabase.com/project/_/sql)
-- This creates the societies, events, bookings (orders), profiles and scans tables
-- plus Row Level Security (RLS) policies. The Express backend connects with the
-- service_role key, which bypasses RLS; policies below protect direct client access.

-- 1) profiles (replaces the local users table)
create table if not exists profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text unique not null,
  roll text unique not null,
  degree text not null,
  level text not null,
  password text not null,
  role text not null default 'student',
  verified boolean not null default false,
  created_at timestamptz default now()
);

-- 2) societies
create table if not exists societies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  color text default '#a78bfa',
  created_at timestamptz default now()
);

-- 3) events
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  venue text default 'ITU Barki Campus',
  starts_at timestamptz not null,
  price integer default 0,
  capacity integer default 100,
  cover text default '',
  society_id uuid references societies(id) on delete set null,
  status text default 'published',
  created_at timestamptz default now()
);

-- 4) bookings ("orders" — each society event order/pass request)
create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade,
  event_id uuid references events(id) on delete cascade,
  payment_method text not null,
  transaction_ref text default '',
  screenshot text default '',
  status text default 'pending',
  pass_token text unique,
  checked_in boolean default false,
  created_at timestamptz default now(),
  unique(user_id, event_id)
);

-- 5) scans (QR entry check-ins)
create table if not exists scans (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id) on delete cascade,
  admin_id uuid references profiles(id),
  scanned_at timestamptz default now()
);

-- 6) verification codes (email verification during signup)
create table if not exists verification_codes (
  email text primary key,
  code_hash text not null,
  expires bigint not null
);

-- Helpful indexes
create index if not exists idx_events_society on events(society_id);
create index if not exists idx_events_status on events(status);
create index if not exists idx_events_starts_at on events(starts_at);
create index if not exists idx_bookings_user on bookings(user_id);
create index if not exists idx_bookings_event on bookings(event_id);
create index if not exists idx_bookings_status on bookings(status);
create index if not exists idx_bookings_token on bookings(pass_token);

-- Row Level Security
alter table profiles enable row level security;
alter table societies enable row level security;
alter table events enable row level security;
alter table bookings enable row level security;
alter table scans enable row level security;
alter table verification_codes enable row level security;

-- Societies & events are readable by everyone
create policy "societies are publicly readable" on societies
  for select using (true);
create policy "published events are publicly readable" on events
  for select using (status = 'published');

-- Profiles: users can read their own row; admins (backend via service_role) bypass RLS
create policy "users can read own profile" on profiles
  for select using (auth.uid() = id);

-- Bookings: owners can read/insert their own bookings
create policy "users can read own bookings" on bookings
  for select using (auth.uid() = user_id);
create policy "users can insert own bookings" on bookings
  for insert with check (auth.uid() = user_id);

-- Verification codes: owners can read/insert their own
create policy "users can manage own verification codes" on verification_codes
  for all using (auth.uid()::text = email);

-- Scans: readable by everyone (entry check log)
create policy "scans are publicly readable" on scans
  for select using (true);

-- Seed default societies and events (safe to re-run: uses ON CONFLICT DO NOTHING)
insert into societies (name, description, color) values
  ('ITU Media Society', 'Stories, photography, filmmaking and creative expression.', '#fb7185'),
  ('Computing Society', 'Technology talks, hackathons and developer community.', '#8b5cf6'),
  ('Adventure & Sports Society', 'Campus sports, outdoor activities and friendly competition.', '#34d399')
on conflict (name) do nothing;

insert into events (title, description, venue, starts_at, price, capacity, society_id) values
  ('Welcome to ITU', 'Meet your campus community at the welcome celebration.', 'ITU Barki Campus', '2027-01-20T17:00:00Z', 500, 300, null),
  ('Creative Campus Night', 'An evening of music, art and student performances.', 'Main Lawn, ITU', '2027-02-05T18:30:00Z', 300, 180, (select id from societies where name = 'ITU Media Society' limit 1)),
  ('Build Day: Student Hackathon', 'A collaborative day of building and presenting ideas.', 'Innovation Lab, ITU', '2027-02-18T09:00:00Z', 0, 120, (select id from societies where name = 'Computing Society' limit 1))
on conflict (title) do nothing;