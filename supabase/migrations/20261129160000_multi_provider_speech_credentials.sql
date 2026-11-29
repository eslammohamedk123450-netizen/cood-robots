create table if not exists public.nova_speech_provider_keys (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('elevenlabs','sonexlabs','ttsforfree')),
  secret_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.nova_speech_provider_keys enable row level security;
revoke all on table public.nova_speech_provider_keys from public, anon, authenticated;
grant all on table public.nova_speech_provider_keys to service_role;

-- Preserve the currently active provider credential during the transition.
insert into public.nova_speech_provider_keys (user_id, provider, secret_id, created_at, updated_at)
select user_id, region, secret_id, created_at, updated_at
from public.nova_speech_settings
where region in ('elevenlabs','sonexlabs','ttsforfree')
on conflict (user_id, provider) do nothing;
