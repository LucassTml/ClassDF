// PDF content-stream tokenizer. Yields operators with their operands and byte ranges,
// so callers can splice individual operations without rewriting the rest of the page.
const WS = new Uint8Array(256), DELIM = new Uint8Array(256)
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1

export function* operations(b) {
  let i = 0, args = [], start = -1
  const n = b.length
  const str = (s, e) => { let r = ''; for (let k = s; k < e; k++) r += String.fromCharCode(b[k]); return r }
  while (i < n) {
    const c = b[i]
    if (WS[c]) { i++; continue }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue }
    const s = i
    if (start < 0) start = s
    if (c === 40) {
      let depth = 1; i++
      while (i < n && depth) { if (b[i] === 92) i++; else if (b[i] === 40) depth++; else if (b[i] === 41) depth--; i++ }
      args.push({ t: 'str', s, e: i }); continue
    }
    if (c === 60 && b[i + 1] !== 60) { while (i < n && b[i] !== 62) i++; i++; args.push({ t: 'str', s, e: i }); continue }
    if (c === 60 || c === 62) { i += 2; args.push({ t: c === 60 ? '<<' : '>>' }); continue }
    if (c === 91 || c === 93 || c === 123 || c === 125) { i++; args.push({ t: String.fromCharCode(c) }); continue }
    if (c === 47) { i++; while (i < n && !WS[b[i]] && !DELIM[b[i]]) i++; args.push({ t: 'name', v: str(s + 1, i) }); continue }
    if (c === 41) { i++; continue }
    while (i < n && !WS[b[i]] && !DELIM[b[i]]) i++
    const w = str(s, i)
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(w)) { args.push({ t: 'num', v: parseFloat(w) }); continue }
    if (/^[+-]?\.?-/.test(w)) { args.push({ t: 'num', v: 0 }); continue }
    if (w === 'true' || w === 'false' || w === 'null') { args.push({ t: 'kw', v: w }); continue }
    if (w === 'BI') {
      // Inline image: skip to a whitespace-delimited EI that is followed by whitespace/EOF.
      while (i < n && !(b[i] === 73 && b[i + 1] === 68 && WS[b[i + 2]] && WS[b[i - 1]])) i++
      i += 3
      while (i < n && !(b[i] === 69 && b[i + 1] === 73 && WS[b[i - 1]] && (i + 2 >= n || WS[b[i + 2]]))) i++
      i += 2
      yield { op: 'BI', args: [], start, end: Math.min(i, n) }
      args = []; start = -1; continue
    }
    yield { op: w, args, start, end: i }
    args = []; start = -1
  }
}

export const nums = a => a.filter(x => x.t === 'num').map(x => x.v)

export function splice(bytes, edits) {
  const enc = new TextEncoder(), parts = []
  let at = 0
  for (const e of [...edits].sort((x, y) => x.start - y.start)) {
    parts.push(bytes.subarray(at, e.start), enc.encode(e.text)); at = Math.max(at, e.end)
  }
  parts.push(bytes.subarray(at))
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
