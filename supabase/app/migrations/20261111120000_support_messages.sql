-- Messages from the contact form on the landing support page
-- (apps/landing/src/app/support). No policies: only the landing page's server,
-- with the service-role key, reads or writes it.

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) <= 200),
  email text not null check (char_length(email) <= 320),
  message text not null check (char_length(message) <= 5000),
  created_at timestamptz not null default now()
);

alter table public.support_messages enable row level security;
