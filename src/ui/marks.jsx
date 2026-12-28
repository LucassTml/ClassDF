// Working with marks as objects: several at once, the clipboard, the right-click menu, and the ruler.
import { useRef } from 'preact/hooks'
import { signal } from '@preact/signals'
import { engine, host } from './engine.js'
import { tool, style, guard, toast, author, ask, menu, view, active, units } from './state.js'
import { pagesOf, selectedText } from './actions.js'
import { Bar } from './page.jsx'
import { keyOf } from './keys.js'
import { boundsOf } from './hits.js'
import { Btn, Icon, Swatches, Slider, cx } from './ui.jsx'
import { useState } from 'preact/hooks'

export const STATUS = ['Accepted', 'Rejected', 'Completed', 'Cancelled']
export const pickedIds = d => { const p = d.picked.value; return p?.kind === 'annots' ? p.ids : p?.kind === 'annot' ? [p.id] : [] }
const pick = (d, page, ids) => { if (!/^(lasso|select)$/.test(tool.value)) tool.value = 'select'; d.picked.value = ids.length === 1 && tool.value === 'select' ? { kind: 'annot', page, id: ids[0] } : { kind: 'annots', page, ids } }
export const copyMarks = guard(async (d, cut) => {
  const p = d.picked.value, ids = pickedIds(d); if (!ids.length) return; await engine('copyAnnots', { doc: d.id, page: p.page, ids }); const l = (await engine('comments', { doc: d.id })).filter(a => a.page === p.page && ids.includes(a.id)); await host.call('copyMarks', l.map(a => a.contents).filter(Boolean).join('\n') || (ids.length > 1 ? `${ids.length} marks from ClassDF` : 'A mark from ClassDF'))
  if (cut) { d.picked.value = null; await d.do('deleteAnnot', { page: p.page, ids }) } else toast(ids.length > 1 ? `Copied ${ids.length} marks` : 'Copied')
})
export const paste = guard(async (d, at) => {
  const c = await host.call('paste'), page = at?.page ?? d.current.value
  if (c.marks && await engine('clipInfo', {})) return pick(d, page, await d.do('pasteAnnots', { page, at: at?.point, by: at ? 0 : 12 }))
  if (c.image) return (await import('./tools.jsx')).placeImage({ bytes: c.image, name: 'x.png' }, 'annot')
  if (c.text) { const p = d.pages.value[page], w = Math.min(p.w * 0.6, 320), q = at?.point ?? [(p.w - w) / 2, p.h * 0.3], size = style.value.fontSize, lines = c.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length * size * 0.5 / w)), 0); return pick(d, page, [await d.do('addAnnot', { page, annot: { type: 'FreeText', rect: [q[0], q[1], q[0] + w, q[1] + Math.min(p.h * 0.8, lines * size * 1.25 + 6)], contents: c.text.slice(0, 20000), font: { name: 'Helv', size, color: style.value.text }, background: null, author: author() } })]) }
})
export const duplicate = guard(async d => { const p = d.picked.value, ids = pickedIds(d); if (!ids.length) return; await engine('copyAnnots', { doc: d.id, page: p.page, ids }); pick(d, p.page, await d.do('pasteAnnots', { page: p.page, by: 14 })) })
export const removeMarks = guard(async d => { const p = d.picked.value, ids = pickedIds(d); d.picked.value = null; if (ids.length) await d.do('deleteAnnot', { page: p.page, ids }) })
const repeat = guard(async d => { const p = d.picked.value, ids = pickedIds(d), v = await ask({ kind: 'text', title: 'Repeat on which pages?', value: `1-${d.pages.value.length}`, ok: 'Repeat' }); if (!v) return; const pages = (await pagesOf(d, v)).filter(i => i !== p.page); await d.do('repeatAnnots', { from: p.page, ids, pages }); toast(`Added to ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`) })
const stack = front => guard(async d => { const p = d.picked.value; await d.do('restack', { page: p.page, ids: pickedIds(d), front }) })
export const setStatus = guard((d, a, s) => d.do('setStatus', { page: a.page, id: a.id, status: a.status === s ? null : s, author: author() }))
export const nudge = guard(async (d, dx, dy) => { const p = d.picked.value, ids = pickedIds(d); if (!ids.length) return; const g = `nudge${ids}`; await d.do('moveAnnot', { page: p.page, ids, from: [0, 0, 1, 1], to: [dx, dy, dx + 1, dy + 1], group: g }) })

export function marksMenu(d, { x, y, page, point, annot, marks }) {
  if (marks) { menu.value = { x, y, items: [['Copy', () => copyMarks(d), keyOf('copy')], ['Cut', () => copyMarks(d, true), keyOf('cut')], ['Duplicate', () => duplicate(d), keyOf('duplicate')], ['Repeat on other pages…', () => repeat(d)], null, ['Bring to front', () => stack(true)(d)], ['Send to back', () => stack(false)(d)], ...(annot && d.picked.value?.kind === 'annot' ? [null, ...STATUS.map(s => [s, () => setStatus(d, annot, s), '', annot.status === s])] : []), null, ['Delete', () => removeMarks(d), 'Del']] }; return }
  const at = { page, point }, add = t => () => { tool.value = t }
  menu.value = { x, y, items: [...(d.sel.value ? [['Copy text', guard(async () => { if (!d.info.value.perm.copy) throw new Error('This document does not allow copying text.'); await host.call('copyText', await selectedText(d)); toast('Copied') }), keyOf('copy')], null] : []), ['Paste here', () => paste(d, at), keyOf('paste')], null, ['Select', add('select'), keyOf('select'), tool.value === 'select'], ['Pen', add('ink'), keyOf('ink'), tool.value === 'ink'], ['Lasso', add('lasso'), keyOf('lasso'), tool.value === 'lasso'], null, ['Add a note here', guard(async () => { const id = await d.do('addAnnot', { page, annot: { type: 'Text', at: point, contents: '', color: style.value.highlight, author: author() } }); tool.value = 'select'; d.picked.value = { kind: 'annot', page, id, open: true } })], ['Organize pages', () => { view.value = 'pages' }, keyOf('organize')]] }
}

const ALIGN = [['left', 'Align left', (r, b) => [b[0] - r[0], 0]], ['centerH', 'Center', (r, b) => [(b[0] + b[2] - r[0] - r[2]) / 2, 0]], ['right', 'Align right', (r, b) => [b[2] - r[2], 0]], ['top', 'Align top', (r, b) => [0, b[1] - r[1]]], ['centerV', 'Middle', (r, b) => [0, (b[1] + b[3] - r[1] - r[3]) / 2]], ['bottom', 'Align bottom', (r, b) => [0, b[3] - r[3]]]]
export function ManyBar({ d, page, list, S, box, rect }) {
  const [more, setMore] = useState(''), ids = list.map(a => a.id), up = guard(props => d.do('updateAnnot', { page, ids: list.filter(a => a.type !== 'Stamp' || props.opacity || a.count !== undefined).map(a => a.id), props }))
  const arrange = guard(items => d.do('moveAnnots', { page, items })), shift = (a, dx, dy) => { const r = a.box ?? a.rect; return { id: a.id, from: r, to: [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy] } }
  const spread = k => { const l = [...list].sort((a, b) => a.rect[k] + a.rect[k + 2] - b.rect[k] - b.rect[k + 2]), size = l.reduce((s, a) => s + a.rect[k + 2] - a.rect[k], 0), gap = (rect[k + 2] - rect[k] - size) / (l.length - 1); let at = rect[k]; arrange(l.map(a => { const m = at - a.rect[k]; at += a.rect[k + 2] - a.rect[k] + gap; return shift(a, k ? 0 : m, k ? m : 0) })) }
  const colors = new Set(list.map(a => a.color)), ink = list.filter(a => a.width !== undefined && a.type !== 'FreeText'), opened = v => setMore(more === v ? '' : v)
  return <Bar r={rect} S={S} box={box} class={more ? 'tall' : ''}><div class="row"><span class="lbl">{list.length === 1 ? '1 mark' : `${list.length} marks`}</span>
    <Swatches value={colors.size === 1 ? [...colors][0] : null} onChange={c => up({ color: c, font: { color: c } })} list={['#111111', '#e03131', '#ffd83d', '#2f9e44', '#1c7ed6']} /><Btn icon="settings" tip="Appearance" on={more === 'look'} onClick={() => opened('look')} />{list.length > 1 && <Btn icon="alignL" tip="Align and distribute" on={more === 'align'} onClick={() => opened('align')} />}
    <Btn icon="dup" tip="Duplicate" keys={keyOf('duplicate')} onClick={() => duplicate(d)} /><Btn icon="trash" tip="Delete" keys="Del" onClick={() => removeMarks(d)} /><Btn icon="more" tip="More" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); marksMenu(d, { x: r.left, y: r.bottom + 6, page, marks: true }) }} /></div>
    {more === 'look' && <div class="col">{ink.length > 0 && <label class="fld"><span>Width</span><Slider label="Line width" min={0.5} max={24} step={0.5} value={ink[0].width} onDone={v => d.do('updateAnnot', { page, ids: ink.map(a => a.id), props: { width: v } })} unit=" pt" /></label>}<label class="fld"><span>Opacity</span><Slider label="Opacity" min={10} max={100} value={list[0].opacity * 100} onDone={v => up({ opacity: v / 100 })} unit="%" /></label></div>}
    {more === 'align' && <div class="col"><div class="row">{ALIGN.map(([k, l, f]) => <Btn key={k} icon={'al-' + k} tip={l} onClick={() => arrange(list.map(a => shift(a, ...f(a.box ?? a.rect, rect))))} />)}<i class="div" /><Btn icon="al-spreadH" tip="Space out across" disabled={list.length < 3} onClick={() => spread(0)} /><Btn icon="al-spreadV" tip="Space out down" disabled={list.length < 3} onClick={() => spread(1)} /></div></div>}
  </Bar>
}

/* ---------- ruler ---------- */
export const ruler = signal(null) // {x, y, a}: center in window pixels, angle in degrees
const HALF = 30, LONG = 330
// When a line starts beside the ruler, keep it on that edge.
export function ruleFor(e, root, scale, width) {
  const r = ruler.value; if (!r) return null; const v = root.closest('.viewer').getBoundingClientRect(), c = Math.cos(r.a * Math.PI / 180), s = Math.sin(r.a * Math.PI / 180), ox = v.left + r.x, oy = v.top + r.y, local = (x, y) => [(x - ox) * c + (y - oy) * s, -(x - ox) * s + (y - oy) * c]
  const q = local(e.clientX, e.clientY); if (Math.abs(q[0]) > LONG + 20 || Math.abs(Math.abs(q[1]) - HALF) > 26) return null
  const y = Math.sign(q[1]) * (HALF + width * scale / 2), pg = root.getBoundingClientRect(); return p => { const l = local(pg.left + p[0] * scale, pg.top + p[1] * scale), x = Math.max(-LONG, Math.min(LONG, l[0])); return [(ox + x * c - y * s - pg.left) / scale, (oy + x * s + y * c - pg.top) / scale] }
}
export function Ruler({ d }) {
  const r = ruler.value, ref = useRef(); if (!r || !d) return null
  const cm = (units() === 'in' ? 72 : 72 / 2.54) * d.scale(), n = Math.floor((LONG * 2 - 16) / cm * 2), turn = a => { a = ((a + 180) % 360 + 360) % 360 - 180; const k = Math.round(a / 15) * 15; return Math.abs(a - k) < 1.2 ? k : a }
  const down = e => { if (e.pointerType === 'pen' && e.button) return; e.stopPropagation(); e.preventDefault(); const el = ref.current, s = [e.clientX, e.clientY], at = ruler.value; el.setPointerCapture(e.pointerId); const spin = e.target.closest('.spin'), b = el.parentElement.getBoundingClientRect(); const mv = m => { ruler.value = spin ? { ...at, a: turn(Math.atan2(m.clientY - b.top - at.y, m.clientX - b.left - at.x) * 180 / Math.PI) } : { ...at, x: at.x + m.clientX - s[0], y: at.y + m.clientY - s[1] } }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', () => el.removeEventListener('pointermove', mv), { once: true }) }
  return <div class="ruler" ref={ref} role="group" aria-label="Ruler" style={{ left: r.x - LONG, top: r.y - HALF, width: LONG * 2, height: HALF * 2, transform: `rotate(${r.a}deg)` }} onPointerDown={down} onDblClick={() => { ruler.value = { ...r, a: 0 } }} onWheel={e => { e.stopPropagation(); ruler.value = { ...r, a: turn(r.a + Math.sign(e.deltaY) * (e.shiftKey ? 0.5 : 2.5)) } }}>
    <svg width={LONG * 2} height={HALF * 2}>{Array.from({ length: Math.max(0, n) + 1 }, (_, k) => { const x = 8 + k * cm / 2; return x < LONG * 2 - 8 && <path key={k} d={`M${x} 0v${k % 2 ? 6 : 11}M${x} ${HALF * 2}v${k % 2 ? -6 : -11}`} /> })}{Array.from({ length: Math.max(0, n >> 1) }, (_, k) => { const x = 8 + (k + 1) * cm; return cm > 16 && x < LONG * 2 - 70 && Math.abs(x - LONG) > 26 && <text key={'t' + k} x={x} y="21">{k + 1}</text> })}</svg><b>{Math.round(Math.abs(r.a > 90 ? r.a - 180 : r.a < -90 ? r.a + 180 : r.a) * 10) / 10}°</b><button type="button" class="spin" aria-label="Turn the ruler"><Icon name="rotR" size={15} /></button><button type="button" class="off" aria-label="Put the ruler away" onPointerDown={e => e.stopPropagation()} onClick={() => { ruler.value = null }}><Icon name="x" size={15} /></button></div>
}
export const toggleRuler = () => { const v = document.querySelector('.viewer')?.getBoundingClientRect(); ruler.value = ruler.value || !v ? null : { x: v.width / 2, y: v.height * 0.4, a: 0 } }
export { boundsOf, cx, active }
