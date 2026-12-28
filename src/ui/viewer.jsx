import { useRef, useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks'
import { active, tool, PT, settings, view, setSettings, isDark } from './state.js'
import { clamp } from './ui.jsx'
import { Page } from './page.jsx'
import { live } from './wet.js'
import { style, guard } from './state.js'
import { Icon } from './ui.jsx'
import { startPan } from './hits.js'
import { isShape } from './pickers.jsx'

const GAP = 18, PAD = 28, BOTTOM = 120
export const ZMIN = 0.1, ZMAX = 12
export function layoutOf(pages, mode, scale, vw) {
  const rows = []; const n = pages.length
  if (mode === 'single') for (let i = 0; i < n; i++) rows.push([i]); else { let i = 0; if (mode === 'cover' && n) rows.push([i++]); for (; i < n; i += 2) rows.push(i + 1 < n ? [i, i + 1] : [i]) }
  let W = vw; for (const r of rows) W = Math.max(W, r.reduce((s, i) => s + pages[i].w * scale, 0) + (r.length - 1) * 6 + PAD * 2)
  const box = []; let y = PAD
  for (const r of rows) { const h = Math.max(...r.map(i => pages[i].h * scale)), w = r.reduce((s, i) => s + pages[i].w * scale, 0) + (r.length - 1) * 6; let x = (W - w) / 2; if (mode === 'cover' && r[0] === 0) x = W / 2; for (const i of r) { box[i] = { x: Math.round(x), y: Math.round(y + (h - pages[i].h * scale) / 2), w: pages[i].w * scale, h: pages[i].h * scale }; x += box[i].w + 6 } y += h + GAP }
  return { box, W, H: y - GAP + BOTTOM }
}
export const viewport = { el: null }
export function fitZoom(d, fit = d.fit.value) {
  const el = viewport.el; if (!el || !fit) return d.zoom.value
  const two = d.layout.value !== 'single', p = d.pages.value, w = Math.max(...(p.length > 300 ? p.slice(0, 300) : p).map(x => x.w)) * (two ? 2 : 1), cur = p[d.current.value] ?? p[0]
  const zw = (el.clientWidth - PAD * 2 - (two ? 6 : 0)) / w / PT; if (fit === 'width') return clamp(Math.min(zw, 1.75), ZMIN, ZMAX)
  return clamp(Math.min((el.clientWidth - PAD * 2) / (cur.w * (two ? 2 : 1)) / PT, (el.clientHeight - 96) / cur.h / PT), ZMIN, ZMAX)
}
// Keep the point under (ax, ay) fixed while the scale changes.
export function setZoom(d, z, ax, ay) {
  z = clamp(z, ZMIN, ZMAX); const el = viewport.el; if (!el) return d.zoom.value = z
  ax ??= el.clientWidth / 2; ay ??= el.clientHeight / 2
  const L0 = layoutOf(d.pages.value, d.layout.value, d.zoom.value * PT, el.clientWidth), L1 = layoutOf(d.pages.value, d.layout.value, z * PT, el.clientWidth), X = el.scrollLeft + ax, Y = el.scrollTop + ay
  let k = 0, best = 1e9; L0.box.forEach((b, i) => { const dist = Math.max(0, b.y - Y, Y - b.y - b.h) + Math.max(0, b.x - X, X - b.x - b.w) * 0.01; if (dist < best) { best = dist; k = i } })
  const a = L0.box[k], b = L1.box[k]; viewport.pending = [b.x + (X - a.x) / a.w * b.w - ax, b.y + (Y - a.y) / a.h * b.h - ay]; d.zoom.value = z
}
let tween = 0
export function zoomTo(d, z, fit = null) {
  d.fit.value = fit; const from = d.zoom.value, t0 = performance.now(), id = ++tween; z = clamp(z, ZMIN, ZMAX)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setZoom(d, z)
  const f = t => { if (id !== tween) return; const k = clamp((t - t0) / 220, 0, 1), e = 1 - (1 - k) ** 3; setZoom(d, from * (z / from) ** e); if (k < 1) requestAnimationFrame(f) }; requestAnimationFrame(f)
}
export const fitTo = (d, how) => zoomTo(d, fitZoom(d, how), how)

export function Viewer({ d }) {
  const ref = useRef(), [vp, setVp] = useState({ top: d.scroll[1], left: 0, h: 900, w: 1000 }), last = useRef(0)
  const pages = d.pages.value, scale = d.zoom.value * PT, mode = d.layout.value, L = useMemo(() => layoutOf(pages, mode, scale, vp.w), [pages, mode, scale, vp.w])
  useLayoutEffect(() => {
    const el = viewport.el = ref.current; const read = () => ({ top: el.scrollTop, left: el.scrollLeft, h: el.clientHeight, w: el.clientWidth })
    const ro = new ResizeObserver(() => { if (d.fit.value) d.zoom.value = fitZoom(d); setVp(read()) }); ro.observe(el)
    if (d.fit.value) d.zoom.value = fitZoom(d); setVp(read()); requestAnimationFrame(() => el.scrollTo(...d.scroll))
    let raf = 0; const onScroll = () => { d.scroll = [el.scrollLeft, el.scrollTop]; raf ||= requestAnimationFrame(() => { raf = 0; setVp(read()) }) }
    const onWheel = e => { if (!e.ctrlKey) return; e.preventDefault(); d.fit.value = null; tween++; const r = el.getBoundingClientRect(); setZoom(d, d.zoom.value * Math.exp(-clamp(e.deltaY, -60, 60) * 0.0045), e.clientX - r.left, e.clientY - r.top) }
    el.addEventListener('scroll', onScroll, { passive: true }); el.addEventListener('wheel', onWheel, { passive: false })
    return () => { ro.disconnect(); el.removeEventListener('scroll', onScroll); el.removeEventListener('wheel', onWheel); cancelAnimationFrame(raf); if (viewport.el === el) viewport.el = null }
  }, [d])
  useLayoutEffect(() => { const p = viewport.pending; if (p) { viewport.pending = null; ref.current.scrollTo(p[0], p[1]) } })
  // Track the page in view.
  useEffect(() => { const mid = vp.top + vp.h * 0.4; let k = L.box.findIndex(b => b.y + b.h > mid); if (k < 0) k = L.box.length - 1; if (k >= 0 && Date.now() > last.current) d.current.value = k }, [vp.top, vp.h, L])
  const go = d.goto.value
  useEffect(() => {
    if (!go) return; const b = L.box[go.page]; if (!b) return; const el = ref.current, y = go.y == null ? b.y - 16 : b.y + go.y * scale - (go.center ? el.clientHeight * 0.35 : 24), far = Math.abs(y - el.scrollTop) > el.clientHeight * 3
    const x = go.x != null && L.W > el.clientWidth + 2 ? b.x + go.x * scale - el.clientWidth * 0.3 : (L.W - el.clientWidth) / 2
    last.current = Date.now() + 450; d.current.value = go.page; el.scrollTo({ top: y, left: Math.max(0, x), behavior: far || go.instant ? 'instant' : 'smooth' })
  }, [go])
  // Hand tool / middle-button panning.
  const pan = e => { if (!(tool.value === 'hand' && e.button === 0) && (e.button !== 1 || e.pointerType === 'pen')) return; e.preventDefault(); startPan(ref.current, e) }
  // Fingers scroll and pinch; while a pen is writing, a resting palm is ignored.
  useEffect(() => {
    const el = ref.current, on = new Map(); let mode = null, start = null, vel = [0, 0], raf = 0, lastT = 0, moved = 0, pen = 0
    const draws = () => style.value.touch === 'draw' && (/^(ink|marker|laser|eraser|lasso)$/.test(tool.value) || isShape(tool.value) && !/^(polygon|polyline|curve)$/.test(tool.value))
    const down = e => {
      if (e.pointerType === 'pen') { pen = Date.now(); return } if (e.pointerType !== 'touch') return; if (live?.type === 'pen' || Date.now() - pen < 350) { e.stopPropagation(); return }
      if (e.target.closest('.no-page, button, input, textarea, select') && !on.size) return
      on.set(e.pointerId, [e.clientX, e.clientY]); cancelAnimationFrame(raf); tween++
      if (on.size === 1 && draws()) return
      e.stopPropagation(); if (on.size === 2) { live?.cancel(); const [a, b] = [...on.values()]; mode = 'pinch'; start = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: d.zoom.value, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; d.fit.value = null } else if (on.size === 1) { mode = 'pan'; moved = 0; vel = [0, 0]; lastT = performance.now() }
    }
    const move = e => {
      if (e.pointerType === 'pen') { pen = Date.now(); return } const p = on.get(e.pointerId); if (!p || !mode) return; e.stopPropagation(); const q = [e.clientX, e.clientY], dx = q[0] - p[0], dy = q[1] - p[1]; on.set(e.pointerId, q); moved += Math.hypot(dx, dy)
      if (mode === 'pan') { if (moved < 6) return; el.scrollBy(-dx, -dy); const t = performance.now(), k = Math.max(1, t - lastT); vel = [vel[0] * 0.6 - dx / k * 0.4, vel[1] * 0.6 - dy / k * 0.4]; lastT = t }
      if (mode === 'pinch' && on.size >= 2) { const [a, b] = [...on.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r = el.getBoundingClientRect(); el.scrollBy(start.m[0] - m[0], start.m[1] - m[1]); start.m = m; setZoom(d, start.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / start.d, m[0] - r.left, m[1] - r.top) }
    }
    const up = e => {
      if (e.pointerType === 'pen') { pen = Date.now(); return } if (!on.delete(e.pointerId)) return; if (mode === 'pinch') { mode = on.size ? 'rest' : null; return } if (mode === 'rest') { if (!on.size) mode = null; return } if (mode !== 'pan') return; mode = null
      if (moved < 6 && e.type === 'pointerup') { const o = { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: e.clientX, clientY: e.clientY, detail: 1 }, t = document.elementFromPoint(e.clientX, e.clientY); t?.dispatchEvent(new PointerEvent('pointerdown', o)); t?.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); return } // a tap
      let last = performance.now(); if (last - lastT > 80) return; const glide = t => { const k = Math.min(40, t - last); last = t; el.scrollBy(vel[0] * k, vel[1] * k); vel = vel.map(v => v * Math.pow(0.996, k)); if (Math.hypot(...vel) > 0.03) raf = requestAnimationFrame(glide) }; raf = requestAnimationFrame(glide)
    }
    el.addEventListener('pointerdown', down, true); addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true)
    return () => { el.removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); cancelAnimationFrame(raf) }
  }, [d])
  const from = vp.top - vp.h * 0.4, noting = /^(ink|marker|eraser|lasso|space)$/.test(tool.value), end = L.box.at(-1), room = noting ? 90 : 0, to = vp.top + vp.h * 1.5
  return <div class="viewer" ref={ref} data-tool={tool.value} data-tint={settings.value.tint === 'custom' ? isDark(settings.value.tintColor) ? 'custom-dark' : 'custom' : settings.value.tint || 'none'} style={{ '--page': settings.value.tintColor || '#fff8e6' }} tabIndex={0} onPointerDown={pan} aria-label={d.name.value}>
    <div class="sheet-space" style={{ width: L.W, height: L.H + room }}>
      {L.box.map((b, i) => b.y + b.h > from && b.y < to ? <Page key={i} d={d} i={i} box={b} scale={scale} vp={vp} near={b.y + b.h > vp.top - 40 && b.y < vp.top + vp.h + 40} /> : null)}
      {noting && end && <button type="button" class="add-page" style={{ left: end.x + end.w / 2, top: end.y + end.h + 16 }} onClick={guard(async () => { const n = await d.do('addPage', { after: pages.length - 1 }); d.goto.value = { page: n, n: Math.random() } })}><Icon name="addpage" size={16} /><span>Add page</span></button>}
    </div>
  </div>
}
