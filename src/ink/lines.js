// Line styles, shared by pens and shapes. A style is a name; PDF wants a pattern of lengths.
export const LINES = [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted'], ['dashdot', 'Dash and dot']]
export const lineName = v => v === true ? 'dash' : v || 'solid' // older settings only had dashed on or off
export function dashFor(style, w) {
  const gap = Math.max(3, w * 2.6), dot = 0.01 // a length of almost nothing with round ends is a dot
  return { dash: [Math.max(4, w * 3.2), gap], dot: [dot, Math.max(2.4, w * 2.2)], dashdot: [Math.max(5, w * 4), gap, dot, gap] }[lineName(style)]
}
// Which style a pattern looks like, including ones made by other programs.
export const lineOf = d => !d?.length ? 'solid' : d.length >= 4 ? 'dashdot' : d[0] <= (d[1] ?? d[0]) * 0.45 ? 'dot' : 'dash'
