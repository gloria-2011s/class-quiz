// 문항의 그림을 그리는 곳. 서버가 보낸 그림 정보(종류와 숫자)만으로 SVG를 만든다.
// 종류: clock 시계 / ruler 자 / shapes 도형 늘어놓기 / rect 길이가 적힌 사각형 / fraction 분수 그림
//       table 표 / dotgraph ○그래프 / bargraph 막대그래프 / objects 물건 모음 / sequence 무늬·수 배열
//       code 프로그램 코드 / blocks 블록 코드 / flow 순서도
//       groups 묶음 / baseten 수 모형 / numberline 수직선
(function () {
  const INK = '#111', SUB = '#666', FILL = '#ffd66b', BLUE = '#5b8def', LINE = '#bbb';
  const COLORS = { 빨강: '#e5534b', 파랑: '#4a7fe0', 노랑: '#f2c230', 초록: '#3fa56b', 보라: '#8e6bd1', 주황: '#f08a3c', 검정: '#333', 흰색: '#fff' };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const svg = (w, h, body, maxw) =>
    `<svg class="figure" viewBox="0 0 ${w} ${h}" style="max-width:${maxw || w}px" role="img" aria-label="문제 그림" xmlns="http://www.w3.org/2000/svg" font-family="inherit">${body}</svg>`;
  const txt = (x, y, s, o = {}) =>
    `<text x="${x}" y="${y}" font-size="${o.size || 15}" font-weight="${o.bold ? 700 : 500}" fill="${o.fill || INK}" text-anchor="${o.anchor || 'middle'}" dominant-baseline="central">${esc(s)}</text>`;
  const num = (v, d = 0) => (isFinite(Number(v)) ? Number(v) : d);
  const pol = (cx, cy, r, deg) => [cx + r * Math.cos(((deg - 90) * Math.PI) / 180), cy + r * Math.sin(((deg - 90) * Math.PI) / 180)];

  // ── 시계
  function clock(f) {
    const h = num(f.h), m = num(f.m), c = 110, R = 96;
    let b = `<circle cx="${c}" cy="${c}" r="${R}" fill="#fff" stroke="${INK}" stroke-width="4"/>`;
    for (let i = 0; i < 60; i++) {
      const big = i % 5 === 0, [x1, y1] = pol(c, c, R - (big ? 12 : 6), i * 6), [x2, y2] = pol(c, c, R - 1, i * 6);
      b += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${INK}" stroke-width="${big ? 2.5 : 1}"/>`;
    }
    const [hx, hy] = pol(c, c, 48, ((h % 12) + m / 60) * 30), [mx, my] = pol(c, c, 76, m * 6);
    b += `<line x1="${c}" y1="${c}" x2="${hx}" y2="${hy}" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`;
    b += `<line x1="${c}" y1="${c}" x2="${mx}" y2="${my}" stroke="#d2362e" stroke-width="4" stroke-linecap="round"/><circle cx="${c}" cy="${c}" r="6" fill="${INK}"/>`;
    for (let n = 1; n <= 12; n++) { const [x, y] = pol(c, c, R - 27, n * 30); b += `<g stroke="#fff" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${txt(x, y, n, { size: 19, bold: true })}</g>`; }
    return svg(220, 220, b, 240);
  }

  // ── 자 (from~to 에 물건을 올려 둠)
  function ruler(f) {
    const max = num(f.max, 15), S = 36, x0 = 24, W = x0 * 2 + max * S, from = num(f.from), to = num(f.to);
    let b = '';
    if (f.to !== undefined) b += `<rect x="${x0 + from * S}" y="14" width="${(to - from) * S}" height="22" rx="4" fill="${FILL}" stroke="${INK}" stroke-width="2"/>` + (f.label ? txt(x0 + ((from + to) / 2) * S, 25, f.label, { size: 13 }) : '');
    b += `<rect x="6" y="46" width="${W - 12}" height="52" rx="4" fill="#fff" stroke="${INK}" stroke-width="2"/>`;
    for (let i = 0; i <= max * 10; i++) {
      const x = x0 + (i * S) / 10, len = i % 10 === 0 ? 18 : i % 5 === 0 ? 12 : 7;
      if (f.mm || i % 10 === 0) b += `<line x1="${x}" y1="46" x2="${x}" y2="${46 + len}" stroke="${INK}" stroke-width="${i % 10 === 0 ? 2 : 1}"/>`;
      if (i % 10 === 0) b += txt(x, 80, i / 10, { size: 14 });
    }
    return svg(W, 106, b, 640);
  }

  // ── 도형 하나 (100×84 칸 안에 그림)
  const POLY = {
    'tri-right': [[18, 70], [84, 70], [18, 16]], 'tri-acute': [[12, 70], [90, 70], [56, 12]], 'tri-obtuse': [[8, 70], [58, 70], [94, 22]],
    'tri-iso': [[20, 72], [80, 72], [50, 10]], rect: [[12, 22], [88, 22], [88, 64], [12, 64]], square: [[24, 14], [80, 14], [80, 70], [24, 70]],
    parallelogram: [[30, 20], [94, 20], [70, 66], [6, 66]], trapezoid: [[32, 20], [68, 20], [92, 66], [8, 66]], rhombus: [[50, 6], [90, 42], [50, 78], [10, 42]],
    'tri-equi': [[18, 72], [82, 72], [50, 16.6]], 'tri-iso-obtuse': [[6, 64], [94, 64], [50, 34]], 'tri-iso-right': [[20, 74], [76, 74], [20, 18]], 'tri-scalene': [[10, 70], [92, 70], [34, 18]],
    heptagon: [[50, 6], [83, 22], [91, 56], [68, 80], [32, 80], [9, 56], [17, 22]], octagon: [[34, 6], [66, 6], [90, 28], [90, 58], [66, 80], [34, 80], [10, 58], [10, 28]],
    'pentagon-irr': [[20, 12], [80, 20], [92, 60], [40, 78], [8, 50]], 'hexagon-irr': [[22, 8], [64, 14], [92, 40], [72, 76], [26, 70], [6, 38]],
    'quad-irr': [[10, 20], [80, 8], [92, 70], [30, 62]], 'concave': [[10, 12], [90, 12], [90, 76], [50, 40], [10, 76]],
    quad: [[16, 26], [74, 12], [92, 60], [26, 72]], pentagon: [[50, 8], [90, 36], [75, 76], [25, 76], [10, 36]], hexagon: [[30, 10], [70, 10], [92, 42], [70, 74], [30, 74], [8, 42]],
  };
  const RIGHT = { 'tri-right': [[18, 70, 1, -1]], rect: [[12, 22, 1, 1], [88, 22, -1, 1], [88, 64, -1, -1], [12, 64, 1, -1]], square: [[24, 14, 1, 1], [80, 14, -1, 1], [80, 70, -1, -1], [24, 70, 1, -1]] };
  function shape(it) {
    const k = it.kind, fill = it.fill ? COLORS[it.fill] || it.fill : '#fff', st = `fill="${fill}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"`;
    let b = '';
    if (POLY[k]) {
      b = `<polygon points="${POLY[k].map((p) => p.join(',')).join(' ')}" ${st}/>`;
      if (it.mark && RIGHT[k]) b += RIGHT[k].map(([x, y, dx, dy]) => `<path d="M${x + 10 * dx},${y} L${x + 10 * dx},${y + 10 * dy} L${x},${y + 10 * dy}" fill="none" stroke="${INK}" stroke-width="1.5"/>`).join('');
    } else if (k === 'box') {
      const c = it.fill ? fill : '#f6c453';
      b = `<polygon points="16,30 66,30 66,74 16,74" fill="${c}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,30 34,14 84,14 66,30" fill="#fbe3a0" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><polygon points="66,30 84,14 84,58 66,74" fill="#d9a531" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`;
    } else if (k === 'cylinder') {
      const c = it.fill ? fill : '#7fb7e8';
      b = `<path d="M24,20 L24,66 A26,9 0 0 0 76,66 L76,20" fill="${c}" stroke="${INK}" stroke-width="2.5"/><ellipse cx="50" cy="20" rx="26" ry="9" fill="#c4def5" stroke="${INK}" stroke-width="2.5"/>`;
    } else if (k === 'ball') {
      const c = it.fill ? fill : '#f08a7e';
      b = `<defs><radialGradient id="bg${c.replace('#', '')}" cx="35%" cy="32%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${c}"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="50" cy="42" r="32" fill="url(#bg${c.replace('#', '')})" stroke="${INK}" stroke-width="2.5"/>`;
    } else if (k === 'circle') b = `<circle cx="50" cy="42" r="32" ${st}/>`;
    else if (k === 'oval') b = `<ellipse cx="50" cy="42" rx="42" ry="22" ${st}/>`;
    else if (k === 'open-tri') b = `<polyline points="30,70 12,70 56,12 90,70 52,70" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`;
    else if (k === 'open-quad') b = `<polyline points="40,22 12,22 12,64 88,64 88,22 62,22" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`;
    else if (k === 'curved-tri') b = `<path d="M12,70 L90,70 Q40,50 56,12 Z" ${st}/>`;
    else if (k === 'curved-quad') b = `<path d="M12,22 L88,22 L88,64 Q50,84 12,64 Z" ${st}/>`;
    else if (k === 'segment' || k === 'ray' || k === 'line' || k === 'curve') {
      const a = [26, 58], c = [74, 28], dx = (c[0] - a[0]) / 2.2, dy = (c[1] - a[1]) / 2.2, arrow = (x, y, s) => {
        const ang = Math.atan2(dy * s, dx * s), p = (d, off) => [x - d * Math.cos(ang + off), y - d * Math.sin(ang + off)];
        return `<polygon points="${x},${y} ${p(9, 0.45).join(',')} ${p(9, -0.45).join(',')}" fill="${INK}"/>`;
      };
      if (k === 'curve') b = `<path d="M${a[0]},${a[1]} Q50,0 ${c[0]},${c[1]}" fill="none" stroke="${INK}" stroke-width="2.5"/>`;
      else {
        const s = k === 'line' ? [a[0] - dx, a[1] - dy] : a, e = k === 'segment' ? c : [c[0] + dx, c[1] + dy];
        b = `<line x1="${s[0]}" y1="${s[1]}" x2="${e[0]}" y2="${e[1]}" stroke="${INK}" stroke-width="2.5"/>`;
        if (k !== 'segment') b += arrow(e[0], e[1], 1);
        if (k === 'line') b += arrow(s[0], s[1], -1);
      }
      b += `<circle cx="${a[0]}" cy="${a[1]}" r="3.5" fill="${INK}"/><circle cx="${c[0]}" cy="${c[1]}" r="3.5" fill="${INK}"/>`;
    } else if (k === 'angle-curved') {
      b = `<path d="M88,66 L30,66 Q34,30 70,16" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`;
    } else if (k === 'angle') {
      const d = num(it.deg, 90), v = [d > 95 ? 56 : 30, 66], e1 = [d > 95 ? 96 : 88, 66], e2 = [v[0] + (d > 95 ? 46 : 58) * Math.cos((-d * Math.PI) / 180), v[1] + (d > 95 ? 46 : 58) * Math.sin((-d * Math.PI) / 180)];
      b = `<polyline points="${e1.join(',')} ${v.join(',')} ${e2.join(',')}" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`;
      if (it.mark && d === 90) b += `<path d="M${v[0] + 10},${v[1]} L${v[0] + 10},${v[1] - 10} L${v[0]},${v[1] - 10}" fill="none" stroke="${INK}" stroke-width="1.5"/>`;
    }
    return it.rot ? `<g transform="rotate(${num(it.rot)} 50 42)">${b}</g>` : b;
  }
  function shapes(f) {
    const items = f.items || [], per = Math.min(items.length, f.cols || 5), cw = 116, ch = 118, rows = Math.ceil(items.length / per);
    const b = items.map((it, i) => {
      const x = (i % per) * cw + 8, y = Math.floor(i / per) * ch + 4;
      return `<g transform="translate(${x} ${y})">${shape(it)}${it.label ? txt(50, 100, it.label, { size: 16, bold: true }) : ''}</g>`;
    }).join('');
    return svg(per * cw, rows * ch, b, per * 130);
  }

  // ── 변의 길이가 적힌 직사각형·정사각형
  function rectdim(f) {
    const w = num(f.w, 6), h = num(f.h, 3), k = Math.min(200 / w, 120 / h), W = w * k, H = h * k, x = 70, y = 26, u = f.unit || 'cm';
    const b = `<rect x="${x}" y="${y}" width="${W}" height="${H}" fill="#fff" stroke="${INK}" stroke-width="2.5"/>` +
      txt(x + W / 2, y + H + 16, `${w} ${u}`) + (f.hideH ? '' : txt(x - 8, y + H / 2, `${h} ${u}`, { anchor: 'end' }));
    return svg(x + W + 30, y + H + 34, b);
  }

  // ── 분수 그림 (n 으로 나누고 k 를 색칠. uneven 이면 똑같지 않게 나눔)
  function fracOne(f, ox) {
    const n = Math.max(1, num(f.n, 4)), k = num(f.k), un = !!f.uneven; let b = '';
    const cuts = [0]; for (let i = 1; i < n; i++) cuts.push(un ? (i / n) * (i % 2 ? 0.62 : 1.18) : i / n); cuts.push(1);
    if (f.shape === 'circle') {
      const c = [ox + 60, 58], r = 50;
      for (let i = 0; i < n; i++) {
        const a1 = cuts[i] * 360, a2 = cuts[i + 1] * 360, p1 = pol(c[0], c[1], r, a1), p2 = pol(c[0], c[1], r, a2);
        b += n === 1 ? `<circle cx="${c[0]}" cy="${c[1]}" r="${r}" fill="${i < k ? FILL : '#fff'}" stroke="${INK}" stroke-width="2"/>`
          : `<path d="M${c[0]},${c[1]} L${p1.join(',')} A${r},${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${p2.join(',')} Z" fill="${i < k ? FILL : '#fff'}" stroke="${INK}" stroke-width="2"/>`;
      }
    } else {
      const W = 110, x = ox + 5;
      for (let i = 0; i < n; i++) b += `<rect x="${x + cuts[i] * W}" y="26" width="${(cuts[i + 1] - cuts[i]) * W}" height="60" fill="${i < k ? FILL : '#fff'}" stroke="${INK}" stroke-width="2"/>`;
    }
    return b + (f.label ? txt(ox + 60, 128, f.label, { size: 16, bold: true }) : '');
  }
  function fraction(f) {
    const items = f.items || [f];
    return svg(items.length * 128, items.some((i) => i.label) ? 142 : 116, items.map((it, i) => fracOne(it, i * 128)).join(''), items.length * 150);
  }

  // ── 표
  function table(f) {
    const head = f.head || [], rows = f.rows || [], cols = Math.max(head.length, ...rows.map((r) => r.length)), cw = Math.max(64, Math.min(110, 520 / cols)), rh = 38;
    let b = ''; const all = head.length ? [head, ...rows] : rows, hd = (ri, ci) => !f.plain && ((head.length && ri === 0) || ci === 0);
    all.forEach((r, ri) => r.forEach((c, ci) => {
      b += `<rect x="${ci * cw + 1}" y="${ri * rh + 1}" width="${cw}" height="${rh}" fill="${c === '?' ? '#fff4d9' : hd(ri, ci) ? '#f0f0ee' : '#fff'}" stroke="${INK}" stroke-width="1.2"/>` +
        txt(ci * cw + cw / 2 + 1, ri * rh + rh / 2 + 1, c, { size: 15, bold: hd(ri, ci) || c === '?' });
    }));
    return svg(cols * cw + 2, all.length * rh + 2, b, cols * cw + 2);
  }

  // ── ○ 그래프(2학년) / 막대그래프
  function graph(f, bar) {
    const labels = f.labels || [], vals = (f.values || []).map((v) => num(v)), step = num(f.step, 1), top = Math.max(num(f.max), ...vals.map((v) => Math.ceil(v / step)));
    const cw = 62, rh = bar ? 26 : 30, x0 = 58, y0 = f.ylabel ? 34 : 14, H = top * rh;
    let b = '';
    for (let r = 0; r <= top; r++) {
      b += `<line x1="${x0}" y1="${y0 + H - r * rh}" x2="${x0 + labels.length * cw}" y2="${y0 + H - r * rh}" stroke="${r === 0 ? INK : LINE}" stroke-width="${r === 0 ? 2 : 1}"/>`;
      if (r > 0) b += txt(x0 - 10, y0 + H - r * rh + (bar ? 0 : rh / 2), r * step, { size: 13, anchor: 'end' });
      else if (bar) b += txt(x0 - 10, y0 + H, 0, { size: 13, anchor: 'end' });
    }
    labels.forEach((l, i) => {
      const x = x0 + i * cw;
      b += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + H}" stroke="${LINE}"/>` + txt(x + cw / 2, y0 + H + 18, l, { size: 14, bold: true });
      if (bar) b += `<rect x="${x + 16}" y="${y0 + H - (vals[i] / step) * rh}" width="${cw - 32}" height="${(vals[i] / step) * rh}" fill="${BLUE}" stroke="${INK}" stroke-width="1.5"/>`;
      else for (let k = 0; k < vals[i]; k++) b += `<circle cx="${x + cw / 2}" cy="${y0 + H - k * rh - rh / 2}" r="10" fill="none" stroke="${INK}" stroke-width="2.2"/>`;
    });
    b += `<line x1="${x0 + labels.length * cw}" y1="${y0}" x2="${x0 + labels.length * cw}" y2="${y0 + H}" stroke="${LINE}"/><line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 + H}" stroke="${INK}" stroke-width="2"/>`;
    if (f.ylabel) b += txt(8, 12, f.ylabel, { size: 12, anchor: 'start', fill: SUB });
    return svg(x0 + labels.length * cw + 12, y0 + H + 34, b, x0 + labels.length * cw + 12);
  }

  // ── 작은 물건 하나 (모양·색)
  function token(it, x, y, r = 15) {
    if (typeof it === 'string' || typeof it === 'number') it = { t: String(it) };
    if (it.t !== undefined && !it.s) { const hw = Math.max(r + 3, String(it.t).length * 5.2 + 6); return (it.box === false ? '' : `<rect x="${x - hw}" y="${y - r - 3}" width="${2 * hw}" height="${2 * r + 6}" rx="6" fill="${it.t === '?' ? '#fff4d9' : '#fff'}" stroke="${LINE}"/>`) + txt(x, y, it.t, { size: 17, bold: true }); }
    const c = COLORS[it.c] || it.c || '#fff', st = `fill="${c}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"`;
    let b;
    if (it.s === 'tri') b = `<polygon points="${x},${y - r} ${x + r},${y + r - 2} ${x - r},${y + r - 2}" ${st}/>`;
    else if (it.s === 'sq') b = `<rect x="${x - r + 1}" y="${y - r + 1}" width="${2 * r - 2}" height="${2 * r - 2}" ${st}/>`;
    else if (it.s === 'star') b = `<polygon points="${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => pol(x, y, i % 2 ? r * 0.45 : r + 1, i * 36).join(',')).join(' ')}" ${st}/>`;
    else if (it.s === 'heart') b = `<path d="M${x},${y + r - 2} C${x - 2 * r},${y - 4} ${x - r * 0.6},${y - r - 4} ${x},${y - r * 0.35} C${x + r * 0.6},${y - r - 4} ${x + 2 * r},${y - 4} ${x},${y + r - 2} Z" ${st}/>`;
    else b = `<circle cx="${x}" cy="${y}" r="${r - 1}" ${st}/>`;
    return it.rot ? `<g transform="rotate(${num(it.rot)} ${x} ${y})">${b}</g>` : b;
  }
  // 무늬·수 배열 (한 줄, cols 를 주면 여러 줄)
  function sequence(f) {
    const items = f.items || [], cols = num(f.cols, items.length), cw = Math.max(46, ...items.map((it) => (typeof it === 'object' && it.s ? 0 : String(typeof it === 'object' ? it.t ?? '' : it).length * 10.4 + 20))), rows = Math.ceil(items.length / cols);
    return svg(cols * cw + 8, rows * cw + 8, items.map((it, i) => token(it, (i % cols) * cw + cw / 2 + 4, Math.floor(i / cols) * cw + cw / 2 + 4)).join(''), cols * cw + 8);
  }
  // 물건 모음: sets:[{s,c,n}] 을 섞어서 늘어놓음 (seed 로 순서 고정)
  function objects(f) {
    let list = []; (f.sets || []).forEach((s) => { for (let i = 0; i < num(s.n); i++) list.push(s); });
    let seed = num(f.seed, 7); const rnd = () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280);
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return sequence({ items: list, cols: Math.min(list.length, num(f.cols, 8)) });
  }
  // 묶음: per 개씩 groups 묶음
  function groups(f) {
    const per = num(f.per, 3), g = num(f.groups, 2), pc = Math.min(per, 5), pr = Math.ceil(per / pc), bw = pc * 24 + 16, bh = pr * 24 + 16, cols = Math.min(g, 5), rows = Math.ceil(g / cols);
    let b = '';
    for (let i = 0; i < g; i++) {
      const x = (i % cols) * (bw + 10) + 4, y = Math.floor(i / cols) * (bh + 10) + 4;
      b += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="10" fill="#fff" stroke="${INK}" stroke-width="1.8" stroke-dasharray="5 4"/>`;
      for (let k = 0; k < per; k++) b += `<circle cx="${x + 20 + (k % pc) * 24}" cy="${y + 20 + Math.floor(k / pc) * 24}" r="8.5" fill="${f.shade != null ? (i < num(f.shade) ? '#e5534b' : '#fff') : FILL}" stroke="${INK}" stroke-width="1.6"/>`;
    }
    return svg(cols * (bw + 10) + 4, rows * (bh + 10) + 4, b);
  }
  // 수 모형: 천·백·십·일
  function baseten(f) {
    let x = 6, b = ''; const y0 = 6, H = 104;
    for (let i = 0; i < num(f.th); i++, x += 66) b += `<rect x="${x + 8}" y="${y0}" width="52" height="52" fill="#e9c46a" stroke="${INK}" stroke-width="1.5"/><rect x="${x}" y="${y0 + 8}" width="52" height="52" fill="${FILL}" stroke="${INK}" stroke-width="1.5"/>` + txt(x + 26, y0 + 34, '1000', { size: 12, bold: true });
    for (let i = 0; i < num(f.h); i++, x += 58) { b += `<rect x="${x}" y="${y0}" width="50" height="50" fill="${FILL}" stroke="${INK}" stroke-width="1.5"/>`; for (let k = 1; k < 5; k++) b += `<line x1="${x + k * 10}" y1="${y0}" x2="${x + k * 10}" y2="${y0 + 50}" stroke="${INK}" stroke-width=".5"/><line x1="${x}" y1="${y0 + k * 10}" x2="${x + 50}" y2="${y0 + k * 10}" stroke="${INK}" stroke-width=".5"/>`; }
    x += num(f.h) ? 8 : 0;
    for (let i = 0; i < num(f.t); i++, x += 16) { b += `<rect x="${x}" y="${y0}" width="10" height="100" fill="${FILL}" stroke="${INK}" stroke-width="1.5"/>`; for (let k = 1; k < 10; k++) b += `<line x1="${x}" y1="${y0 + k * 10}" x2="${x + 10}" y2="${y0 + k * 10}" stroke="${INK}" stroke-width=".5"/>`; }
    x += num(f.t) ? 8 : 0;
    for (let i = 0; i < num(f.o); i++) b += `<rect x="${x + (i % 5) * 15}" y="${y0 + H - 14 - Math.floor(i / 5) * 15}" width="10" height="10" fill="${FILL}" stroke="${INK}" stroke-width="1.5"/>`;
    x += Math.min(num(f.o), 5) * 15;
    return svg(Math.max(x + 6, 60), H + 12, b, Math.max(x + 6, 60) * 1.4);
  }
  // 수직선
  function numberline(f) {
    const min = num(f.min), max = num(f.max, 10), step = num(f.step, 1), n = Math.round((max - min) / step), S = Math.min(56, 560 / n), x0 = 26, y = 46, W = x0 * 2 + n * S;
    let b = `<line x1="8" y1="${y}" x2="${W - 8}" y2="${y}" stroke="${INK}" stroke-width="2"/>`;
    const hide = new Set((f.hide || []).map(Number));
    for (let i = 0; i <= n; i++) { const v = min + i * step, x = x0 + i * S; b += `<line x1="${x}" y1="${y - 8}" x2="${x}" y2="${y + 8}" stroke="${INK}" stroke-width="2"/>` + (hide.has(v) ? '' : txt(x, y + 24, Math.round(v * 100) / 100, { size: 14 })); }
    (f.marks || []).forEach((m) => { const x = x0 + ((num(m.v) - min) / step) * S; b += `<circle cx="${x}" cy="${y}" r="6" fill="#d2362e"/>` + (m.label ? txt(x, y - 24, m.label, { size: 15, bold: true }) : ''); });
    return svg(W, 84, b, 640);
  }

  // 비교하기: mode length(막대 길이) / area(넓이) / seesaw(무게) / cup(들이)
  function compare(f) {
    const items = f.items || [], mode = f.mode || 'length'; let b = '';
    if (mode === 'length') {
      const max = Math.max(...items.map((i) => num(i.len, 1) + (f.loose ? num(i.off) : 0))), S = 380 / max, rh = 44;
      items.forEach((it, i) => {
        const y = i * rh + 10, w = num(it.len, 1) * S, x0 = 60 + (f.loose ? num(it.off) * S : 0);
        b += txt(24, y + 12, it.label || '', { size: 16, bold: true }) +
          `<rect x="${x0}" y="${y}" width="${w}" height="24" rx="12" fill="${COLORS[it.c] || it.c || FILL}" stroke="${INK}" stroke-width="2"/>`;
      });
      if (!f.loose) b += `<line x1="60" y1="2" x2="60" y2="${items.length * rh + 4}" stroke="${SUB}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
      return svg(460, items.length * rh + 12, b, 520);
    }
    if (mode === 'area') {
      const max = Math.max(...items.map((i) => Math.max(num(i.w, 1), num(i.h, 1)))), S = 110 / max; let x = 8;
      items.forEach((it) => {
        const w = num(it.w, 1) * S, h = num(it.h, 1) * S;
        b += `<rect x="${x}" y="${120 - h}" width="${w}" height="${h}" fill="${COLORS[it.c] || it.c || FILL}" stroke="${INK}" stroke-width="2"/>` + txt(x + w / 2, 140, it.label || '', { size: 16, bold: true });
        if (f.grid) for (let gx = 0; gx < num(it.w); gx++) for (let gy = 0; gy < num(it.h); gy++) b += `<rect x="${x + gx * S}" y="${120 - h + gy * S}" width="${S}" height="${S}" fill="none" stroke="${INK}" stroke-width=".7"/>`;
        x += w + 30;
      });
      return svg(x, 152, b, x + 40);
    }
    if (mode === 'seesaw') {
      const [l, r] = items, tilt = f.heavy === 'left' ? -10 : f.heavy === 'right' ? 10 : 0, c = [180, 90];
      b += `<polygon points="${c[0]},${c[1]} ${c[0] - 20},${c[1] + 40} ${c[0] + 20},${c[1] + 40}" fill="#ccc" stroke="${INK}" stroke-width="2"/>`;
      b += `<g transform="rotate(${tilt} ${c[0]} ${c[1]})"><rect x="${c[0] - 150}" y="${c[1] - 8}" width="300" height="10" rx="4" fill="#b98a5a" stroke="${INK}" stroke-width="2"/>` +
        `<rect x="${c[0] - 140}" y="${c[1] - 50}" width="52" height="42" rx="6" fill="#fff" stroke="${INK}" stroke-width="2"/>` + txt(c[0] - 114, c[1] - 29, l?.label || '', { size: 16, bold: true }) +
        `<rect x="${c[0] + 88}" y="${c[1] - 50}" width="52" height="42" rx="6" fill="#fff" stroke="${INK}" stroke-width="2"/>` + txt(c[0] + 114, c[1] - 29, r?.label || '', { size: 16, bold: true }) + '</g>';
      return svg(360, 140, b, 380);
    }
    // cup: 그릇 모양 (w 너비, h 높이, fill 0~1 물 높이)
    let x = 10;
    items.forEach((it) => {
      const w = num(it.w, 3) * 18, h = num(it.h, 4) * 18, y0 = 130 - h, lv = num(it.water, 0);
      if (lv) b += `<rect x="${x + 2}" y="${130 - h * lv}" width="${w - 4}" height="${h * lv - 2}" fill="#9fd0f5"/>`;
      b += `<path d="M${x},${y0} L${x},130 L${x + w},130 L${x + w},${y0}" fill="none" stroke="${INK}" stroke-width="2.5"/>` + txt(x + w / 2, 146, it.label || '', { size: 16, bold: true });
      x += w + 30;
    });
    return svg(x, 158, b, x + 40);
  }


  // ── 원 (3-2): mark radius|diameter|both|none, label 길이 글자, points 원 위·안 점 표시
  function circle(f) {
    const R = 80, c = 100; let b = `<circle cx="${c}" cy="${c}" r="${R}" fill="#eef4ff" stroke="${INK}" stroke-width="2.5"/>`;
    const m = f.mark || 'radius', L = f.label != null ? String(f.label) : '';
    if (m === 'diameter' || m === 'both') { b += `<line x1="${c - R}" y1="${c}" x2="${c + R}" y2="${c}" stroke="#d2362e" stroke-width="3"/>`; if (m === 'diameter' && L) b += txt(c, c + 16, L, { size: 16, bold: true, fill: '#d2362e' }); }
    if (m === 'radius' || m === 'both') { const [x, y] = pol(c, c, R, f.angle != null ? num(f.angle) : 45); b += `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="${BLUE}" stroke-width="3"/>`; if (L && m === 'radius') { const ang = f.angle != null ? num(f.angle) : 45, [lx, ly] = pol((c + x) / 2, (c + y) / 2, 20, ang + 90); b += `<g stroke="#fff" stroke-width="5" paint-order="stroke">${txt(lx, ly, L, { size: 16, bold: true, fill: BLUE })}</g>`; } }
    if (f.chords) f.chords.forEach((ch) => { const [x1, y1] = pol(c, c, R, ch[0]), [x2, y2] = pol(c, c, R, ch[1]); b += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${SUB}" stroke-width="2"/>` + (ch[2] ? txt((x1 + x2) / 2, (y1 + y2) / 2 - 10, ch[2], { size: 14, bold: true }) : ''); });
    b += `<circle cx="${c}" cy="${c}" r="4" fill="${INK}"/>` + (f.center ? txt(c - 12, c + 14, f.center, { size: 14, bold: true }) : '');
    return svg(200, 200, b, 240);
  }
  // 상자 안에 같은 원 n개를 이어 붙임 (3-2): r 반지름, label 원에 적을 글자, boxlabel 상자 가로 글자
  function circles(f) {
    const n = Math.max(1, num(f.n, 3)), R = Math.min(48, 220 / n), W = n * 2 * R; let b = '';
    if (f.box !== false) b += `<rect x="20" y="10" width="${W}" height="${2 * R}" fill="none" stroke="${INK}" stroke-width="2"/>`;
    for (let i = 0; i < n; i++) { const cx = 20 + R + i * 2 * R; b += `<circle cx="${cx}" cy="${10 + R}" r="${R}" fill="#eef4ff" stroke="${INK}" stroke-width="2"/><circle cx="${cx}" cy="${10 + R}" r="2.5" fill="${INK}"/>`; }
    if (f.label) b += `<line x1="${20 + R}" y1="${10 + R}" x2="${20 + 2 * R}" y2="${10 + R}" stroke="${BLUE}" stroke-width="2.5"/>` + txt(20 + 1.5 * R, 10 + R - 12, f.label, { size: 14, bold: true, fill: BLUE });
    if (f.boxlabel) b += `<line x1="20" y1="${2 * R + 24}" x2="${20 + W}" y2="${2 * R + 24}" stroke="${SUB}" stroke-width="1.5"/><line x1="20" y1="${2 * R + 18}" x2="20" y2="${2 * R + 30}" stroke="${SUB}"/><line x1="${20 + W}" y1="${2 * R + 18}" x2="${20 + W}" y2="${2 * R + 30}" stroke="${SUB}"/>` + txt(20 + W / 2, 2 * R + 40, f.boxlabel, { size: 15, bold: true });
    return svg(W + 40, 2 * R + (f.boxlabel ? 52 : 20), b, W + 80);
  }
  // 그림그래프 (3-2): rows [{label, v}], big 큰 그림 값(기본 10), small 작은 그림 값(기본 1), unit 단위, title
  function pictograph(f) {
    const rows = f.rows || [], big = num(f.big, 10), small = num(f.small, 1), mid = f.mid ? num(f.mid) : 0, rh = 46, lw = 90;
    const icon = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="1.5"/>`;
    let b = '', maxw = 0;
    rows.forEach((row, i) => {
      const y = i * rh + 4; let v = num(row.v), x = lw + 18;
      b += `<rect x="1" y="${y}" width="${lw}" height="${rh}" fill="#f0f0ee" stroke="${INK}" stroke-width="1.2"/>` + txt(lw / 2, y + rh / 2, row.label, { size: 15, bold: true });
      const nb = Math.floor(v / big); v -= nb * big; const nm = mid ? Math.floor(v / mid) : 0; v -= nm * mid; const ns = Math.round(v / small);
      for (let k = 0; k < nb; k++) { b += icon(x, y + rh / 2, 15, '#f2c230'); x += 36; }
      for (let k = 0; k < nm; k++) { b += icon(x, y + rh / 2, 11, '#7fb7e8'); x += 28; }
      for (let k = 0; k < ns; k++) { b += icon(x, y + rh / 2, 7, '#f08a7e'); x += 20; }
      maxw = Math.max(maxw, x);
    });
    const W = Math.max(maxw + 10, 320), H = rows.length * rh + 4;
    b += `<rect x="${lw + 1}" y="4" width="${W - lw - 2}" height="${rows.length * rh}" fill="none" stroke="${INK}" stroke-width="1.2"/>`;
    rows.forEach((_, i) => { if (i) b += `<line x1="${lw}" y1="${i * rh + 4}" x2="${W - 1}" y2="${i * rh + 4}" stroke="${INK}" stroke-width="1.2"/>`; });
    const u = f.unit || '';
    let lg = icon(lw + 20, H + 22, 15, '#f2c230') + txt(lw + 40, H + 22, `${big}${u}`, { size: 14, anchor: 'start' }), lx = lw + 110;
    if (mid) { lg += icon(lx, H + 22, 11, '#7fb7e8') + txt(lx + 16, H + 22, `${mid}${u}`, { size: 14, anchor: 'start' }); lx += 90; }
    lg += icon(lx, H + 22, 7, '#f08a7e') + txt(lx + 14, H + 22, `${small}${u}`, { size: 14, anchor: 'start' });
    return svg(W + 2, H + 44, b + lg, W + 60);
  }

  // 꺾은선그래프 (4-2): labels, values, step, ylabel, min(물결선 아래 생략값)
  function linegraph(f) {
    const labels = f.labels || [], vals = (f.values || []).map((v) => num(v)), step = num(f.step, 1), base = num(f.min, 0), top = Math.ceil((Math.max(...vals) - base) / step) + 1;
    const cw = 60, rh = 26, x0 = 64, y0 = f.ylabel ? 34 : 14, H = top * rh; let b = '';
    for (let r = 0; r <= top; r++) { b += `<line x1="${x0}" y1="${y0 + H - r * rh}" x2="${x0 + labels.length * cw}" y2="${y0 + H - r * rh}" stroke="${r === 0 ? INK : LINE}" stroke-width="${r === 0 ? 2 : 1}"/>`; if (r > 0 || base) b += txt(x0 - 10, y0 + H - r * rh, base + r * step, { size: 13, anchor: 'end' }); }
    if (base) b += `<path d="M${x0 - 6},${y0 + H - 8} l6,-4 l6,4 l6,-4" fill="none" stroke="${INK}" stroke-width="1.5"/>`;
    b += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 + H}" stroke="${INK}" stroke-width="2"/>`;
    const pts = vals.map((v, i) => [x0 + i * cw + cw / 2, y0 + H - ((v - base) / step) * rh]);
    b += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#d2362e" stroke-width="3"/>` + pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="#d2362e"/>`).join('');
    labels.forEach((l, i) => (b += txt(x0 + i * cw + cw / 2, y0 + H + 16, l, { size: 13 })));
    if (f.ylabel) b += txt(x0 - 6, 14, f.ylabel, { size: 13, anchor: 'start' });
    return svg(x0 + labels.length * cw + 10, y0 + H + 30, b);
  }
  // 띠그래프 (6-1): items [{label, p}] (p 는 백분율)
  const PAL = ['#f2c230', '#7fb7e8', '#f08a7e', '#8fd19e', '#c8a2e8', '#f6b26b'];
  function band(f) {
    const items = f.items || [], W = 460; let x = 10, b = '';
    items.forEach((it, i) => { const w = (num(it.p) / 100) * W; b += `<rect x="${x}" y="10" width="${w}" height="56" fill="${PAL[i % 6]}" stroke="${INK}" stroke-width="1.5"/>` + (w > 30 ? txt(x + w / 2, 30, it.label, { size: 13, bold: true }) + txt(x + w / 2, 50, `${it.p}%`, { size: 13 }) : ''); x += w; });
    for (let k = 0; k <= 10; k++) b += `<line x1="${10 + k * W / 10}" y1="70" x2="${10 + k * W / 10}" y2="${k % 5 ? 76 : 80}" stroke="${INK}"/>` + (k % 5 ? '' : txt(10 + k * W / 10, 92, k * 10, { size: 12 }));
    return svg(W + 20, 102, b, 560);
  }
  // 원그래프 (6-1): items [{label, p}]
  function pie(f) {
    const items = f.items || [], c = [110, 110], r = 96; let a = 0, b = '';
    items.forEach((it, i) => { const d = (num(it.p) / 100) * 360, p1 = pol(c[0], c[1], r, a), p2 = pol(c[0], c[1], r, a + d), m = pol(c[0], c[1], r * 0.62, a + d / 2);
      b += `<path d="M${c[0]},${c[1]} L${p1.join(',')} A${r},${r} 0 ${d > 180 ? 1 : 0} 1 ${p2.join(',')} Z" fill="${PAL[i % 6]}" stroke="${INK}" stroke-width="1.5"/>`;
      if (d > 20) b += txt(m[0], m[1] - 8, it.label, { size: 13, bold: true }) + txt(m[0], m[1] + 9, `${it.p}%`, { size: 12 }); a += d; });
    return svg(220, 220, b, 260);
  }
  // 모눈 위 도형 옮기기 (4-1): items [{cells:[[x,y]...], t:'none|r90|r180|r270|fh|fv', label}], n 모눈 크기
  function polymove(f) {
    const n = num(f.n, 4), S = 22, items = f.items || []; let b = '';
    const tf = (x, y, t) => ({ none: [x, y], r90: [n - 1 - y, x], r180: [n - 1 - x, n - 1 - y], r270: [y, n - 1 - x], fh: [n - 1 - x, y], fv: [x, n - 1 - y] }[t || 'none']);
    items.forEach((it, i) => {
      const ox = i * (n * S + 34) + 6;
      for (let gx = 0; gx <= n; gx++) b += `<line x1="${ox + gx * S}" y1="6" x2="${ox + gx * S}" y2="${6 + n * S}" stroke="${LINE}"/>`;
      for (let gy = 0; gy <= n; gy++) b += `<line x1="${ox}" y1="${6 + gy * S}" x2="${ox + n * S}" y2="${6 + gy * S}" stroke="${LINE}"/>`;
      (it.cells || []).forEach(([x, y], k) => { const [X, Y] = tf(x, y, it.t); b += `<rect x="${ox + X * S}" y="${6 + Y * S}" width="${S}" height="${S}" fill="${k === 0 ? '#d2362e' : '#7fb7e8'}" stroke="${INK}" stroke-width="1.2"/>`; });
      if (it.label) b += txt(ox + (n * S) / 2, n * S + 22, it.label, { size: 15, bold: true });
    });
    return svg(items.length * (n * S + 34), n * S + 34, b, items.length * (n * S + 34) * 1.3);
  }

  // ── 프로그램 코드: {type:'code', code:'글자' 또는 ['줄', ...]}. 들여쓰기를 그대로 보여 줌
  const linesOf = (c) => (Array.isArray(c) ? c : String(c ?? '').split('\n')).map(String);
  function code(f) {
    return `<pre class="codebox" role="img" aria-label="프로그램">${linesOf(f.code).map(esc).join('\n')}</pre>`;
  }

  // ── 블록 코드: {type:'blocks', code:['줄', ...], lists:[{name, items}]}
  // 띄어쓰기 2칸 = 안쪽 블록, [이름]=변수·목록 칸, (값)=값 칸, <<조건>>=조건 칸
  const PARTICLE = /^\((?:으|이|을|를|가|은|는)\)/;
  function blockText(s) {
    let i = 0;
    const walk = (end) => {
      let out = '', buf = '';
      const flush = () => { if (buf.trim()) out += `<span>${esc(buf.trim())}</span>`; buf = ''; };
      while (i < s.length) {
        if (end && s.startsWith(end, i)) { i += end.length; flush(); return out; }
        const p = PARTICLE.exec(s.slice(i));
        if (p) { buf += p[0]; i += p[0].length; }
        else if (s.startsWith('<<', i)) { flush(); i += 2; out += `<span class="b-cond">${walk('>>')}</span>`; }
        else if (s[i] === '(') { flush(); i++; out += `<span class="b-val">${walk(')')}</span>`; }
        else if (s[i] === '[') { flush(); i++; out += `<span class="b-var">${walk(']')}</span>`; }
        else buf += s[i++];
      }
      flush();
      return out;
    };
    return walk('');
  }
  const kindOf = (t) => (/했을 때|눌렀을 때|받았을 때|시작되었을 때|^함수 정의하기/.test(t) ? 'hat' : /^만일|^아니면|반복|기다리기$/.test(t) ? 'flow'
    : /정하기$|더하기$|추가하기$|삭제하기$|바꾸기$/.test(t) && !/좌표|크기|모양/.test(t) ? 'data' : /말하기|모양|크기|대답/.test(t) ? 'look' : /움직이기|회전하기|좌표/.test(t) ? 'move' : 'func');
  function blocks(f) {
    const rows = linesOf(f.code).filter((l) => l.trim()).map((l) => ({ d: Math.floor((l.length - l.trimStart().length) / 2), t: l.trim() }));
    let k = 0;
    const tree = (d) => {
      let out = '';
      while (k < rows.length && rows[k].d >= d) {
        const r = rows[k++], kind = kindOf(r.t);
        const inner = k < rows.length && rows[k].d > r.d ? `<div class="b-in">${tree(r.d + 1)}</div>` : '';
        out += `<div class="b ${kind}${inner ? ' wrap-b' : ''}"><div class="b-line">${blockText(r.t)}</div>${inner}</div>`;
      }
      return out;
    };
    const lists = (f.lists || []).map((L) => `<div class="b-list"><b>${esc(L.name)}</b>${(L.items || []).map((x, n) => `<span><i>${n + 1}</i>${esc(x)}</span>`).join('')}</div>`).join('');
    return `<div class="blockbox">${lists}${tree(0)}</div>`;
  }

  // ── 순서도: {type:'flow', steps:[...]}
  // '시작'·'끝' 둥근 칸, 'in:글'·'out:글' 입출력 칸, '글' 처리 칸, {if, yes, no} 선택, {while, do} 반복
  function flow(f) {
    const G = 24, H = 38, F = 14;
    const tw = (s) => [...String(s)].reduce((a, c) => a + (/[ -~]/.test(c) ? 8 : 14), 0);
    const line = (pts, arrow = true) => `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${INK}" stroke-width="1.6"${arrow ? ' marker-end="url(#fa)"' : ''}/>`;
    // 각 조각: l·r = 가운데 줄에서 왼쪽·오른쪽으로 차지하는 폭, h = 높이, draw(x, y) = 가운데 x, 위 y 에 그리기
    const box = (t) => {
      const io = /^(in|out):/.exec(t), s = t.replace(/^(in|out):/, ''), end = s === '시작' || s === '끝', w = Math.max(76, tw(s) + (io ? 48 : 28)) / 2;
      return { l: w, r: w, h: H, draw: (x, y) => (io
        ? `<polygon points="${x - w + 12},${y} ${x + w},${y} ${x + w - 12},${y + H} ${x - w},${y + H}" fill="#eaf3ff" stroke="${INK}" stroke-width="1.6"/>`
        : `<rect x="${x - w}" y="${y}" width="${w * 2}" height="${H}" rx="${end ? H / 2 : 3}" fill="${end ? '#f1efe8' : '#fff'}" stroke="${INK}" stroke-width="1.6"/>`) + txt(x, y + H / 2 + 1, s, { size: F }) };
    };
    const dia = (t) => { const w = tw(t) / 2 + 34, h = 56; return { w, h, draw: (x, y) => `<polygon points="${x},${y} ${x + w},${y + h / 2} ${x},${y + h} ${x - w},${y + h / 2}" fill="#fff6dc" stroke="${INK}" stroke-width="1.6"/>` + txt(x, y + h / 2 + 1, t, { size: F }) }; };
    const seq = (steps) => {
      const ps = (steps || []).map(node);
      return { l: Math.max(10, ...ps.map((p) => p.l)), r: Math.max(10, ...ps.map((p) => p.r)), h: ps.reduce((a, p) => a + p.h, 0) + Math.max(0, ps.length - 1) * G, n: ps.length,
        draw: (x, y) => ps.map((p, i) => { const s = (i ? line([[x, y - G], [x, y]]) : '') + p.draw(x, y); y += p.h + G; return s; }).join('') };
    };
    const node = (s) => {
      if (typeof s !== 'object') return box(String(s));
      if (s.if !== undefined) {
        const d = dia(s.if), Y = seq(s.yes), N = seq(s.no), dl = Math.max(d.w + 26, Y.r + 12), dr = Math.max(d.w + 54, N.l + 12), top = d.h / 2 + 30, bh = Math.max(Y.h, N.h), h = top + bh + 20;
        return { l: dl + Y.l, r: dr + N.r, h, draw: (x, y) => {
          const m = y + d.h / 2, xl = x - dl, xr = x + dr, b = y + top;
          return d.draw(x, y) + line([[x - d.w, m], [xl, m], [xl, Y.n ? b : y + h]], !!Y.n) + line([[x + d.w, m], [xr, m], [xr, N.n ? b : y + h]], !!N.n)
            + (Y.n ? Y.draw(xl, b) + line([[xl, b + Y.h], [xl, y + h]], false) : '') + (N.n ? N.draw(xr, b) + line([[xr, b + N.h], [xr, y + h]], false) : '')
            + line([[xl, y + h], [xr, y + h]], false) + txt(x - d.w - 6, m - 10, '예', { size: 13, bold: true, anchor: 'end' }) + txt(x + d.w + 6, m - 10, '아니요', { size: 13, bold: true, anchor: 'start' });
        } };
      }
      const d = dia(s.while), B = seq(s.do), w = Math.max(d.w, B.l), wr = Math.max(d.w, B.r), h = d.h + G + 8 + B.h + 34;
      return { l: w + 24, r: wr + 40, h, draw: (x, y) => {
        const m = y + d.h / 2, b = y + d.h + G + 8, lx = x - w - 18, rx = x + wr + 28, e = b + B.h;
        return d.draw(x, y) + line([[x, y + d.h], [x, b]]) + B.draw(x, b) + line([[x, e], [x, e + 12], [lx, e + 12], [lx, y - 11], [x - 2, y - 11]])
          + line([[x + d.w, m], [rx, m], [rx, y + h - 6], [x, y + h - 6], [x, y + h]], false) + txt(x + 14, y + d.h + 12, '예', { size: 13, bold: true }) + txt(x + d.w + 22, m - 10, '아니요', { size: 13, bold: true });
      } };
    };
    const g = seq(f.steps);
    return svg(Math.ceil(g.l + g.r + 16), Math.ceil(g.h + 16), `<defs><marker id="fa" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="${INK}"/></marker></defs>` + g.draw(g.l + 8, 8));
  }

  const DRAW = { code, blocks, flow, linegraph, band, pie, polymove, circle, circles, pictograph, compare, clock, ruler, shapes, rect: rectdim, fraction, table, dotgraph: (f) => graph(f, false), bargraph: (f) => graph(f, true), sequence, objects, groups, baseten, numberline };
  window.renderFigure = (f) => { try { return f && DRAW[f.type] ? `<div class="figure-wrap">${DRAW[f.type](f)}</div>` : ''; } catch { return ''; } };
  window.FIGURE_TYPES = Object.keys(DRAW);
})();
