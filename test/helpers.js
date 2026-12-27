import fs from 'node:fs'
import { api, setFontProvider } from '../src/engine/api.js'
export { api }
const W = 'C:/Windows/Fonts/'
const files = { Arial: ['arial.ttf', 'arialbd.ttf'], Georgia: ['georgia.ttf', 'georgiab.ttf'], 'Segoe UI': ['segoeui.ttf', 'segoeuib.ttf'] }
setFontProvider(s => { const k = Object.keys(files).find(k => s.family.toLowerCase().startsWith(k.toLowerCase())); const p = k && W + files[k][s.bold ? 1 : 0]; return p && fs.existsSync(p) ? fs.readFileSync(p) : null })
export const report = () => new Uint8Array(fs.readFileSync(new URL('./fixtures/report.pdf', import.meta.url)))
export const open = (bytes = report(), name = 'report.pdf', password) => api.open({ bytes, name, password })
export const reopen = (doc, o = {}) => open(api.save({ doc, ...o }), 'again.pdf', o.password)
export const plain = (doc, page = 0) => api.plain({ doc, page })
