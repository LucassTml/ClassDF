// A calculator in the side panel. What you type and past answers stay while the app is open.
import { useRef, useEffect } from 'preact/hooks'
import { signal } from '@preact/signals'
import { host } from './engine.js'
import { settings, setSettings, style, tool, toast, guard, author, view } from './state.js'
import { run, format } from '../calc.js'
import { viewport } from './viewer.jsx'
import { Btn, Seg, cx, own } from './ui.jsx'

const text = signal(''), past = signal([]), vars = signal({ ans: 0 }), second = signal(false), error = signal(''), done = signal(false)
const opt = () => ({ mode: 'simple', deg: true, ...settings.value.calc }), setOpt = p => setSettings({ calc: { ...opt(), ...p } })
const work = s => run(s, { deg: opt().deg, vars: vars.value })

// [face, what it types, face after "2nd", what that types]. "=" and friends are handled by name.
const SCI = [['2nd', '!2nd'], ['deg', '!deg'], ['π', 'π'], ['e', 'e'], ['Ans', 'Ans'],
  ['sin', 'sin(', 'sin⁻¹', 'asin('], ['cos', 'cos(', 'cos⁻¹', 'acos('], ['tan', 'tan(', 'tan⁻¹', 'atan('], ['x²', '²', 'x³', '³'], ['xʸ', '^', 'ʸ√x', 'root('],
  ['√', '√(', '∛', '∛('], ['ln', 'ln(', 'eˣ', 'e^('], ['log', 'log(', '10ˣ', '10^('], ['n!', '!', '|x|', 'abs('], ['1/x', '^(-1)', 'mod', ' mod '],
  ['nCr', 'nCr(', 'gcd', 'gcd('], ['nPr', 'nPr(', 'lcm', 'lcm('], [',', ', '], ['x', 'x', 'y', 'y'], ['x =', 'x = ', 'y =', 'y = ']]
const TIPS = { nCr: 'Combinations: nCr(5, 2)', nPr: 'Arrangements: nPr(5, 2)', 'ʸ√x': 'Any root: root(32, 5)', ',': 'Between two numbers', 'x =': 'Store a number: x = 5', Ans: 'The last answer', gcd: 'Greatest common divisor', lcm: 'Least common multiple', mod: 'Remainder of a division' }
const PAD = [['C', '!clear'], ['(', '('], [')', ')'], ['÷', '÷'], ['7', '7'], ['8', '8'], ['9', '9'], ['×', '×'], ['4', '4'], ['5', '5'], ['6', '6'], ['−', '−'], ['1', '1'], ['2', '2'], ['3', '3'], ['+', '+'], ['0', '0'], ['.', '.'], ['%', '%'], ['=', '!equals']]

// Put a result on the page you are looking at.
export const placeText = guard(async (d, s) => {
  view.value = 'read'; const page = d.current.value, el = document.querySelector(`[data-page="${page}"]`), p = d.pages.value[page], k = d.scale(), size = Math.max(12, style.value.fontSize), w = Math.min(p.w - 20, s.length * size * 0.58 + 12); let y = p.h * 0.4
  if (el && viewport.el) { const r = el.getBoundingClientRect(), v = viewport.el.getBoundingClientRect(); y = Math.max(10, Math.min(p.h - 40, ((v.top + v.bottom) / 2 - r.top) / k)) } const x = Math.max(10, (p.w - w) / 2)
  const id = await d.do('addAnnot', { page, annot: { type: 'FreeText', rect: [x, y, x + w, y + size * 1.3 + 4], contents: s, font: { name: 'Helv', size, color: style.value.text }, background: null, author: author() } }); tool.value = 'select'; d.picked.value = { kind: 'annot', page, id }
})

export function Calculator({ d, title }) {
  const ref = useRef(), o = opt(), s = text.value, sci = o.mode === 'sci'; let live = ''
  if (s.trim() && !done.value) try { const r = work(s); live = format(r.value); if (live === s.trim()) live = '' } catch { }
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [])
  const set = (v, at) => { error.value = ''; done.value = false; text.value = v; requestAnimationFrame(() => { const e = ref.current; if (e) { e.focus({ preventScroll: true }); e.setSelectionRange(at ?? v.length, at ?? v.length); e.scrollLeft = 1e6 } }) }
  const insert = t => { // after an answer, a number starts over and an operator carries on
    if (done.value) return set(/^[÷×−+%^²³! ]/.test(t) ? text.value + t : t); const e = ref.current, a = e?.selectionStart ?? s.length, b = e?.selectionEnd ?? s.length; set(s.slice(0, a) + t + s.slice(b), a + t.length)
  }
  const equals = () => { if (!s.trim() || done.value) return; try { const r = work(s), v = format(r.value); vars.value = { ...vars.value, ans: r.value, ...(r.name ? { [r.name]: r.value } : {}) }; const open = s.split('(').length - s.split(')').length; past.value = [{ s: s.trim() + ')'.repeat(Math.max(0, open)), v, n: Math.random() }, ...past.value].slice(0, 60); set(v); done.value = true } catch (x) { error.value = x.message } }
  const press = k => { if (k === '!clear') return set(''); if (k === '!equals') return equals(); if (k === '!2nd') return second.value = !second.value; if (k === '!deg') return setOpt({ deg: !o.deg }); insert(k); if (sci) second.value = false }
  const key = e => { if (e.key === 'Enter' || e.key === '=' && !/^\s*\p{L}[\p{L}\d]*\s*$/u.test(s)) { e.preventDefault(); equals() } else if (e.key === 'Escape') { e.stopPropagation(); s ? set('') : e.currentTarget.blur() } else if (!e.ctrlKey && !e.altKey && { '*': 1, '/': 1, '-': 1 }[e.key]) { e.preventDefault(); insert({ '*': '×', '/': '÷', '-': '−' }[e.key]) } else if (done.value && e.key.length === 1 && !e.ctrlKey && !e.altKey) { e.preventDefault(); insert(e.key) } own(e) }
  const Key = ([face, t, face2, t2], k, l) => { const on = second.value && face2, f = on ? face2 : face; return <button type="button" key={face} class={cx('key', /^[\d.]$/.test(face) && 'num', face === '=' && 'eq', face === '2nd' && second.value && 'on')} aria-label={{ '!clear': 'Clear', '!equals': 'Equals', '!deg': o.deg ? 'Degrees. Switch to radians' : 'Radians. Switch to degrees', '÷': 'Divide', '×': 'Multiply', '−': 'Subtract', '+': 'Add' }[t]} data-tip={TIPS[f]} onPointerDown={e => e.preventDefault()} onClick={() => press(on ? t2 : t)}>{t === '!deg' ? (o.deg ? 'deg' : 'rad') : f}</button> }
  return <div class="calc"><header><h2>{title}</h2><span class="grow" /><Seg label="Kind of calculator" value={o.mode} onChange={v => setOpt({ mode: v })} options={[{ value: 'simple', label: 'Simple' }, { value: 'sci', label: 'Scientific' }]} /></header>
    <div class="screen"><input ref={ref} aria-label="Calculation" inputMode="none" spellcheck={false} autocomplete="off" placeholder="0" value={s} onInput={e => { error.value = ''; done.value = false; text.value = e.currentTarget.value }} onKeyDown={key} /><output class={error.value ? 'bad' : ''}>{error.value || (live && '= ' + live) || (done.value && past.value[0] ? past.value[0].s + ' =' : '')}</output><Btn icon="back" size={16} tip="Delete one character" onClick={() => { const e = ref.current, a = e.selectionStart, b = e.selectionEnd; done.value ? set('') : a !== b ? set(s.slice(0, a) + s.slice(b), a) : a && set(s.slice(0, a - 1) + s.slice(a), a - 1) }} /></div>
    {sci && <div class="keypad sci">{SCI.map(Key)}</div>}<div class="keypad">{PAD.map(Key)}</div>
    <div class="scroll past">{past.value.map(p => <div class="sum" key={p.n}><button type="button" data-tip="Use this answer" onClick={() => insert(p.v)}><small>{p.s}</small><b>{p.v}</b></button><Btn icon="copy" size={14} class="reveal" tip="Copy the answer" onClick={guard(async () => { await host.call('copyText', p.v.replace('−', '-')); toast('Copied') })} /><Btn icon="addtext" size={14} class="reveal" tip="Write it on the page" onClick={() => placeText(d, /=/.test(p.s) ? p.s : `${p.s} = ${p.v}`)} /></div>)}{past.value.length > 1 && <Btn label="Clear history" class="wide" onClick={() => { past.value = [] }} />}</div></div>
}
