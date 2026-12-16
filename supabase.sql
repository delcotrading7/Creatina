create table if not exists public.creatine_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  status text not null check (status in ('taken', 'missed')),
  primary key (user_id, day)
);

alter table public.creatine_days enable row level security;
revoke all on public.creatine_days from anon;
grant select, insert, update, delete on public.creatine_days to authenticated;

drop policy if exists "Read own creatine days" on public.creatine_days;
create policy "Read own creatine days"
  on public.creatine_days for select
  using ((select auth.uid()) = user_id);

drop policy if exists "Insert own creatine days" on public.creatine_days;
create policy "Insert own creatine days"
  on public.creatine_days for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "Update own creatine days" on public.creatine_days;
create policy "Update own creatine days"
  on public.creatine_days for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own creatine days" on public.creatine_days;
create policy "Delete own creatine days"
  on public.creatine_days for delete
  using ((select auth.uid()) = user_id);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'creatine_days'
     ) then
    execute 'alter publication supabase_realtime add table public.creatine_days';
  end if;
end
$$;
