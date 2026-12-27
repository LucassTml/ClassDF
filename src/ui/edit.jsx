import { useRef, useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { engine, host } from './engine.js'
import { guard, fail, style, setStyle, toast, tool } from './state.js'
import { saveBytes, baseName } from './actions.js'
import { Btn, Swatches, Seg, cx, clamp } from './ui.jsx'
import { Handles, Bar, pos } from './page.jsx'

export const families = signal([]); let asked = false
export const loadFamilies = () => { if (!asked) { asked = true; host.call('families').then(f => { families.value = f }, () => { }) } }
const css = f => (f || 'Arial').replace(/^[A-Z]{6}\+/, '').replace(/[-,](Bold|Italic|Regular|Roman|Oblique|Medium|Semi|Light|Book).*$/i, '').replace(/(PS)?MT$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')
const toHex = c => { const m = c.match(/[\d.]+/g); return m ? '#' + m.slice(0, 3).map(v => (+v | 0).toString(16).padStart(2, '0')).join('') : '#000000' }

export function EditLayer({ d, i, scale, ver }) {
  const [blocks, setBlocks] = useState([]), [shapes, setShapes] = useState([]), [imgs, setImgs] = useState([]), [drag, setDrag] = useState(null), S = v => v * scale, pick = d.picked.value?.kind === 'image' && d.picked.value.page === i ? imgs[d.picked.value.id] : null
  useEffect(() => { let on = true; Promise.all([engine('textBlocks', { doc: d.id, page: i }), engine('images', { doc: d.id, page: i }), engine('paths', { doc: d.id, page: i })]).then(([b, m, s]) => { if (on) { setBlocks(b); setImgs(m); setShapes(s); setDrag(null) } }, fail); return () => { on = false } }, [ver])
  const grab = (e, b) => {
    if (e.button) return; e.stopPropagation(); const s = [e.clientX, e.clientY], el = e.currentTarget; let to = null; el.setPointerCapture(e.pointerId)
    const mv = m => { const dx = (m.clientX - s[0]) / scale, dy = (m.clientY - s[1]) / scale; if (!to && Math.hypot(dx, dy) * scale < 5) return; to = [dx, dy]; setDrag({ id: b.id, dx, dy }) }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', async () => {
      el.removeEventListener('pointermove', mv); await d.flush?.()
      if (to) return d.do('replaceText', { page: i, erase: b.lines, runs: b.runs, origin: [b.origin[0] + to[0], b.origin[1] + to[1]], dir: b.dir, leading: b.leading, width: b.width, align: b.align }).catch(x => { setDrag(null); fail(x) })
      d.picked.value = null; const now = (await engine('textBlocks', { doc: d.id, page: i })).find(x => Math.abs(x.bbox[0] - b.bbox[0]) < 2 && Math.abs(x.bbox[1] - b.bbox[1]) < 2) || b; d.editing.value = { page: i, block: now }
    }, { once: true })
  }
  // Lines and boxes in the page's artwork: click one that no text or picture covers.
  const area = r => (r[2] - r[0] + 2) * (r[3] - r[1] + 2), path = d.picked.value?.kind === 'path' && d.picked.value.page === i ? shapes[d.picked.value.id] : null, pw = d.pages.value[i].w, ph = d.pages.value[i].h
  const at = e => { const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / scale, y = (e.clientY - r.top) / scale, m = 4 / scale; return shapes.filter(s => x > s.rect[0] - m && x < s.rect[2] + m && y > s.rect[1] - m && y < s.rect[3] + m && area(s.rect) < pw * ph * 0.9 && (s.fill || Math.min(x - s.rect[0], s.rect[2] - x, y - s.rect[1], s.rect[3] - y) < m * 1.5)).sort((a, b) => area(a.rect) - area(b.rect))[0] }
  const edit = p => guard(async () => { await d.do('editPath', { page: i, index: path.index, ...p }) })()
  return <div class="edit-layer"><div class="art" onPointerMove={e => { if (!e.buttons) e.currentTarget.style.cursor = at(e) ? 'pointer' : '' }} onPointerDown={e => { if (e.button) return; const s = at(e); if (d.editing.value) { d.flush?.(); return } d.picked.value = s ? { kind: 'path', page: i, id: s.index } : null; e.stopPropagation() }} />
    {path && <><Handles move resize={false} rect={drag?.rect || path.rect} S={S} scale={scale} onDrag={r => setDrag({ rect: r })} onEnd={r => edit({ dx: r[0] - path.rect[0], dy: r[1] - path.rect[1] })} />
      {!drag?.rect && <Bar r={path.rect} S={S} box={{ w: 0 }}><span class="lbl">Shape</span>{path.fill && <Swatches value={path.fill} onChange={c => edit({ fill: c })} list={['#111111', '#e03131', '#ffd83d', '#ffffff']} />}{path.line && <><i class="div" /><Swatches value={path.line} onChange={c => edit({ line: c })} list={['#111111', '#e03131', '#1c7ed6']} /></>}<Btn icon="trash" tip="Delete" keys="Del" onClick={() => { d.picked.value = null; edit({ remove: true }) }} /></Bar>}</>}
    {blocks.map(b => d.editing.value?.page === i && d.editing.value.block?.id === b.id ? null : <button type="button" key={b.id} class="block no-page" aria-label={`Edit text: ${b.runs.map(r => r.text).join('').slice(0, 60)}`} style={{ ...pos(b.bbox, S), transform: drag?.id === b.id ? `translate(${S(drag.dx)}px,${S(drag.dy)}px)` : undefined }} onPointerDown={e => grab(e, b)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); d.editing.value = { page: i, block: b } } }} />)}
    {imgs.map(m => pick === m ? null : <button type="button" key={'i' + m.index} class="block image no-page" aria-label="Select image" style={pos(m.rect, S)} onPointerDown={e => { e.stopPropagation(); d.flush?.(); d.picked.value = { kind: 'image', page: i, id: m.index } }} />)}
    {pick && <><Handles move ratio rect={drag?.rect || pick.rect} S={S} scale={scale} onDrag={r => setDrag({ rect: r })} onEnd={r => d.do('editImage', { page: i, index: pick.index, rect: r }).then(() => { d.picked.value = null }, fail)} />
      {!drag?.rect && <Bar r={pick.rect} S={S} box={{ w: 0 }}><span class="lbl">{pick.w ? `${pick.w} × ${pick.h}` : 'Image'}</span><Btn icon="replace" tip="Replace image" onClick={guard(async () => { const [f] = await host.call('pick', { kind: 'image', multi: false }); if (f) await d.do('editImage', { page: i, index: pick.index, replace: f.bytes }) })} />{[['rotL', 'left', 'Turn left'], ['rotR', 'right', 'Turn right'], ['flipH', 'flipH', 'Mirror'], ['flipV', 'flipV', 'Flip upside down']].map(([ic, turn, tip]) => <Btn key={turn} icon={ic} tip={tip} onClick={guard(() => d.do('editImage', { page: i, index: pick.index, turn }))} />)}<Btn icon="front" tip="Bring to front" onClick={guard(async () => { await d.do('editImage', { page: i, index: pick.index, front: true }); d.picked.value = null })} />{pick.xref > 0 && <Btn icon="download" tip="Save image" onClick={guard(async () => saveBytes(await engine('imageBytes', { doc: d.id, page: i, index: pick.index }), `${baseName(d.name.value)} image.png`, d))} />}<Btn icon="trash" tip="Delete" keys="Del" onClick={guard(async () => { d.picked.value = null; await d.do('editImage', { page: i, index: pick.index, remove: true }) })} /></Bar>}</>}
  </div>
}

// Edits existing text in place, or types new text when `block` is null.
export function TextEditor({ d, i, scale, canvas, ed }) {
  const ref = useRef(), b = ed.block, st = style.value, S = v => v * scale, W = d.pages.value[i].w
  const base = b ? b.runs[0] : { family: st.font, size: st.fontSize, color: st.text, bold: false, italic: false }
  const [align, setAlign] = useState(b?.align || 'left'), [cur, setCur] = useState(base), [bg] = useState(() => { if (!b) return 'transparent'; const c = canvas.current, k = c.width / (d.pages.value[i].w); try { const q = c.getContext('2d').getImageData(clamp(Math.round((b.bbox[0] - 3) * k), 0, c.width - 1), clamp(Math.round((b.bbox[1] + b.bbox[3]) / 2 * k), 0, c.height - 1), 1, 1).data; return `rgb(${q[0]},${q[1]},${q[2]})` } catch { return '#fff' } })
  const lead = b ? b.leading : st.fontSize * 1.25, box = b ? b.bbox : [ed.at[0], ed.at[1] - st.fontSize * 0.7, Math.min(W - 10, ed.at[0] + 240), ed.at[1] + lead - st.fontSize * 0.7], ang = b ? Math.atan2(b.dir[1], b.dir[0]) : 0, live = useRef({}); live.current = { align }
  const spanOf = r => { const s = document.createElement('span'); s.textContent = r.text; Object.assign(s.dataset, { font: r.font || '', family: r.family || '' }); Object.assign(s.style, { fontFamily: `"${css(r.family)}", ${r.mono ? 'monospace' : r.serif ? 'serif' : 'sans-serif'}`, fontSize: S(r.size) + 'px', color: r.color, fontWeight: r.bold ? 700 : 400, fontStyle: r.italic ? 'italic' : 'normal' }); s.dataset.b = r.bold ? 1 : 0; s.dataset.i = r.italic ? 1 : 0; return s }
  const read = () => {
    const out = [], push = (text, el) => {
      const c = getComputedStyle(el), src = el.closest('[data-family]') ?? { dataset: {} }, bold = +c.fontWeight >= 600, italic = c.fontStyle !== 'normal', same = src.dataset.family !== undefined && bold === (src.dataset.b === '1') && italic === (src.dataset.i === '1')
      let u = false; for (let x = el; x && x !== ref.current; x = x.parentElement) if (/underline/.test(getComputedStyle(x).textDecorationLine)) u = true
      const r = { text, font: same ? src.dataset.font || undefined : undefined, family: src.dataset.family || base.family, size: Math.round(parseFloat(c.fontSize) / scale * 100) / 100, color: toHex(c.color), bold, italic, underline: u, serif: /(^|, )serif/.test(c.fontFamily), mono: /monospace/.test(c.fontFamily) }, l = out.at(-1), key = x => JSON.stringify({ ...x, text: 0 }); if (l && key(l) === key(r)) l.text += text; else out.push(r)
    }
    const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) push(c.data.replace(/\u200b/g, ''), c.parentElement); else if (c.nodeName === 'BR') { if (c.nextSibling || c.parentElement !== ref.current || !out.length) push('\n', c.parentElement) } else { if (/^(DIV|P)$/.test(c.nodeName) && out.length && !out.at(-1).text.endsWith('\n')) push('\n', c); walk(c) } } }
    walk(ref.current); const l = out.at(-1); if (l) l.text = l.text.replace(/\n$/, ''); return out.filter(r => r.text)
  }
  const orig = useRef(''), done = useRef(false)
  const commit = async () => {
    if (done.current) return; done.current = true; const runs = read(), al = live.current.align, was = JSON.parse(orig.current || '[]'); d.flush = null
    if (JSON.stringify([runs, al]) === JSON.stringify(was)) { d.editing.value = null; return }
    try {
      const grew = b && runs.some(r => r.text.includes('\n')) === false && b.lines.length === 1
      await d.do('replaceText', { page: i, erase: b?.lines ?? [], runs, origin: b ? b.origin : [ed.at[0], ed.at[1] + st.fontSize * 0.25], dir: b?.dir, leading: b ? b.leading * Math.max(...runs.map(r => r.size), 1) / Math.max(...b.runs.map(r => r.size)) || b.leading : lead, width: b ? grew && al === 'left' ? Math.max(b.width, W - b.bbox[0] - 24) : b.width + 0.5 : Math.max(40, ref.current.offsetWidth / scale), align: al })
    } catch (e) { fail(e) } setTimeout(() => { if (d.editing.value === ed) d.editing.value = null }, 60)
  }
  useEffect(() => {
    const el = ref.current; loadFamilies(); el.replaceChildren(...(b ? b.runs.map(spanOf) : [spanOf({ ...base, text: '\u200b' })])); orig.current = b ? JSON.stringify([read(), align]) : '[]'; d.flush = commit
    el.focus(); const r = document.createRange(); r.selectNodeContents(el); if (!b) r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); if (b) s.collapseToEnd()
    const sync = () => { const sl = getSelection(); let n = sl.anchorNode; if (!n || !el.contains(n)) return; while (n.nodeType === 1 && n.childNodes.length) n = n.childNodes[Math.min(n.childNodes.length - 1, n === sl.anchorNode ? Math.max(0, sl.isCollapsed ? sl.anchorOffset - 1 : sl.anchorOffset) : 0)]; const p = n.nodeType === 3 ? n.parentElement : n, c = getComputedStyle(p); setCur({ family: p.closest('[data-family]')?.dataset.family || base.family, size: Math.round(parseFloat(c.fontSize) / scale * 10) / 10, color: toHex(c.color), bold: +c.fontWeight >= 600, italic: c.fontStyle !== 'normal' }) }
    document.addEventListener('selectionchange', sync); return () => { document.removeEventListener('selectionchange', sync); if (d.flush === commit) d.flush = null }
  }, [])
  // Apply a style to the selection, or to everything when nothing is selected.
  const fmt = fn => {
    const el = ref.current, s = getSelection(); if (!el.contains(s.anchorNode) || s.isCollapsed) { const r = document.createRange(); r.selectNodeContents(el); s.removeAllRanges(); s.addRange(r) }
    const r = s.getRangeAt(0), tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), list = []; while (tw.nextNode()) if (r.intersectsNode(tw.currentNode)) list.push(tw.currentNode)
    const made = []; for (let n of list) { let a = n === r.startContainer ? r.startOffset : 0, z = n === r.endContainer ? r.endOffset : n.length; if (a >= z) continue; if (z < n.length) n.splitText(z); if (a > 0) n = n.splitText(a); const host = n.parentElement.closest('[data-family]'), sp = document.createElement('span'); if (host) Object.assign(sp.dataset, host.dataset); n.replaceWith(sp); sp.append(n); fn(sp); made.push(sp) }
    if (made.length) { const q = document.createRange(); q.setStartBefore(made[0]); q.setEndAfter(made.at(-1)); s.removeAllRanges(); s.addRange(q) } el.focus()
  }
  const family = v => { setStyle({ font: v }); fmt(s => { s.dataset.family = v; s.dataset.font = ''; s.style.fontFamily = `"${v}"` }) }, size = v => { v = clamp(+v || 12, 2, 400); setStyle({ fontSize: v }); fmt(s => { s.style.fontSize = S(v) + 'px' }) }
  const out = e => { if (!e.relatedTarget && document.hasFocus()) return; if (e.relatedTarget?.closest?.('.text-bar') || !e.relatedTarget) return; commit() }
  return <>
    <div ref={ref} class={cx('text-editor no-page', !b && 'new')} contentEditable spellcheck={false} role="textbox" aria-multiline="true" aria-label="Edit text" style={{ left: S(ang ? b.origin[0] : box[0]), top: S(box[1]), minWidth: S(box[2] - box[0]), width: b && b.lines.length > 1 ? S(b.width) + 2 : undefined, minHeight: S(box[3] - box[1]), lineHeight: S(lead) + 'px', fontFamily: `"${css(base.family)}"`, fontSize: S(base.size), background: bg, textAlign: align, transform: ang ? `rotate(${ang}rad)` : undefined, whiteSpace: b && b.lines.length === 1 ? 'pre' : 'pre-wrap' }} onBlur={out} onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); done.current = true; d.flush = null; d.editing.value = null } if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); commit() } if (e.ctrlKey && /^[bi]$/i.test(e.key)) { e.preventDefault(); e.key.toLowerCase() === 'b' ? fmt(s => { s.style.fontWeight = cur.bold ? 400 : 700 }) : fmt(s => { s.style.fontStyle = cur.italic ? 'normal' : 'italic' }) } if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); commit().then(() => dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))) } }}
      onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }} />
    <Bar r={box} S={S} box={{ w: scale }} class="text-bar"><div class="row" onMouseDown={e => { if (!/INPUT|SELECT/.test(e.target.tagName)) e.preventDefault() }}>
      <select class="fam" aria-label="Font" value={css(cur.family)} onChange={e => family(e.currentTarget.value)}>{[...new Set([css(cur.family), 'Helvetica', 'Times', 'Courier', ...families.value])].map(f => <option key={f}>{f}</option>)}</select>
      <input class="num" aria-label="Font size" type="number" min="2" max="400" step="0.5" value={cur.size} onKeyDown={e => e.stopPropagation()} onChange={e => size(e.currentTarget.value)} />
      <Btn icon="bold" tip="Bold" on={cur.bold} onClick={() => fmt(s => { s.style.fontWeight = cur.bold ? 400 : 700 })} /><Btn icon="italic" tip="Italic" on={cur.italic} onClick={() => fmt(s => { s.style.fontStyle = cur.italic ? 'normal' : 'italic' })} /><Btn icon="underline" tip="Underline" onClick={() => fmt(s => { s.style.textDecoration = /underline/.test(s.parentElement.style.textDecoration) ? 'none' : 'underline' })} />
      <Swatches value={cur.color} onChange={c => { setStyle({ text: c }); fmt(s => { s.style.color = c }) }} list={['#111111', '#e03131', '#1c7ed6']} />
      <Seg label="Alignment" value={align} onChange={setAlign} options={[{ value: 'left', icon: 'alignL', tip: 'Left' }, { value: 'center', icon: 'alignC', tip: 'Center' }, { value: 'right', icon: 'alignR', tip: 'Right' }, { value: 'justify', icon: 'alignJ', tip: 'Justify' }]} />
      {b && <Btn icon="trash" tip="Delete text" onClick={guard(async () => { done.current = true; d.flush = null; d.editing.value = null; await d.do('replaceText', { page: i, erase: b.lines, runs: [], origin: b.origin }) })} />}<Btn icon="check" kind="primary" tip="Done" keys="Ctrl+Enter" onClick={commit} />
    </div></Bar>
  </>
}
