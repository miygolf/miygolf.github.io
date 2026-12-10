import type { Units } from './types'

const M_PER_YD = 0.9144
/** Distances are stored in metres; shown in the player's unit. */
export const fromMetres = (m: number, units: Units) => (units === 'yards' ? m / M_PER_YD : m)
export const toMetres = (v: number, units: Units) => (units === 'yards' ? v * M_PER_YD : v)
export const unitShort = (units: Units) => (units === 'yards' ? 'yd' : 'm')
export const formatDistance = (m: number | null, units: Units) =>
  m == null ? '—' : `${Math.round(fromMetres(m, units))} ${unitShort(units)}`
