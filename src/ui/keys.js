// Shortcuts as data. Commands register here with default keys; the user's own choices live in settings
// as {command: [combo, …]}, so an empty list means "no shortcut".
import { signal } from '@preact/signals'
import { settings, setSettings, style, active, view, fail } from './state.js'

export const commands = new Map() // id → {id, title, group, keys, run, read, typing, any}
export const register = list => list.forEach(c => commands.set(c.id, { keys: [], ...c }))
export const editing = signal(null) // {tab:'keys'|'pen', record?:id} while the shortcut editor is open

export const keysOf = id => settings.value.shortcuts?.[id] ?? commands.get(id)?.keys ?? []
export const keyOf = id => keysOf(id)[0] // the one shown in tooltips and menus
export const isCustom = id => !!settings.value.shortcuts && id in settings.value.shortcuts
export const ownerOf = combo => [...commands.keys()].find(id => keysOf(id).includes(combo))
const put = map => setSettings({ shortcuts: map })
export function bind(id, combo) { // a combination can only do one thing, so take it from whatever had it
  const map = { ...settings.value.shortcuts }, was = ownerOf(combo); if (was && was !== id) map[was] = keysOf(was).filter(k => k !== combo)
  map[id] = [...keysOf(id).filter(k => k !== combo), combo]; put(map); return was && was !== id ? was : null
}
export const unbind = (id, combo) => put({ ...settings.value.shortcuts, [id]: keysOf(id).filter(k => k !== combo) })
export function reset(id) { // back to the original keys, unless another command is using them now
  const map = { ...settings.value.shortcuts }; delete map[id]; const free = commands.get(id).keys.filter(k => ![...commands.keys()].some(x => x !== id && (map[x] ?? commands.get(x).keys).includes(k))); if (free.length !== commands.get(id).keys.length) map[id] = free; put(map)
}
export const resetAll = () => put({})

const NAMES = { ' ': 'Space', Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Delete: 'Del' }
// "Ctrl+Shift+S" for a key press, or '' while only modifiers are down. Digits go by position and letters by
// meaning, so shortcuts hold up on any keyboard layout. Pen and tablet buttons that send keys work as well.
export function comboOf(e) {
  let k = e.key, shift = e.shiftKey; if (!k || /^(Control|Shift|Alt|AltGraph|Meta|OS|CapsLock|NumLock|Dead|Process|Unidentified)$/.test(k)) return ''
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code || ''), letter = /^Key([A-Z])$/.exec(e.code || '')
  if (digit) k = digit[1]; else if (k.length === 1 && /[a-z]/i.test(k)) k = k.toUpperCase(); else if (k.length === 1 && letter && !/^[\x21-\x7e]$/.test(k)) k = letter[1]; else if (k.length === 1 && k !== ' ') shift = false // the symbol already says Shift was needed
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', shift && 'Shift', e.metaKey && 'Win', NAMES[k] ?? k].filter(Boolean).join('+')
}
export const comboOfMouse = e => e.pointerType === 'mouse' && e.button > 2 ? [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', `Mouse ${e.button + 1}`].filter(Boolean).join('+') : ''
// Keys that always do their usual job: moving, typing, cancelling, deleting.
export const FIXED = /^(Shift\+)?(Esc|Enter|Tab|Backspace|Del|Space|Up|Down|Left|Right|PageUp|PageDown|Home|End)$/

/* ---------- pen buttons ---------- */
export const PEN_BUTTONS = [['side', 'Side button', 'The button under your finger.'], ['side2', 'Second side button', 'Only on pens with two.'], ['tail', 'Eraser end', 'The other end of the pen, if it has one.']]
export const PEN_DRAW = () => [['eraser', 'Erase'], ['lasso', 'Lasso select'], ['marker', 'Highlight'], ...style.value.pens.map((_, k) => ['ink:' + k, `Write with pen ${k + 1}`]), ['laser', 'Red light'], ['hand', 'Move the page'], ['space', 'Make space'], ['none', 'Do nothing']]
const PEN = { side: { draw: 'eraser', tap: '' }, side2: { draw: 'lasso', tap: 'undo' }, tail: { draw: 'eraser', tap: '' } }
export const penOf = b => ({ ...PEN[b], ...settings.value.pen?.[b] })
export const setPen = (b, p) => setSettings({ pen: { ...settings.value.pen, [b]: { ...penOf(b), ...p } } })
export const resetPen = () => setSettings({ pen: {} })
// Which special button a pen is using right now, or null for the plain tip.
export const penButton = e => e.pointerType !== 'pen' ? null : e.button === 5 || e.buttons & 32 ? 'tail' : e.button === 2 || e.buttons & 2 ? 'side' : e.button === 1 || e.buttons & 4 ? 'side2' : null

/* ---------- running ---------- */
// Tools in the "All tools" list that are the same thing as a command with another name.
export const ALIAS = { pen: 'ink', numbermark: 'number', inserttext: 'insert', filemark: 'file', measure: 'distance', stamps: 'stamp', shapes: 'rect', comments: 'p:comments', signature: '!signature', certify: '!certify', addimage: '!addimage', moreshapes: '!moreshapes', calc: 'p:calc', ai: 'p:ai', ruler: '!ruler', plot: '!plot', equation: '!equation', stats: '!stats', protractor: '!protractor', compass: '!compass', coveranswers: 'cover', ocrarea: 'ocr' }
export const commandOf = id => commands.has(ALIAS[id] ?? id) ? ALIAS[id] ?? id : 'run:' + id
export function runCommand(id) { const c = commands.get(id), d = active.value; if (!c || (!d && !c.any) || (c.read && view.value !== 'read')) return false; Promise.resolve(c.run(d)).catch(fail); return true }
// Returns true when a shortcut handled the event.
export function dispatch(e, typing) {
  const combo = e.type === 'keydown' ? comboOf(e) : comboOfMouse(e), id = combo && ownerOf(combo); if (!id) return false
  if (typing && !(commands.get(id).typing && /^(Ctrl|Alt|Win)\+|^(Shift\+)?F\d+$/.test(combo))) return false
  if (e.repeat && !/^(undo|redo|zoom|thick|thin|find)/.test(id)) { e.preventDefault(); return true }
  if (!runCommand(id)) return false; e.preventDefault(); return true
}
