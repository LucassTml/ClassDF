import { mupdf, Matrix, openPDF, bytesOf, f, SAVE, SAVE_SMALL } from './core.js'
import { appendContent } from './content.js'
const enc = new TextEncoder()

export const rearrange = (pdf, order) => pdf.rearrangePages(order)
export function rotate(pdf, pages, by) {
  for (const i of pages) { const p = pdf.findPage(i), r = p.getInheritable('Rotate'); p.put('Rotate', (((r.isNumber() ? r.asNumber() : 0) + by) % 360 + 360) % 360) }
}
export const blank = (pdf, at, w, h) => pdf.insertPage(at, pdf.addPage([0, 0, w, h], 0, {}, ''))

/* Copy pages between documents with their annotations, links and form fields.
   `src` must be disposable: it is modified while preparing the copy. */
export function graft(dst, src, indices, at = dst.countPages()) {
  const map = dst.newGraftMap(), fresh = [], where = new Map(), N = s => dst.newName(s)
  indices.forEach((si, n) => { map.graftPage(at + n, src, si); const o = dst.findPage(at + n); fresh.push(o); if (!where.has(si)) where.set(si, at + n) })
  const parents = new Map(), num = o => o.isIndirect() ? o.asIndirect() : 0
  let form = null
  const acro = () => { if (form) return form; const root = dst.getTrailer().get('Root'); if (!root.get('AcroForm').isDictionary()) root.put('AcroForm', dst.addObject({ Fields: [], DA: dst.newString('/Helv 0 Tf 0 g') })); form = root.get('AcroForm'); if (!form.get('Fields').isArray()) form.put('Fields', []); return form }
  const taken = new Set(); const walk = (a) => a.isArray() && a.forEach(o => { if (o.get('T').isString()) taken.add(o.get('T').asString()) })
  if (dst.getTrailer().get('Root', 'AcroForm').isDictionary()) walk(dst.getTrailer().get('Root', 'AcroForm', 'Fields'))
  const unique = t => { let r = t, k = 2; while (taken.has(r)) r = `${t}_${k++}`; taken.add(r); return r }
  const sdr = src.getTrailer().get('Root', 'AcroForm', 'DR')
  indices.forEach((si, n) => {
    const sp = src.loadPage(si), annots = sp.getObject().get('Annots'); if (!annots.isArray()) return
    const uris = new Map(); sp.getLinks().forEach(l => { if (!l.isExternal()) uris.set(l.getBounds().map(v => v.toFixed(1)).join(), src.resolveLink(l)) })
    const T = sp.getTransform(), list = dst.newArray(), ids = new Map(), irts = []
    annots.forEach(a => {
      if (!a.isDictionary()) return
      const sub = a.get('Subtype').isName() ? a.get('Subtype').asName() : ''
      if (sub === 'Popup') return
      const oldId = num(a), irt = num(a.get('IRT')); let parent = null, keep = null
      a.delete('P'); a.delete('Popup'); a.delete('IRT')
      let target = -1
      if (sub === 'Link') {
        const r = [0, 1, 2, 3].map(k => a.get('Rect').get(k).asNumber()), b = mupdf.Rect.transform([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], T)
        const u = uris.get(b.map(v => v.toFixed(1)).join())
        if (u !== undefined) { target = u; a.delete('Dest'); a.delete('A'); if (!where.has(target)) return }
      }
      if (sub === 'Widget') {
        parent = a.get('Parent'); const own = a.get('T').isString()
        for (const k of ['FT', 'V', 'DV', 'DA', 'Ff', 'Opt', 'MaxLen', 'Q']) if (a.get(k).isNull() && !a.getInheritable) { }
        if (parent.isDictionary()) {
          for (const k of ['FT', 'V', 'DV', 'DA', 'Ff', 'Opt', 'MaxLen', 'Q']) if (a.get(k).isNull()) { let q = parent, d = 0; while (q.isDictionary() && d++ < 16) { if (!q.get(k).isNull()) { if (own || k === 'DA' || k === 'Q') a.put(k, q.get(k)); break } q = q.get('Parent') } }
          const names = []; let q = own ? a : parent, d = 0; while (q.isDictionary() && d++ < 16) { if (q.get('T').isString()) names.unshift(q.get('T').asString()); q = q.get('Parent') }
          keep = { group: own ? 0 : num(parent), src: parent, name: names.join('.') }
        } else keep = { group: 0, name: own ? a.get('T').asString() : 'Field' }
        a.delete('Parent')
      }
      const g = map.graftObject(a), o = g.isIndirect() ? g : dst.addObject(g)
      o.put('P', fresh[n])
      if (target >= 0) o.put('Dest', [fresh[indices.indexOf(target)], N('Fit')])
      if (keep) {
        const F = acro()
        if (keep.group) {
          let e = parents.get(keep.group)
          if (!e) {
            const d = {}; for (const k of ['FT', 'V', 'DV', 'DA', 'Ff', 'Opt', 'MaxLen', 'Q', 'TU']) { let q = keep.src, c = 0; while (q.isDictionary() && c++ < 16) { if (!q.get(k).isNull()) { d[k] = map.graftObject(q.get(k)); break } q = q.get('Parent') } }
            e = dst.addObject({ ...d, T: dst.newString(unique(keep.name || 'Group')), Kids: [] }); parents.set(keep.group, e); F.get('Fields').push(e)
          }
          o.put('Parent', e); e.get('Kids').push(o)
        } else { o.put('T', dst.newString(unique(keep.name))); F.get('Fields').push(o) }
        if (sdr.isDictionary() && !F.get('DR').isDictionary()) F.put('DR', map.graftObject(sdr))
      }
      if (oldId) ids.set(oldId, o); if (irt) irts.push([o, irt])
      list.push(o)
    })
    irts.forEach(([o, id]) => ids.has(id) && o.put('IRT', ids.get(id)))
    fresh[n].put('Annots', list)
  })
  return where
}

export function outlineTree(pdf) {
  const walk = l => (l ?? []).map(o => ({ title: o.title ?? '', page: o.page ?? -1, uri: o.uri ?? '', y: 0, down: walk(o.down) }))
  return walk(pdf.loadOutline())
}
// Replace the whole outline. Items: {title, page, down}
export function writeOutline(pdf, items) {
  const root = pdf.getTrailer().get('Root')
  if (!items.length) return root.delete('Outlines')
  const top = pdf.addObject({ Type: pdf.newName('Outlines') })
  const build = (list, parent) => {
    const refs = list.map(it => { const d = { Title: pdf.newString(it.title || 'Untitled'), Parent: parent }; if (it.page >= 0 && it.page < pdf.countPages()) d.Dest = it.y ? [pdf.findPage(it.page), pdf.newName('XYZ'), 0, topOf(pdf, it.page) - it.y, 0] : [pdf.findPage(it.page), pdf.newName('Fit')]; else if (/^(https?|mailto):/.test(it.uri || '')) d.A = { S: pdf.newName('URI'), URI: pdf.newString(it.uri) }; return pdf.addObject(d) })
    let total = refs.length
    refs.forEach((r, n) => { if (n) r.put('Prev', refs[n - 1]); if (n < refs.length - 1) r.put('Next', refs[n + 1]); if (list[n].down?.length) { const c = build(list[n].down, r); r.put('Count', c); total += c } })
    parent.put('First', refs[0]); parent.put('Last', refs.at(-1)); return total
  }
  top.put('Count', build(items, top)); root.put('Outlines', top)
}
const topOf = (pdf, i) => { const b = pdf.findPage(i).getInheritable('CropBox'), m = b.isArray() ? b : pdf.findPage(i).getInheritable('MediaBox'); return m.isArray() ? Math.max(m.get(1).asNumber(), m.get(3).asNumber()) : 792 }

export function merge(files) { // [{bytes, password, title, pages?}]
  const out = new mupdf.PDFDocument(), marks = []
  for (const x of files) {
    const src = openPDF(x.bytes, x.password), at = out.countPages(), ix = x.pages ?? Array.from({ length: src.countPages() }, (_, k) => k)
    const tree = outlineTree(src), where = graft(out, src, ix, at)
    const remap = l => l.flatMap(o => { const d = remap(o.down); return where.has(o.page) ? [{ title: o.title, page: where.get(o.page), down: d }] : d })
    marks.push({ title: x.title, page: at, down: remap(tree) }); src.destroy()
  }
  writeOutline(out, marks)
  return bytesOf(out.saveToBuffer(SAVE_SMALL))
}

export function subset(bytes, indices) {
  const d = openPDF(bytes); d.rearrangePages(indices); return bytesOf(d.saveToBuffer(SAVE_SMALL))
}

export function parseRanges(s, n) {
  return s.split(/[,;]/).map(x => x.trim()).filter(Boolean).map(part => {
    const m = part.match(/^(\d+|end|last)?\s*(-|–|to)?\s*(\d+|end|last)?$/i); if (!m || (!m[1] && !m[3])) throw new Error(`“${part}” is not a page range.`)
    const v = (x, d) => x == null ? d : /end|last/i.test(x) ? n : +x
    const a = v(m[1], 1), b = m[2] ? v(m[3], n) : a
    if (a < 1 || b < 1 || a > n || b > n) throw new Error(`Pages in “${part}” are outside 1–${n}.`)
    return Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => (a <= b ? a + k : a - k) - 1)
  })
}

export function crop(doc, pages, margins) { // margins in page space: [l,t,r,b]
  for (const i of pages) { const b = doc.page(i).getBounds(), r = [b[0] + margins[0], b[1] + margins[1], b[2] - margins[2], b[3] - margins[3]]; if (r[2] - r[0] < 10 || r[3] - r[1] < 10) throw new Error('That crop would leave nothing visible.'); doc.page(i).setPageBox('CropBox', r) }
}
export function uncrop(doc, pages) { for (const i of pages) { const p = doc.pdf.findPage(i), m = p.getInheritable('MediaBox'); p.put('CropBox', [0, 1, 2, 3].map(k => m.get(k).asNumber())) } }

const ANNOT_GEOM = ['Rect', 'QuadPoints', 'Vertices', 'L', 'CL']
// exact: use the size as given, instead of turning it to match each page's orientation.
export function resize(doc, pages, W, H, scaleContent = true, exact = false) {
  for (const i of pages) {
    const o = doc.pdf.findPage(i), T = doc.page(i).getTransform(), b = doc.page(i).getBounds(), rot = o.getInheritable('Rotate'), side = rot.isNumber() && rot.asNumber() % 180 !== 0
    let [w, h] = side ? [H, W] : [W, H]; const pw = side ? b[3] - b[1] : b[2] - b[0], ph = side ? b[2] - b[0] : b[3] - b[1]
    if (!exact && (pw > ph) !== (w > h) && pw !== ph) [w, h] = [h, w]
    const u = mupdf.Rect.transform(b, Matrix.invert(T)), s = scaleContent ? Math.min(w / pw, h / ph) : 1, m = [s, 0, 0, s, (w - pw * s) / 2 - u[0] * s, (h - ph * s) / 2 - u[1] * s]
    appendContent(doc, i, '') // ensure the page is wrapped before re-basing it
    const list = doc.pdf.newArray(); list.push(doc.pdf.addStream(enc.encode(`q ${m.map(f).join(' ')} cm\n`), { CdfWrap: doc.pdf.newName('Open') })); o.get('Contents').forEach(x => list.push(x)); list.push(doc.pdf.addStream(enc.encode('\nQ\n'), {})); o.put('Contents', list)
    for (const k of ['CropBox', 'TrimBox', 'BleedBox', 'ArtBox', 'UserUnit']) o.delete(k)
    o.put('MediaBox', [0, 0, w, h]); o.put('CropBox', [0, 0, w, h])
    const map = a => { const v = []; a.forEach(x => v.push(x.asNumber())); return v.map((x, k) => k % 2 ? x * m[3] + m[5] : x * m[0] + m[4]) }
    const an = o.get('Annots'); if (an.isArray()) an.forEach(a => { for (const k of ANNOT_GEOM) if (a.get(k).isArray()) a.put(k, map(a.get(k))); if (a.get('InkList').isArray()) { const l = []; a.get('InkList').forEach(x => l.push(map(x))); a.put('InkList', l) } })
  }
}

// Impose several pages per sheet. order: page indices, -1 = empty cell.
export function impose(bytes, { order, cols, rows, w, h, gap = 12, margin = 18, border = false }) {
  const src = openPDF(bytes); src.bake(true, true)
  const out = new mupdf.PDFDocument(), map = out.newGraftMap(), cache = new Map(), N = s => out.newName(s)
  const form = i => {
    if (cache.has(i)) return cache.get(i)
    const p = src.loadPage(i), o = p.getObject(), c = o.get('Contents'), parts = []
    if (c.isStream()) parts.push(c.readStream().asString()); else if (c.isArray()) c.forEach(s => parts.push(null, s))
    const buf = new mupdf.Buffer(); if (c.isStream()) buf.writeBuffer(c.readStream()); else if (c.isArray()) c.forEach(s => { buf.writeBuffer(s.readStream()); buf.write('\n') })
    const b = p.getBounds(), T = p.getTransform(), box = mupdf.Rect.transform(b, Matrix.invert(T)), res = o.getInheritable('Resources')
    const r = { ref: out.addStream(buf, { Type: N('XObject'), Subtype: N('Form'), BBox: box, Resources: res.isDictionary() ? map.graftObject(res) : {} }), b, T }
    cache.set(i, r); return r
  }
  const per = cols * rows, cw = (w - margin * 2 - gap * (cols - 1)) / cols, ch = (h - margin * 2 - gap * (rows - 1)) / rows
  for (let k = 0; k < order.length; k += per) {
    let s = ''; const xo = {}
    order.slice(k, k + per).forEach((pi, n) => {
      if (pi < 0) return
      const g = form(pi), pw = g.b[2] - g.b[0], ph = g.b[3] - g.b[1], z = Math.min(cw / pw, ch / ph), x = margin + (n % cols) * (cw + gap) + (cw - pw * z) / 2, y = margin + Math.floor(n / cols) * (ch + gap) + (ch - ph * z) / 2
      const m = Matrix.concat(Matrix.concat(g.T, [z, 0, 0, z, x - g.b[0] * z, y - g.b[1] * z]), [1, 0, 0, -1, 0, h])
      xo['P' + pi] = g.ref; s += `q ${m.map(f).join(' ')} cm /P${pi} Do Q\n`; if (border) s += `q 0.5 w 0.6 G ${f(x)} ${f(h - y - ph * z)} ${f(pw * z)} ${f(ph * z)} re S Q\n`
    })
    out.insertPage(-1, out.addPage([0, 0, w, h], 0, { XObject: xo }, s))
  }
  return bytesOf(out.saveToBuffer(SAVE_SMALL))
}
export function bookletOrder(n) { const t = Math.ceil(n / 4) * 4, o = [], v = k => k < n ? k : -1; for (let i = 0; i < t / 2; i += 2) o.push(v(t - 1 - i), v(i), v(i + 1), v(t - 2 - i)); return o }
