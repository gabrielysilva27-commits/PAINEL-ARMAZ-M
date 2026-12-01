alter table public.receiving_pull_agent_test_release_files
  add column if not exists encoding text not null default 'identity'
  check (encoding in ('identity','gzip-base64'));
