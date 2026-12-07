// VLS · 강좌 등록 → Supabase 저장
// 사용: <script src="js/supabase-config.js"></script>
//       <script type="module" src="js/vls-db.js"></script>
//       → window.vlsDB.submitRegistration(payload)
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const BUCKET = 'course-images';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 10 * 1024 * 1024;

const cfg = window.VLS_SUPABASE || {};
const configured = !!(cfg.url && cfg.publishableKey);
const supabase = configured
  ? createClient(cfg.url, cfg.publishableKey, { auth: { persistSession: false } })
  : null;

/**
 * @param {object} p
 * @param {object} p.form     collect() 결과 (폼 전체 텍스트)
 * @param {Array<{file:File|null,type:string,cap:string,prompt:string}>} p.outs 결과물 예시
 * @param {(msg:string)=>void} [p.onProgress]
 * @returns {Promise<{id:string, imageCount:number}>}
 */
async function submitRegistration({ form, outs, onProgress = () => {} }) {
  if (!supabase) throw new Error('Supabase 설정이 비어 있습니다. js/supabase-config.js 를 확인하세요.');

  const id = crypto.randomUUID();
  const withFile = outs.map((o, position) => ({ ...o, position })).filter(o => o.file);

  for (const o of withFile) {
    if (!EXT[o.file.type]) throw new Error(`JPG·PNG·WEBP·GIF 이미지만 올릴 수 있습니다: ${o.file.name}`);
    if (o.file.size > MAX_BYTES) throw new Error(`10MB 이하 이미지만 올릴 수 있습니다: ${o.file.name}`);
  }

  // 1) 이미지 업로드 (Storage)
  const images = [];
  for (const [i, o] of withFile.entries()) {
    onProgress(`이미지 업로드 중… (${i + 1}/${withFile.length})`);
    const path = `${id}/${o.position}-${crypto.randomUUID()}.${EXT[o.file.type]}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, o.file, {
      contentType: o.file.type, upsert: false,
    });
    if (error) throw new Error(`이미지 업로드 실패: ${error.message}`);
    images.push({
      registration_id: id, position: o.position, storage_path: path,
      kind: o.type || 'IMAGE', caption: o.cap || '', prompt: o.prompt || '',
      original_name: o.file.name, content_type: o.file.type, size_bytes: o.file.size,
    });
  }

  // 2) 등록 정보 저장 (텍스트)
  onProgress('등록 정보 저장 중…');
  const { error: regErr } = await supabase.from('course_registrations').insert({
    id,
    category: (form._cat || [])[0] || '',
    title: (form.title || '').trim(),
    summary: (form.summary || '').trim(),
    instructor_name: (form.iname || '').trim(),
    instructor_org: (form.iorg || '').trim(),
    instructor_email: (form.iemail || '').trim(),
    data: form,
  });
  if (regErr) throw new Error(`등록 정보 저장 실패: ${regErr.message}`);

  // 3) 이미지 메타데이터 저장
  if (images.length) {
    const { error: imgErr } = await supabase.from('course_registration_images').insert(images);
    if (imgErr) throw new Error(`이미지 정보 저장 실패: ${imgErr.message}`);
  }

  return { id, imageCount: images.length };
}

/**
 * 승인된 강좌 1건 조회 (연락처 제외) + 이미지 서명 URL(1시간) 첨부
 * @returns {Promise<object|null>} 없거나 승인 전이면 null
 */
async function getCourse(id) {
  if (!supabase) throw new Error('Supabase 설정이 비어 있습니다. js/supabase-config.js 를 확인하세요.');
  const { data, error } = await supabase.rpc('get_course', { course_id: id });
  if (error) throw new Error(`강좌 조회 실패: ${error.message}`);
  if (!data) return null;
  const paths = (data.images || []).map(i => i.path);
  if (paths.length) {
    const { data: signed, error: sErr } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    if (sErr) console.warn('이미지 URL 발급 실패', sErr);
    const byPath = Object.fromEntries((signed || []).map(s => [s.path, s.signedUrl]));
    data.images.forEach(i => { i.url = byPath[i.path] || null; });
  }
  return data;
}

/** 메뉴판용: 승인된 강좌 요약 목록 */
async function listCourses() {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('list_courses');
  if (error) throw new Error(`강좌 목록 조회 실패: ${error.message}`);
  return data || [];
}

export { configured, submitRegistration, getCourse, listCourses };
window.vlsDB = { configured, submitRegistration, getCourse, listCourses };
window.dispatchEvent(new Event('vlsdb:ready'));
