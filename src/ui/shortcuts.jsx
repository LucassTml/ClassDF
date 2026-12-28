// The shortcut editor: press a key to set it, and choose what each pen button does.
import { useState, useRef, useEffect } from 'preact/hooks'
import { commands, keysOf, isCustom, bind, unbind, reset, resetAll, comboOf, comboOfMouse, FIXED, editing, PEN_BUTTONS, PEN_DRAW, penOf, setPen, resetPen, penButton } from './keys.js'
import { settings, style, ask, modal } from './state.js'
import { Btn, Icon, Seg, cx } from './ui.jsx'

const ORDER = ['Pens and drawing', 'Shapes and measuring', 'Math', 'Comments', 'Edit', 'View', 'File', 'Forms and signing', 'More tools']
const here = c => !c.id.startsWith('ink:') || !!style.value.pens[+c.id[4]] // only pens that exist
export function Shortcuts() {
  const e = editing.value, ref = useRef(), [rec, setRec] = useState(null), [q, setQ] = useState(''), [note, setNote] = useState(null), tab = e?.tab
  useEffect(() => { if (!e) return; if (!ref.current.open) ref.current.showModal(); setRec(e.record || null); setNote(null); setQ(''); if (e.record) setTimeout(() => ref.current?.querySelector('.recording')?.scrollIntoView({ block: 'center' }), 30); else ref.current.querySelector('input')?.focus() }, [e])
  const live = useRef(); useEffect(() => { if (!e) return; const h = ev => { if (!modal.value) live.current?.(ev) }; addEventListener('keydown', h, true); return () => removeEventListener('keydown', h, true) }, [!!e])
  if (!e) return null
  const done = () => { setRec(null); editing.value = null }
  const take = combo => {
    if (combo === 'Esc') { setRec(null); setNote(null); return } if (!combo) return
    if (FIXED.test(combo)) return setNote({ id: rec, text: `${combo} always does its usual job. Try another key, or add Ctrl, Alt or Shift.` })
    const from = bind(rec, combo); setNote({ id: rec, text: from ? `${combo} was “${commands.get(from).title}”. It has moved here.` : '' }); setRec(null)
  }
  const key = ev => { ev.stopPropagation(); if (rec) { ev.preventDefault(); return take(comboOf(ev)) } if (ev.key === 'Escape') { ev.preventDefault(); q ? setQ('') : done() } }
  // Listen on the window: swapping a clicked button for “Press keys…” takes the focus away from the dialog.
  live.current = key
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), list = [...commands.values()].filter(here).filter(c => words.every(w => `${c.title} ${c.group} ${keysOf(c.id).join(' ')}`.toLowerCase().includes(w)))
  const changed = Object.keys(settings.value.shortcuts || {}).length > 0
  return <dialog class="keys" ref={ref} aria-label="Shortcuts" onCancel={ev => { ev.preventDefault() }} onPointerDown={ev => { if (rec) { const m = comboOfMouse(ev); if (m) { ev.preventDefault(); return take(m) } if (!ev.target.closest('.recording')) setRec(null) } else if (ev.target === ref.current) done() }}>
    <div class="box"><header><h2>Shortcuts</h2><Seg label="Kind" value={tab} onChange={v => { editing.value = { tab: v } }} options={[{ value: 'keys', label: 'Keyboard' }, { value: 'pen', label: 'Pen buttons' }]} /><span class="grow" /><Btn icon="x" tip="Close" onClick={done} /></header>
      {tab === 'pen' ? <PenTab /> : <><div class="find"><Icon name="search" size={16} /><input aria-label="Search shortcuts" placeholder="Search by name or key" value={q} onInput={ev => { setQ(ev.currentTarget.value); setRec(null) }} /></div>
        <div class="scroll">{ORDER.map(g => { const l = list.filter(c => c.group === g); return l.length > 0 && <section key={g}><h3>{g}</h3>{l.map(c => <Row key={c.id} c={c} rec={rec === c.id} note={note?.id === c.id && note.text} start={() => { setNote(null); setRec(rec === c.id ? null : c.id) }} />)}</section> })}{!list.length && <p class="empty">Nothing matches “{q}”.</p>}</div>
        <footer><span>Click a shortcut, then press the new keys. Buttons on a tablet that send keys work too.</span><Btn label="Reset all" disabled={!changed} onClick={async () => { if (await ask({ kind: 'confirm', title: 'Reset every keyboard shortcut?', text: 'All of them go back to the original keys.', ok: 'Reset all' }) === true) resetAll() }} /></footer></>}
    </div></dialog>
}
function Row({ c, rec, note, start }) {
  const keys = keysOf(c.id)
  return <div class={cx('key-row', rec && 'recording')} data-command={c.id}><span>{c.title}{note && <small role="status">{note}</small>}</span>
    {isCustom(c.id) && !rec && <Btn icon="undo" size={14} class="reveal" tip="Back to the original" onClick={() => reset(c.id)} />}
    {rec ? <button type="button" class="cap wait" onClick={start}>Press keys…</button> : <>{keys.map(k => <span class="cap" key={k}>{k}<button type="button" aria-label={`Remove ${k} from ${c.title}`} onClick={() => unbind(c.id, k)}><Icon name="x" size={11} /></button></span>)}<button type="button" class={cx('cap add', keys.length > 0 && 'reveal')} aria-label={`Set a shortcut for ${c.title}`} onClick={start}>{keys.length ? <Icon name="plus" size={13} /> : 'Set'}</button></>}</div>
}
function PenTab() {
  const [seen, setSeen] = useState(null), taps = [...commands.values()].filter(here).filter(c => c.group !== 'More tools').sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group)), name = { side: 'Side button', side2: 'Second side button', tail: 'Eraser end' }
  const see = e => { e.preventDefault(); if (e.pointerType !== 'pen') return setSeen({ text: e.pointerType === 'touch' ? 'That was a finger. Use the pen.' : 'That was a mouse. Use the pen. If you did, its driver is sending mouse clicks: turn on pen (Windows Ink) mode in the driver.' }); const b = penButton(e); setSeen({ b, text: `${b ? name[b] : 'Tip'}, pressure ${Math.round(e.pressure * 100)}%` }) }
  return <><div class="scroll pen-tab">
    <div class={cx('pen-test', seen && 'seen')} onPointerDown={see} onPointerMove={e => { if (e.buttons && e.pointerType === 'pen') see(e) }} onContextMenu={e => e.preventDefault()}><Icon name="pressure" size={22} /><span>{seen ? seen.text : 'Touch here with your pen while holding a button, to see which one it is.'}</span></div>
    {PEN_BUTTONS.map(([b, title, hint]) => { const v = penOf(b); return <section key={b} class={cx('pen-row', seen?.b === b && 'used')}><h3>{title}<small>{hint}</small></h3>
      <label><span>Hold and draw</span><select aria-label={`${title}: hold and draw`} value={v.draw} onChange={e => setPen(b, { draw: e.currentTarget.value })}>{PEN_DRAW().map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label><span>Tap the page</span><select aria-label={`${title}: tap`} value={v.tap} onChange={e => setPen(b, { tap: e.currentTarget.value })}><option value="">Same as drawing</option>{ORDER.slice(0, -1).map(g => <optgroup key={g} label={g}>{taps.filter(c => c.group === g).map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</optgroup>)}</select></label></section> })}
  </div><footer><span>Some pens and tablets send keys instead of buttons. Set those under Keyboard.</span><Btn label="Reset pen" onClick={resetPen} /></footer></>
}
