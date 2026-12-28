// Pen strokes as lists of [x, y, width]. Shared by the drawing canvas and the PDF writer, so what you
// see while the pen is down is exactly what ends up in the file.

// How a pen's pressure (0–1) becomes a width. `feel` is 0 (even line) to 1 (very responsive).
export function widthFor(base, pressure, feel) {
  if (!(feel > 0)) return base
  const p = Math.max(0, Math.min(1, pressure)), k = Math.pow(p, 0.75) * 1.75 // about 1 at a normal writing force
  return base * Math.max(0.18, 1 + (k - 1) * feel)
}
// Pens without pressure (a mouse or finger) can still vary with speed, like a real nib.
export const speedPressure = v => Math.max(0.2, Math.min(0.75, 0.72 - v * 0.42))

/* Kinds of pen. All of them come down to a width at each point, so any stroke can be erased, moved and saved the same way. */
export const PENS = [['pen', 'Pressure pen', 'Follows how hard you press'], ['ball', 'Ballpoint', 'Always the same width'], ['fountain', 'Fountain pen', 'Thinner when you write fast, also with a mouse'], ['calligraphy', 'Calligraphy', 'Slanted nib: thick one way, thin the other'], ['brush', 'Brush', 'From a hairline to very wide'], ['pencil', 'Pencil', 'Grainy, a little see-through']]
// pressure: 0–1, or null for a mouse or finger. speed: screen pixels per millisecond. dir: heading in radians.
export function nib(kind, base, { pressure = null, feel = 0.7, speed = 0, dir = null } = {}) {
  if (kind === 'ball') return base
  if (kind === 'fountain') { const v = speedPressure(speed); return widthFor(base, pressure === null ? v : pressure * 0.55 + v * 0.45, Math.max(0.55, feel)) }
  if (kind === 'calligraphy') return base * 1.7 * (0.2 + 0.8 * Math.abs(Math.sin((dir ?? 0) + Math.PI / 4))) * (pressure === null ? 1 : widthFor(1, pressure, feel * 0.35))
  if (kind === 'brush') { const p = pressure ?? speedPressure(speed); return base * Math.max(0.15, 3.4 * Math.pow(p, 1.4)) }
  return pressure === null ? base : widthFor(base, pressure, kind === 'pencil' ? feel * 0.6 : feel)
}
// Pencil grain: depends only on the place on the page, so redrawing a stroke never changes it.
export const grain = p => { const s = Math.sin(Math.round(p[0] * 2) * 12.9898 + Math.round(p[1] * 2) * 78.233) * 43758.5453; return [p[0], p[1], p[2] * (0.62 + 0.6 * (s - Math.floor(s)))] }

/* Turns raw pointer samples into a smooth line as they arrive.
   `add` returns the new, final pieces; `tip` is the short provisional end that will be redrawn. */
export class Smoother {
  // steady: 0–1, how strongly to pull out hand tremor. step: spacing of output points in page units.
  constructor({ steady = 0.3, step = 0.7, min = 0.2 } = {}) { this.k = 1 - Math.min(0.92, steady * 0.9); this.step = step; this.min = min; this.raw = []; this.out = [] }
  add(x, y, w) {
    const l = this.raw.at(-1)
    if (!l) { this.raw.push([x, y, w]); this.out.push([x, y, w]); return [] }
    const p = [l[0] + (x - l[0]) * this.k, l[1] + (y - l[1]) * this.k, l[2] + (w - l[2]) * Math.min(this.k, 0.45)]
    this.end = [x, y, p[2]]
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) < this.min) return []
    this.raw.push(p); const n = this.raw.length; if (n < 3) return []
    return this.curve(this.out.at(-1), this.raw[n - 2], mid(this.raw[n - 2], p))
  }
  curve(a, c, b) { // quadratic from a to b, bending at c
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]), n = Math.max(1, Math.min(24, Math.ceil(len / this.step))), made = [a]
    for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t, q = [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1], a[2] + (b[2] - a[2]) * t]; made.push(q); this.out.push(q) }
    return made
  }
  tip() { const a = this.out.at(-1), l = this.raw.at(-1); return !this.end || !a ? [] : [a, l, this.end] }
  finish() { if (this.end) { const l = this.raw.at(-1), a = this.out.at(-1); this.curve(a, l, mid(l, this.end)); this.out.push(this.end) } return this.out }
}
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]

// Drop points that do not change the shape or thickness noticeably.
export function simplify(pts, tol = 0.06) {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1
  const todo = [[0, pts.length - 1]]
  while (todo.length) {
    const [a, b] = todo.pop(), A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy; let far = tol, at = -1
    for (let k = a + 1; k < b; k++) { const P = pts[k], t = L ? Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L)) : 0, d = Math.max(Math.hypot(P[0] - A[0] - dx * t, P[1] - A[1] - dy * t), Math.abs((P[2] ?? 1) - (A[2] ?? 1) - ((B[2] ?? 1) - (A[2] ?? 1)) * t) * 0.6); if (d > far) { far = d; at = k } }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]) }
  }
  return pts.filter((_, k) => keep[k])
}

export const evenWidth = pts => { let a = Infinity, b = 0; for (const p of pts) { if (p[2] < a) a = p[2]; if (p[2] > b) b = p[2] } return b - a < 0.05 }

/* Outline of a stroke whose width varies: closed loops to fill with the non-zero rule.
   Each loop is {move, segs} where a segment is [x,y] or a cubic [x1,y1,x2,y2,x,y]. All loops turn the same way. */
export function outline(pts) {
  if (pts.length === 1) return [circle(pts[0][0], pts[0][1], pts[0][2] / 2)]
  const loops = []; let run = [pts[0]]
  const flush = () => { if (run.length > 1) loops.push(ribbon(run)); }
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k], a = run.at(-1); if (Math.hypot(p[0] - a[0], p[1] - a[1]) < 0.01) continue
    if (run.length > 1) { const z = run.at(-2), c = (a[0] - z[0]) * (p[0] - a[0]) + (a[1] - z[1]) * (p[1] - a[1]), l = Math.hypot(a[0] - z[0], a[1] - z[1]) * Math.hypot(p[0] - a[0], p[1] - a[1]); if (c < l * 0.35) { flush(); run = [a] } } // sharp turn: start a new ribbon, its round cap makes the joint
    run.push(p)
  }
  if (run.length === 1 && !loops.length) return [circle(run[0][0], run[0][1], run[0][2] / 2)]
  flush(); return loops
}
const K = 0.5522847498
function circle(x, y, r) { const k = r * K; return { move: [x + r, y], segs: [[x + r, y + k, x + k, y + r, x, y + r], [x - k, y + r, x - r, y + k, x - r, y], [x - r, y - k, x - k, y - r, x, y - r], [x + k, y - r, x + r, y - k, x + r, y]] } }
function ribbon(p) {
  const n = p.length, L = [], R = []
  for (let k = 0; k < n; k++) {
    const a = p[Math.max(0, k - 1)], b = p[Math.min(n - 1, k + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, r = p[k][2] / 2, nx = -dy / l * r, ny = dx / l * r
    L.push([p[k][0] - nx, p[k][1] - ny]); R.push([p[k][0] + nx, p[k][1] + ny])
  }
  // Round caps as two quarter arcs each, from the left side over the end to the right side.
  const cap = (c, from, dx, dy) => { const r = c[2] / 2, nx = from[0] - c[0], ny = from[1] - c[1], ex = dx * r, ey = dy * r; return [[c[0] + nx + ex * K, c[1] + ny + ey * K, c[0] + ex + nx * K, c[1] + ey + ny * K, c[0] + ex, c[1] + ey], [c[0] + ex - nx * K, c[1] + ey - ny * K, c[0] - nx + ex * K, c[1] - ny + ey * K, c[0] - nx, c[1] - ny]] }
  const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
  return { move: L[0], segs: [...L.slice(1), ...cap(p[n - 1], L[n - 1], ...dir(p[n - 2], p[n - 1])), ...R.slice(0, -1).reverse(), ...cap(p[0], R[0], ...dir(p[1], p[0]))] }
}

// Distance from a point to a stroke's edge (0 or less when inside it).
export function strokeDistance(pts, x, y) {
  let best = Infinity
  for (let k = 0; k < Math.max(1, pts.length - 1); k++) { const a = pts[k], b = pts[k + 1] ?? a, dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0, d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) - ((a[2] ?? 1) + ((b[2] ?? 1) - (a[2] ?? 1)) * t) / 2; if (d < best) best = d }
  return best
}

// Cut everything within `radius` of the eraser's path out of a stroke. Returns null when it was not touched.
export function eraseStroke(pts, path, radius) {
  const near = (x, y) => { for (let k = 0; k < Math.max(1, path.length - 1); k++) { const a = path[k], b = path[k + 1] ?? a, dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0; if (Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < radius) return true } return false }
  return cutStroke(pts, near, Math.max(0.6, radius / 4))
}
// Remove the points where `gone` is true, giving the pieces that are left.
export function cutStroke(pts, gone, step = 1) {
  const dense = [pts[0]]; for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], n = Math.min(400, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 1; j <= n; j++) dense.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n, (a[2] ?? 1) + ((b[2] ?? 1) - (a[2] ?? 1)) * j / n]) }
  const out = []; let cur = [], cut = false
  for (const p of dense) { if (gone(p[0], p[1])) { cut = true; if (cur.length > 1) out.push(cur); cur = [] } else cur.push(p) }
  if (!cut) return null; if (cur.length > 1) out.push(cur)
  return out.map(s => simplify(s))
}
