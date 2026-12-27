// Opens Xournal++ (.xopp) and Xournal (.xoj) notes. Strokes stay editable ink, with their pressure.
import { mupdf, openPDF, bytesOf, SAVE, Doc } from './core.js'
import { parseXml, find } from './xml.js'
import { addAnnot } from './annots.js'
import { setPaper } from './paper.js'
import { blank, graft } from './pages.js'

const COLORS = { black: '#000000', blue: '#3333cc', red: '#ff0000', green: '#008000', gray: '#808080', lightblue: '#00c0ff', lightgreen: '#00ff00', magenta: '#ff00ff', orange: '#ff8000', yellow: '#ffff00', white: '#ffffff', pink: '#ffc0d4' }
const colorOf = (s, d = '#000000') => !s ? d : /^#[\da-f]{6}/i.test(s) ? s.slice(0, 7).toLowerCase() : COLORS[s] ?? d, alphaOf = s => /^#[\da-f]{8}$/i.test(s || '') ? parseInt(s.slice(7), 16) / 255 : 1
const b64 = s => Uint8Array.from(atob(s.replace(/\s+/g, '')), c => c.charCodeAt(0))
const PAPER = { lined: ['margin', 24], ruled: ['ruled', 24], graph: ['grid', 14.17], dotted: ['dots', 14.17], isodotted: ['iso', 14.17], isograph: ['iso', 14.17], staves: ['music', 20] }

export async function readXopp(bytes) {
  let raw = bytes; if (bytes[0] === 0x1f && bytes[1] === 0x8b) raw = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  const root = find(parseXml(new TextDecoder().decode(raw)), 'xournal'); if (!root) throw new Error('This is not a Xournal++ file.')
  return root.kids.filter(k => k.name === 'page')
}
// The PDF the notes were written on, if any. It lives in a separate file.
export const xoppPdf = pages => { for (const p of pages) { const b = p.kids.find(k => k.name === 'background'); if (b?.attrs.type === 'pdf' && b.attrs.filename) return b.attrs } return null }

export function fromXopp(pages, base) {
  const pdf = new mupdf.PDFDocument(), src = base && openPDF(base)
  for (const p of pages) {
    const b = p.kids.find(k => k.name === 'background'), no = b?.attrs.type === 'pdf' ? +b.attrs.pageno - 1 : -1
    if (src && no >= 0 && no < src.countPages()) graft(pdf, openPDF(bytesOf(src.saveToBuffer(''))), [no]); else blank(pdf, -1, +p.attrs.width || 595.28, +p.attrs.height || 841.89)
  }
  const doc = new Doc(0, pdf, 'x')
  doc.op('Import', null, () => pages.forEach((p, i) => {
    const b = p.kids.find(k => k.name === 'background')
    if (b?.attrs.type === 'solid') { const [kind, gap] = PAPER[(b.attrs.style || 'plain').toLowerCase()] ?? ['plain', 0], color = colorOf(b.attrs.color, '#ffffff'); if (kind !== 'plain' || color !== '#ffffff') setPaper(doc, i, { kind, gap, color, line: '#bcd4ea' }) }
    for (const layer of p.kids.filter(k => k.name === 'layer')) for (const e of layer.kids) {
      const a = e.attrs
      if (e.name === 'stroke') {
        const v = e.text.trim().split(/\s+/).map(Number), w = (a.width || '1').trim().split(/\s+/).map(Number), pts = []; for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1], w[k / 2 + 1] ?? w.at(k / 2 > 0 && w.length > 1 ? -1 : 0)])
        if (pts.length < 1 || pts.some(q => q.some(n => !Number.isFinite(n)))) continue
        const mark = a.tool === 'highlighter'; addAnnot(doc, i, { type: 'Ink', ink: [pts], color: a.tool === 'eraser' ? '#ffffff' : colorOf(a.color), opacity: mark ? 0.5 : alphaOf(a.color), pen: mark ? 'marker' : undefined, dash: /dash|dot/.test(a.style || '') ? [w[0] * 4, w[0] * 3] : undefined })
      } else if (e.name === 'text') {
        const size = +a.size || 12, lines = e.text.split('\n'), x = +a.x, y = +a.y, W = Math.max(...lines.map(l => l.length)) * size * 0.62 + 10
        addAnnot(doc, i, { type: 'FreeText', rect: [x, y, x + W, y + lines.length * size * 1.3 + 4], contents: e.text, font: { name: /serif|times/i.test(a.font) && !/sans/i.test(a.font) ? 'TiRo' : /mono|courier/i.test(a.font) ? 'Cour' : 'Helv', size, color: colorOf(a.color) }, background: null })
      } else if (e.name === 'image' || e.name === 'teximage') {
        const r = [+a.left, +a.top, +a.right, +a.bottom]; let img = b64(e.text); try {
          if (img[0] === 0x25 && img[1] === 0x50) img = openPDF(img).loadPage(0).toPixmap(mupdf.Matrix.scale(4, 4), mupdf.ColorSpace.DeviceRGB, true).asPNG().slice() // LaTeX formulas are small PDFs
          addAnnot(doc, i, { type: 'Stamp', rect: r, image: img, contents: a.text || 'Image' })
        } catch { }
      }
    }
  }))
  return bytesOf(doc.clone().saveToBuffer(SAVE))
}
