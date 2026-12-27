import { mupdf, Matrix, f, rgb, pageText } from './core.js'
const enc = new TextEncoder()
const safe = (fn, d) => { try { return fn() } catch { return d } }

export function fields(doc, i) {
  return doc.page(i).getWidgets().map(w => {
    const o = w.getObject(), type = w.getFieldType(), da = o.getInheritable?.('DA')
    const on = w.isCheckbox() || w.isRadioButton() ? safe(() => o.get('AS').asName() !== 'Off', false) && !o.get('AS').isNull() : undefined
    const size = da?.isString() ? +(da.asString().match(/([\d.]+)\s+Tf/)?.[1] ?? 0) : 0
    return { id: o.asIndirect(), page: i, type, name: safe(() => w.getName(), ''), label: safe(() => w.getLabel(), ''), value: safe(() => w.getValue(), ''), rect: w.getBounds(), on, size,
      options: w.isChoice() ? safe(() => w.getOptions(), []) : undefined, multiline: w.isText() && w.isMultiline(), password: w.isText() && w.isPassword(), comb: w.isText() && w.isComb(), max: w.isText() ? w.getMaxLen() : 0, readonly: w.isReadOnly(), required: !!(w.getFieldFlags() & 2), signed: type === 'signature' && o.get('V').isDictionary() }
  })
}
const find = (doc, i, id) => { const w = doc.page(i).getWidgets().find(w => w.getObject().asIndirect() === id); if (!w) throw new Error('That field no longer exists.'); return w }

export function setField(doc, i, id, value) {
  const w = find(doc, i, id)
  if (w.isCheckbox() || w.isRadioButton()) { const on = !w.getObject().get('AS').isNull() && w.getObject().get('AS').asName() !== 'Off'; if (on !== !!value) w.toggle() }
  else if (w.isChoice()) w.setChoiceValue(value); else w.setTextValue(value)
  w.update()
}

function acroForm(pdf) {
  const root = pdf.getTrailer().get('Root')
  if (!root.get('AcroForm').isDictionary()) root.put('AcroForm', pdf.addObject({ Fields: [] }))
  const a = root.get('AcroForm'); if (!a.get('Fields').isArray()) a.put('Fields', [])
  if (!a.get('DR').isDictionary()) a.put('DR', {}); const dr = a.get('DR'); if (!dr.get('Font').isDictionary()) dr.put('Font', {})
  if (!dr.get('Font', 'Helv').isDictionary()) dr.get('Font').put('Helv', pdf.addSimpleFont(new mupdf.Font('Helvetica')))
  if (!dr.get('Font', 'ZaDb').isDictionary()) dr.get('Font').put('ZaDb', pdf.addObject({ Type: pdf.newName('Font'), Subtype: pdf.newName('Type1'), BaseFont: pdf.newName('ZapfDingbats') }))
  if (!a.get('DA').isString()) a.put('DA', pdf.newString('/Helv 0 Tf 0 g'))
  return a
}
const allFields = pdf => { const out = []; const walk = a => a.isArray() && a.forEach(o => { out.push(o); walk(o.get('Kids')) }); walk(pdf.getTrailer().get('Root', 'AcroForm', 'Fields')); return out }
function uniqueName(pdf, base) { const used = new Set(allFields(pdf).filter(o => o.get('T').isString()).map(o => o.get('T').asString())); let n = base, k = 2; while (used.has(n)) n = `${base} ${k++}`; return n }

export function addField(doc, i, { kind, rect, name, options, size = 0, multiline, required, group, exportValue, color = '#111111', tooltip }) {
  const pdf = doc.pdf, N = s => pdf.newName(s), form = acroForm(pdf), page = doc.page(i), po = pdf.findPage(i)
  const r = mupdf.Rect.transform(rect, Matrix.invert(page.getTransform())), w = r[2] - r[0], h = r[3] - r[1]
  const rot = po.getInheritable('Rotate'), R = rot.isNumber() ? rot.asNumber() : 0
  const c = rgb(color), d = { Type: N('Annot'), Subtype: N('Widget'), Rect: r, F: 4, P: po, MK: { BC: [0.62], BG: [1], ...(R ? { R } : {}) }, BS: { W: 0.75, S: N('S') }, DA: pdf.newString(`/Helv ${f(size)} Tf ${c.map(f).join(' ')} rg`) }
  let ff = required ? 2 : 0
  if (tooltip) d.TU = pdf.newString(tooltip)
  if (kind === 'text') { d.FT = N('Tx'); if (multiline) ff |= 1 << 12 }
  if (kind === 'combo' || kind === 'list') { d.FT = N('Ch'); if (kind === 'combo') ff |= 1 << 17; const o = pdf.newArray(); (options?.length ? options : ['Option 1', 'Option 2']).forEach(x => o.push(pdf.newString(x))); d.Opt = o }
  if (kind === 'signature') { d.FT = N('Sig'); d.MK = {} }
  const ap = body => pdf.addStream(enc.encode(body), { Type: N('XObject'), Subtype: N('Form'), BBox: [0, 0, w, h], Resources: {} })
  if (kind === 'checkbox' || kind === 'radio') {
    const s = Math.min(w, h), cx = w / 2, cy = h / 2, k = 0.5523
    const circ = q => `${f(cx + q)} ${f(cy)} m ${f(cx + q)} ${f(cy + q * k)} ${f(cx + q * k)} ${f(cy + q)} ${f(cx)} ${f(cy + q)} c ${f(cx - q * k)} ${f(cy + q)} ${f(cx - q)} ${f(cy + q * k)} ${f(cx - q)} ${f(cy)} c ${f(cx - q)} ${f(cy - q * k)} ${f(cx - q * k)} ${f(cy - q)} ${f(cx)} ${f(cy - q)} c ${f(cx + q * k)} ${f(cy - q)} ${f(cx + q)} ${f(cy - q * k)} ${f(cx + q)} ${f(cy)} c h`
    const box = kind === 'radio' ? `1 g 0.45 G 0.8 w ${circ(s / 2 - 0.6)} B` : `1 g 0.45 G 0.8 w 0.4 0.4 ${f(w - 0.8)} ${f(h - 0.8)} re B`
    const mark = kind === 'radio' ? `${c.map(f).join(' ')} rg ${circ(s * 0.24)} f` : `${c.map(f).join(' ')} RG ${f(s * 0.12)} w 1 J 1 j ${f(cx - s * 0.27)} ${f(cy)} m ${f(cx - s * 0.07)} ${f(cy - s * 0.21)} l ${f(cx + s * 0.28)} ${f(cy + s * 0.24)} l S`
    const val = (exportValue || (kind === 'radio' ? 'Choice' : 'Yes')).replace(/[^\w-]/g, '_')
    d.AS = N('Off'); d.AP = { N: { Off: ap(`q ${box} Q`), [val]: ap(`q ${box} ${mark} Q`) } }; d.MK = {}
    if (kind === 'checkbox') { d.FT = N('Btn'); d.V = N('Off') }
  }
  let ref
  if (kind === 'radio') {
    const g = group || 'Choice'; let parent = null; form.get('Fields').forEach(o => { if (o.get('T').isString() && o.get('T').asString() === g && o.get('Kids').isArray()) parent = o })
    if (!parent) { parent = pdf.addObject({ FT: N('Btn'), Ff: (1 << 15) | (1 << 14) | ff, T: pdf.newString(g), V: N('Off'), Kids: [] }); form.get('Fields').push(parent) }
    let vals = 0; parent.get('Kids').forEach(() => vals++)
    if (!exportValue) { const on = d.AP.N.Choice; delete d.AP.N.Choice; d.AP.N['Choice' + (vals + 1)] = on }
    d.Parent = parent; ref = pdf.addObject(d); parent.get('Kids').push(ref)
  } else { d.T = pdf.newString(uniqueName(pdf, name || { text: 'Text', checkbox: 'Checkbox', combo: 'Dropdown', list: 'List', signature: 'Signature' }[kind])); if (ff) d.Ff = ff; ref = pdf.addObject(d); form.get('Fields').push(ref) }
  if (!po.get('Annots').isArray()) po.put('Annots', []); po.get('Annots').push(ref)
  doc.invalidate(i)
  if (kind === 'text' || kind === 'combo' || kind === 'list') find(doc, i, ref.asIndirect()).update()
  return ref.asIndirect()
}

export function editField(doc, i, id, p) {
  const w = find(doc, i, id), o = w.getObject(), pdf = doc.pdf
  if (p.remove) {
    const par = o.get('Parent'), drop = (arr) => { if (!arr.isArray()) return; for (let k = arr.length - 1; k >= 0; k--) if (arr.get(k).isIndirect() && arr.get(k).asIndirect() === id) arr.delete(k) }
    drop(par.isDictionary() ? par.get('Kids') : pdf.getTrailer().get('Root', 'AcroForm', 'Fields')); drop(pdf.findPage(i).get('Annots')); doc.invalidate(i); return
  }
  if (p.name) { const t = o.get('T').isString() || !o.get('Parent').isDictionary() ? o : o.get('Parent'); if (!t.get('T').isString() || t.get('T').asString() !== p.name) t.put('T', pdf.newString(uniqueName(pdf, p.name))) }
  if (p.rect) { const fr = w.getRect(), nw = p.rect[2] - p.rect[0]; w.setRect(p.rect); void fr; void nw }
  if (p.options) { const a = pdf.newArray(); p.options.forEach(x => a.push(pdf.newString(x))); o.put('Opt', a) }
  if (p.required !== undefined || p.multiline !== undefined || p.readonly !== undefined) { let ff = w.getFieldFlags(); const bit = (b, v) => { if (v !== undefined) ff = v ? ff | b : ff & ~b }; bit(2, p.required); bit(1, p.readonly); bit(1 << 12, p.multiline); o.put('Ff', ff) }
  if (p.size !== undefined) o.put('DA', pdf.newString(`/Helv ${f(p.size)} Tf 0.07 g`))
  if (!w.isCheckbox() && !w.isRadioButton()) w.update()
}

export function exportData(doc) {
  const out = {}
  for (let i = 0; i < doc.count; i++) for (const x of fields(doc, i)) {
    if (x.type === 'button' || x.type === 'signature') continue
    if (x.type === 'radiobutton') { if (x.on) { const o = find(doc, i, x.id).getObject(); out[x.name] = o.get('AS').asName() } else out[x.name] ??= '' }
    else out[x.name] = x.type === 'checkbox' ? x.on : x.value
  }
  return out
}
export function importData(doc, data) {
  let n = 0
  for (let i = 0; i < doc.count; i++) for (const w of doc.page(i).getWidgets()) {
    const name = safe(() => w.getName(), ''); if (!(name in data) || w.isPushButton()) continue
    const v = data[name], id = w.getObject().asIndirect()
    if (w.isRadioButton()) { const on = []; const apn = w.getObject().get('AP', 'N'); if (apn.isDictionary()) apn.forEach((_, k) => on.push(k)); if (v && on.includes(String(v))) { setField(doc, i, id, true); n++ } }
    else { setField(doc, i, id, w.isCheckbox() ? v === true || /^(true|yes|on|1|x)$/i.test(String(v)) : String(v ?? '')); n++ }
  }
  return n
}
export function toFDF(data) {
  const e = s => '(' + String(s).replace(/[\\()]/g, '\\$&') + ')'
  return `%FDF-1.2\n1 0 obj\n<< /FDF << /Fields [\n${Object.entries(data).map(([k, v]) => `<< /T ${e(k)} /V ${typeof v === 'boolean' ? (v ? '/Yes' : '/Off') : e(v)} >>`).join('\n')}\n] >> >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`
}
export function parseData(text) {
  if (/^\s*[{[]/.test(text)) return JSON.parse(text)
  if (text.startsWith('%FDF')) { const out = {}; for (const m of text.matchAll(/<<([^<>]*?)>>/gs)) { const T = m[1].match(/\/T\s*\(((?:\\.|[^\\)])*)\)/), V = m[1].match(/\/V\s*(?:\(((?:\\.|[^\\)])*)\)|\/(\w+))/); if (T && V) out[T[1].replace(/\\(.)/g, '$1')] = V[1] !== undefined ? V[1].replace(/\\(.)/g, '$1') : V[2] } return out }
  const rows = text.trim().split(/\r?\n/).map(l => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => (m[1] ?? m[2] ?? '').replace(/""/g, '"')))
  if (rows.length > 1 && rows[0].length > 2) return Object.fromEntries(rows[0].map((k, n) => [k, rows[1][n]])); return Object.fromEntries(rows.map(r => [r[0], r[1]]))
}
export function reset(doc) { for (let i = 0; i < doc.count; i++) for (const x of fields(doc, i)) { if (x.readonly || x.type === 'button' || x.type === 'signature') continue; if (x.type === 'checkbox' || x.type === 'radiobutton') { if (x.on) { const w = find(doc, i, x.id), o = w.getObject(); o.put('AS', doc.pdf.newName('Off')); (o.get('Parent').isDictionary() && !o.get('T').isString() ? o.get('Parent') : o).put('V', doc.pdf.newName('Off')) } } else if (x.value) setField(doc, i, x.id, '') } }

// Suggest fields from what a flat form looks like: underscores, ruled lines after labels, and small squares.
export function detect(doc, i) {
  const t = pageText(doc, i), out = [], b = doc.page(i).getBounds(), have = fields(doc, i).map(x => x.rect), rects = [], rules = []
  const dev = new mupdf.Device({
    strokePath: (p, s, m) => shape(p, m), fillPath: (p, e, m) => shape(p, m)
  })
  function shape(path, m) { let r = null, n = 0, curve = false; const add = (x, y) => { const q = [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; r = r ? [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[0]), Math.max(r[3], q[1])] : [...q, ...q]; n++ }
    path.walk({ moveTo: add, lineTo: add, curveTo() { curve = true } }); if (!r || curve) return
    const w = r[2] - r[0], h = r[3] - r[1]; if (h < 2 && w > 50) rules.push(r); else if (w > 6 && w < 22 && h > 6 && h < 22 && Math.abs(w - h) < 3 && n >= 4) rects.push(r) }
  doc.page(i).runPageContents(dev, Matrix.identity); dev.close()
  const label = (x, y) => { let best = null; for (const l of t.lines) { const c = (l.bbox[1] + l.bbox[3]) / 2; if (Math.abs(c - y) > 12) continue; let k = l.start, s = ''; for (; k < l.end && t.quads[k * 4 + 2] <= x + 2; k++) s += t.chars[k]; s = s.replace(/_+/g, '|').split('|').at(-1).replace(/[:\s]+$/, '').trim(); if (s && (!best || x - t.quads[(k - 1) * 4 + 2] < best.d)) best = { s, d: x - t.quads[(k - 1) * 4 + 2] } } return best && best.d < 160 ? best.s.slice(-40) : '' }
  const free = r => !have.some(h => h[0] < r[2] && h[2] > r[0] && h[1] < r[3] && h[3] > r[1]) && !out.some(o => { const h = o.rect; return h[0] < r[2] && h[2] > r[0] && h[1] < r[3] && h[3] > r[1] })
  for (const r of rects) if (free(r)) { let s = ''; for (const l of t.lines) if (Math.abs((l.bbox[1] + l.bbox[3]) / 2 - (r[1] + r[3]) / 2) < 8) for (let k = l.start; k < l.end; k++) if (t.quads[k * 4] >= r[2] && t.quads[k * 4] < r[2] + 160) s += t.chars[k]; out.push({ kind: 'checkbox', rect: r, name: s.trim().slice(0, 40) || 'Checkbox' }) }
  for (const l of t.lines) for (let k = l.start; k < l.end; k++) if (t.chars[k] === '_') { let e = k; while (e < l.end && t.chars[e] === '_') e++; if (e - k >= 4) { const r = [t.quads[k * 4], l.bbox[1] - 1, t.quads[(e - 1) * 4 + 2], l.bbox[3]]; if (free(r)) out.push({ kind: 'text', rect: r, name: label(r[0], (r[1] + r[3]) / 2) || 'Text' }) } k = e }
  for (const r of rules) { const q = [r[0], r[1] - 16, r[2], r[1]]; if (q[1] < 0 || r[2] - r[0] > (b[2] - b[0]) * 0.8) continue; const n = label(r[0], r[1] - 6), busy = [...Array(t.chars.length).keys()].some(k => /\S/.test(t.chars[k]) && t.quads[k * 4] < q[2] - 1 && t.quads[k * 4 + 2] > q[0] + 1 && t.quads[k * 4 + 1] < q[3] - 3 && t.quads[k * 4 + 3] > q[1] + 5); if (n && !busy && free(q)) out.push({ kind: 'text', rect: q, name: n }) }
  return out
}
