-- ============================================================
--  Sol's RNG Stats Dashboard — Supabase schema
--  Run this in Supabase → SQL Editor.
-- ============================================================

-- 1) PROFILE (one row per logged-in user) ---------------------
create table if not exists profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  roblox_username text not null,
  roblox_user_id  bigint,
  avatar_url      text,
  discord_id      text,
  created_at      timestamptz default now()
);

-- 2) AURAS (parsed from the "Sol's Stat Tracker" channel) -----
create table if not exists auras (
  id                bigint generated always as identity primary key,
  roblox_username   text not null,         -- @frezibro  (used to match the viewer)
  display_name      text,                  -- e.g. ピクセレーション
  aura_name         text not null,         -- "Chromatic : Genesis"
  rarity            bigint,                -- 99999999  (the X in "1 in X")
  rolls_at_find     bigint,                -- 24554269
  luck              numeric,               -- 31.33
  discord_message_id text unique,          -- dedupe key
  found_at          timestamptz not null,  -- message timestamp
  created_at        timestamptz default now()
);
create index if not exists auras_user_time on auras (roblox_username, found_at desc);

-- 3) ROLL SNAPSHOTS (the roll counter over time) --------------
--    one point per aura message; you can also insert manual snapshots.
create table if not exists roll_snapshots (
  id                bigint generated always as identity primary key,
  roblox_username   text not null,
  total_rolls       bigint not null,
  luck              numeric,
  ts                timestamptz not null,
  source            text default 'aura_message',
  source_message_id text unique,
  created_at        timestamptz default now()
);
create index if not exists snap_user_time on roll_snapshots (roblox_username, ts);

-- 4) BIOMES (parsed from the "EggSol" channel, global) --------
create table if not exists biomes (
  id                bigint generated always as identity primary key,
  biome_name        text not null,         -- "SAND STORM"
  server_link       text,                  -- Join Server url
  bot_source        text,                  -- "EggSol v1.9.6-4"
  started_at        timestamptz not null,
  discord_message_id text unique,
  created_at        timestamptz default now()
);
create index if not exists biome_time on biomes (started_at desc);

-- 5) GLOVE / GEAR PROGRESS (per user) -------------------------
create table if not exists glove_progress (
  id          bigint generated always as identity primary key,
  user_id     uuid references profiles(id) on delete cascade,
  item_id     text not null,               -- 'luck-g', 'exo-g', ...
  completion  int  not null default 0,     -- 0..100
  updated_at  timestamptz default now(),
  unique (user_id, item_id)
);

create table if not exists glove_progress_history (
  id          bigint generated always as identity primary key,
  user_id     uuid references profiles(id) on delete cascade,
  item_id     text not null,
  completion  int  not null,
  recorded_at timestamptz default now()
);

-- 6) PLAYTIME (per user per day) ------------------------------
create table if not exists playtime (
  id        bigint generated always as identity primary key,
  user_id   uuid references profiles(id) on delete cascade,
  day       date not null,
  minutes   int  not null default 0,
  unique (user_id, day)
);

-- ============================================================
--  Row Level Security
--  - per-user tables: each user sees only their own rows
--  - auras/biomes/snapshots: readable by any authenticated user
--    (the frontend filters auras/snapshots by the viewer's username)
--  - the Discord bot writes with the SERVICE ROLE key, which
--    bypasses RLS, so no insert policy is needed for it.
-- ============================================================
alter table profiles               enable row level security;
alter table glove_progress         enable row level security;
alter table glove_progress_history enable row level security;
alter table playtime               enable row level security;
alter table auras                  enable row level security;
alter table biomes                 enable row level security;
alter table roll_snapshots         enable row level security;

create policy "own profile"      on profiles for all
  using (auth.uid() = id) with check (auth.uid() = id);
create policy "own gloves"       on glove_progress for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own glove hist"   on glove_progress_history for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own playtime"     on playtime for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "read auras"       on auras           for select using (auth.role() = 'authenticated');
create policy "read snapshots"   on roll_snapshots  for select using (auth.role() = 'authenticated');
create policy "read biomes"      on biomes          for select using (auth.role() = 'authenticated');
