import { diffArrays } from 'diff'
import { pageText, union } from './core.js'

function words(doc) {
  const out = []
  for (let i = 0; i < doc.count; i++) { const t = pageText(doc, i); for (const l of t.lines) { let w = '', r = null; const end = () => { if (w) out.push({ w, page: i, rect: r }); w = ''; r = null }; for (let k = l.start; k < l.end; k++) { if (/\s/.test(t.chars[k])) { end(); continue } w += t.chars[k]; r = union(r, t.quads.subarray(k * 4, k * 4 + 4)) } end() } }
  return out
}
const join = ws => { const out = []; for (const w of ws) { const l = out.at(-1); if (l && l.page === w.page && Math.abs(l.rect[1] - w.rect[1]) < 3 && w.rect[0] - l.rect[2] < 14 && w.rect[0] >= l.rect[0]) l.rect = union(l.rect, w.rect); else out.push({ page: w.page, rect: [...w.rect] }) } return out }

export function compareText(a, b) {
  const A = words(a), B = words(b), parts = diffArrays(A.map(x => x.w), B.map(x => x.w)), changes = []; let i = 0, j = 0
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k]; if (!p.added && !p.removed) { i += p.count; j += p.count; continue }
    const n = parts[k + 1], del = p.removed ? p : n?.removed ? n : null, add = p.added ? p : n?.added ? n : null; if (del && add) k++
    const da = del ? A.slice(i, i += del.count) : [], db = add ? B.slice(j, j += add.count) : []
    changes.push({ kind: del && add ? 'changed' : del ? 'removed' : 'added', before: da.map(x => x.w).join(' ').slice(0, 300), after: db.map(x => x.w).join(' ').slice(0, 300), a: join(da), b: join(db), pageA: da[0]?.page ?? A[Math.min(i, A.length - 1)]?.page ?? 0, pageB: db[0]?.page ?? B[Math.min(j, B.length - 1)]?.page ?? 0 })
  }
  return { changes, words: [A.length, B.length] }
}
