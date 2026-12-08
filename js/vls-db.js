// VLS · 강좌 등록·수정 → Supabase 저장 / 공개 강좌 조회
// 사용: <script src="js/supabase-config.js"></script>
//       <script type="module" src="js/vls-db.js"></script>
//       → window.vlsDB.submitRegistration(payload) 등
// 강좌 등록·수정은 로그인한 회원만 할 수 있습니다 (_supabase/schema.sql 10번).
import { sb as supabase, configured } from './vls-client.js';

const BUCKET = 'course-images';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 10 * 1024 * 1024;

function need() {
  if (!supabase) throw new Error('Supabase 설정이 비어 있습니다. js/supabase-config.js 를 확인하세요.');
}
async function needUser() {
  need();
  const { data } = await supabase.auth.getSession();
  const user = data.session && data.session.user;
  if (!user) { const e = new Error('로그인이 필요합니다.'); e.code = 'LOGIN'; throw e; }
  return user;
}
function checkFiles(list) {
  for (const o of list) {
    if (!EXT[o.file.type]) throw new Error(`JPG·PNG·WEBP·GIF 이미지만 올릴 수 있습니다: ${o.file.name}`);
    if (o.file.size > MAX_BYTES) throw new Error(`10MB 이하 이미지만 올릴 수 있습니다: ${o.file.name}`);
  }
}
function columns(form) {
  return {
    category: (form._cat || [])[0] || '',
    title: (form.title || '').trim(),
    summary: (form.summary || '').trim(),
    instructor_name: (form.iname || '').trim(),
    instructor_org: (form.iorg || '').trim(),
    instructor_email: (form.iemail || '').trim(),
    data: form,
  };
}
/** 새 파일 업로드 → 이미지 표에 넣을 줄 목록 */
async function uploadAll(id, list, onProgress) {
  const rows = [];
  for (const [i, o] of list.entries()) {
    onProgress(`이미지 업로드 중… (${i + 1}/${list.length})`);
    const path = `${id}/${o.position}-${crypto.randomUUID()}.${EXT[o.file.type]}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, o.file, { contentType: o.file.type, upsert: false });
    if (error) throw new Error(`이미지 업로드 실패: ${error.message}`);
    rows.push({
      registration_id: id, position: o.position, storage_path: path,
      kind: o.type || 'IMAGE', caption: o.cap || '', prompt: o.prompt || '',
      original_name: o.file.name, content_type: o.file.type, size_bytes: o.file.size,
    });
  }
  return rows;
}

/**
 * 새 강좌 등록 (로그인 필요)
 * @param {object} p
 * @param {object} p.form     collect() 결과 (폼 전체 텍스트)
 * @param {Array<{file:File|null,type:string,cap:string,prompt:string}>} p.outs 결과물 예시
 * @param {(msg:string)=>void} [p.onProgress]
 * @returns {Promise<{id:string, imageCount:number}>}
 */
async function submitRegistration({ form, outs, onProgress = () => {} }) {
  await needUser();
  const id = crypto.randomUUID();
  const withFile = outs.map((o, position) => ({ ...o, position })).filter(o => o.file);
  checkFiles(withFile);

  // 1) 등록 정보 저장 (등록자 = 로그인한 회원, DB가 자동 기록)
  onProgress('등록 정보 저장 중…');
  const { error: regErr } = await supabase.from('course_registrations').insert({ id, ...columns(form) });
  if (regErr) throw new Error(`등록 정보 저장 실패: ${regErr.message}`);

  // 2) 이미지 업로드 + 3) 이미지 정보 저장
  const rows = await uploadAll(id, withFile, onProgress);
  if (rows.length) {
    const { error: imgErr } = await supabase.from('course_registration_images').insert(rows);
    if (imgErr) throw new Error(`이미지 정보 저장 실패: ${imgErr.message}`);
  }
  return { id, imageCount: rows.length };
}

/**
 * 내 강좌 수정 (로그인 필요). 저장하면 다시 '검토 중'이 됩니다.
 * outs[i].path 가 있으면 기존 이미지를 그대로 두고, file 이 있으면 새 이미지로 바꿉니다.
 */
async function updateRegistration({ id, form, outs, onProgress = () => {} }) {
  await needUser();
  const items = outs.map((o, position) => ({ ...o, position }));
  const withFile = items.filter(o => o.file);
  checkFiles(withFile);

  onProgress('수정 내용 저장 중…');
  const { data: upd, error: updErr } = await supabase.from('course_registrations')
    .update(columns(form)).eq('id', id).select('id');
  if (updErr) throw new Error(`수정 저장 실패: ${updErr.message}`);
  if (!upd || !upd.length) throw new Error('수정할 강좌를 찾지 못했습니다. 본인이 등록한 강좌만 고칠 수 있습니다.');

  const { data: old, error: oldErr } = await supabase.from('course_registration_images')
    .select('*').eq('registration_id', id);
  if (oldErr) throw new Error(`이미지 정보 조회 실패: ${oldErr.message}`);
  const byPath = Object.fromEntries((old || []).map(r => [r.storage_path, r]));

  const newRows = await uploadAll(id, withFile, onProgress);
  const keptRows = items.filter(o => !o.file && o.path && byPath[o.path]).map(o => {
    const r = byPath[o.path];
    return {
      registration_id: id, position: o.position, storage_path: r.storage_path,
      kind: o.type || 'IMAGE', caption: o.cap || '', prompt: o.prompt || '',
      original_name: r.original_name, content_type: r.content_type, size_bytes: r.size_bytes,
    };
  });

  onProgress('이미지 정보 정리 중…');
  const { error: delErr } = await supabase.from('course_registration_images').delete().eq('registration_id', id);
  if (delErr) throw new Error(`이미지 정보 정리 실패: ${delErr.message}`);
  const rows = [...keptRows, ...newRows];
  if (rows.length) {
    const { error: insErr } = await supabase.from('course_registration_images').insert(rows);
    if (insErr) throw new Error(`이미지 정보 저장 실패: ${insErr.message}`);
  }

  // 더 이상 쓰지 않는 이미지 파일 지우기 (실패해도 수정은 완료)
  const keep = new Set(rows.map(r => r.storage_path));
  const unused = (old || []).map(r => r.storage_path).filter(p => !keep.has(p));
  if (unused.length) {
    const { error } = await supabase.storage.from(BUCKET).remove(unused);
    if (error) console.warn('안 쓰는 이미지 삭제 실패', error);
  }
  return { id, imageCount: rows.length };
}

async function signUrls(paths) {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
  if (error) console.warn('이미지 URL 발급 실패', error);
  return Object.fromEntries((data || []).map(s => [s.path, s.signedUrl]));
}

/** 내 강좌 1건 (수정 화면용, 연락처 포함) + 이미지 임시 URL */
async function getMyRegistration(id) {
  await needUser();
  const { data, error } = await supabase.from('course_registrations')
    .select('*, images:course_registration_images(*)').eq('id', id).maybeSingle();
  if (error) throw new Error(`강좌 조회 실패: ${error.message}`);
  if (!data) return null;
  data.images = (data.images || []).sort((a, b) => a.position - b.position);
  const urls = await signUrls(data.images.map(i => i.storage_path));
  data.images.forEach(i => { i.url = urls[i.storage_path] || null; });
  return data;
}

/** 내가 등록한 강좌 목록 (마이페이지용). 예전 비회원 등록분도 이메일이 같으면 먼저 연결합니다. */
async function listMyRegistrations() {
  await needUser();
  const { error: claimErr } = await supabase.rpc('claim_my_registrations');
  if (claimErr) console.warn('예전 등록 연결 실패', claimErr);
  const { data, error } = await supabase.from('course_registrations')
    .select('id, title, summary, category, status, course_code, created_at, updated_at, images:course_registration_images(count)')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`내 강좌 조회 실패: ${error.message}`);
  return (data || []).map(r => ({ ...r, image_count: (r.images && r.images[0] && r.images[0].count) || 0 }));
}

/**
 * 승인된 강좌 1건 조회 (연락처 제외) + 이미지 서명 URL(1시간) 첨부
 * @returns {Promise<object|null>} 없거나 승인 전이면 null
 */
async function getCourse(id) {
  need();
  const { data, error } = await supabase.rpc('get_course', { course_id: id });
  if (error) throw new Error(`강좌 조회 실패: ${error.message}`);
  if (!data) return null;
  const urls = await signUrls((data.images || []).map(i => i.path));
  (data.images || []).forEach(i => { i.url = urls[i.path] || null; });
  return data;
}

/** 메뉴판용: 승인된 강좌 요약 목록 */
async function listCourses() {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('list_courses');
  if (error) throw new Error(`강좌 목록 조회 실패: ${error.message}`);
  return data || [];
}

const api = { configured, submitRegistration, updateRegistration, getMyRegistration, listMyRegistrations, getCourse, listCourses };
export { configured, submitRegistration, updateRegistration, getMyRegistration, listMyRegistrations, getCourse, listCourses };
window.vlsDB = api;
window.dispatchEvent(new Event('vlsdb:ready'));
