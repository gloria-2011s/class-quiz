// 학생 화면. 문제를 받아 보여 주고 답을 서버로 보냄. 정답은 이 파일 어디에도 없음.
const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return store.mem[k] || null; } },
  set: (k, v) => { store.mem[k] = v; try { sessionStorage.setItem(k, v); } catch {} },
  del: (k) => { delete store.mem[k]; try { sessionStorage.removeItem(k); } catch {} },
  mem: {},
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, body) {
  const res = await fetch('/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (store.get('token') || '') },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: '서버 응답을 읽을 수 없음' }));
  if (res.status === 401 && path !== '/login') { logout(); throw new Error('다시 로그인'); }
  if (!res.ok) throw new Error(data.error || '오류');
  return data;
}

function show(view) {
  for (const v of ['vLogin', 'vList', 'vQuiz']) $(v).classList.toggle('hidden', v !== view);
  const inside = view !== 'vLogin';
  $('who').classList.toggle('hidden', !inside);
  if (inside) $('whoNo').textContent = store.get('who') || '';
}
function logout() { store.del('token'); store.del('who'); show('vLogin'); $('pin').value = ''; $('no').value = ''; loadClasses(); }
$('logout').onclick = logout;

// ── 로그인
let classes = [];
async function loadClasses() {
  try { classes = (await api('/classes')).classes; } catch { classes = []; }
  if (!classes.length) { $('loginMsg').textContent = '아직 학급이 없습니다. 선생님께 말하세요.'; return; }
  const keep = $('grade').value;
  $('grade').innerHTML = [...new Set(classes.map((c) => Math.floor(c / 100)))].map((g) => `<option value="${g}">${g}학년</option>`).join('');
  if (keep) $('grade').value = keep;
  fillCls();
}
function fillCls() {
  const g = Number($('grade').value);
  $('cls').innerHTML = '<option value="">고르기</option>' + classes.filter((c) => Math.floor(c / 100) === g).map((c) => `<option value="${c}">${c % 100}반</option>`).join('');
}
$('grade').onchange = fillCls;
$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('loginMsg').textContent = '';
  try {
    const r = await api('/login', { class_id: Number($('cls').value), no: $('no').value.trim(), pin: $('pin').value.trim() });
    store.set('token', r.token); store.set('who', `${Math.floor(r.class_id / 100)}학년 ${r.class_id % 100}반 ${r.no}번`);
    loadList();
  } catch (err) { $('loginMsg').textContent = err.message; }
};

// 화면 그림 (public/img). 파일이 없으면 자리째 사라짐
const art = (name, cls = '') => `<img class="art ${cls}" src="/img/${name}.png" alt="" onerror="this.remove()">`;

// ── 차시·유형 목록
const CHIP = { new: ['', '시작'], doing: ['doing', '푸는 중'], done: ['done', '완료'], help: ['help', '선생님과 함께'] };
async function loadList() {
  show('vList');
  const box = $('vList');
  box.innerHTML = '<p class="note">불러오는 중…</p>';
  try {
    const d = await api('/lessons');
    if (!d.units.length && !(d.prep || []).length) { box.innerHTML = `<div class="card empty">${art('waiting', 'mid')}<p>아직 열린 차시가 없습니다.<br>선생님 안내를 기다려 주세요.</p></div>`; return; }
    const prep = (d.prep || []).length ? `<div class="card lesson"><h3>준비 학습</h3>
      <p class="note" style="margin:0 0 4px">먼저 풀어 두면 도움이 되는 문제예요.</p>
      ${d.prep.map((t) => `<button class="type-btn" data-type="${t.id}"><span>${esc(t.title)}</span><span class="chip ${CHIP[t.status][0]}">${CHIP[t.status][1]}</span></button>`).join('')}</div>` : '';
    if (!d.units.length && prep) { box.innerHTML = prep; bind(); return; }
    box.innerHTML = prep + d.units.map((u) => `
      <div class="unit-title">${esc(u.grade)} ${esc(u.subject)} · ${esc(u.title)}</div>
      ${u.lessons.map((l) => `
        <div class="card lesson">
          <h3><small>${l.no}차시</small>${esc(l.title)}</h3>
          ${l.types.map((t) => `
            <button class="type-btn" data-type="${t.id}">
              <span>${esc(t.title)}</span><span class="chip ${CHIP[t.status][0]}">${CHIP[t.status][1]}</span>
            </button>`).join('')}
        </div>`).join('')}`).join('');
    bind();
  } catch (err) { box.innerHTML = `<div class="card msg">${esc(err.message)}</div>`; }
}

const bind = () => $('vList').querySelectorAll('.type-btn').forEach((b) => (b.onclick = () => openType(Number(b.dataset.type))));

// ── 문제 풀이
let cur = { typeId: 0, q: null, picked: null };
$('back').onclick = loadList;

async function openType(typeId) {
  cur = { typeId, q: null, picked: null };
  show('vQuiz');
  $('qCard').innerHTML = '<p class="note">문제를 가져오는 중…</p>';
  try {
    const d = await api('/next', { type_id: typeId });
    $('qInfo').textContent = `${d.lesson_title} · ${d.type_title}`;
    if (d.finished) return renderFinish(d.finished, d.prep);
    cur.q = d.question;
    renderQuestion();
  } catch (err) { $('qCard').innerHTML = `<div class="msg">${esc(err.message)}</div>`; }
}

function renderQuestion() {
  const q = cur.q;
  cur.picked = null;
  $('qCard').innerHTML = `
    ${q.is_pre ? '<div class="twin-badge pre">준비 문제</div>' : q.is_twin ? '<div class="twin-badge">비슷한 문제로 다시 도전</div>' : ''}
    <div class="prompt">${esc(q.prompt)}</div>
    ${q.figure ? renderFigure(q.figure) : ''}
    <form id="ansForm">
      ${q.choices
        ? `<div class="choices" role="radiogroup">${q.choices.map((c, i) => `<button type="button" class="choice" role="radio" aria-checked="false" data-i="${i + 1}">${esc(c)}</button>`).join('')}</div>`
        : q.units
        ? `<div class="answer-row multi">${q.units.map((u, i) => `<input class="ans-part" type="text" inputmode="decimal" autocomplete="off" aria-label="답 ${i + 1}">${u ? `<span class="unit">${esc(u)}</span>` : ''}`).join('')}</div>`
        : `<div class="answer-row"><input id="ans" type="text" inputmode="${q.numeric ? 'decimal' : 'text'}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="답">${q.unit ? `<span class="unit">${esc(q.unit)}</span>` : ''}</div>`}
      <button class="btn primary submit" type="submit">답 내기</button>
      <div class="msg" id="ansMsg" role="alert"></div>
    </form>
    <div id="fb" aria-live="polite"></div>`;
  if (q.choices) {
    document.querySelectorAll('.choice').forEach((b) => (b.onclick = () => {
      cur.picked = b.dataset.i;
      document.querySelectorAll('.choice').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    }));
  } else (document.querySelector('.ans-part') || $('ans')).focus();
  $('ansForm').onsubmit = submit;
}

async function submit(e) {
  e.preventDefault();
  const parts = [...document.querySelectorAll('.ans-part')].map((x) => x.value.trim());
  const answer = cur.q.choices ? cur.picked : cur.q.units ? (parts.every(Boolean) ? parts.join(';') : '') : $('ans').value;
  if (!answer || !String(answer).trim()) { $('ansMsg').textContent = cur.q.choices ? '보기를 하나 고르기' : '답을 쓰기'; return; }
  const btn = e.target.querySelector('.submit');
  btn.disabled = true;
  try {
    const r = await api('/answer', { response_id: cur.q.response_id, answer });
    document.querySelectorAll('.choice, #ans, .ans-part').forEach((x) => (x.disabled = true));
    btn.classList.add('hidden');
    $('ansMsg').textContent = '';
    const NEXT = {
      up: '다음 문제', again: '한 문제 더', twin: '비슷한 문제 풀기', easier: '조금 쉬운 문제부터 다시',
      done: '마치기', help: '확인', pre: '준비 문제 풀기', back: '원래 문제로 돌아가기',
    };
    $('fb').innerHTML = `
      <div class="fb ${r.correct ? 'ok' : 'no'}">
        ${art(r.correct ? 'correct' : 'retry', 'fb-art')}
        <strong>${r.correct ? '맞았어요' : '아쉬워요, 다시 생각해 봐요'}</strong>
        ${r.hint ? `<div class="hint">${esc(r.hint)}</div>` : ''}
      </div>
      ${r.next === 'pre' && !r.was_pre ? `<div class="notice pre">${art('prep', 'small')}<span>먼저 준비 문제 3개를 풀어 볼게요.</span></div>` : ''}
      ${r.next === 'back' ? `<div class="notice ok">${art('correct', 'small')}<span>준비 문제를 잘 풀었어요. 원래 문제로 돌아가요.</span></div>` : ''}
      <button class="btn primary submit" id="nextBtn">${NEXT[r.next]}</button>`;
    $('nextBtn').onclick = () => (r.next === 'done' || r.next === 'help' ? renderFinish(r.next, r.prep) : openType(cur.typeId));
    $('nextBtn').focus();
  } catch (err) { $('ansMsg').textContent = err.message; btn.disabled = false; }
}

function renderFinish(status, prep) {
  $('qCard').innerHTML = status === 'done'
    ? `<div class="finish">${art('done', 'mid')}<div class="big">이 유형을 모두 풀었어요</div><p>다른 유형도 풀어 보세요.</p><button class="btn primary" id="toList">목록으로</button></div>`
    : `<div class="finish">${art('help', 'mid')}<div class="big">여기까지 풀었어요</div><p>이 유형은 선생님과 함께 다시 살펴봐요. 손을 들어 선생님께 알려 주세요.</p>
       ${prep ? `<p>기다리는 동안 준비 문제를 더 풀어 볼 수 있어요.</p><button class="btn primary" id="toPrep">준비 문제 더 풀기</button> ` : ''}
       <button class="btn ${prep ? '' : 'primary'}" id="toList">목록으로</button></div>`;
  $('toList').onclick = loadList;
  if (prep && $('toPrep')) $('toPrep').onclick = () => openType(prep.type_id);
}

// 시작
if (store.get('token')) loadList(); else { show('vLogin'); loadClasses(); }
