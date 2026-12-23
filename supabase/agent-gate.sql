-- Cửa nhận lệnh của agent (Supabase). Dán vào SQL Editor rồi bấm Run. Chạy lại nhiều lần không sao.
-- Bảng chat đang có không bị đụng tới.

create table if not exists public.agent_keys (
  token_hash text primary key,
  caller text not null,
  name text not null,
  guide text,
  updated_at timestamptz not null default '2000-01-01',
  last_seen_at timestamptz,
  month text,
  month_bytes bigint not null default 0
);
create table if not exists public.agent_orders (
  id text primary key,
  caller text not null,
  kind text not null,
  title text not null default '',
  status text not null default 'pending',
  body text not null,
  problem text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create table if not exists public.agent_calls (
  id bigint generated always as identity primary key,
  caller text not null,
  method text not null,
  path text not null,
  body text,
  status text not null default 'waiting',
  taken_by text,
  taken_at timestamptz,
  tries int not null default 0,
  answer_status int,
  answer text,
  created_at timestamptz not null default now()
);
create table if not exists public.agent_slots (
  id text primary key,
  key text not null,
  url text not null,
  expires_at timestamptz not null,
  caller text,
  used_at timestamptz
);
create table if not exists public.agent_state (
  k text primary key,
  at timestamptz not null default now(),
  month text,
  bytes bigint not null default 0
);
create index if not exists agent_calls_open on public.agent_calls (status, id);
create index if not exists agent_orders_open on public.agent_orders (caller, status);

-- Khóa kín: chỉ khóa service_role (app và cửa) đọc ghi được.
alter table public.agent_keys enable row level security;
alter table public.agent_orders enable row level security;
alter table public.agent_calls enable row level security;
alter table public.agent_slots enable row level security;
alter table public.agent_state enable row level security;
revoke all on public.agent_keys, public.agent_orders, public.agent_calls, public.agent_slots, public.agent_state from anon, authenticated;
grant all on public.agent_keys, public.agent_orders, public.agent_calls, public.agent_slots, public.agent_state to service_role;
