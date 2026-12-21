// 서버(Cloudflare Pages Functions). 화면은 정답을 모름 — 채점·분기·기록은 전부 여기서 함.
import { SCHEMA, MIGRATE } from './schema.js';
import { SAMPLE } from './sample.js';
import { RULES, LEVEL_NAME, LEVEL_NUM, startLevel, advance, makeInstance, grade, hintOf, validateUnitFile, sampleWarnings, normalizeUnit } from './engine.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (msg, status = 400) => json({ error: msg }, status);
const now = () => new Date().toISOString();

// ───────── 로그인 토큰 (서명해서 위조 방지) ─────────
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// 교사 암호: Cloudflare 비밀(TEACHER_PASSWORD)이 있으면 그것, 없으면 처음 접속한 교사가 정해 D1 settings 에 저장한 값(솔트$해시)
let stored = { v: null, at: 0 };
async function storedPw(env) {
  if (stored.v !== null && Date.now() - stored.at < 60000) return stored.v;
  let v = '';
  try { v = (await env.DB.prepare("SELECT v FROM settings WHERE k='tpw'").first())?.v || ''; } catch { v = ''; }
  stored = { v, at: Date.now() };
  return v;
}
async function secretOf(env) {
  if (env.TEACHER_PASSWORD) return 'env:' + env.TEACHER_PASSWORD;
  const v = await storedPw(env);
  return v ? 'db:' + v : '';
}
async function sign(env, text) {
  const secret = await secretOf(env);
  if (!secret) throw new Error('교사 암호를 아직 정하지 않음. 교사 화면(주소/teacher)에서 먼저 정하기.');
  const key = await crypto.subtle.importKey('raw', enc.encode('quiz:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
async function makeToken(env, who, hours) {
  const body = `${who}.${Date.now() + hours * 3600 * 1000}`;
  return `${body}.${await sign(env, body)}`;
}
async function readToken(env, req) {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [who, exp, sig] = tok.split('.');
  if (!who || !exp || !sig || Number(exp) < Date.now()) return null;
  if (!(await secretOf(env))) return null;
  if ((await sign(env, `${who}.${exp}`)) !== sig) return null;
  return who; // 't' = 교사, 's12' = 12번 학생
}
const pinHash = async (pin, salt) => hex(await crypto.subtle.digest('SHA-256', enc.encode(`${salt}:${pin}`)));

// ───────── 진입점 ─────────
export async function handle({ request, env, params }) {
  const path = '/' + [].concat(params.path || []).join('/');
  try {
    if (!env.DB) return fail('D1 데이터베이스가 연결되지 않음. Cloudflare 설정 > 바인딩에서 변수 이름 DB 로 연결 후 다시 배포.', 500);
    const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
    const q = new URL(request.url).searchParams;

    if (path === '/login') return await studentLogin(env, body);
    if (path === '/teacher/login') {
      const pw = String(body.password || '');
      if (env.TEACHER_PASSWORD) {
        if (pw !== String(env.TEACHER_PASSWORD)) return fail('암호가 다름', 401);
      } else {
        const v = await storedPw(env);
        if (!v) return json({ error: '교사 암호를 아직 정하지 않음', need_setup: true }, 428);
        const [salt, h] = v.split('$');
        if ((await pinHash(pw, salt)) !== h) return fail('암호가 다름', 401);
      }
      return json({ token: await makeToken(env, 't', 12) });
    }
    // 처음 한 번: 교사 암호 정하기 (Cloudflare 비밀이 없고, 아직 정한 암호도 없을 때만). 표도 함께 만듦
    if (path === '/teacher/set-password') {
      if (env.TEACHER_PASSWORD || (await storedPw(env))) return fail('교사 암호가 이미 정해져 있음', 409);
      const pw = String(body.password || '');
      if (pw.length < 4) return fail('암호는 4글자 이상');
      await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
      for (const m of MIGRATE) { try { await env.DB.prepare(m).run(); } catch { /* 이미 있음 */ } }
      const salt = crypto.randomUUID();
      const v = `${salt}$${await pinHash(pw, salt)}`;
      const r = await env.DB.prepare("INSERT OR IGNORE INTO settings (k, v) VALUES ('tpw', ?)").bind(v).run();
      if (!r.meta.changes) return fail('교사 암호가 이미 정해져 있음', 409);
      stored = { v, at: Date.now() };
      return json({ token: await makeToken(env, 't', 12) });
    }

    const who = await readToken(env, request);
    if (!who) return fail('로그인이 필요함', 401);

    if (path.startsWith('/teacher/')) {
      if (who !== 't') return fail('교사만 사용 가능', 403);
      const f = TEACHER[path.slice(9)];
      return f ? await f(env, body, q) : fail('없는 주소', 404);
    }
    if (!who.startsWith('s')) return fail('학생 로그인이 필요함', 403);
    const sid = Number(who.slice(1));
    if (path === '/lessons') return await studentLessons(env, sid);
    if (path === '/next') return await nextQuestion(env, sid, Number(body.type_id));
    if (path === '/answer') return await submitAnswer(env, sid, body);
    return fail('없는 주소', 404);
  } catch (e) {
    if (/no such table/i.test(e.message)) return fail('데이터베이스 표가 아직 없음. 교사 화면 > 설정 > [표 만들기] 실행.', 500);
    return fail('서버 오류: ' + e.message, 500);
  }
}

// ───────── 학생 ─────────
async function studentLogin(env, { no, pin }) {
  no = Number(no); pin = String(pin || '');
  if (!Number.isInteger(no) || no < 1) return fail('번호를 확인');
  if (!/^\d{4}$/.test(pin)) return fail('비밀번호는 숫자 4자리');
  const s = await env.DB.prepare('SELECT * FROM students WHERE id=?').bind(no).first();
  if (!s) return fail('등록되지 않은 번호. 선생님께 말하기.', 404);
  if (s.fails >= 10) return fail('비밀번호를 여러 번 틀려서 잠김. 선생님께 말하기.', 403);
  let first = false;
  if (!s.pin_hash) {
    // 처음 로그인: 지금 넣은 숫자가 비밀번호가 됨
    const salt = hex(crypto.getRandomValues(new Uint8Array(8)));
    await env.DB.prepare('UPDATE students SET pin_hash=?, salt=?, fails=0 WHERE id=?').bind(await pinHash(pin, salt), salt, no).run();
    first = true;
  } else if ((await pinHash(pin, s.salt)) !== s.pin_hash) {
    await env.DB.prepare('UPDATE students SET fails=fails+1 WHERE id=?').bind(no).run();
    return fail('비밀번호가 다름', 401);
  } else if (s.fails) await env.DB.prepare('UPDATE students SET fails=0 WHERE id=?').bind(no).run();
  return json({ token: await makeToken(env, 's' + no, 8), no, first });
}

// 우리 반 학년 ('1'~'6', 없으면 '' = 전체). 설정 표가 아직 없으면 전체로 봄
async function getGrade(db) {
  try { return (await db.prepare("SELECT v FROM settings WHERE k='grade'").first())?.v || ''; } catch { return ''; }
}
const inGrade = (u, g) => !g || String(u.grade || '').startsWith(g + '학년');

async function studentLessons(env, sid) {
  const db = env.DB;
  const [units, lessons, types, prog] = await Promise.all([
    db.prepare('SELECT * FROM units ORDER BY ord, id').all(),
    db.prepare('SELECT * FROM lessons WHERE open=1 ORDER BY unit_id, no').all(),
    db.prepare('SELECT t.* FROM types t JOIN lessons l ON l.id=t.lesson_id WHERE l.open=1 ORDER BY t.lesson_id, t.ord').all(),
    db.prepare('SELECT type_id, status, count FROM progress WHERE student_id=?').bind(sid).all(),
  ]);
  const pm = Object.fromEntries(prog.results.map((p) => [p.type_id, p]));
  const g = await getGrade(db);
  const out = units.results
    .filter((u) => inGrade(u, g))
    .map((u) => ({
      id: u.id, title: u.title, grade: u.grade, subject: u.subject,
      lessons: lessons.results.filter((l) => l.unit_id === u.id).map((l) => ({
        id: l.id, no: l.no, title: l.title,
        types: types.results.filter((t) => t.lesson_id === l.id).map((t) => ({
          id: t.id, title: t.title,
          // 학생에게는 단계(하·중·상)를 알려 주지 않음. 'help'도 '선생님과 함께'로만 표시
          status: pm[t.id] ? pm[t.id].status : 'new',
        })),
      })),
    }))
    .filter((u) => u.lessons.length);
  // 선수학습 결손으로 안내받은 유형 (잠긴 차시여도 풀 수 있음)
  const prep = (await db.prepare(
    `SELECT DISTINCT t.id, t.title, COALESCE(q.status, 'new') AS status
     FROM progress p JOIN types t ON t.id=p.pre_type LEFT JOIN progress q ON q.student_id=p.student_id AND q.type_id=t.id
     WHERE p.student_id=? AND p.note='prereq'`).bind(sid).all()).results;
  return json({ no: sid, units: out, prep });
}

const parseItem = (row) => ({ ...row, body: JSON.parse(row.body) });
const showQ = (r) => ({
  response_id: r.id, prompt: r.prompt, unit: String(r.correct_answer).includes(' ; ') ? '' : r.unit || '', is_twin: !!r.is_twin, is_pre: !!r.pre,
  choices: r.choices ? JSON.parse(r.choices).map((c) => c.t) : null,
  figure: r.figure ? (typeof r.figure === 'string' ? JSON.parse(r.figure) : r.figure) : null, // 그림 정보 (정답은 들어 있지 않음)
  numeric: !r.choices && /^-?[\d.]+( ; -?[\d.]+)*$/.test(String(r.correct_answer)), // 숫자 자판을 띄울지
  units: String(r.correct_answer).includes(' ; ') ? String(r.unit || '').split(';') : null, // 답 칸이 여러 개일 때 칸마다의 단위
});

// 선수 유형 찾기: {unit, type} → 등록된 유형. type 은 유형의 key 또는 제목
async function resolveRef(db, ref) {
  if (!ref) return null;
  return db.prepare('SELECT t.id, t.title FROM types t JOIN lessons l ON l.id=t.lesson_id WHERE l.unit_id=? AND (t.key=? OR t.title=?) ORDER BY t.id')
    .bind(String(ref.unit), String(ref.type), String(ref.type)).first();
}

// 이 학생이 이 유형에서 가장 자주 보인 오개념에 선수 유형이 달려 있으면 그것을, 없으면 유형에 달린 선수 유형을 고름
async function choosePrereq(db, sid, type, items) {
  const tags = (await db.prepare(`SELECT tag, COUNT(*) AS n FROM responses WHERE student_id=? AND type_id=? AND pre=0 AND correct=0 AND tag<>''
                                  GROUP BY tag ORDER BY n DESC`).bind(sid, type.id).all()).results;
  const refs = [];
  for (const t of tags)
    for (const it of items) for (const m of it.body.mistakes || []) if (m.tag === t.tag && m.prereq) refs.push(m.prereq);
  try { refs.push(...JSON.parse(type.prereq || '[]')); } catch { /* 형식 오류는 무시 */ }
  for (const ref of refs) {
    const hit = await resolveRef(db, ref);
    if (hit && hit.id !== type.id) return hit;
  }
  return null; // 지정이 없거나 그 단원이 아직 등록되지 않음
}

const prepOf = async (db, p) => {
  if (p.note !== 'prereq' || !p.pre_type) return null;
  const t = await db.prepare('SELECT id, title FROM types WHERE id=?').bind(p.pre_type).first();
  return t ? { type_id: t.id, title: t.title } : null;
};

async function nextQuestion(env, sid, typeId) {
  const db = env.DB;
  const type = await db.prepare('SELECT t.*, l.open, l.title AS lesson_title FROM types t JOIN lessons l ON l.id=t.lesson_id WHERE t.id=?').bind(typeId).first();
  if (!type) return fail('없는 유형', 404);
  if (!type.open) {
    // 잠긴 차시라도, 선수학습 결손으로 안내받은 유형은 풀 수 있음
    const allowed = await db.prepare("SELECT 1 AS ok FROM progress WHERE student_id=? AND pre_type=? AND note='prereq'").bind(sid, typeId).first();
    if (!allowed) return fail('아직 열리지 않은 차시', 403);
  }
  const items = (await db.prepare('SELECT * FROM items WHERE type_id=?').bind(typeId).all()).results.map(parseItem);
  if (!items.length) return fail('이 유형에 문항이 없음', 404);
  const levels = [...new Set(items.map((i) => i.level))];

  let p = await db.prepare('SELECT * FROM progress WHERE student_id=? AND type_id=?').bind(sid, typeId).first();
  if (!p) {
    await db.prepare('INSERT INTO progress (student_id,type_id,level) VALUES (?,?,?)').bind(sid, typeId, startLevel(levels)).run();
    p = await db.prepare('SELECT * FROM progress WHERE student_id=? AND type_id=?').bind(sid, typeId).first();
  }
  const head = { type_title: type.title, lesson_title: type.lesson_title, solved: p.count };
  if (p.status !== 'doing') return json({ ...head, finished: p.status, prep: await prepOf(db, p) });

  // 풀다 만 문제가 있으면 그 문제를 다시 보여 줌 (새로고침해도 문제가 바뀌지 않음)
  const pending = await db.prepare('SELECT * FROM responses WHERE student_id=? AND type_id=? AND correct IS NULL ORDER BY id DESC').bind(sid, typeId).first();
  if (pending) return json({ ...head, question: showQ(pending) });

  // 이미 본 문항은 뒤로 미룸
  const seen = new Set((await db.prepare('SELECT DISTINCT item_id FROM responses WHERE student_id=? AND type_id=?').bind(sid, typeId).all()).results.map((r) => r.item_id));
  const pick = (list) => {
    const fresh = list.filter((i) => !seen.has(i.id));
    const pool = fresh.length ? fresh : list;
    return pool[Math.floor(Math.random() * pool.length)];
  };
  let item, isTwin = 0, isPre = 0;
  if (p.mode === 'pre') {
    // 준비 문제: 선수 유형의 기본 단계(중) 문항
    isPre = 1;
    const preItems = (await db.prepare('SELECT * FROM items WHERE type_id=?').bind(p.pre_type).all()).results.map(parseItem);
    const lv = startLevel([...new Set(preItems.map((i) => i.level))]);
    // 기본 단계에 안 본 문항이 없으면 하 → 상 단계의 안 본 문항을 씀 (같은 문제 반복 방지)
    const order = [lv, '하', '중', '상'].filter((x, k, arr) => arr.indexOf(x) === k);
    const freshAt = order.map((x) => preItems.filter((i) => i.level === x && !seen.has(i.id))).find((list) => list.length);
    item = freshAt ? pick(freshAt) : pick(preItems.filter((i) => i.level === lv));
  } else {
    const base = p.twin_of ? items.find((i) => i.id === p.twin_of) : null;
    if (base) {
      isTwin = 1;
      // 쌍둥이: 변수형은 같은 문항에서 숫자만 새로, 고정형은 같은 유형·단계 묶음의 다른 문항
      const others = items.filter((i) => i.level === base.level && i.id !== base.id);
      item = base.kind === 'var' ? base : pick(others.length ? others : [base]);
    } else {
      const pool = items.filter((i) => i.level === p.level);
      item = pick(pool.length ? pool : items);
    }
  }
  // 같은 유형에서 최근에 낸 문제와 글·그림이 똑같으면 숫자를 다시 뽑음 (준비 문제·쌍둥이 중복 방지)
  const recent = new Set((await db.prepare('SELECT prompt, figure FROM responses WHERE student_id=? AND type_id=? ORDER BY id DESC LIMIT 8').bind(sid, typeId).all())
    .results.map((r) => r.prompt + '|' + (r.figure || '')));
  let inst = makeInstance(item);
  for (let k = 0; k < 10 && recent.has(inst.prompt + '|' + (inst.figure ? JSON.stringify(inst.figure) : '')); k++) inst = makeInstance(item);
  // 변수형 쌍둥이: 틀린 문제와 눈에 띄게 다르도록, 여러 번 뽑아 숫자 차이가 가장 큰 것을 고름 (정답도 다르게)
  if (isTwin && item.kind === 'var') {
    const last = await db.prepare('SELECT vars, correct_answer FROM responses WHERE student_id=? AND item_id=? ORDER BY id DESC LIMIT 1').bind(sid, item.id).first();
    const prev = last?.vars ? JSON.parse(last.vars) : null;
    if (prev) {
      const span = (k) => { const r = item.body?.vars?.[k] ?? item.vars?.[k]; return Array.isArray(r) ? Math.max(1, Math.abs(r[1] - r[0])) : 1; };
      const dist = (v) => Object.keys(prev).reduce((a, k) => a + (typeof v[k] === 'number' && typeof prev[k] === 'number' ? Math.abs(v[k] - prev[k]) / span(k) : 0), 0);
      let best = inst, bestD = String(inst.correct_answer) === String(last.correct_answer) ? -1 : dist(inst.vars || {});
      for (let k = 0; k < 15; k++) {
        const c = makeInstance(item);
        const d = String(c.correct_answer) === String(last.correct_answer) ? -1 : dist(c.vars || {});
        if (d > bestD) { best = c; bestD = d; }
      }
      inst = best;
    }
  }
  const ins = await db.prepare(
    `INSERT INTO responses (student_id,type_id,item_id,level,is_twin,pre,vars,figure,prompt,choices,unit,correct_answer,issued_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(sid, typeId, item.id, item.level, isTwin, isPre, inst.vars ? JSON.stringify(inst.vars) : null, inst.figure ? JSON.stringify(inst.figure) : null, inst.prompt,
    inst.choices ? JSON.stringify(inst.choices) : null, inst.unit, inst.correct_answer, now()).run();
  return json({ ...head, question: showQ({ id: ins.meta.last_row_id, prompt: inst.prompt, unit: inst.unit, is_twin: isTwin, pre: isPre, figure: inst.figure,
    correct_answer: inst.correct_answer, choices: inst.choices ? JSON.stringify(inst.choices) : null }) });
}

async function submitAnswer(env, sid, { response_id, answer }) {
  const db = env.DB;
  const r = await db.prepare('SELECT * FROM responses WHERE id=? AND student_id=?').bind(Number(response_id), sid).first();
  if (!r) return fail('없는 문제', 404);
  if (r.correct !== null) return fail('이미 답을 낸 문제', 409);
  if (answer === undefined || String(answer).trim() === '') return fail('답을 입력');
  const row = await db.prepare('SELECT * FROM items WHERE id=?').bind(r.item_id).first();
  if (!row) return fail('문항이 삭제됨', 410);
  const item = parseItem(row);
  const resp = { ...r, vars: r.vars ? JSON.parse(r.vars) : null, choices: r.choices ? JSON.parse(r.choices) : null };
  const g = grade(item, resp, answer);

  const p = await db.prepare('SELECT * FROM progress WHERE student_id=? AND type_id=?').bind(sid, r.type_id).first();
  const mainItems = (await db.prepare('SELECT * FROM items WHERE type_id=?').bind(r.type_id).all()).results.map(parseItem);
  const levels = [...new Set(mainItems.map((x) => x.level))];
  let n, next;

  if (r.pre) {
    // ── 준비 문제(선수 유형) 채점: PRE_ITEMS 문항 중 PRE_PASS 문항 이상 맞히면 원래 유형으로 복귀
    n = { ...p, pre_n: p.pre_n + 1, pre_ok: p.pre_ok + (g.correct ? 1 : 0) };
    next = 'pre';
    if (n.pre_n >= RULES.PRE_ITEMS) {
      n.mode = 'main';
      if (n.pre_ok >= RULES.PRE_PASS) {
        // 선수학습은 되어 있음 → 원래 유형의 가장 낮은 단계부터 한 번 더
        Object.assign(n, { level: Math.min(...levels), streak: 0, drops: 0, count: 0, twin_of: 0, note: 'checked' });
        next = 'back';
      } else {
        // 선수학습 결손 → 멈추고 교사 화면에 표시. 학생은 선수 유형을 이어서 풀 수 있음
        Object.assign(n, { status: 'help', note: 'prereq' });
        next = 'help';
      }
    }
  } else {
    n = advance({ ...p, count: p.count + 1 }, { item_id: r.item_id, is_twin: !!r.is_twin, correct: g.correct }, levels);
    if (n.status === 'help') {
      const type = await db.prepare('SELECT * FROM types WHERE id=?').bind(r.type_id).first();
      const pre = p.pre_used ? null : await choosePrereq(db, sid, type, mainItems);
      if (pre) {
        // 멈추는 대신 준비 문제로 선수학습을 짧게 확인 (유형마다 1회)
        Object.assign(n, { status: 'doing', mode: 'pre', pre_type: pre.id, pre_n: 0, pre_ok: 0, pre_used: 1, twin_of: 0 });
      } else if (p.note === 'checked') n.note = 'concept'; // 준비 문제는 통과했는데 다시 막힘 → 본 차시 개념 지도 필요
    }
    next = n.mode === 'pre' ? 'pre' : n.status !== 'doing' ? n.status : n.twin_of ? 'twin' : !g.correct ? 'easier' : n.level > p.level ? 'up' : 'again';
  }

  await db.batch([
    db.prepare('UPDATE responses SET answer=?, correct=?, tag=?, answered_at=? WHERE id=?').bind(g.answerText, g.correct ? 1 : 0, g.tag, now(), r.id),
    db.prepare(`UPDATE progress SET level=?, status=?, drops=?, count=?, twin_of=?, streak=?, mode=?, pre_type=?, pre_n=?, pre_ok=?, pre_used=?, note=?
                WHERE student_id=? AND type_id=?`)
      .bind(n.level, n.status, n.drops, n.count, n.twin_of, n.streak || 0, n.mode || 'main', n.pre_type || 0, n.pre_n || 0, n.pre_ok || 0, n.pre_used || 0, n.note || '', sid, r.type_id),
  ]);
  // 화면에 돌려주는 것: 맞았는지, 도움말, 다음에 무엇이 나오는지. 정답 자체는 보내지 않음.
  return json({ correct: g.correct, hint: g.correct ? '' : hintOf(item, resp), next, was_pre: !!r.pre, prep: await prepOf(db, n) });
}

// 예시 단원에서 선수 유형 연결을 뺀 것 (다른 학년 단원이 없는 저장소에서도 '미등록'이 안 뜨게)
const noPrereq = (d) => ({
  ...d,
  lessons: d.lessons.map((l) => ({ ...l, types: l.types.map(({ prereq, ...t }) => ({
    ...t, items: t.items.map((it) => ({ ...it, mistakes: (it.mistakes || []).map(({ prereq: _p, ...m }) => m) })) })) })),
});

// ───────── 교사 ─────────
const TEACHER = {
  // 데이터베이스 표 만들기 (여러 번 눌러도 안전)
  async setup(env) {
    await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
    for (const m of MIGRATE) { try { await env.DB.prepare(m).run(); } catch { /* 이미 있음 */ } }
    return json({ ok: true });
  },

  async units(env) {
    const db = env.DB;
    const [u, l, t, i, s] = await Promise.all([
      db.prepare('SELECT * FROM units ORDER BY ord, id').all(),
      db.prepare('SELECT * FROM lessons ORDER BY unit_id, no').all(),
      db.prepare('SELECT t.*, (SELECT COUNT(*) FROM items i WHERE i.type_id=t.id) AS n FROM types t ORDER BY lesson_id, ord').all(),
      db.prepare('SELECT COUNT(*) AS n FROM items').first(),
      db.prepare('SELECT id, pin_hash IS NOT NULL AS has_pin, fails FROM students ORDER BY id').all(),
    ]);
    const find = (ref) => t.results.find((z) => (z.key === ref.type || z.title === ref.type) && l.results.find((y) => y.id === z.lesson_id)?.unit_id === ref.unit);
    for (const z of t.results) {
      let refs = [];
      try { refs = JSON.parse(z.prereq || '[]'); } catch { /* 무시 */ }
      z.prereq_view = refs.map((ref) => ({ ...ref, title: find(ref)?.title || '', ok: !!find(ref) }));
    }
    return json({
      units: u.results.map((x) => ({
        ...x, standards: JSON.parse(x.standards || '[]'),
        lessons: l.results.filter((y) => y.unit_id === x.id).map((y) => ({ ...y, types: t.results.filter((z) => z.lesson_id === y.id) })),
      })),
      item_count: i.n, students: s.results, rules: RULES, class_grade: await getGrade(db),
    });
  },

  // 문항 파일(JSON) 올리기. 같은 unit.id 가 있으면 그 단원을 통째로 바꿈(그 단원의 응답 기록도 지워짐).
  async upload(env, body) {
    const data = body.data;
    normalizeUnit(data);
    const { errs, count } = validateUnitFile(data);
    if (errs.length) return json({ error: '문항 파일 형식 오류', details: errs.slice(0, 30) }, 400);
    const db = env.DB, u = data.unit;
    const existed = await db.prepare('SELECT id FROM units WHERE id=?').bind(u.id).first();
    if (existed && !body.replace) return json({ error: 'exists', message: `"${u.id}" 단원이 이미 있음` }, 409);
    if (existed) await deleteUnit(db, u.id);
    await db.prepare('INSERT INTO units (id,subject,grade,title,standards,ord) VALUES (?,?,?,?,?,?)')
      .bind(u.id, u.subject || '', u.grade || '', u.title, JSON.stringify(u.standards || []), Number(u.order) || 0).run();
    for (const [li, L] of data.lessons.entries()) {
      const lr = await db.prepare('INSERT INTO lessons (unit_id,no,title,open) VALUES (?,?,?,0)').bind(u.id, Number(L.no) || li + 1, L.title).run();
      for (const [ti, T] of L.types.entries()) {
        const tr = await db.prepare('INSERT INTO types (lesson_id,ord,title,key,prereq) VALUES (?,?,?,?,?)')
          .bind(lr.meta.last_row_id, ti + 1, T.title, T.key || null, JSON.stringify(T.prereq || [])).run();
        const stmts = T.items.map((it) => {
          const { level, kind, ...rest } = it;
          return db.prepare('INSERT INTO items (type_id,level,kind,body) VALUES (?,?,?,?)').bind(tr.meta.last_row_id, LEVEL_NUM[level], kind, JSON.stringify(rest));
        });
        for (let k = 0; k < stmts.length; k += 50) await db.batch(stmts.slice(k, k + 50));
      }
    }
    // 선수 유형으로 적었지만 아직 등록되지 않은 것 (오류는 아님: 그 단원을 올리면 자동으로 연결됨)
    const missing = new Set();
    for (const L of data.lessons) for (const T of L.types) {
      const refs = [...(T.prereq || []), ...T.items.flatMap((it) => (it.mistakes || []).map((m) => m.prereq).filter(Boolean))];
      for (const ref of refs) if (!(await resolveRef(db, ref))) missing.add(`${ref.unit} / ${ref.type}`);
    }
    let warnings = [];
    try { warnings = sampleWarnings(data).slice(0, 12); } catch { /* 확인 실패는 무시 */ }
    return json({ ok: true, unit: u.id, lessons: data.lessons.length, items: count, replaced: !!existed, missing: [...missing], warnings });
  },

  // 우리 반 학년 정하기: 학생 화면에는 이 학년 단원의 열린 차시만 보임 (선수 유형 준비 문제는 학년과 상관없이 나감)
  async 'set-grade'(env, { grade }) {
    const g = String(grade ?? '');
    if (!/^[1-6]?$/.test(g)) return fail('학년은 1~6 또는 전체');
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)').run();
    await env.DB.prepare("INSERT OR REPLACE INTO settings (k, v) VALUES ('grade', ?)").bind(g).run();
    return json({ ok: true, grade: g });
  },

  // 예시 단원 넣기 (3학년 1학기 1. 덧셈과 뺄셈). 이미 있으면 그대로 둠
  async 'load-sample'(env) {
    return TEACHER.upload(env, { data: noPrereq(SAMPLE), replace: false });
  },

  // AI 요청문에 붙일 예시: 예시 단원에서 변수형 차시 1개 + 고정형 차시 1개 (선수 유형은 뺌)
  async 'ai-example'() {
    const s = noPrereq(SAMPLE);
    return json({ example: { unit: s.unit, lessons: [s.lessons[1], s.lessons[3]].map((l, i) => ({ ...l, no: i + 1 })) } });
  },

  async 'delete-unit'(env, { unit_id }) {
    await deleteUnit(env.DB, String(unit_id));
    return json({ ok: true });
  },

  // 차시 열기/잠금
  async 'lesson-open'(env, { lesson_id, open }) {
    await env.DB.prepare('UPDATE lessons SET open=? WHERE id=?').bind(open ? 1 : 0, Number(lesson_id)).run();
    return json({ ok: true });
  },

  // 학생 수 맞추기 (1번~count번). 줄이면 뒤 번호 학생과 그 기록이 지워짐.
  async roster(env, { count }) {
    count = Number(count);
    if (!Number.isInteger(count) || count < 0 || count > 200) return fail('학생 수는 0~200');
    const db = env.DB;
    const stmts = [];
    for (let n = 1; n <= count; n++) stmts.push(db.prepare('INSERT OR IGNORE INTO students (id) VALUES (?)').bind(n));
    stmts.push(db.prepare('DELETE FROM responses WHERE student_id>?').bind(count));
    stmts.push(db.prepare('DELETE FROM progress WHERE student_id>?').bind(count));
    stmts.push(db.prepare('DELETE FROM students WHERE id>?').bind(count));
    for (let k = 0; k < stmts.length; k += 50) await db.batch(stmts.slice(k, k + 50));
    return json({ ok: true });
  },

  // 비밀번호 초기화: 다음 로그인 때 넣는 숫자가 새 비밀번호가 됨
  async 'reset-pin'(env, { student_id }) {
    await env.DB.prepare('UPDATE students SET pin_hash=NULL, salt=NULL, fails=0 WHERE id=?').bind(Number(student_id)).run();
    return json({ ok: true });
  },

  // 한 학생의 한 유형을 처음부터 다시 풀게 함 (기록은 남김)
  async 'reopen-type'(env, { student_id, type_id }) {
    const db = env.DB;
    await db.batch([
      db.prepare('DELETE FROM responses WHERE student_id=? AND type_id=? AND correct IS NULL').bind(Number(student_id), Number(type_id)),
      db.prepare('DELETE FROM progress WHERE student_id=? AND type_id=?').bind(Number(student_id), Number(type_id)),
    ]);
    return json({ ok: true });
  },

  // 차시 현황: 학생 × 유형 풀이 경로
  async overview(env, _b, q) {
    const db = env.DB, lid = Number(q.get('lesson_id'));
    const [types, students, prog, resp] = await Promise.all([
      db.prepare('SELECT * FROM types WHERE lesson_id=? ORDER BY ord').bind(lid).all(),
      db.prepare('SELECT id FROM students ORDER BY id').all(),
      db.prepare('SELECT p.* FROM progress p JOIN types t ON t.id=p.type_id WHERE t.lesson_id=?').bind(lid).all(),
      db.prepare(`SELECT r.id, r.student_id, r.type_id, r.level, r.is_twin, r.pre, r.correct, r.tag, r.prompt, r.figure, r.answer, r.correct_answer, r.answered_at
                  FROM responses r JOIN types t ON t.id=r.type_id WHERE t.lesson_id=? AND r.correct IS NOT NULL ORDER BY r.id`).bind(lid).all(),
    ]);
    const names = Object.fromEntries((await db.prepare('SELECT id, title FROM types').all()).results.map((t) => [t.id, t.title]));
    for (const p of prog.results) p.pre_title = p.pre_type ? names[p.pre_type] || '' : '';
    return json({ types: types.results, students: students.results.map((s) => s.id), progress: prog.results, responses: resp.results, level_name: LEVEL_NAME });
  },

  // 문항별 정답률, 쌍둥이 재도전 결과, 오개념 꼬리표 집계
  async items(env, _b, q) {
    const db = env.DB, lid = Number(q.get('lesson_id'));
    const [items, stats, tags] = await Promise.all([
      db.prepare(`SELECT i.id, i.level, i.kind, i.body, t.title AS type_title, t.ord FROM items i JOIN types t ON t.id=i.type_id
                  WHERE t.lesson_id=? ORDER BY t.ord, i.level, i.id`).bind(lid).all(),
      db.prepare(`SELECT r.item_id, r.is_twin, COUNT(*) AS n, SUM(r.correct) AS ok FROM responses r JOIN types t ON t.id=r.type_id
                  WHERE t.lesson_id=? AND r.correct IS NOT NULL AND r.pre=0 GROUP BY r.item_id, r.is_twin`).bind(lid).all(),
      db.prepare(`SELECT r.tag, t.title AS type_title, COUNT(*) AS n, COUNT(DISTINCT r.student_id) AS students FROM responses r JOIN types t ON t.id=r.type_id
                  WHERE t.lesson_id=? AND r.correct=0 AND r.pre=0 AND r.tag<>'' GROUP BY r.tag, t.title ORDER BY n DESC`).bind(lid).all(),
    ]);
    const sm = {};
    for (const s of stats.results) (sm[s.item_id] ||= {})[s.is_twin ? 'twin' : 'first'] = { n: s.n, ok: s.ok };
    return json({
      items: items.results.map((i) => ({
        id: i.id, level: LEVEL_NAME[i.level], kind: i.kind, type_title: i.type_title,
        question: JSON.parse(i.body).question, first: sm[i.id]?.first || { n: 0, ok: 0 }, twin: sm[i.id]?.twin || { n: 0, ok: 0 },
      })),
      tags: tags.results,
    });
  },

  // 응답 기록 전체 내려받기 (엑셀에서 열리는 CSV)
  async export(env) {
    const rows = (await env.DB.prepare(
      `SELECT r.student_id, u.title AS unit, l.no, l.title AS lesson, t.title AS type, r.level, r.is_twin, r.pre, r.prompt,
              r.correct_answer, r.answer, r.correct, r.tag, r.answered_at
       FROM responses r JOIN types t ON t.id=r.type_id JOIN lessons l ON l.id=t.lesson_id JOIN units u ON u.id=l.unit_id
       WHERE r.correct IS NOT NULL ORDER BY r.id`
    ).all()).results;
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const kst = (iso) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ') : '');
    const lines = [['번호', '단원', '차시', '차시명', '유형', '단계', '구분', '문제', '정답', '학생 답', '정오', '오개념', '시각'].map(cell).join(',')];
    for (const r of rows) lines.push([r.student_id, r.unit, r.no, r.lesson, r.type, r.pre ? '준비' : LEVEL_NAME[r.level], r.pre ? '준비 문제' : r.is_twin ? '쌍둥이' : '', r.prompt,
      r.correct_answer, r.answer, r.correct ? 'O' : 'X', r.tag, kst(r.answered_at)].map(cell).join(','));
    return new Response('﻿' + lines.join('\r\n'), {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="responses.csv"' },
    });
  },
};

async function deleteUnit(db, id) {
  const sub = `(SELECT t.id FROM types t JOIN lessons l ON l.id=t.lesson_id WHERE l.unit_id=?)`;
  await db.batch([
    db.prepare(`DELETE FROM responses WHERE type_id IN ${sub}`).bind(id),
    db.prepare(`DELETE FROM progress WHERE type_id IN ${sub}`).bind(id),
    db.prepare(`DELETE FROM items WHERE type_id IN ${sub}`).bind(id),
    db.prepare('DELETE FROM types WHERE lesson_id IN (SELECT id FROM lessons WHERE unit_id=?)').bind(id),
    db.prepare('DELETE FROM lessons WHERE unit_id=?').bind(id),
    db.prepare('DELETE FROM units WHERE id=?').bind(id),
  ]);
}
