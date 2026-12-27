// Comments as XFDF, the exchange format shared by Acrobat and PDF-XChange, plus readable summaries.
import { Matrix, Rect, f, pt } from './core.js'
import { listAnnots, addAnnot, setStatus, triples, attachedFile } from './annots.js'
import { parseXml, find, allText, esc } from './xml.js'

// Our own extras; files exported when the app was called ClassDF used another prefix.
const own = (a, k) => a['classdf-' + k] ?? a['folio-' + k]
const TAG = { Text: 'text', Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strikeout', Squiggly: 'squiggly', FreeText: 'freetext', Line: 'line', Square: 'square', Circle: 'circle', Polygon: 'polygon', PolyLine: 'polyline', Ink: 'ink', Caret: 'caret', Stamp: 'stamp', FileAttachment: 'fileattachment' }, TYPE = Object.fromEntries(Object.entries(TAG).map(([a, b]) => [b, a]))
const date = t => t ? 'D:' + new Date(t).toISOString().replace(/\D/g, '').slice(0, 14) + 'Z' : ''
const list = doc => Array.from({ length: doc.count }, (_, i) => i).flatMap(i => { const a = doc.pdf.findPage(i).get('Annots'); return a.isArray() && a.length ? listAnnots(doc, i) : [] }).filter(a => TAG[a.type])

export function exportXfdf(doc) {
  let s = `<?xml version="1.0" encoding="UTF-8"?>\n<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">\n<annots>\n`
  for (const a of list(doc)) {
    const inv = Matrix.invert(doc.page(a.page).getTransform()), P = p => pt(inv, p[0], p[1]).map(f).join(','), R = Rect.transform(a.box ?? a.rect, inv).map(f).join(','), at = { page: a.page, rect: R, name: 'classdf-' + a.id, title: a.author, date: date(a.date), color: a.type === 'FreeText' ? undefined : a.color, opacity: a.opacity < 1 ? f(a.opacity) : undefined, width: a.width, flags: 'print' }; let inner = ''
    if (a.replyTo) { at.inreplyto = 'classdf-' + a.replyTo; if (a.group) at.replyType = 'group' }
    if (a.fill) at['interior-color'] = a.fill; if (a.dash?.length) { at.style = 'dash'; at.dashes = a.dash.join(',') } if (a.cloudy) { at.style = 'cloudy'; at.intensity = 1.5 } if (a.icon) at.icon = a.icon
    if (a.quads) at.coords = a.quads.map(q => [[q[0], q[1]], [q[2], q[1]], [q[0], q[3]], [q[2], q[3]]].map(P).join(',')).join(',')
    if (a.line) { at.start = P(a.line[0]); at.end = P(a.line[1]); at.head = a.ends?.start; at.tail = a.ends?.end }
    if (a.points) inner += `<vertices>${a.points.map(P).join(';')}</vertices>`
    if (a.ink) { inner += `<inklist>${a.ink.map(k => `<gesture>${triples(k).map(P).join(';')}</gesture>`).join('')}</inklist>`; at.width = a.width; if (a.pen === 'marker') at.IT = 'InkHighlight'; const w = a.ink.map(k => triples(k).map(p => f(p[2])).join(' ')); if (new Set(w.join(' ').split(' ')).size > 1) at['classdf-widths'] = w.join(';') }
    if (a.callout) { at.IT = 'FreeTextCallout'; at.callout = a.callout.map(P).join(',') }
    if (a.font) inner += `<defaultappearance>${a.font.color.slice(1).match(/../g).map(h => f(parseInt(h, 16) / 255)).join(' ')} rg /${a.font.name} ${a.font.size} Tf</defaultappearance>`
    if (a.status) at['classdf-status'] = a.status; if (a.measure) at['classdf-measure'] = a.measure; if (a.count !== undefined) at['classdf-count'] = a.count
    s += `<${TAG[a.type]} ${Object.entries(at).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>${a.contents ? `<contents>${esc(a.contents)}</contents>` : ''}${inner}</${TAG[a.type]}>\n`
  }
  return s + '</annots>\n</xfdf>\n'
}

export function importXfdf(doc, text) {
  const root = find(parseXml(text), 'annots'); if (!root) throw new Error('This file has no comments ClassDF can read. It should be an .xfdf file.')
  const ids = new Map(), N = s => (s || '').split(/[,;\s]+/).filter(Boolean).map(Number); let n = 0
  const make = e => {
    const type = TYPE[e.name], a = e.attrs, i = +a.page; if (!type || !(i >= 0 && i < doc.count) || type === 'FileAttachment') return
    const T = doc.page(i).getTransform(), pts = s => { const v = N(s), o = []; for (let k = 0; k + 1 < v.length; k += 2) o.push(pt(T, v[k], v[k + 1])); return o }, rect = Rect.transform(N(a.rect).slice(0, 4), T), text = find(e, 'contents')?.text ?? (find(e, 'contents-richtext') ? allText(find(e, 'contents-richtext')).trim() : '')
    const d = { type, author: a.title || '', contents: text, color: /^#[\da-f]{6}$/i.test(a.color) ? a.color.toLowerCase() : null, opacity: a.opacity ? +a.opacity : 1, width: a.width !== undefined ? +a.width : 1, fill: a['interior-color'] || undefined, dash: a.style === 'dash' ? N(a.dashes || '3,3') : undefined, cloudy: a.style === 'cloudy' || undefined, measure: own(a, 'measure') }
    if (a.inreplyto) { if (!ids.has(a.inreplyto)) return 'wait'; d.replyTo = ids.get(a.inreplyto); d.group = a.replyType === 'group' }
    if (type === 'Text') d.at = [rect[0], rect[1]]
    if (/^(Highlight|Underline|StrikeOut|Squiggly)$/.test(type)) { const q = pts(a.coords); d.rects = []; for (let k = 0; k + 3 < q.length; k += 4) { const x = q.slice(k, k + 4).map(p => p[0]), y = q.slice(k, k + 4).map(p => p[1]); d.rects.push([Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]) } if (!d.rects.length) d.rects = [rect]; delete d.width }
    if (/^(Square|Circle|Caret|Stamp)$/.test(type)) d.rect = rect
    if (type === 'Stamp') { if (own(a, 'count')) d.count = +own(a, 'count'); else d.label = (text || a.icon || 'STAMP').split(' · ')[0] }
    if (type === 'FreeText') { const m = (find(e, 'defaultappearance')?.text || '').match(/([\d.]+) ([\d.]+) ([\d.]+) rg/), z = (find(e, 'defaultappearance')?.text || '').match(/\/(\S+) ([\d.]+) Tf/); d.rect = rect; d.background = d.color; delete d.color; d.width = a.width !== undefined ? +a.width : 0; d.font = { name: /^(TiRo|Cour)$/.test(z?.[1]) ? z[1] : 'Helv', size: +z?.[2] || 12, color: m ? '#' + m.slice(1, 4).map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('') : '#000000' }; if (a.callout) d.callout = pts(a.callout)[0] }
    if (type === 'Line') { d.line = [...pts(a.start), ...pts(a.end)]; d.ends = { start: a.head || 'None', end: a.tail || 'None' }; d.caption = !!d.measure }
    if (/^Poly/.test(type)) d.points = pts(find(e, 'vertices')?.text)
    if (type === 'Ink') { const w = (own(a, 'widths') || '').split(';').map(s => N(s)); d.ink = find(e, 'inklist')?.kids.map((g, k) => pts(g.text).map((p, j) => [...p, w[k]?.[j] ?? d.width])) || []; if (!d.ink.length) return; d.color ??= '#000000'; if (a.IT === 'InkHighlight') d.pen = 'marker' }
    const id = addAnnot(doc, i, d); if (a.name) ids.set(a.name, id); if (own(a, 'status')) setStatus(doc, i, id, own(a, 'status'), d.author); n++
  }
  let left = root.kids; for (let k = 0; k < 6 && left.length; k++) left = left.filter(e => make(e) === 'wait')
  return n
}

const NAME = { Text: 'Note', FreeText: 'Text box', StrikeOut: 'Strikethrough', Square: 'Rectangle', Circle: 'Ellipse', PolyLine: 'Connected lines', Ink: 'Drawing', Caret: 'Insert text', FileAttachment: 'Attached file' }
const nameOf = (a, l) => a.measure ? 'Measurement' : a.count !== undefined ? 'Number' : a.type === 'Caret' && l.some(x => x.group && x.replyTo === a.id) ? 'Replace text' : NAME[a.type] || a.type
export function summarize(doc, format, textOf, { drawings } = {}) {
  const l = list(doc), rows = l.filter(a => !a.replyTo && (drawings || a.contents || !/^(Ink|Line|Square|Circle|Polygon|PolyLine)$/.test(a.type))).map(a => { const g = l.find(x => x.group && x.replyTo === a.id), q = a.quads ? textOf(a.page, a.quads) : g?.quads ? textOf(a.page, g.quads) : ''; return { page: a.page + 1, type: nameOf(a, l), author: a.author, date: a.date ? new Date(a.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '', status: a.status || '', color: a.color || a.font?.color || '#888888', quote: q, text: a.contents, replies: l.filter(x => x.replyTo === a.id && !x.group).map(x => ({ author: x.author, text: x.contents })) } })
  const title = doc.name.replace(/\.pdf$/i, '')
  if (format === 'csv') { const q = s => `"${String(s).replace(/"/g, '""').replace(/^([=+@-])/, "'$1")}"`; return '\ufeff' + [['Page', 'Type', 'Author', 'Date', 'Status', 'Marked text', 'Comment', 'Replies'], ...rows.map(r => [r.page, r.type, r.author, r.date, r.status, r.quote, r.text, r.replies.map(x => `${x.author}: ${x.text}`).join('\n')])].map(r => r.map(q).join()).join('\r\n') + '\r\n' }
  if (format === 'md') return `# Comments on ${title}\n\n` + rows.map(r => `- **Page ${r.page}** · ${r.type}${r.author ? ` · ${r.author}` : ''}${r.status ? ` · ${r.status}` : ''}\n${r.quote ? `  > ${r.quote}\n` : ''}${r.text ? `  ${r.text.replace(/\n/g, '\n  ')}\n` : ''}${r.replies.map(x => `  - ${x.author}: ${x.text}\n`).join('')}`).join('\n')
  let page = 0; return `<!doctype html><meta charset="utf-8"><style>@page{margin:18mm}body{font:10.5pt/1.5 "Segoe UI","Noto Sans",sans-serif;color:#1b1c1d}h1{font-size:18pt;margin:0 0 2pt}h2{font-size:12pt;margin:18pt 0 6pt;border-bottom:.75pt solid #ccc}.c{break-inside:avoid;border-left:3pt solid;padding:2pt 0 2pt 9pt;margin:0 0 9pt}.m{color:#5c6065;font-size:9pt}q{color:#5c6065;font-style:italic}p{margin:2pt 0;white-space:pre-wrap}.r{margin-left:12pt}</style><h1>Comments on ${esc(title)}</h1><div class="m">${rows.length} ${rows.length === 1 ? 'comment' : 'comments'}</div>` + rows.map(r => `${r.page !== page ? `<h2>Page ${page = r.page}</h2>` : ''}<div class="c" style="border-color:${r.color}"><div class="m"><b>${esc(r.type)}</b>${[r.author, r.date, r.status].filter(Boolean).map(x => ' · ' + esc(x)).join('')}</div>${r.quote ? `<p><q>${esc(r.quote)}</q></p>` : ''}${r.text ? `<p>${esc(r.text)}</p>` : ''}${r.replies.map(x => `<p class="r"><b>${esc(x.author)}</b> ${esc(x.text)}</p>`).join('')}</div>`).join('')
}
export { attachedFile }
