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
  const n = Math.min(pages.length, (navigator.hardwareConcurrency || 4) >= 8 && pages.length > 3 ? 2 : 1), ws = await workers(langs, n); let next = 0, done = 0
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

/* ---------- one area ---------- */
import { ask, settings, working, toast, tool } from './state.js'
import { host } from './engine.js'
let rest = 0
// Read just the marked part. One worker, small language files, and everything is let go half a minute later.
export async function readArea(d, page, r) {
  const langs = settings.value.ocrLangs || ['eng'], text = await working('Reading', async () => {
    const h = r[3] - r[1], scale = Math.min(300 / 72, Math.sqrt(7e6 / ((r[2] - r[0]) * h))), b = (await engine('render', { doc: d.id, page, scale, clip: r.map(v => Math.round(v * scale)) })).bitmap, c = new OffscreenCanvas(b.width + 40, b.height + 40), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.filter = 'grayscale(1)'; x.drawImage(b, 20, 20); b.close()
    clearTimeout(rest); const [w] = await workers(langs, 1); try { return (await w.recognize(await c.convertToBlob({ type: 'image/png' }))).data.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() } finally { rest = setTimeout(release, 30000) }
  }); if (!text) return toast('No text was found there. Try a slightly larger area, or another language under “Recognize text (OCR)”.')
  const v = await ask({ kind: 'found', title: 'Text found', value: text, langs }); if (!v) return; if (v.redo) { return readArea(d, page, r) } if (v.copy) { await host.call('copyText', v.text); return toast('Copied') }
  const size = 11, lines = v.text.split('\n'); const id = await d.do('addAnnot', { page, annot: { type: 'FreeText', rect: [r[0], r[1], Math.max(r[2], r[0] + 80), r[1] + lines.length * size * 1.3 + 6], contents: v.text, font: { name: 'Helv', size, color: '#111111' }, background: '#ffffff', author: settings.value.author || 'Me' } }); tool.value = 'select'; d.picked.value = { kind: 'annot', page, id }
}
