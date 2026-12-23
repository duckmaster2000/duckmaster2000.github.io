-- USAAIO Prep: accounts, shared folders and suggestions.
--
-- Run this in your Supabase project: SQL Editor -> New query -> paste all of it -> Run. It is safe to run again
-- after a change: it keeps the data and replaces the functions, triggers and policies.
-- Then add the moderators (see supabase/README.md); their addresses are not kept in this public repository.
--
-- Who can do what (row level security, at the bottom):
--   profiles        an account is optional; everyone with one has a profile, made when they sign up; each person
--                   reads and edits their own, moderators read all (to see who sent a suggestion)
--   shared_folders  folders everyone can see, with or without an account, in Curated or Public of the Lessons,
--                   Teaching or Problemset tab; anyone signed in adds their own to Public, only moderators add to Curated;
--                   owners and moderators remove
--   suggestions     sent by anyone; without an account anonymously (no author), and at most 30 of those an hour
--                   in all; read by the sender and the moderators; moderators close them
--   moderators      a list of email addresses, read only inside the database
--   folder_pictures the picture (emoji or image) a moderator gave a Curated folder of the Lessons or Teaching
--                   tab, by its name: everyone sees it on their copy of that folder; moderators change it
--   site_workspaces what moderators made of the Lessons and Teaching tabs and of the Problemset's class folders: one
--                   row per tab, seen by everyone; moderators save it, through save_site_workspace(). Older copies
--                   go to site_workspace_history, which only moderators read
--   individual_workspaces  each person's Individual tab (My lessons, My teaching materials): one row per
--                   account, read and changed only by its owner
--   share_links     a copy of one of your Individual folders behind a link (Share): not listed anywhere; anyone
--                   with the link reads it, through read_share_link(); its owner makes, updates and deletes it

-- ------------------------------------------------------------------ tables

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null check (char_length(full_name) between 3 and 80 and full_name ~ '\S+\s+\S+'),
  username   text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  role       text not null default 'student' check (role in ('student', 'teacher', 'other')),
  created_at timestamptz not null default now()
);

create table if not exists public.moderators (
  email text primary key check (email = lower(email))
);

create table if not exists public.shared_folders (
  id         uuid primary key default gen_random_uuid(),
  space      text not null check (space in ('lessons', 'teaching', 'problemset')),
  shelf      text not null check (shelf in ('curated', 'public')),
  folder     jsonb not null check (jsonb_typeof(folder) = 'object' and octet_length(folder::text) < 2000000),
  owner      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  author     text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists shared_folders_space on public.shared_folders (space, shelf, created_at);

create table if not exists public.folder_pictures (
  space      text not null check (space in ('lessons', 'teaching')),
  folder     text not null check (char_length(folder) between 1 and 80),
  emoji      text not null default '' check (char_length(emoji) <= 16),
  image      text not null default '' check (image = '' or (char_length(image) <= 700000 and image ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$')),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (space, folder)
);

create table if not exists public.site_workspaces (
  space      text primary key check (space in ('lessons', 'teaching', 'problemset')),
  workspace  jsonb not null check (jsonb_typeof(workspace) = 'object' and octet_length(workspace::text) < 5000000),
  version    integer not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists public.site_workspace_history (
  id         bigint generated always as identity primary key,
  space      text not null,
  workspace  jsonb not null,
  version    integer not null,
  made_at    timestamptz not null,                       -- when this copy was saved
  kept_at    timestamptz not null default now(),         -- when it was replaced
  changed_by uuid references auth.users (id) on delete set null    -- who replaced it
);
create index if not exists site_workspace_history_space on public.site_workspace_history (space, id desc);

create table if not exists public.individual_workspaces (
  owner      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  workspace  jsonb not null check (jsonb_typeof(workspace) = 'object' and octet_length(workspace::text) < 5000000),
  updated_at timestamptz not null default now()
);

create table if not exists public.suggestions (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('curated', 'change', 'public')),
  space           text not null check (space in ('lessons', 'teaching', 'problemset')),
  target          text not null default '' check (char_length(target) <= 200),
  folder          jsonb check (folder is null or (jsonb_typeof(folder) = 'object' and octet_length(folder::text) < 2000000)),
  message         text not null default '' check (char_length(message) <= 4000),
  author          uuid default auth.uid() references public.profiles (id) on delete cascade,   -- null: anonymous
  author_name     text not null default '',
  author_username text not null default '',
  author_email    text not null default '',
  status          text not null default 'open' check (status in ('open', 'accepted', 'declined')),
  created_at      timestamptz not null default now(),
  check (folder is not null or char_length(trim(message)) > 0)
);
create index if not exists suggestions_open on public.suggestions (status, created_at);
-- made before accounts were optional: a suggestion without an account has no author
alter table public.suggestions alter column author drop not null;
-- the Problemset tab has Curated and Public too (a database made before it allowed only Lessons and Teaching)
alter table public.shared_folders drop constraint if exists shared_folders_space_check;
alter table public.shared_folders add constraint shared_folders_space_check check (space in ('lessons', 'teaching', 'problemset'));
alter table public.suggestions drop constraint if exists suggestions_space_check;
alter table public.suggestions add constraint suggestions_space_check check (space in ('lessons', 'teaching', 'problemset'));

-- ------------------------------------------------------------------ functions

-- A new sign-up's profile, from what the sign-up form sent (js/account.js).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, username, role)
  values (
    new.id,
    trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')),
    lower(trim(coalesce(new.raw_user_meta_data ->> 'username', ''))),
    coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'student')
  );
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Whether the person signed in is a moderator: their confirmed email address is on the list.
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.moderators m join auth.users u on lower(u.email) = m.email
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$$;

-- For the sign-up form: is this username taken? (Says nothing else about anyone.)
create or replace function public.username_taken(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where username = lower(trim(name)));
$$;

-- A shared folder shows its owner's username. Only a moderator may give it another owner (the author of a
-- suggestion they accept).
create or replace function public.shared_folder_author() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_moderator() then
    new.owner := auth.uid();
  end if;
  new.author := coalesce((select username from public.profiles where id = new.owner), '');
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists shared_folder_author on public.shared_folders;
create trigger shared_folder_author before insert on public.shared_folders
  for each row execute function public.shared_folder_author();

-- A suggestion carries its sender's name, username and email for the moderators, and always starts open. One
-- sent without an account has none of them; so that nobody can flood the moderators, at most 30 of those come in
-- an hour, from everyone together.
create or replace function public.suggestion_author() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.author := auth.uid();
  if new.author is null and (select count(*) from public.suggestions
                             where author is null and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many anonymous suggestions; try again later';
  end if;
  new.status := 'open';
  new.created_at := now();
  select p.full_name, p.username, coalesce(u.email, '')
    into new.author_name, new.author_username, new.author_email
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = new.author;
  new.author_name := coalesce(new.author_name, '');          -- no profile found: blanks, not nulls
  new.author_username := coalesce(new.author_username, '');
  new.author_email := coalesce(new.author_email, '');
  return new;
end;
$$;
drop trigger if exists suggestion_author on public.suggestions;
create trigger suggestion_author before insert on public.suggestions
  for each row execute function public.suggestion_author();

-- A new username (Settings on the site) shows on the folders that person shared before.
create or replace function public.profile_renamed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.shared_folders set author = new.username where owner = new.id;
  return new;
end;
$$;
drop trigger if exists profile_renamed on public.profiles;
create trigger profile_renamed after update of username on public.profiles
  for each row when (new.username is distinct from old.username) execute function public.profile_renamed();

-- Moderators change only a suggestion's status.
create or replace function public.suggestion_status_only() returns trigger
language plpgsql as $$
begin
  if (new.kind, new.space, new.target, new.folder, new.message, new.author, new.created_at)
     is distinct from (old.kind, old.space, old.target, old.folder, old.message, old.author, old.created_at) then
    raise exception 'only the status of a suggestion can change';
  end if;
  return new;
end;
$$;
drop trigger if exists suggestion_status_only on public.suggestions;
create trigger suggestion_status_only before update on public.suggestions
  for each row execute function public.suggestion_status_only();

-- A shared folder's picture (emoji and image), changed by its owner or a moderator; nothing else of it changes.
create or replace function public.set_shared_picture(folder_id uuid, new_emoji text, new_image text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  new_emoji := coalesce(new_emoji, '');
  new_image := coalesce(new_image, '');
  if char_length(new_emoji) > 16 then raise exception 'That emoji is too long.'; end if;
  if new_image <> '' and (char_length(new_image) > 700000 or new_image !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$') then
    raise exception 'That picture can''t be used.';
  end if;
  update public.shared_folders
     set folder = jsonb_set(jsonb_set(folder, '{emoji}', to_jsonb(new_emoji)), '{image}', to_jsonb(new_image))
   where id = folder_id and (owner = auth.uid() or public.is_moderator());
  if not found then raise exception 'permission denied: only the person who shared it and moderators can'; end if;
end;
$$;
revoke all on function public.set_shared_picture(uuid, text, text) from public, anon;

-- A moderator saves what everyone sees in a tab. expected: the version it was changed from (0: nothing saved
-- yet). Returns the new version, or null, having saved nothing, when someone else saved meanwhile: the site
-- then puts the two together and tries again. The copy replaced is kept (at most one every 10 minutes, and the
-- last 50 of a tab).
create or replace function public.save_site_workspace(for_space text, new_workspace jsonb, expected integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  was public.site_workspaces%rowtype;
begin
  if not public.is_moderator() then raise exception 'only moderators can change this for everyone'; end if;
  select * into was from public.site_workspaces where space = for_space for update;
  if not found then
    if coalesce(expected, 0) <> 0 then return null; end if;
    insert into public.site_workspaces (space, workspace) values (for_space, new_workspace) on conflict (space) do nothing;
    if not found then return null; end if;
    return 1;
  end if;
  if expected is distinct from was.version then return null; end if;
  if not exists (select 1 from public.site_workspace_history h where h.space = for_space and h.kept_at > now() - interval '10 minutes') then
    insert into public.site_workspace_history (space, workspace, version, made_at, changed_by)
      values (was.space, was.workspace, was.version, was.updated_at, auth.uid());
    delete from public.site_workspace_history h where h.space = for_space
      and h.id not in (select k.id from public.site_workspace_history k where k.space = for_space order by k.id desc limit 50);
  end if;
  update public.site_workspaces set workspace = new_workspace, version = was.version + 1, updated_at = now() where space = for_space;
  return was.version + 1;
end;
$$;
revoke all on function public.save_site_workspace(text, jsonb, integer) from public, anon;

-- ------------------------------------------------------------------ who can do what

alter table public.profiles enable row level security;
alter table public.moderators enable row level security;      -- no policies: not readable from the site
alter table public.shared_folders enable row level security;
alter table public.suggestions enable row level security;
alter table public.individual_workspaces enable row level security;
alter table public.folder_pictures enable row level security;
alter table public.site_workspaces enable row level security;
alter table public.site_workspace_history enable row level security;

drop policy if exists "read own profile, moderators read all" on public.profiles;
create policy "read own profile, moderators read all" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_moderator());
-- normally the sign-up trigger makes it; this is for an account made before this file was run
drop policy if exists "make own profile" on public.profiles;
create policy "make own profile" on public.profiles
  for insert to authenticated with check (id = auth.uid());
drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "signed in people see shared folders" on public.shared_folders;
drop policy if exists "everyone sees shared folders" on public.shared_folders;
create policy "everyone sees shared folders" on public.shared_folders
  for select to anon, authenticated using (true);
drop policy if exists "add own to Public, moderators to either" on public.shared_folders;
create policy "add own to Public, moderators to either" on public.shared_folders
  for insert to authenticated with check ((shelf = 'public' and owner = auth.uid()) or public.is_moderator());
drop policy if exists "owners and moderators remove" on public.shared_folders;
create policy "owners and moderators remove" on public.shared_folders
  for delete to authenticated using (owner = auth.uid() or public.is_moderator());

drop policy if exists "everyone sees folder pictures" on public.folder_pictures;
create policy "everyone sees folder pictures" on public.folder_pictures
  for select to anon, authenticated using (true);
drop policy if exists "moderators set folder pictures" on public.folder_pictures;
create policy "moderators set folder pictures" on public.folder_pictures
  for all to authenticated using (public.is_moderator()) with check (public.is_moderator());

-- (saved only through save_site_workspace)
drop policy if exists "everyone sees the site's tabs" on public.site_workspaces;
create policy "everyone sees the site's tabs" on public.site_workspaces
  for select to anon, authenticated using (true);
drop policy if exists "moderators read older copies" on public.site_workspace_history;
create policy "moderators read older copies" on public.site_workspace_history
  for select to authenticated using (public.is_moderator());

drop policy if exists "own Individual tab" on public.individual_workspaces;
create policy "own Individual tab" on public.individual_workspaces
  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "send suggestions" on public.suggestions;
create policy "send suggestions" on public.suggestions
  for insert to anon, authenticated with check (author is not distinct from auth.uid());   -- anonymous: both null
drop policy if exists "senders and moderators read" on public.suggestions;
create policy "senders and moderators read" on public.suggestions
  for select to authenticated using (author = auth.uid() or public.is_moderator());
drop policy if exists "moderators close" on public.suggestions;
create policy "moderators close" on public.suggestions
  for update to authenticated using (public.is_moderator()) with check (public.is_moderator());

-- Newer Supabase projects don't let the site's roles use new tables until told to. Which rows each person
-- may read or change is still decided by the policies above.
grant usage on schema public to anon, authenticated;
grant select, insert on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (full_name, username, role) on public.profiles to authenticated;   -- Settings: nothing else
grant select, insert, delete on public.shared_folders to authenticated;
grant select on public.shared_folders to anon;
grant select, insert, update on public.suggestions to authenticated;
grant insert on public.suggestions to anon;
grant select, insert, update, delete on public.individual_workspaces to authenticated;
grant select on public.folder_pictures to anon, authenticated;
grant insert, update, delete on public.folder_pictures to authenticated;
grant execute on function public.set_shared_picture(uuid, text, text) to authenticated;
revoke all on public.site_workspaces, public.site_workspace_history from anon, authenticated;
grant select on public.site_workspaces to anon, authenticated;
grant select on public.site_workspace_history to authenticated;
grant execute on function public.save_site_workspace(text, jsonb, integer) to authenticated;
revoke all on public.moderators from anon, authenticated;

grant execute on function public.username_taken(text) to anon, authenticated;
grant execute on function public.is_moderator() to authenticated;

-- ------------------------------------------------------------------ sharing links (at the end, so it can be run alone)

-- A folder from someone's Individual tab, shared by a link instead of being published. Nobody can list these:
-- the table has no policy for others, and the link's id (122 random bits) is the only way in, through
-- read_share_link(). The owner keeps it up to date as they change their folder, and can delete it.
create table if not exists public.share_links (
  id         uuid primary key default gen_random_uuid(),
  space      text not null check (space in ('lessons', 'teaching')),
  folder     jsonb not null check (jsonb_typeof(folder) = 'object' and octet_length(folder::text) < 2000000),
  owner      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  author     text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists share_links_owner on public.share_links (owner);

-- The owner is whoever is signed in, shown by username; at most 200 links each.
create or replace function public.share_link_author() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.share_links where owner = auth.uid()) >= 200 then
      raise exception 'too many sharing links';
    end if;
    new.created_at := now();
  else
    new.id := old.id;
    new.created_at := old.created_at;
  end if;
  new.owner := auth.uid();
  new.author := coalesce((select username from public.profiles where id = new.owner), '');
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists share_link_author on public.share_links;
create trigger share_link_author before insert or update on public.share_links
  for each row execute function public.share_link_author();

-- What a link shows, for anyone who has it (with or without an account).
create or replace function public.read_share_link(link uuid)
returns table (space text, folder jsonb, author text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.space, s.folder, s.author, s.updated_at from public.share_links s where s.id = link;
$$;

alter table public.share_links enable row level security;
drop policy if exists "own sharing links" on public.share_links;
create policy "own sharing links" on public.share_links
  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

revoke all on public.share_links from anon, authenticated;
grant select, insert, update, delete on public.share_links to authenticated;
revoke all on function public.read_share_link(uuid) from public;
grant execute on function public.read_share_link(uuid) to anon, authenticated;
revoke all on function public.share_link_author() from public, anon, authenticated;
