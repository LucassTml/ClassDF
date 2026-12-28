/* Ready-made shapes. Each is drawn inside a box W wide and H tall, for a line w thick, and gives either `poly`,
   one closed outline that can be filled, or `lines`, any number of open strokes. The same drawing is used for the
   finished shape, the preview while dragging, and the button. */
const T = Math.PI * 2, H = Math.hypot
const arc = (cx, cy, rx, ry, a, b, n = 36) => Array.from({ length: n + 1 }, (_, k) => { const t = (a + (b - a) * k / n) * T; return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry] })
const regular = (n, W, h, inner) => { // fills the box exactly, point up
  const k = inner ? n * 2 : n, p = Array.from({ length: k }, (_, j) => { const r = inner && j % 2 ? inner : 1, t = (j / k - 0.25) * T; return [Math.cos(t) * r, Math.sin(t) * r] }), xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0
  return p.map(q => [(q[0] - x0) / dx * W, (q[1] - y0) / dy * h])
}
// Hidden edges of solids: cut into short pieces, since one mark has one line style.
function hidden(p, w) {
  const on = Math.max(3, w * 2.2), off = Math.max(3, w * 2.6), out = []; let cur = [p[0]], left = on, pen = true
  for (let k = 1; k < p.length; k++) { let a = p[k - 1]; const b = p[k]; for (let l = H(b[0] - a[0], b[1] - a[1]); l > left;) { a = [a[0] + (b[0] - a[0]) * left / l, a[1] + (b[1] - a[1]) * left / l]; l -= left; if (pen) { cur.push(a); out.push(cur); cur = [] } else cur = [a]; pen = !pen; left = pen ? on : off } const l = H(b[0] - a[0], b[1] - a[1]); left -= l; if (pen) cur.push(b) }
  if (pen && cur.length > 1) out.push(cur); return out
}
const head = (x, y, dx, dy, w) => { const s = Math.max(5, w * 3), l = H(dx, dy), u = [dx / l, dy / l]; return [[x - u[0] * s - u[1] * s * 0.55, y - u[1] * s + u[0] * s * 0.55], [x, y], [x - u[0] * s + u[1] * s * 0.55, y - u[1] * s - u[0] * s * 0.55]] }
const arrow = (a, b, w) => [[a, b], head(b[0], b[1], b[0] - a[0], b[1] - a[1], w)]
const curve = (f, W, h, a, b, n = 60) => { const v = Array.from({ length: n + 1 }, (_, k) => f(a + (b - a) * k / n)), lo = Math.min(...v), hi = Math.max(...v); return v.map((y, k) => [W * k / n, h - (y - lo) / (hi - lo) * h]) }

const S = (id, title, group, make, o = {}) => ({ id, title, group, make, icon: [18, 18], ...o })
export const SHAPES = [
  S('righttri', 'Right triangle', 'Flat', (W, h) => ({ poly: [[0, 0], [W, h], [0, h]] }), { words: 'pythagoras' }),
  S('round', 'Rounded rectangle', 'Flat', (W, h) => { const r = Math.min(W, h) * 0.2; return { poly: [...arc(r, r, r, r, 0.5, 0.75, 8), ...arc(W - r, r, r, r, 0.75, 1, 8), ...arc(W - r, h - r, r, r, 0, 0.25, 8), ...arc(r, h - r, r, r, 0.25, 0.5, 8)] } }, { icon: [18, 13] }),
  S('parallelogram', 'Parallelogram', 'Flat', (W, h) => ({ poly: [[W * 0.25, 0], [W, 0], [W * 0.75, h], [0, h]] }), { icon: [18, 12] }),
  S('trapezoid', 'Trapezoid', 'Flat', (W, h) => ({ poly: [[W * 0.24, 0], [W * 0.76, 0], [W, h], [0, h]] }), { icon: [18, 12] }),
  S('pentagon', 'Pentagon', 'Flat', (W, h) => ({ poly: regular(5, W, h) })), S('hexagon', 'Hexagon', 'Flat', (W, h) => ({ poly: [[W * 0.25, 0], [W * 0.75, 0], [W, h / 2], [W * 0.75, h], [W * 0.25, h], [0, h / 2]] }), { icon: [18, 16] }),
  S('octagon', 'Octagon', 'Flat', (W, h) => { const k = 0.2929; return { poly: [[W * k, 0], [W * (1 - k), 0], [W, h * k], [W, h * (1 - k)], [W * (1 - k), h], [W * k, h], [0, h * (1 - k)], [0, h * k]] } }),
  S('semicircle', 'Half circle', 'Flat', (W, h) => ({ poly: arc(W / 2, h, W / 2, h, 0.5, 1) }), { icon: [18, 10] }), S('sector', 'Quarter circle', 'Flat', (W, h) => ({ poly: [[0, h], ...arc(0, h, W, h, 0.75, 1, 24)] }), { icon: [16, 16], words: 'sector pie' }),
  S('star', 'Star', 'Flat', (W, h) => ({ poly: regular(5, W, h, 0.4) })), S('cross', 'Cross', 'Flat', (W, h) => { const a = W * 0.34, b = W * 0.66, c = h * 0.34, d = h * 0.66; return { poly: [[a, 0], [b, 0], [b, c], [W, c], [W, d], [b, d], [b, h], [a, h], [a, d], [0, d], [0, c], [a, c]] } }, { words: 'plus' }),
  S('heart', 'Heart', 'Flat', (W, h) => { const p = Array.from({ length: 60 }, (_, k) => { const t = k / 60 * T; return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))] }), ys = p.map(q => q[1]), y0 = Math.min(...ys), dy = Math.max(...ys) - y0; return { poly: p.map(q => [(q[0] + 16) / 32 * W, (q[1] - y0) / dy * h]) } }),

  S('cube', 'Box', 'Solids', (W, h, w) => { const d = Math.min(W, h) * 0.3, x = W - d; return { lines: [[[0, d], [x, d], [x, h], [0, h], [0, d], [d, 0], [W, 0], [W, h - d], [x, h]], [[x, d], [W, 0]], ...hidden([[d, 0], [d, h - d], [W, h - d]], w), ...hidden([[d, h - d], [0, h]], w)] } }, { words: 'cube cuboid prism' }),
  S('cylinder', 'Cylinder', 'Solids', (W, h, w) => { const r = Math.min(h * 0.16, W * 0.22), c = W / 2; return { lines: [arc(c, r, c, r, 0, 1), [[0, r], [0, h - r]], [[W, r], [W, h - r]], arc(c, h - r, c, r, 0, 0.5), ...hidden(arc(c, h - r, c, r, 0.5, 1), w)] } }, { icon: [14, 18] }),
  S('cone', 'Cone', 'Solids', (W, h, w) => { const r = Math.min(h * 0.14, W * 0.2), c = W / 2; return { lines: [[[0, h - r], [c, 0], [W, h - r]], arc(c, h - r, c, r, 0, 0.5), ...hidden(arc(c, h - r, c, r, 0.5, 1), w)] } }, { icon: [16, 18] }),
  S('sphere', 'Sphere', 'Solids', (W, h, w) => ({ lines: [arc(W / 2, h / 2, W / 2, h / 2, 0, 1, 60), arc(W / 2, h / 2, W / 2, h * 0.14, 0, 0.5), ...hidden(arc(W / 2, h / 2, W / 2, h * 0.14, 0.5, 1), w)] }), { words: 'ball' }),
  S('pyramid', 'Pyramid', 'Solids', (W, h, w) => { const a = [0, h * 0.84], b = [W * 0.66, h], c = [W, h * 0.72], d = [W * 0.34, h * 0.6], t = [W * 0.5, 0]; return { lines: [[a, b, c, t, a], [t, b], ...hidden([a, d, c], w), ...hidden([d, t], w)] } }),
  S('prism', 'Triangular prism', 'Solids', (W, h, w) => { const x = W * 0.42, d = [W - x, -h * 0.28], a = [0, h], b = [x, h], t = [x / 2, h * 0.28], m = p => [p[0] + d[0], p[1] + d[1]]; return { lines: [[a, b, t, a], [t, m(t), m(b), b], ...hidden([a, m(a), m(b)], w), ...hidden([m(a), m(t)], w)] } }),

  S('plane', 'Axes, four quadrants', 'Math', (W, h, w) => ({ lines: [...arrow([0, h / 2], [W, h / 2], w), ...arrow([W / 2, h], [W / 2, 0], w)] }), { words: 'coordinate cartesian graph xy' }),
  S('planeticks', 'Axes with a 1 cm scale', 'Math', (W, h, w) => { const g = 72 / 2.54, t = Math.max(2.5, w * 1.6), o = [...arrow([0, h / 2], [W, h / 2], w), ...arrow([W / 2, h], [W / 2, 0], w)]; for (let k = 1; k * g < W / 2 - 8; k++) for (const s of [-1, 1]) o.push([[W / 2 + s * k * g, h / 2 - t], [W / 2 + s * k * g, h / 2 + t]]); for (let k = 1; k * g < h / 2 - 8; k++) for (const s of [-1, 1]) o.push([[W / 2 - t, h / 2 + s * k * g], [W / 2 + t, h / 2 + s * k * g]]); return { lines: o } }, { words: 'coordinate cartesian graph ticks', art: 'M3 12h18M12 3v18M7 10.5v3M17 10.5v3M10.5 7h3M10.5 17h3' }),
  S('axes3', '3D axes', 'Math', (W, h, w) => { const o = [W * 0.38, h * 0.62]; return { lines: [...arrow(o, [W, h * 0.62], w), ...arrow(o, [W * 0.38, 0], w), ...arrow(o, [0, h], w)] } }, { words: 'xyz space' }),
  S('numberline', 'Number line', 'Math', (W, h, w) => { const y = h / 2, n = 10, t = Math.max(3, Math.min(h / 2, 6)), pad = Math.max(10, w * 5), o = [[[0, y], [W, y]], head(W, y, 1, 0, w), head(0, y, -1, 0, w)]; if (W > pad * 2) for (let k = 0; k <= n; k++) { const x = pad + (W - pad * 2) * k / n; o.push([[x, y - t], [x, y + t]]) } return { lines: o } }, { art: 'M2 12h20M4.5 9.5 2 12l2.5 2.5M19.5 9.5 22 12l-2.5 2.5M8 9.5v5M12 9.5v5M16 9.5v5' }),
  S('parabola', 'Parabola', 'Math', (W, h) => ({ lines: [curve(x => x * x, W, h, -1, 1)] }), { words: 'quadratic function' }), S('sine', 'Sine wave', 'Math', (W, h) => ({ lines: [curve(Math.sin, W, h, 0, T, 72)] }), { icon: [18, 11], words: 'trigonometry' }),
  S('exp', 'Exponential curve', 'Math', (W, h) => ({ lines: [curve(Math.exp, W, h, -3, 1.2)] }), { words: 'growth' }), S('cubic', 'Cubic curve', 'Math', (W, h) => ({ lines: [curve(x => x ** 3 - x, W, h, -1.35, 1.35)] })), S('bell', 'Bell curve', 'Math', (W, h) => ({ lines: [curve(x => Math.exp(-x * x / 2), W, h, -3, 3)] }), { icon: [18, 12], words: 'normal gaussian statistics' }),
  S('rightangle', 'Right-angle mark', 'Math', (W, h) => ({ lines: [[[0, 0], [W, 0], [W, h]]] }), { icon: [12, 12], words: '90 degrees' }), S('anglearc', 'Angle', 'Math', (W, h) => { const r = Math.min(W, h) * 0.42, t = Math.atan2(h, W) / T; return { lines: [[[W, 0], [0, h], [W, h]], arc(0, h, r, r, -t, 0, 16)] } }),
  S('venn', 'Venn diagram', 'Math', (W, h) => ({ lines: [arc(W * 0.33, h / 2, W * 0.33, h / 2, 0, 1, 60), arc(W * 0.67, h / 2, W * 0.33, h / 2, 0, 1, 60)] }), { icon: [20, 13], words: 'sets' }),
  S('table', 'Table, 3 by 3', 'Math', (W, h) => ({ lines: [[[0, 0], [W, 0], [W, h], [0, h], [0, 0]], ...[1, 2].flatMap(k => [[[W * k / 3, 0], [W * k / 3, h]], [[0, h * k / 3], [W, h * k / 3]]])] }), { icon: [18, 15], words: 'grid cells' }),

  S('blockarrow', 'Block arrow', 'Signs', (W, h) => { const x = W - Math.min(W * 0.5, h * 0.6); return { poly: [[0, h * 0.28], [x, h * 0.28], [x, 0], [W, h / 2], [x, h], [x, h * 0.72], [0, h * 0.72]] } }, { icon: [18, 13] }),
  S('blockboth', 'Two-way block arrow', 'Signs', (W, h) => { const d = Math.min(W * 0.4, h * 0.6), x = W - d; return { poly: [[0, h / 2], [d, 0], [d, h * 0.28], [x, h * 0.28], [x, 0], [W, h / 2], [x, h], [x, h * 0.72], [d, h * 0.72], [d, h]] } }, { icon: [20, 13] }),
  S('bubble', 'Speech bubble', 'Signs', (W, h) => { const b = h * 0.78, r = Math.min(W, b) * 0.2; return { poly: [...arc(r, r, r, r, 0.5, 0.75, 8), ...arc(W - r, r, r, r, 0.75, 1, 8), ...arc(W - r, b - r, r, r, 0, 0.25, 8), [W * 0.42, b], [W * 0.2, h], [W * 0.24, b], ...arc(r, b - r, r, r, 0.25, 0.5, 8)] } }, { icon: [18, 17], words: 'dialogue' }),
  S('brace', 'Curly brace', 'Signs', function brace(W, h) { if (W > h * 1.3) return { lines: brace(h, W).lines.map(l => l.map(p => [p[1], p[0]])) }; const r = Math.min(W / 2, h / 4); const x = W / 2; return { lines: [[...arc(W, r, x, r, 0.75, 0.5, 8), ...arc(0, h / 2 - r, x, r, 0, 0.25, 8), ...arc(0, h / 2 + r, x, r, 0.75, 1, 8), ...arc(W, h - r, x, r, 0.5, 0.25, 8)]] } }, { icon: [7, 18] }),
  S('bracket', 'Square bracket', 'Signs', (W, h) => ({ lines: [[[W, 0], [0, 0], [0, h], [W, h]]] }), { icon: [6, 18] })
]
export const shapeOf = id => SHAPES.find(s => s.id === id.replace(/^s:/, ''))
// Dragging from a to b. Drag the other way to flip the shape.
export function build(id, a, b, w = 2) {
  const W = Math.max(0.01, Math.abs(b[0] - a[0])), h = Math.max(0.01, Math.abs(b[1] - a[1])), sx = Math.sign(b[0] - a[0]) || 1, sy = Math.sign(b[1] - a[1]) || 1, x0 = sx > 0 ? a[0] : a[0], y0 = a[1]
  const m = p => [x0 + p[0] * sx, y0 + p[1] * sy], s = shapeOf(id).make(W, h, w); return s.poly ? { poly: s.poly.map(m) } : { lines: s.lines.map(l => l.map(m)) }
}
export function iconOf(s) {
  if (s.art) return `<path d="${s.art}"/>`; const [W, h] = s.icon, x = (24 - W) / 2, y = (24 - h) / 2, r = v => Math.round(v * 100) / 100, g = s.make(W, h, 0.1), d = l => l.map((p, k) => `${k ? 'L' : 'M'}${r(x + p[0])} ${r(y + p[1])}`).join('')
  return `<path d="${g.poly ? d(g.poly) + 'Z' : g.lines.map(d).join('')}"/>`
}
export const fillable = id => !!shapeOf(id)?.make(20, 20, 1).poly
