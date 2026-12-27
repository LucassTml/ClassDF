// Turn positioned text into a document: headings, paragraphs, lists, tables, images.
import { mupdf, pageText, union } from './core.js'

export function bodySize(doc) { const h = new Map(); for (let i = 0; i < Math.min(doc.count, 12); i++) { const t = pageText(doc, i); t.styleOf.forEach(s => { const z = Math.round(t.styles[s].size * 2) / 2; h.set(z, (h.get(z) ?? 0) + 1) }) } return [...h].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11 }

// Split each visual row into cells at wide gaps.
function rows(t) {
  const segs = []
  for (const l of t.lines) {
    if (Math.abs(l.dir[0]) < 0.99) continue
    let s = l.start, r = null
    const size = t.styles[t.styleOf[l.start]].size, flush = e => { const text = t.chars.slice(s, e).join('').trim(); if (text && r) segs.push({ text, bbox: r, a: s, b: e, size, block: l.block }); r = null }
    for (let k = l.start; k < l.end; k++) {
      const q = t.quads.subarray(k * 4, k * 4 + 4)
      if (/\s/.test(t.chars[k])) { if (q[2] - q[0] > size * 1.6) { flush(k); s = k + 1 } continue }
      if (r && q[0] - r[2] > size * 1.1) { flush(k); s = k }
      r = union(r, q)
    }
    flush(l.end)
  }
  segs.sort((a, b) => a.bbox[1] - b.bbox[1])
  const out = []
  for (const g of segs) { const c = (g.bbox[1] + g.bbox[3]) / 2, r = out.findLast(r => c > r.y0 && c < r.y1); if (r) { r.cells.push(g); r.y0 = Math.min(r.y0, g.bbox[1]); r.y1 = Math.max(r.y1, g.bbox[3]) } else out.push({ y0: g.bbox[1], y1: g.bbox[3], cells: [g] }) }
  out.forEach(r => r.cells.sort((a, b) => a.bbox[0] - b.bbox[0]))
  return out.sort((a, b) => a.y0 - b.y0)
}

function ruleLines(doc, i) {
  const v = [], h = []
  const box = (path, m) => { let last = null, first = null; const P = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], seg = (a, b) => { if (Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) > 5) v.push([a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1])]); if (Math.abs(a[1] - b[1]) < 1 && Math.abs(a[0] - b[0]) > 8) h.push([a[1], Math.min(a[0], b[0]), Math.max(a[0], b[0])]) }
    path.walk({ moveTo(x, y) { first = last = P(x, y) }, lineTo(x, y) { const p = P(x, y); seg(last, p); last = p }, curveTo(a, b, c, d, x, y) { last = P(x, y) }, closePath() { if (first && last) seg(last, first) } }) }
  const dev = new mupdf.Device({ strokePath: (p, s, m) => box(p, m), fillPath: (p, e, m) => box(p, m) })
  doc.page(i).runPageContents(dev, mupdf.Matrix.identity); dev.close()
  return { v, h }
}

export function tables(doc, i) {
  const t = pageText(doc, i), rs = rows(t), { v, h } = ruleLines(doc, i), found = []
  // Ruled tables: cluster vertical lines, then drop text into the grid.
  const uniq = a => a.sort((x, y) => x - y).filter((x, k, z) => !k || x - z[k - 1] > 3)
  const groups = []
  for (const l of [...v].sort((a, b) => a[1] - b[1])) { const g = groups.find(g => l[1] <= g.y1 + 4 && l[2] >= g.y0 - 4); if (g) { g.x.push(l[0]); g.y0 = Math.min(g.y0, l[1]); g.y1 = Math.max(g.y1, l[2]) } else groups.push({ x: [l[0]], y0: l[1], y1: l[2] }) }
  for (const g of groups) {
    const xs = uniq(g.x); if (xs.length < 3) continue
    const ys = uniq(h.filter(l => l[0] >= g.y0 - 3 && l[0] <= g.y1 + 3 && l[1] < xs.at(-1) && l[2] > xs[0]).map(l => l[0])); if (ys.length < 3) continue
    const grid = Array.from({ length: ys.length - 1 }, () => Array(xs.length - 1).fill('')); let n = 0; const used = new Set()
    for (let k = 0; k < t.chars.length; k++) { const cx = (t.quads[k * 4] + t.quads[k * 4 + 2]) / 2, cy = (t.quads[k * 4 + 1] + t.quads[k * 4 + 3]) / 2, c = xs.findLastIndex(x => x <= cx), r = ys.findLastIndex(y => y <= cy); if (r >= 0 && r < grid.length && c >= 0 && c < xs.length - 1) { grid[r][c] += t.chars[k]; used.add(k); if (/\S/.test(t.chars[k])) n++; if (t.lines.some(l => l.end === k + 1)) grid[r][c] += ' ' } }
    if (n) found.push({ bbox: [xs[0], ys[0], xs.at(-1), ys.at(-1)], rows: grid.map(r => r.map(c => c.replace(/\s+/g, ' ').trim())), widths: xs.slice(1).map((x, k) => x - xs[k]), used })
  }
  // Unruled tables: three or more consecutive rows whose cells line up.
  let run = []
  const close = () => {
    if (run.length >= 3) {
      // The fullest rows define the columns; tighter rows are then split to match.
      const most = Math.max(...run.map(r => r.cells.length)), cols = []
      for (const r of run) if (r.cells.length === most) for (const c of r.cells) { const k = cols.find(o => c.bbox[0] < o[1] + 2 && c.bbox[2] > o[0] - 2); if (k) { k[0] = Math.min(k[0], c.bbox[0]); k[1] = Math.max(k[1], c.bbox[2]) } else cols.push([c.bbox[0], c.bbox[2]]) }
      cols.sort((a, b) => a[0] - b[0])
      const used = new Set(), g = run.map(r => {
        const o = Array(cols.length).fill('')
        for (const c of r.cells) for (let k = c.a; k < c.b;) {
          if (/\s/.test(t.chars[k])) { k++; continue }
          let e = k, w = ''; while (e < c.b && !/\s/.test(t.chars[e])) { used.add(e); w += t.chars[e++] }
          const x0 = t.quads[k * 4], x1 = t.quads[(e - 1) * 4 + 2]; let q = cols.findIndex(z => x0 < z[1] && x1 > z[0]); if (q < 0) q = Math.max(0, cols.findLastIndex(z => z[0] <= x0 + 3))
          o[q] = (o[q] + ' ' + w).trim(); k = e
        }
        return o
      })
      const filled = g.filter(r => r.filter(Boolean).length >= Math.max(2, cols.length * 0.6)).length
      if (cols.length >= 2 && filled >= run.length * 0.7) found.push({ bbox: [cols[0][0], run[0].y0, cols.at(-1)[1], run.at(-1).y1], rows: g, widths: cols.map((c, k) => (cols[k + 1]?.[0] ?? c[1] + 8) - c[0]), used })
    }
    run = []
  }
  for (const r of rs) {
    if (found.some(f => r.y0 < f.bbox[3] && r.y1 > f.bbox[1])) { close(); continue }
    const avg = r.cells.reduce((s, c) => s + c.text.length, 0) / r.cells.length
    if (r.cells.length >= 2 && avg < 42 && (!run.length || r.y0 - run.at(-1).y1 < (r.y1 - r.y0) * 2)) run.push(r); else close()
  }
  close()
  return found.sort((a, b) => a.bbox[1] - b.bbox[1])
}

export function pageImages(doc, i) {
  const out = [], st = doc.page(i).toStructuredText('preserve-images')
  st.walk({ onImageBlock(bbox, m, image) { try { const w = image.getWidth(), h = image.getHeight(); if (w < 8 || h < 8) return; const mask = image.getMask(), p = image.toPixmap(); let q = p; if (p.getColorSpace() && !p.getColorSpace().isRGB() && !p.getColorSpace().isGray()) q = p.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, true); out.push({ bbox, w, h, png: q.asPNG().slice(), masked: !!mask }); if (q !== p) q.destroy(); p.destroy() } catch {} } })
  st.destroy(); return out
}

const BULLET = /^\s*([•◦▪‣●○■–—-]|\d{1,3}[.)]|[a-z][.)])\s+/
export function structure(doc, i, body, { images = true } = {}) {
  const t = pageText(doc, i), tb = tables(doc, i), inTable = new Set(); tb.forEach(x => x.used.forEach(k => inTable.add(k)))
  const items = tb.map(x => ({ type: 'table', y: x.bbox[1], x: x.bbox[0], bbox: x.bbox, rows: x.rows, widths: x.widths }))
  const W = doc.page(i).getBounds()[2]
  for (const b of t.blocks) {
    let para = null
    const flush = () => { if (para && para.runs.some(r => r.text.trim())) items.push(para); para = null }
    b.lines.forEach((li, n) => {
      const l = t.lines[li]; if (inTable.has(l.start)) { flush(); return }
      const text = t.chars.slice(l.start, l.end).join(''); if (!text.trim()) return
      const bullet = text.match(BULLET), size = t.styles[t.styleOf[l.start]].size
      const prev = b.lines[n - 1] !== undefined && t.lines[b.lines[n - 1]], w0 = (() => { let k = l.start; while (k < l.end && !/\s/.test(t.chars[k])) k++; return t.quads[Math.max(l.start, k - 1) * 4 + 2] - t.quads[l.start * 4] })()
      const short = prev && prev.bbox[2] + w0 + size * 0.3 < b.bbox[2] - 2
      if (!para || bullet || short || Math.abs(size - para.size) > 1) {
        flush(); const mid = Math.abs((l.bbox[0] + l.bbox[2]) / 2 - W / 2) < 4 && l.bbox[0] > W * 0.18
        const st = t.styles[t.styleOf[l.start]], ratio = size / body
        const level = ratio > 1.7 ? 1 : ratio > 1.3 ? 2 : ratio > 1.12 ? 3 : 0
        para = { type: bullet ? 'list' : level && text.length < 160 ? 'heading' : 'para', level, ordered: bullet && /\d|[a-z]/.test(bullet[1]), y: l.bbox[1], x: l.bbox[0], bbox: [...l.bbox], size, align: mid ? 'center' : 'left', runs: [], bold: st.bold }
      } else { const last = para.runs.at(-1); if (last) last.text = last.text.replace(/[\s\u00ad]*$/, m => /\u00ad/.test(m) ? '' : ' ') }
      let skip = bullet && para.runs.length === 0 ? bullet[0].length : 0
      for (let k = l.start; k < l.end; k++) { if (skip-- > 0) continue; const s = t.styles[t.styleOf[k]], r = para.runs.at(-1); if (r && r.s === s) r.text += t.chars[k]; else para.runs.push({ text: t.chars[k], s }) }
      para.bbox = union(para.bbox, l.bbox)
    })
    flush()
  }
  if (images) pageImages(doc, i).forEach(m => items.push({ type: 'image', y: m.bbox[1], x: m.bbox[0], ...m }))
  // Keep MuPDF's reading order for text; slot tables and images in by position.
  const text = items.filter(x => !/table|image/.test(x.type)), rest = items.filter(x => /table|image/.test(x.type))
  for (const r of rest) { let at = text.findIndex(x => x.y >= r.y - 2 && x.x < r.bbox[2] && x.bbox[2] > r.bbox[0]); if (at < 0) at = text.findIndex(x => x.y >= r.y); text.splice(at < 0 ? text.length : at, 0, r) }
  return text
}
