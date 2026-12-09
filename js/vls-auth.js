// VLS · 회원 인증 (Supabase Auth)
// 사용: <script src="js/supabase-config.js"></script>
//       <script type="module" src="js/vls-auth.js"></script>
// - 일반 회원의 가입·로그인·로그아웃·비밀번호 재설정을 담당합니다.
// - 헤더의 .util 영역(로그인/회원가입 링크)을 로그인 상태에 맞게 바꿉니다.
// - Supabase 연결은 js/vls-client.js 하나를 강좌 등록(vls-db.js)과 함께 씁니다.
import { sb, configured } from './vls-client.js';

const auth = sb ? sb.auth : null;

const base = new URL('.', location.href).href;   // 사이트 기준 주소 (…/vls-design.github.io/)

const KO = [
  [/invalid login credentials/i, '이메일 또는 비밀번호가 올바르지 않습니다.'],
  [/email not confirmed/i, '이메일 인증이 아직 완료되지 않았습니다. 받은 메일의 인증 링크를 눌러 주세요.'],
  [/already (registered|been registered)|user already exists/i, '이미 가입된 이메일입니다. 로그인하거나 비밀번호를 재설정해 주세요.'],
  [/password should be at least|weak password|password.*(short|weak)/i, '비밀번호가 너무 짧거나 단순합니다. 8자 이상, 영문과 숫자를 섞어 주세요.'],
  [/email rate limit/i, '인증 메일 발송 한도(시간당)를 넘었습니다. 1시간쯤 뒤에 다시 시도해 주세요. (관리자: SMTP 연결 필요)'],
  [/not authorized|email_address_not_authorized/i, '지금은 이 이메일로 인증 메일을 보낼 수 없습니다. (관리자: Supabase 기본 메일은 팀원 이메일로만 발송됩니다 — SMTP 연결 필요)'],
  [/error sending (confirmation|recovery|magic)|sending.*email/i, '인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요. (관리자: SMTP 설정 확인 필요)'],
  [/database error/i, '회원 정보를 저장하지 못했습니다. 관리자에게 문의해 주세요. (관리자: profiles 트리거 확인 필요)'],
  [/rate limit|too many|security purposes/i, '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'],
  [/invalid.*email|unable to validate email/i, '이메일 주소 형식을 확인해 주세요.'],
  [/signups? not allowed|signup.*disabled/i, '현재 회원가입이 열려 있지 않습니다. 관리자에게 문의해 주세요.'],
  [/failed to fetch|network/i, '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.'],
];
function ko(err) {
  const m = (err && err.message) || String(err || '');
  const code = (err && err.code) || '';
  if (m) console.warn('[vls-auth]', code, m);   // 원인 확인용 원문 (개발자 도구 콘솔)
  for (const [re, txt] of KO) if (re.test(m) || (code && re.test(code))) return txt;
  return m || '알 수 없는 오류가 발생했습니다.';
}
function need() {
  if (!auth) throw new Error('Supabase 설정이 비어 있습니다. js/supabase-config.js 를 확인하세요.');
}

/** 회원가입. 이메일 인증이 켜져 있으면 { needsConfirm: true } */
async function signUp({ email, password, name, memberType, org, phone, marketing }) {
  need();
  const { data, error } = await auth.signUp({
    email, password,
    options: {
      emailRedirectTo: base + 'login.html?confirmed=1',
      data: { name, member_type: memberType, org: org || '', phone: phone || '', marketing: !!marketing, agreed_at: new Date().toISOString() },
    },
  });
  if (error) throw new Error(ko(error));
  // 이미 가입된 이메일이면 Supabase는 오류 대신 identities가 빈 사용자를 돌려줍니다.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error(KO[2][1]);
  }
  return { user: data.user, needsConfirm: !data.session };
}

async function signIn({ email, password }) {
  need();
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error) { const e = new Error(ko(error)); e.unconfirmed = /not confirmed/i.test(error.message); throw e; }
  return data.user;
}

async function signOut() { if (auth) await auth.signOut(); }

async function resendConfirm(email) {
  need();
  const { error } = await auth.resend({ type: 'signup', email, options: { emailRedirectTo: base + 'login.html?confirmed=1' } });
  if (error) throw new Error(ko(error));
}

async function sendReset(email) {
  need();
  const { error } = await auth.resetPasswordForEmail(email, { redirectTo: base + 'login.html?reset=1' });
  if (error) throw new Error(ko(error));
}

async function updatePassword(password) {
  need();
  const { error } = await auth.updateUser({ password });
  if (error) throw new Error(ko(error));
}

async function currentUser() {
  if (!auth) return null;
  const { data } = await auth.getSession();
  return data.session ? data.session.user : null;
}

/** 내 회원 정보 (public.profiles). 로그인 전이거나 아직 없으면 null */
async function getProfile() {
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) throw new Error(`회원 정보 조회 실패: ${ko(error)}`);
  return data;
}

/** 내 회원 정보 수정 (이름·회원 유형·소속·휴대전화·소식 수신만 가능) */
async function updateProfile({ name, memberType, org, phone, marketing }) {
  need();
  const user = await currentUser();
  if (!user) throw new Error('로그인이 필요합니다.');
  const { data, error } = await sb.from('profiles')
    .update({ name, member_type: memberType, org: org || '', phone: phone || '', marketing: !!marketing })
    .eq('id', user.id).select().maybeSingle();
  if (error) throw new Error(`저장 실패: ${ko(error)}`);
  if (!data) throw new Error('회원 정보를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.');
  // 헤더 이름 등 다른 곳에서도 쓰도록 로그인 정보에도 반영 (실패해도 무시)
  auth.updateUser({ data: { name, member_type: memberType, org: org || '', phone: phone || '', marketing: !!marketing } }).catch(() => {});
  return data;
}

function onChange(cb) { if (auth) auth.onAuthStateChange((evt, session) => cb(evt, session ? session.user : null)); }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 헤더 .util 영역을 로그인 상태에 맞게 표시 */
async function renderNav(user) {
  const util = document.querySelector('header .util');
  if (!util) return;
  const here = encodeURIComponent((location.pathname.split('/').pop() || 'index.html') + location.search);
  if (user) {
    let name = (user.user_metadata && user.user_metadata.name) || '';
    try { const p = await getProfile(); if (p && p.name) name = p.name; } catch (e) { /* 표가 없으면 가입 정보 이름 사용 */ }
    name = name || user.email.split('@')[0];
    util.innerHTML = `<a href="#">KR</a><a class="who" href="mypage.html" title="마이페이지"><i>${esc(name.slice(0, 1))}</i>${esc(name)}님</a><a href="#" data-logout>로그아웃</a>`;
    util.querySelector('[data-logout]').addEventListener('click', async e => {
      e.preventDefault(); await signOut(); location.reload();
    });
  } else {
    util.innerHTML = `<a href="#">KR</a><a href="login.html?next=${here}">로그인</a><a class="btn-dark" href="signup.html">회원가입</a>`;
  }
}

if (auth) {
  currentUser().then(renderNav);
  // 인증 이벤트 안에서 바로 DB를 부르면 잠금이 걸릴 수 있어 한 박자 늦춰 실행합니다.
  onChange((evt, user) => { if (evt === 'SIGNED_IN' || evt === 'SIGNED_OUT') setTimeout(() => renderNav(user), 0); });
}

const vlsAuth = { configured, signUp, signIn, signOut, resendConfirm, sendReset, updatePassword, currentUser, getProfile, updateProfile, onChange, renderNav };
export default vlsAuth;
export { configured, signUp, signIn, signOut, resendConfirm, sendReset, updatePassword, currentUser, getProfile, updateProfile, onChange, renderNav };
window.vlsAuth = vlsAuth;
