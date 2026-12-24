import { MEASURES } from '../analysis/measures.ts'
import type { Measured } from '../analysis/types.ts'
const FLIP: [string, string][] = [['away from target', 'towards target'], ['more bend', 'less bend'], ['less bend', 'more bend'], ['higher than setup', 'lower than setup'], ['further out', 'further in'], ['towards target', 'away from target']]
export const num = (key: string, v: number) => { const d = MEASURES[key]?.unit.startsWith('to 1') ? 1 : 0, r = Math.round(v * 10 ** d) / 10 ** d; return Object.is(r, -0) ? '0' : r.toFixed(d) }
/** "12% of stance, towards target" */
export function fmt(key: string, v: number): string {
  if (key === 'sequence') return Math.abs(v) < 1 ? 'Hips and hands together' : `${v > 0 ? 'Hips' : 'Hands'} first, by ${num(key, Math.abs(v))}% of the downswing`
  const u = MEASURES[key].unit; let n = num(key, v), unit = u
  if (n.startsWith('-')) { const f = FLIP.find(([a]) => u.includes(a)); if (f) { n = n.slice(1); unit = u.replace(f[0], f[1]) } }
  return n + (/^[%°]/.test(unit) ? unit : ' ' + unit)
}
export const short = (key: string, v: number) => { const u = MEASURES[key].unit; return num(key, v) + (u[0] === '%' || u[0] === '°' ? u[0] : ' : 1') }
export function guide(m: Measured): string {
  if (m.key === 'sequence') return `hips first, or hands up to ${num('sequence', -m.range[1])}% early`
  const [, b, c] = m.range, s = (v: number) => short(m.key, v)
  return b < -900 ? `up to ${s(c)}` : c > 900 ? `${s(b)} or more` : `${s(b)} to ${s(c)}`
}
/** What was seen, in one line: "Hips still back: 7% of stance away from target (guide: 8% or more towards it)" */
export function seen(m: Measured) {
  const d = MEASURES[m.key], w = (m.side ? d[m.side] : null) ?? d.label, head = w[0].toUpperCase() + w.slice(1)
  if (m.key === 'sequence' && m.side) return `Hands start down before the hips, by ${num('sequence', -m.value)}% of the downswing (guide: up to ${num('sequence', -m.range[1])}%)`
  if (!m.side) return `${head}: ${fmt(m.key, m.value)} (guide: ${guide(m)})`
  const edge = m.side === 'low' ? m.range[1] : m.range[2], flip = Math.sign(edge) * Math.sign(m.value) < 0, unit = MEASURES[m.key].unit.split(',')[0], sz = (v: number) => { const t = num(m.key, Math.abs(v)); return /^[%°]/.test(unit) ? t + unit[0] : t + ' ' + unit }
  const val = m.value < 0 || edge < 0 ? sz(m.value) + (unit[0] === '%' ? unit.slice(1).replace(/ (higher than setup|further out)$/, '') : '') : /^[%°]/.test(unit) ? num(m.key, m.value) + unit : sz(m.value)
  return `${head}: ${val} (guide: ${flip ? `${sz(edge)} or more the other way` : Math.abs(m.value) > Math.abs(edge) ? `up to ${sz(edge)}` : `${sz(edge)} or more`})`
}
