// The calculator's arithmetic: reads an expression the way it is written on paper and works it out.
const NEAR = 1e-15
export class CalcError extends Error { }
const no = m => { throw new CalcError(m) }

const fact = n => { if (n < 0 || Math.abs(n - Math.round(n)) > 1e-9) no('Factorials need a whole number, 0 or more.'); n = Math.round(n); if (n > 170) no('That number is too large.'); let r = 1; for (let k = 2; k <= n; k++) r *= k; return r }
const whole = (...v) => v.map(x => { if (Math.abs(x - Math.round(x)) > 1e-9) no('This needs whole numbers.'); return Math.round(x) })
const gcd = (a, b) => { [a, b] = whole(a, b).map(Math.abs); while (b) [a, b] = [b, a % b]; return a }
const choose = (n, r) => { [n, r] = whole(n, r); if (r < 0 || n < 0) no('This needs numbers that are 0 or more.'); if (r > n) return 0; r = Math.min(r, n - r); let v = 1; for (let k = 1; k <= r; k++) v = v * (n - r + k) / k; return Math.round(v) }
const arrange = (n, r) => { [n, r] = whole(n, r); if (r < 0 || n < 0) no('This needs numbers that are 0 or more.'); if (r > n) return 0; let v = 1; for (let k = n - r + 1; k <= n; k++) v *= k; return v }
const root = (x, n) => { if (x < 0 && Math.abs(n % 2) === 1) return -Math.pow(-x, 1 / n); if (x < 0) no('That root is not a real number.'); return Math.pow(x, 1 / n) }

// Exact at the usual angles, so sin 180° is 0 and cos 60° is one half.
function circle(deg) {
  const turn = deg ? 360 : Math.PI * 2, rad = x => deg ? x * Math.PI / 180 : x, back = x => deg ? x * 180 / Math.PI : x
  const exact = (x, f, at) => { const q = ((x / turn * 12) % 12 + 12) % 12, r = Math.round(q); return Math.abs(q - r) < 1e-11 && at[r % 12] !== undefined ? at[r % 12] : f(rad(x)) }
  const sin = x => exact(x, Math.sin, [0, 0.5, undefined, 1, undefined, 0.5, 0, -0.5, undefined, -1, undefined, -0.5]), cos = x => sin(turn / 4 - x)
  const tan = x => { const c = cos(x); if (Math.abs(c) < NEAR) no('The tangent has no value there.'); const q = Math.round(x / turn * 8); return Math.abs(x / turn * 8 - q) < 1e-11 && q % 2 ? ((q % 4) + 4) % 4 === 1 ? 1 : -1 : sin(x) / c }
  const inv = f => x => { if (x < -1 || x > 1) no('This works for numbers from −1 to 1.'); return back(f(x)) }
  return { sin, cos, tan, asin: inv(Math.asin), acos: inv(Math.acos), atan: x => back(Math.atan(x)) }
}
const log = (x, b) => { if (x <= 0) no('Logarithms need a number above 0.'); return b === undefined ? Math.log10(x) : b <= 0 || b === 1 ? no('That is not a valid base.') : Math.log(x) / Math.log(b) }
const FN = {
  ln: x => { if (x <= 0) no('Logarithms need a number above 0.'); return Math.log(x) }, log, log2: x => log(x) && Math.log2(x), exp: Math.exp, sqrt: x => root(x, 2), cbrt: Math.cbrt, root, abs: Math.abs, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  floor: Math.floor, ceil: Math.ceil, round: (x, n = 0) => { const k = 10 ** n; return Math.round(x * k + Number.EPSILON) / k }, sign: Math.sign, min: Math.min, max: Math.max, ncr: choose, npr: arrange, gcd: (...v) => v.reduce(gcd), lcm: (...v) => v.reduce((a, b) => a && b ? Math.abs(a * b) / gcd(a, b) : 0), mod: (a, b) => b ? ((a % b) + b) % b : no('You cannot divide by zero.'),
  mean: (...v) => v.reduce((a, b) => a + b, 0) / v.length, sum: (...v) => v.reduce((a, b) => a + b, 0), fact
}
const NAMES = { sen: 'sin', tg: 'tan', arcsin: 'asin', arccos: 'acos', arctan: 'atan', arcsen: 'asin', arctg: 'atan', raiz: 'sqrt' } // common spellings elsewhere
const MANY = /^(log|root|round|min|max|ncr|npr|gcd|lcm|mod|mean|sum)$/
const CONST = { pi: Math.PI, 'π': Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2, 'φ': (1 + Math.sqrt(5)) / 2, tau: Math.PI * 2 }
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', known = n => { const l = n.toLowerCase(); return FN[l] || /^(sin|cos|tan|asin|acos|atan)$/.test(l) || NAMES[l] }

function read(src, vars) {
  const out = [], deep = []; let i = 0; const s = src.replace(/−|–/g, '-').replace(/×|·|∙/g, '*').replace(/÷|∶/g, '/').replace(/\*\*/g, '^').replace(/√/g, ' sqrt ').replace(/∛/g, ' cbrt ').replace(/⁻¹/g, '^(-1)')
  while (i < s.length) {
    const c = s[i]; if (/\s/.test(c)) { i++; continue }
    if (SUP.includes(c)) { let n = ''; while (i < s.length && SUP.includes(s[i])) n += SUP.indexOf(s[i++]); out.push({ t: '^' }, { t: 'n', v: +n }); continue }
    // A comma between digits is a decimal comma, except where it separates the numbers given to a function.
    const m = (deep.at(-1) ? /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i : /^(\d+[.,]?\d*|[.,]\d+)(e[+-]?\d+)?/i).exec(s.slice(i)); if (m && /[\d.,]/.test(c) && /\d/.test(m[1])) { out.push({ t: 'n', v: +m[0].replace(',', '.') }); i += m[0].length; continue }
    const w = /^[\p{L}][\p{L}\d]*/u.exec(s.slice(i)); if (w) { i += name(w[0]); continue }
    if (c === ',' || c === ';') { out.push({ t: ',' }); i++; continue }
    if (c === '(') deep.push(out.at(-1)?.t === 'f' && MANY.test(out.at(-1).v)); if (c === ')') deep.pop()
    if ('+-*/^!%()|'.includes(c)) { out.push({ t: c }); i++; continue } if (c === '°') { out.push({ t: '°' }); i++; continue } no(`“${c}” is not something this calculator knows.`)
  }
  function name(w) { // "2pix" and "xy" still read as products
    for (let n = w.length; n > 0; n--) { const q = w.slice(0, n), l = q.toLowerCase(); if (l === 'mod' && /^[n)!%]$/.test(out.at(-1)?.t)) { out.push({ t: 'mod' }); return n } if (known(q)) { out.push({ t: 'f', v: NAMES[l] || l }); return n } if (vars && Object.hasOwn(vars, q)) { out.push({ t: 'n', v: vars[q], name: q }); return n } if (l in CONST) { out.push({ t: 'n', v: CONST[l] }); return n } if (l === 'ans') { out.push({ t: 'n', v: vars?.ans ?? 0 }); return n } }
    throw Object.assign(new CalcError(`“${w}” has no value yet. Set one with ${w} = 5.`), { unknown: w })
  }
  return out
}

export const evaluate = (src, o = {}) => work(read(src, o.vars ?? {}), o)
/* For graphs: read the expression once, then work it out for many values. Points where it has no value give NaN.
   names: the variables and constants it may use. */
export function compile(src, names, { deg = false } = {}) { const t = read(src, Object.fromEntries(names.map(n => [n, 1]))), F = { ...FN, ...circle(deg) }; work(t.map(x => ({ ...x })), { deg, dry: true }); return vars => { try { return work(t, { deg, vars, F }) } catch { return NaN } } }
// Letters that are neither functions nor known constants: the sliders of a graph.
export function unknowns(src, given = []) { const vars = Object.fromEntries(given.map(n => [n, 1])), found = []; for (let k = 0; k < 12; k++) try { read(src, vars); break } catch (e) { const n = e.unknown; if (!n) throw e; const one = [...n][0]; found.push(one); vars[one] = 1 } return found }
function work(t, { deg = true, vars = {}, F, dry } = {}) {
  F ??= { ...FN, ...circle(deg) }; if (dry) { const calm = {}; for (const k in F) calm[k] = () => 1.234; F = calm }
  let i = 0, bars = 0; if (!t.length) no('Type something to work out.')
  const at = k => t[i]?.t === k, eat = k => at(k) && ++i
  const num = v => { if (dry) return 1.234; if (Number.isNaN(v)) no('That has no real answer.'); if (!Number.isFinite(v)) no('That number is too large.'); return v }
  function sum() { let v = product(); for (; ;) { const s = at('+') ? 1 : at('-') ? -1 : 0; if (!s) return v; i++; const j = i, r = product(); v = num(t[i - 1]?.t === '%' && percent(j) ? v + s * v * r : v + s * r) } } // 200 + 10% is 220
  const percent = j => { for (let k = j, d = 0; k < i - 1; k++) { if (t[k].t === '(') d++; if (t[k].t === ')') d--; if (!d && /^[*/]$|^mod$/.test(t[k].t)) return false } return true }
  function product() { let v = unary(); for (; ;) { if (eat('*')) v = num(v * unary()); else if (eat('/')) { const d = unary(); if (d === 0 && !dry) no('You cannot divide by zero.'); v = num(v / d) } else if (eat('mod')) v = F.mod(v, unary()); else if (at('n') || at('f') || at('(') || at('|') && !bars) v = num(v * power()); else return v } } // 2π, 3(4+1)
  function unary() { return eat('-') ? -unary() : eat('+') ? unary() : power() }
  function power() { const b = post(); if (!eat('^')) return b; const e = unary(); if (b === 0 && e < 0) no('You cannot divide by zero.'); const odd = Math.round(1 / e); return num(b < 0 && Math.abs(1 / e - odd) < 1e-9 && Math.abs(odd % 2) === 1 ? root(b, odd) : Math.pow(b, e)) }
  function post() { let v = atom(); for (; ;) { if (eat('!')) v = dry ? 1 : fact(v); else if (eat('%')) v /= 100; else if (eat('°')) v = deg ? v : v * Math.PI / 180; else return v } }
  function atom() {
    const c = t[i]; if (!c) no('Something is missing at the end.'); i++
    if (c.t === 'n') return c.name !== undefined && !dry ? vars[c.name] ?? c.v : c.v
    if (c.t === '(') { const v = sum(); if (i < t.length && !eat(')')) no('A bracket is not closed.'); return v } // brackets left open at the end are fine
    if (c.t === '|') { bars++; const v = sum(); bars--; if (!eat('|')) no('A bar is not closed.'); return Math.abs(v) }
    if (c.t === 'f') { let e = null; if (eat('^')) e = unary(); let f = c.v; if (e === -1 && F['a' + f]) { f = 'a' + f; e = null } let a; if (eat('(')) { a = [sum()]; while (eat(',')) a.push(sum()); if (i < t.length && !eat(')')) no('A bracket is not closed.') } else { a = [unary()]; while (at('n')) a[0] *= power() } if (a.length > 1 && !MANY.test(f)) no(`${f} takes one number.`); if (/^(root|ncr|npr|mod)$/.test(f) && a.length !== 2) no(`${f} needs two numbers, like ${f}(5, 2).`); const v = num(F[f](...a)); return e === null ? v : num(Math.pow(v, e)) }
    no(c.t === ')' ? 'There is a closing bracket too many.' : `Something is missing before “${{ '*': '×', '/': '÷', '-': '−' }[c.t] || c.t}”.`)
  }
  const v = sum(); if (i < t.length) no(t[i].t === ')' ? 'There is a closing bracket too many.' : `“${t[i].t}” does not belong there.`); return Math.abs(v) < 1e-300 ? 0 : v
}

// Twelve figures is what everyday arithmetic can promise; it also hides 0.30000000000000004.
export function format(v) {
  if (v === 0) return '0'; const a = Math.abs(v); if (a >= 1e15 || a < 1e-9) return v.toExponential(9).replace(/\.?0+e/, 'e').replace('e+', 'e').replace('-', '−')
  const n = Number(v.toPrecision(12)); return (Number.isInteger(n) ? n.toFixed(0) : String(n).includes('e') ? n.toFixed(20).replace(/0+$/, '') : String(n)).replace('-', '−')
}
// "x = 3 + 4" stores a value. Names that already mean something cannot be taken.
export function run(src, o = {}) {
  const m = /^\s*([\p{L}][\p{L}\d]*)\s*=(.*)$/u.exec(src); if (!m) return { value: evaluate(src, o) }
  if (known(m[1]) || m[1].toLowerCase() in CONST || /^(ans|mod)$/i.test(m[1])) no(`${m[1]} already has a meaning. Pick another name.`); return { name: m[1], value: evaluate(m[2], o) }
}
