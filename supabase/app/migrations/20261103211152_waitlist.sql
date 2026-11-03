-- Waitlist sign-ups from the landing page (apps/landing/src/app/waitlist).
-- No policies: only the landing page's server, with the service-role key,
-- reads or writes it.

create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (char_length(email) <= 320),
  source text,
  created_at timestamptz not null default now()
);

alter table public.waitlist enable row level security;
