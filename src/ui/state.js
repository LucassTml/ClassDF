import { signal, computed, batch } from '@preact/signals'
import { engine, host } from './engine.js'

export const docs = signal([]), active = signal(null), settings = signal({}), view = signal('read') // read | pages | compare | present
export const panel = signal(null), sheet = signal(null), palette = signal(false), modal = signal(null), toasts = signal([]), busy = signal(null), menu = signal(null), caps = signal({}), compareWith = signal(null), speaking = signal(null)
export const PT = 96 / 72 // CSS pixels per point at 100%

export const tool = signal('select')
export const style = signal({ highlight: '#ffd83d', underline: '#2f9e44', strike: '#e03131', squiggly: '#e8590c', marker: '#ffd83d', markerOpacity: 0.6, pens: [{ color: '#111111', width: 1.4 }, { color: '#1c5fd9', width: 1.4 }, { color: '#e03131', width: 2.4 }], pen: 0, feel: 0.7, steady: 0.3, snap: true, hold: true, cursor: 'pencil', eraser: 'part', eraserSize: 16, touch: 'scroll', bothEnds: false, gridSnap: false, grid: 14.17, shape: '#e03131', fill: null, text: '#111111', width: 2, markerWidth: 14, opacity: 1, fontSize: 12, font: 'Arial', stamp: { label: 'APPROVED', color: '#2b8a3e' }, scale: { per: 72, unit: 'in' }, dash: false })
export const setStyle = p => { style.value = { ...style.value, ...p }; host.call('settings', { style: { ...style.value, image: undefined } }) }

export class Doc {
  constructor(info, path) {
    this.id = info.id; this.path = signal(path || ''); this.name = signal(info.name); this.info = signal(info)
    this.pages = signal(info.pages); this.ver = signal(info.pages.map(() => 0)); this.outline = signal(info.outline); this.attachments = signal(info.attachments)
    this.dirty = signal(info.dirty); this.canUndo = signal(info.canUndo); this.canRedo = signal(info.canRedo); this.rev = signal(0)
    this.zoom = signal(1); this.fit = signal('width'); this.layout = signal(settings.value.layout || 'single'); this.current = signal(0); this.scroll = [0, 0]
    this.sel = signal(null)      // text selection {a:{page,ix}, b:{page,ix}}
    this.picked = signal(null)   // selected object {kind:'annot'|'field'|'image'|'link', page, id}
    this.editing = signal(null)  // open text editor {page, block|null, at}
    this.search = signal({ query: '', hits: [], at: -1, running: false }); this.marked = signal(new Set()); this.crop = signal(null)
    this.texts = new Map(); this.goto = signal(null)
  }
  // Fold the engine's response to a change back into the UI.
  apply(s) {
    batch(() => {
      this.dirty.value = s.dirty; this.canUndo.value = s.canUndo; this.canRedo.value = s.canRedo
      if (s.pages) this.pages.value = s.pages
      if (s.outline) this.outline.value = s.outline
      if (s.attachments) this.attachments.value = s.attachments
      const n = this.pages.value.length, v = Array.from({ length: n }, (_, i) => this.ver.value[i] ?? 0)
      if (s.changed) s.changed.forEach(i => { v[i]++; if (!s.ink) this.texts.delete(i) }); else { v.forEach((_, i) => v[i]++); this.texts.clear(); this.sel.value = null; this.picked.value = null }
      const top = Math.max(0, ...v); if (!s.changed) v.fill(top + 1)
      this.ver.value = v; this.rev.value++
      if (this.current.value >= n) this.current.value = n - 1
      this.marked.value = new Set([...this.marked.value].filter(i => i < n))
    })
    return s.result
  }
  async do(method, args = {}) { return this.apply(await engine(method, { doc: this.id, ...args })) }
  text(i) { let t = this.texts.get(i); if (!t) { t = engine('text', { doc: this.id, page: i }); this.texts.set(i, t); t.then(v => { if (this.texts.get(i) === t) t.value = v }, () => this.texts.delete(i)) } return t }
  scale() { return this.zoom.value * PT }
}

let tid = 0
export function toast(text, { kind = 'info', action, ms } = {}) {
  const t = { id: ++tid, text, kind, action }; toasts.value = [...toasts.value.slice(-1), t]
  setTimeout(() => { toasts.value = toasts.value.filter(x => x !== t) }, ms ?? (kind === 'error' ? 8000 : action ? 7000 : 3200)); return t
}
export const fail = e => { if (e?.code === 'CANCELLED') return; console.error(e); toast(e?.message || String(e), { kind: 'error' }) }
export const guard = fn => async (...a) => { try { return await fn(...a) } catch (e) { fail(e) } }

// Show progress for anything slow; quick work never flashes a bar.
export async function working(label, fn) {
  const b = { label, p: signal(0), cancelled: false }; const t = setTimeout(() => { busy.value = b }, 180)
  try { return await fn(p => { b.p.value = p }, b) } finally { clearTimeout(t); if (busy.value === b) busy.value = null }
}
export const ask = props => new Promise(done => { modal.value = { ...props, done: v => { modal.value = null; done(v) } } })
export const dark = computed(() => { const t = settings.value.theme; return t === 'dark' || (t !== 'light' && systemDark.value) })
const mq = matchMedia('(prefers-color-scheme: dark)'), systemDark = signal(mq.matches); mq.onchange = () => { systemDark.value = mq.matches }
export function setSettings(p) { settings.value = { ...settings.value, ...p }; host.call('settings', p) }
export const author = () => settings.value.author || 'Me'
