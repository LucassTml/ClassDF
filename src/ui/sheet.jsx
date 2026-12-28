import { useState, useEffect, useRef } from 'preact/hooks'
import { host, engine } from './engine.js'
import { sheet, active, fail, guard } from './state.js'
import { byId } from './tools.jsx'
import { Btn, Icon, Seg, Slider, Toggle, Swatches, cx, own } from './ui.jsx'

const memory = {} // last used values per tool, for this session
export function Sheet() { const s = sheet.value, t = s && byId(s.id), d = active.value; return t && (t.any || d) ? <Form key={t.id + (t.any ? '' : d.id)} t={t} d={d} /> : null }
const val = (x, a) => typeof x === 'function' ? x(a) : x

function Form({ t, d }) {
  const [fields] = useState(() => val(t.fields, d) || []), [v, setV] = useState(() => ({ ...Object.fromEntries(fields.filter(f => f.k).map(f => [f.k, val(f.def, d)])), ...(!t.fresh && memory[t.id] || {}) })), [busy, setBusy] = useState(false), [err, setErr] = useState(''), ref = useRef()
  const set = (k, x) => { setErr(''); setV(o => { const n = { ...o, [k]: x }; memory[t.id] = Object.fromEntries(Object.entries(n).filter(([q]) => !/^(files|password|user|owner|id|with|after|title|author|subject|keywords|what|theme|tint)$/.test(q))); return n }) }
  useEffect(() => { t.enter?.(d); if (!t.enter) ref.current.querySelector('input:not([type=checkbox]):not([type=range]):not([type=color]),textarea')?.focus({ preventScroll: true }); return () => t.leave?.(d) }, [])
  const go = async fn => { if (busy) return; setBusy(true); setErr(''); try { await d?.flush?.(); await fn(d, v) } catch (e) { if (e.code !== 'CANCELLED') { console.error(e); setErr(e.message) } } setBusy(false) }
  const desc = val(t.desc, d)
  return <form class="sheet" ref={ref} aria-label={t.title} onSubmit={e => { e.preventDefault(); if (t.run) go(t.run) }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); sheet.value = null } own(e) }}>
    <header><h2>{t.title}</h2><Btn icon="x" tip="Close" onClick={() => { sheet.value = null }} /></header>
    <div class="body">{desc && <p class="desc">{desc}</p>}{fields.map(f => (!f.show || f.show(v)) && <Input key={f.k} f={f} v={v} d={d} set={x => { set(f.k, x); f.live?.(x) }} act={() => go(f.run)} />)}</div>
    {(t.run || t.also) && <footer>{err && <p class="err" role="alert">{err}</p>}<div class="foot">{t.also && (!t.also.show || t.also.show(d)) && <Btn label={t.also.label} disabled={busy} onClick={() => go(t.also.run)} />}<span class="grow" />{t.run && <Btn kind={cx('primary', t.danger && 'danger')} type="submit" label={t.ok || 'Apply'} disabled={busy} onClick={undefined} />}</div></footer>}
  </form>
}
function Input({ f, v, d, set, act }) {
  const x = v[f.k], label = val(f.label, v), opts = val(f.options, d)
  if (f.type === 'note') return <p class="tip">{f.text()}</p>
  if (f.type === 'action') return <Btn icon={f.icon} label={label} class="wide" onClick={act} />
  if (f.type === 'toggle') return <Toggle label={label} hint={f.hint} value={x} onChange={set} />
  if (f.type === 'count') return <Marks d={d} />
  if (f.type === 'files') return <Files list={x} set={set} label={label} />
  const id = 'f-' + f.k, wrap = c => <div class="fieldset"><label for={id}>{label}</label>{c}{f.hint && <small>{f.hint}</small>}</div>
  if (f.type === 'seg') return wrap(<Seg label={label} value={x} options={opts} onChange={set} />)
  if (f.type === 'slider') return wrap(<Slider label={label} value={x} min={f.min} max={f.max} unit={f.unit} onChange={set} />)
  if (f.type === 'color') return wrap(<Swatches value={x} onChange={set} list={f.list} />)
  if (f.type === 'checks') return wrap(<div class="checks">{opts.map(o => <label class="chip" key={o.value}><input type="checkbox" checked={x.includes(o.value)} onChange={e => set(e.currentTarget.checked ? [...x, o.value] : x.filter(q => q !== o.value))} /><span>{o.label}</span></label>)}</div>)
  if (f.type === 'select') return wrap(<select id={id} value={x} onChange={e => { const o = opts.find(o => String(o.value ?? o) === e.currentTarget.value); set(o?.value ?? o) }}>{opts.map(o => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}</select>)
  if (f.type === 'pages') { const custom = !['all', 'current', 'odd', 'even'].includes(x); return wrap(<><select id={id} value={custom ? 'custom' : x} onChange={e => set(e.currentTarget.value === 'custom' ? '' : e.currentTarget.value)}><option value="all">All pages</option><option value="current">Current page</option><option value="odd">Odd pages</option><option value="even">Even pages</option><option value="custom">Choose pages…</option></select>{custom && <input aria-label="Page range" placeholder="1-3, 8, 10-end" value={x} onInput={e => set(e.currentTarget.value || ' ')} />}</>) }
  if (f.type === 'image') return wrap(<Btn icon="image" class="wide" label={x?.name || 'Choose image'} onClick={guard(async () => { const [q] = await host.call('pick', { kind: 'image', multi: false }); if (!q) return; const b = await createImageBitmap(new Blob([q.bytes])); let bytes = q.bytes; if (!/\.(png|jpe?g)$/i.test(q.name)) { const c = new OffscreenCanvas(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0); bytes = new Uint8Array(await (await c.convertToBlob()).arrayBuffer()) } set({ name: q.name, bytes, ratio: b.height / b.width }) })} />)
  if (f.type === 'cert') return wrap(<Btn icon="cert" class="wide" label={x?.name || 'Choose file'} onClick={guard(async () => { const [q] = await host.call('pick', { kind: 'cert', multi: false }); if (q) set(q) })} />)
  return wrap(<input id={id} type={f.type} min={f.min} max={f.max} step={f.type === 'number' ? 'any' : undefined} autocomplete="off" value={x ?? ''} onInput={e => set(e.currentTarget.value)} />)
}
function Files({ list, set, label }) {
  const [drag, setDrag] = useState(-1), [over, setOver] = useState(false), latest = useRef(list); latest.current = list
  const add = guard(async fs => set([...latest.current, ...fs])), take = async e => { e.preventDefault(); e.stopPropagation(); setOver(false); if (drag >= 0) return; add(await Promise.all([...e.dataTransfer.files].map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))) }
  return <div class={cx('fieldset files', over && 'over')} onDragOver={e => { e.preventDefault(); e.stopPropagation(); if (drag < 0) setOver(true) }} onDragLeave={() => setOver(false)} onDrop={take}><label>{label}</label>
    {list.length > 0 && <ul>{list.map((f, k) => <li key={f.name + k} draggable class={drag === k ? 'drag' : ''} onDragStart={e => { setDrag(k); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDrag(-1)} onDragEnter={() => { if (drag < 0 || drag === k) return; const n = [...list]; n.splice(k, 0, ...n.splice(drag, 1)); setDrag(k); set(n) }}><Icon name="file" size={16} /><span>{f.name}</span>{k > 0 && <Btn icon="up" size={14} tip="Move up" onClick={() => { const n = [...list]; n.splice(k - 1, 0, ...n.splice(k, 1)); set(n) }} />}<Btn icon="x" size={14} tip="Remove" onClick={() => set(list.filter((_, j) => j !== k))} /></li>)}</ul>}
    <button type="button" class="drop" onClick={guard(async () => add(await host.call('pick', { kind: 'open' })))}><Icon name="plus" /><span>{list.length ? 'Add more' : 'Choose files or drop them here'}</span></button></div>
}
function Marks({ d }) { const [n, set] = useState(null), r = d.rev.value; useEffect(() => { let on = true; engine('comments', { doc: d.id }).then(a => on && set(a.filter(x => x.type === 'Redact').length), fail); return () => { on = false } }, [r]); return n ? <p class="tip strong">{n} {n === 1 ? 'area' : 'areas'} marked</p> : null }
