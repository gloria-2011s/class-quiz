// 맞춤형 분기 규칙과 문항 만들기(변수형·묶음형). 규칙을 바꾸려면 이 파일만 고치면 됨.
import { evalExpr } from './expr.js';

// ───────── 분기 규칙 설정 ─────────
export const RULES = {
  START_LEVEL: 2,      // 처음 시작 단계 (1=하, 2=중, 3=상). 그 단계 문항이 없으면 가까운 단계
  MAX_DROPS: 2,        // 한 유형에서 아래 단계로 내려갈 수 있는 횟수. 넘으면 '도움 필요'로 멈춤
  MAX_ITEMS: 12,       // 한 유형에서 풀 수 있는 최대 문항 수. 넘으면 '도움 필요'로 멈춤
  PRE_ITEMS: 3,        // 선수 유형 '준비 문제' 문항 수
  PRE_PASS: 2,         // 준비 문제를 이만큼 맞히면 선수학습은 된 것으로 보고 원래 유형으로 복귀
  UP_STREAK: 2,        // 같은 단계에서 처음 시도로 연속 몇 문제를 맞혀야 위 단계로 올라가는지
};
export const LEVEL_NAME = { 1: '하', 2: '중', 3: '상' };
export const LEVEL_NUM = { 하: 1, 중: 2, 상: 3 };

// levels: 이 유형에 실제로 있는 단계 목록 (예: [1,2,3])
export function startLevel(levels) {
  return [...levels].sort((a, b) => Math.abs(a - RULES.START_LEVEL) - Math.abs(b - RULES.START_LEVEL) || a - b)[0];
}

// 답을 낸 뒤 다음 상태 계산.
// p: {level, status, drops, count, twin_of, streak}, r: {item_id, is_twin, correct}
export function advance(p, r, levels) {
  const n = { ...p };
  const sorted = [...levels].sort((a, b) => a - b);
  const idx = sorted.indexOf(p.level);
  if (!r.is_twin && r.correct) {
    // ① 처음 시도에 맞힘 → 연속 정답 수 +1. UP_STREAK 번 연속이면 한 단계 위(가장 높은 단계였으면 유형 완료)
    n.streak = (p.streak || 0) + 1;
    if (n.streak >= RULES.UP_STREAK) {
      n.streak = 0;
      if (idx === sorted.length - 1) n.status = 'done';
      else n.level = sorted[idx + 1];
    }
  } else if (!r.is_twin && !r.correct) {
    // ② 틀림 → 연속 정답 끊김. 도움말을 보여 주고 쌍둥이 문제 1회
    n.streak = 0;
    n.twin_of = r.item_id;
  } else if (r.is_twin && r.correct) {
    // ③ 쌍둥이를 맞힘 → 같은 단계에서 계속. 쌍둥이 정답은 연속 정답으로 세지 않음
    n.twin_of = 0;
    n.streak = 0;
  } else {
    // ④ 쌍둥이도 틀림 → 한 단계 아래. 가장 낮은 단계였거나 너무 자주 내려가면 멈추고 교사에게 표시
    n.twin_of = 0;
    n.streak = 0;
    if (idx <= 0) n.status = 'help';
    else {
      n.level = sorted[idx - 1];
      n.drops = p.drops + 1;
      if (n.drops >= RULES.MAX_DROPS) n.status = 'help';
    }
  }
  if (n.status === 'doing' && n.count >= RULES.MAX_ITEMS) n.status = 'help';
  return n;
}

// ───────── 문항 만들기 ─────────
const rnd = (min, max, step = 1) => min + step * Math.floor(Math.random() * (Math.floor((max - min) / step) + 1));
// 숫자 뒤 조사 맞추기: '27와' → '27과', '20를' → '20을' (숫자를 우리말로 읽을 때 받침 기준)
const BATCHIM = { 0: true, 1: true, 2: false, 3: true, 4: false, 5: false, 6: true, 7: true, 8: true, 9: false };
const hasBatchim = (num) => (/^\d+$/.test(num) && /0$/.test(num) ? true : BATCHIM[num.slice(-1)]);
const PAIRS = { 와: ['과', '와'], 과: ['과', '와'], 은: ['은', '는'], 는: ['은', '는'], 이: ['이', '가'], 가: ['이', '가'], 을: ['을', '를'], 를: ['을', '를'] };
const fixJosa = (t) => t.replace(/(\d+(?:\.\d+)?)(와|과|은|는|이|가|을|를)(?![가-힣])/g, (m, n, j) => n + PAIRS[j][hasBatchim(n) ? 0 : 1]);
const fill = (text, vars) => fixJosa(String(text ?? '').replace(/\{([^{}]+)\}/g, (m, k) => (k.trim() in vars ? fmt(vars[k.trim()]) : m)));
const fmt = (v) => (typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : String(v));

function sampleVars(body) {
  for (let tries = 0; tries < 2000; tries++) {
    const v = {};
    for (const [k, spec] of Object.entries(body.vars || {})) {
      v[k] = Array.isArray(spec) ? rnd(spec[0], spec[1], spec[2] || 1) : evalExpr(spec, v);
    }
    if ((body.where || []).every((c) => evalExpr(c, v))) return v;
  }
  throw new Error('조건(where)에 맞는 숫자를 찾지 못함: ' + body.question);
}

export const FIGURE_TYPES = ['clock', 'ruler', 'shapes', 'rect', 'fraction', 'table', 'dotgraph', 'bargraph', 'sequence', 'objects', 'groups', 'baseten', 'numberline', 'compare', 'circle', 'circles', 'pictograph', 'linegraph', 'band', 'pie', 'polymove', 'code', 'blocks', 'flow'];
// 문항의 figure(그림 정보) 안에서 "=식" 은 숫자로 계산하고, 글자 안의 {변수}는 값으로 바꾼다.
export function resolveFigure(fig, vars = {}) {
  if (fig === null || fig === undefined) return null;
  if (Array.isArray(fig)) return fig.map((x) => resolveFigure(x, vars));
  if (typeof fig === 'object') return Object.fromEntries(Object.entries(fig).map(([k, v]) => [k, resolveFigure(v, vars)]));
  if (typeof fig === 'string') return fig.startsWith('=') ? evalExpr(fig.slice(1), vars) : fill(fig, vars);
  return fig;
}

// 문항(body) 하나로 학생에게 낼 실제 문제 한 개를 만든다.
function makeInstanceCore(item) {
  const b = item.body;
  if (item.kind === 'var') {
    const vars = sampleVars(b);
    if (Array.isArray(b.answer)) {
      // 답 칸이 여러 개인 문항 (예: □분 □초). 정답은 ' ; ' 로, 단위는 ';' 로 이어서 저장
      return {
        vars, prompt: fill(b.question, vars), choices: null,
        correct_answer: b.answer.map((p) => fmt(evalExpr(p.expr, vars))).join(' ; '),
        unit: b.answer.map((p) => p.unit || '').join(';'),
      };
    }
    return {
      vars,
      prompt: fill(b.question, vars),
      choices: null,
      correct_answer: fmt(evalExpr(b.answer, vars)),
      unit: b.unit || '',
    };
  }
  if (Array.isArray(b.choices)) {
    const order = b.choices.map((t, i) => ({ t: String(t), o: i + 1 }));
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return { vars: null, prompt: b.question, choices: order, correct_answer: String(b.choices[b.answer - 1]), unit: '' };
  }
  const ans = Array.isArray(b.answer) ? b.answer : [b.answer];
  return { vars: null, prompt: b.question, choices: null, correct_answer: ans.map(String).join(' | '), unit: b.unit || '' };
}

export function makeInstance(item) {
  const inst = makeInstanceCore(item);
  inst.figure = item.body.figure ? resolveFigure(item.body.figure, inst.vars || {}) : null;
  return inst;
}

const norm = (s) => String(s ?? '').replace(/[\s,]/g, '').toLowerCase();
const num = (s) => { const x = norm(s); return x !== '' && !isNaN(Number(x)) ? Number(x) : null; };
const same = (a, b) => {
  const x = num(a), y = num(b);
  return x !== null && y !== null ? Math.abs(x - y) < 1e-9 : norm(a) === norm(b);
};

// 코드 채점(match: "code"): 대소문자를 구분하고, 따옴표 종류와 기호 둘레의 띄어쓰기만 무시
const normCode = (s) => String(s ?? '').replace(/[‘’“”"]/g, "'").trim().replace(/\s+/g, ' ').replace(/ ?([^\p{L}\p{N}_ ]) ?/gu, '$1');

// 채점. 돌려주는 값: {correct, answerText(기록용 학생 답), tag(오개념 꼬리표)}
export function grade(item, resp, answer) {
  const b = item.body;
  if (resp.choices) {
    const picked = resp.choices[Number(answer) - 1];
    if (!picked) return { correct: false, answerText: '', tag: '' };
    const correct = picked.o === b.answer;
    const mk = (b.mistakes || []).find((m) => m.choice === picked.o);
    return { correct, answerText: picked.t, tag: correct ? '' : mk?.tag || '' };
  }
  if (item.kind === 'var') {
    const multi = Array.isArray(b.answer);
    const got = String(answer).split(';').map((x) => x.trim());
    const sameAll = (list) => got.length === list.length && list.every((x, i) => same(got[i], x));
    const correct = multi ? sameAll(String(resp.correct_answer).split(' ; ')) : same(answer, resp.correct_answer);
    let tag = '';
    if (!correct) {
      for (const m of b.mistakes || []) {
        try {
          const hit = Array.isArray(m.expr) ? sameAll(m.expr.map((e) => evalExpr(e, resp.vars))) : !multi && same(answer, evalExpr(m.expr, resp.vars));
          if (hit) { tag = m.tag; break; }
        } catch { /* 식 오류는 무시 */ }
      }
    }
    return { correct, answerText: multi ? got.join(' ; ') : String(answer).trim(), tag };
  }
  const ans = Array.isArray(b.answer) ? b.answer : [b.answer];
  const eq = b.match === 'code' ? (x, y) => normCode(x) === normCode(y) : same;
  const correct = ans.some((a) => eq(answer, a));
  const mk = (b.mistakes || []).find((m) => m.answer !== undefined && eq(answer, m.answer));
  return { correct, answerText: String(answer).trim(), tag: correct ? '' : mk?.tag || '' };
}

export const hintOf = (item, resp) => fill(item.body.hint || '', resp.vars || {});

// ───────── 문항 파일 검사 (올리기 전에 형식 오류를 찾아 한글로 알려 줌) ─────────
export function validateUnitFile(data) {
  const errs = [];
  const u = data?.unit;
  if (!u?.id || !/^[a-z0-9-]+$/.test(u.id)) errs.push('unit.id 는 영문 소문자·숫자·하이픈만 (예: math3-1-add)');
  if (!u?.title) errs.push('unit.title(단원 이름) 없음');
  if (!Array.isArray(data?.lessons) || !data.lessons.length) errs.push('lessons(차시)가 비어 있음');
  let count = 0;
  (data?.lessons || []).forEach((L, li) => {
    const lw = `${li + 1}번째 차시`;
    if (!L.title) errs.push(`${lw}: title 없음`);
    if (!Array.isArray(L.types) || !L.types.length) errs.push(`${lw}: types(유형)가 비어 있음`);
    (L.types || []).forEach((T, ti) => {
      const tw = `${lw} > ${ti + 1}번째 유형`;
      if (!T.title) errs.push(`${tw}: title 없음`);
      if (T.key !== undefined && !/^[a-z0-9-]+$/.test(T.key)) errs.push(`${tw}: key 는 영문 소문자·숫자·하이픈만`);
      const badRef = (r) => !r || typeof r.unit !== 'string' || typeof r.type !== 'string';
      if (T.prereq !== undefined && (!Array.isArray(T.prereq) || T.prereq.some(badRef))) errs.push(`${tw}: prereq 는 [{"unit":"단원 id","type":"유형 key"}] 꼴`);
      if (!Array.isArray(T.items) || !T.items.length) errs.push(`${tw}: items(문항)가 비어 있음`);
      (T.items || []).forEach((it, ii) => {
        const w = `${tw} > ${ii + 1}번째 문항`;
        count++;
        if (!LEVEL_NUM[it.level]) errs.push(`${w}: level 은 "하" "중" "상" 중 하나`);
        if (!it.question) errs.push(`${w}: question 없음`);
        if (it.match !== undefined && it.match !== 'code') errs.push(`${w}: match 는 "code" 만 가능`);
        if (it.figure !== undefined) {
          if (!it.figure || !FIGURE_TYPES.includes(it.figure.type)) errs.push(`${w}: figure.type 은 ${FIGURE_TYPES.join(', ')} 중 하나`);
          else if (it.kind === 'fixed') { try { resolveFigure(it.figure, {}); } catch (e) { errs.push(`${w}: figure 오류 - ${e.message}`); } }
        }
        for (const m of it.mistakes || []) if (m.prereq !== undefined && badRef(m.prereq)) errs.push(`${w}: mistakes 의 prereq 는 {"unit":"단원 id","type":"유형 key"} 꼴`);
        if (it.kind === 'var') {
          if (!it.vars || !it.answer) { errs.push(`${w}: 변수형은 vars 와 answer(식) 필요`); return; }
          try {
            for (let k = 0; k < 20; k++) {
              const inst = makeInstance({ kind: 'var', body: it });
              if (!String(inst.correct_answer).split(' ; ').every((x) => isFinite(Number(x)))) throw new Error('정답 계산 결과가 숫자가 아님');
              if (Array.isArray(it.answer) && it.answer.some((p) => !p || p.expr === undefined)) throw new Error('answer 목록의 각 칸에 expr 필요');
              for (const m of it.mistakes || []) [].concat(m.expr).forEach((e) => evalExpr(e, inst.vars));
              if (/\{[^{}]+\}/.test(inst.prompt)) throw new Error('question 에 vars 에 없는 {이름}이 있음');
            }
          } catch (e) { errs.push(`${w}: ${e.message}`); }
        } else if (it.kind === 'fixed') {
          if (Array.isArray(it.choices)) {
            if (it.choices.length < 2) errs.push(`${w}: choices 는 2개 이상`);
            if (!Number.isInteger(it.answer) || it.answer < 1 || it.answer > it.choices.length)
              errs.push(`${w}: 선택형의 answer 는 정답 보기 번호(1부터)`);
          } else if (it.answer === undefined || it.answer === '') errs.push(`${w}: answer 없음`);
        } else errs.push(`${w}: kind 는 "var"(변수형) 또는 "fixed"(고정형)`);
      });
    });
  });
  return { errs, count };
}

// 올린 뒤 교사에게 보여 줄 '확인할 것' (오류는 아님): 숫자를 여러 번 뽑아 보며
// 오개념 값이 정답과 같아지는 경우, 음수·소수 정답, 같은 단계 고정형 문항 부족을 찾음
export function sampleWarnings(data, tries = 60) {
  const out = [];
  const allowNeg = ['중', '고'].includes(data?.unit?.level);
  const LV = ['하', '중', '상'];
  (data.lessons || []).forEach((L) => (L.types || []).forEach((T) => {
    const where = `${L.no}차시 ${T.title}`;
    for (const lv of LV) {
      const fixed = (T.items || []).filter((it) => it.level === lv && it.kind === 'fixed').length;
      const vars = (T.items || []).filter((it) => it.level === lv && it.kind === 'var').length;
      if (!vars && fixed > 0 && fixed < 3) out.push(`${where} ${lv}: 고정형 ${fixed}문항뿐 — 같은 문제가 반복될 수 있음 (3문항 이상 권장)`);
    }
    for (const it of T.items || []) {
      const label = `${where} ${it.level}`;
      if (it.kind === 'fixed') {
        if (it.choices && (it.mistakes || []).some((m) => m.choice === it.answer)) out.push(`${label}: 정답 보기에 오개념 꼬리표가 붙어 있음`);
        continue;
      }
      let overlap = null, odd = null;
      for (let k = 0; k < tries && !(overlap && odd); k++) {
        let inst;
        try { inst = makeInstance({ kind: 'var', body: it }); } catch { break; }
        const parts = String(inst.correct_answer).split(' ; ').map(Number);
        if (!odd && parts.some((x) => !isFinite(x) || (x < 0 && !allowNeg))) odd = `${inst.prompt.replace(/\n/g, ' ')} → ${inst.correct_answer}`;
        if (!overlap) for (const m of it.mistakes || []) {
          try {
            const mv = [].concat(m.expr).map((e) => evalExpr(e, inst.vars));
            if (mv.length === parts.length && mv.every((x, j) => Math.abs(x - parts[j]) < 1e-9)) { overlap = `'${m.tag}' 값이 정답과 같아짐 (예: ${inst.prompt.replace(/\n/g, ' ')})`; break; }
          } catch { /* 형식 검사에서 이미 걸러짐 */ }
        }
      }
      if (overlap) out.push(`${label}: ${overlap}`);
      if (odd) out.push(`${label}: 정답이 음수이거나 계산되지 않음 (예: ${odd})`);
    }
  }));
  return out;
}

// AI가 자주 내는 작은 형식 차이를 올리기 전에 바로잡음 (내용은 바꾸지 않음)
// - 여러 칸 답의 오개념 expr 를 [{expr,unit}] 꼴로 쓴 것 → ["식", ...]
// - 고정형 단답 정답·오개념 답을 숫자로 쓴 것 → 글자
// - 선택형 정답을 보기 글자로 쓴 것 → 보기 번호
export function normalizeUnit(data) {
  const asExpr = (e) => (e && typeof e === 'object' && !Array.isArray(e) && 'expr' in e ? e.expr : e);
  for (const L of data?.lessons || []) for (const T of L.types || []) for (const it of T.items || []) {
    if (it.kind === 'var') {
      if (Array.isArray(it.answer)) it.answer = it.answer.map((a) => (typeof a === 'string' ? { expr: a, unit: '' } : a));
      for (const m of it.mistakes || []) if (Array.isArray(m.expr)) m.expr = m.expr.map(asExpr); else m.expr = asExpr(m.expr);
    } else if (it.kind === 'fixed') {
      if (Array.isArray(it.choices)) {
        if (typeof it.answer === 'string') {
          const i = it.choices.indexOf(it.answer);
          if (i >= 0) it.answer = i + 1; else if (/^\d+$/.test(it.answer)) it.answer = Number(it.answer);
        }
        for (const m of it.mistakes || []) if (typeof m.choice === 'string') {
          const i = it.choices.indexOf(m.choice);
          m.choice = i >= 0 ? i + 1 : Number(m.choice) || m.choice;
        }
      } else {
        if (typeof it.answer === 'number') it.answer = String(it.answer);
        if (Array.isArray(it.answer)) it.answer = it.answer.map(String);
        for (const m of it.mistakes || []) if (typeof m.answer === 'number') m.answer = String(m.answer);
      }
    }
  }
  return data;
}
