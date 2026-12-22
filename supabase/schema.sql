-- Schéma PostgreSQL / Supabase pour CapStage — Job & Internship Tracker Agent
-- Toutes les tables appliquent Row Level Security (RLS) basé sur auth.uid().
-- Aucun secret ni donnée d'exemple n'est présent dans ce script.

create extension if not exists "pgcrypto";

-- 1. Profils utilisateurs
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  display_name text not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = id);

-- 2. CV utilisateur (1 CV actif par compte, texte extrait + métadonnées)
create table if not exists public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  content_text text not null,
  updated_at timestamptz not null default now()
);

alter table public.resumes enable row level security;

create policy "resumes_select_own"
  on public.resumes for select
  using (auth.uid() = user_id);

create policy "resumes_insert_own"
  on public.resumes for insert
  with check (auth.uid() = user_id);

create policy "resumes_update_own"
  on public.resumes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "resumes_delete_own"
  on public.resumes for delete
  using (auth.uid() = user_id);

-- 3. Préférences utilisateur (mémoire de recherche)
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  target_role text not null default '',
  contract_type text not null default 'stage'
    check (contract_type in ('stage', 'alternance', 'cdi', 'cdd', 'tous')),
  preferred_locations text not null default '',
  cover_letter_tone text not null default 'professionnel'
    check (cover_letter_tone in ('professionnel', 'direct', 'academique')),
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;

create policy "preferences_all_own"
  on public.user_preferences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Historique des analyses d'offres
create table if not exists public.job_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_url text,
  job_excerpt text not null,
  titre text,
  entreprise text,
  lieu text,
  date_limite text,
  competences_requises jsonb not null default '[]'::jsonb,
  competences_souhaitees jsonb not null default '[]'::jsonb,
  comparaison jsonb not null default '[]'::jsonb,
  mots_cles_manquants jsonb not null default '[]'::jsonb,
  score_detail jsonb not null,
  plan_lettre jsonb not null default '[]'::jsonb,
  added_application_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_job_analyses_user_created
  on public.job_analyses (user_id, created_at desc);

alter table public.job_analyses enable row level security;

create policy "analyses_select_own"
  on public.job_analyses for select
  using (auth.uid() = user_id);

create policy "analyses_insert_own"
  on public.job_analyses for insert
  with check (auth.uid() = user_id);

create policy "analyses_update_own"
  on public.job_analyses for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "analyses_delete_own"
  on public.job_analyses for delete
  using (auth.uid() = user_id);

-- 5. Tableau Kanban des candidatures (avec prévention de doublon par utilisateur)
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  analysis_id uuid references public.job_analyses (id) on delete set null,
  titre text not null,
  entreprise text not null,
  lieu text,
  date_limite text,
  source_url text,
  score integer check (score is null or (score >= 0 and score <= 100)),
  colonne text not null default 'a_postuler'
    check (colonne in ('a_postuler', 'postule', 'entretien', 'offre', 'refuse')),
  notes text not null default '',
  duplicate_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applications_unique_user_offer unique (user_id, duplicate_key)
);

create unique index if not exists idx_applications_unique_url
  on public.applications (user_id, source_url)
  where source_url is not null;

create index if not exists idx_applications_user_colonne
  on public.applications (user_id, colonne);

alter table public.applications enable row level security;

create policy "applications_select_own"
  on public.applications for select
  using (auth.uid() = user_id);

create policy "applications_insert_own"
  on public.applications for insert
  with check (auth.uid() = user_id);

create policy "applications_update_own"
  on public.applications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "applications_delete_own"
  on public.applications for delete
  using (auth.uid() = user_id);

-- 6. Quota quotidien d'analyses IA par utilisateur
create table if not exists public.daily_quotas (
  user_id uuid not null references auth.users (id) on delete cascade,
  quota_date date not null default current_date,
  analysis_count integer not null default 0 check (analysis_count >= 0),
  primary key (user_id, quota_date)
);

alter table public.daily_quotas enable row level security;

create policy "daily_quotas_select_own"
  on public.daily_quotas for select
  using (auth.uid() = user_id);

-- Les incréments de quota passent uniquement par le serveur (service role)
-- ou une fonction SECURITY DEFINER contrôlée.
create or replace function public.consume_analysis_quota(
  p_limit integer default 15
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'Utilisateur non authentifié';
  end if;

  insert into public.daily_quotas (user_id, quota_date, analysis_count)
  values (v_user, current_date, 1)
  on conflict (user_id, quota_date)
  do update set analysis_count = public.daily_quotas.analysis_count + 1
  where public.daily_quotas.analysis_count < p_limit
  returning analysis_count into v_count;

  return found;
end;
$$;

revoke all on function public.consume_analysis_quota(integer) from public;
grant execute on function public.consume_analysis_quota(integer) to authenticated;
