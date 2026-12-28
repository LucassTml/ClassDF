// Note paper drawn as ordinary page content, tagged so it can be changed or carried to the next page.
import { f, rgb, tag } from './core.js'
import { appendContent, removeKind, streams } from './content.js'

export function paperOf(doc, i) { for (const s of streams(doc, i)) if (s.get(tag(s, 'Paper')).isString()) try { return JSON.parse(s.get(tag(s, 'Paper')).asString()) } catch { } return null }
export function setPaper(doc, i, p) {
  removeKind(doc, i, 'Paper'); if (!p) return
  const m = doc.pdf.findPage(i).getInheritable('MediaBox'), v = [0, 1, 2, 3].map(k => m.get(k).asNumber()), x0 = v[0], y0 = v[1], W = v[2] - v[0], H = v[3] - v[1], g = Math.max(4, p.gap || 20), c = c => rgb(c).map(f).join(' ')
  let s = p.color && p.color !== '#ffffff' ? `${c(p.color)} rg ${v[0]} ${v[1]} ${W} ${H} re f\n` : ''; s += `${c(p.line || '#b8cbe6')} RG ${c(p.line || '#b8cbe6')} rg 0.5 w\n`
  const h = (y, a = 0, b = W) => { s += `${f(x0 + a)} ${f(y0 + y)} m ${f(x0 + b)} ${f(y0 + y)} l\n` }, w = (x, a = 0, b = H) => { s += `${f(x0 + x)} ${f(y0 + a)} m ${f(x0 + x)} ${f(y0 + b)} l\n` }
  const red = (go) => { s += 'S\n'; s += `${c('#e8a0a0')} RG\n`; go(); s += 'S\n' }
  if (p.kind === 'ruled' || p.kind === 'margin') { for (let y = H - 72; y > 24; y -= g) h(y); if (p.kind === 'margin') red(() => w(72)); else s += 'S\n' }
  if (p.kind === 'grid') { const ox = (W % g) / 2, oy = (H % g) / 2; for (let x = ox; x <= W; x += g) w(x); for (let y = oy; y <= H; y += g) h(y); s += 'S\n' }
  if (p.kind === 'mm') { // graph paper: millimeters, with every 5th and 10th line stronger
    const mm = 72 / 25.4, nx = Math.floor(W / mm), ny = Math.floor(H / mm), ox = (W - Math.floor(nx / 10) * 10 * mm) / 2, oy = (H - Math.floor(ny / 10) * 10 * mm) / 2, all = (o, L, go, by, not) => { for (let k = Math.ceil(-o / mm); o + k * mm <= L; k++) if (k % by === 0 && !(not && k % not === 0)) go(o + k * mm) }
    for (const [lw, by, not] of [[0.18, 1, 5], [0.4, 5, 10], [0.85, 10, 0]]) { s += `${lw} w\n`; all(ox, W, w, by, not); all(oy, H, h, by, not); s += 'S\n' }
  }
  if (p.kind === 'dots') { const ox = (W % g) / 2, oy = (H % g) / 2; s += '1 J 1.4 w [0 ' + f(g) + '] 0 d\n'; for (let y = oy || g; y < H; y += g) h(y, ox || g, W); s += 'S\n' }
  if (p.kind === 'iso') { s += `q ${x0} ${y0} ${W} ${H} re W n\n`; const t = Math.tan(Math.PI / 6), step = g / Math.cos(Math.PI / 6); for (let x = 0; x <= W; x += g) w(x); for (let y = -W * t - (step - (W * t) % step); y <= H + W * t; y += step) { s += `${x0} ${f(y0 + y)} m ${f(x0 + W)} ${f(y0 + y + W * t)} l ${x0} ${f(y0 + y + W * t)} m ${f(x0 + W)} ${f(y0 + y)} l\n` } s += 'S Q\n' }
  if (p.kind === 'music') { const k = Math.max(5, g * 0.36); for (let y = H - 60; y - 4 * k > 36; y -= 4 * k + g * 2.4) for (let n = 0; n < 5; n++) h(y - n * k, 36, W - 36); s += 'S\n' }
  if (p.kind === 'cornell') { for (let y = H - 96; y > 150; y -= g) h(y, 160); s += 'S\n'; red(() => { w(160, 140, H - 78); h(H - 78); h(140) }) }
  appendContent(doc, i, s, { behind: true, kind: 'Paper' }); streams(doc, i)[0].put('CdfPaper', doc.pdf.newString(JSON.stringify(p)))
}
