create table if not exists public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'مستخدم' check (char_length(name) between 1 and 40),
  bio text not null default '' check (char_length(bio) <= 200),
  avatar_url text,
  is_admin boolean not null default false,
  banned boolean not null default false,
  created_at timestamptz not null default now());
create or replace function public.is_admin() returns boolean language sql security definer stable set search_path=public as $$ select coalesce((select is_admin from profiles where id=auth.uid()),false) $$;
create or replace function public.is_active() returns boolean language sql security definer stable set search_path=public as $$ select coalesce((select not banned from profiles where id=auth.uid()),false) $$;
create table if not exists public.posts(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 2000),
  image_path text, image_url text,
  created_at timestamptz not null default now(),
  check (char_length(body) > 0 or image_path is not null));
create index if not exists posts_created on public.posts(created_at desc);
create table if not exists public.likes(
  post_id bigint not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  primary key(post_id,user_id));
create table if not exists public.comments(
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now());
create table if not exists public.reports(
  id bigint generated always as identity primary key,
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  post_id bigint references public.posts(id) on delete cascade,
  comment_id bigint references public.comments(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now());
create table if not exists public.blocks(
  blocker_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  primary key(blocker_id,blocked_id));
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;
create policy "profiles read" on public.profiles for select to authenticated using (true);
create policy "profiles insert own" on public.profiles for insert to authenticated with check (id=auth.uid());
create policy "profiles update own" on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
revoke insert, update on public.profiles from authenticated, anon;
grant insert (id,name,bio,avatar_url) on public.profiles to authenticated;
grant update (name,bio,avatar_url) on public.profiles to authenticated;
create policy "posts read" on public.posts for select to authenticated using (true);
create policy "posts insert" on public.posts for insert to authenticated with check (user_id=auth.uid() and public.is_active());
create policy "posts delete" on public.posts for delete to authenticated using (user_id=auth.uid() or public.is_admin());
create policy "likes read" on public.likes for select to authenticated using (true);
create policy "likes insert" on public.likes for insert to authenticated with check (user_id=auth.uid() and public.is_active());
create policy "likes delete" on public.likes for delete to authenticated using (user_id=auth.uid());
create policy "comments read" on public.comments for select to authenticated using (true);
create policy "comments insert" on public.comments for insert to authenticated with check (user_id=auth.uid() and public.is_active());
create policy "comments delete" on public.comments for delete to authenticated using (user_id=auth.uid() or public.is_admin());
create policy "reports insert" on public.reports for insert to authenticated with check (reporter_id=auth.uid());
create policy "reports admin read" on public.reports for select to authenticated using (public.is_admin());
create policy "reports admin delete" on public.reports for delete to authenticated using (public.is_admin());
create policy "blocks own read" on public.blocks for select to authenticated using (blocker_id=auth.uid());
create policy "blocks own insert" on public.blocks for insert to authenticated with check (blocker_id=auth.uid());
create policy "blocks own delete" on public.blocks for delete to authenticated using (blocker_id=auth.uid());
create or replace function public.admin_set_ban(uid uuid, flag boolean) returns void language plpgsql security definer set search_path=public as $$
begin if not public.is_admin() then raise exception 'no'; end if; update profiles set banned=flag where id=uid and not is_admin; end $$;
create or replace function public.delete_my_account() returns void language plpgsql security definer set search_path=public as $$
begin delete from auth.users where id=auth.uid(); end $$;
revoke all on function public.admin_set_ban(uuid,boolean), public.delete_my_account() from public, anon;
grant execute on function public.admin_set_ban(uuid,boolean), public.delete_my_account() to authenticated;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('social','social',true,1048576,array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy "social insert own" on storage.objects for insert to authenticated with check (bucket_id='social' and (storage.foldername(name))[1]=auth.uid()::text and public.is_active());
create policy "social delete own" on storage.objects for delete to authenticated using (bucket_id='social' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_admin()));
create table if not exists public.friendships(
  id bigint generated always as identity primary key,
  requester_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  check (requester_id <> addressee_id));
create unique index if not exists friendships_pair on public.friendships (least(requester_id,addressee_id), greatest(requester_id,addressee_id));
alter table public.friendships enable row level security;
create policy "fr read" on public.friendships for select to authenticated using (auth.uid() in (requester_id,addressee_id));
create policy "fr insert" on public.friendships for insert to authenticated with check (requester_id=auth.uid() and status='pending' and public.is_active());
create policy "fr accept" on public.friendships for update to authenticated using (addressee_id=auth.uid()) with check (addressee_id=auth.uid());
create policy "fr delete" on public.friendships for delete to authenticated using (auth.uid() in (requester_id,addressee_id));
revoke update on public.friendships from authenticated, anon;
grant update (status) on public.friendships to authenticated;
-- new Supabase projects don't auto-grant table access
grant select on public.profiles to authenticated;
grant select, insert, delete on public.posts, public.likes, public.comments, public.blocks, public.reports, public.friendships to authenticated;
