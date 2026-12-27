import { mupdf, Matrix, openPDF, bytesOf, SAVE_SMALL } from './core.js'
import { operations, nums, splice } from './stream.js'

const isName = (o, n) => o.isName() && o.asName() === n
const unhash = s => s.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
export const contentBytes = page => {
  const c = page.get('Contents'), out = []
  if (c.isStream()) out.push(c); else if (c.isArray()) c.forEach(s => { if (s.isStream()) out.push(s) })
  return out
}

// Largest size, in points, at which each image is drawn anywhere in the document.
function drawnSizes(pdf) {
  const size = new Map()
  const walk = (streams, res, ctm, depth) => {
    const xo = res.isDictionary() ? res.get('XObject') : null; if (!xo?.isDictionary() || depth > 6) return
    const stack = []
    for (const s of streams) for (const o of operations(s.readStream().asUint8Array().slice())) {
      if (o.op === 'q') stack.push(ctm); else if (o.op === 'Q') { if (stack.length) ctm = stack.pop() }
      else if (o.op === 'cm') { const m = nums(o.args); if (m.length === 6) ctm = Matrix.concat(m, ctm) }
      else if (o.op === 'Do') {
        const x = xo.get(unhash(o.args.at(-1)?.v ?? '')); if (!x.isStream()) continue
        if (isName(x.get('Subtype'), 'Image')) { const id = x.asIndirect(), w = Math.hypot(ctm[0], ctm[1]), h = Math.hypot(ctm[2], ctm[3]), p = size.get(id) ?? [0, 0]; size.set(id, [Math.max(p[0], w), Math.max(p[1], h)]) }
        else if (isName(x.get('Subtype'), 'Form')) { const m = x.get('Matrix'), mm = m.isArray() ? [0, 1, 2, 3, 4, 5].map(k => m.get(k).asNumber()) : Matrix.identity; walk([x], x.get('Resources').isDictionary() ? x.get('Resources') : res, Matrix.concat(mm, ctm), depth + 1) }
      }
    }
  }
  for (let i = 0; i < pdf.countPages(); i++) { const p = pdf.findPage(i); walk(contentBytes(p), p.getInheritable('Resources'), Matrix.identity, 0) }
  return size
}

function eachObject(pdf, fn) { const n = pdf.countObjects(); for (let k = 1; k < n; k++) { let o; try { o = pdf.newIndirect(k); if (!o.isDictionary() && !o.isStream()) continue } catch { continue } fn(o, k) } }

export function compress(bytes, { dpi = 150, quality = 72, images = true, gray = false, strip = true, fonts = true } = {}, progress) {
  const pdf = openPDF(bytes); let touched = 0
  if (images || gray) {
    const sizes = drawnSizes(pdf), list = []
    eachObject(pdf, (o, k) => { if (o.isStream() && isName(o.get('Subtype'), 'Image')) list.push([o, k]) })
    list.forEach(([o, k], n) => { progress?.(n / list.length); try { if (recode(pdf, o, sizes.get(k), { dpi, quality, gray, images })) touched++ } catch {} })
  }
  if (gray) eachObject(pdf, o => { if (o.isStream() && isName(o.get('Subtype'), 'Form')) grayStream(o) })
  if (gray) for (let i = 0; i < pdf.countPages(); i++) contentBytes(pdf.findPage(i)).forEach(grayStream)
  if (strip) { for (let i = 0; i < pdf.countPages(); i++) for (const k of ['Thumb', 'PieceInfo']) pdf.findPage(i).delete(k); const r = pdf.getTrailer().get('Root'); r.delete('PieceInfo'); r.delete('SpiderInfo') }
  if (fonts) try { pdf.subsetFonts() } catch {}
  let out = bytesOf(pdf.saveToBuffer(SAVE_SMALL + ',compression-effort=100'))
  return { bytes: !gray && out.length > bytes.length ? bytes : out, before: bytes.length, after: gray ? out.length : Math.min(out.length, bytes.length), images: touched }
}

function recode(pdf, o, drawn, { dpi, quality, gray, images }) {
  if (o.get('ImageMask').isBoolean() && o.get('ImageMask').asBoolean()) return false
  const w = o.get('Width').asNumber(), h = o.get('Height').asNumber(), bpc = o.get('BitsPerComponent')
  if (w * h < 4096 || (bpc.isNumber() && bpc.asNumber() === 1) || o.get('Mask').isArray()) return false
  let k = 1
  if (images && drawn?.[0]) { const have = Math.max(w / (drawn[0] / 72), h / (drawn[1] / 72)); if (have > dpi * 1.15) k = dpi / have }
  const nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k))
  const img = pdf.loadImage(o), cs = img.getColorSpace(), g = gray || cs?.isGray()
  const mono = g ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB
  // Drawing the image into a smaller pixmap gives an area-averaged downsample.
  const src = img.toPixmap(), flat = new mupdf.Image(src.getAlpha() ? src.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false) : src)
  const pix = new mupdf.Pixmap(mono, [0, 0, nw, nh], false); pix.clear(255)
  const dev = new mupdf.DrawDevice(Matrix.identity, pix); dev.fillImage(flat, [nw, 0, 0, nh, 0, 0], 1); dev.close()
  const jpg = pix.asJPEG(quality).slice(), raw = o.readRawStream().length
  for (const x of [src, flat, pix, img]) x.destroy()
  if (!gray && jpg.length > raw * 0.92) return false
  o.writeRawStream(jpg)
  for (const d of ['DecodeParms', 'Decode', 'Intent']) o.delete(d)
  o.put('Filter', pdf.newName('DCTDecode')); o.put('Width', nw); o.put('Height', nh); o.put('BitsPerComponent', 8); o.put('ColorSpace', pdf.newName(g ? 'DeviceGray' : 'DeviceRGB'))
  return true
}

function grayStream(s) {
  const b = s.readStream().asUint8Array().slice(), edits = [], lum = (r, g, bl) => (0.299 * r + 0.587 * g + 0.114 * bl).toFixed(3), cmyk = v => lum(...[0, 1, 2].map(i => (1 - v[i]) * (1 - v[3])))
  let cs = { cs: null, CS: null }
  for (const o of operations(b)) {
    const v = nums(o.args), put = text => edits.push({ start: o.start, end: o.end, text })
    if (o.op === 'rg' && v.length === 3) put(`${lum(...v)} g`); else if (o.op === 'RG' && v.length === 3) put(`${lum(...v)} G`)
    else if (o.op === 'k' && v.length === 4) put(`${cmyk(v)} g`); else if (o.op === 'K' && v.length === 4) put(`${cmyk(v)} G`)
    else if (o.op === 'cs' || o.op === 'CS') cs[o.op] = o.args[0]?.v
    else if (/^scn?$/i.test(o.op) && !o.args.some(a => a.t === 'name')) { const up = o.op[0] === 'S', G = up ? 'G' : 'g'; if (v.length === 3) put(`${lum(...v)} ${G}`); else if (v.length === 4) put(`${cmyk(v)} ${G}`) }
  }
  if (edits.length) s.writeStream(splice(b, edits))
}

export function removeAnnots(pdf) { for (let i = 0; i < pdf.countPages(); i++) { const p = pdf.findPage(i), a = p.get('Annots'); if (!a.isArray()) continue; const keep = pdf.newArray(); a.forEach(x => { if (isName(x.get('Subtype'), 'Widget') || isName(x.get('Subtype'), 'Link')) keep.push(x) }); p.put('Annots', keep) } }

// Strip information a reader cannot see. Returns what was found.
export function sanitize(pdf, o) {
  const found = [], root = pdf.getTrailer().get('Root'), hit = (d, k, label) => { if (d.isDictionary() && !d.get(k).isNull()) { d.delete(k); if (!found.includes(label)) found.push(label) } }
  if (o.metadata) { hit(pdf.getTrailer(), 'Info', 'Document properties'); hit(root, 'Metadata', 'XMP metadata'); eachObject(pdf, x => { if (x.get('Type').isName() && x.get('Type').asName() !== 'Catalog') { if (x.get('Metadata').isStream()) x.delete('Metadata'); if (x.get('PieceInfo').isDictionary()) x.delete('PieceInfo') } }); hit(root, 'PieceInfo', 'Application data') }
  if (o.scripts) {
    hit(root, 'OpenAction', 'Open actions'); hit(root, 'AA', 'Automatic actions'); hit(root.get('Names'), 'JavaScript', 'Document scripts')
    eachObject(pdf, x => { if (x.isStream()) return; if (!x.get('AA').isNull()) { x.delete('AA'); if (!found.includes('Automatic actions')) found.push('Automatic actions') } const a = x.get('A'); if (a.isDictionary() && a.get('S').isName() && /^(JavaScript|Launch|SubmitForm|ImportData)$/.test(a.get('S').asName())) { x.delete('A'); if (!found.includes('Script and launch actions')) found.push('Script and launch actions') } })
  }
  if (o.attachments) { hit(root.get('Names'), 'EmbeddedFiles', 'Attachments'); hit(root, 'AF', 'Attachments'); for (let i = 0; i < pdf.countPages(); i++) { const a = pdf.findPage(i).get('Annots'); if (a.isArray()) for (let k = a.length - 1; k >= 0; k--) if (isName(a.get(k).get('Subtype'), 'FileAttachment')) { a.delete(k); if (!found.includes('Attachments')) found.push('Attachments') } } }
  if (o.comments) { let n = 0; for (let i = 0; i < pdf.countPages(); i++) { const a = pdf.findPage(i).get('Annots'); if (a.isArray()) a.forEach(x => { if (!isName(x.get('Subtype'), 'Widget') && !isName(x.get('Subtype'), 'Link')) n++ }) } if (n) { removeAnnots(pdf); found.push(`${n} comments`) } }
  if (o.links) { let n = 0; for (let i = 0; i < pdf.countPages(); i++) { const a = pdf.findPage(i).get('Annots'); if (a.isArray()) for (let k = a.length - 1; k >= 0; k--) if (isName(a.get(k).get('Subtype'), 'Link')) { a.delete(k); n++ } } if (n) found.push(`${n} links`) }
  if (o.bookmarks) hit(root, 'Outlines', 'Bookmarks')
  if (o.hiddenText) { let n = 0; for (let i = 0; i < pdf.countPages(); i++) for (const s of contentBytes(pdf.findPage(i))) { const b = s.readStream().asUint8Array().slice(), ed = [], st = []; let tr = 0; for (const op of operations(b)) { if (op.op === 'q') st.push(tr); else if (op.op === 'Q') tr = st.pop() ?? 0; else if (op.op === 'Tr') tr = nums(op.args)[0] ?? 0; else if (tr === 3 && /^(Tj|TJ|'|")$/.test(op.op)) ed.push({ start: op.start, end: op.end, text: '' }) } if (ed.length) { n += ed.length; s.writeStream(splice(b, ed)) } } if (n) found.push('Hidden text') }
  return found
}
