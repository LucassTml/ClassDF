// Everything a key or pen button can do.
import { host } from './engine.js'
import { docs, active, tool, view, panel, palette, style, setStyle, toast, guard, addPen, MAX_PENS } from './state.js'
import { register, commands, editing, ALIAS } from './keys.js'
import { openDialog, save, close, undo, redo, newDoc, activate, selectedText, step } from './actions.js'
import { TOOLS, launch, toggleStraighten, toggleScratch } from './tools.jsx'
import { SHAPES } from '../ink/shapes.js'
import { GROUPS, useTool } from './chrome.jsx'
import { zoomTo, fitTo } from './viewer.jsx'
import { copyMarks, paste, duplicate, pickedIds, toggleRuler } from './marks.jsx'

const tab = by => () => { const i = docs.value.indexOf(active.value), n = docs.value.length; if (n) activate(docs.value[(i + by + n) % n]) }, show = id => () => { panel.value = panel.value === id ? null : id }
const width = by => () => { const s = style.value, r = v => Math.max(0.3, Math.round(v * by * 10) / 10); if (tool.value === 'marker') setStyle({ markerWidth: Math.min(36, r(s.markerWidth)) }); else if (tool.value === 'eraser') setStyle({ eraserSize: Math.min(60, Math.max(6, Math.round(s.eraserSize * by))) }); else setStyle({ pens: s.pens.map((p, k) => k === s.pen ? { ...p, width: Math.min(12, by > 1 ? Math.max(p.width + 0.1, r(p.width)) : r(p.width)) } : p) }) }
const copy = guard(async d => { if (pickedIds(d).length) return copyMarks(d); const t = await selectedText(d); if (!t) return; if (!d.info.value.perm.copy) throw new Error('This document does not allow copying text.'); await host.call('copyText', t); toast('Copied') })

const C = (id, title, group, keys, run, o) => ({ id, title, group, keys: keys ? keys.split(' ') : [], run, ...o }), T = { typing: true }, A = { typing: true, any: true }, R = { read: true }
register([
  C('open', 'Open', 'File', 'Ctrl+O', openDialog, A), C('new', 'New blank document', 'File', 'Ctrl+N', () => newDoc(), A), C('save', 'Save', 'File', 'Ctrl+S', d => save(d), T), C('saveas', 'Save as', 'File', 'Ctrl+Shift+S', d => save(d, { as: true }), T), C('print', 'Print', 'File', 'Ctrl+P', () => launch('print'), T), C('close', 'Close tab', 'File', 'Ctrl+W', d => close(d), T), C('nexttab', 'Next tab', 'File', 'Ctrl+Tab', tab(1), T), C('prevtab', 'Previous tab', 'File', 'Ctrl+Shift+Tab', tab(-1), T),
  C('palette', 'Search all tools', 'File', 'Ctrl+K', () => { palette.value = !palette.value }, A), C('settings', 'Settings', 'File', 'Ctrl+,', () => launch('settings'), A), C('shortcuts', 'Edit shortcuts', 'File', 'Ctrl+/', () => { editing.value = { tab: 'keys' } }, A),
  C('undo', 'Undo', 'Edit', 'Ctrl+Z', d => undo(d)), C('redo', 'Redo', 'Edit', 'Ctrl+Y Ctrl+Shift+Z', d => redo(d)), C('copy', 'Copy', 'Edit', 'Ctrl+C', copy, R), C('cut', 'Cut marks', 'Edit', 'Ctrl+X', d => copyMarks(d, true), R), C('paste', 'Paste', 'Edit', 'Ctrl+V', d => paste(d), R), C('duplicate', 'Duplicate marks', 'Edit', 'Ctrl+D', d => duplicate(d), R),
  C('selectall', 'Select all text', 'Edit', 'Ctrl+A', guard(async d => { const n = d.pages.value.length - 1, t = await d.text(n); d.sel.value = { a: { page: 0, ix: 0 }, b: { page: n, ix: t.chars.length }, done: true } }), R),
  C('straighten', 'Turn straightening on or off', 'Pens and drawing', 'Shift+S', toggleStraighten, R), C('scratch', 'Turn scribble to erase on or off', 'Pens and drawing', 'Shift+E', toggleScratch, R), ...Array.from({ length: MAX_PENS }, (_, k) => C('ink:' + k, `Pen ${k + 1}`, 'Pens and drawing', '', () => style.value.pens[k] && useTool('ink:' + k), R)), C('addpen', 'Add a pen', 'Pens and drawing', '', () => { addPen(); useTool('ink') }, R), C('nextpen', 'Next pen', 'Pens and drawing', 'Shift+P', () => useTool('ink:' + (tool.value === 'ink' ? (style.value.pen + 1) % style.value.pens.length : style.value.pen)), R), C('ink', 'Pen (the last one used)', 'Pens and drawing', 'P', () => useTool('ink'), R),
  C('thicker', 'Thicker line or bigger eraser', 'Pens and drawing', ']', width(1.25), R), C('thinner', 'Thinner line or smaller eraser', 'Pens and drawing', '[', width(0.8), R), C('ruler', 'Show or hide the ruler', 'Pens and drawing', 'Shift+R', () => { if (!/^(ink|marker)$/.test(tool.value)) useTool('ink'); toggleRuler() }, R), C('gridsnap', 'Snap shapes to the grid on or off', 'Pens and drawing', '', () => { setStyle({ gridSnap: !style.value.gridSnap }); toast(style.value.gridSnap ? 'Grid snapping is on' : 'Grid snapping is off') }, R),
  C('addpage', 'Add a page like this one', 'Pens and drawing', '', guard(async d => { const n = await d.do('addPage', { after: d.current.value }); d.goto.value = { page: n, n: Math.random() } }), R),
])
const NAME = { draw: 'Pens and drawing', shapes: 'Shapes and measuring', measure: 'Shapes and measuring', markup: 'Comments', read: 'View', edit: 'Edit', fill: 'Forms and signing' }
register(GROUPS.flatMap(g => g.tools.filter(t => !/^(ink:|!ruler)/.test(t[0])).map(([id, , title, key]) => C(id, title, NAME[g.id], key, () => useTool(id), R))))
register([
  C('search', 'Search', 'View', 'Ctrl+F', () => { view.value = 'read'; if (panel.value === 'search') document.querySelector('.panel input[type=search]')?.select(); panel.value = 'search' }, T), C('findnext', 'Next search result', 'View', 'F3', d => step(d, 1), T), C('findprev', 'Previous search result', 'View', 'Shift+F3', d => step(d, -1), T),
  C('zoomin', 'Zoom in', 'View', 'Ctrl++ Ctrl+=', d => zoomTo(d, d.zoom.value * 1.2), T), C('zoomout', 'Zoom out', 'View', 'Ctrl+-', d => zoomTo(d, d.zoom.value / 1.2), T), C('actual', 'Actual size', 'View', 'Ctrl+0', d => zoomTo(d, 1), T), C('fitwidth', 'Fit width', 'View', 'Ctrl+1', d => fitTo(d, 'width'), T), C('fitpage', 'Fit page', 'View', 'Ctrl+2', d => fitTo(d, 'page'), T),
  C('present', 'Present full screen', 'View', 'F5', () => launch('present'), T), C('organize', 'Organize pages', 'View', 'G', () => view.value === 'read' ? launch('organize') : (view.value = 'read')), C('p:pages', 'Pages panel', 'View', '', show('pages')), C('p:outline', 'Bookmarks panel', 'View', '', show('outline')), C('p:comments', 'Comments panel', 'View', '', show('comments')), C('p:info', 'Document panel', 'View', '', show('info')), C('p:calc', 'Calculator', 'View', 'Shift+C', show('calc')),
])
register(SHAPES.map(s => C('s:' + s.id, s.title, 'Shapes and measuring', '', () => useTool('s:' + s.id), R)))
// Every other tool can be given a key too.
register(TOOLS.filter(t => !commands.has(ALIAS[t.id] ?? t.id)).map(t => C('run:' + t.id, t.title, 'More tools', t.id === 'replace' ? 'Ctrl+H' : '', () => launch(t.id), { any: t.any, typing: t.id === 'replace' })))
