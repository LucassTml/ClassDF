// The whole engine as a flat table of methods. Runs in a Web Worker in the app and directly in Node for tests.
import * as C from './core.js'
import * as K from './content.js'
import * as A from './annots.js'
import * as P from './pages.js'
import * as F from './forms.js'
import * as O from './optimize.js'
import * as X from './export.js'
import * as L from './layout.js'
import * as XF from './xfdf.js'
import * as XO from './xopp.js'
import { paperOf, setPaper } from './paper.js'
import { compareText } from './compare.js'

const docs = new Map(); let seq = 0
const D = id => { const d = docs.get(id); if (!d) throw new Error('This document is closed.'); return d }
const range = d => Array.from({ length: d.count }, (_, i) => i)
export const setFontProvider = K.setFontProvider
export const PATTERNS = {
  email: '[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}.-]+\\.\\p{L}{2,}', phone: '(?<!\\d[ -]?)(?:\\+?\\d{1,3}[ .-]?)?(?:\\(\\d{2,4}\\)|\\d{2,4})[ .-]\\d{3,4}[ .-]?\\d{3,4}(?![ -]?\\d)',
  card: '(?<!\\d)(?:\\d[ -]?){12,18}\\d(?!\\d)', ssn: '(?<!\\d)\\d{3}-\\d{2}-\\d{4}(?!\\d)', iban: '\\b[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\\b',
  date: '(?<!\\d)(?:\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})(?!\\d)', url: '(?:https?://|www\\.)[^\\s<>"]+', money: '[$€£]\\s?\\d[\\d,. ]*\\d|\\d[\\d,.]*\\s?(?:USD|EUR|GBP)'
}

function info(d) {
  const p = d.pdf, m = k => p.getMetaData('info:' + k) || '', root = p.getTrailer().get('Root')
  let sigs = 0, xfa = false; try { const af = root.get('AcroForm'); if (af.isDictionary()) { xfa = !af.get('XFA').isNull(); const w = a => a.isArray() && a.forEach(o => { if (o.get('FT').isName() && o.get('FT').asName() === 'Sig' && o.get('V').isDictionary()) sigs++; w(o.get('Kids')) }); w(af.get('Fields')) } } catch {}
  const perm = {}; for (const k of ['print', 'copy', 'edit', 'annotate', 'form', 'assemble']) try { perm[k] = p.hasPermission(k) } catch { perm[k] = true }
  const layers = []; try { for (let i = 0; i < p.countLayers(); i++) layers.push({ i, name: p.getLayerName(i), on: p.isLayerVisible(i) }) } catch {}
  let outline = []; try { outline = P.outlineTree(p) } catch {}
  let work = null; try { const w = root.get('CdfWork'); if (w.isString()) work = JSON.parse(w.asString()) } catch {}
  let enc = ''; try { enc = p.getMetaData('encryption') || '' } catch {}
  return { id: d.id, name: d.name, pages: d.sizes(), meta: { title: m('Title'), author: m('Author'), subject: m('Subject'), keywords: m('Keywords'), creator: m('Creator'), producer: m('Producer'), created: m('CreationDate'), modified: m('ModDate') }, format: p.getMetaData('format'), encryption: /none/i.test(enc) ? '' : enc, perm, outline, layers, work, attachments: attachments(d), signatures: sigs, xfa, repaired: p.wasRepaired(), objects: p.countObjects(), ...d.state() }
}
const attachments = d => { try { return Object.entries(d.pdf.getEmbeddedFiles()).map(([k, r]) => { const x = d.pdf.getFilespecParams(r); return { key: k, name: x.filename || k, size: (() => { const n = r.get('EF', 'F', 'Params', 'Size'); return n.isNumber() ? n.asNumber() : r.get('EF', 'F').isStream() ? r.get('EF', 'F').readStream().length : 0 })(), type: x.mimetype } }) } catch { return [] } }

// Mutations: [label, pages touched (null = structure changed), work]
const mut = (label, pagesOf, fn, extra, light) => a => { const d = D(a.doc), pg = pagesOf ? pagesOf(a, d) : null, r = d.op(label, pg, () => fn(d, a), { group: a.group, light }); return d.state({ changed: pg, result: r, ...(pg ? {} : { pages: d.sizes() }), ...extra?.(d) }) }
// Changes to annotations only: other cached descriptions on the page stay valid.
/* Say which part of the page a change touched, so only that part is drawn again: a pen stroke on a big scan should
   not cost a whole new page. */
const boxOf = (d, page, ids) => { const l = A.listAnnots(d, page).filter(a => ids.includes(a.id) || ids.includes(a.replyTo)); return l.reduce((b, a) => C.union(b, a.rect), null) }
const patched = fn => a => { const d = D(a.doc), ids = a.ids ?? (a.id !== undefined ? [a.id] : []), was = boxOf(d, a.page, ids), r = fn(a), now = boxOf(d, a.page, typeof r.result === 'number' ? [...ids, r.result] : r.result?.id ? [...ids, r.result.id] : ids), b = was && now ? C.union(was, now) : was || now; return b ? { ...r, patch: b } : r }
const note = (label, fn, pagesOf = one) => mut(label, pagesOf, fn, undefined, true)
const one = a => [a.page], many = a => a.pages, outlineOf = d => ({ outline: P.outlineTree(d.pdf) })
// Ink for a whole page in one buffer, so thousands of strokes cross to the interface quickly.
function pack(annots) { let n = 0; for (const a of annots) for (const s of a.ink ?? []) n += s.length; const data = new Float32Array(n), at = []; n = 0; annots.forEach((a, k) => { if (!a.ink) return; for (const s of a.ink) { data.set(s, n); at.push(k, n, n += s.length) } delete a.ink }); return { data, at } }
const magicOf = (name, type) => type || ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', epub: 'application/epub+zip', cbz: 'application/vnd.comicbook+zip', fb2: 'application/x-fictionbook', txt: 'text/plain', md: 'text/plain' })[name.split('.').pop().toLowerCase()] || 'application/pdf'

function finish(d, o = {}) {
  const base = o.small ? C.SAVE_SMALL : C.SAVE
  let crypt = 'encrypt=none', e = o.encrypt
  if (e) { if (/[,=]/.test((e.user || '') + (e.owner || ''))) throw new Error('Passwords cannot contain a comma or an equals sign.'); crypt = `encrypt=aes-256,${e.user ? `user-password=${e.user},` : ''}owner-password=${e.owner || e.user},permissions=${permBits(e.allow)}` }
  if (d.encrypted && e === undefined) {
    // Only MuPDF's writer can keep the original owner password. It disturbs undo history, so reload from the result.
    const out = C.bytesOf(d.pdf.saveToBuffer(base + ',encrypt=keep')); d.reload = out; return out.slice()
  }
  const t = d.clone()
  // Working files also remember where you were.
  const root = t.getTrailer().get('Root'); if (o.work) root.put('CdfWork', t.newString(JSON.stringify(o.work))); else root.delete('CdfWork')
  // Newly embedded fonts are whole files; subset them on the copy so editing can continue.
  if (d.fontsAdded) try { t.subsetFonts() } catch {}
  return C.bytesOf(t.saveToBuffer(base + ',' + crypt))
}
// Table 22 of ISO 32000: reserved bits must be set.
const permBits = (a = {}) => { let p = 0xfffff0c0 | 0; if (a.print) p |= 4 | 2048; if (a.edit) p |= 8 | 1024; if (a.copy) p |= 16; p |= 512; if (a.annotate) p |= 32 | 256; if (a.form) p |= 256; if (a.edit || a.assemble) p |= 1024; return p }

export const api = {
  open({ bytes, name = 'Untitled.pdf', password, type }) {
    const magic = magicOf(name, type), isPdf = magic === 'application/pdf'
    let pdf; try { pdf = isPdf ? C.openPDF(bytes, password) : C.toPDF(bytes, magic) } catch (e) { if (e.code) throw e; throw new Error(isPdf ? 'This file could not be read as a PDF. It may be damaged or not a PDF.' : `This file could not be converted. ${e.message}`) }
    if (!pdf.countPages()) throw new Error('This PDF has no readable pages.')
    const d = new C.Doc(++seq, pdf, name); d.encrypted = !/none/i.test(pdf.getMetaData('encryption') || 'none'); d.password = password; docs.set(d.id, d); if (!isPdf) { d.savedRev = -1 }
    return { ...info(d), converted: !isPdf }
  },
  blank({ w = 595.28, h = 841.89, name = 'Untitled.pdf', count = 1, paper }) { const p = new C.mupdf.PDFDocument(); for (let i = 0; i < count; i++) P.blank(p, -1, w, h); if (paper) { const t = new C.Doc(0, p, name); t.op('Paper', null, () => { for (let i = 0; i < count; i++) setPaper(t, i, paper) }) } const b = C.bytesOf(p.saveToBuffer('')); const r = api.open({ bytes: b, name }); D(r.id).savedRev = -1; return { ...r, dirty: true } },
  tidy() { C.mupdf.shrinkStore(10) },
  close({ doc }) { const d = docs.get(doc); if (d) { d.invalidate(); docs.delete(doc); d.pdf.destroy(); C.mupdf.emptyStore() } },
  info: ({ doc }) => info(D(doc)),
  save({ doc, ...o }) { return finish(D(doc), o) },
  saved({ doc }) { const d = D(doc); d.savedRev = d.rev; if (!d.reload) return d.state(); d.replace(d.reload, d.password); d.reload = null; return d.state({ changed: null, pages: d.sizes() }) },
  undo: ({ doc }) => ({ ...D(doc).undo(false), ...outlineOf(D(doc)) }),
  redo: ({ doc }) => ({ ...D(doc).undo(true), ...outlineOf(D(doc)) }),

  render: ({ doc, page, scale, clip, annots }) => C.render(D(doc), page, scale, clip, annots),
  image: ({ doc, page, ...o }) => C.encodeImage(D(doc), page, o),
  text: ({ doc, page }) => { const t = C.pageText(D(doc), page); return { ...t, quads: t.quads.slice(), origins: undefined } },
  plain: ({ doc, page }) => C.plainText(D(doc), page),
  hasText: ({ doc, page }) => C.pageText(D(doc), page).chars.filter(c => /\S/.test(c)).length,
  search: ({ doc, page, ...o }) => C.searchPage(D(doc), page, o),
  // Everything interactive on a page, in one round trip.
  layer: ({ doc, page }) => { const d = D(doc); const annots = A.listAnnots(d, page), ink = pack(annots); return { annots, ink, links: A.links(d, page), fields: F.fields(d, page) } },
  comments: ({ doc }) => { const d = D(doc); return range(d).flatMap(i => { const a = d.pdf.findPage(i).get('Annots'); return a.isArray() && a.length ? A.listAnnots(d, i).map(({ ink, ...x }) => x) : [] }) },

  addAnnot: patched(({ doc, page, annot, group }) => { const d = D(doc), ink = annot.type !== 'FreeText', id = d.op('Add annotation', [page], () => A.addAnnot(d, page, annot), { light: true, ink, group }); return d.state({ changed: [page], result: id, ink }) }),
  addAnnots: note('Add annotations', (d, a) => a.items.map(x => A.addAnnot(d, x.page, x.annot)), a => [...new Set(a.items.map(x => x.page))]),
  // A stroke that became a shape: undoing once brings back the stroke as it was drawn.
  addSnapped: patched(({ doc, page, ink, shape }) => { const d = D(doc); let id = d.op('Draw', [page], () => A.addAnnot(d, page, ink), { light: true, ink: true }); id = d.op('Straighten', [page], () => { A.deleteAnnot(d, page, id); return A.addAnnot(d, page, shape) }, { light: true, ink: true }); return d.state({ changed: [page], result: id, ink: true }) }),
  // Scribbling over marks rubs them out. Undoing once brings them back with the scribble, in case it was meant as a drawing.
  scratch({ doc, page, ink }) { const d = D(doc), h = A.scratchHits(d, page, ink.ink[0]), was = h && boxOf(d, page, h.list.map(x => x.e.id)), id = d.op('Draw', [page], () => A.addAnnot(d, page, ink), { light: true, ink: true }); if (h) d.op('Scratch out', [page], () => { A.deleteAnnot(d, page, id); A.scratch(d, page, h) }, { light: true, ink: true }); return d.state({ changed: [page], result: h ? { gone: h.list.length } : { id }, ink: true, patch: was ?? boxOf(d, page, [id]) }) },
  updateAnnot: patched(note('Edit annotation', (d, a) => { for (const id of a.ids ?? [a.id]) A.updateAnnot(d, a.page, id, a.props) })),
  setArt: patched(note('Change drawing', (d, a) => A.setArt(d, a.page, a.id, a))),
  // Tap a cover to see the answer. This only changes what is on screen, never the file.
  lift({ doc, page, ids, up }) { const d = D(doc), l = A.listAnnots(d, page).filter(a => a.cover && (!ids || ids.includes(a.id))); for (const a of l) { up ? d.lifted.add(a.id) : d.lifted.delete(a.id); d.annots.delete(a.id) } d.invalidate(page, true); return d.state({ changed: [page], ink: true, patch: l.reduce((b, a) => C.union(b, a.rect), null) ?? undefined, result: l.length }) },
  setStatus: note('Set status', (d, a) => A.setStatus(d, a.page, a.id, a.status, a.author)),
  moveAnnot: patched(note('Move annotation', (d, a) => { for (const id of a.ids ?? [a.id]) A.moveAnnot(d, a.page, id, a.from, a.to) })),
  moveAnnots: note('Arrange', (d, a) => { for (const x of a.items) A.moveAnnot(d, a.page, x.id, x.from, x.to) }),
  setLine: note('Move line', (d, a) => A.setLine(d, a.page, a.id, a.line)),
  setPoints: note('Move corner', (d, a) => A.setPoints(d, a.page, a.id, a.points, a)),
  setCallout: note('Move pointer', (d, a) => A.setCallout(d, a.page, a.id, a.tip)),
  deleteAnnot: patched(note('Delete annotation', (d, a) => { const has = new Set(A.listAnnots(d, a.page).map(x => x.id)); for (const id of a.ids ?? [a.id]) if (!a.ids || has.has(id)) A.deleteAnnot(d, a.page, id) })),
  restack: note('Reorder', (d, a) => A.restack(d, a.page, a.ids, a.front)),
  markReplace: note('Replace text mark', (d, a) => A.markReplace(d, a.page, a)), markInsert: note('Insert text mark', (d, a) => A.markInsert(d, a.page, a)),
  erase({ doc, page, group, ...o }) { const d = D(doc), hits = A.eraseHits(d, page, o.path, o.radius); if (!hits.length) return d.state({ changed: [] }); const patch = hits.reduce((b, h) => C.union(b, h.rect), null); d.op('Erase', [page], () => A.erase(d, page, hits, o), { group, light: true, ink: true }); return d.state({ changed: [page], ink: true, patch }) },
  copyAnnots: ({ doc, page, ids }) => A.copyAnnots(D(doc), page, ids), clipInfo: () => A.clipInfo(),
  pasteAnnots: note('Paste', (d, a) => A.pasteAnnots(d, a.page, a)),
  repeatAnnots: note('Repeat on pages', (d, a) => { A.copyAnnots(d, a.from, a.ids); for (const i of a.pages) if (i !== a.from) A.pasteAnnots(d, i) }, a => a.pages),
  attachedFile: ({ doc, page, id }) => XF.attachedFile(D(doc), page, id),
  exportComments: ({ doc, format, drawings }) => { const d = D(doc), textOf = (i, q) => { const t = C.pageText(d, i); let s = ''; for (const r of q) { for (const l of t.lines) for (let k = l.start; k < l.end; k++) { const x = (t.quads[k * 4] + t.quads[k * 4 + 2]) / 2, y = (t.quads[k * 4 + 1] + t.quads[k * 4 + 3]) / 2; if (x > r[0] && x < r[2] && y > r[1] && y < r[3]) s += t.chars[k] } s += ' ' } return s.replace(/\s+/g, ' ').trim() }; return new TextEncoder().encode(format === 'xfdf' ? XF.exportXfdf(d) : XF.summarize(d, format, textOf, { drawings })) },
  importComments: mut('Import comments', null, (d, a) => XF.importXfdf(d, a.text)),
  paths: ({ doc, page }) => K.paths(D(doc), page).map(({ index, rect, fill, line, width }) => ({ index, rect, fill, line, width })),
  editPath: mut('Edit shape', one, (d, a) => K.editPath(d, a.page, a.index, a)),
  paperOf: ({ doc, page }) => paperOf(D(doc), page),
  setPaper: mut('Page paper', many, (d, a) => { for (const i of a.pages) { K.removeKind(d, i, 'Background'); setPaper(d, i, a.paper) } }),
  addPage: mut('Add page', null, (d, a) => { const s = d.sizes()[a.after]; P.blank(d.pdf, a.after + 1, s.w, s.h); d.invalidate(); const p = paperOf(d, a.after); if (p) setPaper(d, a.after + 1, p); return a.after + 1 }, outlineOf),
  toXopp: ({ doc }) => { const d = D(doc); if (d.encrypted) throw new Error('Remove the password first. Xournal++ files cannot be protected.'); return XO.toXopp(d, d.name.replace(/\.[^.]+$/, '')) },
  // For passing on: every mark becomes part of the page.
  finalPdf: ({ doc }) => { const p = D(doc).clone(); p.bake(true, true); return C.bytesOf(p.saveToBuffer(C.SAVE)) },
  xoppInfo: async ({ bytes }) => XO.xoppPdf(await XO.readXopp(bytes)), fromXopp: async ({ bytes, base }) => XO.fromXopp(await XO.readXopp(bytes), base),
  annotImage: ({ doc, page, id, ids, scale }) => A.annotImage(D(doc), page, ids ?? [id], scale),
  addLink: mut('Add link', one, (d, a) => A.addLink(d, a.page, a.rect, a)),
  editLink: mut('Edit link', one, (d, a) => A.editLink(d, a.page, a.index, a)),
  flatten: mut('Flatten', null, (d, a) => { d.pdf.bake(a.annots !== false, a.fields !== false) }),

  textBlocks: ({ doc, page }) => K.textBlocks(D(doc), page),
  replaceText: mut('Edit text', one, (d, a) => K.replaceText(d, a.page, a)),
  images: ({ doc, page }) => K.images(D(doc), page).map(({ index, w, h, rect, xref }) => ({ index, w, h, rect, xref })),
  editImage: mut('Edit image', one, (d, a) => K.editImage(d, a.page, a.index, a)),
  addImage: mut('Add image', one, (d, a) => K.addImage(d, a.page, a.bytes, a.rect, a)),
  imageBytes: ({ doc, page, index }) => { const d = D(doc), im = K.images(d, page)[index]; const p = d.pdf.loadImage(d.pdf.newIndirect(im.xref)).toPixmap(); const q = p.getColorSpace()?.isRGB() || p.getColorSpace()?.isGray() ? p : p.convertToColorSpace(C.mupdf.ColorSpace.DeviceRGB, true); return q.asPNG().slice() },
  findReplace: mut('Find and replace', null, (d, { find, replace, matchCase, wholeWord }) => {
    let n = 0
    for (let i = 0; i < d.count; i++) {
      const hits = C.searchPage(d, i, { query: find, matchCase, wholeWord }); if (!hits.length) continue
      const t = C.pageText(d, i), jobs = []
      for (const l of t.lines) {
        const s = t.chars.slice(l.start, l.end).join(''), src = find.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), re = new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])` : src, 'gu' + (matchCase ? '' : 'i')), ms = [...s.matchAll(re)]; if (!ms.length) continue
        const runs = []; let at = 0, k = l.start; const add = (text, st) => { if (!text) return; const r = runs.at(-1); if (r && r.st === st) r.text += text; else runs.push({ text, st, ...t.styles[st] }) }
        const idx = []; for (let q = l.start; q < l.end; q++) for (const _ of t.chars[q]) idx.push(q); void k
        for (const m of ms) { for (; at < m.index; at++) add(s[at], t.styleOf[idx[at] ?? l.start]); add(replace, t.styleOf[idx[m.index] ?? l.start]); at = m.index + m[0].length; n++ }
        for (; at < s.length; at++) add(s[at], t.styleOf[idx[at] ?? l.end - 1])
        jobs.push({ erase: [l.bbox], runs, origin: [t.origins[l.start * 2], t.origins[l.start * 2 + 1]], dir: l.dir, leading: 1 })
      }
      for (const j of jobs) K.replaceText(d, i, j)
    } return n
  }),
  stamp: mut('Add marks', many, (d, a) => { a.pages.forEach((i, n) => { const o = a.make, date = o.date || ''; const fill = s => s.replace(/\{page\}/g, String((o.start ?? 1) + n).padStart(o.digits || 0, '0')).replace(/\{pages\}/g, d.count).replace(/\{date\}/g, date).replace(/\{file\}/g, d.name.replace(/\.pdf$/i, '')); if (a.replace && o.kind) K.removeKind(d, i, o.kind); for (const it of o.items) { if (it.image) { const b = d.page(i).getBounds(), W = b[2] - b[0], H = b[3] - b[1], w = W * (it.scale ?? 0.5), h = w * it.ratio; K.addImage(d, i, it.image, [b[0] + (W - w) / 2, b[1] + (H - h) / 2, b[0] + (W + w) / 2, b[1] + (H + h) / 2], { ...it, kind: o.kind }) } else (it.tile ? K.tileText : K.stampText)(d, i, { ...it, text: fill(it.text), kind: o.kind }) } }) }),
  unstamp: mut('Remove marks', many, (d, a) => a.pages.filter(i => K.removeKind(d, i, a.kind)).length),
  background: mut('Page background', many, (d, a) => { for (const i of a.pages) { K.removeKind(d, i, 'Background'); if (!a.color) continue; const m = d.pdf.findPage(i).getInheritable('MediaBox'), v = [0, 1, 2, 3].map(k => m.get(k).asNumber()); K.appendContent(d, i, `${C.rgb(a.color).map(C.f).join(' ')} rg ${v[0]} ${v[1]} ${v[2] - v[0]} ${v[3] - v[1]} re f`, { behind: true, kind: 'Background' }) } }),
  applyOcr: mut('Recognize text', one, (d, a) => K.applyOcr(d, a.page, a.lines)),

  arrange: mut('Rearrange pages', null, (d, a) => P.rearrange(d.pdf, a.order), outlineOf),
  rotate: mut('Rotate pages', null, (d, a) => P.rotate(d.pdf, a.pages, a.by)),
  insertBlank: mut('Insert page', null, (d, a) => { for (let k = 0; k < (a.count ?? 1); k++) P.blank(d.pdf, a.at, a.w, a.h); if (a.paper) { d.invalidate(); for (let k = 0; k < (a.count ?? 1); k++) setPaper(d, a.at + k, a.paper) } }, outlineOf),
  duplicate: mut('Duplicate pages', null, (d, a) => { const src = d.clone(); [...a.pages].sort((x, y) => y - x).forEach(i => P.graft(d.pdf, i === undefined ? src : C.openPDF(C.bytesOf(src.saveToBuffer(''))), [i], i + 1)) }, outlineOf),
  insertFile: mut('Insert pages', null, (d, a) => { const t = api.toPdf(a), src = C.openPDF(t, a.password); const ix = a.pages ?? Array.from({ length: src.countPages() }, (_, i) => i); P.graft(d.pdf, src, ix, a.at); return ix.length }, outlineOf),
  crop: mut('Crop pages', null, (d, a) => a.margins ? P.crop(d, a.pages, a.margins) : P.uncrop(d, a.pages)),
  autoCrop: ({ doc, page }) => { const r = C.render(D(doc), page, 1), { width: w, height: h, data } = r; let a = w, b = h, c = 0, e = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (data[k] < 245 || data[k + 1] < 245 || data[k + 2] < 245) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > e) e = y } } return c > a ? [Math.max(0, a - 8), Math.max(0, b - 8), Math.max(0, w - c - 9), Math.max(0, h - e - 9)] : [0, 0, 0, 0] },
  resize: mut('Resize pages', null, (d, a) => P.resize(d, a.pages, a.w, a.h, a.scale, a.exact)),
  labels: mut('Page labels', null, (d, a) => d.pdf.setPageLabels(a.from, a.style, a.prefix, a.start)),
  setOutline: mut('Edit bookmarks', () => [], (d, a) => P.writeOutline(d.pdf, a.items), outlineOf),
  autoOutline: ({ doc }) => { const d = D(doc), body = L.bodySize(d), out = [], stack = []; for (let i = 0; i < d.count; i++) for (const x of L.structure(d, i, body, { images: false })) if (x.type === 'heading') { const it = { title: x.runs.map(r => r.text).join('').trim(), page: i, y: Math.max(0.01, x.y), uri: '', down: [], lv: x.level }; while (stack.length && stack.at(-1).lv >= it.lv) stack.pop(); (stack.at(-1)?.down ?? out).push(it); stack.push(it) } return out },
  parseRanges: ({ text, count }) => P.parseRanges(text, count),

  setField: mut('Fill field', null_ => [null_.page], (d, a) => F.setField(d, a.page, a.id, a.value)),
  addField: mut('Add field', one, (d, a) => F.addField(d, a.page, a.field)),
  addFields: mut('Add fields', a => [a.page], (d, a) => a.fields.map(x => F.addField(d, a.page, x))),
  editField: mut('Edit field', one, (d, a) => F.editField(d, a.page, a.id, a)),
  detectFields: ({ doc, page }) => F.detect(D(doc), page),
  formData: ({ doc, format }) => { const v = F.exportData(D(doc)); const q = s => `"${String(s).replace(/"/g, '""')}"`; return new TextEncoder().encode(format === 'fdf' ? F.toFDF(v) : format === 'csv' ? Object.keys(v).map(q).join() + '\r\n' + Object.values(v).map(q).join() + '\r\n' : JSON.stringify(v, null, 2)) },
  importForm: mut('Import form data', null, (d, a) => F.importData(d, F.parseData(a.text))),
  resetForm: mut('Clear form', null, d => F.reset(d)),

  findPattern: ({ doc, page, pattern }) => C.searchPage(D(doc), page, { query: PATTERNS[pattern] ?? pattern, regex: true, matchCase: pattern === 'iban' }),
  applyRedactions: mut('Apply redactions', null, (d, a) => { let n = 0; for (let i = 0; i < d.count; i++) { const p = d.page(i), r = p.getAnnotations().filter(x => x.getType() === 'Redact'); if (!r.length) continue; n += r.length; p.applyRedactions(a.boxes !== false, 2, 1, 0) } return n }),
  sanitize: mut('Remove hidden information', null, (d, a) => O.sanitize(d.pdf, a.what), outlineOf),
  setMeta: mut('Edit properties', () => [], (d, a) => { for (const [k, v] of Object.entries(a.meta)) d.pdf.setMetaData('info:' + k[0].toUpperCase() + k.slice(1), v) }),
  setLayer({ doc, layer, on }) { const d = D(doc); d.pdf.setLayerVisible(layer, on); d.lists.clear(); d.pages.clear() },
  attach: mut('Attach file', () => [], (d, a) => { const p = d.pdf, N = s => p.newName(s), t = p.newString('D:' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + 'Z'); p.insertEmbeddedFile(a.name, p.addObject({ Type: N('Filespec'), F: p.newString(a.name), UF: p.newString(a.name), EF: { F: p.addStream(a.bytes, { Type: N('EmbeddedFile'), Subtype: N(a.type || 'application/octet-stream'), Params: { Size: a.bytes.length, ModDate: t, CreationDate: t } }) } })) }, d => ({ attachments: attachments(d) })),
  detach: mut('Remove attachment', () => [], (d, a) => d.pdf.deleteEmbeddedFile(a.key), d => ({ attachments: attachments(d) })),
  attachment: ({ doc, key }) => C.bytesOf(D(doc).pdf.getEmbeddedFileContents(D(doc).pdf.getEmbeddedFiles()[key])),

  export: async ({ doc, format, pages, ...o }, prog) => {
    const d = D(doc), pg = pages ?? range(d), title = d.name.replace(/\.[^.]+$/, '')
    if (format === 'txt') return X.text(d, pg); if (format === 'md') return X.markdown(d, pg, prog); if (format === 'html') return X.html(d, pg, title, prog)
    if (format === 'docx') return X.docx(d, pg, title, prog); if (format === 'xlsx') return (await X.xlsx(d, pg, prog)).bytes; if (format === 'pptx') return X.pptx(d, pg, prog)
    const pad = i => String(i + 1).padStart(String(d.count).length, '0')
    if (format === 'png' || format === 'jpeg') return pg.map((i, n) => { prog?.(n / pg.length); return { name: `${title}-${pad(i)}.${format === 'jpeg' ? 'jpg' : 'png'}`, bytes: C.encodeImage(d, i, { ...o, format }) } })
    if (format === 'svg') return pg.map(i => ({ name: `${title}-${pad(i)}.svg`, bytes: X.svg(d, i) })); if (format === 'images') return X.extractImages(d, pg, prog)
    throw new Error('Unknown export format')
  },
  // Rebuild pages as pictures: nothing underneath can be selected or recovered.
  rasterize: ({ doc, dpi = 150, gray, quality = 82 }, prog) => { const d = D(doc), out = new C.mupdf.PDFDocument(); for (let i = 0; i < d.count; i++) { prog?.(i / d.count); const b = d.page(i).getBounds(), w = b[2] - b[0], h = b[3] - b[1], r = out.addImage(new C.mupdf.Image(C.encodeImage(d, i, { dpi, gray, format: 'jpeg', quality }))); out.insertPage(-1, out.addPage([0, 0, w, h], 0, { XObject: { I: r } }, `q ${C.f(w)} 0 0 ${C.f(h)} 0 0 cm /I Do Q`)) } return C.bytesOf(out.saveToBuffer(C.SAVE_SMALL)) },

  // Stateless jobs on bytes
  toPdf({ bytes, name = 'x.pdf', type, password }) { const m = magicOf(name, type); if (m === 'application/pdf') { const p = C.openPDF(bytes, password); return C.bytesOf(p.saveToBuffer('encrypt=none')) } return C.bytesOf(C.toPDF(bytes, m).saveToBuffer(C.SAVE)) },
  merge: ({ files }) => P.merge(files.map(f => ({ ...f, bytes: api.toPdf(f), password: undefined, title: f.name.replace(/\.[^.]+$/, '') }))),
  subset: ({ doc, pages }) => P.subset(D(doc).snapshot(), pages),
  split({ doc, mode, every, ranges, maxMB }, prog) {
    const d = D(doc), n = d.count, base = d.name.replace(/\.pdf$/i, ''), snap = d.snapshot(); let sets = []
    if (mode === 'every') for (let i = 0; i < n; i += every) sets.push({ pages: range(d).slice(i, i + every) })
    if (mode === 'ranges') sets = P.parseRanges(ranges, n).map(pages => ({ pages }))
    if (mode === 'bookmarks') { const t = P.outlineTree(d.pdf).filter(o => o.page >= 0).sort((a, b) => a.page - b.page); if (!t.length) throw new Error('This document has no bookmarks to split at.'); if (t[0].page > 0) t.unshift({ title: 'Start', page: 0 }); sets = t.map((o, k) => ({ name: o.title, pages: range(d).slice(o.page, Math.max(o.page + 1, t[k + 1]?.page ?? n)) })) }
    if (mode === 'size') { let cur = []; for (let i = 0; i < n; i++) { if (cur.length && P.subset(snap, [...cur, i]).length > maxMB * 1048576) { sets.push({ pages: cur }); cur = [] } cur.push(i); prog?.(i / n / 2) } sets.push({ pages: cur }) }
    return sets.map((s, k) => { prog?.(k / sets.length); const a = s.pages[0] + 1, z = s.pages.at(-1) + 1; return { name: `${base} – ${s.name ? s.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 60) : a === z ? `page ${a}` : `pages ${a}-${z}`}.pdf`, bytes: P.subset(snap, s.pages) } })
  },
  compress: ({ bytes, doc, ...o }, prog) => O.compress(bytes ?? D(doc).snapshot(), o, prog),
  impose({ doc, mode, cols, rows, w, h, border }) { const d = D(doc), order = mode === 'booklet' ? P.bookletOrder(d.count) : range(d); if (mode === 'booklet') { cols = 2; rows = 1 } while (order.length % (cols * rows)) order.push(-1); return P.impose(d.snapshot(), { order, cols, rows, w, h, border, ...(mode === 'booklet' ? { gap: 0, margin: 0 } : {}) }) },
  compare: ({ a, b }) => compareText(D(a), D(b)),
  prepareSignature: ({ bytes, ...o }) => { const p = C.openPDF(bytes); if (p.getMetaData('encryption') && !/none/i.test(p.getMetaData('encryption'))) throw new Error('Remove the password before signing.'); K.signaturePlaceholder(p, o); return C.bytesOf(p.saveToBuffer('incremental')) },
  repair: ({ bytes, password }) => { const p = C.openPDF(bytes, password), out = new C.mupdf.PDFDocument(); if (!p.countPages()) throw new Error('No pages could be recovered.'); void out; return { bytes: C.bytesOf(p.saveToBuffer('garbage=deduplicate,sanitize=yes,compress=yes')), pages: p.countPages(), repaired: p.wasRepaired() } }
}
