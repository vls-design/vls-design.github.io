// VLS · DB 강좌 상세 페이지 (course.html)
//   course.html?id=<등록 uuid>  → Supabase 에서 승인된 강좌를 불러와 표시
//   course.html?preview=draft   → 강좌 등록 페이지의 임시저장본으로 미리보기 (DB 사용 안 함)
import { configured, getCourse } from './vls-db.js';
import { mountReviews } from './vls-reviews.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const DRAFT_KEY = 'vls-course-draft';

const CAT_LABEL = { AI: 'AI', AIGC: 'AIGC', DESIGN: 'Design', CONTENT: 'Content' };
const RELATED = {
  'E-01 / AI': ['AI 기초와 생활 속 인공지능', 'index.html#courses'],
  'E-02 / AI': ['머신러닝 체험 실습', 'index.html#courses'],
  'E-03 / AIGC': ['생성형 AI로 만드는 이미지·영상', 'e03-aigc.html'],
  'E-04 / AIGC': ['AI 챗봇·콘텐츠 제작 워크숍', 'index.html#courses'],
  'E-05 / DESIGN': ['UX/UI 디자인 입문', 'index.html#courses'],
  'E-06 / DESIGN': ['굿즈·캐릭터 디자인 워크숍', 'index.html#courses'],
  'E-07 / CONTENT': ['영상 콘텐츠 기획 및 제작', 'index.html#courses'],
  'E-08 / CONTENT': ['메타버스·게임 콘텐츠 체험', 'index.html#courses'],
  '02 / HERITAGE': ['부산 전통문화 체험', 'heritage.html'],
  '03 / CAMPUS': ['교육기관 방문', 'index.html#courses'],
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const nl2br = s => esc(s).replace(/\n/g, '<br>');
const titleCase = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const safeUrl = u => (/^https:\/\//.test(u || '') ? u : '');

/** DB 응답 / 임시저장본 → 화면용 모델 */
function toModel({ code, cat, title, summary, d, images, instructorName, instructorOrg }) {
  const outs = (d._outs || []).map((o, i) => {
    const img = images.find(x => x.position === i);
    return { kind: img?.kind || o.type || 'IMAGE', cap: img?.caption ?? o.cap ?? '', prompt: img?.prompt ?? o.prompt ?? '', url: img?.url || null };
  }).filter(o => o.url || o.cap || o.prompt);
  return {
    code: code || '—', cat, title, summary,
    desc: d.desc || '',
    keywords: (d.keywords || '').split(/[,·\s]+/).filter(Boolean).slice(0, 3).map(titleCase),
    format: d.format || '', hours: d.hours || '', cap: d.cap || '', age: d.age || '',
    outCount: d.outCount || '', outKind: d.outKind || '',
    target: d._target || [], place: d.place || '', prep: d.prep || '',
    staffT: +d.staffT || 0, staffA: +d.staffA || 0, role: d.irole || '강사',
    pcmode: d.pcmode || '', lang: d._lang || [],
    tl: (d._tl || []).filter(s => s.title || s.min),
    learnHead: d.learnHead || '', learn: (d._learn || []).filter(l => l.t),
    rel: d._rel || [], outs,
    instructor: { name: instructorName || d.iname || '', org: instructorOrg || d.iorg || '', role: d.irole || '', bio: d.ibio || '' },
  };
}

function splitTitle(t) {
  const i = t.lastIndexOf(' ');
  return i > 0 ? `${esc(t.slice(0, i))}<br><em>${esc(t.slice(i + 1))}.</em>` : `<em>${esc(t)}.</em>`;
}

function render(m, { preview = false } = {}) {
  document.title = `VLS · ${m.code} ${m.title}`;
  const catLabel = CAT_LABEL[m.cat] || m.cat;
  const pills = [[m.format, 'a'], [m.hours && `${m.hours}시간`], [m.cat], [m.age]].filter(([v]) => v)
    .map(([v, c]) => `<span class="pill ${c || ''}">${esc(v)}</span>`).join('');
  const metaLine = [m.pcmode && `${m.pcmode} 실습`, m.lang.length && `${m.lang.join('/')} 진행`].filter(Boolean).map(esc).join(' · ');
  const staff = [m.staffT && `${m.role} ${m.staffT}`, m.staffA && `실습 조교 ${m.staffA}`].filter(Boolean).join(' · ');
  const info = [['대상', m.target.join(' · ')], ['장소', m.place], ['준비물', m.prep], ['진행', staff]]
    .filter(([, v]) => v).map(([k, v]) => `<li><span>${k}</span><b>${esc(v)}</b></li>`).join('');

  // 결과물 갤러리 (최대 5장, 첫 장은 크게)
  const shots = m.outs.slice(0, 5);
  const gallery = shots.map((o, i) => {
    const url = safeUrl(o.url);
    const cls = ['shot', i === 0 && shots.length > 1 ? 'tall' : '', url ? 'img' : 'ph'].join(' ');
    const style = url ? ` style="background-image:url('${url.replace(/'/g, '%27')}')"` : '';
    const promptBox = !url && o.prompt ? `<div class="prompt">${esc(o.prompt)}</div>` : '';
    const small = url && o.prompt ? `<small>"${esc(o.prompt)}"</small>` : '';
    return `<div class="${cls}"${style}><span class="lab">${esc(o.kind)}</span>${promptBox}<div class="cap">${esc(o.cap)}${small}</div></div>`;
  }).join('');

  // 수업 진행
  const total = m.tl.reduce((a, s) => a + (+s.min || 0), 0);
  const byType = {}; m.tl.forEach(s => { byType[s.type] = (byType[s.type] || 0) + (+s.min || 0); });
  const typeSum = Object.entries(byType).filter(([, v]) => v).map(([k, v]) => `${k} ${v}분`).join(' + ');
  let acc = 0;
  const steps = m.tl.map(s => {
    const min = +s.min || 0, from = acc; acc += min;
    return `<div class="step"><b>${fmtT(from)} – ${fmtT(acc)}</b><h3>${esc(s.title)}</h3><p>${esc(s.desc)}</p>
      <div class="meter"><i style="width:${total ? Math.round(min / total * 100) : 0}%"></i></div><small>${esc(s.type)} · ${min}분</small></div>`;
  }).join('');

  const learn = m.learn.map((l, i) => {
    const tags = String(l.tags || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 5).map(t => `<span class="pill">${esc(t)}</span>`).join('');
    return `<div class="surface"><div class="ic">0${i + 1}</div><h3>${esc(l.t)}</h3><p>${esc(l.d)}</p>${tags ? `<div class="pills">${tags}</div>` : ''}</div>`;
  }).join('');

  const rel = m.rel.filter(c => RELATED[c]).map(c => {
    const [t, href] = RELATED[c];
    return `<a class="card" href="${href}"><div class="tag"><span>${esc(c)}</span><span>↗</span></div><h3>${esc(t)}</h3><div class="foot"><span class="pill a">${esc(c.split(' / ')[1])}</span></div></a>`;
  }).join('');

  const ins = m.instructor;
  const bio = ins.name ? `<section><div class="sec-head"><h2>강사 소개</h2><p>${esc(ins.org)}</p></div>
    <div class="surface bio"><div class="av">${esc(ins.name.charAt(0))}</div><div><h3>${esc(ins.name)} <small>${esc(ins.role)}</small></h3>
    <small>${esc(ins.org)}</small>${ins.bio ? `<p>${esc(ins.bio)}</p>` : ''}</div></div></section>` : '';

  app.innerHTML = `
  <div class="crumb">홈 › 프로그램 찾기 › <a href="index.html">01 / EDUCATION</a> › <span>${esc(m.code)} / ${esc(catLabel.toUpperCase())}</span></div>
  ${preview ? '<div class="notice">미리보기 · 강좌 등록 페이지의 임시저장본으로 표시한 화면입니다. 업로드한 이미지는 승인 후 표시됩니다.</div>' : ''}
  <div class="hero">
    <div>
      <div class="eyebrow">${esc(m.code)} / ${esc(catLabel)}${m.keywords.length ? ' · ' + esc(m.keywords.join('·')) : ''}</div>
      <h1>${splitTitle(m.title)}</h1>
      <p class="lead">${esc(m.summary)}${m.desc ? '<br>' + nl2br(m.desc) : ''}</p>
      ${pills ? `<div class="pills" style="margin:-8px 0 26px">${pills}</div>` : ''}
      <div class="cta">
        <a class="btn primary" href="schedule.html">내 코스에 담기 +</a>
        <a class="btn" href="index.html#steps">단체 신청 방법 →</a>
      </div>
      ${metaLine ? `<div class="meta">${metaLine}</div>` : ''}
    </div>
    <aside class="panel">
      <div class="panel-top"><span>Course Info</span><b>${esc(m.code)}</b></div>
      <div class="stats">
        <div><strong>${m.hours ? esc(m.hours) + 'h' : '–'}</strong>강좌 소요</div>
        <div><strong>${m.cap ? esc(m.cap) + '명' : '–'}</strong>최대 정원</div>
        <div><strong>${m.outCount ? esc(m.outCount) + '종' : '–'}</strong>결과물${m.outKind ? ` (${esc(m.outKind)})` : ''}</div>
      </div>
      ${info ? `<ul class="info">${info}</ul>` : ''}
      <a class="btn primary block" href="schedule.html">코스 플랜에 추가</a>
    </aside>
  </div>
  ${gallery ? `<section><div class="sec-head"><h2>이런 결과물을 만듭니다</h2><p>지난 수업 참가자 작품 예시</p></div>
    <div class="gallery n${Math.min(shots.length, 5)}">${gallery}</div></section>` : ''}
  ${steps ? `<section><div class="sec-head"><h2>수업은 이렇게 진행됩니다</h2><p>총 ${total}분${typeSum ? ' · ' + esc(typeSum) : ''}</p></div>
    <div class="steps">${steps}</div></section>` : ''}
  ${learn ? `<section><div class="sec-head"><h2>배우는 것</h2><p>${esc(m.learnHead)}</p></div><div class="learn">${learn}</div></section>` : ''}
  ${m.reviewKey ? `<section id="reviews" data-review-key="${esc(m.reviewKey)}"></section>` : ''}
  ${rel ? `<section><div class="sec-head"><h2>함께 담으면 좋은 강좌</h2><p>${esc(m.code)}과 이어 들으면 하루 일정이 완성됩니다.</p></div><div class="grid">${rel}</div></section>` : ''}
  ${bio}
  <section style="border-top:none;padding-top:8px">
    <div class="band">
      <div><h2>이 강좌로 우리 그룹 일정을 시작해 보세요.</h2><p>${esc(m.code)}을 담고 희망 일정을 보내주시면 담당자가 확인 후 연락드립니다.</p></div>
      <a class="btn primary" href="schedule.html">단체 프로그램 구성 →</a>
    </div>
  </section>`;
  app.setAttribute('aria-busy', 'false');
  if (m.reviewKey) mountReviews(document.getElementById('reviews'), { title: `${m.code} ${m.title}` });
}

function showState(title, msg) {
  app.innerHTML = `<div class="state"><h2>${esc(title)}</h2><p>${esc(msg)}</p><a class="btn" href="index.html">프로그램 찾기로 →</a></div>`;
  app.setAttribute('aria-busy', 'false');
}

async function main() {
  if (params.get('preview') === 'draft') {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (e) {}
    if (!d || !d.title) return showState('미리볼 내용이 없습니다', '강좌 등록 페이지에서 내용을 입력하고 임시저장해 주세요.');
    return render(toModel({ code: d.code, cat: (d._cat || [])[0] || '', title: d.title, summary: d.summary || '', d, images: [] }), { preview: true });
  }

  const id = params.get('id') || '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return showState('강좌를 찾을 수 없습니다', '주소가 올바른지 확인해 주세요.');
  }
  if (!configured) return showState('잠시 후 다시 시도해 주세요', '강좌 정보 저장소가 아직 연결되지 않았습니다.');

  try {
    const c = await getCourse(id);
    if (!c) return showState('강좌를 찾을 수 없습니다', '승인 전이거나 비공개된 강좌입니다.');
    render({ ...toModel({
      code: c.course_code, cat: c.category, title: c.title, summary: c.summary, d: c.data || {},
      images: c.images || [], instructorName: c.instructor_name, instructorOrg: c.instructor_org,
    }), reviewKey: id.toLowerCase() });
  } catch (err) {
    console.error(err);
    showState('강좌를 불러오지 못했습니다', '잠시 후 다시 시도해 주세요.');
  }
}

main();
