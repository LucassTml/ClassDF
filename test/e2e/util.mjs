import { launch, sleep } from './driver.mjs'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'
export { sleep, fs, path }
export const fixture = n => path.resolve(import.meta.dirname, '../fixtures', n)
// Runs named steps against one app instance; a failure is reported with a screenshot and the rest continue.
export async function suite(name, fn) {
  const shots = process.env.SHOTS || path.join(os.tmpdir(), 'classdf-shots'), a = await launch({ shots }), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'classdf-out-')); let bad = 0, ok = 0
  a.tmp = tmp; a.name = name
  // Samples are always opened as throwaway copies, so no test can save over the originals.
  let copies = 0; const own = p => { if (path.dirname(p) !== path.dirname(fixture('x'))) return p; const d = path.join(tmp, 'copy' + copies++); fs.mkdirSync(d); fs.copyFileSync(p, path.join(d, path.basename(p))); return path.join(d, path.basename(p)) }
  a.saveAs = async (kind, to) => { await a.queue('save', to); await a.key('S', 10); await a.until(`!!document.querySelector('.formats')`); await a.ev(`[...document.querySelectorAll('.formats button')].find(b=>b.querySelector('b').firstChild.data===${JSON.stringify(kind)}).click()`) }
  a.open = async (...f) => { f = f.map(own); const n = await a.ev('classdf.docs.value.length'); await a.queue('open', f); await a.key('o', 2); for (const x of f) if (/\.(md|docx)$/i.test(x)) { await a.text('As a PDF'); await sleep(300) } await a.until(`classdf.docs.value.length>=${n + f.length}`, 'documents to open', 12000); await a.ready(); await a.key('2', 2); await sleep(350) }
  // Documents that can be edited ask first; tests of the PDF side answer "As a PDF".
  a.ready = async () => { await a.until(`!!document.querySelector('.page canvas[data-key]')`, 'page render'); await sleep(350) }
  a.tool = async t => { await a.key('Escape'); await a.key('k', 2); await sleep(120); await a.type(t); await sleep(120); await a.key('Enter'); await sleep(420) }
  a.do = (m, args = {}) => a.ev(`classdf.engine(${JSON.stringify(m)},{doc:classdf.active.value.id,...${JSON.stringify(args)}}).then(r=>r instanceof Uint8Array?r.length:r)`)
  a.plain = p => a.do('plain', { page: p }); a.layer = p => a.do('layer', { page: p }); a.n = () => a.ev('classdf.active.value.pages.value.length'); a.idle = () => a.until(`!document.querySelector('.busy')`, 'work to finish', 20000)
  a.toast = t => a.until(`[...document.querySelectorAll('.toast')].some(x=>x.textContent.includes(${JSON.stringify(t)}))`, `“${t}”`, 12000)
  a.penPt = async (p, pts, o) => { const [x, y] = await a.pt(p, 0, 0), [x1] = await a.pt(p, 100, 0), s = (x1 - x) / 100; await a.pen(pts.map(q => [x + q[0] * s, y + q[1] * s, q[2]]), o); await a.settle() }; a.settle = async () => { await sleep(300) }; a.label = l => a.click(`[aria-label="${l}"]`)
  a.dragPt = async (p, x0, y0, x1, y1, n) => { const s = await a.pt(p, x0, y0), e = await a.pt(p, x1, y1); await a.drag(...s, ...e, n); await a.settle() }; a.clickPt = async (p, x, y, o) => { await a.click(...await a.pt(p, x, y), o); await a.settle() }
  a.set = async (label, v) => { await a.ev(`(()=>{const l=[...document.querySelectorAll('.sheet label')].find(x=>x.textContent.trim().startsWith(${JSON.stringify(label)}));const e=l.control||l.parentElement.querySelector('input,select');const p=Object.getPrototypeOf(e);Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(60) }
  a.submit = async () => { await a.click('.sheet button[type=submit]'); await sleep(150) }
  const step = async (n, f) => { const before = a.errors.length, t0 = Date.now(); try { await f(); const e = a.errors.slice(before); if (e.length) throw new Error('console: ' + e.join(' | ').slice(0, 500)); ok++; console.log(`  ok  ${name}: ${n} (${((Date.now() - t0) / 1000).toFixed(1)}s)`) } catch (e) { bad++; console.log(`FAIL  ${name}: ${n}\n      ${String(e.message || e).slice(0, 700)}`); await a.shot(`fail-${name}-${bad}`).catch(() => { }); await a.key('Escape').catch(() => { }); await a.key('Escape').catch(() => { }) } }
  a.eq = (x, y, m = '') => { if (JSON.stringify(x) !== JSON.stringify(y)) throw new Error(`${m} expected ${JSON.stringify(y)}, got ${JSON.stringify(x)}`) }; a.ok = (x, m) => { if (!x) throw new Error(m || 'assertion failed') }
  try { await fn(a, step) } catch (e) { bad++; console.log(`FAIL  ${name}: aborted\n      ${e.message}`) } await a.quit(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(`${name}: ${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0)
}
