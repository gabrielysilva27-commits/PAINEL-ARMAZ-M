alter table public.receiving_pull_agent_test_releases
  add column if not exists artifact_url text;
