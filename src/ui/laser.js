// The red light: strokes for pointing at things. They glow, fade by themselves and are never part of the document.
import { effect } from '@preact/signals'
import { style, tool, active } from './state.js'
const NS = 'http://www.w3.org/2000/svg', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
let shown = [] // finished strokes still on screen, oldest first

function fade(s, ms = 450) {
  clearTimeout(s.timer); shown = shown.filter(x => x !== s); const svg = s.el.parentNode, end = () => { s.el.remove(); if (svg && !svg.childNodes.length) svg.remove() }
  if (!s.el.isConnected || still()) return end(); s.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' }).onfinish = end
}
export const clearLaser = () => [...shown].forEach(s => fade(s, 160))
effect(() => { void tool.value; void active.value; clearLaser() })

/* point(event) gives a place inside root, which is w by h in the same units, so strokes follow the page when it is zoomed.
   px: how many screen pixels one of those units is. */
export function shine(e, { root, point, w, h, px = 1 }) {
  const o = style.value.laser; let svg = root.querySelector(':scope > .laser'); if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'laser'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); root.append(svg) }
  const g = document.createElementNS(NS, 'g'), lines = [[3.4, o.color, 0.16], [2, o.color, 0.32], [1, o.color, 1], [0.38, '#ffffff', 0.85]].map(([k, c, a]) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('stroke', c); p.setAttribute('stroke-opacity', a); p.setAttribute('stroke-width', o.width * k / px); g.append(p); return p }); svg.append(g)
  let last = point(e), mid = last, d = `M${last[0]} ${last[1]}`; const draw = () => { const t = `${d}L${last[0] + 0.01} ${last[1]}`; for (const p of lines) p.setAttribute('d', t) }; draw()
  const move = m => { if (m.pointerId !== e.pointerId) return; for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) { const q = point(c); if (Math.hypot(q[0] - last[0], q[1] - last[1]) * px < 1.5) continue; mid = [(last[0] + q[0]) / 2, (last[1] + q[1]) / 2]; d += `Q${last[0]} ${last[1]} ${mid[0]} ${mid[1]}`; last = q } draw() }
  const up = m => {
    if (m.pointerId !== e.pointerId) return; root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up)
    const s = { el: g }, now = style.value.laser; shown.push(s); if (now.by === 'strokes') while (shown.length > now.keep) fade(shown[0]); else s.timer = setTimeout(() => fade(s), now.secs * 1000)
  }
  try { root.setPointerCapture(e.pointerId) } catch { } root.addEventListener('pointermove', move); root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up)
}
export const laserCursor = c => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="${c}" fill-opacity=".16"/><circle cx="12" cy="12" r="7" fill="${c}" fill-opacity=".34"/><circle cx="12" cy="12" r="4" fill="${c}"/><circle cx="12" cy="12" r="1.6" fill="#fff"/></svg>`)}") 12 12, crosshair`
