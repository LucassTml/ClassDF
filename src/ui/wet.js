// The ink you see while the pen is down. It is drawn straight to a canvas, bypassing the interface's
// rendering, and stays until the page itself has been redrawn with the finished stroke.
import { Smoother, simplify, nib, grain } from '../ink/stroke.js'
import { recognize, resample, shapePoints, stretch } from '../ink/recognize.js'

const still = () => !!document.documentElement.dataset.light || matchMedia('(prefers-reduced-motion: reduce)').matches
export let live = null // the stroke being drawn, so a second finger or Escape can cancel it

// Screen-sized canvases are expensive to make, so a pair is used again for the next stroke.
const spare = []
function sheet(w, h) { const k = spare.findIndex(c => c.width === w && c.height === h), c = k >= 0 ? spare.splice(k, 1)[0] : document.createElement('canvas'); if (k < 0) { c.width = w; c.height = h } return c }
function layer(root, scale, box, look) {
  const v = root.closest('.viewer').getBoundingClientRect(), r = root.getBoundingClientRect(), dpr = document.documentElement.dataset.light ? 1 : devicePixelRatio || 1
  const x0 = Math.floor(Math.max(0, v.left - r.left)), y0 = Math.floor(Math.max(0, v.top - r.top)), w = Math.ceil(Math.min(box.w, v.right - r.left) - x0), h = Math.ceil(Math.min(box.h, v.bottom - r.top) - y0), over = root.querySelector('.over')
  const make = () => { const c = sheet(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr))); c.className = 'wet'; Object.assign(c.style, { left: x0 + 'px', top: y0 + 'px', width: w + 'px', height: h + 'px' }); const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.setTransform(scale * dpr, 0, 0, scale * dpr, -x0 * dpr, -y0 * dpr); x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = look.color; return [c, x] }
  const el = document.createElement('div'); el.className = 'wet-wrap'; if (look.pen === 'marker') el.style.mixBlendMode = 'multiply'; el.style.opacity = look.opacity ?? 1
  const [main, ctx] = make(), [tip, tctx] = make(); el.append(main, tip); root.insertBefore(el, over)
  const wipe = c => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, main.width, main.height); c.restore() }
  let near = null // the few pixels the moving tip covers: clearing just those keeps slow graphics cards smooth
  const tipAt = p => { pieces(tctx, p); for (const q of p) { const r = q[2] / 2 + 2 / scale; near = near ? [Math.min(near[0], q[0] - r), Math.min(near[1], q[1] - r), Math.max(near[2], q[0] + r), Math.max(near[3], q[1] + r)] : [q[0] - r, q[1] - r, q[0] + r, q[1] + r] } }, noTip = () => { if (near) tctx.clearRect(near[0], near[1], near[2] - near[0], near[3] - near[1]); near = null }
  const free = () => { if (!el.isConnected) return; el.remove(); for (const c of [main, tip]) if (spare.length < 4) spare.push(c); else c.width = c.height = 0 }
  return { el, ctx, tctx, wipe, tipAt, noTip, free }
}
function pieces(x, p) { for (let k = 1; k < p.length; k++) { x.lineWidth = (p[k - 1][2] + p[k][2]) / 2; x.beginPath(); x.moveTo(p[k - 1][0], p[k - 1][1]); x.lineTo(p[k][0], p[k][1]); x.stroke() } }
export function trace(x, p, w, dash) { x.lineWidth = w; x.setLineDash(dash || []); x.beginPath(); p.forEach((q, k) => k ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.stroke(); x.setLineDash([]) }

// Slide the drawn stroke into the recognized shape.
function settle(L, from, shape, look) {
  const to = shapePoints(shape), closed = /rect|ellipse|polygon|curve/.test(shape.kind), n = 96, b = resample(to, n); let a = resample(from, n)
  if (closed) { // pair up starting points and direction so the outline does not twist
    let best = Infinity, pick = b; for (const l of [b, [...b].reverse()]) for (let s = 0; s < n; s += 3) { let c = 0; for (let k = 0; k < n; k += 6) { const q = l[(k + s) % n]; c += (a[k][0] - q[0]) ** 2 + (a[k][1] - q[1]) ** 2 } if (c < best) { best = c; pick = [...l.slice(s), ...l.slice(0, s)] } } b.splice(0, n, ...pick)
  }
  const final = () => { L.wipe(L.ctx); trace(L.ctx, to, look.width, look.dash) }; L.noTip(); if (still()) { final(); return Promise.resolve() }
  return new Promise(done => { const t0 = performance.now(), f = t => { if (L.taken) return done(); const k = Math.min(1, (t - t0) / 190), e = 1 - (1 - k) ** 3; if (k >= 1) { final(); return done() } L.wipe(L.ctx); trace(L.ctx, a.map((p, j) => [p[0] + (b[j][0] - p[0]) * e, p[1] + (b[j][1] - p[1]) * e]), look.width, look.dash); requestAnimationFrame(f) }; requestAnimationFrame(f) })
}

/* look: {color, width, opacity, feel, steady, dash, pen, kind}. mode: which shapes to straighten. scribbled(points) says when a stroke is a rubbing-out, not a shape. rule(p) bends points onto a ruler, when one is near.
   done(points, shape, layer) gets the finished stroke, and the shape it became, if any. */
export function drawStroke(e, { root, P, scale, box, look, snap, mode, hold = true, min, rule, skipTap, scribbled, done }) {
  const L = layer(root, scale, box, look), pen = e.pointerType === 'pen', sm = new Smoother({ steady: rule ? 0 : look.steady ?? 0.3, step: 1.1 / scale, min: 0.35 / scale }), dash = look.dash?.length ? look.dash : null, G = look.kind === 'pencil' ? l => l.map(grain) : l => l
  let was = null, speed = 0, dir = null
  const at = (m, peek) => {
    const p = P(m), q = rule ? rule(p) : p
    if (!was) was = [m.clientX, m.clientY, m.timeStamp]; else if (!peek) { const dx = m.clientX - was[0], dy = m.clientY - was[1], d = Math.hypot(dx, dy); if (d > 2) { speed += (d / Math.max(1, m.timeStamp - was[2]) - speed) * 0.3; dir = Math.atan2(dy, dx); was = [m.clientX, m.clientY, m.timeStamp] } }
    return [q[0], q[1], nib(look.kind, look.width, { pressure: pen ? m.pressure || 0.05 : null, feel: look.feel ?? 0.7, speed, dir })]
  }
  let first = at(e), last = first, shape = null, grab = null, line = null, timer = 0, rest = [e.clientX, e.clientY], gone = false, moved = 0, lastXY = [e.clientX, e.clientY]; sm.add(...first); L.ctx.beginPath(); L.ctx.arc(first[0], first[1], first[2] / 2, 0, 7); L.ctx.fill()
  const holdCheck = () => { if (!hold || shape || line || moved < 30 || gone || scribbled?.(sm.out)) return; const s = recognize([...sm.out, sm.end ?? last], { hold: true, mode }); if (!s || (look.pen === 'marker' && s.kind !== 'line')) return; shape = s; shape.held = true; settle(L, [...sm.out, sm.end ?? last], s, look); navigator.vibrate?.(10) }
  const move = m => {
    if (m.pointerId !== e.pointerId || gone) return
    if (Math.hypot(m.clientX - rest[0], m.clientY - rest[1]) > 5) { rest = [m.clientX, m.clientY]; clearTimeout(timer); timer = setTimeout(holdCheck, 480) }
    moved += Math.hypot(m.clientX - lastXY[0], m.clientY - lastXY[1]); lastXY = [m.clientX, m.clientY]
    if (shape) { // after a hold, moving on resizes the shape, and the free end of a line follows the pen
      if (!/^(line|arrow)$/.test(shape.kind)) {
        const q = P(m); grab ??= { q, base: shape }; if (!L.taken && Math.hypot(q[0] - grab.q[0], q[1] - grab.q[1]) * scale < 5) return
        L.taken = true; shape = stretch(grab.base, grab.q, q, 8 / scale); L.wipe(L.ctx); trace(L.ctx, shapePoints(shape), look.width, look.dash); return
      }
      const q = P(m), a = shape.points[0]; if (Math.hypot(q[0] - shape.points[1][0], q[1] - shape.points[1][1]) * scale < 8 && !shape.free) return; shape.free = L.taken = true; let t = Math.atan2(q[1] - a[1], q[0] - a[0]), len = Math.hypot(q[0] - a[0], q[1] - a[1]); const near = Math.round(t / (Math.PI / 4)) * Math.PI / 4; if (Math.abs(t - near) < 0.05) t = near
      shape = { ...shape, points: [a, [a[0] + Math.cos(t) * len, a[1] + Math.sin(t) * len]] }; L.wipe(L.ctx); trace(L.ctx, shapePoints(shape), look.width, look.dash); return
    }
    if (m.shiftKey) { const q = P(m), t = Math.round(Math.atan2(q[1] - first[1], q[0] - first[0]) / (Math.PI / 12)) * Math.PI / 12, d = Math.hypot(q[0] - first[0], q[1] - first[1]); line = [[first[0], first[1]], [first[0] + Math.cos(t) * d, first[1] + Math.sin(t) * d]]; L.wipe(L.ctx); L.noTip(); trace(L.ctx, line, look.width, dash); return }
    if (line) { line = null; L.wipe(L.ctx); pieces(L.ctx, G(sm.out)) }
    for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) { last = at(c); const made = sm.add(...last); if (made.length && !dash) pieces(L.ctx, G(made)) }
    L.noTip(); if (dash) { L.wipe(L.ctx); trace(L.ctx, [...sm.out, last], look.width, dash) } else { const t = sm.tip(), g = pen && !rule ? m.getPredictedEvents?.()[0] : null; if (g) t.push(at(g, true)); L.tipAt(G(t)) }
  }
  const stop = () => { gone = true; clearTimeout(timer); live = null; root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', cancel) }
  const cancel = () => { stop(); L.free() }
  const up = m => {
    if (m.pointerId !== e.pointerId) return; stop(); if (skipTap && moved < 5) return L.free(); const raw = sm.finish(), pts = simplify(G(raw), 0.05), rub = !shape && !line && scribbled?.(raw); if (pts.length === 1) pts.push([pts[0][0] + 0.02, pts[0][1], pts[0][2]])
    if (line) { L.noTip(); return done(line.map(p => [...p, look.width]), null, L) }
    if (!shape && snap && !rule && !rub) { shape = recognize(raw, { min, mode }); if (shape && look.pen === 'marker' && shape.kind !== 'line') shape = null; if (shape) { const s = shape; L.busy = settle(L, raw, s, look); return done(pts, s, L) } }
    if (!shape && !dash) { L.noTip(); pieces(L.ctx, G(raw.slice(-26))) } done(pts, shape, L, rub)
  }
  try { root.setPointerCapture(e.pointerId) } catch { } root.addEventListener('pointermove', move); root.addEventListener('pointerup', up); root.addEventListener('pointercancel', cancel); live = { cancel, pointer: e.pointerId, type: e.pointerType }
}

// The annotation a recognized shape should be saved as.
export function shapeAnnot(s, look) {
  const w = look.width, o = { color: look.color, width: w, opacity: look.opacity ?? 1, ...(look.dash?.length ? { dash: look.dash } : {}) }, grow = r => [r[0] - w / 2, r[1] - w / 2, r[2] + w / 2, r[3] + w / 2]
  if (look.pen === 'marker' || s.kind === 'curve') return { type: 'Ink', ink: [s.points.map(p => [p[0], p[1], w])], pen: look.pen, ...o }
  if (s.kind === 'line' || s.kind === 'arrow') return { type: 'Line', line: s.points, ends: { start: 'None', end: s.kind === 'arrow' ? 'OpenArrow' : 'None' }, ...o }
  if (s.kind === 'rect') return { type: 'Square', rect: grow(s.rect), ...o }; if (s.kind === 'ellipse') return { type: 'Circle', rect: grow(s.rect), ...o }
  return { type: s.kind === 'polyline' ? 'PolyLine' : 'Polygon', points: s.points, ...o }
}
// Smooth curve through clicked points.
export function curveThrough(p, closed) {
  const n = p.length; if (n < 3) return p; const out = [], g = k => closed ? p[(k + n) % n] : p[Math.max(0, Math.min(n - 1, k))]
  for (let k = 0; k < (closed ? n : n - 1); k++) { const a = g(k - 1), b = g(k), c = g(k + 1), d = g(k + 2); for (let j = 0; j < 16; j++) { const t = j / 16, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(i => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t3))) } } out.push(closed ? out[0] : p.at(-1)); return out
}
