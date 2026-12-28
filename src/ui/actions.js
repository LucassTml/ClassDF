import { batch } from '@preact/signals'
import { engine, jobs, host, onCopy } from './engine.js'
import { Doc, docs, active, settings, setSettings, toast, fail, working, ask, view, tool, sheet, guard } from './state.js'

const PDF = /\.(pdf|classdf)$/i // a .classdf working file is a PDF inside, so nothing is ever locked in
const XOPP = /\.(xopp|xoj)$/i
const NATIVE = /\.(pdf|png|jpe?g|webp|gif|bmp|tiff?|epub|cbz|fb2|txt)$/i
export const baseName = n => n.replace(/\.[^.]+$/, '')
const dirOf = p => p.replace(/[\\/][^\\/]*$/, '')

// Anything → PDF bytes. Office, HTML and Markdown go through the host; the rest through the engine.
export async function asPdf(f) {
  if (PDF.test(f.name)) return f.bytes
  if (XOPP.test(f.name)) { // Xournal++ keeps the PDF under the notes in a separate file
    const bg = await jobs('xoppInfo', { bytes: f.bytes }); let base = null
    if (bg) { base = await host.call('xoppPdf', { path: f.path, name: bg.filename, domain: bg.domain }); if (!base) { const r = await ask({ kind: 'confirm', title: 'Where is the PDF under these notes?', text: `ClassDF could not find “${bg.filename.split(/[\\/]/).pop()}”. Without it, those pages open blank.`, ok: 'Choose the PDF', other: 'Open without it' }); if (!r) throw Object.assign(new Error('cancelled'), { code: 'CANCELLED' }); if (r === true) base = (await host.call('pick', { kind: 'pdf', multi: false }))[0]?.bytes } }
    return jobs('fromXopp', { bytes: f.bytes, base })
  }
  if (!NATIVE.test(f.name)) return host.call('office', { name: f.name, bytes: f.bytes })
  if (/\.(webp|gif|bmp|avif)$/i.test(f.name)) { const b = await createImageBitmap(new Blob([f.bytes])), c = new OffscreenCanvas(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0); return jobs('toPdf', { bytes: new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()), name: 'x.png' }) }
  return jobs('toPdf', { bytes: f.bytes, name: f.name })
}

export async function openFile(f, { quiet } = {}) {
  const there = f.path && docs.value.find(d => d.path.value === f.path); if (there) return activate(there)
  if (!f.as && /\.(docx|md|markdown)$/i.test(f.name)) { const r = await ask({ kind: 'confirm', title: `Open “${f.name}” to edit, or as a PDF?`, text: 'As a PDF you can draw on it, comment and sign. To change the text, edit it.', ok: 'Edit', other: 'As a PDF' }); if (!r) return; if (r === true) return void await (await import('./write/notes.js')).openNote(f) }
  const isPdf = PDF.test(f.name)
  return working(isPdf ? 'Opening' : 'Converting to PDF', async () => {
    let bytes = isPdf ? f.bytes : await asPdf(f), password, info
    for (; ;) {
      try { info = await engine('open', { bytes, name: isPdf ? f.name : baseName(f.name) + '.pdf', password }); break } catch (e) {
        if (e.code !== 'PASSWORD' && e.code !== 'WRONG_PASSWORD') { if (quiet) throw e; return fail(e) }
        password = await ask({ kind: 'password', title: 'This file is locked', text: f.name, error: e.code === 'WRONG_PASSWORD' ? 'That password did not work. Try again.' : '' }); if (password == null) return
      }
    }
    const d = new Doc(info, isPdf ? f.path : ''); d.password = password; d.source = f.path; const w = info.work; if (w && /\.classdf$/i.test(f.name)) { if (w.layout) d.layout.value = w.layout; d.fit.value = w.fit ?? null; if (w.zoom) d.zoom.value = w.zoom; setTimeout(() => { d.goto.value = { page: Math.min(w.page || 0, info.pages.length - 1), y: w.y ?? null, n: Math.random(), instant: true } }, 60) } if (!isPdf || f.unsaved) d.dirty.value = d.fresh = true
    batch(() => { docs.value = [...docs.value, d]; active.value = d; view.value = 'read'; tool.value = 'select'; sheet.value = null })
    if (f.path) remember(f.path, f.name, info.pages.length)
    if (info.repaired) toast('This file was damaged. ClassDF repaired it. Save to keep the repair.')
    if (info.xfa) toast('This is an XFA form. Its fields may not appear correctly.', { ms: 6000 })
    return d
  })
}
export async function openPaths(paths) { for (const p of paths) try { await openFile(await host.call('read', p)) } catch (e) { fail(/ENOENT/.test(e.message) ? new Error('That file has been moved or deleted.') : e) } }
export const openDialog = guard(async () => { for (const f of await host.call('pick', { kind: 'open' })) await openFile(f) })
export const openBytes = (bytes, name) => openFile({ bytes, name, unsaved: true })
export async function remember(path, name, pages) { setSettings({ recent: [{ path, name, pages, at: Date.now() }, ...(settings.value.recent || []).filter(r => r.path !== path)].slice(0, 24) }) }
export function activate(d) { if (active.value === d) return; batch(() => { active.value = d; if (view.value !== 'read') view.value = 'read'; sheet.value = null; tool.value = 'select' }) }

export const newDoc = guard(async (size = [595.28, 841.89], paper) => { const i = await engine('blank', { w: size[0], h: size[1], paper }), d = new Doc(i, ''); d.dirty.value = d.fresh = true; batch(() => { docs.value = [...docs.value, d]; active.value = d; view.value = 'read' }); return d })

export async function commitEdits(d) { document.activeElement?.blur?.(); await d?.flush?.() }
export const formatOf = p => !p ? '' : /\.classdf$/i.test(p) ? 'classdf' : XOPP.test(p) ? 'xopp' : 'pdf'
async function writeAs(d, path, how) {
  if (how === 'xopp') { if (d.encrypt) throw new Error('Xournal++ files cannot have a password.'); const r = await engine('toXopp', { doc: d.id }); if (r.pdf) await host.call('write', { path: path + '.bg.pdf', bytes: r.pdf }); return host.call('write', { path, bytes: r.xopp }) }
  if (how === 'final') return host.call('write', { path, bytes: await engine('finalPdf', { doc: d.id }) })
  const work = how === 'classdf' ? { page: d.current.value, y: 0, zoom: d.zoom.value, fit: d.fit.value, layout: d.layout.value } : undefined
  return host.call('write', { path, bytes: await engine('save', { doc: d.id, work, ...(d.encrypt !== undefined ? { encrypt: d.encrypt } : {}) }) })
}
export async function save(d = active.value, { as } = {}) {
  if (!d) return false
  try {
    await commitEdits(d)
    let path = d.path.value
    if (!as && path && d.info.value.signatures && d.dirty.value) { const r = await ask({ kind: 'confirm', title: 'Saving will invalidate a signature', text: 'This document is digitally signed. Saving your changes over it breaks the signature.', ok: 'Save a copy', other: 'Save anyway' }); if (!r) return false; if (r === true) as = true }
    if (as || !path) {
      const how = await ask({ kind: 'saveas', title: 'Save as', now: formatOf(path), xopp: XOPP.test(d.source || ''), name: baseName(d.name.value) }); if (!how) return false
      const ext = how === 'final' ? 'pdf' : how, to = await host.call('askPath', { name: `${baseName(d.name.value)}${how === 'final' ? ' final' : ''}.${ext}`, dir: d.path.value ? dirOf(d.path.value) : d.source ? dirOf(d.source) : undefined }); if (!to) return false
      // Handing out a copy does not change which file you are working on.
      const copy = how === 'final' || (how === 'pdf' && /^(classdf|xopp)$/.test(formatOf(path))) || (how === 'xopp' && !XOPP.test(d.source || '') && formatOf(path) !== 'xopp')
      if (copy) { await working('Saving', () => writeAs(d, to, how)); const f = to.split(/[\\/]/).pop(); toast(d.path.value ? `Saved ${f}. You are still working on ${d.name.value}.` : `Saved ${f}`, { ms: 6000, action: { label: 'Show in folder', run: () => host.call('reveal', to) } }); return true }
      path = to
    }
    await working('Saving', () => writeAs(d, path, formatOf(path)))
    const s = await engine('saved', { doc: d.id }); d.apply({ ...s, changed: 'changed' in s ? s.changed : [] })
    if (d.encrypt !== undefined && d.encrypt !== null) d.password = d.encrypt.user || d.encrypt.owner
    d.fresh = false; d.path.value = path; d.name.value = path.split(/[\\/]/).pop(); d.dirty.value = false
    remember(path, d.name.value, d.pages.value.length); host.call('recover', { clear: 'd' + d.id }); toast('Saved'); return true
  } catch (e) { fail(e); return false }
}
export async function close(d = active.value) {
  if (!d) return true
  await commitEdits(d)
  if (d.dirty.value) { activate(d); const r = await ask({ kind: 'confirm', title: `Save changes to “${d.name.value}”?`, text: 'Your changes will be lost if you don’t save them.', ok: 'Save', other: 'Don’t save' }); if (!r) return false; if (r === true && !await save(d)) return false }
  const i = docs.value.indexOf(d); engine('close', { doc: d.id }); host.call('recover', { clear: 'd' + d.id })
  batch(() => { docs.value = docs.value.filter(x => x !== d); if (active.value === d) { active.value = docs.value[Math.min(i, docs.value.length - 1)] ?? null; view.value = 'read'; tool.value = 'select' } }); return true
}
export async function closeAll() { for (const d of [...docs.value]) if (!await close(d)) return; host.call('close') }

export const undo = guard(async d => { await commitEdits(d); if (d.canUndo.value) await d.do('undo') })
export const redo = guard(async d => { if (d.canRedo.value) await d.do('redo') })

export async function saveBytes(bytes, name, d) { const path = await host.call('saveAs', { name, bytes, dir: d?.source ? dirOf(d.source) : undefined }); if (path) toast(`Saved ${path.split(/[\\/]/).pop()}`, { action: { label: 'Show in folder', run: () => host.call('reveal', path) } }); return path }
export async function saveMany(files, d) {
  if (!files.length) return toast('There was nothing to save.')
  if (files.length === 1) return saveBytes(files[0].bytes, files[0].name, d)
  const dir = await host.call('pickFolder'); if (!dir) return
  const out = await host.call('writeMany', { dir, files }); toast(`Saved ${out.length} files`, { action: { label: 'Show in folder', run: () => host.call('reveal', out[0]) } }); return out
}
export async function pagesOf(d, text) { const n = d.pages.value.length; if (!text || text === 'all') return Array.from({ length: n }, (_, i) => i); if (text === 'current') return [d.current.value]; if (text === 'odd' || text === 'even') return Array.from({ length: n }, (_, i) => i).filter(i => i % 2 === (text === 'odd' ? 0 : 1)); return (await engine('parseRanges', { text, count: n })).flat() }

export async function print(d, pages, dpi = 200) {
  if (!d.info.value.perm.print) throw new Error('This document does not allow printing.')
  const out = await working('Preparing to print', async p => { const r = []; for (const [k, i] of pages.entries()) { p(k / pages.length); r.push({ bytes: await engine('image', { doc: d.id, page: i, dpi, format: 'jpeg', quality: 90 }), w: d.pages.value[i].w, h: d.pages.value[i].h }) } return r })
  await host.call('printPages', { pages: out })
}

let run = 0
export async function find(d, opts) {
  const id = ++run, q = { ...d.search.value, ...opts, hits: [], at: -1, running: true, error: '' }; d.search.value = q
  if (!q.query) return d.search.value = { ...q, running: false }
  const n = d.pages.value.length, start = d.current.value, hits = []
  try {
    for (let i = 0; i < n; i++) { const r = await engine('search', { doc: d.id, page: i, query: q.query, regex: q.regex, matchCase: q.matchCase, wholeWord: q.wholeWord }); if (id !== run) return; hits.push(...r); if (i % 25 === 24) d.search.value = { ...d.search.value, hits: [...hits] } }
  } catch (e) { return d.search.value = { ...q, running: false, error: /Invalid reg/i.test(e.message) ? 'That pattern is not valid.' : e.message } }
  const at = hits.length ? Math.max(0, hits.findIndex(h => h.page >= start)) : -1; d.search.value = { ...d.search.value, hits, at, running: false }; if (at >= 0) jump(d, hits[at])
}
export function jump(d, h) { d.goto.value = { page: h.page, y: h.rects?.[0]?.[1] ?? h.y ?? null, x: h.rects?.[0]?.[0], n: Math.random(), center: !!h.rects } }
export function step(d, by) { const s = d.search.value; if (!s.hits.length) return; const at = (s.at + by + s.hits.length) % s.hits.length; d.search.value = { ...s, at }; jump(d, s.hits[at]) }

export async function selectedText(d) {
  const s = d.sel.value; if (!s) return ''
  const [a, b] = ordered(s), out = []
  for (let p = a.page; p <= b.page; p++) { const t = await d.text(p), from = p === a.page ? a.ix : 0, to = p === b.page ? b.ix : t.chars.length; let r = ''; for (const l of t.lines) { const x = Math.max(from, l.start), y = Math.min(to, l.end); if (x < y) r += (r ? '\n' : '') + t.chars.slice(x, y).join('') } out.push(r) }
  return out.join('\n')
}
export const ordered = s => s.a.page < s.b.page || (s.a.page === s.b.page && s.a.ix <= s.b.ix) ? [s.a, s.b] : [s.b, s.a]
export function rects(t, a, b) { const out = []; for (const l of t.lines) { const s = Math.max(a, l.start), e = Math.min(b, l.end); if (s >= e) continue; let r = null; for (let k = s; k < e; k++) { const q = k * 4, z = t.quads; r = r ? [Math.min(r[0], z[q]), Math.min(r[1], z[q + 1]), Math.max(r[2], z[q + 2]), Math.max(r[3], z[q + 3])] : [z[q], z[q + 1], z[q + 2], z[q + 3]] } if (r[2] - r[0] > 0.2) out.push(r) } return out }
export async function markSelection(d, annot) {
  const s = d.sel.value; if (!s) return; const [a, b] = ordered(s), items = []
  for (let p = a.page; p <= b.page; p++) { const t = await d.text(p), r = rects(t, p === a.page ? a.ix : 0, p === b.page ? b.ix : t.chars.length); if (r.length) items.push({ page: p, annot: { ...annot, rects: r } }) }
  if (items.length) await d.do('addAnnots', { items }); d.sel.value = null
}

// Keep a copy of unsaved work so a crash or power cut costs little. It waits for a pause in the work, and files that
// take long to write are copied less often.
let busyAt = 0; for (const k of ['pointermove', 'keydown', 'wheel']) addEventListener(k, () => { busyAt = Date.now() }, { passive: true, capture: true })
setInterval(async () => { for (const d of docs.value) if (d.dirty.value && d.backedUp !== d.rev.value && !d.info.value.encryption && Date.now() > (d.nextBackup ||= Date.now() + 50000) && (Date.now() - busyAt > 3000 || Date.now() > d.nextBackup + 90000)) try { const t0 = performance.now(), rev = d.rev.value, bytes = await engine('save', { doc: d.id, encrypt: null }); await host.call('recover', { save: { id: 'd' + d.id, name: d.name.value, path: d.path.value, bytes } }); d.backedUp = rev; d.nextBackup = Date.now() + Math.max(50000, (performance.now() - t0) * 50) } catch (e) { d.nextBackup = Date.now() + 60000; console.warn('backup', e) } }, 5000)
export async function offerRecovery() {
  const list = await host.call('recover', { list: true }) || []; if (!list.length) return
  const r = await ask({ kind: 'confirm', title: 'Restore unsaved work?', text: `ClassDF closed before ${list.length === 1 ? `“${list[0].name}” was` : `${list.length} documents were`} saved.`, ok: 'Restore', other: 'Discard' })
  for (const x of list) { if (r === true) await openFile({ name: x.name, bytes: x.bytes, unsaved: true }); if (r) await host.call('recover', { clear: x.id }) }
}
export { onCopy }
