// 문항 파일 안의 계산식("a+b", "a%10 + b%10 >= 10")을 안전하게 계산하는 작은 계산기.
// 쓸 수 있는 것: 숫자, 변수 이름, + - * / %, 괄호, 비교(== != < <= > >=), &&, ||, !,
// 함수 floor ceil round abs min max gcd lcm pow
const FUNCS = {
  floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs,
  min: Math.min, max: Math.max, pow: Math.pow,
  gcd: (a, b) => { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) [a, b] = [b, a % b]; return a; },
  lcm: (a, b) => { const g = FUNCS.gcd(a, b); return g ? Math.abs(Math.round(a * b)) / g : 0; },
};

function tokenize(src) {
  const out = [];
  const re = /\s*(\d+\.?\d*|[A-Za-z_가-힣][A-Za-z_0-9가-힣]*|\|\||&&|==|!=|<=|>=|[-+*/%()<>!,])/y;
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) throw new Error(`식을 읽을 수 없음: "${src}" (${pos}번째 글자 근처)`);
    out.push(m[1]);
    pos = re.lastIndex;
  }
  return out;
}

export function evalExpr(src, vars = {}) {
  const t = tokenize(String(src));
  let i = 0;
  const peek = () => t[i];
  const eat = (x) => {
    if (t[i] !== x) throw new Error(`식 오류: "${src}" 에서 "${x}" 필요`);
    i++;
  };
  const bin = (next, ops) => () => {
    let v = next();
    while (ops[peek()]) {
      const f = ops[t[i++]];
      v = f(v, next());
    }
    return v;
  };
  const primary = () => {
    const x = t[i++];
    if (x === undefined) throw new Error(`식이 중간에 끝남: "${src}"`);
    if (x === '(') { const v = or(); eat(')'); return v; }
    if (x === '-') return -primary();
    if (x === '!') return primary() ? 0 : 1;
    if (/^\d/.test(x)) return Number(x);
    if (peek() === '(') {
      const f = FUNCS[x];
      if (!f) throw new Error(`모르는 함수: ${x}`);
      i++;
      const args = [];
      if (peek() !== ')') { args.push(or()); while (peek() === ',') { i++; args.push(or()); } }
      eat(')');
      return f(...args);
    }
    if (!(x in vars)) throw new Error(`모르는 변수: ${x} (식: "${src}")`);
    return vars[x];
  };
  const mul = bin(primary, { '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b });
  const add = bin(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const cmp = bin(add, {
    '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b),
    '<': (a, b) => +(a < b), '<=': (a, b) => +(a <= b),
    '>': (a, b) => +(a > b), '>=': (a, b) => +(a >= b),
  });
  const and = bin(cmp, { '&&': (a, b) => +(!!a && !!b) });
  const or = bin(and, { '||': (a, b) => +(!!a || !!b) });
  const v = or();
  if (i < t.length) throw new Error(`식 오류: "${src}" 의 "${t[i]}" 근처`);
  return v;
}
