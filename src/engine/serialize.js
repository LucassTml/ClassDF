// Write a live document to bytes without touching it. MuPDF's own writer folds pending edits into
// the base file, which corrupts the oldest undo step; reading objects one by one does not.
const enc = new TextEncoder()
const name = k => '/' + String(k).replace(/[^!-~]|[#()<>[\]{}/%]/g, c => [...enc.encode(c)].map(b => '#' + b.toString(16).padStart(2, '0')).join(''))

export function serialize(pdf) {
  const parts = [], off = new Map(); let at = 0
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length }
  const v = pdf.getVersion() || 17
  put(`%PDF-${Math.floor(v / 10)}.${v % 10}\n`); put(new Uint8Array([37, 226, 227, 207, 211, 10]))
  const n = pdf.countObjects(), crypt = pdf.getTrailer().get('Encrypt'), cryptId = crypt.isIndirect() ? crypt.asIndirect() : 0
  for (let k = 1; k < n; k++) {
    if (k === cryptId) continue
    let o, stream; try { o = pdf.newIndirect(k); if (o.isNull()) continue; stream = o.isStream() } catch { continue }
    if (stream) {
      const t = o.get('Type'); if (t.isName() && /^(ObjStm|XRef)$/.test(t.asName())) continue
      let raw; try { const b = o.readRawStream(); raw = b.asUint8Array().slice(); b.destroy() } catch { raw = new Uint8Array(0) }
      let d = '<<'; o.forEach((x, key) => { if (key !== 'Length') d += `${name(key)} ${x.toString(true, true)}` })
      off.set(k, at); put(`${k} 0 obj\n${d}/Length ${raw.length}>>\nstream\n`); put(raw); put('\nendstream\nendobj\n')
    } else { off.set(k, at); put(`${k} 0 obj\n${o.resolve().toString(true, true)}\nendobj\n`) }
  }
  const start = at; let x = `xref\n0 ${n}\n0000000000 65535 f \n`
  for (let k = 1; k < n; k++) x += off.has(k) ? `${String(off.get(k)).padStart(10, '0')} 00000 n \n` : '0000000000 00000 f \n'
  put(x)
  let t = `trailer\n<</Size ${n}`; for (const k of ['Root', 'Info', 'ID']) { const o = pdf.getTrailer().get(k); if (!o.isNull()) t += `/${k} ${o.toString(true, true)}` }
  put(t + `>>\nstartxref\n${start}\n%%EOF\n`)
  const out = new Uint8Array(at); let p = 0; for (const b of parts) { out.set(b, p); p += b.length }
  return out
}
