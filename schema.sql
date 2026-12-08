-- Initial schema for Super AI Hub. Apply once through the Supabase migration flow.
begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  credits integer not null default 50 check (credits >= 0),
  created_at timestamptz not null default now()
);

create table public.providers (
  id bigint generated always as identity primary key,
  name text not null,
  kind text not null,
  endpoint text,
  model text,
  api_key text not null,
  tasks text not null default '',
  priority integer not null default 1,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.payments (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  plan text not null,
  amount integer not null check (amount > 0),
  credits integer not null check (credits > 0),
  note text not null default '',
  image text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create table public.settings (
  key text primary key,
  value text not null default ''
);

alter table public.profiles enable row level security;
alter table public.providers enable row level security;
alter table public.payments enable row level security;
alter table public.settings enable row level security;

revoke all on public.profiles, public.providers, public.payments, public.settings from public, anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on public.profiles, public.providers, public.payments, public.settings to service_role;
grant usage, select on sequence public.providers_id_seq, public.payments_id_seq to service_role;

create policy "service role manages profiles" on public.profiles for all to service_role using (true) with check (true);
create policy "service role manages providers" on public.providers for all to service_role using (true) with check (true);
create policy "service role manages payments" on public.payments for all to service_role using (true) with check (true);
create policy "service role manages settings" on public.settings for all to service_role using (true) with check (true);

create or replace function public.spend_credits(uid uuid, amt integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  remaining integer;
begin
  if uid is null or amt is null or amt <= 0 then
    return -1;
  end if;

  update public.profiles
  set credits = credits - amt
  where id = uid and credits >= amt
  returning credits into remaining;

  return coalesce(remaining, -1);
end;
$$;

create or replace function public.add_credits(uid uuid, amt integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  balance integer;
begin
  if uid is null or amt is null or amt <= 0 then
    return -1;
  end if;

  update public.profiles
  set credits = credits + amt
  where id = uid
  returning credits into balance;

  return coalesce(balance, -1);
end;
$$;

revoke all on function public.spend_credits(uuid, integer), public.add_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, integer), public.add_credits(uuid, integer) to service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles(id, email, credits)
  values (new.id, new.email, 50)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

insert into public.settings(key, value) values ('card', ''), ('owner', '') on conflict (key) do nothing;

commit;
