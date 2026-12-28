// Graphs of functions. A graph is a plain description, so it can be stored with the drawing and changed later.
import { compile, unknowns, evaluate } from '../calc.js'
import { line, shape, rect, dot, words } from './drawing.js'
export const COLORS = ['#1c5fd9', '#e03131', '#2f9e44', '#9c36b5', '#e8590c', '#0c8599']
export const blank = () => ({ fns: [{ src: 'y = x^2 - 3', color: COLORS[0] }], vals: {}, x: [-6, 6], y: [-5, 5], w: 340, h: 260, grid: true, numbers: true, points: false, deg: false, square: false, auto: true })

const norm = s => s.replace(/≤/g, '<=').replace(/≥/g, '>=').trim()
/* What kind of line an expression is: y = f(x), x = f(y), r = f(θ), (x(t), y(t)), an equation in x and y, or an inequality. */
export function parse(src) {
  const s = norm(src); let m
  if ((m = /^\(([^]*)\)$/.exec(s)) && split(m[1]).length === 2) { const [a, b] = split(m[1]); return { kind: 'param', a, b, own: ['t'] } }
  if ((m = /^r\s*=(.*)$/i.exec(s))) return { kind: 'polar', a: m[1].replace(/θ|theta/gi, 't'), own: ['t'] }
  if ((m = /^(?:y|[a-z]\s*\(\s*x\s*\))\s*(<=|>=|<|>|=)(.*)$/i.exec(s)) && !/(^|[^a-z])y([^a-z]|$)/i.test(m[2])) return { kind: m[1] === '=' ? 'fn' : 'area', op: m[1], a: m[2], own: ['x'] }
  if ((m = /^x\s*=(.*)$/i.exec(s)) && !/(^|[^a-z])x([^a-z]|$)/i.test(m[1])) return { kind: 'side', a: m[1], own: ['y'] }
  if ((m = /^(.+?)(<=|>=|<|>|=)(.+)$/.exec(s))) return { kind: 'curve', op: m[2], a: `(${m[1]})-(${m[3]})`, own: ['x', 'y'] }
  return { kind: 'fn', op: '=', a: s, own: ['x'] }
}
function split(s) { const o = ['']; let d = 0; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && !d) o.push(''); else o[o.length - 1] += c } return o }
export function constantsOf(spec) { const all = new Set(); for (const f of spec.fns) try { const p = parse(f.src); for (const q of [p.a, p.b]) if (q) unknowns(q, p.own).forEach(v => all.add(v)) } catch { } return [...all] }

const nice = span => { const p = 10 ** Math.floor(Math.log10(span)), k = span / p; return (k < 1.5 ? 1 : k < 3.5 ? 2 : k < 7.5 ? 5 : 10) * p }
const label = (v, step) => { const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); return (Math.abs(v) < step / 1e6 ? 0 : v).toFixed(Math.min(d, 6)).replace('-', '−') }
const piLabel = v => { const k = Math.round(v / Math.PI * 12); if (!k) return '0'; const g = (a, b) => b ? g(b, a % b) : Math.abs(a), q = g(k, 12), a = Math.abs(k / q), b = 12 / q; return (k < 0 ? '−' : '') + (a === 1 ? '' : a) + 'π' + (b === 1 ? '' : '/' + b) }

// Height that shows the interesting part: ignore the far ends of steep curves.
export function autoY(spec) {
  const v = []; for (const f of spec.fns) { if (f.hidden) continue; let p, fn; try { p = parse(f.src); if (!/^(fn|area)$/.test(p.kind)) continue; fn = compile(p.a, ['x', ...constantsOf(spec)], spec) } catch { continue } for (let k = 0; k <= 200; k++) { const y = fn({ ...spec.vals, x: spec.x[0] + (spec.x[1] - spec.x[0]) * k / 200 }); if (Number.isFinite(y)) v.push(y) } }
  if (v.length < 8) return [-(spec.x[1] - spec.x[0]) / 2 * spec.h / spec.w, (spec.x[1] - spec.x[0]) / 2 * spec.h / spec.w]; v.sort((a, b) => a - b); const q = t => v[Math.round(t * (v.length - 1))]; let a = q(0.04), b = q(0.9), full = [v[0], v.at(-1)]; if (full[1] - full[0] < (b - a) * 2.2 || b - a < 1e-9) [a, b] = full
  a = Math.min(a, 0); b = Math.max(b, 0); if (b - a < 1e-9) { a -= 1; b += 1 } const m = (b - a) * 0.12; return [a - m, b + m]
}

function sample(fn, a, b, px) { // finer where the curve bends or breaks
  const out = [], step = (b - a) / px; let last = null
  for (let k = 0; k <= px; k++) { const x = a + step * k, y = fn(x); if (last && Number.isFinite(y) !== Number.isFinite(last[1])) { let u = last[0], v = x, uy = last[1]; for (let j = 0; j < 24; j++) { const m = (u + v) / 2, my = fn(m); if (Number.isFinite(my) === Number.isFinite(uy)) { u = m; uy = my } else v = m } const e = Number.isFinite(uy) ? u : v; out.push([e, fn(e)]) } out.push([x, y]); last = [x, y] } return out
}
const bisect = (f, a, b) => { let fa = f(a); for (let k = 0; k < 60; k++) { const m = (a + b) / 2, fm = f(m); if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm } else b = m } return (a + b) / 2 }
// Zeros, highest and lowest points, and where two graphs meet.
export function landmarks(spec) {
  const names = constantsOf(spec), out = [], F = []; spec.fns.forEach((f, k) => { if (f.hidden) return; try { const p = parse(f.src); if (p.kind === 'fn') { const g = compile(p.a, ['x', ...names], spec); F.push([k, x => g({ ...spec.vals, x })]) } } catch { } })
  const [a, b] = spec.x, N = 400, h = (b - a) / N, add = (kind, k, x, y) => { if (Number.isFinite(y) && !out.some(p => p.kind === kind && p.k === k && Math.abs(p.x - x) < h * 1.5)) out.push({ kind, k, x: Math.abs(x) < 1e-9 ? 0 : +x.toPrecision(10), y: Math.abs(y) < 1e-9 ? 0 : +y.toPrecision(10) }) }
  const zeros = (g, then) => { let p = g(a); if (p === 0) then(a); for (let j = 1; j <= N; j++) { const x = a + h * j, y = g(x); if (y === 0) then(x); else if (Number.isFinite(p) && Number.isFinite(y) && p !== 0 && Math.sign(p) !== Math.sign(y)) { const z = bisect(g, x - h, x); if (Math.abs(g(z)) < Math.max(1e-6, Math.min(Math.abs(p), Math.abs(y)))) then(z) } p = y } }
  for (const [k, g] of F) { zeros(g, x => add('zero', k, x, 0)); const d = x => (g(x + 1e-5) - g(x - 1e-5)) / 2e-5; zeros(d, x => { const y = g(x), l = g(x - h), r = g(x + h); if (y > l && y > r) add('max', k, x, y); if (y < l && y < r) add('min', k, x, y) }) }
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) zeros(x => F[i][1](x) - F[j][1](x), x => add('meet', F[i][0], x, F[i][1](x)))
  return out.slice(0, 40)
}
export const areaUnder = (spec, k, a, b) => { const p = parse(spec.fns[k].src), g = compile(p.a, ['x', ...constantsOf(spec)], spec), n = 2000, h = (b - a) / n; let s = 0; for (let j = 0; j <= n; j++) s += g({ ...spec.vals, x: a + h * j }) * (j === 0 || j === n ? 1 : j % 2 ? 4 : 2); return s * h / 3 }

export function draw(spec) {
  const { w, h } = spec, names = constantsOf(spec), [x0, x1] = spec.x, items = [], errors = [], pad = 4; let [y0, y1] = spec.auto ? autoY(spec) : spec.y
  if (spec.square) { const u = (x1 - x0) / (w - pad * 2) * (h - pad * 2) / 2, c = (y0 + y1) / 2; y0 = c - u; y1 = c + u }
  const X = x => pad + (x - x0) / (x1 - x0) * (w - pad * 2), Y = y => h - pad - (y - y0) / (y1 - y0) * (h - pad * 2), clampY = y => Math.max(-h, Math.min(h * 2, Y(y)))
  const sx = spec.pi ? [Math.PI / 6, Math.PI / 4, Math.PI / 2, Math.PI, Math.PI * 2, Math.PI * 4].find(s => (x1 - x0) / s <= 9) ?? Math.PI * 8 : nice((x1 - x0) / Math.max(3, w / 48)), sy = nice((y1 - y0) / Math.max(3, h / 38)), axX = Math.max(pad, Math.min(w - pad, X(0))), axY = Math.max(pad, Math.min(h - pad, Y(0))), ticks = (a, b, s) => { const o = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) o.push(Math.abs(v) < s * 1e-6 ? 0 : v); return o }
  if (spec.grid) { for (const v of ticks(x0, x1, sx / 5)) items.push(line([[X(v), pad], [X(v), h - pad]], { stroke: '#e6e9ed', width: 0.4 })); for (const v of ticks(y0, y1, sy / 5)) items.push(line([[pad, Y(v)], [w - pad, Y(v)]], { stroke: '#e6e9ed', width: 0.4 })); for (const v of ticks(x0, x1, sx)) items.push(line([[X(v), pad], [X(v), h - pad]], { stroke: '#cfd4da', width: 0.6 })); for (const v of ticks(y0, y1, sy)) items.push(line([[pad, Y(v)], [w - pad, Y(v)]], { stroke: '#cfd4da', width: 0.6 })) }
  const over = [], cut = p => clip(p, [pad, pad, w - pad, h - pad])
  spec.fns.forEach((f, k) => {
    if (f.hidden || !f.src.trim()) return; const o = { stroke: f.color, width: f.width || 1.8, dash: f.dash ? [5, 3.5] : undefined }
    try {
      const p = parse(f.src), vals = spec.vals, F = q => compile(q, [...p.own, ...names], spec), put = (pts, q = o) => { for (const l of cut(pts)) if (l.length > 1) over.push(line(l, q)) }
      const runs = pts => { const r = [[]]; let a = null; for (const q of pts) { if (!q || !Number.isFinite(q[0]) || !Number.isFinite(q[1]) || a && Math.abs(q[1] - a[1]) > h * 1.2) r.push([]); if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) r.at(-1).push(q); a = q && Number.isFinite(q[1]) ? q : null } return r }
      if (p.kind === 'fn' || p.kind === 'area') {
        const g = F(p.a), at = x => g({ ...vals, x }), from = f.from ?? x0, to = f.to ?? x1, pts = sample(at, Math.max(x0, from), Math.min(x1, to), Math.round(w * 2)).map(([x, y]) => [X(x), clampY(y)]), jump = runs(pts)
        if (p.kind === 'area') { const edge = p.op.includes('>') ? pad : h - pad; for (const r of jump) if (r.length > 1) items.push(shape([[r[0][0], edge], ...r.map(q => [q[0], Math.max(pad, Math.min(h - pad, q[1]))]), [r.at(-1)[0], edge]], { fill: f.color, opacity: 0.14 })); if (!p.op.includes('=')) o.dash = [5, 3.5] }
        if (f.shade) { const [a, b] = f.shade, s = sample(at, a, b, 200).filter(q => Number.isFinite(q[1])).map(([x, y]) => [X(x), Math.max(pad, Math.min(h - pad, Y(y)))]); if (s.length > 1) items.push(shape([[s[0][0], axY], ...s, [s.at(-1)[0], axY]], { fill: f.color, opacity: 0.2 })) }
        for (const r of jump) put(r)
        if (f.tangent !== undefined && Number.isFinite(at(f.tangent))) { const x = f.tangent, y = at(x), m = (at(x + 1e-5) - at(x - 1e-5)) / 2e-5; put([[X(x0), Y(y + m * (x0 - x))], [X(x1), Y(y + m * (x1 - x))]], { stroke: f.color, width: 1, dash: [3, 2.5] }); over.push(dot(X(x), Y(y), 2.6, { fill: f.color })) }
        if (f.derivative) for (const r of runs(sample(x => (at(x + 1e-5) - at(x - 1e-5)) / 2e-5, x0, x1, w).map(([x, y]) => [X(x), clampY(y)]))) put(r, { stroke: f.color, width: 1.2, dash: [2, 2.6] })
      } else if (p.kind === 'side') { const g = F(p.a); for (const r of runs(sample(y => g({ ...vals, y }), y0, y1, h * 2).map(([y, x]) => [X(x), Y(y)]))) put(r) }
      else if (p.kind === 'polar' || p.kind === 'param') { const a = F(p.a), b = p.b && F(p.b), end = p.kind === 'polar' ? spec.deg ? 1080 : Math.PI * 6 : spec.deg ? 720 : Math.PI * 4, s = p.kind === 'param' ? [-end, end] : [0, end], n = 2400, pts = []; for (let j = 0; j <= n; j++) { const t = s[0] + (s[1] - s[0]) * j / n, u = a({ ...vals, t }), r = spec.deg ? t * Math.PI / 180 : t; pts.push(b ? [X(u), Y(b({ ...vals, t }))] : [X(u * Math.cos(r)), Y(u * Math.sin(r))]) } for (const r of runs(pts)) put(r) }
      else { const g = F(p.a), at = (x, y) => g({ ...vals, x, y }), c = contour(at, [x0, x1, y0, y1], Math.round(w / 3), Math.round(h / 3)); for (const [a, b] of c) put([[X(a[0]), Y(a[1])], [X(b[0]), Y(b[1])]]); if (p.op !== '=') { const nx = Math.round(w / 6), ny = Math.round(h / 6), cw = (w - pad * 2) / nx, ch = (h - pad * 2) / ny, less = p.op.includes('<'); for (let j = 0; j < ny; j++) { let s = -1; for (let i = 0; i <= nx; i++) { const on = i < nx && (v => less ? v < 0 : v > 0)(at(x0 + (x1 - x0) * (i + 0.5) / nx, y1 - (y1 - y0) * (j + 0.5) / ny)); if (on && s < 0) s = i; if (!on && s >= 0) { items.push(rect(pad + s * cw, pad + j * ch, (i - s) * cw, ch, { fill: f.color, opacity: 0.14 })); s = -1 } } } } }
    } catch (e) { errors[k] = e.message }
  })
  const ink = '#33373c'; items.push(line([[pad, axY], [w - pad, axY]], { stroke: ink, width: 1 }), line([[axX, h - pad], [axX, pad]], { stroke: ink, width: 1 }), shape([[w - pad, axY], [w - pad - 6, axY - 2.6], [w - pad - 6, axY + 2.6]], { fill: ink }), shape([[axX, pad], [axX - 2.6, pad + 6], [axX + 2.6, pad + 6]], { fill: ink }))
  if (spec.numbers) { const lowX = axY > h - 16, leftY = axX < 24, z = spec.text || 8; for (const v of ticks(x0, x1, sx)) if (v && X(v) > 8 && X(v) < w - 14) items.push(line([[X(v), axY - 2], [X(v), axY + 2]], { stroke: ink, width: 0.8 }), words(spec.pi ? piLabel(v) : label(v, sx), X(v), lowX ? axY - 5 : axY + z + 3, z, { anchor: 'middle', color: '#555b62' })); for (const v of ticks(y0, y1, sy)) if (v && Y(v) > 10 && Y(v) < h - 6) items.push(line([[axX - 2, Y(v)], [axX + 2, Y(v)]], { stroke: ink, width: 0.8 }), words(label(v, sy), leftY ? axX + 5 : axX - 5, Y(v) + z * 0.36, z, { anchor: leftY ? 'start' : 'end', color: '#555b62' })); items.push(words('x', w - pad - 3, axY - 6, 9, { italic: true, anchor: 'end' }), words('y', axX + 6, pad + 9, 9, { italic: true })) }
  items.push(...over)
  const marks = spec.points ? landmarks(spec) : []; for (const p of marks) if (p.y >= y0 && p.y <= y1) { items.push(dot(X(p.x), Y(p.y), 2.6, { fill: '#fff', stroke: spec.fns[p.k].color, width: 1.4 })); const t = `(${+p.x.toFixed(2)}, ${+p.y.toFixed(2)})`.replace(/-/g, '−'); items.push(words(t, Math.min(w - 40, X(p.x) + 5), Math.max(10, Y(p.y) - 5), 7.5, { color: '#33373c' })) }
  if (spec.names) { let y = 14; spec.fns.forEach(f => { if (f.hidden || !f.src.trim()) return; const t = f.src.replace(/\*/g, '·').replace(/-/g, '−').replace(/\^2(?!\d)/g, '²').replace(/\^3(?!\d)/g, '³'); items.push(rect(w - pad - 14 - t.length * 4.6, y - 7, t.length * 4.6 + 14, 11, { fill: '#ffffff', opacity: 0.8 }), line([[w - pad - 10 - t.length * 4.6, y - 2], [w - pad - 2 - t.length * 4.6, y - 2]], { stroke: f.color, width: 2 }), words(t, w - pad - 3, y + 1, 8.5, { anchor: 'end' })); y += 13 }) }
  return { w, h, items: spec.paper === false ? items : [rect(0, 0, w, h, { fill: '#ffffff' }), ...items], errors, marks, view: { x: [x0, x1], y: [y0, y1], pad } }
}
function clip(p, [x0, y0, x1, y1]) { // keep the parts of a line inside the frame
  const out = []; let cur = []; const flush = () => { if (cur.length > 1) out.push(cur); cur = [] }
  for (let k = 1; k < p.length; k++) { const a = p[k - 1], b = p[k], d = [b[0] - a[0], b[1] - a[1]]; let s = 0, e = 1, ok = true; for (const [q, r] of [[-d[0], a[0] - x0], [d[0], x1 - a[0]], [-d[1], a[1] - y0], [d[1], y1 - a[1]]]) { if (q === 0) { if (r < 0) ok = false } else { const t = r / q; if (q < 0) s = Math.max(s, t); else e = Math.min(e, t) } } if (!ok || s > e) { flush(); continue } const u = [a[0] + d[0] * s, a[1] + d[1] * s], v = [a[0] + d[0] * e, a[1] + d[1] * e]; if (!cur.length || s > 0) { flush(); cur.push(u) } cur.push(v); if (e < 1) flush() }
  flush(); return out
}
function contour(f, [x0, x1, y0, y1], nx, ny) { // marching squares
  const v = [], out = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push(f(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny)); const P = (i, j) => [x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny]
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], z = q.map(([a, b]) => v[b * (nx + 1) + a]); if (z.some(t => !Number.isFinite(t))) continue; const hit = []; for (let k = 0; k < 4; k++) { const a = z[k], b = z[(k + 1) % 4]; if (a > 0 !== b > 0 && Math.abs(a - b) < 1e9) { const t = a / (a - b), u = P(...q[k]), w = P(...q[(k + 1) % 4]); hit.push([u[0] + (w[0] - u[0]) * t, u[1] + (w[1] - u[1]) * t]) } } if (hit.length === 2) out.push(hit); if (hit.length === 4) out.push([hit[0], hit[1]], [hit[2], hit[3]]) }
  return out
}
export { evaluate }
