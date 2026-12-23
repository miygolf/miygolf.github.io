/**
 * Wind, set by the player (no weather service): how strong it feels and where it blows from.
 * The direction is kept as a compass bearing, so it stays right on every hole.
 */
export interface Wind {
  mph: number
  /** Compass bearing the wind blows from. */
  from: number
  at: number
}

export const WIND_STEPS = [
  { mph: 0, label: 'Calm' },
  { mph: 5, label: 'Light' },
  { mph: 10, label: 'Medium' },
  { mph: 15, label: 'Strong' },
  { mph: 20, label: 'Very strong' },
]

const KEY = 'ng.wind'
/** Yesterday's wind says nothing about today: forget it after 5 hours. */
const MAX_AGE = 5 * 3600 * 1000

export function loadWind(now = Date.now()): Wind | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Wind | null
    return w && Number.isFinite(w.mph) && Number.isFinite(w.from) && now - w.at < MAX_AGE ? w : null
  } catch {
    return null
  }
}
export const saveWind = (w: Wind | null) => (w ? localStorage.setItem(KEY, JSON.stringify(w)) : localStorage.removeItem(KEY))

/** Headwind in mph for a shot in this direction (negative = tailwind). */
export const headwind = (w: Wind, shot: number) => w.mph * Math.cos(((w.from - shot) * Math.PI) / 180)

/**
 * How long the shot plays, with the usual rule of thumb: about 1% longer per mph into the wind and
 * 0.5% shorter per mph behind. A guide, not a measurement.
 */
export function playsLike(metres: number, w: Wind | null, shot: number) {
  if (!w || !w.mph) return metres
  const h = headwind(w, shot)
  return metres * (1 + (h > 0 ? 0.01 : 0.005) * h)
}
