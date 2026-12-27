import type { LatLng } from './types'

// Where the pin is today, for a player who only looks at distances. In a round it is part of the hole (`HoleScore.pin`).
const KEY = 'ng.pins'
const today = () => new Date().toLocaleDateString('en-CA')
const id = (course: string, loop: string | undefined, ref: number | undefined) => `${course}/${loop ?? 'Main'}/${ref ?? ''}`

/** Greenkeepers move the pin every day, so yesterday's is gone. */
function read(): Record<string, LatLng> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return v?.day === today() ? v.pins : {}
  } catch {
    return {}
  }
}

export const loadPin = (course: string, loop: string | undefined, ref: number | undefined): LatLng | null => read()[id(course, loop, ref)] ?? null

export function savePin(course: string, loop: string | undefined, ref: number | undefined, pin: LatLng | null) {
  const pins = read()
  if (pin) pins[id(course, loop, ref)] = { lat: pin.lat, lng: pin.lng }
  else delete pins[id(course, loop, ref)]
  localStorage.setItem(KEY, JSON.stringify({ day: today(), pins }))
}
