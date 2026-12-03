create table if not exists public.rider_push_subscriptions (
  fcm_token text primary key check (length(fcm_token) between 100 and 4096),
  rider_id uuid not null references public.rider_profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists rider_push_subscriptions_rider_id_idx
  on public.rider_push_subscriptions (rider_id);

alter table public.rider_push_subscriptions enable row level security;
revoke all on public.rider_push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.rider_push_subscriptions to authenticated;
grant all on public.rider_push_subscriptions to service_role;

drop policy if exists "Riders can read own push subscriptions" on public.rider_push_subscriptions;
create policy "Riders can read own push subscriptions"
on public.rider_push_subscriptions
for select
to authenticated
using (
  rider_id = (select auth.uid())
  and exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = (select auth.uid()) and rp.is_active
  )
);

drop policy if exists "Active riders can register own push subscriptions" on public.rider_push_subscriptions;
create policy "Active riders can register own push subscriptions"
on public.rider_push_subscriptions
for insert
to authenticated
with check (
  rider_id = (select auth.uid())
  and exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = (select auth.uid()) and rp.is_active
  )
);

drop policy if exists "Active riders can update own push subscriptions" on public.rider_push_subscriptions;
create policy "Active riders can update own push subscriptions"
on public.rider_push_subscriptions
for update
to authenticated
using (
  rider_id = (select auth.uid())
  and exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = (select auth.uid()) and rp.is_active
  )
)
with check (
  rider_id = (select auth.uid())
  and exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = (select auth.uid()) and rp.is_active
  )
);

drop policy if exists "Active riders can remove own push subscriptions" on public.rider_push_subscriptions;
create policy "Active riders can remove own push subscriptions"
on public.rider_push_subscriptions
for delete
to authenticated
using (
  rider_id = (select auth.uid())
  and exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = (select auth.uid()) and rp.is_active
  )
);
