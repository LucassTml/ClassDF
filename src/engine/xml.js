// A small XML reader; workers have no DOMParser. Elements are {name, attrs, kids, text}.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const unesc = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m)
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
export function parseXml(s) {
  const root = { name: '', attrs: {}, kids: [], text: '' }, stack = [root], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  for (const m of s.matchAll(re)) {
    const top = stack.at(-1)
    if (m[1] !== undefined) top.text += m[1]
    else if (m[2]) { if (stack.length > 1) stack.pop() }
    else if (m[3]) { const e = { name: m[3].replace(/^.*:/, ''), attrs: {}, kids: [], text: '' }; for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.attrs[a[1]] = unesc(a[2] ?? a[3]); top.kids.push(e); if (!m[5]) stack.push(e) }
    else if (m[6]) top.text += unesc(m[6])
  }
  return root
}
export const find = (e, name) => { for (const k of e.kids) { if (k.name === name) return k; const d = find(k, name); if (d) return d } return null }
export const allText = e => e.text + e.kids.map(allText).join(e.name === 'body' ? '\n' : '')
