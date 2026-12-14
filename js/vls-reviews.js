// VLS · 수강 후기 (사진 후기 포함)
// 사용: <link rel="stylesheet" href="reviews.css">
//       <section id="reviews" data-review-key="e03-aigc"></section>   ← 강좌 "배우는 것" 바로 아래
//       <script src="js/supabase-config.js"></script>
//       <script type="module" src="js/vls-reviews.js"></script>       ← data-review-key 영역을 자동으로 채움
// DB: _supabase/schema.sql 11번 (course_reviews 등). 로그인한 회원이면 누구나 프로그램마다 1개씩 씁니다.
import { sb, configured } from './vls-client.js';

const BUCKET = 'review-images';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PHOTOS = 3;
const PAGE = 10;
const TAGS = ['실습이 많아요', '초보도 쉬워요', '결과물이 좋아요', '강사가 친절해요', '아이와 함께 좋아요', '진행이 빠듯해요'];
const REASONS = ['욕설·비방', '개인정보 포함', '광고·스팸', '프로그램과 무관', '기타'];
const TYPE = { individual: '개인 회원', group: '단체 회원', student: '학생 회원' };
const SAY = { 1: '별로예요', 2: '아쉬워요', 3: '보통이에요', 4: '만족해요', 5: '최고예요' };
const SUBS = [['r_content', '교육 내용'], ['r_teacher', '강사'], ['r_venue', '진행·시설']];
// 후기를 받는 정적 강좌 페이지 (schema.sql 의 review_programs 와 같아야 합니다)
const STATIC = { 'e03-aigc': { code: 'E-03', href: 'e03-aigc.html' }, 'e04-ceramic': { code: 'E-04', href: 'e04-ceramic.html' } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN_KEY = 'vls-review-open';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = d => { const t = new Date(d); return `${t.getFullYear()}.${String(t.getMonth() + 1).padStart(2, '0')}.${String(t.getDate()).padStart(2, '0')}`; };
const stars = (n, label = true) => {
  const k = Math.max(0, Math.min(5, Math.round(+n || 0)));
  return `<span class="rv-stars"${label ? ` role="img" aria-label="5점 만점에 ${k}점"` : ' aria-hidden="true"'}>${'★'.repeat(k)}<span class="off">${'★'.repeat(5 - k)}</span></span>`;
};

export function reviewHref(key) {
  return STATIC[key] ? STATIC[key].href : `course.html?id=${encodeURIComponent(key)}`;
}

/* ───────────── 데이터 ───────────── */

function need() {
  if (!sb) throw new Error('후기 저장소가 연결되지 않았습니다. 잠시 후 다시 시도해 주세요.');
}
async function currentUser() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return (data.session && data.session.user) || null;
}
async function needUser() {
  need();
  const u = await currentUser();
  if (!u) { const e = new Error('로그인이 필요합니다.'); e.code = 'LOGIN'; throw e; }
  return u;
}
function dbErr(error, what) {
  console.warn('[vls-reviews]', what, error);
  const c = error && error.code;
  if (c === 'PGRST202' || c === 'PGRST205' || c === '42883' || c === '42P01') return new Error('후기 기능을 준비하고 있습니다. 잠시 후 다시 확인해 주세요.');
  if (c === '23505') return new Error(what === 'report' ? '이미 신고한 후기입니다.' : '이 프로그램에는 이미 후기를 남기셨습니다. 내 후기를 고쳐 주세요.');
  if (c === '23514') return new Error('입력 내용을 확인해 주세요. 후기는 20자 이상 1000자 이하로 써 주세요.');
  if (c === '42501') return new Error('이 작업을 할 수 있는 권한이 없습니다. 로그인 상태를 확인해 주세요.');
  if (/fetch|network/i.test((error && error.message) || '')) return new Error('네트워크 연결을 확인해 주세요.');
  return new Error('처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');
}

async function signUrls(paths) {
  if (!paths.length) return {};
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
  if (error) console.warn('[vls-reviews] 사진 URL 발급 실패', error);
  return Object.fromEntries((data || []).filter(s => s.signedUrl).map(s => [s.path, s.signedUrl]));
}

/** 큰 사진은 긴 변 1600px JPEG 로 줄여서 올립니다 (GIF 는 그대로). */
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (sc === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}
function checkFile(f) {
  if (!EXT[f.type]) throw new Error(`JPG·PNG·WEBP·GIF 사진만 올릴 수 있습니다: ${f.name}`);
  if (f.size > MAX_BYTES) throw new Error(`10MB 이하 사진만 올릴 수 있습니다: ${f.name}`);
}

export async function getSummary(key) {
  need();
  const { data, error } = await sb.rpc('review_summary', { p_key: key });
  if (error) throw dbErr(error, 'summary');
  return data;
}

export async function listReviews(key, { sort = 'new', photoOnly = false, offset = 0, limit = PAGE } = {}) {
  need();
  const { data, error } = await sb.rpc('list_reviews', { p_key: key, p_sort: sort, p_photo_only: photoOnly, p_limit: limit, p_offset: offset });
  if (error) throw dbErr(error, 'list');
  const items = (data && data.items) || [];
  const urls = await signUrls(items.flatMap(r => r.photos || []));
  items.forEach(r => { r.photoUrls = (r.photos || []).map(p => urls[p]).filter(Boolean); });
  return { total: (data && data.total) || 0, items };
}

/** 이 프로그램에 내가 쓴 후기 (없으면 null) */
export async function getMyReview(key) {
  const u = await currentUser();
  if (!u) return null;
  const { data, error } = await sb.from('course_reviews')
    .select('*, images:course_review_images(position, storage_path)')
    .eq('course_key', key).eq('user_id', u.id).maybeSingle();
  if (error) throw dbErr(error, 'mine');
  if (!data) return null;
  data.images = (data.images || []).sort((a, b) => a.position - b.position);
  const urls = await signUrls(data.images.map(i => i.storage_path));
  data.images.forEach(i => { i.url = urls[i.storage_path] || null; });
  return data;
}

/**
 * 후기 저장 (새로 쓰기 / 고치기)
 * photos: [{ path }] 기존 사진 유지, [{ file }] 새 사진 — 순서대로 최대 3장
 */
export async function saveReview({ key, id, rating, subs = {}, tags = [], body, session = '', photos = [], onProgress = () => {} }) {
  await needUser();
  const row = {
    rating, tags, body: body.trim(), session: session.trim().slice(0, 60),
    r_content: subs.r_content || null, r_teacher: subs.r_teacher || null, r_venue: subs.r_venue || null,
  };
  const files = photos.filter(p => p.file).map(p => p.file);
  files.forEach(checkFile);

  let rid = id;
  onProgress('후기 저장 중…');
  if (!rid) {
    rid = crypto.randomUUID();
    const { error } = await sb.from('course_reviews').insert({ id: rid, course_key: key, ...row });
    if (error) throw dbErr(error, 'insert');
  } else {
    const { data, error } = await sb.from('course_reviews').update(row).eq('id', rid).select('id');
    if (error) throw dbErr(error, 'update');
    if (!data || !data.length) throw new Error('고칠 후기를 찾지 못했습니다. 본인이 쓴 후기만 고칠 수 있습니다.');
  }

  // 사진 정리: 유지할 사진 + 새 사진을 순서대로 다시 기록
  try {
    const { data: old, error: oldErr } = await sb.from('course_review_images').select('position, storage_path').eq('review_id', rid);
    if (oldErr) throw dbErr(oldErr, 'images');
    const oldPaths = (old || []).sort((a, b) => a.position - b.position).map(o => o.storage_path);
    const finalPaths = [];
    let n = 0;
    for (const p of photos.slice(0, MAX_PHOTOS)) {
      if (p.path && oldPaths.includes(p.path)) { finalPaths.push(p.path); continue; }
      if (!p.file) continue;
      n += 1;
      onProgress(`사진 올리는 중… (${n}/${files.length})`);
      const f = await shrink(p.file);
      checkFile(f);
      const path = `${rid}/${crypto.randomUUID()}.${EXT[f.type]}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
      if (error) { console.warn('[vls-reviews] upload', error); throw new Error('사진을 올리지 못했습니다. 사진 크기와 형식을 확인해 주세요.'); }
      finalPaths.push(path);
    }
    const same = finalPaths.length === oldPaths.length && finalPaths.every((p, i) => p === oldPaths[i]);
    if (!same) {
      const { error: delErr } = await sb.from('course_review_images').delete().eq('review_id', rid);
      if (delErr) throw dbErr(delErr, 'images');
      if (finalPaths.length) {
        const { error: insErr } = await sb.from('course_review_images')
          .insert(finalPaths.map((storage_path, position) => ({ review_id: rid, position, storage_path })));
        if (insErr) throw dbErr(insErr, 'images');
      }
      const unused = oldPaths.filter(p => !finalPaths.includes(p));
      if (unused.length) {
        const { error } = await sb.storage.from(BUCKET).remove(unused);
        if (error) console.warn('[vls-reviews] 안 쓰는 사진 삭제 실패', error);
      }
    }
  } catch (err) {
    const e = new Error(`후기는 저장했지만 사진을 처리하지 못했습니다. ${err.message}`);
    e.saved = rid;
    throw e;
  }
  return rid;
}

export async function deleteReview(id) {
  await needUser();
  const { data: imgs } = await sb.from('course_review_images').select('storage_path').eq('review_id', id);
  const paths = (imgs || []).map(i => i.storage_path);
  if (paths.length) {
    const { error } = await sb.storage.from(BUCKET).remove(paths);
    if (error) console.warn('[vls-reviews] 사진 삭제 실패', error);
  }
  const { data, error } = await sb.from('course_reviews').delete().eq('id', id).select('id');
  if (error) throw dbErr(error, 'delete');
  if (!data || !data.length) throw new Error('지울 후기를 찾지 못했습니다.');
}

export async function setHelpful(id, on) {
  const u = await needUser();
  const q = on
    ? sb.from('review_helpful').insert({ review_id: id })
    : sb.from('review_helpful').delete().eq('review_id', id).eq('user_id', u.id);
  const { error } = await q;
  if (error && error.code !== '23505') throw dbErr(error, 'helpful');
}

export async function reportReview(id, reason, detail = '') {
  await needUser();
  const { error } = await sb.from('review_reports').insert({ review_id: id, reason, detail: detail.trim().slice(0, 300) });
  if (error) throw dbErr(error, 'report');
}

export async function saveReply(reviewId, body, exists) {
  await needUser();
  const text = body.trim();
  if (text.length < 2) throw new Error('답글을 2자 이상 써 주세요.');
  const { error } = exists
    ? await sb.from('review_replies').update({ body: text }).eq('review_id', reviewId)
    : await sb.from('review_replies').insert({ review_id: reviewId, body: text });
  if (error) throw dbErr(error, 'reply');
}

export async function deleteReply(reviewId) {
  await needUser();
  const { error } = await sb.from('review_replies').delete().eq('review_id', reviewId);
  if (error) throw dbErr(error, 'reply');
}

/** 마이페이지: 내가 쓴 후기 목록 */
export async function myReviews() {
  await needUser();
  const { data, error } = await sb.rpc('my_reviews');
  if (error) throw dbErr(error, 'my');
  return data || [];
}

/** 메뉴판 카드에 평점 붙이기 (index.html) */
export async function decorateCards(root = document) {
  if (!sb) return;
  const map = new Map();
  root.querySelectorAll('a.card').forEach(a => {
    const href = a.getAttribute('href') || '';
    let key = null;
    const m = href.match(/course\.html\?id=([0-9a-f-]{36})/i);
    if (m) key = m[1].toLowerCase();
    else {
      const f = href.replace(/[#?].*$/, '').replace(/\.html$/, '');
      const code = (a.querySelector('.tag span') || {}).textContent || '';
      if (STATIC[f] && code.trim().toUpperCase().startsWith(STATIC[f].code)) key = f;
    }
    if (key) { if (!map.has(key)) map.set(key, []); map.get(key).push(a); }
  });
  if (!map.size) return;
  const { data, error } = await sb.rpc('review_stats', { p_keys: [...map.keys()] });
  if (error) { console.warn('[vls-reviews] stats', error); return; }
  (data || []).forEach(r => (map.get(r.course_key) || []).forEach(a => {
    if (a.querySelector('.rv-rate')) return;
    const d = document.createElement('div');
    d.className = 'rv-rate';
    d.innerHTML = r.review_count >= 3
      ? `<span class="rv-stars" aria-hidden="true">★</span><b>${esc(r.avg_rating)}</b> 후기 ${esc(r.review_count)}`
      : `<span class="rv-stars" aria-hidden="true">★</span>후기 ${esc(r.review_count)}`;
    const foot = a.querySelector('.foot');
    foot ? a.insertBefore(d, foot) : a.appendChild(d);
  }));
}

/* ───────────── 화면 ───────────── */

function here() {
  return (location.pathname.split('/').pop() || 'index.html') + location.search;
}
function loginUrl() {
  const next = here();
  return /^[\w\-.]+\.html(\?[^#]*)?$/.test(next) ? `login.html?next=${encodeURIComponent(next)}` : 'login.html';
}

function modal(html, cls = '') {
  const m = document.createElement('div');
  m.className = 'rv-modal';
  m.innerHTML = `<div class="rv-dlg ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(m);
  document.body.style.overflow = 'hidden';
  const close = () => { m.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) close(); });
  setTimeout(() => (m.querySelector('[autofocus]') || m.querySelector('button, textarea, input'))?.focus(), 30);
  return { el: m, close };
}

function loginGate(key, text) {
  modal(`<div class="rv-lock"><div class="ic">🔐</div><h3>로그인 후 이용할 수 있어요</h3><p>${esc(text)}</p>
    <a class="btn primary block" href="${loginUrl()}" data-login>로그인하기</a>
    <p style="margin:12px 0 0;font-size:12.5px">아직 회원이 아니신가요? <a href="signup.html" style="color:var(--accent);font-weight:700">회원가입</a></p>
    <p style="margin:10px 0 0"><button class="btn" data-close type="button">닫기</button></p></div>`, 'sm')
    .el.querySelector('[data-login]').addEventListener('click', () => {
      if (key) try { sessionStorage.setItem(OPEN_KEY, key); } catch (e) {}
    });
}

function lightbox(url) {
  const d = document.createElement('div');
  d.className = 'rv-lightbox';
  d.innerHTML = `<img src="${esc(url)}" alt="후기 사진 크게 보기">`;
  d.addEventListener('click', () => d.remove());
  document.body.appendChild(d);
}

function pickHtml(name, val, sm) {
  return `<span class="rv-pick${sm ? ' sm' : ''}" data-pick="${name}" role="radiogroup">${[1, 2, 3, 4, 5]
    .map(i => `<button type="button" role="radio" aria-checked="${i === val}" aria-label="${i}점" data-v="${i}" class="${i <= val ? 'on' : ''}">★</button>`).join('')}</span>`;
}
function bindPick(root, name, onChange) {
  const box = root.querySelector(`[data-pick="${name}"]`);
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    let v = +b.dataset.v;
    if (box.dataset.val === String(v) && name !== 'rating') v = 0; // 세부 평가는 한 번 더 누르면 지움
    box.dataset.val = v;
    box.querySelectorAll('button').forEach(x => { x.classList.toggle('on', +x.dataset.v <= v); x.setAttribute('aria-checked', +x.dataset.v === v); });
    onChange(v);
  });
}

/** 후기 쓰기·고치기 창 */
async function openWrite(ctx) {
  const user = await currentUser();
  if (!user) return loginGate(ctx.key, `${ctx.title ? `「${ctx.title}」 ` : ''}후기는 로그인한 회원만 남길 수 있습니다. 참여한 경험을 다른 분들께 나눠 주세요.`);
  let mine = null;
  try { mine = await getMyReview(ctx.key); } catch (e) { alert(e.message); return; }

  const st = {
    rating: mine ? mine.rating : 0,
    subs: { r_content: mine?.r_content || 0, r_teacher: mine?.r_teacher || 0, r_venue: mine?.r_venue || 0 },
    tags: new Set(mine ? mine.tags : []),
    photos: mine ? mine.images.map(i => ({ path: i.storage_path, url: i.url })) : [],
  };
  const { el, close } = modal(`
    <div class="rv-dh"><div><h3>${mine ? '내 후기 고치기' : '수강 후기 쓰기'}</h3><p>${esc(ctx.title || '')}</p></div><button class="x" type="button" data-close aria-label="닫기">×</button></div>
    <div class="rv-msg" data-msg role="status"></div>
    <div class="rv-db">
      <div class="rv-g"><p class="rv-l">전체 만족도 <em>필수</em></p>
        <div class="rv-pickrow">${pickHtml('rating', st.rating)}<b data-say>${st.rating ? `${st.rating}점 · ${SAY[st.rating]}` : '별을 눌러 주세요'}</b></div></div>
      <div class="rv-g"><p class="rv-l">세부 평가 <span>선택 · 한 번 더 누르면 지워져요</span></p>
        <div class="rv-subs">${SUBS.map(([k, t]) => `<div>${t}<br>${pickHtml(k, st.subs[k], true)}</div>`).join('')}</div></div>
      <div class="rv-g"><p class="rv-l">좋았던 점 <span>여러 개 선택</span></p>
        <div class="rv-tags">${TAGS.map(t => `<button type="button" aria-pressed="${st.tags.has(t)}" class="${st.tags.has(t) ? 'on' : ''}">${esc(t)}</button>`).join('')}</div></div>
      <div class="rv-g"><p class="rv-l"><label for="rvBody">후기</label> <em>필수 · 20자 이상</em></p>
        <textarea id="rvBody" maxlength="1000" placeholder="수업에서 좋았던 점, 아쉬웠던 점, 함께 참여한 분들의 반응을 자유롭게 남겨 주세요.">${esc(mine ? mine.body : '')}</textarea>
        <p class="rv-c" data-count></p></div>
      <div class="rv-g"><p class="rv-l"><label for="rvSession">참여 시기</label> <span>선택 · 예: 2026년 11월, 학교 단체 참여</span></p>
        <input type="text" id="rvSession" maxlength="60" value="${esc(mine ? mine.session : '')}"></div>
      <div class="rv-g"><p class="rv-l">사진 <span>최대 3장 · JPG·PNG·WEBP·GIF 10MB 이하</span></p>
        <div class="rv-phs" data-phs></div></div>
      <div class="rv-priv">🔒 후기에는 이름이 <b>김○○</b>처럼 가려서 표시되고 회원 유형만 함께 보입니다. 이메일·연락처는 공개되지 않습니다. 사진에 다른 사람의 얼굴이나 개인정보가 보이지 않게 해 주세요.</div>
    </div>
    <div class="rv-df"><span class="note">등록하면 바로 공개됩니다. 마이페이지 「내 후기」에서 언제든 고치거나 지울 수 있어요.</span>
      <div class="btns"><button class="btn" type="button" data-close>취소</button><button class="btn primary" type="button" data-save>${mine ? '고친 내용 저장' : '후기 등록'}</button></div></div>`);

  const msg = (t, kind = '') => { const m = el.querySelector('[data-msg]'); m.textContent = t; m.className = `rv-msg ${kind} ${t ? 'show' : ''}`; if (t) m.scrollIntoView({ block: 'nearest' }); };
  bindPick(el, 'rating', v => { st.rating = v; el.querySelector('[data-say]').textContent = `${v}점 · ${SAY[v]}`; });
  SUBS.forEach(([k]) => bindPick(el, k, v => { st.subs[k] = v; }));
  el.querySelector('[data-pick="rating"]').dataset.val = st.rating;
  SUBS.forEach(([k]) => { el.querySelector(`[data-pick="${k}"]`).dataset.val = st.subs[k]; });
  el.querySelector('.rv-tags').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const t = b.textContent;
    st.tags.has(t) ? st.tags.delete(t) : st.tags.add(t);
    b.classList.toggle('on', st.tags.has(t)); b.setAttribute('aria-pressed', st.tags.has(t));
  });
  const ta = el.querySelector('#rvBody');
  const count = () => { const n = ta.value.trim().length; const c = el.querySelector('[data-count]'); c.textContent = `${n} / 1000자${n < 20 ? ` · ${20 - n}자 더 써 주세요` : ''}`; c.classList.toggle('bad', n > 0 && n < 20); };
  ta.addEventListener('input', count); count();

  const phs = el.querySelector('[data-phs]');
  const drawPhotos = () => {
    phs.innerHTML = st.photos.map((p, i) => `<div class="p" style="background-image:url('${esc(p.url || '')}')"><button type="button" data-rm="${i}" aria-label="사진 빼기">×</button></div>`).join('')
      + (st.photos.length < MAX_PHOTOS ? `<label>＋<br>사진 추가<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label>` : '');
  };
  phs.addEventListener('click', e => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    const [p] = st.photos.splice(+b.dataset.rm, 1);
    if (p && p.file) URL.revokeObjectURL(p.url);
    drawPhotos();
  });
  phs.addEventListener('change', e => {
    const input = e.target.closest('input[type=file]'); if (!input) return;
    msg('');
    for (const f of [...input.files]) {
      if (st.photos.length >= MAX_PHOTOS) { msg(`사진은 ${MAX_PHOTOS}장까지 올릴 수 있습니다.`); break; }
      if (!EXT[f.type]) { msg(`JPG·PNG·WEBP·GIF 사진만 올릴 수 있습니다: ${f.name}`); continue; }
      if (f.size > MAX_BYTES * 3) { msg(`사진이 너무 큽니다: ${f.name}`); continue; }
      st.photos.push({ file: f, url: URL.createObjectURL(f) });
    }
    drawPhotos();
  });
  drawPhotos();

  const btn = el.querySelector('[data-save]');
  btn.addEventListener('click', async () => {
    const body = ta.value.trim();
    if (!st.rating) return msg('전체 만족도를 별로 골라 주세요.');
    if (body.length < 20) { ta.focus(); return msg('후기를 20자 이상 써 주세요.'); }
    btn.disabled = true;
    try {
      await saveReview({
        key: ctx.key, id: mine && mine.id, rating: st.rating, subs: st.subs, tags: TAGS.filter(t => st.tags.has(t)),
        body, session: el.querySelector('#rvSession').value, photos: st.photos,
        onProgress: t => { btn.textContent = t; },
      });
      st.photos.forEach(p => p.file && URL.revokeObjectURL(p.url));
      close();
      ctx.onSaved(mine ? '후기를 고쳤습니다.' : '후기가 등록되었습니다. 소중한 후기 감사합니다!');
    } catch (err) {
      if (err.code === 'LOGIN') { close(); return loginGate(ctx.key, '로그인이 풀렸습니다. 다시 로그인해 주세요.'); }
      if (err.saved) { close(); ctx.onSaved(err.message, 'err'); return; }
      msg(err.message);
      btn.disabled = false; btn.textContent = mine ? '고친 내용 저장' : '후기 등록';
    }
  });
}

function openReport(id, done) {
  const { el, close } = modal(`
    <div class="rv-dh"><div><h3>후기 신고</h3><p>관리자가 확인한 뒤 숨김 처리합니다.</p></div><button class="x" type="button" data-close aria-label="닫기">×</button></div>
    <div class="rv-msg" data-msg role="status"></div>
    <div class="rv-db"><div class="rv-reasons">${REASONS.map((r, i) => `<label><input type="radio" name="rvReason" value="${esc(r)}"${i === 0 ? ' checked' : ''}>${esc(r)}</label>`).join('')}</div>
      <div class="rv-g" style="margin:14px 0 0"><textarea maxlength="300" placeholder="자세한 내용 (선택)" style="min-height:80px"></textarea></div></div>
    <div class="rv-df"><span class="note">신고한 사람은 공개되지 않습니다.</span><div class="btns"><button class="btn" type="button" data-close>취소</button><button class="btn primary" type="button" data-send>신고하기</button></div></div>`, 'sm');
  const b = el.querySelector('[data-send]');
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await reportReview(id, el.querySelector('input[name=rvReason]:checked').value, el.querySelector('textarea').value);
      close(); done('신고가 접수되었습니다. 관리자가 확인하겠습니다.');
    } catch (err) {
      const m = el.querySelector('[data-msg]'); m.textContent = err.message; m.className = 'rv-msg show'; b.disabled = false;
    }
  });
}

function itemHtml(r) {
  const who = r.member_type && TYPE[r.member_type] ? `<small>${TYPE[r.member_type]}</small>` : '';
  const subs = SUBS.filter(([k]) => r[k]).map(([k, t]) => `<span>${t} ${r[k]}</span>`).join('');
  const photos = (r.photoUrls || []).map(u => `<a href="${esc(u)}" target="_blank" rel="noopener" data-photo style="background-image:url('${esc(u)}')" aria-label="후기 사진 크게 보기"></a>`).join('');
  const tags = (r.tags || []).map(t => `<span class="pill a">${esc(t)}</span>`).join('');
  const edited = r.updated_at && new Date(r.updated_at) - new Date(r.created_at) > 60000 ? ' · 수정됨' : '';
  const reply = r.reply ? `<div class="rv-reply"><b>강사 답글<span>${esc(r.reply.name)} · ${day(r.reply.created_at)}</span></b>${esc(r.reply.body)}
      ${r.reply.mine ? `<div class="act"><button type="button" data-act="reply">답글 고치기</button><button type="button" data-act="reply-del">답글 지우기</button></div>` : ''}</div>` : '';
  const actions = r.mine
    ? `<button type="button" data-act="edit">고치기</button><button type="button" data-act="del">지우기</button>`
    : `<button type="button" class="rv-help${r.helped ? ' on' : ''}" data-act="help" aria-pressed="${!!r.helped}">👍 도움돼요 ${r.helped ? '✓ ' : ''}${r.helpful || 0}</button>`;
  return `<article class="rv-item${r.status === 'hidden' ? ' hidden-rv' : ''}" data-id="${esc(r.id)}">
    <div class="rv-head"><span class="rv-av" aria-hidden="true">${esc((r.name || '회').charAt(0))}</span>
      <div><div class="rv-who">${esc(r.name || '회원')}${who}${r.mine ? '<span class="rv-mine">내 후기</span>' : ''}</div>
      <div class="rv-when">${day(r.created_at)}${edited}${r.session ? ' · ' + esc(r.session) : ''}</div></div>${stars(r.rating)}</div>
    ${r.status === 'hidden' ? '<div class="rv-hid">신고가 접수되어 숨김 처리된 후기입니다. 지금은 나에게만 보입니다.</div>' : ''}
    <p class="rv-body">${esc(r.body)}</p>
    ${subs ? `<div class="rv-sub3">${subs}</div>` : ''}
    ${photos ? `<div class="rv-ph">${photos}</div>` : ''}
    ${tags ? `<div class="pills">${tags}</div>` : ''}
    <div class="rv-foot">${actions}<span class="sp"></span>
      ${r.can_reply && !r.reply ? '<button type="button" data-act="reply">답글 쓰기</button>' : ''}
      ${r.mine ? '' : '<button type="button" data-act="report">신고</button>'}</div>
    ${reply}
  </article>`;
}

function summaryHtml(s) {
  const n = +s.count || 0;
  if (!n) return '';
  if (n < 3) return `<div class="rv-few">${stars(Math.round(s.avg), false)}<span>후기 ${n}개가 있어요. 평균 평점은 후기가 3개 이상 모이면 보여 드립니다.</span></div>`;
  const bars = [5, 4, 3, 2, 1].map(k => {
    const c = (s.dist && s.dist[k]) || 0, pct = Math.round(c / n * 100);
    return `<div class="rv-bar"><em>${k}점</em><span class="t"><i style="width:${pct}%"></i></span><b>${pct}%</b></div>`;
  }).join('');
  const subs = [['content', '교육 내용'], ['teacher', '강사'], ['venue', '진행·시설']]
    .map(([k, t]) => `<div class="rv-sub"><span>${t}</span><b>${s[k] != null ? esc(s[k]) : '–'}</b></div>`).join('');
  const kw = (s.tags || []).map(t => `<span>${esc(t.tag)}<i>${esc(t.n)}</i></span>`).join('');
  return `<div class="rv-sum">
    <div><div class="rv-big">${esc(s.avg)} <small>/ 5</small></div>${stars(Math.round(s.avg))}<div class="rv-cnt">후기 ${n}개${s.recommend != null ? ` · 추천 ${esc(s.recommend)}%` : ''}</div></div>
    <div>${bars}</div>
    <div>${subs}${kw ? `<div class="rv-kw">${kw}</div>` : ''}</div></div>`;
}

/** 후기 영역 그리기. el: data-review-key 를 가진 요소 */
export async function mountReviews(el, { title } = {}) {
  if (!el || el.dataset.mounted) return;
  const key = (el.dataset.reviewKey || '').toLowerCase();
  if (!(STATIC[key] || UUID.test(key))) return;
  el.dataset.mounted = '1';
  if (!el.id) el.id = 'reviews';
  const ctx = {
    key, title: title || el.dataset.reviewTitle || document.title.replace(/^VLS\s*·\s*/, ''),
    sort: 'new', photoOnly: false, items: [], total: 0, count: 0,
  };
  el.innerHTML = `
    <div class="sec-head"><div><h2>수강 후기 <span data-n style="color:var(--accent)"></span></h2><p>로그인한 회원이면 누구나 프로그램마다 후기 1개를 남길 수 있어요.</p></div>
      <button class="btn primary" type="button" data-act="write">✎ 후기 쓰기</button></div>
    <div class="rv-msg" data-msg role="status" style="margin:0 0 14px"></div>
    <div data-sum></div>
    <div class="rv-tool" data-tool hidden>
      <div class="chips">${[['new', '최신순'], ['high', '평점 높은순'], ['low', '평점 낮은순'], ['helpful', '도움돼요순']]
        .map(([v, t]) => `<button type="button" class="chip${v === 'new' ? ' on' : ''}" data-sort="${v}">${t}</button>`).join('')}</div>
      <label class="rv-chk"><input type="checkbox" data-photo-only>사진 후기만 보기</label></div>
    <div class="rv-list" data-list><div class="rv-empty">후기를 불러오는 중…</div></div>
    <div class="rv-more" data-more></div>`;
  const $ = s => el.querySelector(s);
  const say = (t, kind = 'info') => { const m = $('[data-msg]'); m.textContent = t; m.className = `rv-msg ${kind} ${t ? 'show' : ''}`; };

  if (!configured) { $('[data-list]').innerHTML = '<div class="rv-empty">후기 저장소가 연결되지 않았습니다.</div>'; return; }

  async function refreshButton() {
    const b = $('[data-act="write"]');
    try { const mine = await getMyReview(key); b.textContent = mine ? '✎ 내 후기 고치기' : '✎ 후기 쓰기'; } catch (e) {}
  }
  async function loadSummary() {
    try {
      const s = await getSummary(key);
      ctx.count = +s.count || 0;
      $('[data-n]').textContent = ctx.count ? ctx.count : '';
      $('[data-sum]').innerHTML = summaryHtml(s);
    } catch (e) { $('[data-sum]').innerHTML = ''; }
  }
  async function loadList(append = false) {
    const list = $('[data-list]');
    try {
      const { total, items } = await listReviews(key, { sort: ctx.sort, photoOnly: ctx.photoOnly, offset: append ? ctx.items.length : 0 });
      ctx.items = append ? ctx.items.concat(items) : items;
      ctx.total = total;
      $('[data-tool]').hidden = !ctx.count && !ctx.photoOnly;
      list.innerHTML = ctx.items.length ? ctx.items.map(itemHtml).join('')
        : ctx.photoOnly ? '<div class="rv-empty">사진이 있는 후기가 아직 없습니다.</div>'
          : '<div class="rv-empty"><b>아직 후기가 없습니다</b>이 프로그램에 참여하셨다면 첫 후기를 남겨 주세요.</div>';
      const left = ctx.total - ctx.items.length;
      $('[data-more]').innerHTML = left > 0 ? `<button class="btn" type="button" data-act="more">후기 더 보기 (${left})</button>` : '';
    } catch (err) {
      list.innerHTML = `<div class="rv-err">${esc(err.message)}</div>`;
    }
  }
  async function reloadAll(text, kind) {
    await loadSummary();
    await loadList();
    refreshButton();
    if (text) { say(text, kind); }
  }
  ctx.onSaved = (text, kind) => { reloadAll(text, kind).then(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); };

  el.addEventListener('click', async e => {
    const t = e.target.closest('[data-act], [data-sort], [data-photo]');
    if (!t) return;
    if (t.dataset.photo !== undefined) { e.preventDefault(); return lightbox(t.getAttribute('href')); }
    if (t.dataset.sort) {
      if (t.dataset.sort === ctx.sort) return;
      ctx.sort = t.dataset.sort;
      el.querySelectorAll('[data-sort]').forEach(c => c.classList.toggle('on', c === t));
      return loadList();
    }
    const act = t.dataset.act;
    const item = t.closest('[data-id]');
    const id = item && item.dataset.id;
    const r = id && ctx.items.find(x => x.id === id);
    say('');
    if (act === 'write' || act === 'edit') return openWrite(ctx);
    if (act === 'more') { t.disabled = true; return loadList(true); }
    if (act === 'del') {
      if (!confirm('이 후기를 지울까요? 지운 후기와 사진은 되돌릴 수 없습니다.')) return;
      try { await deleteReview(id); reloadAll('후기를 지웠습니다.'); } catch (err) { say(err.message, 'err'); }
      return;
    }
    if (act === 'help' || act === 'report') {
      if (!(await currentUser())) return loginGate(null, act === 'help' ? '도움돼요는 로그인한 회원만 누를 수 있습니다.' : '신고는 로그인한 회원만 할 수 있습니다.');
      if (act === 'report') return openReport(id, text => say(text));
      t.disabled = true;
      try {
        await setHelpful(id, !r.helped);
        r.helpful = (+r.helpful || 0) + (r.helped ? -1 : 1);
        r.helped = !r.helped;
        item.outerHTML = itemHtml(r);
      } catch (err) { say(err.message, 'err'); t.disabled = false; }
      return;
    }
    if (act === 'reply') {
      if (item.querySelector('.rv-rform')) return;
      const f = document.createElement('div');
      f.className = 'rv-rform';
      f.innerHTML = `<textarea maxlength="500" placeholder="강사 답글 (2~500자)">${esc(r.reply ? r.reply.body : '')}</textarea>
        <div><button class="btn" type="button" data-act="reply-cancel">취소</button><button class="btn primary" type="button" data-act="reply-save">답글 저장</button></div>`;
      item.appendChild(f);
      f.querySelector('textarea').focus();
      return;
    }
    if (act === 'reply-cancel') { item.querySelector('.rv-rform')?.remove(); return; }
    if (act === 'reply-save') {
      t.disabled = true;
      try { await saveReply(id, item.querySelector('.rv-rform textarea').value, !!r.reply); await loadList(); say('답글을 저장했습니다.'); }
      catch (err) { say(err.message, 'err'); t.disabled = false; }
      return;
    }
    if (act === 'reply-del') {
      if (!confirm('답글을 지울까요?')) return;
      try { await deleteReply(id); await loadList(); say('답글을 지웠습니다.'); } catch (err) { say(err.message, 'err'); }
    }
  });
  el.addEventListener('change', e => {
    if (e.target.matches('[data-photo-only]')) { ctx.photoOnly = e.target.checked; loadList(); }
  });

  await loadSummary();
  await loadList();
  refreshButton();

  // 로그인하고 돌아왔거나 마이페이지에서 "고치기"로 온 경우 쓰기 창을 엽니다.
  let reopen = false;
  try { reopen = sessionStorage.getItem(OPEN_KEY) === key; if (reopen) sessionStorage.removeItem(OPEN_KEY); } catch (e) {}
  if (reopen || location.hash === '#write-review') {
    el.scrollIntoView({ block: 'start' });
    openWrite(ctx);
  } else if (location.hash === '#reviews') {
    el.scrollIntoView({ block: 'start' });
  }
}

export function mountAll(root = document) {
  root.querySelectorAll('[data-review-key]').forEach(el => mountReviews(el));
}

const api = { mountReviews, mountAll, decorateCards, myReviews, deleteReview, reviewHref, getSummary, listReviews };
window.vlsReviews = api;
mountAll();
