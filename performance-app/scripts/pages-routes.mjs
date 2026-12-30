// GitHub Pages has no SPA rewrites, so give each fixed route its own copy of
// index.html (performance/gps/index.html, …). Vercel uses vercel.json instead.
import { copyFileSync, mkdirSync } from 'node:fs'
const out = new URL('../../performance/', import.meta.url)
const routes = ['gps', 'scorecard', 'round/new', 'shots', 'bag', 'performance', 'handicap', 'report', 'coaching', 'coaching/progress', 'coaching/bookings', 'coaching/availability', 'pro', 'pro/buy', 'pro/codes', 'profile', 'more', 'watch', 'courses', 'courses/new']
for (const r of routes) {
  const dir = new URL(r + '/', out)
  mkdirSync(dir, { recursive: true })
  copyFileSync(new URL('index.html', out), new URL('index.html', dir))
}
console.log('route pages:', routes.length)
