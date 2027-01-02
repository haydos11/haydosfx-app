create table public.economy_official_series (
  id text primary key check (id ~ '^(uk|eu|ca)-[a-z0-9-]+$'),
  provider text not null,
  frequency text not null check (frequency in ('monthly','quarterly','daily')),
  points jsonb not null check (jsonb_typeof(points)='array' and jsonb_array_length(points)>0),
  latest_date date not null,
  refreshed_at timestamptz not null default now()
);
alter table public.economy_official_series enable row level security;
revoke all on public.economy_official_series from public, anon, authenticated;
grant select,insert,update on public.economy_official_series to service_role;
