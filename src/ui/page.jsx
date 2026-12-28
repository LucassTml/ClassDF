import { useRef, useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { engine, host } from './engine.js'
import { tool, style, setStyle, guard, fail, toast, author, ask, active, speaking, sheet, view, settings, units, light } from './state.js'
import { ordered, rects, markSelection, selectedText, jump, saveBytes } from './actions.js'
import { Btn, Icon, Swatches, Slider, clamp, cx } from './ui.jsx'
import { TextEditor, EditLayer } from './edit.jsx'
import { drawStroke, shapeAnnot, curveThrough } from './wet.js'
import { shine, laserCursor } from './laser.js'
import { isShape } from './pickers.jsx'
import { build } from '../ink/shapes.js'
import { isScribble } from '../ink/scribble.js'
import { LINES, dashFor, lineOf } from '../ink/lines.js'
import { sayLength, sayArea, sayWidth } from '../ink/units.js'
import { inside, seg, annotAt, annotsIn, boundsOf, startPan } from './hits.js'
import { cursorCss } from './cursors.js'
import { keyOf, penButton, penOf, runCommand } from './keys.js'
import { ManyBar, marksMenu } from './marks.jsx'
import { ruleFor } from './geometry.jsx'
import { openArt } from './studio.jsx'
import { readArea } from './ocr.js'

export const placing = signal(null) // {bytes, url, ratio, w, as:'annot'|'content'}
const MARKUP = { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', squiggly: 'Squiggly' }
const DRAG = { cover: 1, ocr: 1, callout: 1, triangle: 1, diamond: 1, axes: 1, line: 1, arrow: 1, rect: 1, ellipse: 1, cloud: 1, textbox: 1, link: 1, snapshot: 1, distance: 1, stamp: 1, fText: 1, fCheck: 1, fRadio: 1, fCombo: 1, fList: 1, fSig: 1 }
const FIELD = { fText: 'text', fCheck: 'checkbox', fRadio: 'radio', fCombo: 'combo', fList: 'list', fSig: 'signature' }
const norm = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
// Points of the shapes that are made by dragging out a box.
const boxed = (t, a, b) => t === 'triangle' ? [[(a[0] + b[0]) / 2, a[1]], b, [a[0], b[1]]] : [[(a[0] + b[0]) / 2, a[1]], [b[0], (a[1] + b[1]) / 2], [(a[0] + b[0]) / 2, b[1]], [a[0], (a[1] + b[1]) / 2]]
const axes = (r, w) => { const h = Math.max(5, w * 3), [x0, y0, x1, y1] = r; return [[[x0, y1], [x0, y0]], [[x0 - h * 0.55, y0 + h], [x0, y0], [x0 + h * 0.55, y0 + h]], [[x0, y1], [x1, y1]], [[x1 - h, y1 - h * 0.55], [x1, y1], [x1 - h, y1 + h * 0.55]]] }
const unpack = r => { const { data, at } = r.ink; for (let k = 0; k < at.length; k += 3) (r.annots[at[k]].ink ??= []).push(data.subarray(at[k + 1], at[k + 2])); return r }
export const penLook = (st, marker) => marker ? { pen: 'marker', color: st.marker, width: st.markerWidth, opacity: st.markerOpacity, feel: 0, steady: st.steady } : inkPen(st)
// A broken line keeps one width: its pattern would be lost in a line that swells.
function inkPen(st) { const p = st.pens[st.pen] ?? st.pens[0], dash = dashFor(p.dash, p.width), kind = dash ? 'ball' : p.kind || 'pen'; return { ...p, kind, dash, opacity: st.opacity * (kind === 'pencil' ? 0.78 : 1), feel: st.feel, steady: st.steady } }
// Pictures of pages that just scrolled away, for instant scroll-back. A page on screen is never kept twice.
const CAP = () => light() ? 1.6e6 : 3e6, KEEP = () => light() ? 8e6 : 30e6, cache = new Map()
function remember(k, b, s) { cache.get(k)?.b.close(); cache.delete(k); cache.set(k, { b, s }); let sum = 0; for (const [q, v] of [...cache].reverse()) { sum += v.b.width * v.b.height * 4; if (sum > KEEP()) { v.b.close(); cache.delete(q) } } }
const give = k => { const v = cache.get(k); cache.delete(k); return v }
// Where to draw again when only marks changed since `c` was drawn: pixels at scale s, or null for all of it.
function changedPart(d, i, c, ver, s) {
  const was = c.shown; if (!was || was.d !== d || was.s !== s || was.ver >= ver) return null; let r = null
  for (let v = was.ver + 1; v <= ver; v++) { const p = d.patches.find(p => p.page === i && p.ver === v); if (!p) return null; r = r ? [Math.min(r[0], p.rect[0]), Math.min(r[1], p.rect[1]), Math.max(r[2], p.rect[2]), Math.max(r[3], p.rect[3])] : p.rect }
  return [Math.floor(r[0] * s) - 3, Math.floor(r[1] * s) - 3, Math.ceil(r[2] * s) + 3, Math.ceil(r[3] * s) + 3]
}
const within = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])], roomy = r => r[2] > r[0] && r[3] > r[1]
const drawInto = (c, r, x = 0, y = 0) => { c.getContext('2d').drawImage(r.bitmap, x, y); r.bitmap.close() }

export function hit(t, p) { // nearest caret position
  let best = -1, bd = 1e9
  t.lines.forEach((l, n) => { const b = l.bbox, dy = Math.max(0, b[1] - p[1], p[1] - b[3]), dx = Math.max(0, b[0] - p[0], p[0] - b[2]), d = dy * 4 + dx; if (d < bd) { bd = d; best = n } })
  if (best < 0) return null
  const l = t.lines[best], vert = Math.abs(l.dir[1]) > 0.7; let ix = l.end
  for (let k = l.start; k < l.end; k++) { const m = vert ? (t.quads[k * 4 + 1] + t.quads[k * 4 + 3]) / 2 : (t.quads[k * 4] + t.quads[k * 4 + 2]) / 2; if (vert ? (l.dir[1] > 0 ? p[1] < m : p[1] > m) : p[0] < m) { ix = k; break } }
  return { ix, dist: bd, line: best }
}
export const measureText = (pt, area) => (area ? sayArea : sayLength)(pt, style.value.scale)
const areaOf = pts => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2

export function Page({ d, i, box, scale, near, vp }) {
  const root = useRef(), cv = useRef(), hd = useRef(), [data, setData] = useState({ annots: [], links: [], fields: [] }), [text, setText] = useState(() => d.texts.get(i)?.value), [draft, setDraft] = useState(null), hold = useRef(false), [ghost, setGhost] = useState(null), [fresh, setFresh] = useState(true)
  const ver = d.ver.value[i], t = tool.value, picked = d.picked.value?.page === i ? d.picked.value : null, st = style.value, first = useRef(null)
  const P = e => { const r = root.current.getBoundingClientRect(); return [clamp((e.clientX - r.left) / scale, 0, box.w / scale), clamp((e.clientY - r.top) / scale, 0, box.h / scale)] }

  const wets = useRef([]), seen = useRef({ raster: -1, hd: -1 }), sharp = useRef(false), many = d.picked.value?.kind === 'annots' && d.picked.value.page === i ? d.picked.value.ids : null
  // Draw the page. Zooming stretches the old bitmap first, then sharpens once motion settles.
  const dpr = devicePixelRatio || 1, want = scale * dpr, area = (box.w * dpr) * (box.h * dpr), rs = area > CAP() ? want * Math.sqrt(CAP() / area) : want; sharp.current = rs < want - 0.001
  useEffect(() => {
    const ac = new AbortController(), key = `${d.id}:${i}:${ver}`, c = cv.current, had = give(key)
    const paint = (b, s) => { seen.current.raster = ver; c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close(); c.dataset.key = key; c.shown = { d, ver, s }; setFresh(false) }
    if (had) paint(had.b, had.s)
    if (c.shown?.d === d && c.shown.ver === ver && Math.abs(c.shown.s - rs) < 0.001) { done(); return () => ac.abort() }
    let part = changedPart(d, i, c, ver, rs); if (part) { part = within(part, [0, 0, c.width, c.height]); if (!roomy(part) || (part[2] - part[0]) * (part[3] - part[1]) > c.width * c.height * 0.6) part = null }
    const wait = first.current === ver && c.dataset.key ? 130 : 0; first.current = ver
    const id = setTimeout(() => engine('render', { doc: d.id, page: i, scale: rs, clip: part ?? undefined }, { signal: ac.signal }).then(r => { if (ac.signal.aborted) return r.bitmap.close(); if (part) { drawInto(c, r, part[0], part[1]); seen.current.raster = ver; c.dataset.key = key; c.shown = { d, ver, s: rs } } else paint(r.bitmap, rs); done() }, e => { if (e.code !== 'CANCELLED' && !/closed/.test(e.message)) console.warn(e) }), wait)
    function done() { sweep(); if (hold.current) { hold.current = false; setDraft(null); setGhost(null) } }
    return () => { clearTimeout(id); ac.abort() }
  }, [ver, rs, d])
  // Scrolled away: hand the picture to the small cache and free the canvas at once.
  useEffect(() => { const c = cv.current, h = hd.current; return () => { const { shown } = c, key = c.dataset.key; h.width = h.height = 0; if (shown && c.width) createImageBitmap(c).then(b => { remember(key, b, shown.s); c.width = c.height = 0 }, () => { }) } }, [])
  // Beyond the bitmap budget, redraw just the visible part at full resolution.
  useEffect(() => {
    const c = hd.current; if (!c) return; if (rs >= want - 0.001) { c.style.display = 'none'; c.width = c.height = 0; c.shown = null; return }
    const x0 = Math.max(0, vp.left - box.x), y0 = Math.max(0, vp.top - box.y), x1 = Math.min(box.w, vp.left + vp.w - box.x), y1 = Math.min(box.h, vp.top + vp.h - box.y); if (x1 <= x0 || y1 <= y0) return
    const all = [x0, y0, x1, y1].map(v => Math.round(v * dpr)), same = c.shown?.at === all.join(); let part = same && changedPart(d, i, c, ver, want); if (part) { part = within(part, all); if (!roomy(part)) { c.shown.ver = seen.current.hd = ver; sweep(); return } }
    if (same && c.shown.ver === ver && c.shown.d === d && c.shown.s === want) return
    const ac = new AbortController(), id = setTimeout(() => engine('render', { doc: d.id, page: i, scale: want, clip: part || all }, { signal: ac.signal }).then(r => { if (ac.signal.aborted) return r.bitmap.close(); if (part) { drawInto(c, r, part[0] - all[0], part[1] - all[1]); c.shown = { ...c.shown, ver }; seen.current.hd = ver; return sweep() } c.width = r.width; c.height = r.height; drawInto(c, r); c.shown = { d, ver, s: want, at: all.join() }; Object.assign(c.style, { display: 'block', left: Math.round(x0 * dpr) / dpr + 'px', top: Math.round(y0 * dpr) / dpr + 'px', width: r.width / dpr + 'px', height: r.height / dpr + 'px' }); seen.current.hd = ver; sweep() }, () => { }), wets.current.length ? 0 : 140)
    return () => { clearTimeout(id); ac.abort() }
  }, [ver, want, vp.top, vp.left, box.x, box.y])
  useEffect(() => { let on = true; const id = setTimeout(() => { engine('layer', { doc: d.id, page: i }).then(r => on && setData(unpack(r)), () => { }); d.text(i).then(r => on && setText(r), () => { }) }, near ? 0 : 200); return () => { on = false; clearTimeout(id) } }, [ver, near, d])

  // Finished pen strokes stay on their own canvas until the page underneath shows them.
  function sweep() { const v = sharp.current ? Math.min(seen.current.raster, seen.current.hd) : seen.current.raster; wets.current = wets.current.filter(w => { if (!w.ver || w.ver > v) return true; w.busy ? w.busy.then(w.free) : w.free(); return false }) }
  const commit = guard(async (method, args) => { hold.current = true; try { return await d.do(method, { page: i, ...args }) } catch (e) { hold.current = false; setDraft(null); setGhost(null); throw e } })
  const add = (annot, then) => commit('addAnnot', { annot: { author: author(), ...annot } }).then(id => { if (id && then) then(id); return id })
  const shape = () => ({ color: st.shape, width: st.width, opacity: st.opacity, dash: dashFor(st.dash, st.width) ?? [] })

  function down(e) {
    if (e.target.closest('.no-page')) return
    const btn = penButton(e); if (!btn && t === 'hand' && !e.button) { const c = coverAt(P(e)); if (c) { e.stopPropagation(); return flip(c) } } if (!btn && (e.button || t === 'hand')) return
    const p = P(e), tol = 5 / scale; if (!btn && t === 'select' && !e.shiftKey) { const c = coverAt(p); if (c && picked?.id !== c.id) { d.picked.value = null; return flip(c) } }
    root.current.closest('.viewer').focus({ preventScroll: true })
    if (btn) { d.flush?.(); return penAct(e, p, penOf(btn)) }
    if (d.editing.value && t !== 'edit') { d.flush?.(); return }
    if (placing.value) return place(p)
    // A lasso selection can be dragged with whatever tool is in hand. Touching anywhere else lets it go.
    let letGo = false; if (many && t !== 'select' && t !== 'lasso') { if (grips(p)) return dragMany(e, many, selBox(), p); d.picked.value = null; letGo = true }
    if (t === 'select' || MARKUP[t]) {
      if (t === 'select') {
        if (many) { const b = boundsOf(data.annots.filter(a => many.includes(a.id))); if (b && inside(b, p, 3 / scale) && !e.shiftKey) return dragMany(e, many, b, p) }
        const a = annotAt(data.annots, p, tol); if (a && e.shiftKey && (many || picked?.kind === 'annot')) { const had = many ?? [picked.id]; return choose(had.includes(a.id) ? had.filter(x => x !== a.id) : [...had, a.id]) }
        if (a) { d.sel.value = null; d.picked.value = { kind: 'annot', page: i, id: a.id }; if ((!a.quads?.length && a.type !== 'Caret') || a.type === 'Redact') dragMany(e, [a.id], a.rect, p); return }
        d.picked.value = null
      }
      return selectText(e, p)
    }
    if (t === 'redact') { const h = text && hit(text, p); return h && h.dist < 3 && !e.altKey ? selectText(e, p) : dragRect(e, p, r => add({ type: 'Redact', rects: [r] })) }
    if (t === 'note') { add({ type: 'Text', at: p, contents: '', color: st.highlight }, id => { tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id, open: true } }); return }
    if (t === 'addtext') { e.preventDefault(); d.flush?.(); d.editing.value = { page: i, block: null, at: p }; return }
    if (t === 'edit') return
    if (t === 'ink' || t === 'marker') return drawInk(e, null, { skipTap: letGo })
    if (t === 'eraser') return erase(e, p)
    if (t === 'laser') return light(e)
    if (t === 'lasso') { const b = many && boundsOf(data.annots.filter(a => many.includes(a.id))); return b && inside(b, p, 3 / scale) && !e.shiftKey ? dragMany(e, many, b, p) : lasso(e, p) }
    if (t === 'space') return makeSpace(e, p)
    if (t === 'cover') { const c = coverAt(p); if (c) { tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id: c.id }; return dragMany(e, [c.id], c.rect, p) } }
    if (t === 'number') { guard(async () => { const n = Math.max(0, ...(await engine('comments', { doc: d.id })).map(a => a.count || 0)) + 1, r = 10; await add({ type: 'Stamp', rect: [p[0] - r, p[1] - r, p[0] + r, p[1] + r], count: n, color: st.number || '#e03131' }) })(); return }
    if (t === 'insert') { const h = text && hit(text, p), l = h && h.dist < 12 && text.lines[h.line]; guard(async () => { const v = await ask({ kind: 'text', title: 'Text to insert here', multiline: true, ok: 'Add mark' }); if (!v) return; const k = l && Math.min(h.ix, l.end - 1), x = l ? (h.ix >= l.end ? text.quads[k * 4 + 2] : text.quads[k * 4]) : p[0]; await d.do('markInsert', { page: i, at: [x, l ? l.bbox[3] : p[1]], size: l ? l.bbox[3] - l.bbox[1] : 12, contents: v, author: author(), color: st.strike }) })(); return }
    if (t === 'file') { guard(async () => { const [f] = await host.call('pick', { kind: 'any', multi: false }); if (!f) return; const id = await d.do('addAnnot', { page: i, annot: { type: 'FileAttachment', at: p, file: { name: f.name, bytes: f.bytes }, author: author() } }); tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id } })(); return }
    if (/^(polygon|polyline|area|perimeter|curve)$/.test(t)) return polyClick(e, snapTo(p))
    if (DRAG[t] || t.startsWith('s:')) return dragRect(e, p, null)
  }
  const track = (e, move, up) => { const el = root.current; try { el.setPointerCapture(e.pointerId) } catch { } const mv = m => move(m), end = m => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); up(m) }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end) }

  function selectText(e, p) {
    const mk = MARKUP[t] || (t === 'redact' && 'Redact'), h = text && hit(text, p)
    if (!mk && t === 'select' && (!h || h.dist > 40) && e.detail < 2) { d.sel.value = null; return lasso(e, p, true) } // empty space: drag a box around marks
    if (!h || (h.dist > 60 && !mk)) { d.sel.value = null; if (mk) dragRect(e, p, r => add({ type: mk, rects: [r], color: st[t], opacity: 1 })); return }
    if (mk && h.dist > 8) return dragRect(e, p, r => add({ type: mk, rects: [r], color: st[t], opacity: 1 }))
    if (e.detail >= 2) { const l = text.lines[h.line]; let a = Math.min(h.ix, l.end - 1), b = a; if (e.detail === 2) { const w = k => /[\p{L}\p{N}_'’-]/u.test(text.chars[k]); if (w(a)) { while (a > l.start && w(a - 1)) a--; while (b < l.end && w(b)) b++ } else b++ } else { a = l.start; b = l.end } d.sel.value = { a: { page: i, ix: a }, b: { page: i, ix: b }, done: true }; e.preventDefault(); if (mk) finish(); return }
    const start = e.shiftKey && d.sel.value ? d.sel.value.a : { page: i, ix: h.ix }; d.sel.value = null; let moved = false
    const mv = m => {
      if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 3) return; moved = true
      const el = document.elementsFromPoint(m.clientX, m.clientY).map(x => x.closest?.('[data-page]')).find(Boolean); if (!el) return
      const j = +el.dataset.page, tx = d.texts.get(j)?.value; if (!tx) return d.text(j); const r = el.getBoundingClientRect(), q = hit(tx, [(m.clientX - r.left) / scale, (m.clientY - r.top) / scale]); if (q) d.sel.value = { a: start, b: { page: j, ix: q.ix } }
      const v = root.current.closest('.viewer'), vr = v.getBoundingClientRect(); if (m.clientY > vr.bottom - 40) v.scrollTop += 14; else if (m.clientY < vr.top + 40) v.scrollTop -= 14
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); const s = d.sel.value; if (!s) return; if (s.a.page === s.b.page && s.a.ix === s.b.ix) { d.sel.value = null; return } if (mk) finish(); else d.sel.value = { ...s, done: true } }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
    function finish() { markSelection(d, { type: mk, color: mk === 'Redact' ? undefined : st[t], author: author() }).catch(fail) }
  }
  // Covered answers open and close with a tap.
  const coverAt = p => data.annots.findLast(a => a.cover && inside(a.rect, p)), flip = a => d.do('lift', { page: i, ids: [a.id], up: a.cover === 'shut' }).catch(fail)
  const light = e => shine(e, { root: root.current, point: P, w: box.w / scale, h: box.h / scale, px: scale })
  const snapTo = q => st.gridSnap && isShape(t) ? q.map(v => Math.round(v / st.grid) * st.grid) : q
  const choose = ids => { d.sel.value = null; d.picked.value = !ids.length ? null : ids.length === 1 && t === 'select' ? { kind: 'annot', page: i, id: ids[0] } : { kind: 'annots', page: i, ids } }
  const selBox = () => many && boundsOf(data.annots.filter(a => many.includes(a.id))), grips = p => { const b = selBox(); return !!b && inside(b, p, 8 / scale) }
  function dragMany(e, ids, r, p) {
    let on = false, to = r
    track(e, m => {
      let q = P(m), dx = q[0] - p[0], dy = q[1] - p[1]; if (!on && Math.hypot(dx, dy) * scale < 4) return; if (m.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0
      if (!on) { on = true; lift(ids, r) } to = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]; setDraft({ kind: 'box', rect: to })
    }, m => { if (on) return m.type === 'pointercancel' ? (setDraft(null), setGhost(null)) : commit('moveAnnot', { ids, from: r, to }); if (many && !on) { const a = annotAt(data.annots, p, 5 / scale); if (a && t === 'lasso') choose([a.id]) } })
  }
  function lasso(e, p, box) {
    let pts = [p], q = p; track(e, m => { q = P(m); if (box) pts = [p, [q[0], p[1]], q, [p[0], q[1]]]; else pts.push(q); setDraft({ kind: 'lasso', pts: [...pts], box }) }, () => { setDraft(null); const small = Math.hypot(...[0, 1].map(k => Math.max(...pts.map(v => v[k])) - Math.min(...pts.map(v => v[k])))) * scale < 8, a = small && annotAt(data.annots, p, 6 / scale), got = small ? (a ? [a.id] : []) : annotsIn(data.annots, pts); choose(e.shiftKey && many ? [...new Set([...many, ...got])] : got) })
  }
  // Push everything drawn below the pointer up or down, to make or close a gap.
  function makeSpace(e, p) {
    const l = data.annots.filter(a => !a.replyTo && a.rect[1] >= p[1] - 1); if (!l.length) return toast('There are no marks below this point.'); const r = boundsOf(l); let on = false, to = r, dy = 0
    track(e, m => { dy = P(m)[1] - p[1]; if (!on && Math.abs(dy) * scale < 4) return; if (!on) { on = true; lift(l.map(a => a.id), r) } to = [r[0], r[1] + dy, r[2], r[3] + dy]; setDraft({ kind: 'space', rect: to, from: p[1], at: p[1] + dy }) }, () => { if (on) commit('moveAnnot', { ids: l.map(a => a.id), from: r, to }) })
  }
  // Show the annotation's own artwork under the pointer while it is moved or resized.
  function lift(ids, from) { engine('annotImage', { doc: d.id, page: i, ids, scale: want }).then(r => { const c = document.createElement('canvas'); c.width = r.width; c.height = r.height; c.getContext('2d').drawImage(r.bitmap, 0, 0); setGhost({ url: c.toDataURL(), rect: [r.x / r.scale, r.y / r.scale, (r.x + r.width) / r.scale, (r.y + r.height) / r.scale], from }) }).catch(() => { }) }

  function dragRect(e, p, then) {
    p = snapTo(p); let r = [...p, ...p], q = p
    track(e, m => { q = snapTo(P(m)); if (m.shiftKey) { if (t === 'line' || t === 'arrow' || t === 'distance') { const a = Math.round(Math.atan2(q[1] - p[1], q[0] - p[0]) / (Math.PI / 12)) * Math.PI / 12, L = Math.hypot(q[0] - p[0], q[1] - p[1]); q = [p[0] + Math.cos(a) * L, p[1] + Math.sin(a) * L] } else { const s = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); q = [p[0] + Math.sign(q[0] - p[0]) * s, p[1] + Math.sign(q[1] - p[1]) * s] } } r = norm(p, q); setDraft({ kind: then ? 'rect' : t, rect: r, a: p, b: q }) }, () => {
      const big = Math.hypot(q[0] - p[0], q[1] - p[1]) * scale > 6, pick = id => { tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id } }
      if (then) return big ? then(r) : setDraft(null)
      if (FIELD[t]) { const k = FIELD[t], def = { text: [180, 20], checkbox: [14, 14], radio: [14, 14], combo: [140, 20], list: [140, 60], signature: [180, 48] }[k], rr = big ? r : [p[0], p[1], p[0] + def[0], p[1] + def[1]]; if (k === 'checkbox' || k === 'radio') { const s = Math.max(9, Math.min(rr[2] - rr[0], rr[3] - rr[1])); rr[2] = rr[0] + s; rr[3] = rr[1] + s } commit('addField', { field: { kind: k, rect: rr, multiline: k === 'text' && rr[3] - rr[1] > 40, group: st.group || 'Choice' } }).then(id => { if (id) d.picked.value = { kind: 'field', page: i, id } }); return }
      if (t === 'callout') { if (!big) return setDraft(null); const w = 150, h = 30, left = q[0] < p[0], b = [left ? q[0] - w : q[0], q[1] - h / 2, left ? q[0] : q[0] + w, q[1] + h / 2], W = box.w / scale, sh = b[0] < 4 ? 4 - b[0] : b[2] > W - 4 ? W - 4 - b[2] : 0; add({ type: 'FreeText', rect: [b[0] + sh, b[1], b[2] + sh, b[3]], callout: p, contents: '', font: { name: 'Helv', size: st.fontSize, color: st.text }, background: '#ffffff', width: 1 }, id => { tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id, open: true } }); return }
      if (t === 'stamp') { const s = st.stamp, pic = s.img && settings.value.stampImages?.find(x => x.id === s.img); if (pic) { const w = big ? r[2] - r[0] : 140, h = w * pic.ratio, x = big ? r[0] : p[0] - w / 2, y = big ? r[1] : p[1] - h / 2; add({ type: 'Stamp', rect: [x, y, x + w, y + h], image: Uint8Array.from(atob(pic.data), c => c.charCodeAt(0)), contents: pic.name }, pick); return } const w = big ? r[2] - r[0] : 150, h = big ? r[3] - r[1] : s.sub ? 54 : 42; add({ type: 'Stamp', rect: big ? r : [p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2], label: s.label, sub: s.date ? `${author()} · ${new Date().toLocaleDateString()}` : undefined, color: s.color }, pick); return }
      if (t === 'textbox') { const rr = big ? r : [p[0], p[1], p[0] + 180, p[1] + 26]; add({ type: 'FreeText', rect: rr, contents: '', font: { name: 'Helv', size: st.fontSize, color: st.text }, background: null }, id => { tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id, open: true } }); return }
      if (!big) return setDraft(null)
      if (t === 'snapshot') { setDraft(null); return guard(async () => { const s = 3, c = r.map(v => Math.round(v * s)), b = (await engine('render', { doc: d.id, page: i, scale: s, clip: c })).bitmap, o = new OffscreenCanvas(b.width, b.height); o.getContext('2d').drawImage(b, 0, 0); await host.call('copyImage', new Uint8Array(await (await o.convertToBlob()).arrayBuffer())); toast('Copied to the clipboard as an image'); tool.value = 'select' })() }
      if (t === 'link') { setDraft(null); return linkDialog(r) }
      if (t === 'ocr') { setDraft(null); return readArea(d, i, r).catch(fail) }
      if (t === 'cover') return add({ type: 'Square', rect: r, color: st.cover, fill: st.cover, width: 0, cover: true })
      if (t === 'line' || t === 'arrow') return add({ type: 'Line', line: [p, q], ...shape(), ends: { start: t === 'arrow' && st.bothEnds ? 'ClosedArrow' : 'None', end: t === 'arrow' ? 'ClosedArrow' : 'None' }, ...(t === 'arrow' ? { fill: st.shape } : {}) })
      if (t === 'distance') { const m = measureText(Math.hypot(q[0] - p[0], q[1] - p[1])); return add({ type: 'Line', line: [p, q], ...shape(), dash: [], width: 1, ends: { start: 'Butt', end: 'Butt' }, contents: m, caption: true, measure: m }) }
      if (t === 'triangle' || t === 'diamond') return add({ type: 'Polygon', points: boxed(t, p, q), ...shape(), fill: st.fill })
      if (t.startsWith('s:')) { const g = build(t, p, q, st.width); return add(g.poly ? { type: 'Polygon', points: g.poly, ...shape(), fill: st.fill } : { type: 'Ink', ink: g.lines.map(l => l.map(v => [...v, st.width])), ...shape() }) }
      if (t === 'axes') return add({ type: 'Ink', ink: axes(r, st.width).map(s => s.map(v => [...v, st.width])), color: st.shape, opacity: st.opacity })
      add({ type: t === 'ellipse' ? 'Circle' : 'Square', rect: r, ...shape(), fill: st.fill, cloudy: t === 'cloud' })
    })
  }
  async function linkDialog(r) { const v = await ask({ kind: 'link', title: 'Add a link', pages: d.pages.value.length }); if (v) await d.do('addLink', { page: i, rect: r, ...(v.uri ? { uri: v.uri } : { page_: v.page, uri: `#page=${v.page + 1}` }) }).catch(fail) }
  // A special pen button: dragging does one thing, a tap can do another.
  function penAct(e, p, { draw, tap }) {
    const act = () => { if (draw === 'eraser') erase(e, p); if (draw === 'lasso') grips(p) ? dragMany(e, many, selBox(), p) : lasso(e, p); if (draw === 'space') makeSpace(e, p); if (draw === 'laser') light(e); if (draw === 'hand') startPan(root.current.closest('.viewer'), e); if (draw === 'marker') drawInk(e, null, { marker: true }); if (draw.startsWith('ink:')) drawInk(e, null, { pen: +draw[4] }) }
    if (!tap) return act()
    const el = root.current, off = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', off) }, mv = m => { if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 5) { off(); act() } }, up = () => { off(); runCommand(tap) }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', off)
  }
  function drawInk(e, over, { marker = t === 'marker' && !over, pen = st.pen, skipTap } = {}) {
    const look = { ...penLook({ ...st, pen }, marker), ...over }, mark = look.pen === 'marker', rule = ruleFor(e, root.current, scale, look.width)
    drawStroke(e, { root: root.current, P, scale, box, look, snap: st.snap && !over, mode: st.snapMode, hold: st.hold && !over, skipTap, min: mark ? 24 : 30, rule, scribbled: st.scratch && !over && !mark && !rule ? isScribble : null, done(pts, s, L, rub) {
      wets.current.push(L); const ink = { type: 'Ink', author: author(), ink: [pts], color: look.color, opacity: look.opacity ?? 1, pen: look.pen, dash: look.dash }
      d.do(...(rub ? ['scratch', { page: i, ink }] : s ? ['addSnapped', { page: i, ink, shape: { author: author(), ...shapeAnnot(s, look) } }] : ['addAnnot', { page: i, annot: ink }])).then(r => { if (r?.gone) L.el.animate([{ opacity: L.el.style.opacity }, { opacity: 0 }], { duration: 160, fill: 'forwards' }); L.ver = d.ver.value[i]; sweep() }, x => { L.free(); wets.current = wets.current.filter(w => w !== L); fail(x) })
    } })
  }
  function erase(e, p) {
    if (st.eraser === 'white' && t === 'eraser') return drawInk(e, { color: '#ffffff', width: st.eraserSize / 1.3 / scale, kind: 'ball', opacity: 1, pen: undefined, dash: undefined })
    const group = 'erase' + Math.random(), radius = st.eraserSize / 2 / scale; let path = [p], busy = false
    const go = async () => { if (busy) return; busy = true; try { while (path.length > 1 || path.fresh !== false) { const s = path; path = [s.at(-1)]; path.fresh = false; const r = await engine('erase', { doc: d.id, page: i, path: s, radius, whole: st.eraser === 'stroke', group }); if (r.changed.length) d.apply(r) } } catch (x) { fail(x) } busy = false }
    go(); setDraft({ kind: 'erase', at: p }); track(e, m => { for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) path.push(P(c)); setDraft({ kind: 'erase', at: path.at(-1) }); go() }, () => setDraft(null))
  }
  function polyClick(e, p) {
    const pts = draft?.kind === 'poly' ? draft.pts : [], closed = t === 'polygon' || t === 'area', near0 = pts.length > 2 && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) * scale < 10
    if (e.detail >= 2 || near0) { const m = t === 'area' ? measureText(areaOf(pts), true) : undefined; if (pts.length < 2) return setDraft(null)
      if (t === 'curve') return add({ type: 'Ink', ink: [curveThrough(pts, near0).map(v => [...v, st.width])], color: st.shape, opacity: st.opacity, dash: dashFor(st.dash, st.width) })
      if (t === 'perimeter') { const L = [...pts, ...(near0 ? [pts[0]] : [])], m = measureText(L.reduce((s, v, n) => n ? s + Math.hypot(v[0] - L[n - 1][0], v[1] - L[n - 1][1]) : 0, 0)); toast(`Length: ${m}`); return add({ type: 'PolyLine', points: L, ...shape(), dash: [], width: 1, contents: m, measure: m }) }
      add({ type: closed ? 'Polygon' : 'PolyLine', points: pts, ...shape(), ...(closed ? { fill: t === 'area' ? null : st.fill } : {}), ...(t === 'area' ? { dash: [] } : {}), contents: m, measure: m }); if (m) toast(`Area: ${m}`); return }
    setDraft({ kind: 'poly', pts: [...pts, p], at: p, closed })
  }
  const place = guard(async p => {
    const g = placing.value, w = g.w, h = w * g.ratio, r = [p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2]; if (!g.keep) { placing.value = null; setDraft(null) }
    if (g.as === 'cert') { sheet.value = { ...sheet.value, id: 'certify', spot: { page: i, rect: r } }; return }
    if (g.as === 'content') { await d.do('addImage', { page: i, bytes: g.bytes, rect: r }); tool.value = 'edit' } else { const id = await d.do('addAnnot', { page: i, annot: { type: 'Stamp', rect: r, image: g.bytes, author: author(), contents: g.label } }); tool.value = 'select'; d.picked.value = { kind: 'annot', page: i, id } }
  })
  const move = e => { if (many) root.current.classList.toggle('grip', !e.buttons && t !== 'select' && grips(P(e))); if (placing.value) setDraft({ kind: 'place', at: P(e) }); else if (draft?.kind === 'poly' && !e.buttons) setDraft({ ...draft, at: snapTo(P(e)) }); else if (t === 'eraser' && !e.buttons) setDraft({ kind: 'erase', at: P(e) }) }
  useEffect(() => { if (!hold.current && draft?.kind !== 'box') setDraft(null) }, [t, placing.value])
  const menuAt = e => { if (e.defaultPrevented || e.target.closest('.pdf-link') || (e.target.closest('.no-page') && !e.target.closest('.handle, .picked'))) return; e.preventDefault(); if (e.pointerType === 'pen' || view.value !== 'read' || d.editing.value) return; const p = P(e), a = annotAt(data.annots, p, 5 / scale), had = many && (a ? many.includes(a.id) : inside(boundsOf(data.annots.filter(x => many.includes(x.id))) ?? [0, 0, -1, -1], p)); if (a && !had) { d.sel.value = null; d.picked.value = { kind: 'annot', page: i, id: a.id } } marksMenu(d, { x: e.clientX, y: e.clientY, page: i, point: p, annot: a, marks: !!a || had }) }
  useEffect(() => { const k = e => { if (e.key === 'Escape') setDraft(null); if (e.key === 'Enter' && draft?.kind === 'poly') polyClick({ detail: 2 }, draft.at) }; if (draft?.kind === 'poly') { addEventListener('keydown', k); return () => removeEventListener('keydown', k) } }, [draft])

  const sel = d.sel.value, hits = d.search.value.hits, S = v => v * scale, R = (r, c, k, extra) => <rect key={k} class={c} x={S(r[0])} y={S(r[1])} width={S(r[2] - r[0])} height={S(r[3] - r[1])} {...extra} />
  const look = (t === 'ink' || t === 'marker') && penLook(st, t === 'marker'), writes = look ? cursorCss(st.cursor, look.color, look.width * scale) : t === 'laser' ? laserCursor(st.laser.color) : undefined
  let selRects = []; if (sel && text) { const [a, b] = ordered(sel); if (i >= a.page && i <= b.page) selRects = rects(text, i === a.page ? a.ix : 0, i === b.page ? b.ix : text.chars.length) }
  const pa = picked?.kind === 'annot' && data.annots.find(a => a.id === picked.id), shapeBox = pa && (pa.box ?? pa.rect), fieldsOn = t === 'select' || t === 'form' || FIELD[t], sp = speaking.value?.page === i && speaking.value.rect
  return <div ref={root} class={cx('page', fresh && 'fresh', (picked || (sel?.done && ordered(sel)[1].page === i) || d.editing.value?.page === i) && 'lift')} data-page={i} style={{ transform: `translate(${box.x}px,${box.y}px)`, width: box.w, height: box.h, cursor: writes }} data-cursor={look ? st.cursor : undefined} onPointerDown={down} onContextMenu={menuAt} onPointerMove={move} onPointerLeave={() => { if (/place|erase/.test(draft?.kind) && !hold.current) setDraft(null) }}
    onDblClick={e => { if (t === 'select' && pa?.obj) return openArt(pa); if (t === 'select' && pa) d.picked.value = { ...picked, open: true } }}>
    <canvas ref={cv} class="raster" /><canvas ref={hd} class="raster hd" />
    <svg class="over" width={box.w} height={box.h}>
      {hits.map((h, k) => h.page === i ? h.rects.map((r, n) => R(r, cx('hit', k === d.search.value.at && 'at'), k + '-' + n)) : null)}
      {data.annots.map(a => a.cover && <rect key={'c' + a.id + a.cover} class={'cover ' + a.cover} x={S(a.rect[0])} y={S(a.rect[1])} width={S(a.rect[2] - a.rect[0])} height={S(a.rect[3] - a.rect[1])} rx="3" style={{ '--c': a.color || '#ffd83d' }} />)}
      {selRects.map((r, k) => R(r, 'sel', 's' + k))}{sp && R(sp, 'spoken', 'sp')}
      {st.gridSnap && isShape(t) && <><defs><pattern id={'g' + i} width={S(st.grid)} height={S(st.grid)} patternUnits="userSpaceOnUse"><path class="grid-line" d={`M${S(st.grid)} 0H0V${S(st.grid)}`} /></pattern></defs><rect width={box.w} height={box.h} fill={`url(#g${i})`} /></>}
      {draft && <Draft d={draft} S={S} R={R} st={st} t={t} g={placing.value} />}
      {ghost && draft?.rect && (() => { const f = ghost.from, k = draft.rect, sx = (k[2] - k[0]) / (f[2] - f[0] || 1), sy = (k[3] - k[1]) / (f[3] - f[1] || 1), g = ghost.rect; return <image href={ghost.url} preserveAspectRatio="none" x={S(k[0] + (g[0] - f[0]) * sx)} y={S(k[1] + (g[1] - f[1]) * sy)} width={S((g[2] - g[0]) * sx)} height={S((g[3] - g[1]) * sy)} /> })()}
    </svg>
    {t === 'select' && data.links.map(l => <a key={'l' + l.index} class="pdf-link no-drag" data-tip={l.external ? l.uri : `Page ${l.page + 1}`} style={pos(l.rect, S)} onClick={e => { e.preventDefault(); l.external ? host.call('external', l.uri) : l.page >= 0 && jump(d, { page: l.page, y: l.y }) }} onContextMenu={e => { e.preventDefault(); guard(async () => { const v = await ask({ kind: 'link', title: 'Edit link', pages: d.pages.value.length, uri: l.external ? l.uri : '', page: l.page, removable: true }); if (v) await d.do('editLink', { page: i, index: l.index, ...(v.remove ? { remove: true } : { uri: v.uri || `#page=${v.page + 1}` }) }) })() }} />)}
    {fieldsOn && data.fields.map(f => <Field key={f.id} d={d} f={f} S={S} scale={scale} design={t !== 'select'} picked={picked?.kind === 'field' && picked.id === f.id} />)}
    {t === 'edit' && near && <EditLayer d={d} i={i} scale={scale} ver={ver} canvas={cv} />}
    {d.editing.value?.page === i && <TextEditor key={JSON.stringify([d.editing.value.at, d.editing.value.block?.id])} d={d} i={i} scale={scale} canvas={cv} ed={d.editing.value} />}
    {many && (() => { const l = data.annots.filter(a => many.includes(a.id)), b = boundsOf(l); return b && <><Handles rect={draft?.kind === 'box' ? draft.rect : b} S={S} scale={scale} onStart={() => lift(many, b)} onDrag={r => setDraft({ kind: 'box', rect: r })} onEnd={r => commit('moveAnnot', { ids: many, from: b, to: r })} />{!draft && <ManyBar d={d} page={i} list={l} S={S} box={box} rect={b} />}</> })()}
    {pa?.points?.length <= 24 && (!draft || draft.kind === 'nodes') && <Handles nodes line={pa.points} S={S} scale={scale} onLine={(l, end) => { if (!end) setDraft({ kind: 'nodes', pts: pa.type === 'Polygon' ? [...l, l[0]] : l }); else commit('setPoints', { id: pa.id, points: l, ...(pa.measure ? { measure: pa.type === 'Polygon' ? measureText(areaOf(l), true) : measureText(l.reduce((s, v, n) => n ? s + Math.hypot(v[0] - l[n - 1][0], v[1] - l[n - 1][1]) : 0, 0)) } : {}) }) }} />}
    {pa?.callout && (!draft || draft.kind === 'nodes') && <Handles nodes line={[pa.callout[0]]} S={S} scale={scale} onLine={(l, end) => { if (!end) setDraft({ kind: 'nodes', pts: [l[0], pa.callout.at(-1)] }); else commit('setCallout', { id: pa.id, tip: l[0] }) }} />}
    {pa && !(draft?.kind === 'nodes') && <Handles rect={draft?.kind === 'box' ? draft.rect : shapeBox} S={S} scale={scale} line={pa.line} resize={!pa.quads?.length && !/^(Text|Caret|FileAttachment)$/.test(pa.type) && !pa.line && !(pa.points?.length <= 24)} ratio={pa.type === 'Stamp'} onStart={() => lift([pa.id], shapeBox)} onDrag={r => setDraft({ kind: 'box', rect: r })} onEnd={r => commit('moveAnnot', { id: pa.id, from: shapeBox, to: r })} onLine={(l, end) => { if (!end) setDraft({ kind: 'line', a: l[0], b: l[1], rect: norm(...l) }); else commit('setLine', { id: pa.id, line: l }) }} />}
    {pa && draft?.kind !== 'box' && <AnnotBar d={d} a={pa} S={S} box={box} open={picked.open} all={data.annots} />}
    {sel?.done && t === 'select' && selRects.length > 0 && ordered(sel)[1].page === i && <SelectionBar d={d} r={selRects.at(-1)} top={selRects[0]} S={S} box={box} />}
    {t === 'crop' && d.current.value === i && <CropBox d={d} i={i} S={S} scale={scale} box={box} />}
    <span class="page-no">{i + 1}</span>
  </div>
}
export const pos = (r, S) => ({ left: S(r[0]), top: S(r[1]), width: S(r[2] - r[0]), height: S(r[3] - r[1]) })

// The size of a shape while you draw it, at the scale used for measuring.
function Draft(q) { const { d, S, t } = q, b = d.rect, long = /^(line|arrow)$/.test(d.kind); return <><DraftShape {...q} />{b && isShape(t) && d.kind === t && <text class="size" x={S((b[0] + b[2]) / 2)} y={S(b[3]) + 20}>{long ? measureText(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1])) : `${measureText(b[2] - b[0]).replace(/ \S+$/, '')} × ${measureText(b[3] - b[1])}`}</text>}</> }
function DraftShape({ d, S, R, st, t, g }) {
  if (/^(distance|area|perimeter)$/.test(t) && lineOf(dashFor(st.dash, 1)) !== 'solid') st = { ...st, dash: 'solid' }
  const w = S(st.width), ln = { stroke: st.shape, 'stroke-width': w, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: st.opacity, 'stroke-dasharray': dashFor(st.dash, st.width)?.map(S).join(' ') }, path = p => p.map((q, k) => `${k ? 'L' : 'M'}${S(q[0])} ${S(q[1])}`).join('')
  if (d.kind === 'erase') return <circle class="eraser-tip" cx={S(d.at[0])} cy={S(d.at[1])} r={st.eraserSize / 2} />
  if (d.kind === 'lasso') return <path class={cx('lasso', d.box && 'box')} d={path(d.pts) + 'Z'} />
  if (d.kind === 'nodes') return <path class="lasso box" d={path(d.pts)} />
  if (d.kind === 'space') return <g class="gap-line"><path d={`M0 ${S(d.from)}H4000M0 ${S(d.at)}H4000`} /></g>
  if (d.kind === 'triangle' || d.kind === 'diamond') return <path d={path(boxed(d.kind, d.a, d.b)) + 'Z'} {...ln} fill={st.fill || 'none'} />
  if (d.kind.startsWith('s:')) { const q = build(d.kind, d.a, d.b, st.width); return <path d={q.poly ? path(q.poly) + 'Z' : q.lines.map(path).join('')} {...ln} fill={(q.poly && st.fill) || 'none'} /> }
  if (d.kind === 'axes') return <path d={axes(d.rect, st.width).map(path).join('')} {...ln} stroke-dasharray={undefined} />
  if (d.kind === 'callout') return <g><path d={path([d.a, d.b])} class="lasso box" /><rect class="draft" x={S(d.b[0]) - (d.b[0] < d.a[0] ? S(150) : 0)} y={S(d.b[1] - 15)} width={S(150)} height={S(30)} /></g>
  if (d.kind === 'poly') return <g><path d={path(t === 'curve' ? curveThrough([...d.pts, d.at]) : [...d.pts, d.at])} {...ln} /><circle class="node" cx={S(d.pts[0][0])} cy={S(d.pts[0][1])} r="4" /></g>
  if (d.kind === 'place' && g) { const W = g.w, H = W * g.ratio; return <image href={g.url} x={S(d.at[0] - W / 2)} y={S(d.at[1] - H / 2)} width={S(W)} height={S(H)} opacity=".75" /> }
  if (d.kind === 'line' || d.kind === 'arrow' || d.kind === 'distance') return <g><path d={path([d.a, d.b])} {...ln} />{d.kind === 'distance' && <text class="measure" x={S((d.a[0] + d.b[0]) / 2)} y={S((d.a[1] + d.b[1]) / 2) - 8}>{measureText(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]))}</text>}</g>
  if (d.kind === 'ellipse') return <ellipse cx={S((d.rect[0] + d.rect[2]) / 2)} cy={S((d.rect[1] + d.rect[3]) / 2)} rx={S(d.rect[2] - d.rect[0]) / 2} ry={S(d.rect[3] - d.rect[1]) / 2} {...ln} fill={st.fill || 'none'} />
  if (d.kind === 'box' || !d.rect) return null
  if (d.kind === 'cloud' || (d.kind === 'rect' && t === 'rect')) return R(d.rect, '', 'd', { ...ln, fill: st.fill || 'none' })
  return R(d.rect, t === 'redact' ? 'draft redact' : 'draft', 'd')
}

export function Handles({ rect: r, S, scale, line, resize = true, ratio, onStart, onDrag, onEnd, onLine, move, nodes }) {
  const small = useRef(false), busy = useRef(false)
  const grab = (e, kx, ky) => {
    if (e.button && e.pointerType !== 'pen') return; e.stopPropagation(); e.preventDefault(); const s = [e.clientX, e.clientY], el = e.currentTarget; el.setPointerCapture(e.pointerId); let to = r, on = false; busy.current = true
    const mv = m => { const dx = (m.clientX - s[0]) / scale, dy = (m.clientY - s[1]) / scale; if (!on) { on = true; onStart?.() }
      if (kx === 'm') to = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]; else { to = [...r]; if (kx < 0) to[0] = Math.min(r[2] - 6, r[0] + dx); if (kx > 0) to[2] = Math.max(r[0] + 6, r[2] + dx); if (ky < 0) to[1] = Math.min(r[3] - 6, r[1] + dy); if (ky > 0) to[3] = Math.max(r[1] + 6, r[3] + dy); if ((ratio ? !m.shiftKey : m.shiftKey) && kx && ky) { const q = (r[3] - r[1]) / (r[2] - r[0]), w = to[2] - to[0]; if (ky > 0) to[3] = to[1] + w * q; else to[1] = to[3] - w * q } } onDrag(to) }
    const up = () => { busy.current = false; el.removeEventListener('pointermove', mv); if (on) onEnd(to) }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up, { once: true })
  }
  const end = (e, n) => { e.stopPropagation(); const pg = e.currentTarget.closest('.page').getBoundingClientRect(), el = e.currentTarget; el.setPointerCapture(e.pointerId); let l = line; const mv = m => { l = [...line]; l[n] = [(m.clientX - pg.left) / scale, (m.clientY - pg.top) / scale]; onLine(l) }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', () => { el.removeEventListener('pointermove', mv); if (l !== line) onLine(l, true) }, { once: true }) }
  if (line) return <>{line.map((p, n) => <i key={n} class="handle no-page" style={{ left: S(p[0]), top: S(p[1]) }} onPointerDown={e => end(e, n)} />)}</>
  if (!busy.current) small.current = S(Math.min(r[2] - r[0], r[3] - r[1])) < 36 // handles would cover something this small, so keep one, outside it
  const tiny = small.current
  return <div class={cx('picked', tiny && 'tiny', move && 'movable no-page')} style={pos(r, S)} onPointerDown={move ? e => grab(e, 'm') : undefined}>{resize && [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].filter(k => tiny ? k[0] > 0 && k[1] > 0 : !ratio || (k[0] && k[1])).map(([x, y]) => <i key={x + ',' + y} class="handle no-page" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x && y ? (x === y ? 'nwse-resize' : 'nesw-resize') : x ? 'ew-resize' : 'ns-resize' }} onPointerDown={e => grab(e, x, y)} />)}</div>
}

// A small bar that sits next to whatever is selected, flipping below when there is no room above.
export function Bar({ r, top = r, S, box, children, class: c }) {
  const ref = useRef(), [p, setP] = useState(null)
  useEffect(() => { const el = ref.current, pg = el.closest('.page').getBoundingClientRect(), v = el.closest('.viewer').getBoundingClientRect(), h = el.offsetHeight, w = el.offsetWidth, mid = pg.left + S((r[0] + r[2]) / 2), x = clamp(mid - w / 2, v.left + 10, Math.max(v.left + 10, v.right - w - 10)), above = pg.top + S(top[1]) - h - 12; const y = above > v.top + 6 ? above : Math.min(pg.top + S(r[3]) + 12, v.bottom - h - 80); setP({ left: x - pg.left, top: y - pg.top }) }, [r.join(), box.w, children?.length])
  return <div ref={ref} class={cx('bar no-page', c, p && 'in')} style={p || { visibility: 'hidden' }} onPointerDown={e => e.stopPropagation()}>{children}</div>
}
function SelectionBar({ d, r, top, S, box }) {
  const mark = (type, k) => guard(() => markSelection(d, { type, color: style.value[k], author: author() }))
  return <Bar r={r} top={top} S={S} box={box}>
    <Btn icon="copy" tip="Copy" keys={keyOf('copy')} onClick={guard(async () => { if (!d.info.value.perm.copy) throw new Error('This document does not allow copying text.'); await host.call('copyText', await selectedText(d)); toast('Copied'); d.sel.value = null })} /><i class="div" />
    <Btn icon="highlight" tip="Highlight" onClick={mark('Highlight', 'highlight')} /><Btn icon="underline" tip="Underline" onClick={mark('Underline', 'underline')} /><Btn icon="strike" tip="Strike through" onClick={mark('StrikeOut', 'strike')} />
    <Btn icon="note" tip="Comment" onClick={guard(async () => { const v = await ask({ kind: 'text', title: 'Comment on this text', multiline: true, ok: 'Add comment' }); if (v) await markSelection(d, { type: 'Highlight', color: style.value.highlight, author: author(), contents: v }) })} /><Btn icon="replace" tip="Suggest a replacement" onClick={guard(async () => { const v = await ask({ kind: 'text', title: 'Replace this text with', multiline: true, ok: 'Suggest' }); if (!v) return; const [a, b] = ordered(d.sel.value); if (a.page !== b.page) throw new Error('Select text on one page to suggest a replacement.'); const t = await d.text(a.page); await d.do('markReplace', { page: a.page, rects: rects(t, a.ix, b.ix), contents: v, author: author(), color: style.value.strike }); d.sel.value = null })} /><i class="div" />
    <Btn icon="link" tip="Link" onClick={guard(async () => { const v = await ask({ kind: 'link', title: 'Add a link', pages: d.pages.value.length }); if (!v) return; const [a, b] = ordered(d.sel.value); for (let p = a.page; p <= b.page; p++) { const t = await d.text(p); for (const q of rects(t, p === a.page ? a.ix : 0, p === b.page ? b.ix : t.chars.length)) await d.do('addLink', { page: p, rect: q, uri: v.uri || `#page=${v.page + 1}` }) } d.sel.value = null })} />
    <Btn icon="redact" tip="Mark for redaction" onClick={guard(async () => { await markSelection(d, { type: 'Redact' }); toast('Marked. Apply redactions to remove it for good.', { action: { label: 'Review', run: () => { sheet.value = { id: 'redact' } } } }) })} />
  </Bar>
}
const NAMES = { Text: 'Note', FreeText: 'Text box', StrikeOut: 'Strikethrough', Square: 'Rectangle', Circle: 'Ellipse', PolyLine: 'Polyline', Ink: 'Drawing', Redact: 'Redaction', Caret: 'Insert text', FileAttachment: 'Attached file' }
export const annotName = a => a.cover ? 'Cover' : a.obj ? { plot: 'Graph', tex: 'Equation', chart: 'Chart' }[JSON.parse(a.obj).kind] || 'Drawing' : a.measure ? 'Measurement' : a.count !== undefined ? `Number ${a.count}` : a.callout ? 'Callout' : a.pen === 'marker' ? 'Highlighter' : NAMES[a.type] || a.type
function AnnotBar({ d, a, S, box, open, all }) {
  const [note, setNote] = useState(!!open), [more, setMore] = useState(false), up = guard(props => d.do('updateAnnot', { page: a.page, id: a.id, props })), del = guard(async () => { d.picked.value = null; await d.do('deleteAnnot', { page: a.page, id: a.id }) }), ta = useRef(), free = a.type === 'FreeText'
  useEffect(() => { if (open) setNote(true) }, [open]); useEffect(() => { if (note) setTimeout(() => ta.current?.focus(), 30) }, [note])
  const save = () => { const v = ta.current?.value; if (v !== undefined && v !== a.contents) { if (free) { const lines = v.split('\n'), size = a.font.size, box = a.box ?? a.rect, w = Math.max(box[2] - box[0], 60), need = lines.reduce((s, l) => s + Math.max(1, Math.ceil(l.length * size * 0.5 / w)), 0) * size * 1.25 + 6; if (need > box[3] - box[1]) return guard(async () => { await d.do('moveAnnot', { page: a.page, id: a.id, from: box, to: [box[0], box[1], box[2], box[1] + need] }); await up({ contents: v }) })() } up({ contents: v }) } }
  const saveRef = useRef(); saveRef.current = save; useEffect(() => { d.flushNote = () => saveRef.current(); return () => { d.flushNote = null } }, [])
  if (a.type === 'Redact') return <Bar r={a.rect} S={S} box={box}><span class="lbl">Marked for redaction</span><Btn label="Review all" onClick={() => { sheet.value = { id: 'redact' } }} /><Btn icon="trash" tip="Remove mark" keys="Del" onClick={del} /></Bar>
  return <Bar r={a.rect} S={S} box={box} class={note || more ? 'tall' : ''}>
    <div class="row">
      {(a.type !== 'Stamp' || a.count !== undefined) && <Swatches value={free ? a.font.color : a.color} onChange={c => up(free ? { font: { color: c } } : { color: c, ...(a.ends?.end === 'ClosedArrow' ? { fill: c } : {}) })} list={['#111111', '#e03131', '#ffd83d', '#2f9e44', '#1c7ed6']} />}
      {a.obj && <Btn icon="edit" label="Edit" tip="Change this graph, equation or chart" onClick={() => openArt(a)} />}{a.type === 'FileAttachment' && <Btn icon="download" label={a.file} tip="Save the attached file" onClick={guard(async () => saveBytes(await engine('attachedFile', { doc: d.id, page: a.page, id: a.id }), a.file || 'file', d))} />}{!/^(Text|Caret|FileAttachment|Stamp)$/.test(a.type) && <Btn icon="settings" tip="Appearance" on={more} onClick={() => { setMore(!more); setNote(false) }} />}<Btn icon={free ? 'edit' : 'note'} tip={free ? 'Edit text' : 'Comment'} on={note} onClick={() => { if (note) save(); setNote(!note); setMore(false) }} />
      <Btn icon="trash" tip="Delete" keys="Del" onClick={del} /><Btn icon="more" tip="More" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); marksMenu(d, { x: r.left, y: r.bottom + 6, page: a.page, annot: a, marks: true }) }} />
    </div>
    {more && !(a.type === 'Stamp') && <div class="col">
      {free && <><label class="fld"><span>Size</span><Slider label="Text size" min={6} max={72} value={a.font.size} onDone={v => up({ font: { size: v } })} unit=" pt" /></label><label class="fld"><span>Fill</span><Swatches none value={a.color} onChange={c => up({ background: c })} list={['#ffffff', '#fff3bf', '#d3f9d8', '#d0ebff']} /></label><label class="fld"><span>Font</span><select value={a.font.name} onChange={e => up({ font: { name: e.currentTarget.value } })}><option value="Helv">Sans</option><option value="TiRo">Serif</option><option value="Cour">Mono</option></select></label></>}
      {free && <label class="fld"><span>Border</span><Slider label="Border width" min={0} max={6} step={0.5} value={a.width} onDone={v => up({ width: v })} unit=" pt" /></label>}{a.line && !a.measure && <label class="fld"><span>Ends</span><select value={`${a.ends.start}|${a.ends.end}`} onChange={e => { const [start, end] = e.currentTarget.value.split('|'); up({ ends: { start, end }, ...(/Closed|Circle|Diamond/.test(e.currentTarget.value) ? { fill: a.color } : {}) }) }}>{[['None|None', 'Plain'], ['None|OpenArrow', 'Arrow'], ['None|ClosedArrow', 'Filled arrow'], ['OpenArrow|OpenArrow', 'Two arrows'], ['ClosedArrow|ClosedArrow', 'Two filled arrows'], ['None|Circle', 'Dot'], ['Butt|Butt', 'Bars'], ['None|Diamond', 'Diamond']].concat([`${a.ends.start}|${a.ends.end}`].filter(v => !/^(None\|(None|OpenArrow|ClosedArrow|Circle|Diamond)|OpenArrow\|OpenArrow|ClosedArrow\|ClosedArrow|Butt\|Butt)$/.test(v)).map(v => [v, 'Other'])).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}{a.line && a.measure && <Btn icon="distance" class="wide" label="Set the scale from this line" onClick={guard(async () => { const v = await ask({ kind: 'text', title: 'How long is this line really?', value: a.measure, ok: 'Set scale' }), m = v?.match(/^([\d.]+)\s*(\S+)$/); if (!m || !(+m[1] > 0)) return; const L = Math.hypot(a.line[1][0] - a.line[0][0], a.line[1][1] - a.line[0][1]); setStyle({ scale: { per: L / +m[1], unit: m[2] } }); await up({ contents: `${m[1]} ${m[2]}`, measure: `${m[1]} ${m[2]}` }); toast('Scale set. New measurements will use it.') })} />}
      {a.width !== undefined && !free && <label class="fld"><span>Width</span><Slider label="Line width" min={0.5} max={24} step={0.5} value={a.width} onDone={v => up({ width: v })} say={v => sayWidth(v, units())} /></label>}
      {a.width !== undefined && !free && (!a.ink || new Set(a.ink.flatMap(q => [q[2], q.at(-1)]).map(v => v.toFixed(1))).size < 2) && !a.cloudy && <label class="fld"><span>Style</span><select aria-label="Line style" value={lineOf(a.dash)} onChange={e => up({ dash: dashFor(e.currentTarget.value, a.width) ?? [] })}>{LINES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}{a.fill !== undefined && !a.line && a.type !== 'PolyLine' && <label class="fld"><span>Fill</span><Swatches none value={a.fill} onChange={c => up({ fill: c })} list={['#ffffff', '#ffd83d', '#d3f9d8', '#d0ebff']} /></label>}
      <label class="fld"><span>Opacity</span><Slider label="Opacity" min={10} max={100} value={a.opacity * 100} onDone={v => up({ opacity: v / 100 })} unit="%" /></label>
      <Btn icon="check" label="Use for new marks" onClick={() => { const k = { Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strike', Squiggly: 'squiggly', FreeText: 'text' }[a.type] || 'shape'; if (a.pen === 'marker') setStyle({ marker: a.color, markerWidth: a.width, markerOpacity: a.opacity }); else if (a.ink) setStyle({ pens: style.value.pens.map((p, n) => n === style.value.pen ? { ...p, color: a.color, width: a.width } : p), opacity: a.opacity }); else setStyle({ [k]: free ? a.font.color : a.color, opacity: a.opacity, ...(a.width ? { width: a.width } : {}), ...(free ? { fontSize: a.font.size } : {}) }); toast('Saved as your default') }} />
    </div>}
    {note && <div class="col"><textarea ref={ta} class="note" rows={free ? 2 : 3} defaultValue={a.contents} placeholder={free ? 'Type your text' : 'Write a comment'} onBlur={save} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || (!e.shiftKey && !free)))) { e.preventDefault(); save(); setNote(false) } }} />
      {all.filter(x => x.replyTo === a.id).map(x => <p class="reply" key={x.id}><b>{x.author || 'Unknown'}</b> {x.contents}</p>)}</div>}
  </Bar>
}

function Field({ d, f, S, scale, design, picked }) {
  const r = f.rect, [drag, setDrag] = useState(null), box = pos(drag || r, S), set = guard(v => d.do('setField', { page: f.page, id: f.id, value: v })), fs = { fontSize: S(f.size || Math.min(12, (r[3] - r[1]) * 0.62)) }
  if (design) return <>{!picked ? <button type="button" class="field design no-page" style={box} onPointerDown={e => { e.stopPropagation(); d.picked.value = { kind: 'field', page: f.page, id: f.id } }}><span>{f.name}</span></button> : <><Handles move rect={drag || r} S={S} scale={scale} onDrag={setDrag} onEnd={to => { d.do('editField', { page: f.page, id: f.id, rect: to }).then(() => setTimeout(() => setDrag(null), 80), fail) }} />{!drag && <FieldBar d={d} f={f} S={S} box={{ w: 0 }} />}</>}</>
  if (f.type === 'button' || f.readonly) return null
  const c = { class: 'field no-page', style: { ...box, ...fs }, 'aria-label': f.label || f.name, required: f.required }
  if (f.type === 'signature') return f.signed ? null : <button type="button" {...c} class="field sig no-page" onClick={() => { sheet.value = { id: 'certify', spot: { page: f.page, rect: f.rect } } }}>Sign here</button>
  if (f.type === 'checkbox' || f.type === 'radiobutton') return <input {...c} type={f.type === 'checkbox' ? 'checkbox' : 'radio'} checked={f.on} class="field tick no-page" onClick={e => { e.preventDefault(); set(f.type === 'checkbox' ? !f.on : true) }} />
  if (f.options) return <select {...c} value={f.value} class="field pick no-page" size={f.type === 'listbox' ? Math.max(2, f.options.length) : undefined} onChange={e => set(e.currentTarget.value)}><option value="" />{f.options.map(o => <option key={o}>{o}</option>)}</select>
  const p = { ...c, defaultValue: f.value, maxLength: f.max || undefined, onChange: e => { if (e.currentTarget.value !== f.value) set(e.currentTarget.value) }, onKeyDown: e => { e.stopPropagation(); if (e.key === 'Escape') { e.currentTarget.value = f.value; e.currentTarget.blur() } if (e.key === 'Enter' && !f.multiline) e.currentTarget.blur() } }
  return f.multiline ? <textarea key={f.value} {...p} /> : <input key={f.value} type={f.password ? 'password' : 'text'} {...p} />
}
function FieldBar({ d, f, S, box }) {
  const up = guard(p => d.do('editField', { page: f.page, id: f.id, ...p })), [opts, setOpts] = useState(false)
  return <Bar r={f.rect} S={S} box={box} class={opts ? 'tall' : ''}><div class="row"><input class="name" aria-label="Field name" key={f.name} defaultValue={f.name} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur() }} onChange={e => e.currentTarget.value.trim() && up({ name: e.currentTarget.value.trim() })} /><Btn icon="settings" tip="Options" on={opts} onClick={() => setOpts(!opts)} /><Btn icon="trash" tip="Delete field" keys="Del" onClick={() => { d.picked.value = null; up({ remove: true }) }} /></div>
    {opts && <div class="col"><label class="check"><input type="checkbox" checked={f.required} onChange={e => up({ required: e.currentTarget.checked })} /> Required</label>{f.type === 'text' && <><label class="check"><input type="checkbox" checked={f.multiline} onChange={e => up({ multiline: e.currentTarget.checked })} /> Multiple lines</label><label class="fld"><span>Text size</span><Slider label="Text size" min={0} max={36} value={f.size} onDone={v => up({ size: v })} unit={f.size ? ' pt' : ''} /></label></>}{f.options && <textarea class="note" rows={4} aria-label="Choices, one per line" defaultValue={f.options.join('\n')} onKeyDown={e => e.stopPropagation()} onChange={e => up({ options: e.currentTarget.value.split('\n').map(s => s.trim()).filter(Boolean) })} />}</div>}</Bar>
}
function CropBox({ d, i, S, scale, box }) {
  const W = box.w / scale, H = box.h / scale, r = d.crop.value?.rect ?? [W * 0.06, H * 0.06, W * 0.94, H * 0.94], set = q => { d.crop.value = { page: i, rect: [clamp(q[0], 0, W), clamp(q[1], 0, H), clamp(q[2], 0, W), clamp(q[3], 0, H)] } }
  useEffect(() => { if (!d.crop.value) set(r) }, [])
  return <><svg class="over dim" width={box.w} height={box.h}><path fill-rule="evenodd" d={`M0 0H${box.w}V${box.h}H0ZM${S(r[0])} ${S(r[1])}V${S(r[3])}H${S(r[2])}V${S(r[1])}Z`} /></svg><Handles move rect={r} S={S} scale={scale} onDrag={set} onEnd={set} /></>
}
export { Icon }
