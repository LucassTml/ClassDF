// Draws the ClassDF logo: a page with a "C" written in one pressure stroke, by the app's own ink engine.
// node build/logo.mjs writes build/icon.svg and prints the small in-app version.
import fs from 'node:fs'
import { outline } from '../src/ink/stroke.js'
const f = v => String(Math.round(v * 100) / 100)
const path = loops => loops.map(l => `M${l.move.map(f).join(' ')}` + l.segs.map(s => (s.length === 6 ? 'C' : 'L') + s.map(f).join(' ')).join('') + 'Z').join('')
const C = (x, y, rx, ry, thin, thick, n) => Array.from({ length: n }, (_, k) => { const t = k / (n - 1), a = (-48 - 268 * t) * Math.PI / 180, p = Math.sin(Math.PI * t ** 0.95) ** 1.1; // light, pressed hard on the belly, then lifted
  return [x + Math.cos(a) * rx, y + Math.sin(a) * ry, thin + (thick - thin) * p] })
const big = path(outline(C(262, 290, 108, 124, 30, 78, 64)))
fs.writeFileSync(new URL('./icon.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><path d="M116 24h188c10 0 20 4 27 11l98 98c7 7 11 17 11 27v276c0 29-23 52-52 52H116c-29 0-52-23-52-52V76c0-29 23-52 52-52Z" fill="#ffd83d"/><path d="M318 27c5 2 9 5 13 8l98 98c3 4 6 8 8 13h-79c-22 0-40-18-40-40Z" fill="#e0a800"/><path d="${big}" fill="#1b1c1d"/></svg>\n`)
console.log(path(outline(C(12.2, 13.5, 4.9, 5.6, 1.6, 3.8, 18))))
