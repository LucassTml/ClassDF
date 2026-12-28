// What the pointer looks like while writing. Drawn as small pictures whose hot spot is the writing tip.
import { clamp } from './ui.jsx'
const out = 'stroke="#fff" stroke-width="1.6" stroke-linejoin="round" paint-order="stroke"', dark = 'stroke="#26282b" stroke-width="1" stroke-linejoin="round"'
// Each drawing has its tip at 3,29 in a 32 × 32 box.
const ART = {
  pencil: c => `<g ${out}><path d="M3 29 5.2 21.4 21.6 5 27 10.4 10.6 26.8Z" fill="#fff"/></g><g ${dark}><path d="M5.2 21.4 20 6.6 25.4 12 10.6 26.8Z" fill="#ffc82e"/><path d="M7.9 24.1 22.7 9.3" fill="none" stroke="#c98f00"/><path d="M20 6.6 21.8 4.8a2 2 0 0 1 2.8 0l2.6 2.6a2 2 0 0 1 0 2.8L25.4 12Z" fill="#f08a8a"/><path d="M3 29 5.2 21.4 10.6 26.8Z" fill="#f6dfb8"/><path d="M3 29 4.1 25.2 6.8 27.9Z" fill="${c}"/></g>`,
  pen: c => `<g ${out}><path d="M3 29 6 19 21 4 28 11 13 26Z" fill="#fff"/></g><g ${dark}><path d="M9.5 16.5 21.2 4.8a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L15.5 22.5Z" fill="${c}"/><path d="M3 29 7.2 18.8 9.5 16.5 15.5 22.5 13.2 24.8Z" fill="#e9ebee"/><path d="M3 29 9.6 22.4" fill="none"/><circle cx="10.2" cy="21.8" r="1.1" fill="#26282b"/></g>`,
  marker: c => `<g ${out}><path d="M3 29 8 19 21 5 28 12 14 25Z" fill="#fff"/></g><g ${dark}><path d="M9.5 17.5 21.4 5.6a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L15.5 23.5Z" fill="#3a3d42"/><path d="M7 20 9.5 17.5 15.5 23.5 13 26Z" fill="#8b9096"/><path d="M3 29 4.6 23.4 7 20 13 26 8.6 28.4Z" fill="${c}"/></g>`,
  brush: c => `<g ${out}><path d="M3 29C3 22 7 19 11 19L25 4 28 7 14 21C14 26 9 29 3 29Z" fill="#fff"/></g><g ${dark}><path d="M13 17.4 24.4 4.6a1.8 1.8 0 0 1 2.9 2.9L14.6 19Z" fill="#b5764a"/><path d="M10.4 18.6 13 17.4 14.6 19 13.4 21.6Z" fill="#c9ccd1"/><path d="M3 29C3.4 23 6 19.4 10.4 18.6L13.4 21.6C12.6 26 9 28.6 3 29Z" fill="${c}"/></g>`
}
export const CURSORS = [['pencil', 'Pencil'], ['pen', 'Pen'], ['marker', 'Highlighter'], ['brush', 'Brush'], ['dot', 'Dot the size of the line'], ['cross', 'Crosshair'], ['arrow', 'Arrow'], ['none', 'Hidden']]
const svg = (w, body, box = w) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}" viewBox="0 0 ${box} ${box}">${body}</svg>`
const dot = (d, c) => { const w = Math.ceil(d) + 4, m = w / 2; return [svg(w, `<circle cx="${m}" cy="${m}" r="${d / 2 + 0.6}" fill="none" stroke="#fff" stroke-width="1.6"/><circle cx="${m}" cy="${m}" r="${d / 2}" fill="${c}" fill-opacity=".55" stroke="#26282b" stroke-width=".8"/>`), m] }
export function cursorCss(kind, color, size) {
  if (kind === 'arrow') return 'default'; if (kind === 'none') return 'none'
  if (kind === 'dot') { const [s, m] = dot(clamp(size, 4, 110), color); return `url("data:image/svg+xml,${encodeURIComponent(s)}") ${m} ${m}, crosshair` }
  return ART[kind] ? `url("data:image/svg+xml,${encodeURIComponent(svg(32, ART[kind](color)))}") 3 29, crosshair` : 'crosshair'
}
// Small picture for menus and buttons.
export const cursorIcon = (kind, color, size = 20) => kind === 'dot' ? svg(size, `<circle cx="10" cy="10" r="4" fill="${color}" stroke="currentColor"/>`, 20) : kind === 'cross' ? svg(size, '<path d="M10 2.5v15M2.5 10h15" fill="none" stroke="currentColor" stroke-width="1.5"/>', 20) : kind === 'arrow' ? svg(size, '<path d="M4.5 2.5v13l3.4-3 2.2 5 2.3-1-2.2-4.9h4.6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>', 20) : kind === 'none' ? svg(size, '<circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.4 2.4"/>', 20) : svg(size, (ART[kind] || ART.pencil)(color), 32)
