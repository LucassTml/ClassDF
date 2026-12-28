// Small choosers used by the toolbar: menus with a picture for each choice, and the panel of ready-made shapes.
import { useEffect, useRef } from 'preact/hooks'
import { signal } from '@preact/signals'
import { menu, style, setStyle } from './state.js'
import { paths } from './icons.js'
import { Btn } from './ui.jsx'
import { SHAPES, iconOf } from '../ink/shapes.js'
import { LINES, dashFor, lineName } from '../ink/lines.js'
import { PENS, nib, outline, grain } from '../ink/stroke.js'
for (const s of SHAPES) paths['s:' + s.id] = iconOf(s)

export const isShape = t => /^(line|arrow|rect|ellipse|triangle|diamond|axes|polygon|polyline|curve|cloud)$/.test(t) || t.startsWith('s:')
// A button that opens a menu above itself. items: [value, title, picture?]
export const Choose = ({ label, value, items, onPick, picture, icon, class: c = '' }) => <Btn icon={icon} tip={label} class={c} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); menu.value = { x: r.left, y: r.top - 8, up: true, items: items.map(([v, l, p]) => [l, () => onPick(v), '', v === value, p]) } }}
  {...(picture ? { icon: undefined, dangerouslySetInnerHTML: { __html: picture }, 'data-tip': label } : {})} />

const svg = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`
export const linePicture = (v, w = 20) => svg(w, 20, `<path d="M2 10H${w - 2}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"${{ dash: ' stroke-dasharray="4 4"', dot: ' stroke-dasharray=".01 4"', dashdot: ' stroke-dasharray="5 4 .01 4"' }[v] || ''}/>`)
export const lineItems = () => LINES.map(([v, l]) => [v, l, linePicture(v, 34)])
// A little wave drawn with the pen itself, the pressure rising and falling as it goes.
export function penPicture(kind, w = 20) {
  let p = Array.from({ length: 41 }, (_, k) => { const t = k / 40, a = Math.cos(t * 7.5), s = Math.sin(t * 7.5); return [2.5 + t * (w - 5), 10 - s * 5, nib(kind, 1.9, { pressure: 0.12 + Math.sin(t * Math.PI) * 0.62, speed: 1.1 - Math.sin(t * Math.PI), dir: Math.atan2(-a * 37, w - 5) })] }); if (kind === 'pencil') p = p.map(grain)
  const n = v => v.toFixed(2); return svg(w, 20, `<path fill="currentColor"${kind === 'pencil' ? ' opacity=".7"' : ''} d="${outline(p).map(l => `M${l.move.map(n).join(' ')}` + l.segs.map(g => (g.length === 6 ? 'C' : 'L') + g.map(n).join(' ')).join('') + 'Z').join('')}"/>`)
}
export const penItems = () => PENS.map(([v, l]) => [v, l, penPicture(v, 34)])
export { dashFor, lineName }

export const picking = signal(false)
export function ShapePanel({ onPick }) {
  const ref = useRef(), open = picking.value
  useEffect(() => { if (!open) return; const off = e => { if (!ref.current?.contains(e.target) && !e.target.closest?.('[data-shapes]')) picking.value = false }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); picking.value = false } }; addEventListener('pointerdown', off, true); addEventListener('keydown', key, true); return () => { removeEventListener('pointerdown', off, true); removeEventListener('keydown', key, true) } }, [open])
  return open && <div class="shape-panel" role="group" aria-label="More shapes" ref={ref}>{[...new Set(SHAPES.map(s => s.group))].map(g => <section key={g}><h3>{g}</h3><div>{SHAPES.filter(s => s.group === g).map(s => <Btn key={s.id} icon={'s:' + s.id} size={24} tip={s.title} class={style.value.extra === 's:' + s.id ? 'last' : ''} onClick={() => { picking.value = false; setStyle({ extra: 's:' + s.id }); onPick('s:' + s.id) }} />)}</div></section>)}</div>
}
