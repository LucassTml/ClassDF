import * as mupdf from 'mupdf'
import { serialize } from './serialize.js'
export { mupdf }
export const { Matrix, Rect } = mupdf
mupdf.setLog(null)

export const f = v => (Math.abs(v) < 1e-5 ? '0' : String(+v.toFixed(4)))
export const mtx = m => m.map(f).join(' ')
export const rectOf = q => [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])]
export const union = (a, b) => a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : [...b]
export const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
export const hex = c => '#' + (c.length === 1 ? [c[0], c[0], c[0]] : c.length === 4 ? [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3])) : c).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')
export const rgb = h => h ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) : []
// Private keys this app adds to a PDF. Files marked up when it was called Folio keep their old keys and still work.
export const tag = (o, k) => o.get('Folio' + k).isNull() ? 'Cdf' + k : 'Folio' + k
export const bytesOf = buf => buf.asUint8Array().slice()

class LRU {
  constructor(max) { this.max = max; this.m = new Map() }
  get(k) { const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v) } return v }
  set(k, v) { this.m.set(k, v); if (this.m.size > this.max) { const [ok, ov] = this.m.entries().next().value; this.m.delete(ok); ov?.destroy?.() } return v }
  delete(k) { this.m.get(k)?.destroy?.(); this.m.delete(k) }
  clear() { for (const v of this.m.values()) v?.destroy?.(); this.m.clear() }
}

export const SAVE = 'garbage=2,compress=yes,compress-images=no'
export const SAVE_SMALL = 'garbage=deduplicate,compress=yes,compress-fonts=yes,compress-images=yes,objstms=yes'

export class PasswordError extends Error { constructor(wrong) { super(wrong ? 'That password did not work.' : 'This file is password protected.'); this.code = wrong ? 'WRONG_PASSWORD' : 'PASSWORD' } }

export function openPDF(bytes, password, magic = 'application/pdf') {
  const doc = mupdf.Document.openDocument(bytes, magic)
  if (doc.needsPassword()) {
    if (password == null) throw new PasswordError(false)
    if (!doc.authenticatePassword(password)) throw new PasswordError(true)
  }
  return doc
}

// Convert anything MuPDF reads (images, EPUB, CBZ, FB2, text) into a PDF.
export function toPDF(bytes, magic) {
  if (/^image\/(?!svg)/.test(magic)) {
    const pdf = new mupdf.PDFDocument(), img = new mupdf.Image(bytes)
    const dpi = img.getXResolution() || 96, k = 72 / Math.max(72, dpi)
    let w = img.getWidth() * k, h = img.getHeight() * k
    const max = 1190; if (Math.max(w, h) > max) { const s = max / Math.max(w, h); w *= s; h *= s }
    const ref = pdf.addImage(img)
    pdf.insertPage(-1, pdf.addPage([0, 0, w, h], 0, { XObject: { Im0: ref } }, `q ${f(w)} 0 0 ${f(h)} 0 0 cm /Im0 Do Q`))
    return pdf
  }
  const src = mupdf.Document.openDocument(bytes, magic)
  if (src.isReflowable?.()) src.layout(595, 842, 11)
  const buf = new mupdf.Buffer(), w = new mupdf.DocumentWriter(buf, 'pdf', 'compress')
  for (let i = 0; i < src.countPages(); i++) {
    const p = src.loadPage(i), dev = w.beginPage(p.getBounds())
    p.run(dev, Matrix.identity); dev.close(); w.endPage()
  }
  w.close()
  return openPDF(bytesOf(buf))
}

export class Doc {
  constructor(id, pdf, name) {
    this.id = id; this.pdf = pdf; this.name = name; this.rev = 0; this.savedRev = 0; this.fontsAdded = false
    this.pages = new LRU(12); this.lists = new LRU(6); this.texts = new LRU(24); this.fontRefs = new Map(); this.password = undefined
    this.hist = []; this.ahead = []; this.annots = new Map(); this.touched = new Set(); this.lifted = new Set()
    pdf.enableJournal()
    // Opening may have repaired the file; that baseline is not a user edit.
  }
  get count() { return this.pdf.countPages() }
  // Covers that were tapped away stay away while the file is open, even when the page is loaded again.
  page(i) { const had = this.pages.get(i); if (had) return had; const p = this.pages.set(i, this.pdf.loadPage(i)); if (this.lifted.size) for (const a of p.getAnnotations()) if (this.lifted.has(a.getObject().asIndirect())) a.setHiddenForEditing(true); return p }
  list(i) { return this.lists.get(i) ?? this.lists.set(i, this.page(i).toDisplayList(true)) }
  invalidate(i, keepText) {
    if (i == null) { this.texts.clear(); this.lists.clear(); this.pages.clear() }
    else { if (!keepText) this.texts.delete(i); this.lists.delete(i); this.pages.delete(i) }
  }
  // Run a mutation as one undoable step. Consecutive calls with the same `group` undo together, so a
  // continuous gesture such as erasing is one step. `light` keeps cached annotations that were not touched.
  op(name, pages, fn, { group, light, ink } = {}) {
    const at = this.pdf.getJournal().position; this.touched = new Set(); this.pdf.beginOperation(name)
    let r
    try { r = fn() } catch (e) { this.pdf.abandonOperation(); this.invalidate(); this.annots.clear(); this.fontRefs.clear(); throw e }
    this.pdf.endOperation()
    if (light) for (const id of this.touched) this.annots.delete(id); else this.annots.clear()
    if (this.pdf.getJournal().position !== at) { // the journal drops operations that changed nothing
      const l = this.hist.at(-1); this.ahead = []
      if (group && l?.group === group) l.n++; else { this.hist.push({ n: 1, group }); if (this.rev < this.savedRev) this.savedRev = -1; this.rev++ }
    }
    if (pages) pages.forEach(p => this.invalidate(p, ink)); else this.invalidate()
    return r
  }
  state(extra) {
    return { rev: this.rev, dirty: this.rev !== this.savedRev, canUndo: this.pdf.canUndo(), canRedo: this.pdf.canRedo(), ...extra }
  }
  undo(redo) {
    if (redo ? !this.pdf.canRedo() : !this.pdf.canUndo()) return this.state({ changed: [] })
    this.invalidate(); this.annots.clear(); this.fontRefs.clear()
    const e = (redo ? this.ahead : this.hist).pop() ?? { n: 1 }; e.group = undefined; (redo ? this.hist : this.ahead).push(e)
    for (let k = 0; k < e.n; k++) if (redo ? this.pdf.canRedo() : this.pdf.canUndo()) redo ? this.pdf.redo() : this.pdf.undo()
    this.rev += redo ? 1 : -1
    return this.state({ changed: null, pages: this.sizes() })
  }
  sizes() {
    const out = []
    for (let i = 0; i < this.count; i++) {
      const o = this.pdf.findPage(i)
      const box = k => { const b = o.getInheritable(k); if (!b.isArray() || b.length < 4) return null; const v = [0, 1, 2, 3].map(j => b.get(j).asNumber()); return [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])] }
      const m = box('MediaBox') ?? [0, 0, 612, 792], c = box('CropBox') ?? m
      let r = [Math.max(m[0], c[0]), Math.max(m[1], c[1]), Math.min(m[2], c[2]), Math.min(m[3], c[3])]
      if (r[2] - r[0] < 1 || r[3] - r[1] < 1) r = m
      const uu = o.getInheritable('UserUnit'), u = uu.isNumber() ? uu.asNumber() : 1
      const ro = o.getInheritable('Rotate'), rot = ((ro.isNumber() ? ro.asNumber() : 0) % 360 + 360) % 360
      const w = (r[2] - r[0]) * u, h = (r[3] - r[1]) * u
      out.push(rot % 180 ? { w: h, h: w, rot } : { w, h, rot })
    }
    return out
  }
    // A disposable, unencrypted copy. Heavy or destructive work runs here so undo history and ids survive.
  clone() { return openPDF(serialize(this.pdf)) }
  snapshot() { return bytesOf(this.clone().saveToBuffer(SAVE)) }
  // Swap in a new underlying file; history starts over.
  replace(bytes, password) { this.invalidate(); this.annots.clear(); this.hist = []; this.ahead = []; this.fontRefs.clear(); this.fontsAdded = false; const old = this.pdf; this.pdf = openPDF(bytes, password); this.pdf.enableJournal(); old.destroy(); this.rev = this.savedRev = 0 }
}

// Characters, geometry and style for one page, in reading order.
export function pageText(doc, i) {
  const hit = doc.texts.get(i); if (hit) return hit
  const st = doc.page(i).toStructuredText('preserve-whitespace,preserve-ligatures=no')
  const chars = [], quads = [], lines = [], blocks = [], styles = [], styleIx = new Map(), styleOf = [], origins = []
  let line, block
  st.walk({
    beginTextBlock(b) { block = { bbox: b, lines: [] } },
    beginLine(b, wmode, dir) { line = { bbox: b, dir: [dir[0], dir[1]], wmode, start: chars.length } },
    onChar(c, o, font, size, q, color) {
      const name = font.getName(), key = name + size.toFixed(2) + color.join()
      let s = styleIx.get(key)
      if (s === undefined) {
        s = styles.length; styleIx.set(key, s)
        const n = name.replace(/^[A-Z]{6}\+/, '')
        styles.push({ font: name, family: n, size: +size.toFixed(2), color: hex(color), bold: font.isBold() || /bold|black|heavy|semibold/i.test(n), italic: font.isItalic() || /italic|oblique/i.test(n), serif: !/arial|helvet|sans|calibri|segoe|verdana|roboto|inter/i.test(n) && font.isSerif(), mono: font.isMono() || /mono|courier|consol/i.test(n) })
      }
      chars.push(c); quads.push(...rectOf(q)); styleOf.push(s); origins.push(o[0], o[1])
    },
    endLine() { line.end = chars.length; if (line.end > line.start) { line.block = blocks.length; block.lines.push(lines.length); lines.push(line) } },
    endTextBlock() { if (block.lines.length) blocks.push(block) }
  })
  st.destroy()
  // Edited or late-drawn text arrives last; slot such blocks back where they sit in their column.
  const order = []
  blocks.forEach((b, k) => {
    const over = o => o.bbox[0] < b.bbox[2] - 2 && o.bbox[2] > b.bbox[0] + 2
    const at = order.findIndex(q => over(blocks[q]) && blocks[q].bbox[1] > b.bbox[1] + 2 && blocks[q].bbox[3] > b.bbox[3])
    at < 0 ? order.push(k) : order.splice(at, 0, k)
  })
  if (order.some((k, n) => k !== n)) {
    const c = chars.splice(0), q = quads.splice(0), so = styleOf.splice(0), og = origins.splice(0), ls = lines.splice(0), bs = blocks.splice(0)
    for (const k of order) {
      const b = { bbox: bs[k].bbox, lines: [] }
      for (const li of bs[k].lines) {
        const l = ls[li], start = chars.length
        for (let x = l.start; x < l.end; x++) { chars.push(c[x]); quads.push(q[x * 4], q[x * 4 + 1], q[x * 4 + 2], q[x * 4 + 3]); styleOf.push(so[x]); origins.push(og[x * 2], og[x * 2 + 1]) }
        b.lines.push(lines.length); lines.push({ ...l, start, end: chars.length, block: blocks.length })
      }
      blocks.push(b)
    }
  }
  return doc.texts.set(i, { chars, quads: new Float32Array(quads), origins: new Float32Array(origins), styleOf, styles, lines, blocks })
}

export function plainText(doc, i) {
  const t = pageText(doc, i)
  return t.blocks.map(b => b.lines.map(l => t.chars.slice(t.lines[l].start, t.lines[l].end).join('').trimEnd()).join('\n')).join('\n\n')
}

// One string per page plus a map from string offset to character index; line ends become spaces.
export function flat(t) {
  let s = ''; const map = []
  for (const l of t.lines) {
    for (let k = l.start; k < l.end; k++) { for (let j = 0; j < t.chars[k].length; j++) map.push(k); s += t.chars[k] }
    if (!s.endsWith(' ')) { s += ' '; map.push(-1) }
  }
  return { s, map }
}

export function searchPage(doc, i, { query, regex, matchCase, wholeWord }) {
  const t = pageText(doc, i), { s, map } = flat(t)
  let src = regex ? query : query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
  if (!src) return []
  if (wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`
  const out = []
  for (const m of s.matchAll(new RegExp(src, 'gu' + (matchCase ? '' : 'i')))) {
    if (!m[0]) continue
    const ix = map.slice(m.index, m.index + m[0].length).filter(k => k >= 0)
    if (ix.length) out.push({ page: i, text: m[0], before: s.slice(Math.max(0, m.index - 34), m.index), after: s.slice(m.index + m[0].length, m.index + m[0].length + 44), rects: rangeRects(t, ix[0], ix.at(-1) + 1) })
    if (out.length > 2000) break
  }
  return out
}

export function rangeRects(t, a, b) {
  const out = []
  for (const l of t.lines) {
    const s = Math.max(a, l.start), e = Math.min(b, l.end)
    if (s >= e) continue
    let r = null
    for (let k = s; k < e; k++) r = union(r, t.quads.subarray(k * 4, k * 4 + 4))
    if (r[2] - r[0] > 0.1) out.push(r)
  }
  return out
}

// Decoded pictures stay in MuPDF's store so redrawing a page is quick. Moving on to another page lets most of them go,
// or a long scan would fill hundreds of megabytes.
let lastDrawn = ''
export function render(doc, i, scale, clip, annots = true) {
  const now = doc.id + ':' + i; if (now !== lastDrawn) { mupdf.shrinkStore(25); lastDrawn = now }
  const page = doc.page(i), b = page.getBounds()
  const list = annots ? doc.list(i) : page.toDisplayList(false)
  const m = Matrix.concat(Matrix.translate(-b[0], -b[1]), Matrix.scale(scale, scale))
  const box = clip ?? [0, 0, Math.max(1, Math.round((b[2] - b[0]) * scale)), Math.max(1, Math.round((b[3] - b[1]) * scale))]
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, box, true)
  pix.clear(255)
  const dev = new mupdf.DrawDevice(Matrix.identity, pix)
  list.run(dev, m); dev.close(); dev.destroy()
  const out = { width: pix.getWidth(), height: pix.getHeight(), data: new Uint8ClampedArray(pix.getPixels()) }
  pix.destroy(); if (!annots) list.destroy()
  return out
}

export function encodeImage(doc, i, { dpi = 150, format = 'png', quality = 88, gray = false, annots = true }) {
  const s = dpi / 72, p = doc.page(i)
  const pix = p.toPixmap(Matrix.scale(s, s), gray ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB, false, annots)
  pix.setResolution(dpi, dpi)
  const out = (format === 'jpeg' ? pix.asJPEG(quality) : pix.asPNG()).slice()
  pix.destroy(); return out
}
