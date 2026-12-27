// What lies under the pointer, and what lies inside a lasso. All in page units.
import { clamp } from './ui.jsx'
export const inside = (r, p, m = 0) => p[0] >= r[0] - m && p[0] <= r[2] + m && p[1] >= r[1] - m && p[1] <= r[3] + m
// Drag the page itself.
export function startPan(el, e) { const s = [el.scrollLeft, el.scrollTop, e.clientX, e.clientY]; el.classList.add('panning'); const mv = m => el.scrollTo(s[0] - m.clientX + s[2], s[1] - m.clientY + s[3]), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); el.classList.remove('panning') }; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up) }
export const seg = (p, a, b) => { const L = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = L ? clamp(((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L, 0, 1) : 0; return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1])) }
export const inPoly = (q, p) => { let on = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > p[1]) !== (q[j][1] > p[1]) && p[0] < (q[j][0] - q[i][0]) * (p[1] - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) on = !on; return on }
const inkNear = (s, p, tol) => { if (s.length === 3) return Math.hypot(p[0] - s[0], p[1] - s[1]) < tol + s[2] / 2; for (let k = 0; k + 5 < s.length; k += 3) if (seg(p, [s[k], s[k + 1]], [s[k + 3], s[k + 4]]) < tol + s[k + 2] / 2) return true; return false }
export function annotAt(list, p, tol) {
  for (let k = list.length - 1; k >= 0; k--) {
    const a = list[k]; if ((a.replyTo && !a.group) || a.type === 'Popup') continue; const got = a.group ? list.find(x => x.id === a.replyTo) || a : a
    if (a.quads?.length) { if (a.quads.some(q => inside(q, p, 1))) return got; continue }
    if (!inside(a.rect, p, tol)) continue
    if (a.line) { if (seg(p, a.line[0], a.line[1]) < tol + (a.width || 1)) return got; continue }
    if (a.ink) { if (a.ink.some(s => inkNear(s, p, tol))) return got; continue }
    if (a.points && !a.fill) { const q = a.type === 'Polygon' ? [...a.points, a.points[0]] : a.points; if (q.some((v, n) => n && seg(p, q[n - 1], v) < tol + (a.width || 1))) return got; continue }
    if (a.callout) { if (inside(a.box, p, 2) || a.callout.some((v, n) => n && seg(p, a.callout[n - 1], v) < tol)) return got; continue }
    if (/Square|Circle/.test(a.type) && !a.fill) { const m = tol + (a.width || 1), r = a.rect; if (inside([r[0] + m, r[1] + m, r[2] - m, r[3] - m], p)) continue }
    return got
  }
  return null
}
// Marks mostly inside a loop, the way a lasso is expected to work.
export function annotsIn(list, loop) {
  const xs = loop.map(p => p[0]), ys = loop.map(p => p[1]), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  return list.filter(a => {
    if (a.replyTo || a.type === 'Redact' || a.rect[0] > b[2] || a.rect[2] < b[0] || a.rect[1] > b[3] || a.rect[3] < b[1]) return false; let q = []
    if (a.ink) { let n = 0; for (const s of a.ink) n += s.length / 3; const by = Math.max(1, Math.floor(n / 60)); for (const s of a.ink) for (let k = 0; k < s.length; k += 3 * by) q.push([s[k], s[k + 1]]) }
    else if (a.line) q = [0.1, 0.3, 0.5, 0.7, 0.9].map(t => [a.line[0][0] + (a.line[1][0] - a.line[0][0]) * t, a.line[0][1] + (a.line[1][1] - a.line[0][1]) * t]); else { const r = a.box ?? a.rect; for (const x of [0.15, 0.5, 0.85]) for (const y of [0.15, 0.5, 0.85]) q.push([r[0] + (r[2] - r[0]) * x, r[1] + (r[3] - r[1]) * y]) }
    return q.filter(p => inPoly(loop, p)).length >= q.length * 0.6
  }).map(a => a.id)
}
export const boundsOf = l => l.reduce((b, a) => { const r = a.box && !a.callout ? a.box : a.rect; return b ? [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])] : [...r] }, null)
