import test from 'node:test'; import assert from 'node:assert/strict'
import { api, reopen } from './helpers.js'
import { SHAPES, build, iconOf } from '../src/ink/shapes.js'; import { isScribble } from '../src/ink/scribble.js'; import { dashFor, lineOf, LINES } from '../src/ink/lines.js'
import { nib, grain, PENS } from '../src/ink/stroke.js'; import { scaleOf, sayLength, sayArea, sayWidth, toPt, fromPt, isActual, ratioOf } from '../src/ink/units.js'
const ok = assert.ok, eq = assert.equal, L = d => api.layer({ doc: d, page: 0 }), add = (d, annot) => api.addAnnot({ doc: d, page: 0, annot }).result
const dark = (d, r) => { const q = api.render({ doc: d, page: 0, scale: 2, clip: r.map(v => Math.round(v * 2)) }); let n = 0; for (let k = 0; k < q.data.length; k += 4) if (q.data[k] + q.data[k + 1] + q.data[k + 2] < 500) n++; return n }
const zig = (x, y, w, h, n) => Array.from({ length: n * 8 + 1 }, (_, k) => { const t = k / 8, i = Math.floor(t), f = t - i; return [x + w * t / n, y + h * (i % 2 ? 1 - f : f), 1.4] }), wave = (x, y, n = 30) => Array.from({ length: n }, (_, k) => [x + k * 2, y + Math.sin(k / 2) * 5, 1.4])

test('every shape stays in its box, both ways round, and has a picture', () => {
  eq(new Set(SHAPES.map(s => s.id)).size, SHAPES.length); for (const s of SHAPES) for (const [a, b] of [[[100, 100], [240, 200]], [[240, 200], [100, 100]]]) {
    const g = build(s.id, a, b, 2), p = g.poly ?? g.lines.flat(); ok(p.length > 2 && p.flat().every(Number.isFinite), s.id); const x = p.map(q => q[0]), y = p.map(q => q[1]); ok(Math.min(...x) > 92 && Math.max(...x) < 248 && Math.min(...y) > 92 && Math.max(...y) < 208, `${s.id} ${Math.min(...x)} ${Math.max(...x)} ${Math.min(...y)} ${Math.max(...y)}`); if (s.group !== 'Solids') ok(Math.max(...x) - Math.min(...x) > 130 && Math.max(...y) - Math.min(...y) > (s.id === 'numberline' ? 5 : 90), s.id + ' fills its box'); ok(/d="M[^N]+"/.test(iconOf(s)), s.id)
    ok((g.lines ?? []).every(l => l.length > 1), s.id + ' has an empty stroke')
  }
  for (const s of SHAPES) build(s.id, [5, 5], [6, 6], 2)
})
test('shapes save as marks that can be edited again', () => { const d = api.blank({}).id; for (const s of SHAPES) { const g = build(s.id, [100, 100], [220, 200], 2); add(d, g.poly ? { type: 'Polygon', points: g.poly, color: '#111111', width: 2, fill: '#ffd83d' } : { type: 'Ink', ink: g.lines.map(l => l.map(p => [...p, 2])), color: '#111111' }) } eq(L(reopen(d).id).annots.length, SHAPES.length) })
test('line styles: drawn, recognized, kept', () => {
  for (const [n] of LINES) eq(lineOf(dashFor(n, 1.4)), n); eq(lineOf(dashFor(true, 2)), 'dash'); eq(lineOf([6, 4]), 'dash'); eq(lineOf([3]), 'dash'); const amount = {}
  for (const type of ['Ink', 'Line', 'Square', 'Polygon']) for (const [n] of LINES) { const d = api.blank({}).id, w = 3; add(d, { type, color: '#000000', width: w, dash: dashFor(n, w) ?? [], ...({ Ink: { ink: [[[100, 150, w], [300, 150, w]]] }, Line: { line: [[100, 150], [300, 150]] }, Square: { rect: [100, 150, 300, 200] }, Polygon: { points: [[100, 150], [300, 150], [200, 220]] } })[type] }); const r = reopen(d).id; eq(lineOf(L(r).annots[0].dash), n, type); amount[type + n] = dark(r, [120, 146, 280, 155]) }
  for (const t of ['Ink', 'Line', 'Square', 'Polygon']) { ok(amount[t + 'dash'] < amount[t + 'solid'] * 0.85, t + ' dash ' + JSON.stringify(amount)); ok(amount[t + 'dot'] > 80 && amount[t + 'dot'] < amount[t + 'solid'] * 0.6, t + ' dot ' + JSON.stringify(amount)) }
})
test('dots survive moving, recoloring and resizing', () => { const d = api.blank({}).id; add(d, { type: 'Line', line: [[100, 150], [300, 150]], color: '#000000', width: 3, dash: dashFor('dot', 3) }); const n = dark(d, [90, 140, 310, 160]), e = L(d).annots[0]; api.moveAnnot({ doc: d, page: 0, id: e.id, from: e.rect, to: e.rect.map((v, k) => k % 2 ? v + 50 : v) }); ok(Math.abs(dark(d, [90, 190, 310, 210]) - n) < n * 0.15); api.setLine({ doc: d, page: 0, id: e.id, line: [[100, 300], [300, 300]] }); ok(Math.abs(dark(d, [90, 290, 310, 310]) - n) < n * 0.15, `${dark(d, [90, 290, 310, 310])} vs ${n}`); api.updateAnnot({ doc: d, page: 0, id: e.id, props: { color: '#111111' } }); ok(Math.abs(dark(d, [90, 290, 310, 310]) - n) < n * 0.15) })
test('Xournal++ keeps the line style', async () => { const d = api.blank({}).id; for (const n of ['dash', 'dot', 'dashdot']) add(d, { type: 'Ink', ink: [[[100, 150, 2], [300, 150, 2]]], color: '#000000', dash: dashFor(n, 2) }); const x = await api.toXopp({ doc: d }), back = api.open({ bytes: await api.fromXopp({ bytes: x.xopp }), name: 'b.pdf' }).id; assert.deepEqual(L(back).annots.map(a => lineOf(a.dash)), ['dash', 'dot', 'dashdot']) })

test('pens: each kind behaves like itself', () => {
  for (const [k] of PENS) for (const p of [null, 0.05, 0.5, 1]) { const w = nib(k, 2, { pressure: p, speed: 1, dir: 1 }); ok(w > 0.2 && w < 9, `${k} ${p} ${w}`) }
  eq(nib('ball', 2, { pressure: 1 }), 2); eq(nib(undefined, 2, {}), 2); ok(nib('fountain', 2, { speed: 0 }) > nib('fountain', 2, { speed: 1.2 }) * 1.3); ok(nib('calligraphy', 2, { dir: Math.PI / 4 }) > nib('calligraphy', 2, { dir: -Math.PI / 4 }) * 3); ok(nib('brush', 2, { pressure: 1 }) > nib('brush', 2, { pressure: 0.2 }) * 6); assert.deepEqual(grain([10, 20, 2]), grain([10, 20, 2]))
})
test('scribbles are told apart from writing and shapes', () => {
  ok(isScribble(zig(100, 100, 60, 14, 9))); ok(isScribble(zig(100, 100, 20, 40, 7))); ok(isScribble(Array.from({ length: 160 }, (_, k) => [100 + k * 0.25 + Math.cos(k / 3) * 12, 100 + Math.sin(k / 3) * 12]))) // coil
  ok(!isScribble(wave(100, 100, 60)), 'wave'); ok(!isScribble(zig(100, 100, 30, 12, 4)), 'a w'); ok(!isScribble([[0, 0], [50, 0], [50, 50], [0, 50], [0, 0], [1, 1], [2, 1], [3, 1], [4, 1]]), 'square'); ok(!isScribble(Array.from({ length: 80 }, (_, k) => [100 + Math.cos(k / 12.6) * 40, 100 + Math.sin(k / 12.6) * 40])), 'circle')
})
test('scribbling over marks rubs them out, and undo brings them back', () => {
  const d = api.blank({}).id, a = add(d, { type: 'Ink', ink: [wave(100, 200)], color: '#000000' }), far = add(d, { type: 'Ink', ink: [wave(100, 300)], color: '#000000' }); add(d, { type: 'Line', line: [[105, 205], [150, 195]], color: '#000000', width: 1 }); const ink = p => ({ type: 'Ink', ink: [p], color: '#000000' })
  const r = api.scratch({ doc: d, page: 0, ink: ink(zig(95, 190, 70, 20, 10)) }); eq(r.result.gone, 2); assert.deepEqual(L(d).annots.map(x => x.id), [far]); api.undo({ doc: d }); eq(L(d).annots.length, 4); api.undo({ doc: d }); eq(L(d).annots.length, 3); void a
  const e = api.scratch({ doc: d, page: 0, ink: ink(zig(300, 500, 70, 20, 10)) }); ok(e.result.id, 'on empty paper it is just a drawing'); eq(L(d).annots.length, 4)
})
test('a long line loses only the part under the scribble; shading a shape is not erasing it', () => {
  const d = api.blank({}).id, ink = p => ({ type: 'Ink', ink: [p], color: '#000000' }); add(d, { type: 'Line', line: [[100, 200], [400, 200]], color: '#000000', width: 2 }); api.scratch({ doc: d, page: 0, ink: ink(zig(220, 190, 50, 20, 9)) }); const l = L(d); eq(l.annots[0].type, 'Ink'); eq(l.ink.at.length, 6, 'two pieces'); eq(dark(d, [230, 195, 260, 205]), 0); ok(dark(d, [120, 195, 200, 205]) > 100)
  add(d, { type: 'Square', rect: [100, 400, 200, 460], color: '#000000', width: 1 }); ok(api.scratch({ doc: d, page: 0, ink: ink(zig(103, 403, 94, 54, 14)) }).result.id, 'shading'); eq(L(d).annots.length, 3); api.undo({ doc: d }); eq(api.scratch({ doc: d, page: 0, ink: ink(zig(90, 390, 120, 80, 16)) }).result.gone, 1)
})

test('lengths in metric and at a scale', () => {
  const cm = scaleOf('cm'), pt = 72 / 2.54; eq(sayLength(pt * 5, cm), '5.00 cm'); eq(sayLength(pt * 5, scaleOf('mm')), '50.0 mm'); eq(sayLength(pt * 5, scaleOf('m', 100)), '5.00 m'); eq(sayArea(pt * pt * 6, cm), '6.00 cm²'); eq(ratioOf(scaleOf('m', 100)), 100); ok(isActual(cm) && !isActual(scaleOf('m', 100)) && !isActual({ per: 50, unit: 'apples' })); eq(sayWidth(1.4173, 'cm'), '0.50 mm'); eq(sayWidth(1.4, 'in'), '1.4 pt'); eq(fromPt(toPt('21,0', 'cm'), 'mm'), 210)
})
test('an exact page size is used as given', () => { const d = api.blank({}).id; api.resize({ doc: d, pages: [0], w: 800, h: 300, scale: true, exact: true }); const p = api.info({ doc: d }).pages[0]; eq(Math.round(p.w), 800); eq(Math.round(p.h), 300) })
