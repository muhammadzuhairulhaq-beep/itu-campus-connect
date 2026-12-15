
create table if not exists public.users (
  id text primary key,
  name text not null,
  email text unique not null,
  roll_no text unique not null,
  degree_level text not null,
  degree text not null,
  password text not null,
  role text not null default 'student',
  created_at timestamptz not null default now()
);

create table if not exists public.societies (
  id text primary key,
  name text not null,
  tag text not null default 'Campus',
  color text not null default '#7157ee',
  description text not null default ''
);

create table if not exists public.events (
  id text primary key,
  title text not null,
  society_id text references public.societies(id) on delete set null,
  date timestamptz not null,
  venue text not null,
  price integer not null default 0,
  capacity integer not null default 100,
  booked integer not null default 0,
  theme text not null default 'sunset',
  emoji text not null default '✦',
  description text not null default '',
  cover text
);

create table if not exists public.sessions (
  token text primary key,
  user_id text not null references public.users(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.orders (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  event_id text not null references public.events(id) on delete cascade,
  status text not null default 'pending',
  payment_method text,
  payment_screenshot text,
  created_at timestamptz not null default now(),
  decision_at timestamptz,
  admin_note text,
  used_at timestamptz,
  qr_signature text
);

alter table if exists public.events
  add constraint fk_events_societies foreign key (society_id) references public.societies(id) on delete set null;
