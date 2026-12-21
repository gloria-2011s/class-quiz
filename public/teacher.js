// 교사 화면: 차시 현황, 문항 분석, 단원·문항 관리, 학생, 설정
const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return store.mem[k] || null; } },
  set: (k, v) => { store.mem[k] = v; try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { delete store.mem[k]; try { localStorage.removeItem(k); } catch {} },
  mem: {},
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 고른 학급 (209 = 2학년 9반, 0 = 전체 학급). 단원은 그 학급의 학년 것만 보임
let cls = Number(store.get('tclass')) || 0;
const cname = (c) => `${Math.floor(c / 100)}학년 ${c % 100}반`;
const cshort = (c) => `${Math.floor(c / 100)}-${c % 100}`;
const inGrade = (u) => !cls || String(u.grade || '').startsWith(Math.floor(cls / 100) + '학년');
// 지금 고른 범위의 학급들 (전체면 그 단원 학년의 모든 반)
const scopeOf = (u) => (cls ? [cls] : meta.classes.map((c) => c.id).filter((c) => String(u.grade || '').startsWith(Math.floor(c / 100) + '학년')));
const shownUnits = () => (meta ? meta.units.filter(inGrade) : []);
const pct = (ok, n) => (n ? Math.round((ok / n) * 100) : 0);

async function api(path, body, raw) {
  const res = await fetch('/api/teacher' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (store.get('ttoken') || '') },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path !== '/login') { logout(); throw new Error('다시 로그인'); }
  if (raw && res.ok) return res;
  const data = await res.json().catch(() => ({ error: '서버 응답을 읽을 수 없음' }));
  if (!res.ok) { const e = new Error(data.message || data.error || '오류'); e.data = data; e.status = res.status; throw e; }
  return data;
}
const say = (m) => ($('mainMsg').textContent = m || '');

function logout() { store.del('ttoken'); $('vMain').classList.add('hidden'); $('who').classList.add('hidden'); $('vLogin').classList.remove('hidden'); checkFirst(); }
$('logout').onclick = logout;
// 처음 쓰는 앱이면(교사 암호가 아직 없으면) 로그인 칸을 '교사 암호 정하기'로 바꿈
let firstSetup = false;
function setupMode(on) {
  firstSetup = on;
  $('pwLabel').textContent = on ? '처음 한 번: 교사 암호 정하기 (4글자 이상)' : '교사 암호';
  $('pw2Wrap').classList.toggle('hidden', !on);
  $('pw2').required = on;
  $('loginBtn').textContent = on ? '암호 정하고 들어가기' : '들어가기';
  $('pw').autocomplete = on ? 'new-password' : 'current-password';
}
async function checkFirst() {
  try { await api('/login', { password: '' }); } catch (err) { setupMode(err.status === 428); }
}
$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('loginMsg').textContent = '';
  try {
    if (firstSetup) {
      if ($('pw').value.length < 4) { $('loginMsg').textContent = '암호는 4글자 이상'; return; }
      if ($('pw').value !== $('pw2').value) { $('loginMsg').textContent = '두 칸의 암호가 다름'; return; }
      store.set('ttoken', (await api('/set-password', { password: $('pw').value })).token);
      setupMode(false);
    } else store.set('ttoken', (await api('/login', { password: $('pw').value })).token);
    $('pw').value = ''; $('pw2').value = ''; start();
  } catch (err) {
    if (err.status === 428) { setupMode(true); $('loginMsg').textContent = '이 앱은 아직 교사 암호가 없음. 새로 정하기.'; return; }
    $('loginMsg').textContent = err.message;
  }
};

// ── 탭
let tab = 'now', meta = null, timer = null;
const PANES = { now: 'tNow', items: 'tItems', units: 'tUnits', students: 'tStudents', setup: 'tSetup' };
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
$('refresh').onclick = () => render();
$('lessonSel').onchange = () => { store.set('lesson', $('lessonSel').value); render(); };
$('dlgClose').onclick = () => $('dlg').close();
$('classPick').onchange = () => pickClass(Number($('classPick').value));
async function pickClass(c) { cls = c; store.set('tclass', c); await loadMeta(); render(); }

async function start() {
  $('vLogin').classList.add('hidden'); $('vMain').classList.remove('hidden'); $('who').classList.remove('hidden');
  clearInterval(timer);
  timer = setInterval(() => { if ($('auto').checked && (tab === 'now' || tab === 'items') && !$('dlg').open && !document.hidden) render(true); }, 10000);
  await loadMeta();
  if (!meta) tab = 'setup';
  else if (!meta.classes.length) tab = 'students';
  else if (!meta.units.length) tab = 'units';
  render();
}

async function loadMeta() {
  try {
    meta = await api('/units' + (cls ? '?class=' + cls : ''));
    if (cls && !meta.classes.some((c) => c.id === cls)) { cls = 0; store.set('tclass', 0); }
    const sel = $('lessonSel'), keep = store.get('lesson');
    $('classPick').innerHTML = '<option value="">전체 학급</option>' + meta.classes.map((c) => `<option value="${c.id}" ${c.id === cls ? 'selected' : ''}>${cname(c.id)}</option>`).join('');
    sel.innerHTML = shownUnits().map((u) => `<optgroup label="${esc(u.grade)} ${esc(u.title)}">${u.lessons.map((l) =>
      `<option value="${l.id}">${l.no}차시 ${esc(l.title)}${(cls ? l.open_classes.includes(cls) : l.open_classes.length) ? '' : ' (잠금)'}</option>`).join('')}</optgroup>`).join('');
    if (keep && [...sel.options].some((o) => o.value === keep)) sel.value = keep;
    say('');
  } catch (err) { meta = null; say(err.message); }
}

async function render(quiet) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  for (const [k, id] of Object.entries(PANES)) $(id).classList.toggle('hidden', k !== tab);
  $('lessonPick').classList.toggle('hidden', !(tab === 'now' || tab === 'items') || !shownUnits().length);
  try {
    if (tab === 'now') await renderNow();
    else if (tab === 'items') await renderItems();
    else if (tab === 'units') { if (!quiet) await loadMeta(); renderUnits(); }
    else if (tab === 'students') { if (!quiet) await loadMeta(); renderStudents(); }
    else renderSetup();
  } catch (err) { say(err.message); }
}

const needData = (pane) => {
  if (!meta) { $(pane).innerHTML = '<div class="card">먼저 [설정] 탭에서 표 만들기를 실행.</div>'; return true; }
  if (!meta.units.length) { $(pane).innerHTML = '<div class="card">등록된 단원이 없음. [단원·문항 관리] 탭에서 문항 파일 올리기.</div>'; return true; }
  if (!shownUnits().length) { $(pane).innerHTML = `<div class="card">${Math.floor(cls / 100)}학년 단원이 없음. 위쪽 '학급'을 바꾸거나 그 학년 문항 파일 올리기.</div>`; return true; }
  return false;
};

// ── 차시 현황
let lastOverview = null;
const stepHtml = (r, names) => `<span class="step ${r.correct ? 'ok' : 'no'} ${r.is_twin ? 'twin' : ''} ${r.pre ? 'pre' : ''}" title="${esc(r.prompt)} → ${esc(r.answer)}${r.tag ? ' [' + esc(r.tag) + ']' : ''}">${r.pre ? '준' : names[r.level]}${r.correct ? '○' : '×'}</span>`;
const STATUS = { doing: '진행 중', done: '완료', help: '도움 필요' };
const statusText = (p, names) => {
  if (p.status === 'done') return '완료';
  if (p.mode === 'pre') return `준비 문제 푸는 중 (${esc(p.pre_title)})`;
  if (p.status === 'help' && p.note === 'prereq') return `도움 필요 · 선수학습 결손: ${esc(p.pre_title)}`;
  if (p.status === 'help' && p.note === 'concept') return '도움 필요 · 본 차시 개념 (준비 문제는 통과)';
  return `${STATUS[p.status]} · ${names[p.level]}`;
};

async function renderNow() {
  if (needData('tNow')) return;
  if (!cls) return renderAll();
  const d = (lastOverview = await api(`/overview?lesson_id=${$('lessonSel').value}&class=${cls}`));
  const pm = {}, rm = {};
  d.progress.forEach((p) => (pm[p.student_id + ':' + p.type_id] = p));
  d.responses.forEach((r) => (rm[r.student_id + ':' + r.type_id] ||= []).push(r));
  const started = new Set(d.progress.map((p) => p.student_id));
  const helps = d.progress.filter((p) => p.status === 'help');
  const allDone = d.students.filter((s) => d.types.length && d.types.every((t) => pm[s + ':' + t.id]?.status === 'done')).length;
  const first = d.responses.filter((r) => !r.is_twin && !r.pre), twin = d.responses.filter((r) => r.is_twin);
  $('tNow').innerHTML = `
    <div class="summary">
      <div class="stat"><b>${started.size} / ${d.students.length}</b><span>시작한 학생</span></div>
      <div class="stat"><b>${allDone}</b><span>모든 유형 완료</span></div>
      <div class="stat"><b>${new Set(helps.map((h) => h.student_id)).size}</b><span>도움 필요 학생</span></div>
      <div class="stat"><b>${pct(first.filter((r) => r.correct).length, first.length)}%</b><span>첫 시도 정답률</span></div>
      <div class="stat"><b>${pct(twin.filter((r) => r.correct).length, twin.length)}%</b><span>쌍둥이 재도전 정답률</span></div>
    </div>
    <div class="card">
      <div class="legend">
        <span><span class="step ok">중○</span> 정답</span><span><span class="step no">중×</span> 오답</span>
        <span><span class="step no twin">중×</span> 점선 = 쌍둥이 문제</span><span><span class="step ok pre">준○</span> 준비 문제(선수 유형)</span><span>번호를 누르면 풀이 기록</span>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th class="num">번호</th>${d.types.map((t) => `<th>${esc(t.title)}</th>`).join('')}</tr></thead>
        <tbody>${d.students.map((s) => `<tr class="clickable" data-s="${s}"><td class="num"><b>${s % 100}</b></td>${d.types.map((t) => {
          const p = pm[s + ':' + t.id], rs = rm[s + ':' + t.id] || [];
          if (!p) return '<td class="note">–</td>';
          return `<td class="${p.status === 'help' ? 'help-cell' : ''}"><div class="cell-status ${p.status}">${statusText(p, d.level_name)}</div><div class="path">${rs.map((r) => stepHtml(r, d.level_name)).join('')}</div></td>`;
        }).join('')}</tr>`).join('') || `<tr><td colspan="${d.types.length + 1}">등록된 학생이 없음. [학급·학생] 탭에서 학생 수 입력.</td></tr>`}</tbody>
      </table></div>
    </div>`;
  $('tNow').querySelectorAll('tr.clickable').forEach((tr) => (tr.onclick = () => studentLog(Number(tr.dataset.s))));
  say('');
}

// 전체 학급: 고른 차시의 반별 요약. 반을 누르면 그 반 현황으로
async function renderAll() {
  const d = await api('/class-summary?lesson_id=' + $('lessonSel').value);
  $('tNow').innerHTML = `<div class="card"><h2>반별 현황 <span class="note">반을 누르면 그 반의 학생별 풀이 경로를 볼 수 있음</span></h2>
    <div class="table-wrap"><table><thead><tr><th>학급</th><th class="num">차시</th><th class="num">시작한 학생</th><th class="num">모든 유형 완료</th><th class="num">도움 필요</th><th>첫 시도 정답률</th></tr></thead>
    <tbody>${d.classes.map((c) => `<tr class="clickable" data-c="${c.id}"><td><b>${cname(c.id)}</b></td><td class="num">${c.open ? '열림' : '<span class="note">잠금</span>'}</td><td class="num">${c.started} / ${c.size}</td>
      <td class="num">${c.done}</td><td class="num ${c.help ? 'help-cell' : ''}">${c.help}</td><td>${c.n ? `<span class="meter"><i style="width:${pct(c.ok, c.n)}%"></i></span>${pct(c.ok, c.n)}% <span class="note">(${c.ok}/${c.n})</span>` : '<span class="note">–</span>'}</td></tr>`).join('')
      || '<tr><td colspan="6">학급이 없음. [학급·학생] 탭에서 학급 만들기.</td></tr>'}</tbody></table></div></div>`;
  $('tNow').querySelectorAll('[data-c]').forEach((tr) => (tr.onclick = () => pickClass(Number(tr.dataset.c))));
  say('');
}

function studentLog(s) {
  const d = lastOverview;
  const rs = d.responses.filter((r) => r.student_id === s);
  const tname = Object.fromEntries(d.types.map((t) => [t.id, t.title]));
  const pm = Object.fromEntries(d.progress.filter((p) => p.student_id === s).map((p) => [p.type_id, p]));
  $('dlgBody').innerHTML = `<h2 style="margin-top:0">${cname(Math.floor(s / 100))} ${s % 100}번 풀이 기록</h2>
    <div class="row" style="margin-bottom:10px">${d.types.filter((t) => pm[t.id]).map((t) =>
      `<button class="btn small" data-reopen="${t.id}">「${esc(t.title)}」 처음부터 다시 풀게 하기</button>`).join('')}</div>
    <div class="table-wrap"><table><thead><tr><th>유형</th><th class="num">단계</th><th>문제</th><th>학생 답</th><th>정답</th><th class="num">정오</th><th>오개념</th></tr></thead>
    <tbody>${rs.map((r) => `<tr><td>${esc(tname[r.type_id])}</td><td class="num">${r.pre ? '준비 문제' : d.level_name[r.level] + (r.is_twin ? ' 쌍둥이' : '')}</td><td>${esc(r.prompt)}${r.figure ? `<div class="fig-small">${renderFigure(JSON.parse(r.figure))}</div>` : ''}</td>
      <td>${esc(r.answer)}</td><td>${esc(r.correct_answer)}</td><td class="num">${r.correct ? '○' : '×'}</td><td>${esc(r.tag)}</td></tr>`).join('') || '<tr><td colspan="7">기록 없음</td></tr>'}</tbody></table></div>`;
  $('dlgBody').querySelectorAll('[data-reopen]').forEach((b) => (b.onclick = async () => {
    await api('/reopen-type', { student_id: s, type_id: Number(b.dataset.reopen) });
    $('dlg').close(); render();
  }));
  $('dlg').showModal();
}

// ── 문항 분석
async function renderItems() {
  if (needData('tItems')) return;
  const d = await api(`/items?lesson_id=${$('lessonSel').value}&class=${cls || ''}`);
  const rate = (x) => (x.n ? `<span class="meter"><i style="width:${pct(x.ok, x.n)}%"></i></span>${pct(x.ok, x.n)}% <span class="note">(${x.ok}/${x.n})</span>` : '<span class="note">–</span>');
  $('tItems').innerHTML = `
    <div class="card"><h2>많이 나온 오개념 <span class="note">${cls ? cname(cls) : '전체 학급'}</span></h2>
      ${d.tags.length ? `<div class="table-wrap"><table><thead><tr><th>오개념 꼬리표</th><th>유형</th><th class="num">횟수</th><th class="num">학생 수</th></tr></thead>
      <tbody>${d.tags.map((t) => `<tr><td><b>${esc(t.tag)}</b></td><td>${esc(t.type_title)}</td><td class="num">${t.n}</td><td class="num">${t.students}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="note">아직 꼬리표가 붙은 오답이 없음.</p>'}
    </div>
    <div class="card"><h2>문항별 정답률</h2>
      <div class="table-wrap"><table><thead><tr><th>유형</th><th class="num">단계</th><th class="num">형식</th><th>문제</th><th>첫 시도</th><th>쌍둥이 재도전</th></tr></thead>
      <tbody>${d.items.map((i) => `<tr><td>${esc(i.type_title)}</td><td class="num">${i.level}</td><td class="num">${i.kind === 'var' ? '변수형' : '고정형'}</td>
        <td>${esc(i.question)}${i.figure ? `<div class="fig-small">${renderFigure(i.figure)}</div>` : ''}</td><td>${rate(i.first)}</td><td>${rate(i.twin)}</td></tr>`).join('')}</tbody></table></div>
    </div>`;
  say('');
}

// ── 단원·문항 관리
function renderUnits() {
  if (!meta) { $('tUnits').innerHTML = '<div class="card">먼저 [설정] 탭에서 표 만들기를 실행.</div>'; return; }
  $('tUnits').innerHTML = `
    <div class="card"><h2>문항 파일 올리기</h2>
      <p class="note">AI로 만든 문항 파일(.json)을 고르면 형식을 검사한 뒤 등록. 정답은 데이터베이스에만 저장되고 학생 화면으로 나가지 않음.</p>
      <div class="row"><input type="file" id="file" accept=".json,application/json,.txt,text/plain" multiple><button class="btn primary" id="up">파일 올리기</button></div>
      <label style="margin-top:14px">또는 AI가 준 답을 그대로 붙여 넣기 (Ctrl+V)</label>
      <textarea id="paste" rows="4" placeholder="AI 답에서 복사 버튼을 누르거나 전체 선택해 복사한 뒤 여기에 붙여 넣기. 앞뒤 설명이 섞여 있어도 됨."></textarea>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="upPaste">붙여 넣은 내용 올리기</button></div>
      <div id="upMsg" style="margin-top:10px"></div>
    </div>
    <div class="card"><h2>예시 단원</h2>
      <p class="note">초등 수학 3학년 1학기 1. 덧셈과 뺄셈 (8차시, 문항 포함). 형식 참고용이라 2학년 학생에게는 보이지 않음.</p>
      <div class="row"><button class="btn" id="sample">예시 단원 넣기</button><span id="sampleMsg" class="note"></span></div>
    </div>
    <div class="card"><h2>AI 요청문 만들기</h2>
      <p class="note">학교급·교과·단원을 적고 [요청문 복사] → ChatGPT·Gemini 등 AI 대화창에 붙여 넣기 → AI 답의 JSON 을 복사해 위 붙여 넣기 칸에. 수학이 아닌 교과도 됨(보기 고르기·단답 위주).</p>
      <div class="ai-form">
        <label>학교급 <select id="aiLevel"><option value="초">초등학교</option><option value="중" selected>중학교</option><option value="고">고등학교</option></select></label>
        <label>교과 <input id="aiSubject" type="text" value="정보" style="width:110px"></label>
        <label>학년·학기 <select id="aiGrade">${[1, 2, 3, 4, 5, 6].flatMap((g) => [1, 2].map((t) => `<option value="${g}-${t}" ${g === 2 && t === 1 ? 'selected' : ''}>${g}학년 ${t}학기</option>`)).join('')}</select></label>
        <label>단원 번호 <input id="aiNo" type="number" min="1" max="9" value="1" style="width:80px"></label>
        <label style="flex:1">단원 이름 <input id="aiTitle" type="text" placeholder="예: 곱셈"></label>
      </div>
      <label>성취기준 (선택)</label>
      <textarea id="aiStd" rows="2" placeholder="[4수01-04] 곱하는 수가 한 자리 수 또는 두 자리 수인 곱셈의 계산 원리를 이해하고 그 계산을 할 수 있다."></textarea>
      <label>차시와 유형 (한 줄에 한 차시: 차시 이름 - 유형, 유형)</label>
      <textarea id="aiLessons" rows="5" placeholder="(세 자리 수)×(몇십) - 계산하기, 상황 해결하기&#10;(세 자리 수)×(두 자리 수) - 계산하기, 잘못된 계산 고치기"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="aiCopy">요청문 복사</button><span id="aiMsg" class="note"></span></div>
      <textarea id="aiOut" rows="6" class="hidden" readonly style="margin-top:8px;font-size:12px"></textarea>
    </div>
    <div class="card"><h2>등록된 단원 <span class="note">(${cls ? Math.floor(cls / 100) + '학년 ' + shownUnits().length + '개 단원 / ' : ''}전체 ${meta.units.length}개 단원, ${meta.item_count}문항)</span></h2>
      <div class="notice"><b>지금 여는 대상: ${cls ? cname(cls) : '전체 학급'}</b> — 다른 반에 열려면 맨 위 '학급'에서 바꾸기</div>
      ${!meta.classes.length ? '<p class="msg">학급이 없어 차시를 열 수 없음. [학급·학생] 탭에서 먼저 학급 만들기.</p>' : ''}
      ${shownUnits().map((u) => `<div class="unit-box">
        <div class="row" style="justify-content:space-between"><h3>${esc(u.grade)} ${esc(u.subject)} · ${esc(u.title)}</h3>
          <span class="row"><button class="btn small" data-all="${u.id}" data-open="1">모두 열기</button><button class="btn small" data-all="${u.id}" data-open="0">모두 잠금</button>
          <button class="btn small danger" data-del="${u.id}">단원 삭제</button></span></div>
        <div class="note">${u.standards.map(esc).join('<br>')}</div>
        ${u.lessons.map((l) => `<div class="lesson-row"><span><b>${l.no}차시</b> ${esc(l.title)} <span class="note">— ${l.types.map((t) => `${esc(t.title)}(${t.n})`).join(', ')}</span>
          ${l.types.filter((t) => t.prereq_view.length).map((t) => `<div class="note prereq-line">↳ ${esc(t.title)}의 선수 유형: ${t.prereq_view.map((v) =>
            v.ok ? `<b>${esc(v.title)}</b>` : `<span class="miss">${esc(v.unit)} / ${esc(v.type)} (미등록)</span>`).join(', ')}</div>`).join('')}</span>
          <span class="open-box"><label class="switch" style="margin:0"><input type="checkbox" data-lesson="${l.id}" data-u="${u.id}" ${scopeOf(u).length && scopeOf(u).every((c) => l.open_classes.includes(c)) ? 'checked' : ''}> 열림</label><span class="note">${l.open_classes.length ? '열린 반: ' + l.open_classes.map(cshort).join(', ') : '모든 반 잠금'}</span></span></div>`).join('')}
      </div>`).join('') || '<p class="note">아직 없음.</p>'}
    </div>`;
  $('up').onclick = () => upload('file');
  $('upPaste').onclick = () => upload('paste');
  $('sample').onclick = async () => {
    $('sampleMsg').textContent = '넣는 중…';
    try { const r = await api('/load-sample', {}); $('sampleMsg').textContent = `완료 — ${r.lessons}개 차시, ${r.items}문항. 아래에서 차시 열기.`; await loadMeta(); const m = $('sampleMsg').textContent; renderUnits(); $('sampleMsg').textContent = m; }
    catch (e) { $('sampleMsg').textContent = e.status === 409 ? '이미 들어 있음' : e.message; }
  };
  $('aiCopy').onclick = makeAiRequest;
  // 단원 목록을 다시 그려도 적어 둔 요청문 칸이 지워지지 않게
  const AI_F = ['aiLevel', 'aiSubject', 'aiGrade', 'aiNo', 'aiTitle', 'aiStd', 'aiLessons'];
  try { const saved = JSON.parse(store.get('aiForm') || '{}'); AI_F.forEach((k) => { if (saved[k] != null) $(k).value = saved[k]; }); } catch {}
  aiLevelSync();
  AI_F.forEach((k) => ($(k).oninput = $(k).onchange = () => {
    if (k === 'aiLevel' || k === 'aiSubject') aiLevelSync();
    store.set('aiForm', JSON.stringify(Object.fromEntries(AI_F.map((x) => [x, $(x).value]))));
  }));
  $('tUnits').querySelectorAll('[data-lesson]').forEach((c) => (c.onchange = async () => { await api('/lesson-open', { lesson_ids: [Number(c.dataset.lesson)], class_ids: scopeOf(meta.units.find((x) => x.id === c.dataset.u)), open: c.checked }); render(); }));
  $('tUnits').querySelectorAll('[data-all]').forEach((b) => (b.onclick = async () => {
    const u = meta.units.find((x) => x.id === b.dataset.all);
    await api('/lesson-open', { lesson_ids: u.lessons.map((l) => l.id), class_ids: scopeOf(u), open: b.dataset.open === '1' });
    render();
  }));
  $('tUnits').querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('이 단원의 문항과 모든 반의 학생 응답 기록이 지워짐. 계속?')) return;
    await api('/delete-unit', { unit_id: b.dataset.del }); render();
  }));
}

// 학교급·교과에 맞게 학년 목록(초 1~6, 중·고 1~3)과 칸 안 회색 예시를 바꿈
function aiLevelSync() {
  const level = $('aiLevel').value, math = ($('aiSubject').value.trim() || '수학') === '수학';
  const max = level === '초' ? 6 : 3, sel = $('aiGrade'), prev = sel.value;
  const want = cls ? `${Math.floor(cls / 100)}-1` : '1-1';
  sel.innerHTML = Array.from({ length: max }, (_, i) => i + 1).flatMap((g) => [1, 2].map((t) => `<option value="${g}-${t}">${g}학년 ${t}학기</option>`)).join('');
  sel.value = [...sel.options].some((o) => o.value === prev) ? prev : want;
  const EX = {
    초: ['예: 곱셈', '[4수01-04] 곱하는 수가 한 자리 수 또는 두 자리 수인 곱셈의 계산 원리를 이해하고 그 계산을 할 수 있다.',
      '(세 자리 수)×(몇십) - 계산하기, 상황 해결하기\n(세 자리 수)×(두 자리 수) - 계산하기, 잘못된 계산 고치기'],
    중: ['예: 정수와 유리수', '교육과정 성취기준 코드와 문장을 그대로 붙여 넣기',
      '정수와 유리수의 대소 관계 - 수직선에 나타내기, 크기 비교하기\n정수의 덧셈과 뺄셈 - 계산하기, 잘못된 계산 고치기'],
    고: ['예: 다항식의 연산', '교육과정 성취기준 코드와 문장을 그대로 붙여 넣기',
      '다항식의 곱셈 - 전개하기, 곱셈 공식 쓰기\n인수분해 - 인수분해하기, 잘못된 풀이 고치기'],
  };
  const [t, std, ls] = math ? EX[level] : ['예: 단원 이름', '교육과정 성취기준 코드와 문장을 그대로 붙여 넣기', '차시 이름 - 유형, 유형\n차시 이름 - 유형, 유형'];
  $('aiTitle').placeholder = t; $('aiStd').placeholder = std; $('aiLessons').placeholder = ls;
}

// AI 답에서 JSON 부분만 꺼냄: ```json 울타리, 앞뒤 설명, BOM 을 걷어 냄
function pickJson(text) {
  let t = String(text || '').replace(/^\uFEFF/, '').replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('{ 로 시작하는 JSON 이 없음');
  t = t.slice(a, b + 1).replace(/[\u201C\u201D]/g, '"');
  return JSON.parse(t);
}

async function upload(from) {
  const box = $('upMsg');
  const files = from === 'paste'
    ? ($('paste').value.trim() ? [{ name: '붙여 넣은 내용', text: async () => $('paste').value }] : [])
    : [...$('file').files];
  if (!files.length) { box.innerHTML = `<span class="msg">${from === 'paste' ? 'AI 답을 먼저 붙여 넣기' : '파일을 먼저 고르기 (여러 개 한꺼번에 가능)'}</span>`; return; }
  const many = files.length > 1, out = [];
  let okN = 0, itemN = 0;
  const missing = new Set();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    box.innerHTML = `<p class="note">올리는 중 ${i + 1} / ${files.length} — ${esc(f.name)}</p>`;
    let data;
    try { data = pickJson(await f.text()); }
    catch (e) { out.push(`<pre class="err">${esc(f.name)}: JSON 형식이 아님: ${esc(e.message)}\n답이 중간에 끊겼다면 AI에게 "이어서 끝까지" 또는 "2차시까지만 다시"라고 요청.\n아니면 이 오류 문구를 AI에게 그대로 붙여 넣고 고쳐 달라고 요청.</pre>`); continue; }
    const send = async (replace) => {
      try {
        const r = await api('/upload', { data, replace });
        okN++; itemN += r.items; (r.missing || []).forEach((m) => missing.add(m));
        if (!many) out.push(`<p style="color:var(--ok);font-weight:700">등록 완료 — ${r.lessons}개 차시, ${r.items}문항${r.replaced ? ' (기존 단원 교체)' : ''}. 차시는 잠금 상태로 등록됨. 아래에서 열기.</p>`);
        if ((r.warnings || []).length) out.push(`<div class="notice"><b>${esc(f.name)} — 확인할 것 ${r.warnings.length}개</b> (등록은 됨. 문항을 고치려면 이 내용을 AI에게 붙여 넣고 고친 전체 JSON 을 받아 다시 올리기)<ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>`);
      } catch (e) {
        if (e.status === 409) {
          if (!many && confirm('같은 단원(id)이 이미 있음. 교체하면 그 단원의 모든 반 학생 응답 기록과 차시 열림이 지워짐. 교체?')) return send(true);
          out.push(`<p class="note">${esc(f.name)}: 같은 단원이 이미 있어 건너뜀 (교체하려면 이 파일만 따로 올리기)</p>`); return;
        }
        out.push(`<pre class="err">${esc(f.name)}: ${esc(e.message)}\n${(e.data?.details || []).map(esc).join('\n')}\n\nAI에게 이 오류 문구를 그대로 붙여 넣고 고쳐 달라고 요청.</pre>`);
      }
    };
    await send(false);
  }
  const keepPaste = from === 'paste' && !okN ? $('paste').value : '';
  await loadMeta(); renderUnits();
  if (keepPaste) $('paste').value = keepPaste;
  // 마지막에 다시 검사: 뒤에 올린 단원으로 선수 유형이 채워졌는지
  const still = [];
  meta.units.forEach((u) => u.lessons.forEach((l) => l.types.forEach((t) => (t.prereq_view || []).forEach((p) => { if (!p.ok) still.push(`${p.unit} / ${p.type}`); }))));
  if (many) out.unshift(`<p style="color:var(--ok);font-weight:700">등록 완료 — 파일 ${okN} / ${files.length}개, ${itemN}문항. 차시는 잠금 상태로 등록됨. 아래에서 열기.</p>`);
  if (still.length) out.push(`<p class="note">아직 등록되지 않은 선수 유형 ${still.length}개: ${still.map(esc).join(', ')} — 그 단원을 올리면 자동으로 연결됨.</p>`);
  $('upMsg').innerHTML = out.join('');
  $('file').value = '';
  if (from === 'paste' && okN) $('paste').value = '';
}

// AI 요청문: 교사가 적은 단원 정보 + 문항 파일 형식(ai-format.md) + 예시(서버에서 받음)를 한 덩어리로
async function makeAiRequest() {
  const [g, t] = $('aiGrade').value.split('-'), no = Number($('aiNo').value) || 1, title = $('aiTitle').value.trim();
  const level = $('aiLevel').value, subject = $('aiSubject').value.trim() || '수학';
  const LV = { 초: '초등학교', 중: '중학교', 고: '고등학교' }[level], isMath = subject === '수학';
  const SUBJ = { 수학: 'math', 과학: 'sci', 국어: 'kor', 영어: 'eng', 사회: 'soc', 역사: 'hist', 도덕: 'eth', 정보: 'info', 기술가정: 'tech', 실과: 'tech', 음악: 'mus', 미술: 'art', 체육: 'pe' };
  const code = SUBJ[subject] || 's' + [...subject].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100000, 7);
  const lines = $('aiLessons').value.split('\n').map((x) => x.trim()).filter(Boolean);
  if (!title || !lines.length) { $('aiMsg').textContent = '단원 이름과 차시를 적기'; return; }
  $('aiMsg').textContent = '만드는 중…';
  try {
    const [format, ex] = await Promise.all([fetch('/ai-format.md').then((r) => r.text()), api('/ai-example')]);
    const id = level === '초' && isMath ? `math${g}-${t}-u${no}` : `${{ 초: 'e', 중: 'm', 고: 'h' }[level]}-${code}${g}-${t}-u${no}`;
    const order = level === '초' ? `${g}${t}${no}` : `${{ 중: 7, 고: 8 }[level]}${g}${t}${no}`;
    const text = `아래 [문항 파일 형식]과 [예시]를 그대로 따라, 내 단원의 문항 파일(JSON)을 만들어 줘.

[내 단원]
- 학교급·교과·학년·학기: ${LV} ${subject} ${g}학년 ${t}학기
- 단원: ${no}. ${title}
- unit.id: ${id}  (unit.subject 는 "${subject}", unit.grade 는 "${g}학년 ${t}학기", unit.level 은 "${level}", unit.order 는 ${order})
${$('aiStd').value.trim() ? '- 성취기준: ' + $('aiStd').value.trim() + '\n' : ''}
[차시와 유형]
${lines.map((l, i) => `- ${i + 1}차시 ${l}`).join('\n')}

[조건]
1. 유형마다 하·중·상 문항을 각각 1개 이상. 하는 그 유형의 가장 기본 꼴, 상은 조건이 더 붙은 꼴.
2. 숫자만 바꾸면 되는 문항은 변수형(var). where 조건으로 단계 차이를 만들 것(받아올림 유무 등).
3. 글로 묻는 문항은 고정형(fixed). 같은 단계에 서로 다른 문항 3개 이상.
4. mistakes 에는 학생이 자주 보이는 오류. 오류 값이 정답과 같아지지 않게 where 로 막을 것. tag 는 교사가 읽고 바로 지도할 수 있는 말.
5. hint 는 ${LV} ${g}학년 학생 눈높이의 말투. 정답은 쓰지 않음.${isMath ? '' : `
※ ${subject} 교과: 숫자 계산이 아닌 문항은 고정형으로. 보기 고르기(choices)나 짧은 단답(answer 글자)으로 만들고, 단답 정답은 학생이 쓸 만한 다른 표기도 answer 배열에 함께 넣을 것.${subject === '정보' ? `
※ 프로그램이 나오는 문항은 figure 의 blocks(블록)·code(파이썬)·flow(순서도)로 보여 주고, 실행 결과가 숫자이면 변수형(var)으로 만들 것. 코드를 직접 쓰는 단답은 "match": "code" 를 넣을 것.` : ''}`}
6. 교과서·문제집 문항을 그대로 옮기지 말고 새로 만들 것.
7. prereq(선수 유형)는 넣지 말 것.
8. 식에는 형식 문서에 적힌 연산·함수만 사용.
9. 앞뒤 설명 없이 JSON 코드 블록(\`\`\`json) 하나만 출력.

[문항 파일 형식]
${format}

[예시] (초등 수학 3학년 1학기 1단원 중 2차시만 — 형식 참고용, 교과·학년은 내 단원 기준)
${JSON.stringify(ex.example, null, 1)}
`;
    $('aiOut').value = text; $('aiOut').classList.remove('hidden');
    // 클립보드 권한 창 등으로 멈추면 2초 뒤 직접 복사 안내
    const copied = await Promise.race([navigator.clipboard.writeText(text).then(() => true), new Promise((r) => setTimeout(() => r(false), 2000))]).catch(() => false);
    if (copied) $('aiMsg').textContent = `복사됨 (${text.length.toLocaleString()}자). AI 대화창에 붙여 넣기.`;
    else { $('aiOut').focus(); $('aiOut').select(); $('aiMsg').textContent = '아래 글을 전체 선택(Ctrl+A) 후 복사(Ctrl+C).'; }
  } catch (e) { $('aiMsg').textContent = e.message; }
}

// ── 학생
function renderStudents() {
  if (!meta) { $('tStudents').innerHTML = '<div class="card">먼저 [설정] 탭에서 표 만들기를 실행.</div>'; return; }
  $('tStudents').innerHTML = `
    <div class="card"><h2>학급 만들기</h2>
      <p class="note">이름은 저장하지 않음. 학생은 학년·반·번호와 스스로 정한 숫자 4자리로 들어옴.</p>
      <div class="row"><label class="inl"><input type="number" id="mkG" min="1" max="6" value="2">학년</label><label class="inl"><input type="number" id="mkA" min="1" max="30" value="1">반부터</label>
        <label class="inl"><input type="number" id="mkB" min="1" max="30" value="11">반까지</label><label class="inl">한 반 <input type="number" id="mkN" min="1" max="60" value="30">명</label><button class="btn primary" id="mkC">만들기</button></div>
      ${meta.classes.length ? `<h3>반별 학생 수</h3><div class="students">${meta.classes.map((c) => `<div class="stu"><b>${cname(c.id)}</b><span class="row"><input type="number" min="0" max="60" value="${c.size}" data-size="${c.id}" data-old="${c.size}" aria-label="${cname(c.id)} 학생 수">명</span></div>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn" id="saveC">바뀐 학생 수 저장</button><span class="note">끝 번호로 적기 (결번이 있어도 됨). 0명으로 저장하면 그 반 삭제.</span></div>` : ''}
    </div>
    <div class="card"><h2>비밀번호 <span class="note">${cls ? cname(cls) : ''}</span></h2>
      ${cls ? '' : "<p><b>맨 위 '학급'에서 반을 고르면</b> 그 반 학생의 비밀번호를 초기화할 수 있음.</p>"}
      <p class="note">초기화하면 그 학생이 다음에 넣는 숫자 4자리가 새 비밀번호가 됨.</p>
      <div class="students">${meta.students.map((s) => `<div class="stu"><span><b>${s.id % 100}번</b> <span class="note">${s.fails >= 10 ? '잠김' : s.has_pin ? '설정됨' : '미설정'}</span></span>
        ${s.has_pin || s.fails ? `<button class="btn small" data-reset="${s.id}">초기화</button>` : ''}</div>`).join('')}</div>
    </div>
    <div class="card"><h2>응답 기록</h2><button class="btn" id="exp">${cls ? cname(cls) : '전체 학급'} 응답 기록 내려받기 (엑셀용 CSV)</button></div>`;
  const save = async (list) => { try { await api('/set-classes', { list }); await loadMeta(); render(); } catch (e) { say(e.message); } };
  $('mkC').onclick = () => {
    const [g, a, b, n] = ['mkG', 'mkA', 'mkB', 'mkN'].map((k) => Number($(k).value)), have = new Set(meta.classes.map((c) => c.id)), list = [];
    for (let c = a; c <= b; c++) if (!have.has(g * 100 + c)) list.push({ id: g * 100 + c, size: n });
    if (!list.length) return say('새로 만들 반이 없음. 학생 수는 아래 칸에서 바꾸기.');
    save(list);
  };
  if ($('saveC')) $('saveC').onclick = () => {
    const ch = [...document.querySelectorAll('[data-size]')].filter((x) => x.value !== '' && x.value !== x.dataset.old).map((x) => ({ id: Number(x.dataset.size), size: Number(x.value), old: Number(x.dataset.old) }));
    if (!ch.length) return say('바뀐 학생 수가 없음');
    const cut = ch.filter((x) => x.size < x.old);
    if (cut.length && !confirm(cut.map((x) => (x.size ? `${cname(x.id)}: ${x.size + 1}번부터` : `${cname(x.id)}: 반 전체`)).join('\n') + '\n학생과 풀이 기록이 지워짐. 계속?')) return;
    save(ch.map(({ id, size }) => ({ id, size })));
  };
  $('tStudents').querySelectorAll('[data-reset]').forEach((b) => (b.onclick = async () => { await api('/reset-pin', { student_id: Number(b.dataset.reset) }); render(); }));
  $('exp').onclick = async () => {
    const res = await api('/export?class=' + (cls || ''), null, true);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob()); a.download = `응답기록_${cls ? cshort(cls) : '전체'}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}

// ── 설정
function renderSetup() {
  const r = meta?.rules;
  $('tSetup').innerHTML = `
    <div class="card"><h2>데이터베이스 표 만들기</h2>
      <p class="note">처음 한 번 실행. D1 콘솔에 schema.sql 을 붙여 넣은 경우에는 필요 없음. 여러 번 눌러도 기존 자료는 그대로.</p>
      <button class="btn primary" id="mk">표 만들기</button> <span id="mkMsg" class="note">${meta ? '표 준비됨' : '표 없음'}</span>
    </div>
    <div class="card"><h2>분기 규칙</h2>
      <ol style="margin:0;padding-left:20px;line-height:1.9">
        <li>유형마다 ${r ? ['', '하', '중', '상'][r.START_LEVEL] : '중'} 단계에서 시작</li>
        <li>같은 단계에서 처음 시도로 ${r?.UP_STREAK ?? 2}문제 연속 맞힘 → 한 단계 위. 가장 높은 단계에서 채우면 유형 완료</li>
        <li>틀림 → 도움말 표시 후 쌍둥이 문제 1회 (연속 정답은 0부터 다시)</li>
        <li>쌍둥이 맞힘 → 같은 단계에서 계속 (쌍둥이 정답은 연속 정답으로 세지 않음)</li>
        <li>쌍둥이도 틀림 → 한 단계 아래. 가장 낮은 단계였거나 ${r?.MAX_DROPS ?? 2}번 내려가면 멈추고 '도움 필요' 표시</li>
        <li>한 유형에서 ${r?.MAX_ITEMS ?? 12}문항을 넘기면 멈추고 '도움 필요' 표시</li>
        <li>멈출 상황에서 선수 유형이 등록돼 있으면 → 멈추는 대신 준비 문제 ${r?.PRE_ITEMS ?? 3}문항 (유형마다 1회)</li>
        <li>준비 문제 ${r?.PRE_PASS ?? 2}문항 이상 맞힘 → 원래 유형 가장 낮은 단계로 복귀. 다시 막히면 '본 차시 개념' 표시</li>
        <li>준비 문제 ${(r?.PRE_PASS ?? 2) - 1}문항 이하 맞힘 → 멈추고 '선수학습 결손' 표시. 학생은 선수 유형을 이어서 풀 수 있음</li>
      </ol>
      <p class="note">규칙 변경: 저장소의 src/engine.js 맨 위 RULES 와 advance 함수.</p>
    </div>`;
  $('mk').onclick = async () => {
    try { await api('/setup', {}); await loadMeta(); renderSetup(); $('mkMsg').textContent = '완료'; }
    catch (e) { $('mkMsg').textContent = e.message; }
  };
}

if (store.get('ttoken')) start(); else { $('vLogin').classList.remove('hidden'); checkFirst(); }
