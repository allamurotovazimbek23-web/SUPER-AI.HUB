-- Supabase > SQL Editor ichida bir marta ishga tushiring
create table if not exists profiles(id uuid primary key, email text, credits int not null default 50, created_at timestamptz default now());
create table if not exists providers(id bigint generated always as identity primary key, name text, kind text, endpoint text, model text, api_key text, tasks text default '', priority int default 1, enabled boolean default true);
create table if not exists payments(id bigint generated always as identity primary key, user_id uuid, email text, plan text, amount int, credits int, note text, image text, status text default 'pending', created_at timestamptz default now());
create table if not exists settings(key text primary key, value text);
alter table profiles enable row level security;
alter table providers enable row level security;
alter table payments enable row level security;
alter table settings enable row level security;
insert into settings(key,value) values('card',''),('owner','') on conflict do nothing;

create or replace function spend_credits(uid uuid, amt int) returns int language plpgsql security definer as $$
declare n int;
begin
  update profiles set credits = credits - amt where id = uid and credits >= amt returning credits into n;
  if n is null then return -1; end if;
  return n;
end $$;

create or replace function add_credits(uid uuid, amt int) returns int language plpgsql security definer as $$
declare n int;
begin
  update profiles set credits = credits + amt where id = uid returning credits into n;
  return coalesce(n, -1);
end $$;
revoke execute on function spend_credits(uuid,int), add_credits(uuid,int) from public, anon, authenticated;
grant execute on function spend_credits(uuid,int), add_credits(uuid,int) to service_role;

create or replace function handle_new_user() returns trigger language plpgsql security definer as $$
begin
  insert into profiles(id,email,credits) values(new.id,new.email,50) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
