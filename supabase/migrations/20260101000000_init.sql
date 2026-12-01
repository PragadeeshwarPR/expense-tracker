-- Expense Tracker — initial schema.
--
-- Security model: the Express API is the ONLY client of these tables. It connects with a server-side
-- database role and scopes every query by the user id taken from a verified Supabase JWT.
-- Row Level Security is enabled on every table with NO policies, and privileges are revoked from the
-- `anon` / `authenticated` roles, so Supabase's public Data API (PostgREST) can read or write nothing
-- even if the anon key leaks. Defence in depth, not the primary control.

-- ── Profiles (one per Supabase auth user) ───────────────────────────────────────────────
create table public.profiles (
  id                      uuid primary key,                       -- = auth.users.id (JWT "sub")
  email                   text not null,
  display_name            text not null default '' check (char_length(display_name) <= 80),
  photo_url               text check (char_length(photo_url) <= 2048),
  theme                   text not null default 'system' check (theme in ('light', 'dark', 'system')),
  currency                text not null default 'INR' check (currency in ('INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD')),
  notify_budget_alerts    boolean not null default true,
  notify_goal_milestones  boolean not null default true,
  notify_import_complete  boolean not null default true,
  notify_weekly_summary   boolean not null default false,
  categories_seeded       boolean not null default false,
  has_demo_data           boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- ── Categories ──────────────────────────────────────────────────────────────────────────
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  slug        text not null check (char_length(slug) between 1 and 60),
  name        text not null check (char_length(name) between 1 and 40),
  kind        text not null check (kind in ('expense', 'income')),
  icon        text not null default 'Tag' check (char_length(icon) <= 40),
  color       text not null default '#737373' check (color ~* '^#[0-9a-f]{6}$'),
  keywords    text[] not null default '{}',
  is_default  boolean not null default false,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, kind, slug)
);

-- ── Imports (statement uploads; raw files are never stored, only a hash) ───────────────
create table public.imports (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.profiles (id) on delete cascade,
  adapter              text not null check (adapter in ('csv', 'pdf')),
  parser_id            text not null,
  file_name            text not null check (char_length(file_name) <= 200),
  file_sha256          text not null,
  file_size            integer not null check (file_size >= 0),
  status               text not null default 'staged' check (status in ('staged', 'committing', 'committed', 'discarded')),
  period_from          date,
  period_to            date,
  stats_total          integer not null default 0,
  stats_duplicates     integer not null default 0,
  stats_invalid        integer not null default 0,
  stats_included       integer not null default 0,
  stats_committed      integer not null default 0,
  previously_imported  boolean not null default false,
  committed_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index imports_user_created_idx on public.imports (user_id, created_at desc);
create index imports_user_hash_idx on public.imports (user_id, file_sha256);

-- ── Transactions ────────────────────────────────────────────────────────────────────────
create table public.transactions (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null references public.profiles (id) on delete cascade,
  type                      text not null check (type in ('expense', 'income')),
  amount_minor              bigint not null check (amount_minor > 0 and amount_minor <= 10000000000000),  -- paise
  currency                  text not null default 'INR',
  date                      date not null,
  description               text not null check (char_length(description) between 1 and 200),
  merchant_raw              text check (char_length(merchant_raw) <= 500),
  merchant_name             text check (char_length(merchant_name) <= 120),
  category_id               uuid not null references public.categories (id) on delete restrict,
  payment_method            text not null default 'other' check (payment_method in ('upi', 'card', 'netbanking', 'cash', 'wallet', 'bank_transfer', 'cheque', 'other')),
  notes                     text check (char_length(notes) <= 1000),
  tags                      text[] not null default '{}',
  source_adapter            text not null default 'manual' check (source_adapter in ('manual', 'csv', 'pdf', 'android_notification', 'account_aggregator')),
  source_import_id          uuid references public.imports (id) on delete set null,
  external_ref              text check (char_length(external_ref) <= 100),
  fingerprint               text,
  categorisation_method     text not null default 'user' check (categorisation_method in ('user', 'rule', 'history', 'ai', 'none')),
  categorisation_confidence real not null default 1 check (categorisation_confidence between 0 and 1),
  is_demo                   boolean not null default false,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
create index transactions_user_date_idx on public.transactions (user_id, date desc, id desc);
create index transactions_user_category_idx on public.transactions (user_id, category_id, date desc);
create index transactions_user_method_idx on public.transactions (user_id, payment_method, date desc);
create index transactions_user_fingerprint_idx on public.transactions (user_id, fingerprint);
create index transactions_user_amount_idx on public.transactions (user_id, amount_minor, date);
create index transactions_import_idx on public.transactions (source_import_id) where source_import_id is not null;
create index transactions_user_demo_idx on public.transactions (user_id) where is_demo;

-- ── Import staging rows (preview & approval) ───────────────────────────────────────────
create table public.import_rows (
  id                        uuid primary key default gen_random_uuid(),
  import_id                 uuid not null references public.imports (id) on delete cascade,
  user_id                   uuid not null references public.profiles (id) on delete cascade,
  row_index                 integer not null,
  type                      text not null check (type in ('expense', 'income')),
  amount_minor              bigint not null check (amount_minor > 0),
  date                      date not null,
  description               text not null check (char_length(description) between 1 and 200),
  merchant_name             text check (char_length(merchant_name) <= 120),
  raw_narration             text check (char_length(raw_narration) <= 500),
  raw_line                  text check (char_length(raw_line) <= 1000),
  category_id               uuid not null references public.categories (id) on delete restrict,
  payment_method            text not null default 'other' check (payment_method in ('upi', 'card', 'netbanking', 'cash', 'wallet', 'bank_transfer', 'cheque', 'other')),
  categorisation_method     text not null default 'none',
  categorisation_confidence real not null default 0,
  fingerprint               text not null,
  duplicate_kind            text check (duplicate_kind in ('exact', 'possible')),
  duplicate_transaction_id  uuid,
  include                   boolean not null default true,
  issues                    text[] not null default '{}',
  created_at                timestamptz not null default now()
);
create index import_rows_import_idx on public.import_rows (import_id, row_index);
create index import_rows_user_idx on public.import_rows (user_id);

-- ── Budgets (spend is computed from transactions, never stored) ────────────────────────
create table public.budgets (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.profiles (id) on delete cascade,
  month               text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  category_id         uuid references public.categories (id) on delete cascade,   -- NULL = overall budget
  limit_minor         bigint not null check (limit_minor > 0 and limit_minor <= 10000000000000),
  alert_threshold_pct integer not null default 80 check (alert_threshold_pct between 1 and 100),
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique nulls not distinct (user_id, month, category_id)
);

-- ── Savings goals ───────────────────────────────────────────────────────────────────────
create table public.savings_goals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 60),
  target_minor  bigint not null check (target_minor > 0 and target_minor <= 10000000000000),
  saved_minor   bigint not null default 0 check (saved_minor >= 0),   -- running total, updated atomically with contributions
  target_date   date,
  icon          text not null default 'PiggyBank' check (char_length(icon) <= 40),
  color         text not null default '#FACC15' check (color ~* '^#[0-9a-f]{6}$'),
  status        text not null default 'active' check (status in ('active', 'completed', 'archived')),
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index savings_goals_user_idx on public.savings_goals (user_id, status);

create table public.goal_contributions (
  id            uuid primary key default gen_random_uuid(),
  goal_id       uuid not null references public.savings_goals (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  amount_minor  bigint not null check (amount_minor > 0),
  date          date not null,
  note          text check (char_length(note) <= 200),
  created_at    timestamptz not null default now()
);
create index goal_contributions_goal_idx on public.goal_contributions (goal_id, date desc);

-- ── Notifications ───────────────────────────────────────────────────────────────────────
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  type        text not null check (type in ('budget_threshold', 'budget_exceeded', 'goal_milestone', 'import_complete', 'system')),
  title       text not null check (char_length(title) <= 120),
  body        text not null check (char_length(body) <= 500),
  dedupe_key  text not null,                       -- stops the same alert firing twice
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- ── AI assistant conversations ─────────────────────────────────────────────────────────
create table public.assistant_conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  title       text not null default 'New chat' check (char_length(title) <= 80),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index assistant_conversations_user_idx on public.assistant_conversations (user_id, updated_at desc);

create table public.assistant_messages (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references public.assistant_conversations (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  content          text not null check (char_length(content) <= 8000),
  created_at       timestamptz not null default now()
);
create index assistant_messages_convo_idx on public.assistant_messages (conversation_id, id);

-- ── Keep updated_at fresh ───────────────────────────────────────────────────────────────
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'categories', 'imports', 'transactions', 'budgets', 'savings_goals', 'assistant_conversations']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

-- ── Row Level Security: enabled everywhere, deliberately no policies ───────────────────
alter table public.profiles                enable row level security;
alter table public.categories              enable row level security;
alter table public.imports                 enable row level security;
alter table public.transactions            enable row level security;
alter table public.import_rows             enable row level security;
alter table public.budgets                 enable row level security;
alter table public.savings_goals           enable row level security;
alter table public.goal_contributions      enable row level security;
alter table public.notifications           enable row level security;
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages      enable row level security;

-- ── Supabase-only hardening (skipped on plain Postgres, e.g. in CI) ────────────────────
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all tables in schema public from anon;
    revoke all on all sequences in schema public from anon;
    revoke all on all functions in schema public from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema public from authenticated;
    revoke all on all sequences in schema public from authenticated;
    revoke all on all functions in schema public from authenticated;
  end if;
  -- Future objects created by the migration role must not be exposed to the Data API either.
  if exists (select 1 from pg_roles where rolname in ('anon', 'authenticated')) then
    alter default privileges in schema public revoke all on tables from anon, authenticated;
    alter default privileges in schema public revoke all on sequences from anon, authenticated;
    alter default privileges in schema public revoke all on functions from anon, authenticated;
  end if;

  -- Deleting a Supabase user (dashboard or admin API) removes their profile and, via cascades, all their data.
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    alter table public.profiles
      add constraint profiles_id_fkey foreign key (id) references auth.users (id) on delete cascade;
  end if;
end $$;
