/* A drawing is {w, h, items}. Items are paths {d: [[x, y] | [x1, y1, x2, y2, x, y] | 'M' …], fill, stroke, width, dash, opacity}
   and texts {text, x, y, size, color, anchor, bold, italic}. The same drawing makes the preview (SVG) and the PDF. */
const n = v => +v.toFixed(3)
export const line = (p, o) => ({ d: p.map((q, k) => k ? ['L', ...q] : ['M', ...q]), ...o })
export const shape = (p, o) => ({ d: [...p.map((q, k) => k ? ['L', ...q] : ['M', ...q]), ['Z']], ...o })
export const rect = (x, y, w, h, o) => shape([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], o)
const K = 0.5522847498
export const dot = (x, y, r, o) => ({ d: [['M', x + r, y], ['C', x + r, y + r * K, x + r * K, y + r, x, y + r], ['C', x - r * K, y + r, x - r, y + r * K, x - r, y], ['C', x - r, y - r * K, x - r * K, y - r, x, y - r], ['C', x + r * K, y - r, x + r, y - r * K, x + r, y], ['Z']], ...o })
export function wedge(x, y, r, a, b, o) { const m = Math.max(1, Math.ceil((b - a) / (Math.PI / 4))), d = [['M', x, y], ['L', x + Math.cos(a) * r, y + Math.sin(a) * r]]; for (let k = 0; k < m; k++) { const s = a + (b - a) * k / m, e = a + (b - a) * (k + 1) / m, h = 4 / 3 * Math.tan((e - s) / 4) * r; d.push(['C', x + Math.cos(s) * r - Math.sin(s) * h, y + Math.sin(s) * r + Math.cos(s) * h, x + Math.cos(e) * r + Math.sin(e) * h, y + Math.sin(e) * r - Math.cos(e) * h, x + Math.cos(e) * r, y + Math.sin(e) * r]) } return { d: [...d, ['Z']], ...o } }
export const words = (text, x, y, size, o) => ({ text: String(text), x, y, size, ...o })
export const place = (items, x, y, k = 1) => items.map(i => i.d ? { ...i, width: i.width && i.width * k, dash: i.dash?.map(v => v * k), d: i.d.map(([c, ...v]) => [c, ...v.map((q, j) => q * k + (j % 2 ? y : x))]) } : { ...i, x: i.x * k + x, y: i.y * k + y, size: i.size * k })
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export function toSvg(g, { width, height, css = '' } = {}) {
  const body = g.items.map(i => i.d ? `<path d="${i.d.map(([c, ...v]) => c + v.map(n).join(' ')).join('')}" fill="${i.fill || 'none'}"${i.stroke ? ` stroke="${i.stroke}" stroke-width="${n(i.width ?? 1)}" stroke-linecap="${i.cap || 'round'}" stroke-linejoin="round"` : ''}${i.dash ? ` stroke-dasharray="${i.dash.map(n).join(' ')}"` : ''}${i.opacity !== undefined ? ` opacity="${i.opacity}"` : ''}/>`
    : `<text x="${n(i.x)}" y="${n(i.y)}" font-size="${n(i.size)}" fill="${i.color || '#111'}" font-family="Helvetica,Arial,'Liberation Sans',sans-serif"${i.bold ? ' font-weight="700"' : ''}${i.italic ? ' font-style="italic"' : ''} text-anchor="${i.anchor || 'start'}">${esc(i.text)}</text>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(g.w)} ${n(g.h)}" width="${width ?? n(g.w)}" height="${height ?? n(g.h)}" style="${css}">${body}</svg>`
}
