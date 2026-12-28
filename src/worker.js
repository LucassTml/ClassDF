import { api, setFontProvider } from './engine/api.js'

setFontProvider(style => {
  const x = new XMLHttpRequest(), q = new URLSearchParams(Object.entries(style).filter(([k, v]) => k !== 'font' && k !== 'text' && v != null && v !== false))
  x.open('GET', '/font?' + q, false); x.responseType = 'arraybuffer'; x.send()
  return x.status === 200 && x.response.byteLength ? new Uint8Array(x.response) : null
})

const buffers = (v, out = new Set(), d = 0) => {
  if (!v || typeof v !== 'object' || d > 4) return out
  if (ArrayBuffer.isView(v)) out.add(v.buffer); else if (v instanceof ImageBitmap) out.add(v)
  else if (Array.isArray(v)) { if (typeof v[0] === 'object') v.forEach(x => buffers(x, out, d + 1)) } else Object.values(v).forEach(x => buffers(x, out, d + 1))
  return out
}

// Visible-page renders jump ahead of thumbnails and of anything cancelled while queued.
const queue = []; let busy = false
const rank = { render: 1, text: 2, layer: 2, thumb: 5 }
async function pump() {
  if (busy) return; busy = true
  while (queue.length) {
    let k = 0; for (let i = 1; i < queue.length; i++) if (queue[i].p < queue[k].p) k = i
    const { id, method, args } = queue.splice(k, 1)[0]
    try {
      let r = await api[method === 'thumb' ? 'render' : method](args ?? {}, progress => postMessage({ id, progress }))
      if (r?.data instanceof Uint8ClampedArray) { const { data, width, height, ...rest } = r; r = { ...rest, width, height, bitmap: await createImageBitmap(new ImageData(data, width, height)) } }
      postMessage({ id, result: r }, [...buffers(r)])
    } catch (e) { postMessage({ id, error: { message: e?.message || String(e), code: e?.code } }) }
    if (queue.length) await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) })
  }
  busy = false; clearTimeout(quiet); quiet = setTimeout(tidy, 2500)
}
// Once things go quiet, let go of decoded pictures and give unused memory back.
let quiet = 0
function tidy() { api.tidy(); globalThis.gc?.() }
onmessage = ({ data }) => {
  if (data.cancel) { const k = queue.findIndex(q => q.id === data.cancel); if (k >= 0) { postMessage({ id: data.cancel, error: { message: 'cancelled', code: 'CANCELLED' } }); queue.splice(k, 1) } return }
  queue.push({ ...data, p: rank[data.method] ?? 0 }); pump()
}
postMessage({ ready: true })
