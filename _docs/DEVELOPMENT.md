# VLS 웹사이트 개발 기록

> 작성일: 2026-12-09
> 대상: https://vls-design.github.io/ (저장소 `vls-design/vls-design.github.io`, `main` 브랜치)
> 이 문서는 `_docs/` 폴더에 있어 GitHub Pages(Jekyll)로 공개되지 않습니다.

---

## 1. 전체 구조

| 구분 | 내용 |
|---|---|
| 호스팅 | GitHub Pages (정적 사이트). 배포 후 최대 10분 정도 이전 파일이 보일 수 있음 |
| 백엔드 | Supabase (Postgres + Auth + Storage) |
| 클라이언트 라이브러리 | `@supabase/supabase-js@2` (jsdelivr ESM CDN) |
| 인증 | 이메일 + 비밀번호 (Supabase Auth) |
| 권한 | Postgres RLS(행 단위) + 칸 단위 GRANT + SECURITY DEFINER 함수 |
| 디자인 시안 | Miro 보드 https://miro.com/app/board/uXjVEasCVJE=/ |

```
브라우저 (정적 HTML + ES 모듈)
  ├─ js/supabase-config.js  → URL·공개(publishable) 키
  ├─ js/vls-client.js       → Supabase 클라이언트 1개 (모든 페이지 공유)
  ├─ js/vls-auth.js         → 가입·로그인·회원정보·헤더 메뉴
  ├─ js/vls-db.js           → 강좌 등록·수정·조회
  └─ js/course-page.js      → 강좌 상세 화면
        │
        ▼
Supabase  ── auth.users / profiles / course_registrations
          ── course_registration_images / Storage 버킷(비공개)
```

---

## 2. 파일 목록

### 페이지

| 파일 | 역할 |
|---|---|
| `index.html` | 메인. 승인된 강좌 카드 목록(`list_courses`) |
| `course.html` | 강좌 상세. `?id=<uuid>` (DB) / `?preview=draft` (임시저장 미리보기) |
| `e03-aigc.html`, `e04-ceramic.html`, `heritage.html`, `schedule.html` | 기존 정적 강좌·일정 페이지 (헤더에 로그인 메뉴 추가) |
| `instructor-register.html` | 기관강사 강좌 등록 / `?edit=<uuid>` 수정 모드 |
| `signup.html` | 일반 회원가입 |
| `login.html` | 로그인 · 인증 메일 재전송 · 비밀번호 재설정 |
| `mypage.html` | 마이페이지 (내 정보, 내 강좌, 정보 수정, 비밀번호 변경, 로그아웃) |

### 스타일

| 파일 | 역할 |
|---|---|
| `vls.css` | 공통 스타일 (헤더 `.util .who` 포함) |
| `auth.css` | 가입·로그인·마이페이지 전용 스타일 |

### 스크립트 (`js/`)

| 파일 | 역할 |
|---|---|
| `supabase-config.js` | `window.VLS_SUPABASE = { url, publishableKey }` — **공개 키만** 넣습니다 |
| `vls-client.js` | 공유 클라이언트. `storageKey: 'vls-auth'`, 세션 유지·자동 갱신, URL 세션 감지 |
| `vls-auth.js` | 인증 모듈 (아래 4장) |
| `vls-db.js` | DB 모듈 (아래 5장) |
| `course-page.js` | 강좌 상세 렌더링 |

### Supabase (`_supabase/`, 사이트에 공개되지 않음)

| 파일 | 역할 |
|---|---|
| `schema.sql` | 전체 스키마. SQL Editor에 통째로 붙여넣고 Run (여러 번 실행해도 안전) |
| `SETUP.md` | 대시보드 설정 절차 |

---

## 3. 데이터베이스 (`_supabase/schema.sql`)

| 절 | 내용 |
|---|---|
| 1 | `course_registrations` — 강좌 등록 본문 (분류, 제목, 요약, 강사 정보, `data` JSON, `status`, `course_code`) |
| 2 | `course_registration_images` — 결과물 이미지 메타데이터 (등록 id, 순서, 경로) |
| 3 | RLS 기본 설정 (초기에는 방문자 INSERT만 허용 → 10절에서 회원 전용으로 변경) |
| 4 | Storage 버킷: 비공개, JPG·PNG·WEBP·GIF, 장당 10MB. 경로는 `<등록 uuid>/파일` |
| 5 | `course_registrations_overview` — 관리자용 보기 |
| 6 | `get_course(uuid)` — 승인된 강좌만, 강사 연락처(이메일·전화) 제외. 승인 강좌 이미지 조회 정책 |
| 7 | `list_courses()` — 메인 메뉴판용 요약 |
| 8 | `profiles` — 회원 정보 (아래 표) |
| 9 | `members_overview` — 관리자용 회원 목록 |
| 10 | 강좌 등록을 회원 전용으로, 본인 강좌 수정 기능 |

### `profiles` 표

| 칸 | 설명 |
|---|---|
| `id` | `auth.users.id` (계정 삭제 시 함께 삭제) |
| `email` | 로그인 이메일 (이메일 변경 시 트리거로 동기화) |
| `name` | 40자 이하 |
| `member_type` | `individual` / `group` / `student` |
| `org` | 소속, 60자 이하 |
| `phone` | `^[0-9+ -]{0,20}$` |
| `marketing` | 마케팅 수신 동의 |
| `role` | `member` / `admin` — 회원이 바꿀 수 없음 |
| `agreed_at`, `created_at`, `updated_at` | 약관 동의·생성·수정 시각 |

- **트리거**
  - `handle_new_member` — 가입 시 `user_metadata`로 한 줄 생성. 값이 이상해도 가입이 막히지 않게 걸러서 넣음.
  - `handle_member_email` — 이메일 변경 동기화.
  - `touch_updated_at` — 수정 시각 기록.
- **권한**
  - 회원은 본인 행만 조회.
  - 수정은 `name, member_type, org, phone, marketing` 칸만.
  - 방문자(anon)는 접근 불가.
- 표를 만들기 전에 가입한 회원도 채워 넣습니다(백필).

### 10절 — 회원 강좌 등록·수정

- `course_registrations`에 `user_id`(기본값 `auth.uid()`)와 `updated_at`을 추가했습니다.
- 비회원(anon) 등록 정책·권한·업로드 정책을 삭제했습니다.

**정책**
- `member reads own registrations` — 본인 것만 조회.
- `member submits registration` — `user_id = 본인`, `status = 'pending'`, `course_code`는 비어 있어야 함.
- `member edits own registration` — 본인 것만 수정. 수정 결과가 `pending`이어야 함.

**나머지**
- 칸 단위 권한: 회원은 `category, title, summary, instructor_*, data`만 입력하고 고칠 수 있습니다. 상태·강좌 코드·등록자는 바꿀 수 없습니다.
- `registration_edited` 트리거
  - 회원(`current_user = 'authenticated'`)이 고치면 상태를 `pending`으로 되돌립니다. `course_code`와 `user_id`는 그대로 둡니다.
  - 관리자(대시보드)가 고치면 상태를 그대로 둡니다.
  - 어느 경우든 `updated_at`을 기록합니다.
- `owns_registration(text)`: 이미지 표와 Storage 정책에서 본인 강좌인지 확인합니다.
- Storage: 본인 강좌 폴더에서만 올리기·보기·지우기가 됩니다. 승인된 강좌 이미지는 방문자와 회원 모두 볼 수 있습니다.
- `claim_my_registrations()`: 예전에 비회원으로 등록한 강좌를 연결합니다. 강사 이메일이 **인증된** 로그인 이메일과 같을 때만 연결됩니다.

---

## 4. 인증 모듈 (`js/vls-auth.js`)

| 함수 | 설명 |
|---|---|
| `signUp(...)` | 이름·회원 유형·소속·전화·마케팅 동의·동의 시각을 metadata로 전송. `emailRedirectTo = login.html?confirmed=1`. 이미 가입된 이메일이면 오류. `{ user, needsConfirm }` 반환 |
| `signIn`, `signOut` | 로그인·로그아웃 |
| `resendConfirm` | 인증 메일 재전송 |
| `sendReset`, `updatePassword` | 비밀번호 재설정 메일 / 새 비밀번호 저장 (`PASSWORD_RECOVERY` 이벤트) |
| `currentUser`, `getProfile`, `updateProfile` | 현재 사용자, 회원 정보 조회·수정 (auth metadata도 함께 갱신) |
| `onChange` | 로그인 상태 변화 구독 |
| `renderNav` | 헤더 `.util` 영역. 로그인 시 "이름님(마이페이지) · 로그아웃", 아니면 "로그인(?next=현재 페이지) · 회원가입" |

- 서버 오류는 한국어 문구로 바꿔 보여 줍니다. 원문은 `console.warn('[vls-auth]', …)`에 남깁니다.
  - 대상: 메일 발송 실패, 발송 한도 초과, 권한 없는 주소, DB 오류, 잘못된 로그인, 미인증, 중복 가입, 약한 비밀번호, 잘못된 이메일, 가입 중지, 네트워크 오류
- `onAuthStateChange` 안에서 바로 DB를 부르면 잠금 문제가 생길 수 있습니다. 그래서 `renderNav`는 `setTimeout`으로 미뤄 실행합니다.
- `login.html`의 `next` 값은 `/^[\w\-.]+\.html(\?[^#]*)?$/`에 맞는 사이트 내부 페이지만 허용합니다(외부 주소로 넘어가는 것 방지).

---

## 5. DB 모듈 (`js/vls-db.js`)

| 함수 | 설명 |
|---|---|
| `submitRegistration` | 로그인 필수. 등록 행 저장 → 이미지 업로드 → 이미지 행 저장 |
| `updateRegistration({ id, form, outs, onProgress })` | ① 본문 수정 (수정된 행이 없으면 오류) ② 기존 이미지 조회 ③ 새 파일 업로드, 유지할 이미지는 `outs[i].path` 그대로 ④ 이미지 행 전체 교체 ⑤ 쓰지 않는 저장소 파일 삭제 |
| `getMyRegistration(id)` | 본인 강좌 + 이미지(서명 URL 포함) |
| `listMyRegistrations()` | `claim_my_registrations` 호출 후 내 강좌 목록(이미지 수 포함) |
| `getCourse(id)`, `listCourses()` | 공개 강좌 상세·목록 |

`window.vlsDB`로도 쓸 수 있습니다.

---

## 6. 화면 흐름

### 회원가입 (`signup.html`)

1. 회원 유형 선택(개인/단체/학생), 이름·이메일·비밀번호(강도 표시)·소속·전화를 입력하고 약관에 동의합니다.
2. Confirm email이 **켜져 있으면** "인증 메일을 보냈습니다" 화면이 나옵니다. 메일 링크를 누르면 `login.html?confirmed=1`로 갑니다.
3. Confirm email이 **꺼져 있으면** 바로 로그인된 상태로 메인으로 갑니다.
4. 트리거가 `profiles` 행을 자동으로 만듭니다.

### 로그인 (`login.html`)

- 로그인, 인증 메일 재전송, 비밀번호 재설정 요청, 새 비밀번호 설정을 이 페이지에서 처리합니다.
- 로그인 후 `next` 페이지로 돌아갑니다.

### 마이페이지 (`mypage.html`)

- 로그아웃 상태로 들어오면 `login.html?next=mypage.html`로 보냅니다.
- 화면 구성: 프로필 요약, **내 강좌**(`#courses`, 상태 뱃지와 보기/수정 링크), 정보 수정, 비밀번호 변경.

### 강좌 등록·수정 (`instructor-register.html`)

- **등록**
  - 로그아웃 상태면 안내 문구가 나옵니다. 제출하려 하면 임시저장한 뒤 로그인으로 보냅니다.
  - 로그인 상태면 이메일·이름·소속을 프로필 값으로 미리 채웁니다.
  - 제출하면 `pending` 상태가 되고, 완료 창에 "내 강좌 보기" 링크가 나옵니다.
- **수정** (`?edit=<uuid>`)
  - 본인 강좌와 이미지를 불러옵니다. 이미지별로 "이미지 빼기"가 됩니다.
  - 데모·임시저장·초기화 버튼은 숨기고, 제출 버튼 문구는 "수정 내용 검토 요청 →"입니다.
  - 승인된 강좌를 고치면 다시 `pending`이 되어 메뉴판에서 빠집니다. 관리자가 다시 승인하면 공개되고, 강좌 코드는 유지됩니다.

### 공개 절차 (관리자)

1. 대시보드 → Table Editor → `course_registrations`에서 `status`를 `approved`로 바꾸고 `course_code`(예: `E-09`)를 입력합니다.
2. 메인 메뉴판과 `course.html?id=<uuid>`에 공개됩니다.

---

## 7. 보안 원칙

- 클라이언트 파일에는 **공개(publishable) 키만** 둡니다. `service_role`이나 secret 키는 절대 넣지 않습니다.
- 방문자(anon)는 다음만 할 수 있습니다.
  - `list_courses`, `get_course` 호출
  - 승인된 강좌 이미지 보기
- 확인 결과(anon REST 호출): 아래 접근은 모두 **거부**됩니다.
  - `profiles` 조회·수정
  - `members_overview` 조회
  - `course_registrations` 등록·조회
  - Storage 업로드
  - `claim_my_registrations` 호출
- 회원은 본인 정보와 본인 강좌만 다룰 수 있습니다. 상태·강좌 코드·역할(role)은 바꿀 수 없습니다.
- 관리자용 보기(`course_registrations_overview`, `members_overview`)는 대시보드에서만 볼 수 있습니다.
- 이미지 버킷은 비공개이며 서명 URL로만 보여 줍니다.

---

## 8. Supabase 대시보드 설정 (관리자가 직접)

1. **SQL Editor**: `_supabase/schema.sql` 전체를 Run 합니다. 스키마가 바뀔 때마다 다시 실행합니다.
2. **Authentication → URL Configuration**
   - Site URL: `https://vls-design.github.io`
   - Redirect URLs: `https://vls-design.github.io/**`
3. **Authentication → Sign In / Providers → Email**: Confirm email
   - **현재는 꺼 둔 상태**입니다. 기본 메일 발송이 실패해 가입이 되지 않았기 때문입니다.
   - 꺼져 있는 동안은 아무 이메일로나 가입할 수 있습니다. SMTP를 고친 뒤 **다시 켜야 합니다.**
4. **Authentication → SMTP Settings** (운영용)
   - Gmail 예: host `smtp.gmail.com`, port `465`, 사용자명 = Gmail 주소, 비밀번호 = **앱 비밀번호**(2단계 인증 필요), 보내는 주소 = 사용자명과 같게
   - 기관 메일 서버를 쓰면 해당 서버의 SMTP 정보를 넣습니다.
5. **Authentication → Email Templates**: 가입 확인·비밀번호 재설정 메일 문구를 한국어로 바꿉니다.

---

## 9. 개발 이력

| 커밋 | 내용 |
|---|---|
| `8a7f504` | 강좌 등록·강좌 페이지를 Supabase에 연결 (등록 저장, `course.html`, 메인 메뉴판) |
| `ac792ba` | 일반 회원가입·로그인 페이지 추가 (Supabase Auth). Miro 보드에 디자인 시안 업로드 |
| `7a3af2c` | 회원 정보 DB 저장(`profiles`)과 마이페이지, 공유 클라이언트(`vls-client.js`) |
| `678da25` | 강사가 등록한 강좌를 나중에 수정하는 기능 (로그인 필수, 수정 시 재검토) |
| `3594ecb` | 가입 시 메일·DB 오류를 한국어로 안내 |

### 해결한 문제

| 문제 | 원인 → 조치 |
|---|---|
| 승인된 강좌 이미지가 로그인한 회원에게 안 보임 | Storage 정책이 anon 전용이었음 → anon·authenticated 모두 허용 |
| 로그인 상태 변화 시 멈출 위험 | `onAuthStateChange` 안의 DB 호출 → `setTimeout`으로 분리 |
| 회원가입 후 로그인 안 됨, Users·profiles에 데이터 없음 | 인증 메일 발송 실패(500 "Error sending confirmation email")로 가입이 통째로 취소됨 → Confirm email을 끔 (SMTP 수정 후 다시 켤 예정). 오류 문구를 한국어로 표시하도록 개선 |

---

## 10. 남은 일

- [ ] 실제 회원가입 → `profiles` 행 생성 → 마이페이지 확인
- [ ] 로그인 상태에서 강좌 등록 → 마이페이지 → 수정 → 재검토 흐름 확인
- [ ] SMTP 설정 수정 후 **Confirm email 다시 켜기**
- [ ] 메일 템플릿 한국어로 변경
- [ ] 예전 시험 강좌 E-09(`de28f29a-4711-4794-b201-61b7ad3877ba`)와 Storage 폴더 삭제

---

## 11. 로컬 미리보기

- `.claude/launch.json`의 `vls-site` 설정으로 저장소를 `http://localhost:8101`에서 띄웁니다.
- Supabase 키가 있으므로 로컬에서도 실제 DB에 연결됩니다.

---

## 12. 교육 프로그램 후기 (2026-12-14 추가)

- 디자인 시안: Miro 보드 REVIEW A~D (강좌 상세 후기, 쓰기 창, 카드 평점·내 후기, 규칙·데이터 설계)
- 결정 사항: 로그인 회원 누구나 프로그램마다 1개 · 등록 즉시 공개(신고 후 관리자 숨김) · 사진 후기 포함(최대 3장)
- 위치: 각 강좌 페이지 "배우는 것" 바로 아래 (`<section id="reviews" data-review-key="…">`)
- 파일
  - `js/vls-reviews.js` — 후기 화면·쓰기 창·신고·도움돼요·강사 답글, 메뉴판 카드 평점(`decorateCards`), 마이페이지용 `myReviews`/`deleteReview`
  - `reviews.css` — 후기 스타일
  - `e03-aigc.html`, `e04-ceramic.html`, `js/course-page.js`(DB 강좌), `index.html`, `mypage.html` 연결
- DB (`schema.sql` 11절)
  - 표: `review_programs`(정적 페이지 목록), `course_reviews`, `course_review_images`, `review_helpful`, `review_reports`, `review_replies`
  - 공개 함수: `list_reviews`, `review_summary`, `review_stats` / 회원: `my_reviews`
  - 관리자 보기: `course_reviews_overview`
  - 저장소: `review-images` (비공개, `<후기 id>/파일`)
  - 방문자는 표에 직접 접근하지 않고 공개 함수로만 읽습니다. 가린 이름만 내보냅니다.
