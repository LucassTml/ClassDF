// Written documents: which ones are open, and opening, saving and closing them. The editor itself loads only when needed.
import { signal, batch, effect } from '@preact/signals'
import { host } from '../engine.js'
import { active, sheet, ask, toast, fail, guard, working, settings, setSettings } from '../state.js'

export const notes = signal([]), note = signal(null) // note: the one on screen, or null when a PDF or the home screen is
let seq = 0
export class Note { // kind 'doc': a page document (.docx). kind 'md': a Markdown note
  constructor({ kind, name, path = '', text = '', json = null, mtime = 0, setup }) { this.id = 'n' + ++seq; this.kind = kind; this.name = signal(name); this.path = signal(path); this.text = text; this.json = json; this.mtime = mtime; this.dirty = signal(false); this.rev = 0; this.setup = signal({ size: 'A4', margin: 25, numbers: false, land: false, ...setup }); this.source = signal(false); this.draft = 'draft:' + Date.now() + ':' + this.id }
}
effect(() => { if (active.value && note.peek()) note.value = null }) // showing a PDF puts the note aside
export const showNote = n => batch(() => { note.value = n; if (n) { active.value = null; sheet.value = null } })
const add = n => { notes.value = [...notes.value, n]; showNote(n); return n }
export const newNote = o => { const n = add(new Note({ kind: 'doc', name: 'Untitled', ...o })); if (o?.text || o?.json) n.dirty.value = true; return n }
const base = p => p.split(/[\\/]/).pop(), bare = n => n.replace(/\.(md|markdown|docx|txt)$/i, '')

export async function openNote(f) { // f: {name, path?, bytes, mtime?}
  const there = f.path && notes.value.find(n => n.path.value === f.path); if (there) return showNote(there); if (/\.docx$/i.test(f.name)) return working('Opening', async () => { const { fromDocx } = await import('./docx.js'), r = await fromDocx(f.bytes), n = add(new Note({ kind: 'doc', name: bare(f.name), json: r.json, setup: r.setup, path: r.lost.length ? '' : f.path || '' })); if (r.lost.length) toast(`Left out: ${r.lost.join(', ')}. Your original file stays as it is; saving makes a new one.`, { ms: 9000 }); if (f.path) recent(f.path); return n })
  const n = add(new Note({ kind: 'md', name: bare(f.name), text: new TextDecoder().decode(f.bytes).replace(/^\uFEFF/, ''), path: f.path || '', mtime: f.mtime })); if (f.path) recent(f.path); return n
}
const recent = path => setSettings({ recent: [{ path, name: base(path), note: true, at: Date.now() }, ...(settings.value.recent || []).filter(r => r.path !== path)].slice(0, 24) })
export const openPath = guard(async p => openNote(await host.call('read', p)))

const bytesOf = async (n, how) => { if (how === 'md') return new TextEncoder().encode(n.api?.markdown() ?? n.text); const { toDocx } = await import('./docx.js'); return toDocx(n.api?.json() ?? n.json, n.setup.value) }
export async function saveNote(n = note.value, { as, quiet } = {}) {
  if (!n) return false; try {
    let path = n.path.value, rev = n.rev; const ext = n.kind === 'md' ? 'md' : 'docx'
    if (as || !path) { const dir = path ? path.replace(/[\\/][^\\/]*$/, '') : n.kind === 'md' ? settings.value.vault : undefined; path = await host.call('askPath', { name: `${n.name.value.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Untitled'}.${ext}`, dir }); if (!path) return false }
    else if (n.mtime && await host.call('mtime', path) > n.mtime + 1500) { const r = quiet ? null : await ask({ kind: 'confirm', title: 'This file changed outside ClassDF', text: 'Another program saved it after you opened it. Saving now replaces that version with yours.', ok: 'Save mine', other: 'Save a copy' }); if (!r) return false; if (r === 'other') return saveNote(n, { as: true }) }
    await host.call('write', { path, bytes: await bytesOf(n, ext) }); n.mtime = await host.call('mtime', path); n.path.value = path; n.name.value = bare(base(path)); if (n.rev === rev) n.dirty.value = false; localStorage.removeItem(n.draft); vaultRev.value++; if (!quiet) { recent(path); toast('Saved') } return true
  } catch (e) { if (!quiet) fail(e); return false }
}
export async function closeNote(n = note.value) {
  if (!n) return true; if (n.dirty.value) { showNote(n); const r = await ask({ kind: 'confirm', title: `Save changes to “${n.name.value}”?`, text: 'Your changes will be lost if you don’t save them.', ok: 'Save', other: 'Don’t save' }); if (!r) return false; if (r === true && !await saveNote(n)) return false }
  const i = notes.value.indexOf(n); localStorage.removeItem(n.draft); batch(() => { notes.value = notes.value.filter(x => x !== n); if (note.value === n) note.value = notes.value[Math.min(i, notes.value.length - 1)] ?? null }); return true
}
// Work that was never saved survives a crash or a sudden shutdown.
export const keepDraft = n => { try { localStorage.setItem(n.draft, JSON.stringify({ kind: n.kind, name: n.name.value, path: n.path.value, text: n.kind === 'md' ? n.api.markdown() : '', json: n.kind === 'doc' ? n.api.json() : null, setup: n.setup.value })) } catch { } }
export function restoreDrafts() { let k = 0; for (const key of Object.keys(localStorage).filter(k => k.startsWith('draft:'))) { try { const d = JSON.parse(localStorage.getItem(key)), n = add(new Note(d)); n.dirty.value = true; k++ } catch { } localStorage.removeItem(key) } if (k) toast(`Brought back ${k} unsaved ${k === 1 ? 'document' : 'documents'}`) }

/* ---------- the folder of notes ---------- */
export const vaultRev = signal(0), vault = signal([]) // [{path, name, links, tags, mtime}]
export async function readVault() { const dir = settings.value.vault; vault.value = dir ? await host.call('vault', dir).catch(e => { fail(e); return [] }) : [] }
export const chooseVault = guard(async () => { const dir = await host.call('pickFolder'); if (!dir) return; setSettings({ vault: dir }); await readVault() })
const key = s => s.toLowerCase().replace(/\.md$/, '').split('#')[0].trim()
export const findNote = t => { const k = key(t), l = vault.value; return l.find(v => key(v.rel) === k) ?? l.find(v => key(v.name) === k.split('/').pop()) }
export const followLink = guard(async t => { const v = findNote(t); if (v) return openPath(v.path); const name = t.split('#')[0].trim(); if (!name) return; if (!settings.value.vault) return newNote({ kind: 'md', name }); const path = await host.call('newNote', { dir: settings.value.vault, name }); await readVault(); await openPath(path) })
export const backlinks = n => vault.value.filter(v => v.path !== n.path.value && v.links.some(l => key(l).split('/').pop() === key(n.name.value)))
