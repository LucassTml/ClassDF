// LaTeX to a drawing, with MathJax. Loaded only when an equation is first needed.
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js'
import 'mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js'
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js'
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import 'mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js'
const adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor)
const doc = mathjax.document('', { InputJax: new TeX({ packages: ['base', 'ams', 'newcommand', 'noundefined', 'color', 'cancel', 'boldsymbol', 'mhchem'], formatError: (_, e) => { throw new Error(e.message) } }), OutputJax: new SVG({ fontCache: 'none' }) })

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
const moves = s => { let m = [1, 0, 0, 1, 0, 0]; for (const [, f, v] of (s || '').matchAll(/(\w+)\(([^)]*)\)/g)) { const n = v.split(/[\s,]+/).map(Number); m = mul(m, f === 'translate' ? [1, 0, 0, 1, n[0], n[1] || 0] : f === 'scale' ? [n[0], 0, 0, n[1] ?? n[0], 0, 0] : f === 'matrix' ? n : [1, 0, 0, 1, 0, 0]) } return m }
function path(d, m) { // MathJax glyphs use straight lines and quadratics; everything becomes M, L, C, Z
  const out = [], P = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; let x = 0, y = 0, sx = 0, sy = 0, qx = 0, qy = 0, last = ''
  const quad = (a, b, u, v) => { out.push(['C', ...P(x + 2 / 3 * (a - x), y + 2 / 3 * (b - y)), ...P(u + 2 / 3 * (a - u), v + 2 / 3 * (b - v)), ...P(u, v)]); qx = a; qy = b; x = u; y = v }
  for (const [, c, v] of d.matchAll(/([MLHVQTCZz])([^MLHVQTCZz]*)/g)) { const n = (v.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) || []).map(Number); if (c === 'M') { [x, y] = n; sx = x; sy = y; out.push(['M', ...P(x, y)]) } if (c === 'L') for (let k = 0; k < n.length; k += 2) { x = n[k]; y = n[k + 1]; out.push(['L', ...P(x, y)]) } if (c === 'H') { x = n[0]; out.push(['L', ...P(x, y)]) } if (c === 'V') { y = n[0]; out.push(['L', ...P(x, y)]) } if (c === 'Q') for (let k = 0; k < n.length; k += 4) quad(n[k], n[k + 1], n[k + 2], n[k + 3]); if (c === 'T') /[QT]/.test(last) ? quad(2 * x - qx, 2 * y - qy, n[0], n[1]) : quad(x, y, n[0], n[1]); if (c === 'C') for (let k = 0; k < n.length; k += 6) { out.push(['C', ...P(n[k], n[k + 1]), ...P(n[k + 2], n[k + 3]), ...P(n[k + 4], n[k + 5])]); x = n[k + 4]; y = n[k + 5] } if (/z/i.test(c)) { out.push(['Z']); x = sx; y = sy } last = c }
  return out
}
// size: height of ordinary letters in points, as for text.
export function drawTex(src, { size = 14, color = '#111111', display = true } = {}) {
  const box = doc.convert(src, { display, em: 16, ex: 8, containerWidth: 1e6 }), svg = adaptor.firstChild(box), vb = adaptor.getAttribute(svg, 'viewBox').split(' ').map(Number), k = size / 1000, items = []
  const walk = (n, m, paint) => {
    const g = a => adaptor.getAttribute(n, a), kind = adaptor.kind(n); if (kind === '#text') return; m = mul(m, moves(g('transform'))); const c = g('fill') && g('fill') !== 'currentColor' ? g('fill') : paint
    if (kind === 'path' && g('d')) items.push({ d: path(g('d'), m), fill: c })
    if (kind === 'rect') { const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(a => parseFloat(g(a)) || 0), P = (u, v) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]; if (w && h && g('data-bgcolor') === null || g('fill')) items.push({ d: [['M', ...P(x, y)], ['L', ...P(x + w, y)], ['L', ...P(x + w, y + h)], ['L', ...P(x, y + h)], ['Z']], fill: c }); else if (w && h) items.push({ d: [['M', ...P(x, y)], ['L', ...P(x + w, y)], ['L', ...P(x + w, y + h)], ['L', ...P(x, y + h)], ['Z']], fill: c }) }
    if (kind === 'line') { const P = (u, v) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]], q = ['x1', 'y1', 'x2', 'y2'].map(a => parseFloat(g(a)) || 0); items.push({ d: [['M', ...P(q[0], q[1])], ['L', ...P(q[2], q[3])]], stroke: c, width: 60 * k }) }
    if (kind === 'text') { const t = adaptor.textContent(n), s = parseFloat(String(g('font-size') || (adaptor.getStyle?.(n, 'font-size')) || '884')) || 884; items.push({ text: t, x: m[4], y: m[5], size: s * Math.abs(m[3]), color: c }) }
    if (kind === 'svg') { const v = g('viewBox')?.split(' ').map(Number), w = parseFloat(g('width')), h = parseFloat(g('height')); if (v && w && h) m = mul(m, [w / v[2], 0, 0, h / v[3], (parseFloat(g('x')) || 0) - v[0] * w / v[2], (parseFloat(g('y')) || 0) - v[1] * h / v[3]]) }
    for (const ch of adaptor.childNodes(n)) walk(ch, m, c)
  }
  for (const ch of adaptor.childNodes(svg)) walk(ch, [k, 0, 0, k, -vb[0] * k + 1, -vb[1] * k + 1], color); return { w: Math.max(2, vb[2] * k) + 2, h: Math.max(2, vb[3] * k) + 2, base: -vb[1] * k + 1, items }
}
