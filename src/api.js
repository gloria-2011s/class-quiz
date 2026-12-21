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

    if (path === '/classes') return await classList(env);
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
// 학급 번호: 학년*100+반 (2학년 9반 = 209). 학생 번호: 학급*100+번호 (20905)
const classOf = (sid) => Math.floor(sid / 100);
const classRange = (c) => (c ? [c * 100, c * 100 + 99] : [0, 99999999]);
const validClass = (c) => Number.isInteger(c) && c >= 101 && c <= 699 && c % 100 >= 1;

// 로그인 화면의 학급 고르기 목록 (학급 이름만. 로그인 전이라 다른 정보는 주지 않음)
async function classList(env) {
  try { return json({ classes: (await env.DB.prepare('SELECT id FROM classes ORDER BY id').all()).results.map((c) => c.id) }); }
  catch { return json({ classes: [] }); }
}

async function studentLogin(env, { class_id, no, pin }) {
  const cid = Number(class_id), num = Number(no);
  pin = String(pin || '');
  if (!validClass(cid)) return fail('반을 고르기');
  if (!Number.isInteger(num) || num < 1 || num > 99) return fail('번호를 확인');
  no = cid * 100 + num;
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
  return json({ token: await makeToken(env, 's' + no, 8), class_id: cid, no: num, first });
}

const inGrade = (u, g) => !g || String(u.grade || '').startsWith(g + '학년');

async function studentLessons(env, sid) {
  const db = env.DB, cid = classOf(sid);
  const [units, lessons, types, prog] = await Promise.all([
    db.prepare('SELECT * FROM units ORDER BY ord, id').all(),
    db.prepare('SELECT l.* FROM lesson_open o JOIN lessons l ON l.id=o.lesson_id WHERE o.class_id=? ORDER BY l.unit_id, l.no').bind(cid).all(),
    db.prepare('SELECT t.* FROM lesson_open o JOIN types t ON t.lesson_id=o.lesson_id WHERE o.class_id=? ORDER BY t.lesson_id, t.ord').bind(cid).all(),
    db.prepare('SELECT type_id, status, count FROM progress WHERE student_id=?').bind(sid).all(),
  ]);
  const pm = Object.fromEntries(prog.results.map((p) => [p.type_id, p]));
  const g = String(Math.floor(cid / 100)); // 학생의 학년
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
  const type = await db.prepare('SELECT t.*, l.title AS lesson_title, (SELECT 1 FROM lesson_open o WHERE o.lesson_id=l.id AND o.class_id=?) AS open FROM types t JOIN lessons l ON l.id=t.lesson_id WHERE t.id=?').bind(classOf(sid), typeId).first();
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
    const order = [lv, 1, 2, 3].filter((x, k, arr) => arr.indexOf(x) === k);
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

  async units(env, _b, q) {
    const db = env.DB, [lo, hi] = classRange(Number(q.get('class')) || 0);
    const [c, o, u, l, t, i, s] = await Promise.all([
      db.prepare('SELECT id, size FROM classes ORDER BY id').all(),
      db.prepare('SELECT * FROM lesson_open ORDER BY class_id').all(),
      db.prepare('SELECT * FROM units ORDER BY ord, id').all(),
      db.prepare('SELECT * FROM lessons ORDER BY unit_id, no').all(),
      db.prepare('SELECT t.*, (SELECT COUNT(*) FROM items i WHERE i.type_id=t.id) AS n FROM types t ORDER BY lesson_id, ord').all(),
      db.prepare('SELECT COUNT(*) AS n FROM items').first(),
      db.prepare('SELECT id, pin_hash IS NOT NULL AS has_pin, fails FROM students WHERE id BETWEEN ? AND ? ORDER BY id').bind(lo, hi).all(),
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
        lessons: l.results.filter((y) => y.unit_id === x.id).map((y) => ({ ...y, open_classes: o.results.filter((z) => z.lesson_id === y.id).map((z) => z.class_id), types: t.results.filter((z) => z.lesson_id === y.id) })),
      })),
      item_count: i.n, students: q.get('class') ? s.results : [], classes: c.results, rules: RULES,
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
    // 한 번에 묶어 넣기 (문항 수가 많아도 DB 요청 수가 늘지 않게 JSON 하나로 보냄)
    await db.prepare(`INSERT INTO lessons (unit_id,no,title,open) SELECT ?, value->>'no', value->>'title', 0 FROM json_each(?) ORDER BY key`)
      .bind(u.id, JSON.stringify(data.lessons.map((L, li) => ({ no: Number(L.no) || li + 1, title: L.title })))).run();
    const lids = (await db.prepare('SELECT id FROM lessons WHERE unit_id=? ORDER BY id').bind(u.id).all()).results.map((r) => r.id);
    const flat = data.lessons.flatMap((L, li) => L.types.map((T, ti) => ({ T, lesson: lids[li], ord: ti + 1 })));
    await db.prepare(`INSERT INTO types (lesson_id,ord,title,key,prereq)
        SELECT value->>'l', value->>'o', value->>'t', value->>'k', value->>'p' FROM json_each(?) ORDER BY key`)
      .bind(JSON.stringify(flat.map(({ T, lesson, ord }) => ({ l: lesson, o: ord, t: T.title, k: T.key || null, p: JSON.stringify(T.prereq || []) })))).run();
    const tids = (await db.prepare('SELECT t.id FROM types t JOIN lessons l ON l.id=t.lesson_id WHERE l.unit_id=? ORDER BY t.id').bind(u.id).all()).results.map((r) => r.id);
    const rows = flat.flatMap(({ T }, k) => T.items.map(({ level, kind, ...rest }) => ({ t: tids[k], v: LEVEL_NUM[level], k: kind, b: JSON.stringify(rest) })));
    for (let k = 0; k < rows.length; k += 200)
      await db.prepare(`INSERT INTO items (type_id,level,kind,body) SELECT value->>'t', value->>'v', value->>'k', value->>'b' FROM json_each(?) ORDER BY key`)
        .bind(JSON.stringify(rows.slice(k, k + 200))).run();
    // 선수 유형으로 적었지만 아직 등록되지 않은 것 (오류는 아님: 그 단원을 올리면 자동으로 연결됨)
    const missing = new Set(), refs = new Map();
    for (const L of data.lessons) for (const T of L.types)
      for (const ref of [...(T.prereq || []), ...T.items.flatMap((it) => (it.mistakes || []).map((m) => m.prereq).filter(Boolean))]) refs.set(`${ref.unit} / ${ref.type}`, ref);
    for (const [name, ref] of refs) if (!(await resolveRef(db, ref))) missing.add(name);
    let warnings = [];
    try { warnings = sampleWarnings(data).slice(0, 12); } catch { /* 확인 실패는 무시 */ }
    return json({ ok: true, unit: u.id, lessons: data.lessons.length, items: count, replaced: !!existed, missing: [...missing], warnings });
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

  // 차시 열기/잠금: 고른 학급들에 고른 차시들을 한꺼번에
  async 'lesson-open'(env, { lesson_ids, class_ids, open }) {
    const L = JSON.stringify([].concat(lesson_ids || []).map(Number)), C = JSON.stringify([].concat(class_ids || []).map(Number));
    await env.DB.prepare(open
      ? 'INSERT OR IGNORE INTO lesson_open (lesson_id, class_id) SELECT a.value, b.value FROM json_each(?) a, json_each(?) b'
      : 'DELETE FROM lesson_open WHERE lesson_id IN (SELECT value FROM json_each(?)) AND class_id IN (SELECT value FROM json_each(?))').bind(L, C).run();
    return json({ ok: true });
  },

  // 학급 만들기·학생 수 바꾸기: list = [{id: 209, size: 30}]. size 0 이면 학급 삭제. 줄이면 뒤 번호 학생과 그 기록이 지워짐.
  async 'set-classes'(env, { list }) {
    list = (Array.isArray(list) ? list : []).map((x) => ({ id: Number(x.id), size: Number(x.size) }));
    if (!list.length || list.length > 60) return fail('학급을 1~60개 적기');
    if (list.some((x) => !validClass(x.id))) return fail('학년은 1~6, 반은 1~99');
    if (list.some((x) => !Number.isInteger(x.size) || x.size < 0 || x.size > 60)) return fail('한 반 학생 수는 0~60');
    const db = env.DB, J = JSON.stringify(list);
    const over = `(SELECT s.id FROM students s JOIN json_each(?) j ON s.id BETWEEN (j.value->>'id')*100+(j.value->>'size')+1 AND (j.value->>'id')*100+99)`;
    await db.batch([
      db.prepare(`DELETE FROM responses WHERE student_id IN ${over}`).bind(J),
      db.prepare(`DELETE FROM progress WHERE student_id IN ${over}`).bind(J),
      db.prepare(`DELETE FROM students WHERE id IN ${over}`).bind(J),
      db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<60)
        INSERT OR IGNORE INTO students (id) SELECT (j.value->>'id')*100+n.i FROM json_each(?) j JOIN n ON n.i<=(j.value->>'size')`).bind(J),
      db.prepare(`INSERT OR REPLACE INTO classes (id, size) SELECT value->>'id', value->>'size' FROM json_each(?) WHERE (value->>'size')>0`).bind(J),
      db.prepare(`DELETE FROM classes WHERE id IN (SELECT value->>'id' FROM json_each(?) WHERE (value->>'size')=0)`).bind(J),
      db.prepare('DELETE FROM lesson_open WHERE class_id NOT IN (SELECT id FROM classes)'),
    ]);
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
    const db = env.DB, lid = Number(q.get('lesson_id')), [lo, hi] = classRange(Number(q.get('class')) || 0);
    const [types, students, prog, resp] = await Promise.all([
      db.prepare('SELECT * FROM types WHERE lesson_id=? ORDER BY ord').bind(lid).all(),
      db.prepare('SELECT id FROM students WHERE id BETWEEN ? AND ? ORDER BY id').bind(lo, hi).all(),
      db.prepare('SELECT p.* FROM progress p JOIN types t ON t.id=p.type_id WHERE t.lesson_id=? AND p.student_id BETWEEN ? AND ?').bind(lid, lo, hi).all(),
      db.prepare(`SELECT r.id, r.student_id, r.type_id, r.level, r.is_twin, r.pre, r.correct, r.tag, r.prompt, r.figure, r.answer, r.correct_answer, r.answered_at
                  FROM responses r JOIN types t ON t.id=r.type_id WHERE t.lesson_id=? AND r.student_id BETWEEN ? AND ? AND r.correct IS NOT NULL ORDER BY r.id`).bind(lid, lo, hi).all(),
    ]);
    const names = Object.fromEntries((await db.prepare('SELECT id, title FROM types').all()).results.map((t) => [t.id, t.title]));
    for (const p of prog.results) p.pre_title = p.pre_type ? names[p.pre_type] || '' : '';
    return json({ types: types.results, students: students.results.map((s) => s.id), progress: prog.results, responses: resp.results, level_name: LEVEL_NAME });
  },

  // 전체 학급 보기: 한 차시의 반별 요약
  async 'class-summary'(env, _b, q) {
    const db = env.DB, lid = Number(q.get('lesson_id'));
    const T = '(SELECT id FROM types WHERE lesson_id=?)';
    const [c, p, r, o] = await Promise.all([
      db.prepare('SELECT id, size FROM classes ORDER BY id').all(),
      db.prepare(`SELECT s/100 AS c, COUNT(*) AS started, SUM(done>=(SELECT COUNT(*) FROM types WHERE lesson_id=?)) AS done, SUM(help>0) AS help
                  FROM (SELECT student_id AS s, SUM(status='done') AS done, SUM(status='help') AS help FROM progress WHERE type_id IN ${T} GROUP BY student_id) GROUP BY c`).bind(lid, lid).all(),
      db.prepare(`SELECT student_id/100 AS c, COUNT(*) AS n, SUM(correct) AS ok FROM responses WHERE type_id IN ${T} AND correct IS NOT NULL AND is_twin=0 AND pre=0 GROUP BY c`).bind(lid).all(),
      db.prepare('SELECT class_id FROM lesson_open WHERE lesson_id=?').bind(lid).all(),
    ]);
    const by = (rows) => Object.fromEntries(rows.results.map((x) => [x.c, x]));
    const pm = by(p), rm = by(r), open = new Set(o.results.map((x) => x.class_id));
    return json({ classes: c.results.map((x) => ({ ...x, open: open.has(x.id), started: pm[x.id]?.started || 0, done: pm[x.id]?.done || 0, help: pm[x.id]?.help || 0, n: rm[x.id]?.n || 0, ok: rm[x.id]?.ok || 0 })) });
  },

  // 문항별 정답률, 쌍둥이 재도전 결과, 오개념 꼬리표 집계
  async items(env, _b, q) {
    const db = env.DB, lid = Number(q.get('lesson_id')), [lo, hi] = classRange(Number(q.get('class')) || 0);
    const [items, stats, tags] = await Promise.all([
      db.prepare(`SELECT i.id, i.level, i.kind, i.body, t.title AS type_title, t.ord FROM items i JOIN types t ON t.id=i.type_id
                  WHERE t.lesson_id=? ORDER BY t.ord, i.level, i.id`).bind(lid).all(),
      db.prepare(`SELECT r.item_id, r.is_twin, COUNT(*) AS n, SUM(r.correct) AS ok FROM responses r JOIN types t ON t.id=r.type_id
                  WHERE t.lesson_id=? AND r.correct IS NOT NULL AND r.pre=0 AND r.student_id BETWEEN ? AND ? GROUP BY r.item_id, r.is_twin`).bind(lid, lo, hi).all(),
      db.prepare(`SELECT r.tag, t.title AS type_title, COUNT(*) AS n, COUNT(DISTINCT r.student_id) AS students FROM responses r JOIN types t ON t.id=r.type_id
                  WHERE t.lesson_id=? AND r.correct=0 AND r.pre=0 AND r.tag<>'' AND r.student_id BETWEEN ? AND ? GROUP BY r.tag, t.title ORDER BY n DESC`).bind(lid, lo, hi).all(),
    ]);
    const sm = {};
    for (const s of stats.results) (sm[s.item_id] ||= {})[s.is_twin ? 'twin' : 'first'] = { n: s.n, ok: s.ok };
    return json({
      items: items.results.map((i) => ({
        id: i.id, level: LEVEL_NAME[i.level], kind: i.kind, type_title: i.type_title,
        question: JSON.parse(i.body).question, figure: ['blocks', 'code', 'flow'].includes(JSON.parse(i.body).figure?.type) ? JSON.parse(i.body).figure : null, first: sm[i.id]?.first || { n: 0, ok: 0 }, twin: sm[i.id]?.twin || { n: 0, ok: 0 },
      })),
      tags: tags.results,
    });
  },

  // 응답 기록 전체 내려받기 (엑셀에서 열리는 CSV)
  async export(env, _b, q) {
    const [lo, hi] = classRange(Number(q.get('class')) || 0);
    const rows = (await env.DB.prepare(
      `SELECT r.student_id, u.title AS unit, l.no, l.title AS lesson, t.title AS type, r.level, r.is_twin, r.pre, r.prompt,
              r.correct_answer, r.answer, r.correct, r.tag, r.answered_at
       FROM responses r JOIN types t ON t.id=r.type_id JOIN lessons l ON l.id=t.lesson_id JOIN units u ON u.id=l.unit_id
       WHERE r.correct IS NOT NULL AND r.student_id BETWEEN ? AND ? ORDER BY r.id`
    ).bind(lo, hi).all()).results;
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const kst = (iso) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ') : '');
    const lines = [['학년', '반', '번호', '단원', '차시', '차시명', '유형', '단계', '구분', '문제', '정답', '학생 답', '정오', '오개념', '시각'].map(cell).join(',')];
    for (const r of rows) lines.push([Math.floor(r.student_id / 10000), Math.floor(r.student_id / 100) % 100, r.student_id % 100, r.unit, r.no, r.lesson, r.type, r.pre ? '준비' : LEVEL_NAME[r.level], r.pre ? '준비 문제' : r.is_twin ? '쌍둥이' : '', r.prompt,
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
    db.prepare('DELETE FROM lesson_open WHERE lesson_id IN (SELECT id FROM lessons WHERE unit_id=?)').bind(id),
    db.prepare('DELETE FROM types WHERE lesson_id IN (SELECT id FROM lessons WHERE unit_id=?)').bind(id),
    db.prepare('DELETE FROM lessons WHERE unit_id=?').bind(id),
    db.prepare('DELETE FROM units WHERE id=?').bind(id),
  ]);
}
