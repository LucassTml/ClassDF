import { useRef, useState, useLayoutEffect, useEffect } from 'preact/hooks'
import { paths } from './icons.js'
Object.assign(paths, { numberMark: '<circle cx="12" cy="12" r="9"/><path d="m10.2 9.6 2.3-1.6v8"/>', axes: '<path d="M5 3v16h16M2.5 6 5 3l2.5 3M18 16.5l3 2.5-3 2.5"/>', double: '<path d="M4 12h16M7.5 8 3.5 12l4 4M16.5 8l4 4-4 4"/>', redact: '<path d="M4 5.5h16M4 18.5h9"/><rect x="4" y="9.5" width="16" height="5" rx="1" fill="currentColor"/>', fText: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><path d="M7 10v4"/>' })
export const Icon = ({ name, size = 18 }) => <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: paths[name] || paths.file }} />
export const Btn = ({ icon, label, tip, on, onClick, size, class: c = '', kind = '', disabled, keys, ...p }) =>
  <button type="button" class={`btn ${kind} ${on ? 'on' : ''} ${label ? '' : 'sq'} ${c}`} aria-label={tip || label} aria-pressed={on === undefined ? undefined : !!on} data-tip={!label || keys ? (tip || label) + (keys ? `  ${keys}` : '') : undefined} disabled={disabled} onClick={onClick} {...p}>{icon && <Icon name={icon} size={size} />}{label && <span>{label}</span>}</button>
export const SWATCHES = ['#111111', '#e03131', '#e8590c', '#ffd83d', '#2f9e44', '#1c7ed6', '#1c5fd9', '#9c36b5', '#ffffff']
export function Swatches({ value, onChange, none, list = SWATCHES }) {
  const custom = value && !list.includes(value)
  return <div class="swatches" role="group" aria-label="Color">
    {none && <button type="button" class={`sw none ${value ? '' : 'on'}`} aria-label="No color" onClick={() => onChange(null)} />}
    {list.map(c => <button type="button" key={c} class={`sw ${value === c ? 'on' : ''}`} style={{ '--c': c }} aria-label={c} onClick={() => onChange(c)} />)}
    <label class={`sw pick ${custom ? 'on' : ''}`} style={custom ? { '--c': value } : {}} aria-label="Custom color"><input type="color" value={value || '#000000'} onChange={e => onChange(e.currentTarget.value)} /></label>
  </div>
}
export const Seg = ({ value, options, onChange, label }) => {
  const ref = useRef(), i = Math.max(0, options.findIndex(o => (o.value ?? o) === value))
  return <div class="seg" role="radiogroup" aria-label={label} ref={ref} style={{ '--n': options.length, '--i': i }}>{options.map(o => { const v = o.value ?? o; return <button type="button" key={String(v)} role="radio" aria-checked={v === value} aria-label={o.tip} data-tip={o.tip} onClick={() => onChange(v)}>{o.icon ? <Icon name={o.icon} size={16} /> : o.label ?? v}</button> })}</div>
}
export const Slider = ({ value, min, max, step = 1, onChange, onDone, label, unit = '' }) => { const [v, set] = useState(value); useEffect(() => set(value), [value]); return <label class="slider"><input type="range" aria-label={label} min={min} max={max} step={step} value={v} style={{ '--p': `${(v - min) / (max - min) * 100}%` }} onInput={e => { set(+e.currentTarget.value); onChange?.(+e.currentTarget.value) }} onChange={e => onDone?.(+e.currentTarget.value)} /><output>{Math.round(v * 100) / 100}{unit}</output></label> }
export const Toggle = ({ value, onChange, label, hint }) => <label class="toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={!!value} onChange={e => onChange(e.currentTarget.checked)} /><i /></label>

// Stays mounted long enough to animate out.
export function Presence({ show, children, ms = 200 }) {
  const [live, set] = useState(!!show), last = useRef(children); if (show) last.current = children
  useEffect(() => { if (show) return set(true); const t = setTimeout(() => set(false), ms); return () => clearTimeout(t) }, [!!show])
  return show || live ? <div class={`presence ${show ? 'in' : 'out'}`}>{show ? children : last.current}</div> : null
}
// Slide children to their new places after a reorder.
export function useFlip(ref, deps, sel = '[data-flip]') {
  const old = useRef(new Map())
  useLayoutEffect(() => {
    const now = new Map(); if (!ref.current) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const el of ref.current.querySelectorAll(sel)) { const k = el.dataset.flip, r = { x: el.offsetLeft, y: el.offsetTop }, o = old.current.get(k); now.set(k, r); if (o && !still && (o.x !== r.x || o.y !== r.y)) el.animate([{ transform: `translate(${o.x - r.x}px,${o.y - r.y}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.9,.25,1)' }) }
    old.current = now
  }, deps)
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const cx = (...a) => a.filter(Boolean).join(' ')
// Keep typing inside a control, but let app-wide shortcuts such as Ctrl+S and F5 through.
export const isText = e => !!e && (e.isContentEditable || /TEXTAREA|SELECT/.test(e.tagName) || (e.tagName === 'INPUT' && !/^(range|checkbox|radio|color|button)$/.test(e.type)))
export const own = e => { if (isText(e.target) && !(e.ctrlKey && !/^[acvxyz]$/i.test(e.key)) && !/^F\d+$/.test(e.key)) e.stopPropagation() }
