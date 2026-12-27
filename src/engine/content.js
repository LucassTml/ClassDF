// Page content: fonts, text layout, text replacement, images, stamps.
import { mupdf, Matrix, Rect, f, mtx, pt, rgb, hex, union, pageText, tag } from './core.js'
import { operations, nums, splice } from './stream.js'

const enc = new TextEncoder()
let fontProvider = () => null
// provider({family,bold,italic,serif,mono}) → Uint8Array of a system font, or null
export const setFontProvider = fn => { fontProvider = fn }

export function resources(doc, i, kind) {
  const page = doc.pdf.findPage(i)
  let res = page.getInheritable('Resources')
  if (!res.isDictionary()) { page.put('Resources', {}); res = page.get('Resources') }
  if (!kind) return res
  if (!res.get(kind).isDictionary()) res.put(kind, {})
  return res.get(kind)
}

export function streams(doc, i) {
  const c = doc.pdf.findPage(i).get('Contents')
  if (c.isStream()) return [c]
  const out = []
  if (c.isArray()) c.forEach(s => { if (s.isStream()) out.push(s) })
  return out
}

// Add a content stream after (or before) the page's own, isolated from its graphics state.
export function appendContent(doc, i, text, { behind = false, kind } = {}) {
  const page = doc.pdf.findPage(i), own = streams(doc, i), pdf = doc.pdf
  const wrapped = own.length && own[0].get(tag(own[0], 'Wrap')).isName()
  const list = pdf.newArray()
  const add = (s, d) => pdf.addStream(enc.encode(s), d)
  const mine = add(`q\n${text}\nQ\n`, kind ? { CdfKind: pdf.newName(kind) } : {})
  if (behind) list.push(mine)
  if (!wrapped) { list.push(add('q\n', { CdfWrap: pdf.newName('Open') })) }
  own.forEach(s => list.push(s))
  if (!wrapped) list.push(add('\nQ\n', { CdfWrap: pdf.newName('Close') }))
  if (!behind) list.push(mine)
  // keep a behind-stream from hiding the wrap marker
  if (behind) mine.put(tag(mine, 'Wrap'), pdf.newName('Open'))
  page.put('Contents', list)
}

export function removeKind(doc, i, kind) {
  const own = streams(doc, i), keep = own.filter(s => !(s.get(tag(s, 'Kind')).isName() && s.get(tag(s, 'Kind')).asName() === kind))
  if (keep.length === own.length) return false
  const arr = doc.pdf.newArray(); keep.forEach(s => arr.push(s))
  if (keep[0] && !keep[0].get(tag(keep[0], 'Wrap')).isName()) keep[0].put(tag(keep[0], 'Wrap'), doc.pdf.newName('Open'))
  doc.pdf.findPage(i).put('Contents', arr)
  return true
}

/* ---------- fonts ---------- */

// Subset fonts often lack a usable character map, so learn unicode→glyph from what the page draws.
function drawnGlyphs(doc, i) {
  const page = doc.page(i)
  if (page._glyphs) return page._glyphs
  const maps = {}
  const see = (t) => t.walk({ showGlyph(font, trm, g, u) { if (u > 0 && g >= 0) { const m = maps[font.getName()] ??= { font, map: new Map() }; if (!m.map.has(u)) m.map.set(u, g) } } })
  const dev = new mupdf.Device({ fillText: see, strokeText: see, clipText: see, clipStrokeText: see, ignoreText: see })
  page.runPageContents(dev, Matrix.identity); dev.close()
  return page._glyphs = maps
}

const base14 = s => s.mono ? 'Courier' + (s.bold ? s.italic ? '-BoldOblique' : '-Bold' : s.italic ? '-Oblique' : '')
  : s.serif ? 'Times-' + (s.bold ? s.italic ? 'BoldItalic' : 'Bold' : s.italic ? 'Italic' : 'Roman')
  : 'Helvetica' + (s.bold ? s.italic ? '-BoldOblique' : '-Bold' : s.italic ? '-Oblique' : '')

const fontMemo = new Map()
function systemFace(style) {
  const family = (style.family || '').replace(/^[A-Z]{6}\+/, '')
  const key = [family, style.bold, style.italic, style.serif, style.mono].join('|')
  if (!fontMemo.has(key)) {
    let font = null
    if (family && !/^(Helvetica|Times|Courier)(-|$)/.test(family)) try { const b = fontProvider({ ...style, family }); if (b) font = new mupdf.Font(family.replace(/[^\w-]/g, ''), b) } catch {}
    fontMemo.set(key, font ?? new mupdf.Font(base14(style)))
  }
  return fontMemo.get(key)
}
let chain
// First installed face that can draw this character, for scripts the chosen font does not cover.
function fallbackFace(u) {
  chain ??= ['Segoe UI', 'Segoe UI Symbol', 'Microsoft YaHei', 'Yu Gothic', 'Malgun Gothic', 'Nirmala UI', 'Arial', 'Noto Sans', 'DejaVu Sans', 'Noto Sans CJK SC', 'Source Han Sans CN', 'WenQuanYi Micro Hei', 'Noto Sans Symbols2', 'Noto Sans Arabic', 'Noto Sans Hebrew', 'Noto Sans Devanagari', 'Noto Sans Thai', 'Liberation Sans', 'FreeSans'].map(family => ({ family }))
  for (const c of chain) { if (c.font === undefined) try { const b = fontProvider({ family: c.family }); c.font = b ? new mupdf.Font(c.family.replace(/ /g, ''), b) : null } catch { c.font = null } if (c.font?.encodeCharacter(u)) return c }
  return null
}

function toUnicode(pairs) {
  const h4 = n => n.toString(16).padStart(4, '0')
  const uni = u => u > 0xffff ? h4(0xd800 + ((u - 0x10000) >> 10)) + h4(0xdc00 + ((u - 0x10000) & 0x3ff)) : h4(u)
  let s = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /F def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n'
  for (let k = 0; k < pairs.length; k += 100) { const c = pairs.slice(k, k + 100); s += `${c.length} beginbfchar\n${c.map(([u, g]) => `<${h4(g)}> <${uni(u)}>`).join('\n')}\nendbfchar\n` }
  return s + 'endcmap end end'
}

// Resolve a style to something that can draw `text` on this page.
function face(doc, i, style, text) {
  const need = [...new Set(text)].map(c => c.codePointAt(0)).filter(u => u > 31)
  if (style.font) {
    const d = drawnGlyphs(doc, i)[style.font]
    if (d) {
      const map = new Map(d.map)
      for (const u of need) if (!map.has(u)) { const g = d.font.encodeCharacter(u); if (g) map.set(u, g) }
      if (need.every(u => map.has(u) || u === 32 || u === 160)) return { font: d.font, map, key: 'o:' + style.font + (/^[A-Z]{6}\+/.test(style.font) ? '' : '@' + i), original: true }
    }
  }
  const font = systemFace(style)
  return { font, map: null, key: 's:' + font.getName() + base14(style) }
}
function glyph(face, u) {
  if (face.map) return face.map.get(u) ?? 0
  return face.font.encodeCharacter(u)
}
function register(doc, i, face, used) {
  let e = doc.fontRefs.get(face.key)
  if (!e) {
    e = { ref: doc.pdf.addFont(face.font), pairs: new Map() }
    e.name = 'Fo' + e.ref.asIndirect(); doc.fontRefs.set(face.key, e); doc.fontsAdded = true
  }
  let grew = false
  for (const [u, g] of used) if (!e.pairs.has(g)) { e.pairs.set(g, u); grew = true }
  if (grew) e.ref.put('ToUnicode', doc.pdf.addStream(enc.encode(toUnicode([...e.pairs].map(([g, u]) => [u, g]))), {}))
  resources(doc, i, 'Font').put(e.name, e.ref)
  return e.name
}

/* ---------- text layout ---------- */

// runs: [{text, font?, family, size, color, bold, italic, underline}] — '\n' forces a break.
function layout(doc, i, runs, width) {
  const cells = []
  for (const r of runs) {
    if (!r.text) continue
    const fc = face(doc, i, r, r.text.replace(/\n/g, ''))
    for (const c of r.text) {
      const u = c.codePointAt(0)
      if (c === '\n') { cells.push({ br: true, r }); continue }
      let g = glyph(fc, u), use = fc
      if (!g && u !== 32 && u !== 160) { const fb = fallbackFace(u); if (fb) { g = fb.font.encodeCharacter(u); use = { font: fb.font, map: null, key: 'f:' + fb.family } } }
      const sp = u === 32 || u === 160
      let w = g || !sp ? use.font.advanceGlyph(g, 0) * r.size : 0
      if (sp && !(w > 0)) w = r.size * 0.26
      cells.push({ u, g, w, r, fc: use, sp: u === 32 })
    }
  }
  const lines = []; let cur = [], w = 0, lastSp = -1
  const push = (cs, hard) => { while (cs.length && cs.at(-1).sp) cs.pop(); lines.push({ cells: cs, hard, w: cs.reduce((s, c) => s + c.w, 0) }) }
  for (const c of cells) {
    if (c.br) { push(cur, true); cur = []; w = 0; lastSp = -1; if (!cur.length) lines.at(-1).size = c.r.size; continue }
    if (width && w + c.w > width + 0.6 && !c.sp && cur.length) {
      if (lastSp >= 0) { const rest = cur.slice(lastSp + 1); push(cur.slice(0, lastSp), false); cur = rest }
      else { push(cur, false); cur = [] }
      w = cur.reduce((s, x) => s + x.w, 0); lastSp = cur.findLastIndex(x => x.sp)
    }
    cur.push(c); w += c.w; if (c.sp) lastSp = cur.length - 1
  }
  push(cur, true)
  return lines
}

// Paint laid-out lines. origin is the first baseline in page space; dir is the writing direction.
function paint(doc, i, lines, { origin, dir = [1, 0], leading, width, align = 'left', opacity = 1 }) {
  const inv = Matrix.invert(doc.page(i).getTransform()), [dx, dy] = dir
  let s = opacity < 1 ? `/${gstate(doc, i, opacity)} gs\n` : '', n = 0, deco = ''
  for (const ln of lines) {
    const slack = (width ?? 0) - ln.w
    let x = align === 'center' ? slack / 2 : align === 'right' ? slack : 0
    const gaps = ln.cells.filter(c => c.sp).length
    const extra = align === 'justify' && !ln.hard && gaps && slack > 0 ? slack / gaps : 0
    const down = n * leading
    for (let k = 0; k < ln.cells.length;) {
      const a = ln.cells[k]; let e = k, w = 0, tj = '', hexs = ''
      const used = new Map()
      while (e < ln.cells.length && ln.cells[e].r === a.r && ln.cells[e].fc.key === a.fc.key) {
        const c = ln.cells[e]
        if (c.sp && (extra || !c.g)) { tj += (hexs ? `<${hexs}>` : '') + f(-(c.w + extra) / a.r.size * 1000) + ' '; hexs = '' }
        else { hexs += c.g.toString(16).padStart(4, '0'); used.set(c.u, c.g) }
        w += c.w + (c.sp ? extra : 0); e++
      }
      if (hexs) tj += `<${hexs}>`
      const name = register(doc, i, a.fc, used)
      const ox = origin[0] + dx * x - dy * down, oy = origin[1] + dy * x + dx * down
      const m = Matrix.concat([dx, dy, dy, -dx, ox, oy], inv)
      s += `BT ${rgb(a.r.color ?? '#000000').map(f).join(' ')} rg /${name} ${f(a.r.size)} Tf ${mtx(m)} Tm [${tj}] TJ ET\n`
      if (a.r.underline) { const y = a.r.size * 0.12, p = pt(inv, ox - dy * y, oy + dx * y), q = pt(inv, ox + dx * w - dy * y, oy + dy * w + dx * y); deco += `${rgb(a.r.color ?? '#000000').map(f).join(' ')} RG ${f(a.r.size * 0.05)} w ${f(p[0])} ${f(p[1])} m ${f(q[0])} ${f(q[1])} l S\n` }
      x += w; k = e
    }
    n++
  }
  return s + deco
}

function gstate(doc, i, a) {
  const name = 'FoA' + Math.round(a * 1000)
  resources(doc, i, 'ExtGState').put(name, { ca: a, CA: a })
  return name
}

/* ---------- editable text ---------- */

export function textBlocks(doc, i) {
  const t = pageText(doc, i)
  return t.blocks.map((b, ix) => {
    const ls = b.lines.map(k => t.lines[k]), rights = ls.map(l => l.bbox[2]), W = b.bbox[2] - b.bbox[0]
    const runs = []
    const push = (text, s) => { const l = runs.at(-1); if (l && l.s === s) l.text += text; else runs.push({ text, s }) }
    ls.forEach((l, n) => {
      let end = l.end; while (end > l.start && /\s/.test(t.chars[end - 1])) end--
      for (let k = l.start; k < end; k++) push(t.chars[k], t.styleOf[k])
      const nx = ls[n + 1]; if (!nx) return
      // If the next line's first word would have fit here, the break was deliberate.
      let k = nx.start; while (k < nx.end && !/\s/.test(t.chars[k])) k++
      const word = t.quads[(k - 1) * 4 + 2] - t.quads[nx.start * 4]
      const hard = l.bbox[2] + word + t.styles[t.styleOf[l.start]].size * 0.3 < b.bbox[2] - 1 || Math.abs(nx.bbox[1] - l.bbox[1]) < 1
      push(hard ? '\n' : ' ', t.styleOf[Math.max(l.start, end - 1)])
    })
    const lefts = ls.map(l => l.bbox[0]), sp = a => Math.max(...a) - Math.min(...a)
    const inner = ls.slice(0, -1), mids = ls.map(l => (l.bbox[0] + l.bbox[2]) / 2)
    let align = 'left'
    if (ls.length > 1) {
      if (sp(lefts) < 2) align = inner.length > 1 && sp(inner.map(l => l.bbox[2])) < 1.5 ? 'justify' : 'left'
      else if (sp(rights) < 2) align = 'right'
      else if (sp(mids) < 2) align = 'center'
    }
    const first = ls[0], st = t.styles[t.styleOf[first.start]]
    const base = l => [t.origins[l.start * 2], t.origins[l.start * 2 + 1]]
    const d = first.dir, o0 = base(first), o1 = ls[1] && base(ls[1])
    const lead = o1 ? (o1[0] - o0[0]) * -d[1] + (o1[1] - o0[1]) * d[0] : 0
    return { id: ix, bbox: b.bbox, dir: d, origin: align === 'left' || align === 'justify' ? [d[0] === 1 ? b.bbox[0] : o0[0], o0[1]] : [b.bbox[0], o0[1]], leading: lead > st.size * 0.7 ? lead : st.size * 1.2, align, width: W, lines: ls.map(l => l.bbox), runs: runs.map(r => ({ text: r.text, ...t.styles[r.s] })) }
  })
}

// Remove glyphs under `rects` without touching images, line art, links or pending redactions.
export function eraseText(doc, i, rects) {
  const page = doc.page(i), po = doc.pdf.findPage(i)
  const before = []; const an = po.get('Annots'); if (an.isArray()) an.forEach(a => before.push(a))
  for (const r of rects) {
    const h = r[3] - r[1], a = page.createAnnotation('Redact')
    a.setRect([r[0] - 0.2, r[1] + h * 0.3, r[2] + 0.2, r[3] - h * 0.3])
    a.applyRedaction(0, 0, 0, 0)
  }
  const arr = doc.pdf.newArray(); before.forEach(a => arr.push(a)); po.put('Annots', arr)
  doc.invalidate(i)
}

export function replaceText(doc, i, { erase = [], runs, origin, dir, leading, width, align, opacity }) {
  // Glyph maps must be captured before the old text is removed.
  const has = runs.some(r => r.text.trim())
  const lines = has ? layout(doc, i, runs, width) : null
  // Erasing rewrites the page's resources and drops unused fonts, so register new ones afterwards.
  if (erase.length) eraseText(doc, i, erase)
  if (lines) appendContent(doc, i, paint(doc, i, lines, { origin, dir, leading, width, align, opacity }))
}

/* ---------- stamps: watermark, header/footer, numbering ---------- */

export function stampText(doc, i, { text, style, place, angle = 0, opacity = 1, behind = false, kind, margin = 36, dx = 0, dy = 0 }) {
  const b = doc.page(i).getBounds(), W = b[2] - b[0], H = b[3] - b[1]
  const lines = layout(doc, i, [{ size: 12, color: '#000000', ...style, text }], 0)
  const w = Math.max(...lines.map(l => l.w)), lead = style.size * 1.2, h = lead * lines.length
  const [v, hz] = place.split('-'), rad = -angle * Math.PI / 180, d = [Math.cos(rad), Math.sin(rad)]
  let cx = hz === 'left' ? margin + w / 2 : hz === 'right' ? W - margin - w / 2 : W / 2
  let cy = v === 'top' ? margin + h / 2 : v === 'bottom' ? H - margin - h / 2 : H / 2
  cx += dx + b[0]; cy += dy + b[1]
  const ox = -w / 2, oy = -h / 2 + style.size * 0.95
  const origin = [cx + d[0] * ox - d[1] * oy, cy + d[1] * ox + d[0] * oy]
  appendContent(doc, i, paint(doc, i, lines, { origin, dir: d, leading: lead, width: w, align: hz === 'left' ? 'left' : hz === 'right' ? 'right' : 'center', opacity }), { behind, kind })
}

export function tileText(doc, i, o) {
  const b = doc.page(i).getBounds(), W = b[2] - b[0], H = b[3] - b[1], step = Math.max(o.style.size * 4, 90)
  for (let y = -H / 2 + step / 2; y < H / 2; y += step) for (let x = -W / 3; x <= W / 3 + 1; x += W / 3) stampText(doc, i, { ...o, place: 'middle-center', dx: x, dy: y })
}

/* ---------- images ---------- */

// Every image drawn by the page's own content (not inside nested forms).
export function images(doc, i) {
  const xo = resources(doc, i).get('XObject'), T = doc.page(i).getTransform()
  const out = []; let ctm = Matrix.identity, gs = null; const stack = []
  streams(doc, i).forEach((st, si) => {
    const b = st.readStream().asUint8Array().slice()
    for (const o of operations(b)) {
      if (o.op === 'q') stack.push([ctm, gs])
      else if (o.op === 'Q') { if (stack.length) [ctm, gs] = stack.pop() }
      else if (o.op === 'cm') { const m = nums(o.args); if (m.length === 6) ctm = Matrix.concat(m, ctm) }
      else if (o.op === 'gs') gs = o.args[0]?.v
      else if (o.op === 'Do' || o.op === 'BI') {
        let name = null, w = 0, h = 0, xref = 0
        if (o.op === 'Do') {
          name = o.args.at(-1)?.v; const x = xo.isDictionary() && name != null ? xo.get(name.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))) : null
          if (!x || !x.isStream() || x.get('Subtype').asName() !== 'Image') continue
          w = x.get('Width').asNumber(); h = x.get('Height').asNumber(); xref = x.asIndirect()
        }
        out.push({ index: out.length, name, xref, w, h, matrix: Matrix.concat(ctm, T), rect: Rect.transform([0, 0, 1, 1], Matrix.concat(ctm, T)), si, start: o.start, end: o.end, ctm, gs, depth: stack.length })
      }
    }
  })
  return out
}

const imgMatrix = (r, m0) => { // keep the original orientation while mapping onto the new box
  const o = Rect.transform([0, 0, 1, 1], m0), sx = (r[2] - r[0]) / (o[2] - o[0] || 1), sy = (r[3] - r[1]) / (o[3] - o[1] || 1)
  return Matrix.concat(m0, [sx, 0, 0, sy, r[0] - o[0] * sx, r[1] - o[1] * sy])
}

// Turn or mirror a picture about its own center.
const TURN = { right: [0, 1, -1, 0], left: [0, -1, 1, 0], half: [-1, 0, 0, -1], flipH: [-1, 0, 0, 1], flipV: [1, 0, 0, -1] }
const turned = (m, how) => { const r = Rect.transform([0, 0, 1, 1], m), x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2; return Matrix.concat(Matrix.concat(Matrix.concat(m, Matrix.translate(-x, -y)), [...TURN[how], 0, 0]), Matrix.translate(x, y)) }

export function editImage(doc, i, index, { rect, remove, replace, front, turn }) {
  const im = images(doc, i)[index]; if (!im) throw new Error('That image is no longer on the page.')
  const list = streams(doc, i), inv = Matrix.invert(doc.page(i).getTransform())
  let name = im.name
  if (replace) { const ref = doc.pdf.addImage(new mupdf.Image(replace)); name = 'FoI' + ref.asIndirect(); resources(doc, i, 'XObject').put(name, ref) }
  const src = list.map(s => s.readStream().asUint8Array().slice()), edits = src.map(() => [])
  const body = name ? `/${name} Do` : new TextDecoder('latin1').decode(src[im.si].subarray(im.start, im.end))
  if (replace && !rect) { edits[im.si].push({ start: im.start, end: im.end, text: body }) }
  else {
    edits[im.si].push({ start: im.start, end: im.end, text: ' ' })
    if (!remove) {
      const M = Matrix.concat(turn ? turned(im.matrix, turn) : imgMatrix(rect ?? im.rect, im.matrix), inv)
      // Re-emit outside the enclosing clip so a moved image is not cut off, near its old z-position.
      let depth = 0, ctm = Matrix.identity, spot = null; const st = []
      if (!front) outer: for (let s = 0; s < src.length; s++) for (const o of operations(src[s])) {
        if (o.op === 'q') { st.push(ctm); depth++ } else if (o.op === 'Q') { if (st.length) { ctm = st.pop(); depth-- } } else if (o.op === 'cm') { const m = nums(o.args); if (m.length === 6) ctm = Matrix.concat(m, ctm) }
        const own = list[0].get(tag(list[0], 'Wrap')).isName() ? 1 : 0
        if ((s > im.si || (s === im.si && o.end >= im.end)) && depth <= Math.min(own, im.depth) && (o.op === 'Q' || o.end === im.end)) { spot = { s, at: o.end, ctm }; break outer }
      }
      const draw = c => `\nq ${mtx(Matrix.concat(M, Matrix.invert(c)))} cm ${im.gs ? `/${im.gs} gs ` : ''}${body} Q\n`
      if (spot) edits[spot.s].push({ start: spot.at, end: spot.at, text: draw(spot.ctm) })
      else { src.forEach((b, s) => edits[s].length && list[s].writeStream(splice(b, edits[s]))); appendContent(doc, i, draw(Matrix.identity)); return }
    }
  }
  src.forEach((b, s) => edits[s].length && list[s].writeStream(splice(b, edits[s])))
}

/* ---------- vector shapes ---------- */

const PAINT = { f: 'f', F: 'f', 'f*': 'f', S: 's', s: 's', B: 'fs', 'B*': 'fs', b: 'fs', 'b*': 'fs' }
// Lines, boxes and filled shapes in the page's own artwork.
export function paths(doc, i) {
  const T = doc.page(i).getTransform(), out = []; let ctm = Matrix.identity, fill = '#000000', line = '#000000', w = 1, clip = false; const stack = []
  streams(doc, i).forEach((st, si) => {
    let start = -1, box = null, at = [0, 0]
    for (const o of operations(st.readStream().asUint8Array().slice())) {
      const v = nums(o.args), see = (x, y) => { const p = pt(ctm, x, y); box = union(box, [p[0], p[1], p[0], p[1]]); at = [x, y] }, col = n => n === 1 || n === 3 || n === 4 ? hex(v) : null
      switch (o.op) {
        case 'q': stack.push([ctm, fill, line, w]); break
        case 'Q': if (stack.length) [ctm, fill, line, w] = stack.pop(); break
        case 'cm': if (v.length === 6) ctm = Matrix.concat(v, ctm); break
        case 'w': w = v[0] ?? 1; break
        case 'g': case 'rg': case 'k': case 'sc': case 'scn': fill = col(v.length); break
        case 'G': case 'RG': case 'K': case 'SC': case 'SCN': line = col(v.length); break
        case 'm': case 'l': if (start < 0) start = o.start; see(v[0], v[1]); break
        case 'c': if (start < 0) start = o.start; see(v[0], v[1]); see(v[2], v[3]); see(v[4], v[5]); break
        case 'v': case 'y': see(v[0], v[1]); see(v[2], v[3]); break
        case 're': if (start < 0) start = o.start; see(v[0], v[1]); see(v[0] + v[2], v[1] + v[3]); break
        case 'W': case 'W*': clip = true; break
        case 'n': start = -1; box = null; clip = false; break
        default: if (PAINT[o.op] && start >= 0 && box) {
          const p = PAINT[o.op], h = p.includes('s') ? Math.max(0.4, w * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) / 2) : 0
          if (!clip) out.push({ index: out.length, rect: Rect.transform([box[0] - h, box[1] - h, box[2] + h, box[3] + h], T), fill: p.includes('f') ? fill : null, line: p.includes('s') ? line : null, width: w, si, start, end: o.end, ctm })
          start = -1; box = null; clip = false
        }
      }
    }
  })
  return out
}
export function editPath(doc, i, index, { remove, dx = 0, dy = 0, fill, line, width }) {
  const p = paths(doc, i)[index]; if (!p) throw new Error('That shape is no longer on the page.')
  const st = streams(doc, i)[p.si], b = st.readStream().asUint8Array().slice(), body = new TextDecoder('latin1').decode(b.subarray(p.start, p.end)); let pre = ''
  if (dx || dy) { const m = Matrix.concat(Matrix.concat(p.ctm, doc.page(i).getTransform()), Matrix.identity), v = Matrix.invert(m), x = v[0] * dx + v[2] * dy, y = v[1] * dx + v[3] * dy; pre += `1 0 0 1 ${f(x)} ${f(y)} cm ` }
  if (fill) pre += `${rgb(fill).map(f).join(' ')} rg `; if (line) pre += `${rgb(line).map(f).join(' ')} RG `; if (width !== undefined) pre += `${f(width)} w `
  // Latin-1 keeps every byte of the original as it was.
  const text = remove ? ' ' : `q ${pre}${body} Q`, out = new Uint8Array(b.length - (p.end - p.start) + text.length); out.set(b.subarray(0, p.start)); for (let k = 0; k < text.length; k++) out[p.start + k] = text.charCodeAt(k); out.set(b.subarray(p.end), p.start + text.length); st.writeStream(out)
}

export function addImage(doc, i, bytes, rect, { opacity = 1, behind = false, kind, angle = 0 } = {}) {
  const img = new mupdf.Image(bytes), ref = doc.pdf.addImage(img), name = 'FoI' + ref.asIndirect()
  resources(doc, i, 'XObject').put(name, ref)
  const b = doc.page(i).getBounds()
  if (!rect) { const s = Math.min((b[2] - b[0]) * 0.5 / img.getWidth(), (b[3] - b[1]) * 0.5 / img.getHeight()), w = img.getWidth() * s, h = img.getHeight() * s, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; rect = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2] }
  const w = rect[2] - rect[0], h = rect[3] - rect[1], cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2
  let m = [w, 0, 0, -h, -w / 2, h / 2]
  if (angle) m = Matrix.concat(m, Matrix.rotate(-angle))
  m = Matrix.concat(Matrix.concat(m, Matrix.translate(cx, cy)), Matrix.invert(doc.page(i).getTransform()))
  appendContent(doc, i, `${opacity < 1 ? `/${gstate(doc, i, opacity)} gs ` : ''}${mtx(m)} cm /${name} Do`, { behind, kind })
  return rect
}

/* ---------- OCR text layer ---------- */

// Invisible, unembedded font whose codes are UTF-16 units, so any script stays searchable.
function ghostFont(doc) {
  let e = doc.fontRefs.get('ghost')
  if (!e) {
    const pdf = doc.pdf, h = n => n.toString(16).padStart(4, '0'); let cm = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /G def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n'
    const rows = Array.from({ length: 256 }, (_, k) => `<${h(k << 8)}> <${h((k << 8) | 255)}> <${h(k << 8)}>`)
    for (let k = 0; k < 256; k += 100) { const c = rows.slice(k, k + 100); cm += `${c.length} beginbfrange\n${c.join('\n')}\nendbfrange\n` }
    const N = s => pdf.newName(s)
    const desc = pdf.addObject({ Type: N('FontDescriptor'), FontName: N('GlyphLessFont'), Flags: 5, FontBBox: [0, 0, 500, 1000], ItalicAngle: 0, Ascent: 1000, Descent: -200, CapHeight: 1000, StemV: 80 })
    const cid = pdf.addObject({ Type: N('Font'), Subtype: N('CIDFontType2'), BaseFont: N('GlyphLessFont'), CIDSystemInfo: { Registry: pdf.newString('Adobe'), Ordering: pdf.newString('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 500, CIDToGIDMap: N('Identity') })
    const ref = pdf.addObject({ Type: N('Font'), Subtype: N('Type0'), BaseFont: N('GlyphLessFont'), Encoding: N('Identity-H'), DescendantFonts: [cid], ToUnicode: pdf.addStream(enc.encode(cm + 'endcmap end end'), {}) })
    doc.fontRefs.set('ghost', e = { ref, name: 'FoGhost' })
  }
  return e
}
// lines: [{words:[{text,bbox}], baseline:[x0,y0,x1,y1]}] in page space
export function applyOcr(doc, i, lines) {
  removeKind(doc, i, 'OCR')
  const g = ghostFont(doc); resources(doc, i, 'Font').put(g.name, g.ref)
  const inv = Matrix.invert(doc.page(i).getTransform()); let s = '3 Tr\n'
  for (const l of lines) {
    const [x0, y0, x1, y1] = l.baseline, len = Math.hypot(x1 - x0, y1 - y0) || 1, d = [(x1 - x0) / len, (y1 - y0) / len]
    l.words.forEach((w, n) => {
      const text = w.text + (n < l.words.length - 1 ? ' ' : ''), nx = l.words[n + 1]
      const ww = Math.max(1, (nx && nx.bbox[0] > w.bbox[0] ? nx.bbox[0] : w.bbox[2]) - w.bbox[0]), size = Math.max(2, (l.height ?? w.bbox[3] - w.bbox[1]) * 0.95)
      const y = y0 + (w.bbox[0] - x0) * (d[1] / (d[0] || 1)), m = Matrix.concat([d[0], d[1], d[1], -d[0], w.bbox[0], y], inv)
      let h = ''; for (let k = 0; k < text.length; k++) h += text.charCodeAt(k).toString(16).padStart(4, '0')
      s += `BT /${g.name} ${f(size)} Tf ${f(ww / (text.length * 0.5 * size) * 100)} Tz ${mtx(m)} Tm <${h}> Tj ET\n`
    })
  }
  appendContent(doc, i, s, { kind: 'OCR' })
}

/* ---------- digital signature placeholder ---------- */
// Appends a signature field to a file as an incremental update, so earlier signatures stay valid.
export function signaturePlaceholder(pdf, { page, rect, png, name, reason, location, time }) {
  const N = s => pdf.newName(s), S = s => pdf.newString(s), root = pdf.getTrailer().get('Root')
  if (!root.get('AcroForm').isDictionary()) root.put('AcroForm', pdf.addObject({ Fields: [] }))
  const form = root.get('AcroForm'); if (!form.get('Fields').isArray()) form.put('Fields', []); form.put('SigFlags', 3)
  const po = pdf.findPage(page), T = pdf.loadPage(page).getTransform(), r = rect ? Rect.transform(rect, Matrix.invert(T)) : [0, 0, 0, 0], w = r[2] - r[0], h = r[3] - r[1]
  const v = { Type: N('Sig'), Filter: N('Adobe.PPKLite'), SubFilter: N('adbe.pkcs7.detached'), M: S('D:' + new Date(time).toISOString().replace(/\D/g, '').slice(0, 14) + 'Z'), Contents: pdf.newByteString(new Uint8Array(12288)), ByteRange: [0, 1999999999, 1999999999, 1999999999] }
  if (name) v.Name = S(name); if (reason) v.Reason = S(reason); if (location) v.Location = S(location)
  let n = 1; form.get('Fields').forEach(f => { if (f.get('T').isString() && /^Signature \d+$/.test(f.get('T').asString())) n++ })
  const d = { Type: N('Annot'), Subtype: N('Widget'), FT: N('Sig'), T: S('Signature ' + n), Rect: r, F: 132, P: po, V: pdf.addObject(v) }
  if (png && rect) { const im = pdf.addImage(new mupdf.Image(png)), R = Math.round(Math.atan2(T[1], T[0]) * 180 / Math.PI); const m = [[w, 0, 0, h, 0, 0], [0, h, -w, 0, w, 0], [-w, 0, 0, -h, w, h], [0, -h, w, 0, 0, h]][(((R % 360) + 360) % 360) / 90] ?? [w, 0, 0, h, 0, 0]; d.AP = { N: pdf.addStream(enc.encode(`q ${mtx(m)} cm /I Do Q`), { Type: N('XObject'), Subtype: N('Form'), BBox: [0, 0, w, h], Resources: { XObject: { I: im } } }) } }
  const ref = pdf.addObject(d); form.get('Fields').push(ref); if (!po.get('Annots').isArray()) po.put('Annots', []); po.get('Annots').push(ref)
}
