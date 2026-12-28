// A second document (or another place in the same one) next to the one you are working on.
import { useRef, useEffect, useState } from 'preact/hooks'
import { engine, host } from './engine.js'
import { docs, active, beside, guard } from './state.js'
import { openFile } from './actions.js'
import { viewport } from './viewer.jsx'
import { Btn, cx } from './ui.jsx'

export async function openBeside() { const d = active.value; if (!d) return; if (beside.value) return beside.value = null; beside.value = { doc: docs.value.find(x => x !== d) ?? d, link: false } }
function Leaf({ d, i, root }) { // drawn when near, dropped when far
  const ref = useRef(), p = d.pages.value[i], ver = d.ver.value[i], [near, setNear] = useState(false), [w, setW] = useState(0)
  useEffect(() => { const io = new IntersectionObserver(([x]) => { setNear(x.isIntersecting); setW(Math.round(ref.current?.clientWidth / 40) * 40) }, { root: root.current, rootMargin: '500px' }); io.observe(ref.current); return () => io.disconnect() }, [])
  useEffect(() => { const c = ref.current; if (!near) { c.width = c.height = 1; return } const ac = new AbortController(), t = setTimeout(() => engine('render', { doc: d.id, page: i, scale: Math.min(3, c.clientWidth * devicePixelRatio / p.w) }, { signal: ac.signal }).then(r => { if (ac.signal.aborted) return r.bitmap.close(); c.width = r.width; c.height = r.height; c.getContext('2d').drawImage(r.bitmap, 0, 0); r.bitmap.close() }, () => { }), 60); return () => { clearTimeout(t); ac.abort() } }, [near, ver, w, d])
  return <canvas ref={ref} data-leaf={i} style={{ aspectRatio: `${p.w}/${p.h}` }} />
}
export function Beside() {
  const b = beside.value, ref = useRef(), me = useRef(), [wide, setWide] = useState(50), d = b && docs.value.includes(b.doc) ? b.doc : null; useEffect(() => { if (b && !d) beside.value = null }, [d])
  // Linked: both scroll by the same share of their length.
  useEffect(() => { if (!b?.link) return; const el = viewport.el, r = ref.current; if (!el || !r) return; let lead = null, t = 0; const follow = (a, z) => () => { if (lead && lead !== a) return; lead = a; clearTimeout(t); t = setTimeout(() => { lead = null }, 120); z.scrollTop = a.scrollTop / Math.max(1, a.scrollHeight - a.clientHeight) * (z.scrollHeight - z.clientHeight) }, f = follow(el, r), g = follow(r, el); el.addEventListener('scroll', f, { passive: true }); r.addEventListener('scroll', g, { passive: true }); f(); return () => { el.removeEventListener('scroll', f); r.removeEventListener('scroll', g) } }, [b?.link, d, active.value])
  if (!d) return null; const pick = guard(async e => { const v = e.currentTarget.value; if (v !== 'file') return beside.value = { ...b, doc: docs.value.find(x => x.id === +v) }; e.currentTarget.value = d.id; const [f] = await host.call('pick', { kind: 'open', multi: false }); if (!f) return; const now = active.value, o = await openFile(f); if (o) { active.value = now; beside.value = { ...b, doc: o } } })
  const drag = e => { const el = e.currentTarget, box = me.current.parentElement.getBoundingClientRect(); el.setPointerCapture(e.pointerId); const mv = m => setWide(Math.max(22, Math.min(75, (box.right - m.clientX) / box.width * 100))); el.addEventListener('pointermove', mv); el.addEventListener('pointerup', () => el.removeEventListener('pointermove', mv), { once: true }) }
  return <section class="beside" ref={me} style={{ flex: `0 0 ${wide}%` }} aria-label="Second document"><i class="divider" onPointerDown={drag} /><header><select aria-label="Document on this side" value={d.id} onChange={pick}>{docs.value.map(x => <option key={x.id} value={x.id}>{x.name.value}{x === active.value ? ' (the same one)' : ''}</option>)}<option value="file">Open a file…</option></select><span class="grow" /><Btn icon="link" size={16} tip="Scroll both together" on={b.link} onClick={() => { beside.value = { ...b, link: !b.link } }} />{d !== active.value && <Btn icon="swap" size={16} tip="Swap sides, to write on this one" onClick={() => { const a = active.value; active.value = d; beside.value = { ...b, doc: a } }} />}<Btn icon="x" size={16} tip="Close" onClick={() => { beside.value = null }} /></header><div class="leaves" ref={ref} key={d.id}>{d.pages.value.map((_, i) => <Leaf key={i} d={d} i={i} root={ref} />)}</div></section>
}
void cx
