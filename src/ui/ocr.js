import { createWorker, OEM } from 'tesseract.js'
import { engine } from './engine.js'
export const LANGS = { eng: 'English', spa: 'Spanish', fra: 'French', deu: 'German', por: 'Portuguese', ita: 'Italian' }

let pool = null, poolKey = ''
async function workers(langs, n) {
  const key = langs.join('+'); if (pool && poolKey === key && pool.length >= n) return pool
  await release(); poolKey = key
  return pool = await Promise.all(Array.from({ length: n }, () => createWorker(langs, OEM.LSTM_ONLY, { workerPath: '/tess/worker.min.js', corePath: '/tess/core', langPath: '/tess/lang', workerBlobURL: false, gzip: true, cacheMethod: 'none' })))
}
export async function release() { const p = pool; pool = null; if (p) await Promise.all(p.map(w => w.terminate())) }

// Recognise pages and hand each result to `each(page, lines, text)`. Coordinates come back in page points.
export async function recognize(call, doc, pages, { langs, dpi = 300, progress, job, each }) {
  const n = Math.min(pages.length, Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) >> 2))), ws = await workers(langs, n); let next = 0, done = 0
  await Promise.all(ws.slice(0, n).map(async w => {
    while (next < pages.length && !job?.cancelled) {
      const page = pages[next++], png = await call('image', { doc, page, dpi, gray: true, annots: false }), { data } = await w.recognize(new Blob([png], { type: 'image/png' }), {}, { blocks: true, text: true }), k = 72 / dpi, lines = []
      for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
        const words = l.words.filter(x => x.text.trim() && x.confidence > 20).map(x => ({ text: x.text, bbox: [x.bbox.x0 * k, x.bbox.y0 * k, x.bbox.x1 * k, x.bbox.y1 * k] })); if (!words.length) continue
        lines.push({ words, height: (l.bbox.y1 - l.bbox.y0) * k, baseline: [l.baseline.x0 * k, l.baseline.y0 * k, l.baseline.x1 * k, l.baseline.y1 * k] })
      }
      await each(page, lines, data.text); progress?.(++done / pages.length)
    }
  }))
}
export const ocrDoc = (d, pages, o) => recognize(engine, d.id, pages, { ...o, each: async (page, lines, text) => { if (lines.length) await d.do('applyOcr', { page, lines }); o.text?.(page, text) } })
