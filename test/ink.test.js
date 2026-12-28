import test from 'node:test'; import assert from 'node:assert/strict'
import { recognize, stretch } from '../src/ink/recognize.js'
import { Smoother, simplify, outline, eraseStroke, strokeDistance, widthFor } from '../src/ink/stroke.js'
// Repeatable hand-like drawing: wobble, rounded corners, overshoot, a gap where the loop should close.
export const rng = s => () => ((s = Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5 | 0) >>> 0) / 4294967296
export function draw(v, { seed = 1, wobble = 0.012, closed = true, gap = 0.03, round = 0.06, loose = 0.035 } = {}) {
  const r = rng(seed), w = v.map(q => [...q]), xs = v.map(q => q[0]), ys = v.map(q => q[1]), S = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  w.forEach(q => { q[0] += (r() - 0.5) * S * loose; q[1] += (r() - 0.5) * S * loose }); if (closed) w.push([w[0][0] + (r() - 0.5) * S * gap * 2, w[0][1] + (r() - 0.5) * S * gap * 2])
  const out = []; for (let k = 1; k < w.length; k++) { const a = w[k - 1], b = w[k], n = 24, ph = r() * 6; for (let j = 0; j < n; j++) { const t = j / n, o = Math.sin(t * Math.PI) * Math.sin(t * 5 + ph) * S * wobble, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; out.push([a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / l * o, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / l * o]) } }
  out.push(w.at(-1)); const m = Math.round(24 * round); return out.map((q, k) => { let x = 0, y = 0, c = 0; for (let j = Math.max(0, k - m); j <= Math.min(out.length - 1, k + m); j++) { x += out[j][0]; y += out[j][1]; c++ } return [x / c, y / c] })
}
const oval = (a, b, t = 0, { seed = 1, turn = 1.03, wob = 0.03 } = {}) => { const r = rng(seed), p = r() * 6, q = r() * 6; return Array.from({ length: 90 }, (_, k) => { const u = k / 89 * Math.PI * 2 * turn + p, s = 1 + wob * Math.sin(u * 2 + q) + wob * 0.6 * Math.sin(u * 3 + p), x = Math.cos(u) * a * s, y = Math.sin(u) * b * s; return [200 + x * Math.cos(t) - y * Math.sin(t), 200 + x * Math.sin(t) + y * Math.cos(t)] }) }
const spin = (v, d) => v.map(([x, y]) => [200 + (x - 200) * Math.cos(d) - (y - 200) * Math.sin(d), 200 + (x - 200) * Math.sin(d) + (y - 200) * Math.cos(d)])
const reg = (n, r, t = -90) => Array.from({ length: n }, (_, k) => [200 + r * Math.cos((t + k * 360 / n) * Math.PI / 180), 200 + r * Math.sin((t + k * 360 / n) * Math.PI / 180)])
const SEEDS = Array.from({ length: 60 }, (_, k) => k * 7919 + 13)
const rate = (f, want) => { const got = {}; let n = 0; for (const s of SEEDS) { const r = recognize(f(s)), k = r ? r.kind + (r.square ? '□' : r.circle ? '○' : '') + (r.kind === 'polygon' ? r.points.length : '') : 'none'; got[k] = (got[k] || 0) + 1; if (want(r)) n++ } return { ok: n / SEEDS.length, got } }
const CASES = {
  'line, almost level': [s => draw([[50, 100], [350, 108]], { seed: s, closed: false }), r => r?.kind === 'line'],
  'line at 30°': [s => draw([[50, 100], [310, 250]], { seed: s, closed: false }), r => r?.kind === 'line'],
  'square': [s => draw([[100, 100], [220, 100], [220, 220], [100, 220]], { seed: s }), r => r?.kind === 'rect' && r.square],
  'rectangle': [s => draw([[100, 100], [320, 100], [320, 210], [100, 210]], { seed: s }), r => r?.kind === 'rect' && !r.square],
  'tilted rectangle': [s => draw(spin([[100, 150], [300, 150], [300, 250], [100, 250]], 0.5), { seed: s }), r => r?.kind === 'polygon' && r.points.length === 4],
  'diamond': [s => draw([[200, 100], [270, 200], [200, 300], [130, 200]], { seed: s }), r => r?.kind === 'polygon' && r.points.length === 4],
  'triangle': [s => draw([[200, 90], [300, 260], [100, 260]], { seed: s }), r => r?.kind === 'polygon' && r.points.length === 3],
  'right triangle': [s => draw([[100, 100], [280, 250], [100, 250]], { seed: s }), r => r?.kind === 'polygon' && r.points.length === 3],
  'pentagon': [s => draw(reg(5, 110), { seed: s, wobble: 0.006 }), r => r?.kind === 'polygon' && r.points.length === 5],
  'hexagon': [s => draw(reg(6, 110, 0), { seed: s, wobble: 0.005, round: 0.04 }), r => r?.kind === 'polygon' && r.points.length === 6],
  'circle': [s => oval(90, 90, 0, { seed: s }), r => r?.kind === 'ellipse' && r.circle],
  'circle, short of closing': [s => oval(90, 90, 0, { seed: s, turn: 0.95 }), r => r?.kind === 'ellipse' && r.circle],
  'ellipse': [s => oval(130, 70, 0.04, { seed: s }), r => r?.kind === 'ellipse' && !r.circle],
  'tilted ellipse': [s => oval(130, 60, 0.7, { seed: s, wob: 0.02 }), r => r?.kind === 'curve'],
  'arrow, small head': [s => draw([[100, 300], [100, 140], [93, 151], [100, 140], [108, 152]], { seed: s, closed: false, wobble: 0.004, round: 0, loose: 0.015 }), r => r?.kind === 'arrow'],
  'arrow': [s => draw([[100, 200], [300, 200], [265, 175], [300, 200], [265, 225]], { seed: s, closed: false, wobble: 0.006, round: 0.03 }), r => r?.kind === 'arrow']
}
for (const [name, [f, want]] of Object.entries(CASES)) test('shape: ' + name, () => { const r = rate(f, want); assert.ok(r.ok >= 0.95, `${Math.round(r.ok * 100)}% ${JSON.stringify(r.got)}`) })
test('shape: rougher drawings still land, or are left alone', () => { const bad = {}; for (const [n, [v, want]] of Object.entries({ rectangle: [[[100, 100], [320, 100], [320, 210], [100, 210]], ['rect']], triangle: [[[200, 90], [300, 260], [100, 260]], ['polygon']], line: [[[50, 100], [350, 104]], ['line']] })) { const r = rate(s => draw(v, { seed: s, wobble: 0.03, gap: 0.05, closed: n !== 'line' }), r => want.includes(r?.kind)); bad[n] = r; assert.ok(r.ok > 0.8, n + JSON.stringify(r.got)) } })
test('handwriting is left alone', () => {
  const wave = Array.from({ length: 80 }, (_, k) => [50 + k * 2 - Math.sin(k / 3) * 14, 100 + Math.cos(k / 3) * 14]), s = Array.from({ length: 50 }, (_, k) => [100 + Math.sin(k / 8) * 20, 100 + k]), six = Array.from({ length: 80 }, (_, k) => { const t = k / 79 * 8; return [100 + Math.cos(t) * (6 + k * 0.4), 100 + Math.sin(t) * (6 + k * 0.4)] }), arc = Array.from({ length: 40 }, (_, k) => [100 + 60 * Math.cos(k / 39 * 2), 100 + 60 * Math.sin(k / 39 * 2)])
  for (const [n, p] of Object.entries({ wave, s, six, arc })) assert.equal(recognize(p), null, n); assert.equal(recognize(oval(6, 6), { min: 30 }), null)
})
test('held corner becomes a clean L', () => { const r = recognize(draw([[100, 100], [103, 220], [240, 223]], { closed: false, wobble: 0.004, round: 0.03 }), { hold: true }); assert.equal(r?.kind, 'polyline'); assert.equal(r.points[0][0], r.points[1][0]); assert.equal(r.points[1][1], r.points[2][1]) })
test('stroke: smooth, compact, erasable', () => {
  const s = new Smoother({ steady: 0.4 }); for (let k = 0; k <= 200; k++) s.add(k, 50 + Math.sin(k / 15) * 20 + (k % 2 ? 0.4 : -0.4), widthFor(3, 0.2 + k / 300, 0.8)); const raw = s.finish(), p = simplify(raw)
  assert.ok(p.length < raw.length / 2, `${raw.length} → ${p.length}`); assert.ok(p.at(-1)[2] > p[0][2] * 1.5); for (const q of raw) assert.ok(strokeDistance(p, q[0], q[1]) < 0.1)
  assert.ok(outline(p).length >= 1); const cut = eraseStroke(p, [[100, 0], [100, 100]], 6); assert.equal(cut.length, 2); assert.equal(eraseStroke(p, [[400, 0]], 6), null)
})
test('a held shape resizes from where the pen rests', () => {
  const near = (a, b) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 0.01, `${a} ≠ ${b}`)), sq = { kind: 'rect', square: true, rect: [100, 100, 200, 200] }, box = { kind: 'rect', rect: [100, 100, 300, 200] }, o = { kind: 'ellipse', circle: true, rect: [100, 100, 200, 200] }
  near(stretch(sq, [200, 200], [230, 250]).rect, [100, 100, 250, 250]); near(stretch(sq, [100, 100], [100, 60]).rect, [60, 60, 200, 200]); near(stretch(box, [300, 200], [350, 180]).rect, [100, 100, 350, 180])
  near(stretch(o, [150, 100], [150, 60]).rect, [80, 60, 220, 200]); near(stretch(o, [150, 200], [150, 180]).rect, [110, 100, 190, 180]); const r = stretch(o, [200, 150], [200, 190]).rect; assert.ok(r[2] - r[0] > 135); near([r[2] - r[0]], [r[3] - r[1]])
  const t = stretch({ kind: 'polygon', points: [[150, 100], [200, 200], [100, 200]] }, [150, 100], [150, 50]); near(t.points[0], [150, 50]); near(t.points[1], [200, 200]); const tiny = stretch(sq, [200, 200], [-900, -900]).rect; assert.ok(tiny[2] - tiny[0] >= 8)
})
test('circles drawn like people draw them become circles, in every mode', () => {
  const mk = (seed, { n = 60, over = 0.1, egg = 0.16, wob = 0.05, hook = 0 }) => { const r = rng(seed * 101 + 7); r(); r(); const R = 15 + r() * 55, st = r() * 6.28, tilt = r() * 3, a = 1 - r() * egg, ph = r() * 6, sm = new Smoother({ steady: 0.3, step: 0.8, min: 0.25 }), at = (t, q) => { const x = Math.cos(t) * q, y = Math.sin(t) * q * a; return [200 + x * Math.cos(tilt) - y * Math.sin(tilt), 200 + x * Math.sin(tilt) + y * Math.cos(tilt), 1] }; if (hook) sm.add(...at(st - 0.2, R * (1 + hook))); for (let k = 0; k <= n; k++) { const t = st + (Math.PI * 2 + over) * k / n; sm.add(...at(t, R * (1 + wob * Math.sin(t * 2 + ph) * 0.6 + (r() - 0.5) * wob))) } return sm.finish() }
  for (const [name, o] of Object.entries({ slow: {}, fast: { n: 11 }, hooked: { hook: 0.2 }, 'far past the start': { over: 1.9 }, 'not closed': { over: -0.6 }, 'twice round': { n: 80, over: 6.4 } })) for (const mode of ['basic', 'quads', 'all']) { const bad = SEEDS.filter(s => !recognize(mk(s, o), { mode, min: 30 })?.circle).length; assert.ok(bad <= 2, `${name} in ${mode}: ${bad} of ${SEEDS.length} missed`) }
  assert.equal(recognize(oval(80, 45), { mode: 'basic' }).circle, false, 'an oval stays an oval')
})
test('straightening modes limit what is touched', () => {
  const side = v => v.flatMap((a, k) => { const b = v[(k + 1) % v.length]; return Array.from({ length: 24 }, (_, j) => [a[0] + (b[0] - a[0]) * j / 24 + Math.sin(j * 1.9 + k) * 0.8, a[1] + (b[1] - a[1]) * j / 24 + Math.cos(j * 2.3 + k) * 0.8]) }), arrow = [[0, 0], [100, 0], [82, -12], [100, 0], [82, 12]].flatMap((a, k, l) => k ? Array.from({ length: 20 }, (_, j) => [l[k - 1][0] + (a[0] - l[k - 1][0]) * j / 20, l[k - 1][1] + (a[1] - l[k - 1][1]) * j / 20]) : []).concat([[82, 12]])
  const D = { line: Array.from({ length: 40 }, (_, k) => [k * 4, Math.sin(k) * 1.2]), circle: Array.from({ length: 80 }, (_, k) => [Math.cos(k / 12.6) * 50, Math.sin(k / 12.6) * 50]), box: side([[0, 0], [120, 0], [120, 70], [0, 70]]), tilted: side([[0, 40], [100, 0], [128, 70], [28, 110]]), triangle: side([[60, 0], [130, 100], [0, 90]]), trapezoid: side([[40, 0], [110, 0], [160, 80], [0, 80]]), slanted: side([[50, 0], [170, 0], [120, 80], [0, 80]]), pentagon: side(Array.from({ length: 5 }, (_, k) => [Math.sin(k * 1.2566) * 60, -Math.cos(k * 1.2566) * 60])), arrow }
  const got = mode => Object.keys(D).filter(k => recognize(D[k], { mode })).join(' ')
  assert.equal(got('lines'), 'line'); assert.equal(got('basic'), 'line circle box tilted triangle'); assert.equal(got('quads'), 'line circle box tilted triangle trapezoid slanted'); assert.equal(got('all'), Object.keys(D).join(' ')); assert.equal(got(undefined), got('all'))
})
