create table if not exists public.receiving_pull_agent_test_releases (
  version text primary key,
  slot_code text not null check (slot_code = 'ADM'),
  hostname text not null check (hostname = 'IMP02408'),
  min_updater_version text not null default '2',
  manifest jsonb not null,
  commit_sha text,
  notes text,
  status text not null default 'testing' check (status in ('testing','disabled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.receiving_pull_agent_test_release_files (
  version text not null references public.receiving_pull_agent_test_releases(version) on delete cascade,
  target text not null,
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  content_base64 text not null,
  content_type text not null default 'application/octet-stream',
  created_at timestamptz not null default now(),
  primary key (version, target),
  check (target in ('app/package.json','app/lib/existing_edge.node','app/lib/inventory-counts-diagnostics.js'))
);
create index if not exists receiving_pull_agent_test_releases_scope_idx
  on public.receiving_pull_agent_test_releases(slot_code, hostname, status, expires_at);
alter table public.receiving_pull_agent_test_releases enable row level security;
alter table public.receiving_pull_agent_test_release_files enable row level security;
