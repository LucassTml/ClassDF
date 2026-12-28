// Lengths. Everything inside is in points (72 to the inch); these are only for showing and typing.
export const UNIT = { mm: 72 / 25.4, cm: 72 / 2.54, m: 7200 / 2.54, km: 7200000 / 2.54, in: 72, ft: 864, yd: 2592 }
export const RATIOS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]
const tidy = (v, n) => String(+v.toFixed(n))
// scale: {per: points for one unit, unit}
export const sayLength = (pt, { per, unit }) => { const v = pt / per; return `${v.toFixed(unit === 'mm' ? 1 : v < 10 ? 2 : 1)} ${unit}` }
export const sayArea = (pt2, { per, unit }) => { const v = pt2 / per / per; return `${v.toFixed(v < 10 ? 2 : 1)} ${unit}²` }
export const ratioOf = s => UNIT[s.unit] ? UNIT[s.unit] / s.per : null
export const isActual = s => { const r = ratioOf(s); return !!r && Math.abs(r - 1) < 1e-3 }
export const scaleOf = (unit, ratio = 1) => ({ unit, per: UNIT[unit] / ratio })
// Line widths: pens are sold in millimeters.
export const sayWidth = (pt, units) => units === 'in' ? `${tidy(pt, 1)} pt` : `${(pt / UNIT.mm).toFixed(2)} mm`
export const fromPt = (pt, unit) => +(pt / UNIT[unit]).toFixed(unit === 'mm' ? 1 : 2)
export const toPt = (v, unit) => +String(v).replace(',', '.') * UNIT[unit]
