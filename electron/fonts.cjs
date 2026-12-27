// Index installed fonts by reading only their name tables.
const fs = require('fs'), path = require('path'), os = require('os')
const norm = s => s.toLowerCase().replace(/^[a-z]{6}\+/i, '').replace(/[^a-z0-9]/g, '').replace(/(psmt|mt|ps)$/, '')
// Families drawn to the same measurements, best substitutes first. Linux rarely has the Microsoft ones, and the reverse.
const SAME = [['arial', 'liberationsans', 'arimo', 'helveticaneue', 'nimbussans', 'freesans'], ['timesnewroman', 'liberationserif', 'tinos', 'nimbusroman', 'freeserif'], ['couriernew', 'liberationmono', 'cousine', 'nimbusmonops', 'freemono'], ['calibri', 'carlito', 'liberationsans'], ['cambria', 'caladea', 'liberationserif'], ['verdana', 'dejavusans'], ['georgia', 'gelasio', 'dejavuserif'], ['segoeui', 'selawik', 'opensans', 'notosans', 'liberationsans'], ['consolas', 'inconsolata', 'dejavusansmono', 'liberationmono']]
let index = null
function names(fd, base) {
  const h = Buffer.alloc(12); fs.readSync(fd, h, 0, 12, base); const n = h.readUInt16BE(4), t = Buffer.alloc(n * 16); fs.readSync(fd, t, 0, t.length, base + 12)
  let off = 0, len = 0, os2 = 0; for (let i = 0; i < n; i++) { const g = t.toString('latin1', i * 16, i * 16 + 4); if (g === 'name') { off = t.readUInt32BE(i * 16 + 8); len = t.readUInt32BE(i * 16 + 12) } if (g === 'OS/2') os2 = t.readUInt32BE(i * 16 + 8) }
  if (!off || len > 1 << 20) return null
  const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, off); const c = b.readUInt16BE(2), so = b.readUInt16BE(4), out = {}
  for (let i = 0; i < c; i++) { const r = 6 + i * 12, pid = b.readUInt16BE(r), lang = b.readUInt16BE(r + 4), id = b.readUInt16BE(r + 6), l = b.readUInt16BE(r + 8), o = so + b.readUInt16BE(r + 10); if (pid !== 3 || (lang !== 0x409 && out[id])) continue; out[id] = Buffer.from(b.subarray(o, o + l)).swap16().toString('utf16le') }
  let weight = 400, italic = false; if (os2) { const o = Buffer.alloc(64); fs.readSync(fd, o, 0, 64, os2); weight = o.readUInt16BE(4); italic = !!(o.readUInt16BE(62) & 1) }
  return { family: out[16] || out[1], legacy: out[1], sub: out[17] || out[2] || '', full: out[4], ps: out[6], weight, italic }
}
function files() {
  const out = [], seen = new Set(), home = os.homedir(), dirs = process.platform === 'win32' ? [path.join(process.env.WINDIR || 'C:/Windows', 'Fonts'), path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Windows/Fonts')]
    : ['/usr/share/fonts', '/usr/local/share/fonts', path.join(process.env.XDG_DATA_HOME || path.join(home, '.local/share'), 'fonts'), path.join(home, '.fonts'), '/System/Library/Fonts', '/Library/Fonts']
  const walk = (dir, deep) => { let real, list; try { real = fs.realpathSync(dir); if (seen.has(real)) return; seen.add(real); list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return } for (const f of list) { const p = path.join(dir, f.name); if (/\.(ttf|otf|ttc)$/i.test(f.name)) out.push(p); else if (deep && (f.isDirectory() || f.isSymbolicLink()) && !/\.\w+$/.test(f.name)) walk(p, deep - 1) } }
  for (const d of dirs) walk(d, process.platform === 'win32' ? 0 : 5); return out
}
function build() {
  index = []
  for (const file of files()) { let fd; try { fd = fs.openSync(file, 'r'); const h = Buffer.alloc(16); fs.readSync(fd, h, 0, 16, 0); const x = names(fd, h.toString('latin1', 0, 4) === 'ttcf' ? h.readUInt32BE(12) : 0); if (x?.family) index.push({ ...x, file }) } catch { } finally { if (fd) fs.closeSync(fd) } }
  return index
}
function find({ family = '', bold, italic }) {
  index || build(); bold = bold === true || bold === 'true'; italic = italic === true || italic === 'true'
  const k = norm(family), root = norm(family.replace(/[-, ](bold|italic|regular|roman|oblique|medium|light|semibold|black|book).*$/i, '')), score = x => (Math.abs(x.weight - (bold ? 700 : 400)) / 100) + (x.italic !== italic ? 6 : 0), best = l => l.sort((a, b) => score(a) - score(b))[0]?.file
  const exact = index.filter(x => norm(x.ps || '') === k || norm(x.full || '') === k); if (exact.length && root === k && !bold && !italic) return best(exact)
  const own = n => index.filter(x => norm(x.family) === n || norm(x.legacy || '') === n); let f = best(own(k)) || best(own(root)); if (f) return f; if (exact.length) return exact[0].file
  const at = g => Math.min(...[k, root].map(n => g.indexOf(n)).filter(n => n >= 0)); // “Times New Roman” is a family even though “Roman” can also be a style
  for (const g of SAME.filter(g => g.includes(k) || g.includes(root)).sort((a, b) => at(a) - at(b))) for (const n of g) if ((f = best(own(n)))) return f
  return null
}
const families = () => [...new Set((index || build()).filter(x => !/symbol|wingding|webding|marlett|mdl2|fluent icons|emoji|nerd ?font.*propo|awesome/i.test(x.family)).map(x => x.family))].sort()
module.exports = { find, families }
