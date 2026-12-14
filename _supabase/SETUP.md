# Supabase 연동 설정 (강좌 등록 저장)

`instructor-register.html`의 **검토 요청하기** 버튼을 누르면 등록 정보가 Supabase에 저장됩니다.

- **텍스트** → `course_registrations` 테이블
  - 주요 항목은 열로 저장합니다: 분야, 강좌명, 한 줄 소개, 강사 이름·소속·이메일.
  - 폼 전체 내용은 `data`(jsonb)에 저장합니다.
- **결과물 이미지** → `course-images` 저장소(비공개 버킷)
  - 이미지 메타데이터는 `course_registration_images` 테이블에 저장합니다: 경로, 설명, 프롬프트, 크기.

## 1. 프로젝트 만들기 (직접 진행)

1. https://supabase.com 에 가입한 뒤 **New project**를 만듭니다.
2. Region은 `Northeast Asia (Seoul)`를 권장합니다.

## 2. 테이블·저장소 만들기

1. 대시보드에서 **SQL Editor**를 엽니다.
2. [`schema.sql`](schema.sql)의 전체 내용을 붙여넣고 **Run**을 누릅니다.
3. 여러 번 실행해도 안전합니다.

## 3. 키 입력

1. 대시보드에서 **Project Settings → API Keys**를 엽니다.
2. `js/supabase-config.js`에 아래 두 값을 넣습니다.

```js
window.VLS_SUPABASE = {
  url: 'https://<프로젝트ID>.supabase.co',
  publishableKey: 'sb_publishable_...'   // 또는 anon public key
};
```

- publishable(anon) 키는 웹페이지에 공개되어도 됩니다.
  - 방문자는 **등록(INSERT)만** 할 수 있고, 조회·수정·삭제는 막혀 있습니다.
- **service_role / secret 키는 절대 넣지 마세요.**

## 4. 등록 내용 확인 (관리자)

| 보는 것 | 대시보드 위치 |
|---|---|
| 등록 목록 | **Table Editor → `course_registrations_overview`** |
| 이미지 | **Storage → `course-images` → `<등록 id>/` 폴더** |
| 승인 처리 | `course_registrations.status`를 `approved` / `rejected`로 변경 |

## 참고 · 한계

- 누구나 등록할 수 있는 공개 폼입니다.
  - 스팸이 문제가 되면 Supabase의 CAPTCHA(hCaptcha/Turnstile) 연동이나 Edge Function 검증을 추가하세요.
- 이미지를 올린 뒤 텍스트 저장이 실패하면, 이미지 파일만 저장소에 남을 수 있습니다.
  - 대시보드에서 정리하세요.
- `_supabase/` 폴더는 이름이 `_`로 시작하므로 GitHub Pages(Jekyll)가 사이트에 공개하지 않습니다.

## 5. 강좌 상세 페이지 (course.html)

e03-aigc·e04-ceramic와 같은 틀로, 등록 정보를 DB에서 불러와 보여 주는 페이지입니다.

### 공개 절차

1. Table Editor에서 `course_registrations`를 엽니다.
2. 해당 행의 `course_code`에 강좌 코드(예: `E-09`)를 입력합니다.
3. 같은 행의 `status`를 `approved`로 바꿉니다.
4. 페이지 주소는 `course.html?id=<그 행의 id>`입니다.

### 공개 범위

| 항목 | 공개 여부 |
|---|---|
| 승인된 강좌 | 공개 |
| 승인 전·반려된 강좌 | "찾을 수 없음"으로 표시 |
| 강사 이메일·연락처 | 응답에서 제외 |
| 이미지 | 승인된 강좌만, 1시간짜리 임시 URL로 표시 |

### 미리보기

- 주소: `course.html?preview=draft`
- 강좌 등록 페이지의 임시저장본으로 화면을 미리 봅니다. DB는 사용하지 않습니다.
- 이미지는 표시되지 않습니다.

> 이미 `schema.sql`을 실행했다면, 바뀐 `schema.sql` 전체를 다시 실행하세요. 6번 블록(공개 조회)이 추가되었고, 다시 실행해도 안전합니다.

## 6. 일반 회원가입·로그인 (signup.html / login.html)

로그인 계정은 Supabase Auth(이메일+비밀번호)가, 회원 정보는 DB의 `profiles` 표가 맡습니다.
`schema.sql` 8·9번 블록이 표·권한·자동 생성 트리거를 만듭니다.

| 항목 | 저장 위치 |
|---|---|
| 이메일·비밀번호 | Supabase Auth (비밀번호는 암호화 저장) |
| 이름·회원 유형·소속·휴대전화·소식 수신·약관 동의 시각 | `public.profiles` (가입하면 트리거가 자동으로 한 줄 생성) |
| 회원 목록 (관리자) | **Table Editor → `members_overview`** (인증 여부·마지막 로그인 포함) |
| 로그인 계정 관리 | **Authentication → Users** |

권한
- 회원은 **본인 정보만** 보고 고칠 수 있습니다 (`mypage.html`).
- 회원이 고칠 수 있는 칸: 이름·회원 유형·소속·휴대전화·소식 수신. `email`·`role`은 못 바꿉니다.
- 관리자로 지정하려면 Table Editor에서 그 회원의 `profiles.role`을 `admin`으로 바꿉니다 (현재는 표시만 됨).
- 회원 계정을 지우면(Authentication → Users → Delete) `profiles` 줄도 함께 지워집니다.

### 대시보드 설정 (직접 진행)

1. **Authentication → URL Configuration**
   - Site URL: `https://vls-design.github.io`
   - Redirect URLs에 추가: `https://vls-design.github.io/**` (로컬 시험용이면 `http://localhost:8101/**`도)
2. **Authentication → Sign In / Providers → Email**: 켜져 있는지 확인합니다.
   - "Confirm email"이 켜져 있으면 가입 후 인증 메일의 링크를 눌러야 로그인됩니다(권장).
3. 기본 메일 발송은 시간당 몇 통으로 제한됩니다. 실제 운영 전에는 **Authentication → Emails → SMTP Settings**에 학교·기관 메일 서버를 연결하고, 메일 문구를 한국어로 바꾸세요.

### 동작

- 가입 → 인증 메일 → `login.html?confirmed=1` 로 돌아와 로그인
- 비밀번호 찾기 → 재설정 메일 → `login.html?reset=1` 에서 새 비밀번호 설정
- 로그인하면 모든 페이지 헤더가 "이름님 · 로그아웃"으로 바뀌고, 이름을 누르면 마이페이지로 갑니다 (`js/vls-auth.js`).
- 마이페이지(`mypage.html`): 회원 정보 보기·수정, 비밀번호 변경, 로그아웃.
- 약관 "보기" 링크는 아직 빈 링크입니다. 약관·개인정보 처리방침 문서가 준비되면 연결하세요.

## 7. 강좌 등록 수정 (회원 전용)

`schema.sql` 10번 블록. 다시 전체를 실행하면 적용됩니다.

- 강좌 등록(`instructor-register.html`)은 **로그인한 회원만** 할 수 있습니다. 등록한 회원이 `course_registrations.user_id`에 저장됩니다.
- 로그인하지 않으면 안내 문구가 보이고, 제출하면 임시저장 후 로그인 화면으로 이동합니다.
- 회원은 **마이페이지 → 내 강좌**에서 본인 강좌만 보고 **수정**할 수 있습니다 (`instructor-register.html?edit=<id>`).
  - 결과물 이미지는 그대로 두거나, 새 이미지로 바꾸거나, "이미지 빼기"로 지울 수 있습니다. 안 쓰게 된 파일은 저장소에서도 지워집니다.
- **수정하면 상태가 다시 `pending`(검토 중)이 됩니다.** 공개 중이던 강좌는 메뉴판·상세 페이지에서 잠시 빠지고, 관리자가 `status`를 다시 `approved`로 바꾸면 돌아옵니다. 강좌 코드는 유지됩니다.
- 관리자가 대시보드에서 고치는 것은 상태를 바꾸지 않습니다.
- 회원은 `status`·`course_code`·`user_id`를 바꿀 수 없습니다.
- **예전에 비회원으로 등록한 강좌**: 강사 이메일과 같은 이메일로 가입·인증한 회원이 마이페이지를 열면 자동으로 그 회원의 강좌로 연결됩니다. 다른 회원에게 연결하려면 Table Editor에서 `user_id`를 직접 바꾸세요.
- 관리자 목록 `course_registrations_overview`에 `updated_at`(마지막 수정)·`user_id`·`course_code`가 추가되었습니다. 최근 수정한 강좌가 위에 옵니다.

## 8. 교육 프로그램 후기 (사진 후기 포함)

### 대시보드 설정 (직접 진행)
1. SQL Editor 에서 `schema.sql` 전체를 다시 Run 합니다 (11번이 새로 추가됨, 여러 번 실행해도 안전).
2. Storage 에 `review-images` 버킷(비공개)이 생겼는지 확인합니다.

### 동작
- 위치: 각 강좌 페이지의 **"배우는 것" 바로 아래** 「수강 후기」 (e03-aigc.html, e04-ceramic.html, course.html?id=…).
- 작성: 로그인한 회원이면 누구나, 프로그램마다 1개. 평점(필수)·세부 평가·태그·후기(20~1000자)·참여 시기·사진 최대 3장.
- 공개: 등록하면 바로 공개. 이름은 김○○ 처럼 가리고 회원 유형만 표시. 사진은 비공개 저장소 + 1시간짜리 서명 URL.
- 큰 사진은 브라우저에서 긴 변 1600px JPEG 로 줄여서 올립니다.
- 도움돼요(1인 1회), 신고(사유 선택), DB 강좌를 등록한 강사의 답글 1개.
- 메뉴판(index.html) 카드에 평점·후기 수 표시 (평균은 후기 3개 이상부터).
- 마이페이지 「내 후기」: 보기·고치기·지우기.
- 새 정적 강좌 페이지에 후기를 받으려면 `review_programs` 표에 key(파일 이름)를 넣고, `js/vls-reviews.js` 의 `STATIC` 에도 같은 key 를 추가합니다.

### 관리자 (신고 처리)
- Table Editor → `course_reviews_overview` 보기: 신고 수가 많은 순으로 정렬됩니다.
- 숨기기: `course_reviews` 에서 해당 줄의 `status` 를 `hidden`, `hidden_reason` 에 사유를 적습니다. 숨긴 후기는 작성자 본인에게만 보입니다.
- 신고 내용: `review_reports` 표.
