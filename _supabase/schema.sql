-- VLS · 강좌 등록(instructor-register.html) 저장용 Supabase 스키마
-- Supabase 대시보드 → SQL Editor 에 전체를 붙여넣고 Run 하세요. 여러 번 실행해도 안전합니다.
--
-- 보안 모델
--   · 사이트 방문자(anon)는 "등록(INSERT)"만 할 수 있습니다. 조회·수정·삭제는 불가.
--   · 등록된 내용과 이미지는 대시보드(관리자)에서만 확인합니다.
--   · 이미지 버킷은 비공개이며 JPG·PNG·WEBP·GIF, 장당 10MB 이하만 허용합니다.

-- ── 1. 강좌 등록 (텍스트) ───────────────────────────────
create table if not exists public.course_registrations (
  id               uuid primary key,
  created_at       timestamptz not null default now(),
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'rejected')),
  category         text not null check (category in ('AI', 'AIGC', 'DESIGN', 'CONTENT')),
  title            text not null check (char_length(title) between 1 and 30),
  summary          text not null check (char_length(summary) between 1 and 40),
  instructor_name  text not null check (char_length(instructor_name) between 1 and 50),
  instructor_org   text not null check (char_length(instructor_org) between 1 and 100),
  instructor_email text not null check (instructor_email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  data             jsonb not null default '{}'::jsonb   -- 폼 전체 내용 (운영 정보·수업 진행·배우는 것 등)
                   check (pg_column_size(data) < 200000)
);

comment on table public.course_registrations is '강사 강좌 등록 요청 (instructor-register.html)';

-- ── 2. 결과물 예시 이미지 (메타데이터) ─────────────────
create table if not exists public.course_registration_images (
  id              bigint generated always as identity primary key,
  registration_id uuid not null references public.course_registrations (id) on delete cascade,
  position        smallint not null check (position between 0 and 19),
  storage_path    text not null unique,            -- course-images 버킷 안의 경로
  kind            text not null default 'IMAGE' check (kind in ('IMAGE', 'VIDEO', 'PROMPT')),
  caption         text not null default '' check (char_length(caption) <= 200),
  prompt          text not null default '' check (char_length(prompt) <= 500),
  original_name   text not null default '' check (char_length(original_name) <= 255),
  content_type    text not null default '',
  size_bytes      integer not null default 0 check (size_bytes between 0 and 10485760),
  created_at      timestamptz not null default now(),
  unique (registration_id, position)
);

create index if not exists course_registration_images_reg_idx
  on public.course_registration_images (registration_id);

-- ── 3. 권한 (RLS): 방문자는 INSERT 만 ───────────────────
alter table public.course_registrations       enable row level security;
alter table public.course_registration_images enable row level security;

grant usage on schema public to anon;
grant insert on public.course_registrations       to anon;
grant insert on public.course_registration_images to anon;

drop policy if exists "anon can submit registration" on public.course_registrations;
create policy "anon can submit registration"
  on public.course_registrations for insert to anon
  with check (status = 'pending');

drop policy if exists "anon can attach images" on public.course_registration_images;
create policy "anon can attach images"
  on public.course_registration_images for insert to anon
  with check (storage_path like registration_id::text || '/%');

-- ── 4. 이미지 저장소 (Storage 버킷) ─────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('course-images', 'course-images', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 방문자는 "<등록 uuid>/파일" 경로로 새 파일 업로드만 가능 (덮어쓰기·조회·삭제 불가)
drop policy if exists "anon can upload course images" on storage.objects;
create policy "anon can upload course images"
  on storage.objects for insert to anon
  with check (
    bucket_id = 'course-images'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );

-- ── 5. 관리자용 보기: 등록 + 이미지 수 ──────────────────
create or replace view public.course_registrations_overview
with (security_invoker = true) as
select r.id, r.created_at, r.status, r.category, r.title, r.summary,
       r.instructor_name, r.instructor_org, r.instructor_email,
       count(i.id) as image_count
from public.course_registrations r
left join public.course_registration_images i on i.registration_id = r.id
group by r.id
order by r.created_at desc;

revoke all on public.course_registrations_overview from anon;

-- ── 6. 공개 조회: 승인(approved)된 강좌만, 강사 연락처 제외 ─────
-- 관리자가 승인할 때 강좌 코드(예: E-09)를 함께 입력합니다.
alter table public.course_registrations add column if not exists course_code text;

create or replace function public.is_approved_registration(reg_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.course_registrations
    where id::text = reg_id and status = 'approved'
  );
$$;

-- course.html?id=<uuid> 에서 호출. 연락처(iemail·itel)는 응답에서 제거합니다.
create or replace function public.get_course(course_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id,
    'course_code', r.course_code,
    'category', r.category,
    'title', r.title,
    'summary', r.summary,
    'instructor_name', r.instructor_name,
    'instructor_org', r.instructor_org,
    'data', r.data - 'iemail' - 'itel' - '_agree',
    'images', coalesce((
      select jsonb_agg(jsonb_build_object(
               'position', i.position, 'path', i.storage_path, 'kind', i.kind,
               'caption', i.caption, 'prompt', i.prompt) order by i.position)
      from public.course_registration_images i
      where i.registration_id = r.id), '[]'::jsonb)
  )
  from public.course_registrations r
  where r.id = course_id and r.status = 'approved';
$$;

revoke all on function public.is_approved_registration(text) from public;
revoke all on function public.get_course(uuid) from public;
grant execute on function public.is_approved_registration(text) to anon, authenticated;
grant execute on function public.get_course(uuid) to anon, authenticated;

-- 승인된 강좌의 이미지만 방문자가 볼 수 있음 (서명 URL 발급용)
drop policy if exists "anon can view approved course images" on storage.objects;
create policy "anon can view approved course images"
  on storage.objects for select to anon
  using (
    bucket_id = 'course-images'
    and public.is_approved_registration((storage.foldername(name))[1])
  );

-- ── 7. 메뉴판 목록: 승인된 강좌 카드용 요약 ─────────────
create or replace function public.list_courses()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id,
    'course_code', r.course_code,
    'category', r.category,
    'title', r.title,
    'summary', r.summary,
    'format', r.data ->> 'format',
    'hours', r.data ->> 'hours'
  )
  from public.course_registrations r
  where r.status = 'approved'
  order by r.course_code nulls last, r.created_at;
$$;

revoke all on function public.list_courses() from public;
grant execute on function public.list_courses() to anon, authenticated;

-- ── 8. 회원 정보 (signup.html / login.html / mypage.html) ─────
-- 로그인 계정은 Supabase Auth(auth.users)가 관리하고, 회원 정보는 이 표에 저장합니다.
-- 가입하면 트리거가 가입 폼 내용(user_metadata)으로 자동으로 한 줄을 만듭니다.
-- 회원은 본인 정보만 보고 고칠 수 있습니다. role·email 은 회원이 바꿀 수 없습니다.
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null default '',
  name        text not null default '' check (char_length(name) <= 40),
  member_type text not null default 'individual'
              check (member_type in ('individual', 'group', 'student')),
  org         text not null default '' check (char_length(org) <= 60),
  phone       text not null default '' check (phone ~ '^[0-9+ -]{0,20}$'),
  marketing   boolean not null default false,
  role        text not null default 'member' check (role in ('member', 'admin')),
  agreed_at   timestamptz,                       -- 필수 약관 동의 시각 (가입 시각)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.profiles is '일반 회원 정보 (가입 시 자동 생성)';

alter table public.profiles enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (name, member_type, org, phone, marketing) on public.profiles to authenticated;

drop policy if exists "member can read own profile" on public.profiles;
create policy "member can read own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "member can update own profile" on public.profiles;
create policy "member can update own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 가입하면 auth.users 의 가입 폼 값(user_metadata)으로 profiles 한 줄을 만듭니다.
-- 값이 이상해도 가입 자체가 막히지 않도록 안전하게 걸러 넣습니다.
create or replace function public.handle_new_member()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, email, name, member_type, org, phone, marketing, agreed_at)
  values (
    new.id,
    coalesce(new.email, ''),
    left(btrim(coalesce(m ->> 'name', '')), 40),
    case when m ->> 'member_type' in ('individual', 'group', 'student')
         then m ->> 'member_type' else 'individual' end,
    left(btrim(coalesce(m ->> 'org', '')), 60),
    case when coalesce(m ->> 'phone', '') ~ '^[0-9+ -]{0,20}$' then coalesce(m ->> 'phone', '') else '' end,
    coalesce(m ->> 'marketing', '') = 'true',
    new.created_at
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_member();

-- 로그인 이메일이 바뀌면 profiles.email 도 맞춥니다.
create or replace function public.handle_member_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end $$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_member_email();

-- 수정 시각 자동 기록
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- 트리거 함수는 사이트에서 직접 부를 수 없게 막습니다.
revoke all on function public.handle_new_member() from public, anon, authenticated;
revoke all on function public.handle_member_email() from public, anon, authenticated;

-- 이 표를 만들기 전에 가입한 회원도 채워 넣습니다.
insert into public.profiles (id, email, name, member_type, org, phone, marketing, agreed_at)
select u.id,
       coalesce(u.email, ''),
       left(btrim(coalesce(u.raw_user_meta_data ->> 'name', '')), 40),
       case when u.raw_user_meta_data ->> 'member_type' in ('individual', 'group', 'student')
            then u.raw_user_meta_data ->> 'member_type' else 'individual' end,
       left(btrim(coalesce(u.raw_user_meta_data ->> 'org', '')), 60),
       case when coalesce(u.raw_user_meta_data ->> 'phone', '') ~ '^[0-9+ -]{0,20}$'
            then coalesce(u.raw_user_meta_data ->> 'phone', '') else '' end,
       coalesce(u.raw_user_meta_data ->> 'marketing', '') = 'true',
       u.created_at
from auth.users u
on conflict (id) do nothing;

-- ── 9. 관리자용 보기: 회원 목록 ─────────────────────────
create or replace view public.members_overview
with (security_invoker = true) as
select p.created_at as joined_at, p.name, p.email, p.member_type, p.org, p.phone,
       p.marketing, p.role, u.email_confirmed_at is not null as email_confirmed,
       u.last_sign_in_at
from public.profiles p
join auth.users u on u.id = p.id
order by p.created_at desc;

revoke all on public.members_overview from anon, authenticated;

-- ── 10. 강좌 등록은 회원만, 등록한 강사가 나중에 수정 ─────────
-- · 로그인한 회원만 강좌를 등록합니다. 등록한 사람(user_id)이 함께 저장됩니다.
-- · 본인 강좌만 보고 고칠 수 있습니다 (instructor-register.html?edit=<id>, mypage.html "내 강좌").
-- · 고치면 상태가 다시 '검토 중(pending)'이 되어 메뉴판에서 빠지고, 관리자가 다시 승인하면 공개됩니다.
--   강좌 코드(course_code)는 그대로 유지됩니다.
alter table public.course_registrations
  add column if not exists user_id uuid references auth.users (id) on delete set null;
alter table public.course_registrations add column if not exists updated_at timestamptz;
alter table public.course_registrations alter column user_id set default auth.uid();
create index if not exists course_registrations_user_idx on public.course_registrations (user_id);

-- 비회원(anon) 등록은 더 이상 받지 않습니다.
drop policy if exists "anon can submit registration" on public.course_registrations;
drop policy if exists "anon can attach images" on public.course_registration_images;
drop policy if exists "anon can upload course images" on storage.objects;
revoke insert on public.course_registrations from anon;
revoke insert on public.course_registration_images from anon;

-- 회원 권한 (칸 단위): 상태·강좌 코드·등록자는 회원이 바꿀 수 없습니다.
revoke all on public.course_registrations from authenticated;
revoke all on public.course_registration_images from authenticated;
grant select on public.course_registrations to authenticated;
grant insert (id, category, title, summary, instructor_name, instructor_org, instructor_email, data)
  on public.course_registrations to authenticated;
grant update (category, title, summary, instructor_name, instructor_org, instructor_email, data)
  on public.course_registrations to authenticated;
grant select, insert, delete on public.course_registration_images to authenticated;
revoke all on public.course_registrations_overview from authenticated;

drop policy if exists "member reads own registrations" on public.course_registrations;
create policy "member reads own registrations"
  on public.course_registrations for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "member submits registration" on public.course_registrations;
create policy "member submits registration"
  on public.course_registrations for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'pending' and course_code is null);

drop policy if exists "member edits own registration" on public.course_registrations;
create policy "member edits own registration"
  on public.course_registrations for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and status = 'pending');

-- 회원이 고치면 다시 검토 대기로. 관리자(대시보드) 수정은 상태를 그대로 둡니다.
create or replace function public.registration_edited()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.status      := 'pending';
    new.course_code := old.course_code;
    new.user_id     := old.user_id;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists course_registrations_edited on public.course_registrations;
create trigger course_registrations_edited
  before update on public.course_registrations
  for each row execute function public.registration_edited();

-- 본인 강좌인지 (이미지 표·저장소 권한에서 사용)
create or replace function public.owns_registration(reg_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.course_registrations
    where id::text = reg_id and user_id = (select auth.uid())
  );
$$;
revoke all on function public.owns_registration(text) from public, anon;
grant execute on function public.owns_registration(text) to authenticated;

drop policy if exists "member reads own images" on public.course_registration_images;
create policy "member reads own images"
  on public.course_registration_images for select to authenticated
  using (public.owns_registration(registration_id::text));

drop policy if exists "member attaches images" on public.course_registration_images;
create policy "member attaches images"
  on public.course_registration_images for insert to authenticated
  with check (public.owns_registration(registration_id::text)
              and storage_path like registration_id::text || '/%');

drop policy if exists "member removes images" on public.course_registration_images;
create policy "member removes images"
  on public.course_registration_images for delete to authenticated
  using (public.owns_registration(registration_id::text));

-- 저장소: 본인 강좌 폴더(<등록 id>/)에만 올리기·보기·지우기
drop policy if exists "member uploads own course images" on storage.objects;
create policy "member uploads own course images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'course-images' and public.owns_registration((storage.foldername(name))[1]));

drop policy if exists "member reads own course images" on storage.objects;
create policy "member reads own course images"
  on storage.objects for select to authenticated
  using (bucket_id = 'course-images' and public.owns_registration((storage.foldername(name))[1]));

drop policy if exists "member deletes own course images" on storage.objects;
create policy "member deletes own course images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'course-images' and public.owns_registration((storage.foldername(name))[1]));

-- 승인된 강좌 이미지는 로그인한 회원도 볼 수 있어야 합니다 (6번 정책을 넓힘).
drop policy if exists "anon can view approved course images" on storage.objects;
drop policy if exists "anyone can view approved course images" on storage.objects;
create policy "anyone can view approved course images"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'course-images' and public.is_approved_registration((storage.foldername(name))[1]));

-- 예전(비회원)에 등록한 강좌를 내 계정에 연결: 강사 이메일 = 인증된 내 로그인 이메일
create or replace function public.claim_my_registrations()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  em text;
  n  integer;
begin
  select u.email into em from auth.users u
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
  if em is null then return 0; end if;
  update public.course_registrations
     set user_id = (select auth.uid())
   where user_id is null and lower(instructor_email) = lower(em);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.claim_my_registrations() from public, anon;
grant execute on function public.claim_my_registrations() to authenticated;

-- 관리자용 보기에 수정 시각·등록 회원 추가
create or replace view public.course_registrations_overview
with (security_invoker = true) as
select r.id, r.created_at, r.status, r.category, r.title, r.summary,
       r.instructor_name, r.instructor_org, r.instructor_email,
       count(i.id) as image_count,
       r.updated_at, r.user_id, r.course_code
from public.course_registrations r
left join public.course_registration_images i on i.registration_id = r.id
group by r.id
order by coalesce(r.updated_at, r.created_at) desc;

revoke all on public.course_registrations_overview from anon, authenticated;
