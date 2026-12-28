import { mupdf, Matrix, Rect, hex, rgb, rectOf, union, f, pt, bytesOf, tag } from './core.js'
import { evenWidth, outline, eraseStroke, cutStroke, strokeDistance } from '../ink/stroke.js'
import { lineOf } from '../ink/lines.js'
import { hull, cover, within, areaOf } from '../ink/scribble.js'

const enc = new TextEncoder()
const quad = r => [r[0], r[1], r[2], r[1], r[0], r[3], r[2], r[3]]
const MARKUP = ['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Redact']
const idOf = a => a.getObject().asIndirect()
const all = (doc, i) => doc.page(i).getAnnotations().filter(a => a.getType() !== 'Popup' && a.getType() !== 'Link')
export function findAnnot(doc, i, id) {
  const a = all(doc, i).find(a => idOf(a) === id); if (!a) throw new Error('That annotation no longer exists.'); return a
}
const safe = (fn, d) => { try { return fn() } catch { return d } }
const str = o => o.isString() ? o.asString() : o.isName() ? o.asName() : ''
const numbers = o => { const v = []; if (o.isArray()) o.forEach(x => v.push(x.isNumber() ? x.asNumber() : 0)); return v }
const pairs = v => { const o = []; for (let k = 0; k + 1 < v.length; k += 2) o.push([v[k], v[k + 1]]); return o }

// Everything the interface needs to know about each annotation. Descriptions are cached until one is changed,
// so a page with thousands of pen strokes stays quick to work on.
export function listAnnots(doc, i) {
  const list = [], states = []
  for (const a of all(doc, i)) { const id = idOf(a); let e = doc.annots.get(id); if (!e || e.page !== i) doc.annots.set(id, e = describe(doc, i, a, id)); (e.state ? states : list).push(e.state ? e : { ...e }) }
  for (const s of states) { const a = list.find(x => x.id === s.replyTo); if (a) { a.status = s.state === 'None' ? null : s.state; a.statusBy = s.author } }
  return list
}
// Every text box gets a pointer line from MuPDF; only this intent means it is shown.
const isCallout = o => str(o.get('IT')) === 'FreeTextCallout' && o.get('CL').isArray()
function describe(doc, i, a, id) {
  const type = a.getType(), o = a.getObject(), da = type === 'FreeText' ? safe(() => a.getDefaultAppearance(), null) : null
  const irt = o.get('IRT'), cl = isCallout(o) ? pairs(numbers(o.get('CL'))) : [], old = str(o.get('FolioStatus')), T = cl.length ? doc.page(i).getTransform() : null
  return {
    id, page: i, type, rect: a.getBounds(), contents: a.getContents() || '', author: a.hasAuthor() ? a.getAuthor() || '' : '',
    date: safe(() => a.getModificationDate()?.getTime(), 0) || 0, color: safe(() => { const c = a.getColor(); return c.length ? hex(c) : null }, null),
    fill: a.hasInteriorColor() ? safe(() => { const c = a.getInteriorColor(); return c.length ? hex(c) : null }, null) : undefined,
    opacity: a.getOpacity(), width: a.hasBorder() ? a.getBorderWidth() : undefined, icon: a.hasIcon() ? a.getIcon() : undefined,
    line: type === 'Line' ? a.getLine() : undefined, points: a.hasVertices() ? a.getVertices() : undefined, cloudy: a.hasBorderEffect() ? a.getBorderEffect() === 'Cloudy' : undefined,
    quads: a.hasQuadPoints() ? a.getQuadPoints().map(rectOf) : undefined, ends: type === 'Line' ? a.getLineEndingStyles() : undefined,
    font: da ? { name: da.font, size: da.size, color: da.color.length ? hex(da.color) : '#000000' } : undefined, align: type === 'FreeText' ? a.getQuadding() : undefined,
    dash: a.hasBorder() ? safe(() => a.getBorderDashPattern(), []) : undefined, replyTo: irt.isDictionary() ? irt.asIndirect() : null, group: irt.isDictionary() && str(o.get('RT')) === 'Group',
    status: old === 'Done' ? 'Completed' : old || null, state: type === 'Text' && irt.isDictionary() ? str(o.get('State')) || undefined : undefined,
    measure: str(o.get(tag(o, 'Measure'))) || null, obj: str(o.get('CdfObj')) || undefined, cover: str(o.get('CdfCover')) ? (doc.lifted.has(id) ? 'open' : 'shut') : undefined, count: o.get(tag(o, 'Count')).isNumber() ? o.get(tag(o, 'Count')).asNumber() : undefined,
    pen: type === 'Ink' && (str(o.get('IT')) === 'InkHighlight') ? 'marker' : undefined, ink: type === 'Ink' ? readInk(o, a, scaleOf(doc, i)) : undefined,
    callout: cl.length ? cl.map(q => pt(T, q[0], q[1])) : undefined, box: cl.length ? a.getRect() : undefined, file: type === 'FileAttachment' ? safe(() => doc.pdf.getFilespecParams(o.get('FS')).filename, '') || a.getContents() : undefined
  }
}

/* ---------- ink ---------- */
// Strokes are kept flat as [x, y, width, x, y, width, …] in page space.
function readInk(o, a, k) {
  const w = o.get(tag(o, 'W')), base = a.getBorderWidth() || 1
  return a.getInkList().map((s, n) => { const ws = w.isArray() ? numbers(w.get(n)) : [], out = new Float32Array(s.length * 3); s.forEach((p, j) => { out[j * 3] = p[0]; out[j * 3 + 1] = p[1]; out[j * 3 + 2] = ws[j] !== undefined ? ws[j] * k : base }); return out })
}
export const triples = s => { const o = []; for (let k = 0; k + 2 < s.length; k += 3) o.push([s[k], s[k + 1], s[k + 2]]); return o }
const scaleOf = (doc, i) => { const T = doc.page(i).getTransform(); return Math.hypot(T[0], T[1]) || 1 }
const r3 = v => Math.round(v * 1000) / 1000
/* Writes the strokes and draws them ourselves: other readers' ink has one width, so the pressure lives in
   the appearance, which every reader shows. */
function writeInk(doc, i, o, strokes, { color, opacity = 1, pen, dash }) {
  const pdf = doc.pdf, N = s => pdf.newName(s), T = doc.page(i).getTransform(), inv = Matrix.invert(T), k = 1 / (Math.hypot(T[0], T[1]) || 1), P = p => pt(inv, p[0], p[1])
  strokes = strokes.filter(s => s.length).map(s => s.length === 1 ? [s[0], [s[0][0] + 0.01, s[0][1], s[0][2]]] : s)
  let box = null, body = '', even = strokes.every(evenWidth); const c = rgb(color || '#000000').map(f).join(' '), n3 = v => String(r3(v))
  for (const s of strokes) for (const p of s) { const q = P(p), h = p[2] * k / 2 + 0.5; box = union(box, [q[0] - h, q[1] - h, q[0] + h, q[1] + h]) }
  if (even) {
    body = `${c} RG 1 J 1 j ${dash?.length ? `[${dash.map(d => f(d * k)).join(' ')}] 0 d ` : ''}\n`
    for (const s of strokes) body += `${n3(s[0][2] * k)} w ` + s.map((p, j) => { const q = P(p); return `${n3(q[0])} ${n3(q[1])} ${j ? 'l' : 'm'}` }).join('\n') + '\nS\n'
  } else {
    body = `${c} rg\n`
    for (const s of strokes) { for (const l of outline(s)) { const m = P(l.move); body += `${n3(m[0])} ${n3(m[1])} m\n`; for (const g of l.segs) { const q = [P(g)]; if (g.length === 6) q.push(P([g[2], g[3]]), P([g[4], g[5]])); body += q.map(z => `${n3(z[0])} ${n3(z[1])}`).join(' ') + (g.length === 6 ? ' c\n' : ' l\n') } body += 'h\n' } body += 'f\n' }
  }
  box = box.map(r3)
  const gs = { ca: opacity, CA: opacity }; if (pen === 'marker') gs.BM = N('Multiply')
  o.put('InkList', strokes.map(s => s.flatMap(p => P(p).map(r3)))); even ? o.delete(tag(o, 'W')) : o.put(tag(o, 'W'), strokes.map(s => s.map(p => r3(p[2] * k))))
  const ws = strokes.flat().map(p => p[2]).sort((a, b) => a - b), bs = { W: r3(ws[ws.length >> 1] * k), S: N(dash?.length ? 'D' : 'S') }; if (dash?.length) bs.D = dash
  o.put('BS', bs); o.put('C', rgb(color || '#000000')); o.put('CA', opacity); o.put('Rect', box)
  pen === 'marker' ? o.put('IT', N('InkHighlight')) : o.delete('IT')
  o.put('AP', { N: pdf.addStream(enc.encode(`/G gs ${body}`), { Type: N('XObject'), Subtype: N('Form'), BBox: box, Resources: { ExtGState: { G: gs } } }) })
}
const inkStyle = e => ({ color: e.color, opacity: e.opacity, pen: e.pen, dash: e.dash })
const stamp = d => 'D:' + d.toISOString().replace(/\D/g, '').slice(0, 14) + 'Z'
function newInk(doc, i, d) {
  const pdf = doc.pdf, po = doc.pdf.findPage(i), now = pdf.newString(stamp(new Date()))
  const o = pdf.addObject({ Type: pdf.newName('Annot'), Subtype: pdf.newName('Ink'), F: 4, P: po, M: now, CreationDate: now }); if (d.author) o.put('T', pdf.newString(d.author)); if (d.contents) o.put('Contents', pdf.newString(d.contents))
  writeInk(doc, i, o, d.ink.map(s => s.length && typeof s[0] === 'number' ? triples(s) : s.map(p => [p[0], p[1], p[2] ?? d.width ?? 1])), d)
  if (!po.get('Annots').isArray()) po.put('Annots', []); po.get('Annots').push(o); return o.asIndirect()
}
const inkOf = (doc, i, id) => listAnnots(doc, i).find(a => a.id === id)

// Outlines of drawn shapes as strokes, so the eraser can take a bite out of them too.
export function shapeStrokes(e) {
  const w = e.width ?? 1, S = l => l.map(p => [p[0], p[1], w]); if (e.measure || e.cloudy || e.fill && !e.line || !w) return null
  if (e.type === 'Ink') return e.ink.map(triples)
  if (e.type === 'Line') { const [a, b] = e.line, out = [S([a, b])], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], h = 6 * Math.max(1, w * 0.8), head = (p, s) => S([[p[0] - s * u[0] * h - u[1] * h * 0.5, p[1] - s * u[1] * h + u[0] * h * 0.5], p, [p[0] - s * u[0] * h + u[1] * h * 0.5, p[1] - s * u[1] * h - u[0] * h * 0.5]]); if (/Arrow/.test(e.ends?.end)) out.push(head(b, 1)); if (/Arrow/.test(e.ends?.start)) out.push(head(a, -1)); return out }
  if (e.type === 'Polygon') return [S([...e.points, e.points[0]])]; if (e.type === 'PolyLine') return [S(e.points)]
  const m = w / 2, [x0, y0, x1, y1] = [e.rect[0] + m, e.rect[1] + m, e.rect[2] - m, e.rect[3] - m]
  if (e.type === 'Square') return [S([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]])]
  if (e.type === 'Circle') return [S(Array.from({ length: 73 }, (_, k) => [(x0 + x1) / 2 + Math.cos(k * Math.PI / 36) * (x1 - x0) / 2, (y0 + y1) / 2 + Math.sin(k * Math.PI / 36) * (y1 - y0) / 2]))]
  return null
}
const ERASABLE = /^(Ink|Line|Square|Circle|Polygon|PolyLine)$/
export function eraseHits(doc, i, path, radius) {
  let b = null; for (const p of path) b = union(b, [p[0] - radius, p[1] - radius, p[0] + radius, p[1] + radius])
  return listAnnots(doc, i).filter(e => {
    if (!ERASABLE.test(e.type) || e.rect[0] > b[2] || e.rect[2] < b[0] || e.rect[1] > b[3] || e.rect[3] < b[1]) return false
    const s = shapeStrokes(e) ?? shapeStrokes({ ...e, measure: null, cloudy: false, fill: null, width: e.width || 1 }); return s.some(q => { for (let k = 0; k < path.length; k++) { const a = path[Math.max(0, k - 1)], z = path[k], n = Math.max(1, Math.ceil(Math.hypot(z[0] - a[0], z[1] - a[1]) / radius)); for (let j = 1; j <= n; j++) if (strokeDistance(q, a[0] + (z[0] - a[0]) * j / n, a[1] + (z[1] - a[1]) * j / n) < radius) return true } return false })
  })
}
export function erase(doc, i, hits, { path, radius, whole }) { for (const e of hits) whole ? deleteAnnot(doc, i, e.id) : carve(doc, i, e, q => eraseStroke(q, path, radius + Math.min(...q.map(p => p[2])) * 0.25)) }

/* A scribble over marks. Those mostly under it go; long strokes it only crosses lose the part underneath. Filling in a
   drawn shape is not rubbing it out, so closed shapes go only when the scribble clearly covers more than their inside. */
export function scratchHits(doc, i, path) {
  const area = hull(path), xs = area.map(p => p[0]), ys = area.map(p => p[1]), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], size = areaOf(area), out = []
  for (const e of listAnnots(doc, i)) {
    if (!ERASABLE.test(e.type) || e.pen === 'marker' || e.rect[0] > b[2] || e.rect[2] < b[0] || e.rect[1] > b[3] || e.rect[3] < b[1]) continue
    const closed = /^(Square|Circle|Polygon)$/.test(e.type), s = shapeStrokes(e) ?? shapeStrokes({ ...e, measure: null, cloudy: false, fill: null, width: e.width || 1 }), c = cover(s, path, area)
    if (closed) { if (c.share > 0.6 && size > (e.rect[2] - e.rect[0]) * (e.rect[3] - e.rect[1]) * 1.12) out.push({ e, hits: c.hits, whole: true }) }
    else if (c.share >= 0.5) out.push({ e, hits: c.hits, whole: true }); else if (c.hits >= 3 && c.under > 4) out.push({ e, hits: c.hits })
  }
  return out.some(h => h.hits >= 2) ? { area, list: out } : null
}
export function scratch(doc, i, { area, list }) { for (const { e, whole } of list) whole ? deleteAnnot(doc, i, e.id) : carve(doc, i, e, q => cutStroke(q, (x, y) => within(area, x, y))) }
// Take pieces out of a mark. cut(stroke) gives what is left of it, or null when it was not touched.
function carve(doc, i, e, take) {
  const s = shapeStrokes(e); if (!s) return deleteAnnot(doc, i, e.id)
  let cut = false; const out = s.flatMap(q => { const r = take(q); if (!r) return [q]; cut = true; return r }).filter(q => q.length > 2 || Math.hypot(q[0][0] - q.at(-1)[0], q[0][1] - q.at(-1)[1]) > 0.6)
  if (!cut) return
  if (!out.length) deleteAnnot(doc, i, e.id)
  else if (e.type === 'Ink') { writeInk(doc, i, findAnnot(doc, i, e.id).getObject(), out, inkStyle(e)); doc.touched.add(e.id) }
  else { newInk(doc, i, { ink: out, ...inkStyle(e), author: e.author, contents: e.contents }); deleteAnnot(doc, i, e.id) }
}

/* ---------- create and change ---------- */
// Draw a mark again after a change. Dotted lines need round ends, or their dots have no size.
function redraw(a) {
  a.update(); if (!a.hasBorder()) return; const d = safe(() => a.getBorderDashPattern(), []); if (!/dot/.test(lineOf(d))) return
  const n = a.getObject().get('AP', 'N'); if (n.isStream()) n.writeStream(enc.encode('1 J 1 j\n' + n.readStream().asString()))
}
export function applyProps(a, p) {
  const type = a.getType()
  if (p.contents !== undefined) a.setContents(p.contents)
  if (p.author !== undefined && a.hasAuthor()) a.setAuthor(p.author)
  if (p.font && type === 'FreeText') { const d = safe(() => a.getDefaultAppearance(), { font: 'Helv', size: 12, color: [0] }); a.setDefaultAppearance(p.font.name ?? d.font, p.font.size ?? d.size, p.font.color ? rgb(p.font.color) : d.color) }
  if (p.color !== undefined && type !== 'FreeText') a.setColor(p.color ? rgb(p.color) : [])
  if (type === 'FreeText' && p.background !== undefined) a.setColor(p.background ? rgb(p.background) : [])
  if (p.fill !== undefined && a.hasInteriorColor()) a.setInteriorColor(p.fill ? rgb(p.fill) : [])
  if (p.opacity !== undefined && type !== 'Stamp') a.setOpacity(p.opacity) // a stamp's own artwork would be redrawn; see fade()
  if (p.width !== undefined && a.hasBorder()) a.setBorderWidth(p.width)
  if (p.dash !== undefined && a.hasBorder()) { if (p.dash.length) { a.setBorderStyle('Dashed'); a.setBorderDashPattern(p.dash) } else { a.setBorderStyle('Solid'); a.clearBorderDash() } }
  if (p.cloudy !== undefined && a.hasBorderEffect()) { a.setBorderEffect(p.cloudy ? 'Cloudy' : 'None'); if (p.cloudy) a.setBorderEffectIntensity(1.5) }
  if (p.caption && type === 'Line') a.setLineCaption(true)
  if (p.align !== undefined && type === 'FreeText') a.setQuadding(p.align)
  if (p.icon && a.hasIcon()) a.setIcon(p.icon)
  if (p.measure && !a.getObject().get(tag(a.getObject(), 'Measure')).isNull()) a.getObject().put(tag(a.getObject(), 'Measure'), a._doc.newString(p.measure))
  if (p.ends && type === 'Line') a.setLineEndingStyles(p.ends.start ?? 'None', p.ends.end ?? 'None')
}

// Path of a callout's pointer: from what it points at, by way of a knee, to the nearest side of the box.
function calloutLine(b, tip) {
  const cy = (b[1] + b[3]) / 2, side = tip[0] < b[0] - 6 ? 0 : tip[0] > b[2] + 6 ? 2 : -1
  if (side < 0) return [tip, [Math.max(b[0] + 4, Math.min(b[2] - 4, tip[0])), tip[1] < cy ? b[1] : b[3]]]
  const s = side ? 1 : -1; return [tip, [b[side] + s * Math.min(22, Math.abs(tip[0] - b[side]) / 2), cy], [b[side], cy]]
}
function placeCallout(a, box, tip) { a.getObject().delete('CL'); a.setRect(box); a.setIntent('FreeTextCallout'); a.setCalloutLine(calloutLine(box, tip)); a.setCalloutStyle('OpenArrow') }

export function addAnnot(doc, i, d) {
  if (d.type === 'Ink') { const id = newInk(doc, i, d); doc.touched.add(id); return id }
  const a = doc.page(i).createAnnotation(d.type), o = a.getObject(), pdf = doc.pdf
  if (d.type === 'Text') { a.setRect([d.at[0], d.at[1], d.at[0] + 20, d.at[1] + 20]) }
  if (d.type === 'FileAttachment') {
    const N = s => pdf.newName(s), b = d.file; a.setRect([d.at[0] - 8, d.at[1] - 8, d.at[0] + 8, d.at[1] + 8]); a.setIcon('Paperclip')
    o.put('FS', pdf.addObject({ Type: N('Filespec'), F: pdf.newString(b.name), UF: pdf.newString(b.name), EF: { F: pdf.addStream(b.bytes, { Type: N('EmbeddedFile'), Subtype: N('application/octet-stream'), Params: { Size: b.bytes.length } }) } })); d = { ...d, contents: d.contents || b.name, color: d.color ?? '#ffd83d' }
  }
  if (d.rects) a.setQuadPoints(d.rects.map(quad))
  if (d.rect && a.hasRect()) a.setRect(d.rect)
  if (d.line) a.setLine(d.line[0], d.line[1])
  if (d.points) a.setVertices(d.points)
  if (d.type === 'FreeText') { a.setDefaultAppearance('Helv', 12, [0]); a.setBorderWidth(0); if (d.callout) placeCallout(a, d.rect, d.callout) }
  applyProps(a, d)
  if (d.cover) o.put('CdfCover', pdf.newString('1'))
  if (d.art) { artStamp(a, d.rect, d.art); o.put('CdfObj', pdf.newString(JSON.stringify(d.obj ?? {}))) } else if (d.image) {
    const img = new mupdf.Image(d.image); a.setStampImage(img); a.setRect(d.rect)
  } else if (d.count !== undefined) { numberStamp(a, d); o.put(tag(o, 'Count'), d.count) } else if (d.type === 'Stamp' && d.label) rubberStamp(a, d)
  if (d.type === 'Stamp' && d.opacity < 1) fade(doc, o, d.opacity)
  if (d.measure) o.put(tag(o, 'Measure'), pdf.newString(d.measure))
  if (d.replyTo) { o.put('IRT', pdf.newIndirect(d.replyTo)); if (d.group) o.put('RT', pdf.newName('Group')); else a.setFlags(a.getFlags() | 2) }
  const now = new Date(); a.setCreationDate(now); a.setModificationDate(now); a.setFlags(a.getFlags() | 4)
  if (!(d.image || d.art || d.label || d.count !== undefined)) redraw(a)
  const id = idOf(a); doc.touched.add(id); if (d.type === 'Stamp') doc.pages.delete(i) // let go of the live object, or later changes on this page would redraw our artwork as a stock stamp
  return id
}
// Editor's marks: strike the old words and hang the new ones on a caret, grouped as other PDF editors expect.
export function markReplace(doc, i, { rects, contents, author, color }) {
  const r = rects.at(-1), id = markInsert(doc, i, { at: [r[2], r[3]], size: r[3] - r[1], contents, author, color })
  addAnnot(doc, i, { type: 'StrikeOut', rects, color, author, replyTo: id, group: true }); return id
}
export const markInsert = (doc, i, { at, size = 12, contents, author, color }) => { const w = Math.max(5, Math.min(9, size * 0.6)); return addAnnot(doc, i, { type: 'Caret', rect: [at[0] - w / 2, at[1] - w * 0.75, at[0] + w / 2, at[1] + w * 0.55], contents, author, color }) }

// See-through stamps: wrap the original artwork instead of letting it be regenerated.
function fade(doc, o, v) {
  const pdf = doc.pdf, N = s => pdf.newName(s); let own = o.get(tag(o, 'Art')); if (!own.isStream()) { own = o.get('AP', 'N'); if (!own.isStream()) return; own.put('Group', { S: N('Transparency') }); o.put(tag(o, 'Art'), own) } // a group, so it fades as one picture
  const box = own.get('BBox'), m = own.get('Matrix'); o.put('CA', v); o.put('AP', { N: v >= 1 ? own : pdf.addStream(enc.encode('/G gs /X Do'), { Type: N('XObject'), Subtype: N('Form'), BBox: m.isArray() ? Rect.transform(numbers(box), numbers(m)) : numbers(box), Resources: { ExtGState: { G: { ca: v, CA: v } }, XObject: { X: own } }, Group: { S: N('Transparency') } }) })
}
function panelStamp(a, rect, draw) {
  const w = rect[2] - rect[0], h = rect[3] - rect[1], list = new mupdf.DisplayList([0, 0, w, h]), dev = new mupdf.DisplayListDevice(list), font = new mupdf.Font('Helvetica-Bold')
  draw(dev, w, h, font, t => [...t].reduce((n, ch) => n + font.advanceGlyph(font.encodeCharacter(ch), 0), 0)); dev.close()
  a.setAppearanceFromDisplayList(null, null, Matrix.identity, list); a.setRect(rect)
}
// Graphs, charts and equations: a drawing (see math/drawing.js) kept as real lines and letters.
const FACES = {}, face = i => FACES[(i.bold ? 'b' : '') + (i.italic ? 'i' : '')] ??= new mupdf.Font(i.bold ? i.italic ? 'Helvetica-BoldOblique' : 'Helvetica-Bold' : i.italic ? 'Helvetica-Oblique' : 'Helvetica')
function artStamp(a, rect, g) {
  panelStamp(a, rect, (dev, w, h) => {
    const RGB = mupdf.ColorSpace.DeviceRGB, m = [w / g.w, 0, 0, h / g.h, 0, 0], frame = new mupdf.Path(); frame.rect(0, 0, g.w, g.h); dev.clipPath(frame, false, m)
    for (const i of g.items) {
      if (i.d) { const p = new mupdf.Path(); for (const [c, ...v] of i.d) c === 'M' ? p.moveTo(...v) : c === 'L' ? p.lineTo(...v) : c === 'C' ? p.curveTo(...v) : p.closePath(); const al = i.opacity ?? 1; if (i.fill) dev.fillPath(p, false, m, RGB, rgb(i.fill), al); if (i.stroke) dev.strokePath(p, new mupdf.StrokeState({ lineCap: i.cap === 'butt' ? 'Butt' : 'Round', lineJoin: 'Round', lineWidth: i.width ?? 1, miterLimit: 10, ...(i.dash ? { dashes: i.dash, dashPhase: 0 } : {}) }), m, RGB, rgb(i.stroke), al) }
      else { const f = face(i), t = new mupdf.Text(), wide = [...i.text].reduce((n, ch) => n + f.advanceGlyph(f.encodeCharacter(ch), 0), 0) * i.size; t.showString(f, [i.size, 0, 0, -i.size, i.x - (i.anchor === 'middle' ? wide / 2 : i.anchor === 'end' ? wide : 0), i.y], i.text); dev.fillText(t, m, RGB, rgb(i.color || '#111111'), i.opacity ?? 1) }
    } dev.popClip()
  }); a.setContents('')
}
export function setArt(doc, i, id, { art, obj, rect }) { const a = findAnnot(doc, i, id), o = a.getObject(); doc.touched.add(id); o.delete(tag(o, 'Art')); artStamp(a, rect ?? a.getRect(), art); o.put('CdfObj', doc.pdf.newString(JSON.stringify(obj))); doc.pages.delete(i) }
function numberStamp(a, d) {
  panelStamp(a, d.rect, (dev, w, h, font, width) => {
    const RGB = mupdf.ColorSpace.DeviceRGB, c = rgb(d.color ?? '#e03131'), r = Math.min(w, h) / 2 - 0.5, k = 0.5523 * r, x = w / 2, y = h / 2, p = new mupdf.Path()
    p.moveTo(x + r, y); p.curveTo(x + r, y + k, x + k, y + r, x, y + r); p.curveTo(x - k, y + r, x - r, y + k, x - r, y); p.curveTo(x - r, y - k, x - k, y - r, x, y - r); p.curveTo(x + k, y - r, x + r, y - k, x + r, y); p.closePath(); dev.fillPath(p, false, Matrix.identity, RGB, c, 1)
    const t = String(d.count), z = Math.min(h * 0.62, w * 0.72 / width(t)), tx = new mupdf.Text(), light = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 0.62; tx.showString(font, [z, 0, 0, -z, (w - width(t) * z) / 2, y + z * 0.36], t); dev.fillText(tx, Matrix.identity, RGB, light ? [0.1, 0.1, 0.1] : [1, 1, 1], 1)
  }); a.setContents(String(d.count))
}
function rubberStamp(a, d) {
  const [x0, y0, x1, y1] = d.rect, w = x1 - x0, h = y1 - y0
  const list = new mupdf.DisplayList([0, 0, w, h]), dev = new mupdf.DisplayListDevice(list), font = new mupdf.Font('Helvetica-Bold'), c = rgb(d.color ?? '#c0392b'), RGB = mupdf.ColorSpace.DeviceRGB
  const p = new mupdf.Path(), s = Math.min(w, h), r = s * 0.16, o = s * 0.05, k = 0.5523 * r
  p.moveTo(o + r, o); p.lineTo(w - o - r, o); p.curveTo(w - o - r + k, o, w - o, o + r - k, w - o, o + r); p.lineTo(w - o, h - o - r); p.curveTo(w - o, h - o - r + k, w - o - r + k, h - o, w - o - r, h - o)
  p.lineTo(o + r, h - o); p.curveTo(o + r - k, h - o, o, h - o - r + k, o, h - o - r); p.lineTo(o, o + r); p.curveTo(o, o + r - k, o + r - k, o, o + r, o); p.closePath()
  dev.fillPath(p, false, Matrix.identity, RGB, c, 0.08)
  dev.strokePath(p, new mupdf.StrokeState({ lineCap: 'Round', lineJoin: 'Round', lineWidth: s * 0.05, miterLimit: 10 }), Matrix.identity, RGB, c, 1)
  const width = t => [...t].reduce((n, ch) => n + font.advanceGlyph(font.encodeCharacter(ch), 0), 0)
  const rows = [d.label, d.sub].filter(Boolean), sizes = rows.map((t, n) => Math.min((w - s * 0.4) / width(t), h * (rows.length > 1 ? (n ? 0.2 : 0.4) : 0.5)))
  let y = (h - sizes.reduce((n, z) => n + z * 1.05, 0)) / 2
  rows.forEach((t, n) => { const z = sizes[n], tx = new mupdf.Text(); tx.showString(font, [z, 0, 0, -z, (w - width(t) * z) / 2, y + z * 0.86], t); dev.fillText(tx, Matrix.identity, RGB, c, 1); y += z * 1.05 })
  dev.close()
  a.setAppearanceFromDisplayList(null, null, Matrix.identity, list); a.setContents(rows.join(' · ')); a.setRect(d.rect)
}

export function updateAnnot(doc, i, id, p) {
  const a = findAnnot(doc, i, id), type = a.getType(), o = a.getObject(); doc.touched.add(id)
  if (type === 'Ink') {
    const look = ['color', 'opacity', 'width', 'dash'].some(k => p[k] !== undefined), e = look && inkOf(doc, i, id)
    if (p.contents !== undefined) a.setContents(p.contents); if (p.author !== undefined) a.setAuthor(p.author)
    if (look) { const k = p.width ? p.width / (e.width || 1) : 1; writeInk(doc, i, o, e.ink.map(s => triples(s).map(q => [q[0], q[1], q[2] * k])), { ...inkStyle(e), ...(p.color ? { color: p.color } : {}), ...(p.opacity !== undefined ? { opacity: p.opacity } : {}), ...(p.dash ? { dash: p.dash } : {}) }) }
    o.put('M', doc.pdf.newString(stamp(new Date()))); return
  }
  if (type === 'Stamp' && o.get(tag(o, 'Count')).isNumber() && p.color) { numberStamp(a, { rect: a.getRect(), color: p.color, count: o.get(tag(o, 'Count')).asNumber() }); o.put('C', rgb(p.color)); o.delete(tag(o, 'Art')); doc.pages.delete(i); return }
  if (type === 'Stamp') { if (p.contents !== undefined) o.put('Contents', doc.pdf.newString(p.contents)); if (p.opacity !== undefined) fade(doc, o, p.opacity); return }
  applyProps(a, p)
  a.setModificationDate(new Date()); redraw(a)
}
// Review state, stored the way Acrobat and PDF-XChange do: as a hidden reply.
export function setStatus(doc, i, id, state, author) {
  const page = doc.page(i); findAnnot(doc, i, id).getObject().delete('FolioStatus'); doc.touched.add(id)
  for (const a of all(doc, i)) { const o = a.getObject(); if (o.get('IRT').isDictionary() && o.get('IRT').asIndirect() === id && !o.get('State').isNull()) { doc.touched.add(idOf(a)); page.deleteAnnotation(a) } }
  if (!state) return
  const r = findAnnot(doc, i, id).getBounds(), n = findAnnot(doc, i, addAnnot(doc, i, { type: 'Text', at: [r[0], r[1]], contents: `${state} set by ${author}`, author, replyTo: id })).getObject()
  n.put('State', doc.pdf.newString(state)); n.put('StateModel', doc.pdf.newString('Review'))
}

const GEOM = ['Rect', 'QuadPoints', 'Vertices', 'L', 'CL']
// Slide an annotation without redrawing it, so artwork made by other programs is kept exactly.
function shift(doc, i, o, dx, dy) {
  const m = Matrix.invert(doc.page(i).getTransform()), x = m[0] * dx + m[2] * dy, y = m[1] * dx + m[3] * dy, go = a => { for (let k = 0; k < a.length; k++) a.put(k, r3(a.get(k).asNumber() + (k % 2 ? y : x))) }
  for (const k of GEOM) if (o.get(k).isArray()) go(o.get(k)); if (o.get('InkList').isArray()) o.get('InkList').forEach(go)
}
// Map an annotation from one box to another; works for every geometry kind.
export function moveAnnot(doc, i, id, from, to) {
  const a = findAnnot(doc, i, id), o = a.getObject(), type = a.getType(), sx = (to[2] - to[0]) / (from[2] - from[0] || 1), sy = (to[3] - to[1]) / (from[3] - from[1] || 1); doc.touched.add(id)
  for (const b of all(doc, i)) { const q = b.getObject(); if (q.get('IRT').isDictionary() && q.get('IRT').asIndirect() === id && str(q.get('RT')) !== 'Group') { shift(doc, i, q, to[0] - from[0], to[1] - from[1]); doc.touched.add(idOf(b)) } }
  if (Math.abs(sx - 1) < 0.002 && Math.abs(sy - 1) < 0.002 || type === 'Text' || type === 'FileAttachment') return shift(doc, i, o, to[0] - from[0], to[1] - from[1])
  const P = p => [to[0] + (p[0] - from[0]) * sx, to[1] + (p[1] - from[1]) * sy]
  if (type === 'Ink') { const e = inkOf(doc, i, id), k = Math.sqrt(Math.abs(sx * sy)); return writeInk(doc, i, o, e.ink.map(s => triples(s).map(q => [...P(q), q[2] * k])), inkStyle(e)) }
  if (type === 'Line') { const l = a.getLine(); a.setLine(P(l[0]), P(l[1])) }
  else if (isCallout(o)) { const tip = inkOf(doc, i, id).callout[0], r = a.getRect(); placeCallout(a, [...P([r[0], r[1]]), ...P([r[2], r[3]])], tip) }
  else if (a.hasVertices()) a.setVertices(a.getVertices().map(P))
  else if (a.hasQuadPoints() && a.getQuadPoints().length) a.setQuadPoints(a.getQuadPoints().map(q => { const r = rectOf(q); return quad([...P([r[0], r[1]]), ...P([r[2], r[3]])]) }))
  else { const r = a.getRect(); a.setRect([...P([r[0], r[1]]), ...P([r[2], r[3]])]) }
  if (type !== 'Stamp') redraw(a)
}
export function setLine(doc, i, id, pts) { const a = findAnnot(doc, i, id); doc.touched.add(id); a.setLine(pts[0], pts[1]); redraw(a) }
export function setPoints(doc, i, id, pts, extra = {}) { const a = findAnnot(doc, i, id); doc.touched.add(id); a.setVertices(pts); if (extra.measure) { a.getObject().put(tag(a.getObject(), 'Measure'), doc.pdf.newString(extra.measure)); a.setContents(extra.measure) } redraw(a) }
export function setCallout(doc, i, id, tip) { const a = findAnnot(doc, i, id); doc.touched.add(id); placeCallout(a, a.getRect(), tip); redraw(a) }
export function deleteAnnot(doc, i, id) {
  const page = doc.page(i)
  for (const a of all(doc, i)) if (a.getObject().get('IRT').isDictionary() && a.getObject().get('IRT').asIndirect() === id) { doc.touched.add(idOf(a)); page.deleteAnnotation(a) }
  doc.touched.add(id); page.deleteAnnotation(findAnnot(doc, i, id))
}
// Bring marks in front of the others on the page, or put them behind.
export function restack(doc, i, ids, front) {
  const po = doc.pdf.findPage(i), move = [], rest = []; po.get('Annots').forEach(a => (ids.includes(a.asIndirect()) ? move : rest).push(a)); const arr = doc.pdf.newArray(); for (const a of front ? [...rest, ...move] : [...move, ...rest]) arr.push(a); po.put('Annots', arr)
}

/* ---------- copy and paste ---------- */
let clip = null
export function copyAnnots(doc, i, ids) {
  const pdf = new mupdf.PDFDocument(), map = pdf.newGraftMap(), list = listAnnots(doc, i), items = []
  for (const a of all(doc, i)) { const id = idOf(a); if (!ids.includes(id)) continue; const d = pdf.newDictionary(); a.getObject().forEach((v, k) => { if (!/^(P|Popup|IRT|RT|Parent|NM)$/.test(k)) d.put(k, map.graftObject(v)) }); items.push({ o: pdf.addObject(d), rect: list.find(e => e.id === id).rect }) }
  if (!items.length) return 0; clip?.pdf.destroy(); clip = { pdf, items, box: items.reduce((b, x) => union(b, x.rect), null) }; return items.length
}
export const clipInfo = () => clip && { count: clip.items.length, box: clip.box }
// Paste at `at` (the center of the group), or at the original place plus `by`.
export function pasteAnnots(doc, i, { at, by = 0 } = {}) {
  if (!clip) throw new Error('Nothing has been copied yet.')
  const map = doc.pdf.newGraftMap(), po = doc.pdf.findPage(i), T = doc.page(i).getTransform(), b = clip.box, B = doc.page(i).getBounds(), out = []
  let dx = by, dy = by; if (at) { dx = at[0] - (b[0] + b[2]) / 2; dy = at[1] - (b[1] + b[3]) / 2 }
  dx = Math.max(B[0] - b[0], Math.min(B[2] - b[2], dx)); dy = Math.max(B[1] - b[1], Math.min(B[3] - b[3], dy)); if (!po.get('Annots').isArray()) po.put('Annots', [])
  for (const x of clip.items) { const g = map.graftObject(x.o), o = g.isIndirect() ? g : doc.pdf.addObject(g), r = Rect.transform(numbers(o.get('Rect')), T); o.put('P', po); shift(doc, i, o, x.rect[0] + dx - r[0], x.rect[1] + dy - r[1]); po.get('Annots').push(o); out.push(o.asIndirect()); doc.touched.add(o.asIndirect()) }
  return out
}
export const attachedFile = (doc, i, id) => bytesOf(doc.pdf.getEmbeddedFileContents(findAnnot(doc, i, id).getObject().get('FS')))

// Marks on their own, on a clear background, to show under the pointer while they are dragged.
export function annotImage(doc, i, ids, scale) {
  const l = all(doc, i).filter(a => ids.includes(idOf(a))); let b = null; for (const a of l) b = union(b, a.getBounds()); if (!b) throw new Error('That annotation no longer exists.')
  const k = Math.min(scale, Math.sqrt(8e6 / Math.max(1, (b[2] - b[0]) * (b[3] - b[1])))), box = [Math.floor(b[0] * k), Math.floor(b[1] * k), Math.ceil(b[2] * k) + 1, Math.ceil(b[3] * k) + 1], p = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, box, true); p.clear()
  const dev = new mupdf.DrawDevice(Matrix.identity, p); for (const a of l) a.run(dev, Matrix.scale(k, k)); dev.close(); dev.destroy()
  const data = new Uint8ClampedArray(p.getPixels()); for (let q = 0; q < data.length; q += 4) { const al = data[q + 3]; if (al && al < 255) { data[q] = data[q] * 255 / al; data[q + 1] = data[q + 1] * 255 / al; data[q + 2] = data[q + 2] * 255 / al } } // ImageData is not premultiplied
  const r = { width: p.getWidth(), height: p.getHeight(), x: p.getX(), y: p.getY(), scale: k, data }; p.destroy(); return r
}

/* ---------- links ---------- */
export const links = (doc, i) => doc.page(i).getLinks().map((l, index) => {
  const uri = l.getURI(), ext = l.isExternal(); let page = -1, y = 0
  if (!ext) { const d = safe(() => doc.pdf.resolveLinkDestination(l), null); if (d) { page = d.page; y = d.y || 0 } }
  return { index, rect: l.getBounds(), uri, external: ext, page, y }
})
export function addLink(doc, i, rect, { uri, page }) { doc.page(i).createLink(rect, uri ?? doc.pdf.formatLinkURI({ type: 'Fit', chapter: 0, page, x: 0, y: 0, width: 0, height: 0, zoom: 0 })) }
export function editLink(doc, i, index, { remove, uri, page, rect }) {
  const p = doc.page(i), l = p.getLinks()[index]; if (!l) return
  if (remove) return p.deleteLink(l)
  if (rect) l.setBounds(rect)
  if (uri !== undefined) l.setURI(uri); else if (page !== undefined) l.setURI(doc.pdf.formatLinkURI({ type: 'Fit', chapter: 0, page, x: 0, y: 0, width: 0, height: 0, zoom: 0 }))
}
