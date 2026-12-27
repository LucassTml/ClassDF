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
  return (method, args, { progress, signal, transfer } = {}) => new Promise((ok, no) => {
    const id = ++seq; wait.set(id, { ok, no, progress }); post({ id, method, args }, transfer)
    signal?.addEventListener('abort', () => post({ cancel: id }), { once: true })
  })
}
export const engine = connect()
let jobsRef; export const jobs = (...a) => (jobsRef ??= connect())(...a)
export const host = window.host

// Run a method against a private copy of a document in the jobs worker.
export async function onCopy(doc, method, args = {}, opts) {
  const bytes = await engine('save', { doc: doc.id, encrypt: null })
  const t = await jobs('open', { bytes, name: doc.name.value }, { transfer: [bytes.buffer] })
  try { return await jobs(method, { doc: t.id, ...args }, opts) } finally { jobs('close', { doc: t.id }) }
}
