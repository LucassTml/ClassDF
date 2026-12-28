// Turns a roughly drawn stroke into the shape it was meant to be, or returns null when it looks like handwriting.
const H = Math.hypot, D2R = Math.PI / 180
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dist = (a, b) => H(a[0] - b[0], a[1] - b[1]), avg = l => l.reduce((s, v) => s + v, 0) / l.length
const center = p => [avg(p.map(q => q[0])), avg(p.map(q => q[1]))]
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return H(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) }
const spread = l => { const m = avg(l); return Math.sqrt(avg(l.map(v => (v - m) ** 2))) / (m || 1) }
const wrap = (a, m) => { a %= m; if (a > m / 2) a -= m; if (a <= -m / 2) a += m; return a } // signed distance to the nearest multiple of m

export function resample(p, n) {
  const at = [0]; for (let k = 1; k < p.length; k++) at.push(at[k - 1] + dist(p[k], p[k - 1])); const L = at.at(-1), out = []; let j = 1
  for (let k = 0; k < n; k++) { const s = L * k / (n - 1); while (j < p.length - 1 && at[j] < s) j++; const a = at[j - 1], t = at[j] > a ? (s - a) / (at[j] - a) : 0, u = p[j - 1], v = p[j] ?? u; out.push([u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]) }
  return out
}
function corners(p, eps) { // indices kept by Douglas–Peucker
  const keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]]
  while (todo.length) { const [a, b] = todo.pop(); let far = eps, at = -1; for (let k = a + 1; k < b; k++) { const d = segDist(p[k], p[a], p[b]); if (d > far) { far = d; at = k } } if (at > 0) { keep.add(at); todo.push([a, at], [at, b]) } }
  return [...keep].sort((a, b) => a - b)
}
const angleAt = (a, b, c) => { const u = sub(a, b), v = sub(c, b); return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (H(...u) * H(...v) || 1)))) / D2R }
function fitLine(p) { const c = center(p); let xx = 0, xy = 0, yy = 0; for (const q of p) { const x = q[0] - c[0], y = q[1] - c[1]; xx += x * x; xy += x * y; yy += y * y } const t = 0.5 * Math.atan2(2 * xy, xx - yy); return { c, d: [Math.cos(t), Math.sin(t)] } }
function cross(a, b) { const k = a.d[0] * b.d[1] - a.d[1] * b.d[0]; if (Math.abs(k) < 0.2) return null; const t = ((b.c[0] - a.c[0]) * b.d[1] - (b.c[1] - a.c[1]) * b.d[0]) / k; return [a.c[0] + a.d[0] * t, a.c[1] + a.d[1] * t] }

// Straight-ish lines settle on horizontal, vertical or 45° when they are close to it.
export function snapLine(a, b, { flat = 5, diag = 3.5 } = {}) {
  const t = Math.atan2(b[1] - a[1], b[0] - a[0]) / D2R, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = dist(a, b) / 2, q = wrap(t, 90), e = wrap(t, 45)
  const to = Math.abs(q) < flat ? t - q : Math.abs(e) < diag ? t - e : t; if (to === t) return [a, b]
  const d = [Math.cos(to * D2R) * L, Math.sin(to * D2R) * L]; return [[m[0] - d[0], m[1] - d[1]], [m[0] + d[0], m[1] + d[1]]]
}

// How much to straighten. Each mode includes the ones before it.
export const MODES = [['lines', 'Lines only'], ['basic', 'Basic figures: circles, rectangles, triangles'], ['quads', 'Basic figures and all quadrilaterals'], ['all', 'Everything, with polygons and arrows']]
const levelOf = s => s.kind === 'line' ? 0 : /^(rect|ellipse|curve)$/.test(s.kind) || s.kind === 'polygon' && (s.points.length === 3 || s.right) ? 1 : s.kind === 'polygon' && s.points.length === 4 ? 2 : 3
/* pts: [[x,y],…]. hold: the pen was held still at the end, a clear request to straighten, so be more generous. */
export function recognize(pts, { mode = 'all', ...o } = {}) { const at = MODES.findIndex(m => m[0] === mode), top = at < 0 ? 3 : at, s = anyShape(pts, { ...o, top }); return s && levelOf(s) <= top ? s : null }
function anyShape(pts, { hold = false, min = 0, top = 3 } = {}) {
  if (pts.length < 2) return null
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), size = H(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  if (size < min || size < 2) return null
  const p = resample(pts, 128), first = p[0], last = p.at(-1); let L = 0; for (let k = 1; k < p.length; k++) L += dist(p[k], p[k - 1])
  const chord = dist(first, last), loop = top > 0 && L > size * 1.7 ? oneTurn(p, hold) : null

  // A line
  if (chord > L * (hold ? 0.84 : 0.9)) { const dev = Math.max(...p.map(q => segDist(q, first, last))); if (dev < chord * (hold ? 0.1 : 0.055)) { const f = fitLine(p), at = q => { const t = (q[0] - f.c[0]) * f.d[0] + (q[1] - f.c[1]) * f.d[1]; return [f.c[0] + f.d[0] * t, f.c[1] + f.d[1] * t] }, [a, b] = snapLine(at(first), at(last)); return { kind: 'line', points: [a, b] } } }
  // An arrow drawn without lifting the pen
  const arrow = asArrow(p, size); if (arrow) return arrow
  if (chord < size * (hold ? 0.34 : 0.26) && L > size * 1.75) { const c = asClosed(p, size, L, hold, top); if (c || c === false) return c || null }
  if (loop) { const c = asCircle(loop, hold); if (c) return c } // drawn past its start, or not quite closed
  if (hold) { // open corners: L shapes, zigzags, steps
    const ix = corners(p, size * 0.05); if (ix.length >= 3 && ix.length <= 9 && bend(p, ix) < 0.075) return { kind: 'polyline', points: level(ix.map(k => p[k])) }
  }
  return null
}
const bend = (p, ix) => { let s = 0; for (let k = 1; k < ix.length; k++) { const a = p[ix[k - 1]], b = p[ix[k]], l = dist(a, b) || 1; let m = 0; for (let j = ix[k - 1] + 1; j < ix[k]; j++) m = Math.max(m, segDist(p[j], a, b)); s += m / l } return s / (ix.length - 1) }

// Try coarse corners first, then finer ones for a small head on a long shaft.
const asArrow = (p, size) => arrowAt(p, size, 0.035) || arrowAt(p, size, 0.022)
function arrowAt(p, size, fine) {
  const ix = corners(p, size * fine), v = ix.map(k => p[k]); if (v.length < 4 || v.length > 7) return null
  // The shaft may itself have a slight kink, so the tip is the point farthest from the start.
  let t = 1; for (let k = 2; k < v.length; k++) if (dist(v[k], v[0]) > dist(v[t], v[0]) + size * 0.03) t = k
  if (t > 2 || t > v.length - 3) return null; const tip = v[t], a = v[0], len = dist(a, tip); if (len < size * 0.75) return null
  if (Math.max(...p.slice(0, ix[t]).map(q => segDist(q, a, tip))) > len * 0.07) return null
  const u = [(tip[0] - a[0]) / len, (tip[1] - a[1]) / len]; let left = 0, right = 0
  for (const q of v.slice(t + 1)) { const d = sub(q, tip), along = d[0] * u[0] + d[1] * u[1], side = d[0] * u[1] - d[1] * u[0]; if (H(...d) > len * 0.5) return null; if (along < -len * 0.03) { if (side > len * 0.03) left = 1; if (side < -len * 0.03) right = 1 } }
  return left && right && Math.max(...v.slice(t + 1).map(q => dist(q, tip))) > len * 0.045 ? { kind: 'arrow', points: snapLine(a, tip) } : null
}

/* People draw circles past where they began, or stop short. Keep exactly one turn, cut where the ends meet best.
   Returns null for strokes that do not go round once. */
function oneTurn(p, hold) {
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], a = [0]; let back = 0
  for (let k = 1; k < p.length; k++) { const d = Math.atan2((p[k - 1][0] - c[0]) * (p[k][1] - c[1]) - (p[k - 1][1] - c[1]) * (p[k][0] - c[0]), (p[k - 1][0] - c[0]) * (p[k][0] - c[0]) + (p[k - 1][1] - c[1]) * (p[k][1] - c[1])); a.push(a[k - 1] + d) }
  const all = Math.abs(a.at(-1)), sign = Math.sign(a.at(-1)); for (let k = 1; k < a.length; k++) back += Math.max(0, -(a[k] - a[k - 1]) * sign)
  if (all < (hold ? 285 : 300) * D2R || all > 860 * D2R || back > 0.35) return null; if (all <= Math.PI * 2) return p
  let best = null, gap = Infinity; for (let s = 0; s < p.length && all - Math.abs(a[s]) >= Math.PI * 1.96; s++) { let e = s; while (e < p.length - 1 && Math.abs(a[e] - a[s]) < Math.PI * 2) e++; const g = dist(p[s], p[e]); if (g < gap) { gap = g; best = [s, e] } }
  return best ? resample(p.slice(best[0], best[1] + 1), 128) : p
}
// Least-squares circle, so one flat or bulging side does not pull the whole circle out of place.
function circleFit(p) {
  const m = center(p); let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0; for (const q of p) { const x = q[0] - m[0], y = q[1] - m[1], z = x * x + y * y; xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z }
  const det = xx * yy - xy * xy; if (!(det > 1e-9)) return null; const u = (xz * yy - yz * xy) / det / 2, v = (yz * xx - xz * xy) / det / 2, c = [m[0] + u, m[1] + v], r = avg(p.map(q => dist(q, c))); return { c, r, err: avg(p.map(q => Math.abs(dist(q, c) - r))) / r }
}
const circleOf = f => ({ kind: 'ellipse', circle: true, rect: [f.c[0] - f.r, f.c[1] - f.r, f.c[0] + f.r, f.c[1] + f.r] })
// Slightly squashed still means a circle; only a clear oval stays an oval.
function asCircle(p, hold) { const f = circleFit(p); if (!f || f.err > (hold ? 0.095 : 0.082)) return null; const e = ellipse(p); return e.aspect < ROUND ? e.err < 0.06 ? e.shape : null : circleOf(f) }
const ROUND = 0.76

function asClosed(raw, size, L, hold, top) {
  // Start the loop at the point farthest from the middle: a corner, if there are any.
  let p = raw.slice(); const c0 = center(p); let s = 0; p.forEach((q, k) => { if (dist(q, c0) > dist(p[s], c0)) s = k })
  p = [...p.slice(s), ...p.slice(0, s)]; p.push(p[0])
  let far = 0; p.forEach((q, k) => { if (dist(q, p[0]) > dist(p[far], p[0])) far = k })
  let ix = [...new Set([...corners(p.slice(0, far + 1), size * 0.055), ...corners(p.slice(far), size * 0.055).map(k => k + far)])]
  ix.pop() // the repeated first point
  for (let go = true; go && ix.length > 3;) { // merge doubled corners and drop near-straight ones
    go = false; const n = ix.length
    for (let k = 0; k < n; k++) { const a = p[ix[(k + n - 1) % n]], b = p[ix[k]], c = p[ix[(k + 1) % n]]; if (angleAt(a, b, c) > 155 || dist(b, c) < size * 0.12 && angleAt(a, b, c) > angleAt(b, c, p[ix[(k + 2) % n]])) { ix.splice(k, 1); go = true; break } }
  }
  const n = ix.length, limited = top < 3, may = n === 3 || n === 4 || !limited, sides = ix.map((a, k) => { const b = k + 1 < n ? ix[k + 1] : ix[0] + p.length - 1, l = []; for (let j = a; j <= b; j++) l.push(p[j % (p.length - 1)]); return l })
  const bends = avg(sides.map(q => Math.max(...q.map(x => segDist(x, q[0], q.at(-1)))) / (dist(q[0], q.at(-1)) || 1)))
  const lines = sides.map(q => { const m = q.length, k = Math.floor(m * 0.17); return fitLine(m > 8 ? q.slice(k, m - k) : q) })
  const v = lines.map((l, k) => { const g = p[ix[k]], x = cross(lines[(k + n - 1) % n], l); return x && dist(x, g) < size * 0.16 ? x : g })
  const polyErr = avg(p.map(q => Math.min(...v.map((a, k) => segDist(q, a, v[(k + 1) % n]))))) / size
  const e = ellipse(p), round = e.err < (hold ? 0.06 : 0.042) && L < e.around * 1.3 && L > e.around * 0.72
  if (!may && n <= 7 && polyErr < 0.032 && bends < 0.07) return false // a clear pentagon is not a rough circle
  if (may && n >= 3 && n <= 6 && polyErr < 0.032 && (bends < 0.07 || (bends < 0.095 && n <= 4 && polyErr < e.err))) return tidy(v)
  if (round) return e.shape
  const c = asCircle(oneTurn(raw, hold) ?? raw, hold); if (c) return c
  if (may && hold && n >= 3 && n <= 8 && polyErr < 0.045) return tidy(v)
  return null
}

function ellipse(p) {
  const c = center(p); let xx = 0, xy = 0, yy = 0; for (const q of p) { const x = q[0] - c[0], y = q[1] - c[1]; xx += x * x; xy += x * y; yy += y * y }
  const fit = t => { const u = [Math.cos(t), Math.sin(t)], A = p.map(q => q[0] * u[0] + q[1] * u[1]), B = p.map(q => -q[0] * u[1] + q[1] * u[0]), a0 = Math.min(...A), a1 = Math.max(...A), b0 = Math.min(...B), b1 = Math.max(...B), a = (a1 - a0) / 2 || 1e-6, b = (b1 - b0) / 2 || 1e-6, m = [(a0 + a1) / 2, (b0 + b1) / 2]; return { t, a, b, c: [m[0] * u[0] - m[1] * u[1], m[0] * u[1] + m[1] * u[0]], err: avg(A.map((x, k) => Math.abs(H((x - m[0]) / a, (B[k] - m[1]) / b) - 1))) * Math.sqrt(a * b) / H(2 * a, 2 * b) } }
  const t = 0.5 * Math.atan2(2 * xy, xx - yy), flat = fit(0), turn = fit(t), off = Math.abs(wrap(t / D2R, 90)), aspect = Math.max(Math.min(flat.a, flat.b) / Math.max(flat.a, flat.b) * (flat.err < 0.03), Math.min(turn.a, turn.b) / Math.max(turn.a, turn.b))
  const e = aspect > ROUND || off < 14 ? flat : turn; let { a, b, c: m } = e; const around = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
  if (aspect > ROUND) { const f = circleFit(p); if (f) return { err: Math.min(e.err, turn.err), around, aspect, shape: circleOf(f) } }
  if (e === flat) return { err: e.err, around, aspect: Math.min(a, b) / Math.max(a, b), shape: { kind: 'ellipse', circle: a === b, rect: [m[0] - a, m[1] - b, m[0] + a, m[1] + b] } }
  const pts = Array.from({ length: 73 }, (_, k) => { const q = k / 72 * Math.PI * 2, x = Math.cos(q) * a, y = Math.sin(q) * b; return [m[0] + x * Math.cos(e.t) - y * Math.sin(e.t), m[1] + x * Math.sin(e.t) + y * Math.cos(e.t)] })
  return { err: e.err, around, aspect, shape: { kind: 'curve', points: pts } }
}

// Near-horizontal and near-vertical edges become exactly so.
function level(v, closed, by = 8) {
  const o = v.map(q => [...q]), n = o.length
  for (let k = 0; k < (closed ? n : n - 1); k++) { const a = o[k], b = o[(k + 1) % n], t = Math.atan2(b[1] - a[1], b[0] - a[0]) / D2R; if (Math.abs(wrap(t, 180)) < by) a[1] = b[1] = (a[1] + b[1]) / 2; else if (Math.abs(wrap(t - 90, 180)) < by) a[0] = b[0] = (a[0] + b[0]) / 2 }
  return o
}
function tidy(v) {
  const n = v.length, len = v.map((a, k) => dist(a, v[(k + 1) % n])), ang = v.map((b, k) => angleAt(v[(k + n - 1) % n], b, v[(k + 1) % n])), c = center(v)
  if (n === 4) {
    if (ang.every(a => Math.abs(a - 90) < 17)) {
      let sx = 0, sy = 0; v.forEach((a, k) => { const b = v[(k + 1) % 4], t = Math.atan2(b[1] - a[1], b[0] - a[0]) * 4; sx += Math.cos(t) * len[k]; sy += Math.sin(t) * len[k] })
      let t = Math.atan2(sy, sx) / 4 / D2R; if (Math.abs(t) < 9) t = 0; else if (Math.abs(Math.abs(t) - 45) < 6) t = 45
      const e0 = Math.atan2(v[1][1] - v[0][1], v[1][0] - v[0][0]) / D2R, along = Math.abs(wrap(e0 - t, 180)) < 45; let w = (len[0] + len[2]) / 2, h = (len[1] + len[3]) / 2; if (!along) [w, h] = [h, w]
      const square = Math.abs(w - h) < Math.max(w, h) * 0.13; if (square) w = h = (w + h) / 2
      if (!t) return { kind: 'rect', square, rect: [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2] }
      const u = [Math.cos(t * D2R), Math.sin(t * D2R)]; return { kind: 'polygon', right: true, square, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [c[0] + x * w / 2 * u[0] - y * h / 2 * u[1], c[1] + x * w / 2 * u[1] + y * h / 2 * u[0]]) }
    }
    if (spread(len) < 0.12) { // a diamond
      const a = dist(v[0], v[2]) / 2, b = dist(v[1], v[3]) / 2; let t = Math.atan2(v[2][1] - v[0][1], v[2][0] - v[0][0]) / D2R; const q = wrap(t, 90); if (Math.abs(q) < 12) t -= q
      const u = [Math.cos(t * D2R), Math.sin(t * D2R)], s = Math.sign((v[1][0] - c[0]) * -u[1] + (v[1][1] - c[1]) * u[0]) || 1; return { kind: 'polygon', points: [[-a, 0], [0, b * s], [a, 0], [0, -b * s]].map(([x, y]) => [c[0] + x * u[0] - y * u[1], c[1] + x * u[1] + y * u[0]]) }
    }
    if (Math.abs(len[0] - len[2]) < Math.max(len[0], len[2]) * 0.14 && Math.abs(len[1] - len[3]) < Math.max(len[1], len[3]) * 0.14) { const l = level(v, true); return { kind: 'polygon', points: [l[0], l[1], l[2], [l[0][0] + l[2][0] - l[1][0], l[0][1] + l[2][1] - l[1][1]]] } }
    return { kind: 'polygon', points: level(v, true) }
  }
  if (spread(len) < (n === 3 ? 0.085 : 0.15) && spread(v.map(q => dist(q, c))) < 0.1) { // regular
    const r = avg(v.map(q => dist(q, c))), step = 360 / n, turn = Math.sign((v[1][0] - v[0][0]) * (v[2][1] - v[1][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[1][0])) || 1; let sx = 0, sy = 0
    v.forEach(q => { const t = Math.atan2(q[1] - c[1], q[0] - c[0]) * n; sx += Math.cos(t); sy += Math.sin(t) }); let t = Math.atan2(sy, sx) / n / D2R; const up = wrap(t + 90, step), flat = wrap(t + 90 + step / 2, step); if (Math.abs(up) < 10) t -= up; else if (Math.abs(flat) < 10) t -= flat
    return { kind: 'polygon', regular: true, points: v.map((_, k) => [c[0] + r * Math.cos((t + k * step * turn) * D2R), c[1] + r * Math.sin((t + k * step * turn) * D2R)]) }
  }
  const l = level(v, true, 10)
  if (n === 3) for (let k = 0; k < 3; k++) { // even sides over a level base
    const a = l[k], b = l[(k + 1) % 3], q = l[(k + 2) % 3], A = dist(a, q), B = dist(b, q); if (Math.abs(A - B) > Math.max(A, B) * 0.12) continue
    if (a[1] === b[1]) q[0] = (a[0] + b[0]) / 2; else if (a[0] === b[0]) q[1] = (a[1] + b[1]) / 2; else continue; break
  }
  return { kind: 'polygon', points: l }
}

/* Resize a shape by dragging from where the pen is resting, the way a corner or side handle would: the far side
   stays put. Circles, squares and other even shapes keep their proportions. */
export function stretch(s, from, to, min = 8) {
  const p = shapePoints(s), xs = p.map(q => q[0]), ys = p.map(q => q[1]), a = [Math.min(...xs), Math.min(...ys)], b = [Math.max(...xs), Math.max(...ys)], even = s.circle || s.square || s.regular || s.kind === 'curve', size = [0, 1].map(k => Math.max(b[k] - a[k], 0.01))
  const side = [0, 1].map(k => { const r = (from[k] - (a[k] + b[k]) / 2) / size[k]; return Math.abs(r) < 0.2 ? 0 : Math.sign(r) }), d = [to[0] - from[0], to[1] - from[1]]
  let f = [0, 1].map(k => 1 + (side[k] || 1) * d[k] / size[k]) // from the middle of a side, right and down still mean bigger
  if (even) { const k = Math.abs(f[1] - 1) >= Math.abs(f[0] - 1) ? 1 : 0; f = [f[k], f[k]]; const low = min / Math.min(...size); if (f[0] < low) f = [low, low] } else f = f.map((v, k) => Math.max(v, Math.min(1, min / size[k])))
  const fix = [0, 1].map(k => side[k] > 0 ? a[k] : side[k] < 0 ? b[k] : (a[k] + b[k]) / 2), m = q => [0, 1].map(k => fix[k] + (q[k] - fix[k]) * f[k])
  return s.rect ? { ...s, rect: [...m([s.rect[0], s.rect[1]]), ...m([s.rect[2], s.rect[3]])] } : { ...s, points: s.points.map(m) }
}

// A shape as a list of points, for previews and for the settling animation.
export function shapePoints(s) {
  if (s.kind === 'rect') { const [a, b, c, d] = s.rect; return [[a, b], [c, b], [c, d], [a, d], [a, b]] }
  if (s.kind === 'ellipse') { const [a, b, c, d] = s.rect, x = (a + c) / 2, y = (b + d) / 2; return Array.from({ length: 73 }, (_, k) => [x + Math.cos(k / 36 * Math.PI) * (c - a) / 2, y + Math.sin(k / 36 * Math.PI) * (d - b) / 2]) }
  if (s.kind === 'polygon') return [...s.points, s.points[0]]
  if (s.kind === 'arrow') { const [a, b] = s.points, L = dist(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], h = Math.min(L * 0.25, 14), w = (k) => [b[0] - u[0] * h + -u[1] * h * 0.5 * k, b[1] - u[1] * h + u[0] * h * 0.5 * k]; return [a, b, w(1), b, w(-1)] }
  return s.points
}
