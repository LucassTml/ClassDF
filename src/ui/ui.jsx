import { useRef, useState, useLayoutEffect, useEffect } from 'preact/hooks'
import { paths } from './icons.js'
Object.assign(paths, { sigma: '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>', plot: '<path d="M4 3v17h17M7 16c3-14 6 4 13-10"/>', equation: '<path d="M3 13h2.5L9 20l4-15h8M14.5 11l5 6M19.5 11l-5 6"/>', stats: '<path d="M4 20V11M10 20V4M16 20v-7M21 20H3"/>', protractor: '<path d="M2 17a10 10 0 0 1 20 0zM12 17v-3M12 7v2M5.6 10l1.4 1.2M18.4 10 17 11.2"/>', setsquare: '<path d="M4 3v17h17zM8 12.5V16h3.6zM4 8h2M4 12h1.5"/>', compass: '<circle cx="12" cy="5" r="2"/><path d="m11.2 6.8-5 13M12.8 6.8l5 13M8.2 14.5a9 9 0 0 0 7.6 0M12 3V1.5"/>', cover: '<rect x="3" y="7" width="18" height="10" rx="2" fill="currentColor"/><path d="M8 3.5h8M8 20.5h8"/>', coverAll: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', beside: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M6 8h3M6 12h3M15 8h3M15 12h3"/>', ocrArea: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M8 9h8M12 9v7"/>', ai: '<path d="M11 3.5 12.8 9a3 3 0 0 0 2 2l5.4 1.8-5.4 1.8a3 3 0 0 0-2 2L11 22l-1.8-5.4a3 3 0 0 0-2-2L1.8 12.8 7.2 11a3 3 0 0 0 2-2zM19 2v4M21 4h-4"/>', write: '<path d="M14.5 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5zM14 3v6h6M8 13h8M8 17h5"/>', md: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 15V9l3 3 3-3v6M17 9v6M14.8 12.8 17 15l2.2-2.2"/>', unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/>', calc: '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M8 6h8M16 14v4M16 10h.01M12 10h.01M8 10h.01M12 14h.01M8 14h.01M12 18h.01M8 18h.01"/>', laser: '<path d="m13 8 .95-.95M13.95 16.95 13 16M22 12h-9M4 12H2M4.05 16.95 5 16M5 8l-.95-.95M9 12h.01M9 19v-2M9 7V5"/>', back: '<path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zM12 9l6 6M18 9l-6 6"/>', scribble: '<path d="M3 15.5 7 6l1.5 10L13 5.5l1.5 10.5L19 6l1.5 8"/><path d="M4 20h16"/>', numberMark: '<circle cx="12" cy="12" r="9"/><path d="m10.2 9.6 2.3-1.6v8"/>', axes: '<path d="M5 3v16h16M2.5 6 5 3l2.5 3M18 16.5l3 2.5-3 2.5"/>', double: '<path d="M4 12h16M7.5 8 3.5 12l4 4M16.5 8l4 4-4 4"/>', redact: '<path d="M4 5.5h16M4 18.5h9"/><rect x="4" y="9.5" width="16" height="5" rx="1" fill="currentColor"/>', fText: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><path d="M7 10v4"/>' })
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
export const Slider = ({ value, min, max, step = 1, onChange, onDone, label, unit = '', say }) => { const [v, set] = useState(value); useEffect(() => set(value), [value]); return <label class="slider"><input type="range" aria-label={label} min={min} max={max} step={step} value={v} style={{ '--p': `${(v - min) / (max - min) * 100}%` }} onInput={e => { set(+e.currentTarget.value); onChange?.(+e.currentTarget.value) }} onChange={e => onDone?.(+e.currentTarget.value)} /><output>{say ? say(v) : Math.round(v * 100) / 100 + unit}</output></label> }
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
