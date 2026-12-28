/* Reads simple handwritten maths into LaTeX without any help from outside: digits, common letters, operators,
   fractions, powers, indices and roots. Each symbol is compared with sample drawings as a cloud of points, so the
   order and direction of the strokes do not matter. */
const H = Math.hypot, N = 32
const arc = (cx, cy, rx, ry, a, b, n = 16) => Array.from({ length: n + 1 }, (_, k) => { const t = (a + (b - a) * k / n) * Math.PI / 180; return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry] })
// Samples as strokes in any box; y goes down. Several per symbol cover the usual ways of writing it.
const T = {
  0: [[arc(5, 7, 4, 7, -90, 270, 24)], [arc(5, 5, 5, 5, -80, 285, 24)]], 1: [[[[5, 0], [5, 14]]], [[[2, 4], [5, 0], [5, 14]]], [[[2, 4], [5, 0], [5, 14]], [[2, 14], [8, 14]]]],
  2: [[[...arc(4.5, 4, 4, 4, -170, 30), [0, 14], [9, 14]]], [[...arc(4.5, 4, 4, 4, -180, 45), [1, 13], ...arc(1.5, 12, 1.5, 1.5, 180, 0, 6), [5, 13.5], [9, 13]]]], 3: [[[...arc(4, 3.5, 3.6, 3.5, -150, 90), ...arc(4, 10.3, 4.2, 3.7, -90, 150)]], [[[0, 0], [8, 0], [4, 5], ...arc(4, 9.7, 4.2, 4.3, -90, 150)]]],
  4: [[[[5, 0], [0, 9], [9, 9]], [[7, 4], [7, 14]]], [[[1, 0], [0, 7], [8, 7]], [[8, 0], [8, 14]]], [[[7, 14], [7, 0], [0, 9], [10, 9]]]], 5: [[[[8, 0], [1, 0], [1, 6], ...arc(4, 9.5, 4.2, 4.5, -120, 140)]], [[[1, 0], [1, 6], ...arc(4, 9.5, 4.2, 4.5, -120, 140)], [[1, 0], [8, 0]]]],
  6: [[[[6, 0], [2, 5], ...arc(4.2, 9.7, 4, 4.3, 190, -170)]], [[[5, 0], [1, 6], [0, 10], ...arc(4, 10.4, 3.8, 3.5, 170, -190)]]], 7: [[[[0, 0], [8, 0], [3, 14]]], [[[0, 0], [8, 0], [3, 14]], [[2, 7], [8, 7]]]],
  8: [[[...arc(4.5, 3.4, 3.4, 3.4, 60, -240), ...arc(4.5, 10.3, 4, 3.7, -120, 240, 22), [6.4, 6.2]]], [arc(4.5, 3.4, 3.3, 3.4, -90, 270), arc(4.5, 10.4, 4, 3.6, -90, 270)], [[[8, 2], ...arc(4.5, 3, 3.5, 3, -30, -200), [7.5, 9], ...arc(4.5, 10.5, 3.6, 3.5, 0, 200), [8, 2]]]], 9: [[[...arc(4, 4, 3.8, 4, 0, -360, 22), [8, 4], [7, 14]]], [[...arc(4, 4, 3.8, 4, -20, -340, 22), [7.8, 3], [7.8, 10], ...arc(4.4, 10.4, 3.4, 3.4, 0, 130, 8)]]],
  x: [[[[0, 0], [8, 8]], [[8, 0], [0, 8]]], [[[0, 1], ...arc(1, 4, 3, 4, -70, 80, 8)], [[8, 1], ...arc(7.4, 4, 3, 4, -110, -260, 8)]]], y: [[[[0, 0], [4, 7]], [[8, 0], [1, 14]]], [[[0, 0], [1, 5], [4, 7], [7, 5], [8, 0], [8, 10], ...arc(4.4, 10.6, 3.6, 3.2, 0, 150, 8)]]],
  z: [[[[0, 0], [8, 0], [0, 9], [8, 9]]]], a: [[[[8, 1], ...arc(4, 4.5, 4, 4.4, -40, -340, 20), [8, 0], [8, 8], [9.5, 9]]], [[...arc(4, 4.5, 4, 4.4, -30, -330, 20)], [[8, 0], [8, 9]]]], b: [[[[0, 0], [0, 14], [0, 10], ...arc(3.6, 10, 3.6, 4, 180, 530, 20)]]], c: [[arc(4.4, 4.5, 4.4, 4.5, -45, -315)]], n: [[[[0, 0], [0, 9], [0, 4], ...arc(3.5, 3.5, 3.5, 3.4, 180, 360, 10), [7, 9]]]],
  t: [[[[4, 0], [4, 11], [7, 13]], [[0, 4], [8, 4]]]], k: [[[[0, 0], [0, 14]], [[6, 5], [0, 10], [6, 14]]]], '+': [[[[4, 0], [4, 8]], [[0, 4], [8, 4]]]], '-': [[[[0, 0], [10, 0]]]], '/': [[[[6, 0], [0, 14]]]],
  '(': [[arc(5, 7, 4, 8, -110, -250, 12)]], ')': [[arc(0, 7, 4, 8, -70, 70, 12)]], '\\pi ': [[[[0, 0], [10, 0]], [[3, 0], [2, 9]], [[7, 0], [7, 8], [9, 9]]], [[[0, 1], [2, 0], [10, 0]], [[3, 0], [2, 9]], [[7, 0], [7.5, 9]]]], '\\theta ': [[arc(4, 7, 4, 7, -90, 270, 24), [[0, 7], [8, 7]]]], '\\alpha ': [[[[10, 0], [6, 7], ...arc(3.5, 4.5, 3.5, 4.2, 50, 310), [10, 9]]]],
  '<': [[[[8, 0], [0, 5], [8, 10]]]], '>': [[[[0, 0], [8, 5], [0, 10]]]], '\\int ': [[[...arc(7, 2, 2, 2, 0, -180, 8), [4, 16], ...arc(2, 16, 2, 2, 0, 180, 8)]]], '\\sum ': [[[[8, 0], [0, 0], [5, 6], [0, 12], [8, 12]]]], '\\sqrt': [[[[0, 6], [2, 5], [5, 12], [9, 0], [26, 0]]], [[[0, 6], [3, 12], [6, 0], [16, 0]]], [[[0, 6], [2, 5], [5, 12], [9, 0], [44, 0]]]], '\\infty ': [[[...arc(4, 4, 4, 3.6, 30, 330, 16), ...arc(12, 4, 4, 3.6, -150, 150, 16), [7.4, 5.6]]]]
}
const boxOf = s => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const l of s) for (const [x, y] of l) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y } return [a, b, c, d] }
function cloud(strokes) { // equally spaced points over all strokes, centred, scaled by the longer side; each with its direction
  const len = strokes.map(s => { let l = 0; for (let k = 1; k < s.length; k++) l += H(s[k][0] - s[k - 1][0], s[k][1] - s[k - 1][1]); return l }), all = len.reduce((a, b) => a + b, 0) || 1, out = []
  strokes.forEach((s, i) => { const n = Math.max(2, Math.round(N * len[i] / all)); let j = 1, at = 0; for (let k = 0; k < n; k++) { const want = len[i] * k / (n - 1 || 1); while (j < s.length - 1) { const l = H(s[j][0] - s[j - 1][0], s[j][1] - s[j - 1][1]); if (at + l >= want) break; at += l; j++ } const a = s[j - 1], b = s[j] ?? a, l = H(b[0] - a[0], b[1] - a[1]) || 1, t = Math.max(0, Math.min(1, (want - at) / l)); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l]) } })
  const [x0, y0, x1, y1] = boxOf([out]), s = Math.max(x1 - x0, y1 - y0) || 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; return { p: out.map(q => [(q[0] - cx) / s, (q[1] - cy) / s, q[2], q[3]]), w: (x1 - x0) / s, h: (y1 - y0) / s, n: strokes.length }
}
const LIB = Object.entries(T).flatMap(([c, l]) => l.map(s => ({ c, ...cloud(s) })))
const far = (a, b) => { let s = 0; for (const p of a) { let m = 9; for (const q of b) { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + 0.035 * (1 - Math.abs(p[2] * q[2] + p[3] * q[3])); if (d < m) m = d } s += Math.sqrt(m) } return s / a.length }
export function symbol(strokes) { // best guesses first
  const q = cloud(strokes), best = new Map(); for (const t of LIB) { const d = far(q.p, t.p) + far(t.p, q.p) + Math.abs(q.w - t.w) * 0.16 + Math.abs(q.h - t.h) * 0.16 + (q.n !== t.n ? 0.022 * Math.min(2, Math.abs(q.n - t.n)) : 0); if (d < (best.get(t.c) ?? 9)) best.set(t.c, d) } return [...best].sort((a, b) => a[1] - b[1])
}

function group(strokes) { // strokes that touch or cross belong to one symbol
  const u = boxOf(strokes), big = Math.max(u[3] - u[1], 1), hs = strokes.map(s => { const b = boxOf([s]); return b[3] - b[1] }).filter(h => h > big * 0.12).sort((a, b) => a - b), mid = hs[hs.length >> 1] || big, items = strokes.map(s => ({ s: [s], b: boxOf([s]) }))
  const flat = i => i.s.length === 1 && i.b[3] - i.b[1] < Math.max(4, (i.b[2] - i.b[0]) * 0.28) && i.b[2] - i.b[0] > mid * 0.2, near = (a, b) => { let m = 1e9; for (const p of a.s.flat()) for (const q of b.s.flat()) { const d = H(p[0] - q[0], p[1] - q[1]); if (d < m) m = d } return m }
  const root = i => i.s.length === 1 && symbol(i.s)[0][0] === '\\sqrt' && i.b[2] - i.b[0] > (i.b[3] - i.b[1]) * 0.9
  for (let go = true; go;) { go = false; outer: for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) { const A = items[a], B = items[b], ox = Math.min(A.b[2], B.b[2]) - Math.max(A.b[0], B.b[0]), narrow = Math.min(A.b[2] - A.b[0], B.b[2] - B.b[0]), fa = flat(A), fb = flat(B); if (root(A) || root(B)) continue; if (fa && fb) continue; const d = near(A, B), wideBar = (fa || fb) && ((fa ? A : B).b[2] - (fa ? A : B).b[0]) > ((fa ? B : A).b[2] - (fa ? B : A).b[0]) * 2.2; if (wideBar && d > mid * 0.04) continue; if (d < mid * (ox > narrow * 0.4 ? 0.13 : 0.045)) { A.s.push(...B.s); A.b = boxOf(A.s); items.splice(b, 1); go = true; break outer } } }
  return items.map(i => ({ ...i, bar: flat(i), dot: H(i.b[2] - i.b[0], i.b[3] - i.b[1]) < mid * 0.2 }))
}
const cx = b => (b[0] + b[2]) / 2, cy = b => (b[1] + b[3]) / 2, ht = b => b[3] - b[1]
/* strokes: [[x, y, …], …]. Returns {tex, sure}: sure is from 0 to 1, low when the symbols were hard to tell apart. */
export function toTex(strokes) {
  const all = boxOf(strokes), gap = Math.max(0.5, (all[3] - all[1]) / 60), s = strokes.filter(l => l.length).map(l => l.flatMap((p, k) => { const q = l[k + 1]; if (!q) return [[p[0], p[1]]]; const n = Math.max(1, Math.min(200, Math.ceil(H(q[0] - p[0], q[1] - p[1]) / gap))); return Array.from({ length: n }, (_, j) => [p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n]) })); if (!s.length) return { tex: '', sure: 0 }; const items = group(s); let doubt = 0, count = 0
  for (const i of items) { if (i.dot) { i.c = '.'; continue } if (i.bar) { i.c = '-'; continue } const g = symbol(i.s); i.c = g[0][0]; count++; doubt += Math.min(1, Math.max(0, (g[0][1] - 0.13) / 0.15)) + Math.max(0, 0.25 - (g[1][1] - g[0][1]) * 10) }
  const build = list => {
    if (!list.length) return ''; list = [...list]; const inside = (b, r) => cx(b) > r[0] && cx(b) < r[2] && cy(b) > r[1] && cy(b) < r[3], nodes = []
    for (const r of list.filter(i => i.c === '\\sqrt').sort((a, b) => (b.b[2] - b.b[0]) - (a.b[2] - a.b[0]))) { if (!list.includes(r)) continue; const kids = list.filter(i => i !== r && inside(i.b, r.b)); list = list.filter(i => !kids.includes(i)); r.tex = `\\sqrt{${build(kids)}}` }
    const bars = list.filter(i => i.c === '-' && !i.tex).sort((a, b) => (b.b[2] - b.b[0]) - (a.b[2] - a.b[0]))
    for (const r of bars) { if (!list.includes(r)) continue; const over = i => i !== r && cx(i.b) > r.b[0] - 2 && cx(i.b) < r.b[2] + 2, reach = (r.b[2] - r.b[0]) * 1.6 + 30, up = list.filter(i => over(i) && i.b[3] < r.b[1] + ht(i.b) * 0.3 + 1 && r.b[1] - i.b[3] < reach && cy(i.b) < cy(r.b)), down = list.filter(i => over(i) && i.b[1] > r.b[3] - ht(i.b) * 0.3 - 1 && i.b[1] - r.b[3] < reach && cy(i.b) > cy(r.b)); const w = r.b[2] - r.b[0]
      if (up.length === 1 && up[0].c === '-' && !down.length && up[0].b[2] - up[0].b[0] > w * 0.5 || down.length === 1 && down[0].c === '-' && !up.length && down[0].b[2] - down[0].b[0] > w * 0.5) { const o = up[0] ?? down[0]; list = list.filter(i => i !== o); r.tex = '='; r.b = boxOf([[[r.b[0], r.b[1]], [r.b[2], r.b[3]], [o.b[0], o.b[1]], [o.b[2], o.b[3]]]]); r.flat = true; continue }
      if (up.length === 1 && down.length === 1 && up[0].dot && down[0].dot) { list = list.filter(i => i !== up[0] && i !== down[0]); r.tex = '\\div '; r.flat = true; continue }
      if (up.length && down.length) { list = list.filter(i => !up.includes(i) && !down.includes(i)); r.tex = `\\frac{${build(up)}}{${build(down)}}`; r.b = boxOf([[...up, ...down, r].flatMap(i => [[i.b[0], i.b[1]], [i.b[2], i.b[3]]])]); r.block = true } }
    list.sort((a, b) => a.b[0] - b.b[0]); for (const i of list) nodes.push(i); let out = ''; const flat = i => i.flat || i.c === '-' && !i.block || i.c === '.'
    for (let k = 0; k < nodes.length;) { const n = nodes[k]; let t = n.tex ?? n.c; const base = n; k++; if (t === '.' ) { const p = nodes[k - 2]; t = p && !flat(p) && cy(n.b) < p.b[1] + ht(p.b) * 0.7 ? '\\cdot ' : '.' }
      if (!flat(base) && !/^[+=<>]$/.test(t)) { const sup = [], sub = [], tall = ht(base.b); while (k < nodes.length) { const m = nodes[k], up = m.b[3] < base.b[1] + tall * (base.block ? 0.3 : 0.52) || cy(m.b) < base.b[1] + tall * 0.12, low = !up && ht(m.b) < tall * 0.75 && m.b[1] > base.b[1] + tall * 0.62 && !flat(m) && !/^[)]$/.test(m.c); if (up && !(m.c === '-' && !sup.length && !nodes[k + 1])) sup.push(m); else if (low && !/^[\d(]$/.test(base.c)) sub.push(m); else break; k++ } if (t === '\\int ' || t === '\\sum ') t = t.trim(); if (sub.length) t += `_{${build(sub)}}`; if (sup.length) t += `^{${build(sup)}}`; if (/^\\(int|sum)$/.test(t)) t += ' ' }
      out += t }
    return out.replace(/(\d)x(?=\d)/g, '$1\\times ').replace(/\^\{(\w)\}/g, '^$1').replace(/_\{(\w)\}/g, '_$1')
  }
  const tex = build(items).trim(); return { tex, sure: count ? Math.max(0, 1 - doubt / count) : tex ? 0.8 : 0 }
}
export const SYMBOLS = T
