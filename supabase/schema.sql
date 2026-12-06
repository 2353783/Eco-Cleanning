-- ============================================================================
-- ECO CLEAN RDC - SCHEMA SUPABASE (PostgreSQL + Realtime)
-- Exécutez ce script une seule fois dans : Supabase Dashboard > SQL Editor
-- ============================================================================

create table if not exists public.app_state (
  slice_key text primary key,
  data jsonb not null default '[]'::jsonb,
  timestamp bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at timestamptz not null default now()
);

-- Activer Row Level Security (RLS)
alter table public.app_state enable row level security;

-- Politiques d'accès pour l'application client Eco Clean RDC
drop policy if exists "Allow public read app_state" on public.app_state;
create policy "Allow public read app_state"
  on public.app_state
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow public insert app_state" on public.app_state;
create policy "Allow public insert app_state"
  on public.app_state
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Allow public update app_state" on public.app_state;
create policy "Allow public update app_state"
  on public.app_state
  for update
  to anon, authenticated
  using (true)
  with check (true);

-- Activer Supabase Realtime sur la table app_state
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'app_state'
  ) then
    alter publication supabase_realtime add table public.app_state;
  end if;
end
$$;
