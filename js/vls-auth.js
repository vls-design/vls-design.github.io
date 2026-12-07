// VLS · 회원 인증 (Supabase Auth)
// 사용: <script src="js/supabase-config.js"></script>
//       <script type="module" src="js/vls-auth.js"></script>
// - 일반 회원의 가입·로그인·로그아웃·비밀번호 재설정을 담당합니다.
// - 헤더의 .util 영역(로그인/회원가입 링크)을 로그인 상태에 맞게 바꿉니다.
// - 강좌 등록(vls-db.js)은 별도의 익명 연결을 쓰므로 로그인 여부와 관계없이 동작합니다.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const cfg = window.VLS_SUPABASE || {};
const configured = !!(cfg.url && cfg.publishableKey);
const auth = configured
  ? createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'vls-auth' },
    }).auth
  : null;

const base = new URL('.', location.href).href;   // 사이트 기준 주소 (…/vls-design.github.io/)

const KO = [
  [/invalid login credentials/i, '이메일 또는 비밀번호가 올바르지 않습니다.'],
  [/email not confirmed/i, '이메일 인증이 아직 완료되지 않았습니다. 받은 메일의 인증 링크를 눌러 주세요.'],
  [/already (registered|been registered)|user already exists/i, '이미 가입된 이메일입니다. 로그인하거나 비밀번호를 재설정해 주세요.'],
  [/password should be at least|weak password|password.*(short|weak)/i, '비밀번호가 너무 짧거나 단순합니다. 8자 이상, 영문과 숫자를 섞어 주세요.'],
  [/rate limit|too many|security purposes/i, '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'],
  [/invalid.*email|unable to validate email/i, '이메일 주소 형식을 확인해 주세요.'],
  [/signups? not allowed|signup.*disabled/i, '현재 회원가입이 열려 있지 않습니다. 관리자에게 문의해 주세요.'],
  [/failed to fetch|network/i, '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.'],
];
function ko(err) {
  const m = (err && err.message) || String(err || '');
  for (const [re, txt] of KO) if (re.test(m)) return txt;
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

function onChange(cb) { if (auth) auth.onAuthStateChange((evt, session) => cb(evt, session ? session.user : null)); }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 헤더 .util 영역을 로그인 상태에 맞게 표시 */
function renderNav(user) {
  const util = document.querySelector('header .util');
  if (!util) return;
  const here = encodeURIComponent(location.pathname.split('/').pop() + location.search);
  if (user) {
    const name = (user.user_metadata && user.user_metadata.name) || user.email.split('@')[0];
    util.innerHTML = `<a href="#">KR</a><span class="who"><i>${esc(name.slice(0, 1))}</i>${esc(name)}님</span><a href="#" data-logout>로그아웃</a>`;
    util.querySelector('[data-logout]').addEventListener('click', async e => {
      e.preventDefault(); await signOut(); location.reload();
    });
  } else {
    util.innerHTML = `<a href="#">KR</a><a href="login.html?next=${here}">로그인</a><a class="btn-dark" href="signup.html">회원가입</a>`;
  }
}

if (auth) {
  currentUser().then(renderNav);
  onChange((evt, user) => { if (evt === 'SIGNED_IN' || evt === 'SIGNED_OUT') renderNav(user); });
}

const vlsAuth = { configured, signUp, signIn, signOut, resendConfirm, sendReset, updatePassword, currentUser, onChange };
export default vlsAuth;
export { configured, signUp, signIn, signOut, resendConfirm, sendReset, updatePassword, currentUser, onChange };
window.vlsAuth = vlsAuth;
