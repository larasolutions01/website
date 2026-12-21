-- LARA Admin insights
-- Run in the Supabase SQL editor after 0001 and 0002 (or via `supabase db push`).
--
-- 1. lara_ai_usage: one row per LARA AI generation, for the admin dashboard
--    (popular tools, active members, AI cost). Stores only who, which tool,
--    when, the outcome and token counts — never what the member typed or the
--    AI's answer. If a member deletes their account, their rows stay as
--    anonymous counts (user_id becomes null).
--    Access: RLS on with NO policies, so only the website server (service-role
--    key) can read or write it.
-- 2. Lead pipeline stages: adds "won" and "lost" (replacing "closed").

create table if not exists public.lara_ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  tool text not null,
  status text not null default 'ok',
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  model text
);

create index if not exists lara_ai_usage_created_at_idx on public.lara_ai_usage (created_at desc);
create index if not exists lara_ai_usage_user_idx on public.lara_ai_usage (user_id);

alter table public.lara_ai_usage enable row level security;
-- Intentionally no policies: only the service role (which bypasses RLS) can read/write.
revoke all on public.lara_ai_usage from anon, authenticated;

alter table if exists public.leads drop constraint if exists leads_status_check;
alter table if exists public.leads
  add constraint leads_status_check check (status in ('new', 'contacted', 'qualified', 'won', 'lost', 'closed', 'spam'));
