// Scribbling back and forth over marks rubs them out. This decides what counts as such a scribble, and what it covers.
import { resample } from './recognize.js'
const H = Math.hypot

const angleAt = (a, b, c) => { const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]]; return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (H(...u) * H(...v) || 1)))) * 180 / Math.PI }
// Dense back-and-forth or coiling. Being laid over existing marks is checked separately, so writing on empty paper is safe.
export function isScribble(pts) {
  if (pts.length < 8) return false
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), size = H(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); if (size < 7) return false
  const p = resample(pts, 200); let L = 0; for (let k = 1; k < p.length; k++) L += H(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1])
  if (L < size * 2) return false; if (L > size * 6) return true
  const w = 5; let turns = 0, last = -w; for (let k = w; k < p.length - w; k++) if (k - last >= w && angleAt(p[k - w], p[k], p[k + w]) < 75) { let b = k, a = 999; for (let j = k; j < Math.min(k + w, p.length - w); j++) { const q = angleAt(p[j - w], p[j], p[j + w]); if (q < a) { a = q; b = j } } turns++; last = k = b + 1 }
  return turns >= (L > size * 2.9 ? 4 : 6)
}

export function hull(pts, grow = 1.5) {
  const s = pts.map(p => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = l => { const o = []; for (const p of l) { while (o.length > 1 && turn(o.at(-2), o.at(-1), p) <= 0) o.pop(); o.push(p) } o.pop(); return o }, h = [...half(s), ...half(s.reverse())]
  const c = [0, 1].map(k => h.reduce((t, p) => t + p[k], 0) / h.length); return h.map(p => { const d = [p[0] - c[0], p[1] - c[1]], l = H(...d) || 1; return [p[0] + d[0] / l * grow, p[1] + d[1] / l * grow] })
}
export const areaOf = p => Math.abs(p.reduce((s, a, k) => { const b = p[(k + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1] }, 0)) / 2
export const within = (q, x, y) => { let on = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) on = !on; return on }
const crosses = (a, b, c, d) => { const t = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return t(a, b, c) > 0 !== t(a, b, d) > 0 && t(c, d, a) > 0 !== t(c, d, b) > 0 }

// How much of a mark lies under the scribble, and how often the two cross.
export function cover(strokes, path, area) {
  let all = 0, under = 0, hits = 0
  for (const s of strokes) {
    if (s.length === 1 || H(s[0][0] - s.at(-1)[0], s[0][1] - s.at(-1)[1]) < 0.5 && s.length < 3) { all += 1; if (within(area, s[0][0], s[0][1])) under += 1; continue }
    for (let k = 1; k < s.length; k++) {
      const a = s[k - 1], b = s[k], l = H(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 2)); all += l
      for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; if (within(area, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) under += l / n }
      for (let j = 1; j < path.length; j++) if (crosses(a, b, path[j - 1], path[j])) hits++
    }
  }
  return { share: all ? under / all : 0, under, hits }
}
