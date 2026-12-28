import { render, options } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import { host, engine } from './engine.js'
import { docs, active, tool, view, panel, sheet, settings, setSettings, dark, style, setStyle, caps, guard, menu, modal } from './state.js'
import { openFile, openPaths, closeAll, offerRecovery } from './actions.js'
import { TitleBar, Rail, Dock, ZoomPill, Menu, Toasts, Busy, Reader, Palette, Home, Compare, Present } from './chrome.jsx'
import { Viewer, viewport } from './viewer.jsx'
import { placing } from './page.jsx'
import { Panel } from './panels.jsx'
import { Organize } from './organize.jsx'
import { Sheet } from './sheet.jsx'
import { Modal } from './dialogs.jsx'
import { Presence, isText } from './ui.jsx'
import { removeMarks, nudge, pickedIds } from './marks.jsx'
import { Ruler } from './geometry.jsx'
import { Studio } from './studio.jsx'
import { note, restoreDrafts, closeNote, notes } from './write/notes.js'
import { Beside } from './beside.jsx'
import { dispatch, editing } from './keys.js'
import './commands.jsx'
import { Shortcuts } from './shortcuts.jsx'
import { live } from './wet.js'
import { scaleOf } from '../ink/units.js'
import { afterStart } from './updates.js'

// Numbers in style objects are pixels, except for unitless properties.
const UNITLESS = /^(--|opacity|zIndex|fontWeight|lineHeight|flex|order|scale|aspectRatio)/, prev = options.vnode
options.vnode = v => { const s = typeof v.type === 'string' && v.props.style; if (s && typeof s === 'object') { let o = null; for (const k in s) if (typeof s[k] === 'number' && !UNITLESS.test(k)) (o ??= { ...s })[k] = s[k] + 'px'; if (o) v.props.style = o } prev?.(v) }

// The editor is a big piece of code, so it only loads when something is being written.
let W; const writer = signal(null); const Writing = ({ n }) => { if (!writer.value) { W ??= import('./write/writer.jsx').then(m => { writer.value = m.Writer }); return null } const X = writer.value; return <X n={n} key={n.id} /> }
function App() {
  const d = active.value, v = view.value, [drop, setDrop] = useState(false)
  useEffect(() => { let n = 0; const has = e => e.dataTransfer?.types.includes('Files'), on = { dragenter(e) { if (has(e)) { n++; setDrop(true) } }, dragleave() { n = Math.max(0, n - 1); if (!n) setDrop(false) }, dragover(e) { e.preventDefault() }, async drop(e) { e.preventDefault(); n = 0; setDrop(false); if (!has(e)) return; for (const f of [...e.dataTransfer.files]) await guard(async () => openFile({ name: f.name, path: host.pathOf(f), bytes: new Uint8Array(await f.arrayBuffer()) }))() } }; for (const k in on) addEventListener(k, on[k]); return () => { for (const k in on) removeEventListener(k, on[k]) } }, [])
  if (d && v === 'present') return <><Present d={d} /><Modal /></>
  return <div class="app"><TitleBar />
    <div class="work">{d && v !== 'compare' && <><Rail /><Panel d={d} /></>}
      <div class="stage">{note.value ? <Writing n={note.value} /> : !d ? <Home /> : v === 'compare' ? <Compare /> : <><Presence show={v === 'read'} ms={1} key={'v' + d.id}><Viewer d={d} /><Ruler d={d} /><Dock d={d} /><ZoomPill d={d} /></Presence><Presence show={v === 'pages'} key={'p' + d.id}><Organize d={d} /></Presence></>}</div>
      {d && v === 'read' && <Beside />}
      <Presence show={!!sheet.value} ms={220}><Sheet /></Presence></div>
    <Reader /><Busy /><Toasts /><Menu /><Studio /><Palette /><Shortcuts /><Modal />{drop && <div class="dropzone"><span>Drop to open</span></div>}</div>
}

addEventListener('pointerdown', e => { if (e.button > 2 && !modal.value && !editing.value) dispatch(e, false) })
addEventListener('keydown', e => {
  if (modal.value || editing.value || view.value === 'present') return
  const d = active.value, c = e.ctrlKey || e.metaKey, typing = isText(e.target), on = fn => { e.preventDefault(); fn() }
  if (e.key === 'Escape' && live) return live.cancel()
  if (dispatch(e, typing) || !d || typing || view.value !== 'read') return
  // The rest always works the same way: moving around, cancelling and deleting.
  const marks = pickedIds(d).length > 0, slides = /^(range|radio)$/.test(e.target.type) || (e.key === ' ' && !!e.target.closest?.('button, input, a'))
  if (marks && !c && !slides && /^Arrow/.test(e.key)) return on(() => { const s = e.shiftKey ? 10 : 1; nudge(d, { ArrowLeft: -s, ArrowRight: s }[e.key] || 0, { ArrowUp: -s, ArrowDown: s }[e.key] || 0) })
  if (e.key === 'Escape') { if (menu.value) return menu.value = null; if (placing.value) return placing.value = null; if (d.picked.value || d.sel.value) { d.flushNote?.(); d.picked.value = null; d.sel.value = null; return } if (tool.value !== 'select') { tool.value = 'select'; return } if (sheet.value) { sheet.value = null; return } if (panel.value) panel.value = null; return }
  if ((e.key === 'Delete' || e.key === 'Backspace') && d.picked.value) return on(guard(async () => { if (marks) return removeMarks(d); const p = d.picked.value; d.picked.value = null; if (p.kind === 'path') await d.do('editPath', { page: p.page, index: p.id, remove: true }); if (p.kind === 'field') await d.do('editField', { page: p.page, id: p.id, remove: true }); if (p.kind === 'image') await d.do('editImage', { page: p.page, index: p.id, remove: true }) }))
  const el = viewport.el, page = i => { d.goto.value = { page: Math.max(0, Math.min(d.pages.value.length - 1, i)), n: Math.random() } }
  if (el && !c && !slides) { if (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) return on(() => el.scrollBy({ top: el.clientHeight * 0.86, behavior: 'smooth' })); if (e.key === 'PageUp' || e.key === ' ') return on(() => el.scrollBy({ top: -el.clientHeight * 0.86, behavior: 'smooth' })); if (e.key === 'Home') return on(() => page(0)); if (e.key === 'End') return on(() => page(1e9)); if (e.key === 'ArrowRight') return on(() => page(d.current.value + 1)); if (e.key === 'ArrowLeft') return on(() => page(d.current.value - 1)); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return on(() => el.scrollBy({ top: e.key === 'ArrowDown' ? 70 : -70 })) }
})

// One delegated tooltip for every control.
{ let tip, timer, warm = 0; const hide = () => { clearTimeout(timer); if (tip) { tip.remove(); tip = null; warm = Date.now() } }
  addEventListener('pointerover', e => { const el = e.target.closest?.('[data-tip]'); if (!el || e.pointerType === 'touch') return hide(); if (tip?.owner === el) return; hide(); timer = setTimeout(() => { if (!el.isConnected) return; const [t, k] = el.dataset.tip.split('  '), r = el.getBoundingClientRect(); tip = document.createElement('div'); tip.owner = el; tip.className = 'tooltip'; tip.append(t); if (k) { const b = document.createElement('kbd'); b.textContent = k; tip.append(b) } (el.closest('dialog') || document.body).append(tip); const w = tip.offsetWidth, h = tip.offsetHeight, rail = el.closest('.rail'), x = rail ? r.right + 8 : r.left + r.width / 2 - w / 2, y = rail ? r.top + r.height / 2 - h / 2 : r.top - h - 8 < 4 ? r.bottom + 8 : r.top - h - 8; tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px'; tip.style.top = y + 'px' }, Date.now() - warm < 300 ? 0 : 450) }); addEventListener('pointerdown', hide, true); addEventListener('keydown', hide, true); addEventListener('scroll', hide, true) }

const start = guard(async () => {
  settings.value = await host.call('settings'); if (settings.value.style) style.value = { ...style.value, ...settings.value.style }; if (!settings.value.units) { setSettings({ units: 'cm' }); const s = style.value.scale; if (s.unit === 'in' && s.per === 72) setStyle({ scale: scaleOf('cm') }) } if (settings.value.style?.penButton && !settings.value.pen) setSettings({ pen: { side: { draw: settings.value.style.penButton, tap: '' } } }); host.call('caps').then(c => { caps.value = c })
  effect(() => { const k = dark.value; document.documentElement.dataset.theme = k ? 'dark' : 'light'; settings.value.light ? document.documentElement.dataset.light = '1' : delete document.documentElement.dataset.light; host.call('theme', settings.value.theme === 'dark' ? true : settings.value.theme === 'light' ? false : null); host.call('overlay', { color: '#00000000', symbolColor: k ? '#e8e9ea' : '#1b1c1d', height: 44 }) })
  effect(() => { const x = active.value ?? note.value; host.call('title', x ? `${x.name.value} – ClassDF` : 'ClassDF') })
  render(<App />, document.getElementById('root')); host.on('open', openPaths); host.on('close', async () => { for (const n of [...notes.value]) if (!await closeNote(n)) return; closeAll() }); const files = await host.call('ready'); await offerRecovery(); restoreDrafts(); await openPaths(files); await afterStart()
})
start(); window.classdf = { docs, active, engine, style, notes, note } // handy in the developer tools, and used by the end-to-end tests
window.addEventListener('unhandledrejection', e => { if (e.reason?.code !== 'CANCELLED') console.error(e.reason) })
