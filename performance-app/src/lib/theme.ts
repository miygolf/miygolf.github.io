export type Theme = 'auto' | 'light' | 'dark'
const KEY = 'miy.theme'
const media = matchMedia('(prefers-color-scheme: dark)')

export function loadTheme(): Theme {
  const v = localStorage.getItem(KEY)
  // Light is what the app always looked like, so nobody's screen changes by itself.
  return v === 'dark' || v === 'auto' ? v : 'light'
}
export function applyTheme(t: Theme = loadTheme()) {
  document.documentElement.classList.toggle('chrome-dark', t === 'dark' || (t === 'auto' && media.matches))
}
export function saveTheme(t: Theme) {
  localStorage.setItem(KEY, t)
  applyTheme(t)
}
/** Follows the phone when it switches (e.g. at sunset) while the app is open. */
export function startTheme() {
  applyTheme()
  media.addEventListener('change', () => applyTheme())
}
