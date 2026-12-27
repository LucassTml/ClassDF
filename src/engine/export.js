import { mupdf, Matrix, pageText, plainText, bytesOf, encodeImage } from './core.js'
import { structure, tables, bodySize, pageImages } from './layout.js'
import { eraseText } from './content.js'

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }
const enc = s => new TextEncoder().encode(s)
const tick = (p, n, N) => p?.(n / N)

export const text = (doc, pages) => enc(pages.map(i => plainText(doc, i)).join('\n\n\f\n'))

export function markdown(doc, pages, prog) {
  const body = bodySize(doc), out = []
  pages.forEach((i, n) => { tick(prog, n, pages.length)
    for (const x of structure(doc, i, body, { images: false })) {
      const run = r => { const t = r.text, c = t.trim(); if (!c || x.type === 'heading') return t; const w = r.s.bold && r.s.italic ? '***' : r.s.bold ? '**' : r.s.italic ? '*' : ''; return w ? t.replace(c, () => w + c + w) : t }
      if (x.type === 'table') { const R = x.rows.map(r => '| ' + r.map(c => c.replace(/\|/g, '\\|')).join(' | ') + ' |'); R.splice(1, 0, '|' + x.rows[0].map(() => ' --- |').join('')); out.push(R.join('\n')) }
      else { const s = x.runs.map(run).join('').trim(); out.push(x.type === 'heading' ? '#'.repeat(x.level) + ' ' + s : x.type === 'list' ? (x.ordered ? '1. ' : '- ') + s : s) }
    } })
  return enc(out.join('\n\n').replace(/(^(?:-|\d+\.) .*)\n\n(?=(?:-|\d+\.) )/gm, '$1\n') + '\n')
}

export function html(doc, pages, title, prog) {
  const body = bodySize(doc), out = []
  pages.forEach((i, n) => { tick(prog, n, pages.length); let list = null
    const end = () => { if (list) { out.push(`</${list}>`); list = null } }
    for (const x of structure(doc, i, body)) {
      const inner = x.runs?.map(r => { let s = esc(r.text); if (x.type !== 'heading') { if (r.s.bold) s = `<strong>${s}</strong>`; if (r.s.italic) s = `<em>${s}</em>` } if (r.s.color !== '#000000') s = `<span style="color:${r.s.color}">${s}</span>`; return s }).join('')
      if (x.type === 'list') { const tag = x.ordered ? 'ol' : 'ul'; if (list !== tag) { end(); out.push(`<${tag}>`); list = tag } out.push(`<li>${inner}</li>`); continue }
      end()
      if (x.type === 'table') out.push('<table>' + x.rows.map((r, k) => '<tr>' + r.map(c => k ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('') + '</tr>').join('') + '</table>')
      else if (x.type === 'image') out.push(`<img alt="" style="width:${Math.round(x.bbox[2] - x.bbox[0])}pt" src="data:image/png;base64,${b64(x.png)}">`)
      else out.push(x.type === 'heading' ? `<h${x.level}>${inner}</h${x.level}>` : `<p${x.align === 'center' ? ' style="text-align:center"' : ''}>${inner}</p>`)
    } end() })
  return enc(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>body{max-width:44rem;margin:3rem auto;padding:0 1.5rem;font:16px/1.6 system-ui,sans-serif;color:#1a1a1a}table{border-collapse:collapse;margin:1rem 0}td,th{border:1px solid #ccc;padding:.35rem .6rem;text-align:left}img{max-width:100%}</style></head><body>\n${out.join('\n')}\n</body></html>`)
}

export async function docx(doc, pages, title, prog) {
  const D = await import('docx'), body = bodySize(doc), sections = []
  const font = s => s.family.replace(/[-,](Bold|Italic|Regular|Roman|Oblique|Medium|Semi).*$/i, '').replace(/(PS)?MT$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') || 'Calibri'
  const tally = {}; pages.slice(0, 10).forEach(i => { const t = pageText(doc, i); t.styleOf.forEach(k => { const f = font(t.styles[k]); tally[f] = (tally[f] || 0) + 1 }) }); const main = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Calibri'
  pages.forEach((i, n) => { tick(prog, n, pages.length)
    const b = doc.page(i).getBounds(), W = b[2] - b[0], H = b[3] - b[1], items = structure(doc, i, body), tw = v => Math.round(v * 20)
    const xs = items.map(x => x.bbox[0]), xe = items.map(x => x.bbox[2]), L = Math.max(28, Math.min(W * 0.25, ...xs)), Rm = Math.max(28, Math.min(L * 1.5, W - Math.max(L + 50, ...xe))), kids = []; let prev = null
    for (const x of items) {
      const before = prev ? Math.max(0, Math.min(36, x.y - prev.bbox[3])) : 0; prev = x
      if (x.type === 'table') { const tot = x.widths.reduce((a, c) => a + c, 0), line = { style: D.BorderStyle.SINGLE, size: 4, color: '999999' }; kids.push(new D.Table({ width: { size: tw(tot), type: D.WidthType.DXA }, columnWidths: x.widths.map(tw), borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line }, rows: x.rows.map((r, k) => new D.TableRow({ tableHeader: k === 0, children: r.map((c, q) => new D.TableCell({ width: { size: tw(x.widths[q]), type: D.WidthType.DXA }, margins: { left: 80, right: 80, top: 40, bottom: 40 }, children: [new D.Paragraph({ children: [new D.TextRun({ text: c, bold: k === 0, size: Math.round(body * 2) })] })] })) })) }), new D.Paragraph({ spacing: { before: 0, after: 0 }, children: [] })); continue }
      if (x.type === 'image') { const w = Math.min(x.bbox[2] - x.bbox[0], W - L - Rm), k = w / (x.bbox[2] - x.bbox[0]); kids.push(new D.Paragraph({ spacing: { before: tw(before) }, children: [new D.ImageRun({ type: 'png', data: x.png, transformation: { width: Math.round(w * 96 / 72), height: Math.round((x.bbox[3] - x.bbox[1]) * k * 96 / 72) } })] })); continue }
      kids.push(new D.Paragraph({ spacing: { before: tw(before), after: 0 }, alignment: x.align === 'center' ? D.AlignmentType.CENTER : undefined, ...(x.type === 'heading' ? { heading: D.HeadingLevel['HEADING_' + x.level] } : {}), ...(x.type === 'list' ? x.ordered ? { numbering: { reference: 'n', level: 0 } } : { bullet: { level: 0 } } : {}), children: x.runs.map(r => new D.TextRun({ text: r.text, bold: r.s.bold, italics: r.s.italic, color: r.s.color.slice(1), size: Math.max(2, Math.round(r.s.size * 2)), font: font(r.s) })) }))
    }
    sections.push({ properties: { page: { size: { width: tw(Math.min(W, H)), height: tw(Math.max(W, H)), orientation: W > H ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: { left: tw(L), right: tw(Rm), top: tw(40), bottom: tw(36) } } }, children: kids.length ? kids : [new D.Paragraph('')] })
  })
  const d = new D.Document({ title, styles: { default: { document: { run: { font: main, size: Math.round(body * 2) } } } }, numbering: { config: [{ reference: 'n', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: D.AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] }, sections })
  return new Uint8Array(await (await D.Packer.toBlob(d)).arrayBuffer())
}

export async function xlsx(doc, pages, prog) {
  const X = (await import('exceljs')).default, wb = new X.Workbook(); let n = 0
  const val = s => { const c = s.replace(/[\s,]/g, ''); if (/^[-+(]?[$€£]?\d[\d.]*\)?$/.test(c) && (c.match(/\./g)?.length ?? 0) < 2 && !/^0\d/.test(c)) return +c.replace(/[$€£()]/g, '') * (/^\(/.test(c) ? -1 : 1); if (/^[-+]?\d+(\.\d+)?%$/.test(c)) return parseFloat(c) / 100; return s }
  pages.forEach((i, k) => { tick(prog, k, pages.length); for (const t of tables(doc, i)) { const ws = wb.addWorksheet(`Page ${i + 1} table ${++n}`.slice(0, 31)); t.rows.forEach((r, q) => { const row = ws.addRow(r.map(val)); row.eachCell((c, m) => { if (/%$/.test(r[m - 1])) c.numFmt = '0.##%' }); if (!q) row.font = { bold: true } }); ws.columns.forEach((c, q) => { c.width = Math.max(8, Math.min(60, Math.max(...t.rows.map(r => r[q]?.length ?? 0)) + 2)) }) } })
  if (!n) pages.forEach(i => { const ws = wb.addWorksheet(`Page ${i + 1}`); plainText(doc, i).split('\n').forEach(l => l.trim() && ws.addRow([l])); ws.getColumn(1).width = 90 })
  return { bytes: new Uint8Array(await wb.xlsx.writeBuffer()), tables: n }
}

// Each page becomes a slide: a text-free picture behind editable text boxes.
export async function pptx(doc, pages, prog) {
  const P = (await import('pptxgenjs')).default, p = new P(), { Doc } = await import('./core.js'), tmp = new Doc('x', doc.clone(), 'x')
  const b0 = doc.page(pages[0]).getBounds(), W = (b0[2] - b0[0]) / 72, H = (b0[3] - b0[1]) / 72
  p.defineLayout({ name: 'P', width: W, height: H }); p.layout = 'P'
  for (const [k, i] of pages.entries()) { tick(prog, k, pages.length)
    const t = pageText(doc, i), s = p.addSlide(), b = doc.page(i).getBounds(), z = Math.min(W * 72 / (b[2] - b[0]), H * 72 / (b[3] - b[1]))
    tmp.op('strip', [i], () => eraseText(tmp, i, t.lines.map(l => l.bbox)))
    s.background = { data: 'image/png;base64,' + b64(encodeImage(tmp, i, { dpi: 144 })) }
    for (const l of t.lines) { const runs = []; for (let q = l.start; q < l.end; q++) { const st = t.styles[t.styleOf[q]], r = runs.at(-1); if (r && r.st === st) r.text += t.chars[q]; else runs.push({ text: t.chars[q], st }) } if (!runs.some(r => r.text.trim())) continue
      const a = Math.atan2(l.dir[1], l.dir[0]) * 180 / Math.PI
      s.addText(runs.map(r => ({ text: r.text, options: { fontSize: +(r.st.size * z).toFixed(1), bold: r.st.bold, italic: r.st.italic, color: r.st.color.slice(1), fontFace: r.st.family.replace(/-.*$/, '').replace(/(PS)?MT$/, '') } })), { x: l.bbox[0] * z / 72, y: l.bbox[1] * z / 72, w: (l.bbox[2] - l.bbox[0]) * z / 72 * 1.06 + 0.05, h: (l.bbox[3] - l.bbox[1]) * z / 72, margin: 0, wrap: false, valign: 'middle', rotate: Math.round(a + 360) % 360 }) }
  }
  return new Uint8Array(await p.write({ outputType: 'arraybuffer' }))
}

export function svg(doc, i) { const b = new mupdf.Buffer(), w = new mupdf.DocumentWriter(b, 'svg', 'text=path'), p = doc.page(i), d = w.beginPage(p.getBounds()); p.run(d, Matrix.identity); d.close(); w.endPage(); w.close(); return bytesOf(b) }
export function extractImages(doc, pages, prog) { const out = []; pages.forEach((i, n) => { tick(prog, n, pages.length); pageImages(doc, i).forEach((m, k) => out.push({ name: `page-${i + 1}-image-${k + 1}.png`, bytes: m.png })) }); return out }
