// Talks to the PDF engine workers. `main` holds open documents; `jobs` does heavy work without blocking scrolling.
function connect() {
  const w = new Worker('/worker.js', { type: 'module' }), wait = new Map(); let seq = 0
  // The worker cannot receive anything until its WebAssembly has loaded, so hold requests until then.
  let held = []; const post = (m, t = []) => held ? held.push([m, t]) : w.postMessage(m, t)
  w.onmessage = ({ data }) => {
    if (data.ready) { const h = held; held = null; h.forEach(x => w.postMessage(...x)); return }
    const p = wait.get(data.id); if (!p) return
    if (data.progress !== undefined) return p.progress?.(data.progress)
    wait.delete(data.id)
    data.error ? p.no(Object.assign(new Error(data.error.message), { code: data.error.code })) : p.ok(data.result)
  }
  w.onerror = e => { for (const p of wait.values()) p.no(new Error('The PDF engine stopped unexpectedly. ' + (e.message || ''))); wait.clear() }
  const call = (method, args, { progress, signal, transfer } = {}) => new Promise((ok, no) => {
    const id = ++seq; wait.set(id, { ok, no, progress }); post({ id, method, args }, transfer)
    signal?.addEventListener('abort', () => post({ cancel: id }), { once: true })
  })
  call.stop = () => w.terminate(); return call
}
const main = connect()
// Drawing pages leaves large leftovers behind. When it stops for a moment, hand that memory back.
let drawn = 0, calm = 0
export const engine = (method, ...a) => { if (/^(render|thumb|open|save)$/.test(method)) { drawn++; clearTimeout(calm); calm = setTimeout(() => { if (drawn < 4) return; drawn = 0; globalThis.gc?.() }, 3000) } return main(method, ...a) }
// The second engine is only for heavy work. It holds memory for as long as it lives, so it goes once it has been idle.
let jobsRef, using = 0, idle, open = 0
export async function jobs(method, ...a) { clearTimeout(idle); using++; jobsRef ??= connect(); try { const r = await jobsRef(method, ...a); if (method === 'open') open++; if (method === 'close') open--; return r } finally { if (!--using) idle = setTimeout(() => { if (using || open > 0) return; jobsRef?.stop(); jobsRef = null; open = 0 }, 20000) } }
export const host = window.host

// Run a method against a private copy of a document in the jobs worker.
export async function onCopy(doc, method, args = {}, opts) {
  const bytes = await engine('save', { doc: doc.id, encrypt: null })
  const t = await jobs('open', { bytes, name: doc.name.value }, { transfer: [bytes.buffer] })
  try { return await jobs(method, { doc: t.id, ...args }, opts) } finally { jobs('close', { doc: t.id }) }
}
