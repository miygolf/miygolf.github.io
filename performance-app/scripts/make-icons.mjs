// Renders brand/logo.svg (the NGShot logo: black tile, silver arc and ball)
// to the PNG sizes the app and the PWA manifest need.
// Uses the Playwright/Chromium already installed in the dev container.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')) }
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = root + 'public/icons/'
const logo = readFileSync(root + 'brand/logo.svg', 'utf8')
// Full-bleed square: Android crops maskable icons and iOS rounds the corners itself.
const square = logo.replace('rx="120"', 'rx="0"')
// Notification badge: the arc and ball alone, white on transparent, filling the icon.
const badge = logo
  .replace('viewBox="0 0 512 512"', 'viewBox="118 122 272 272"')
  .replace(/<rect id="bg"[^>]*\/>/, '')
  .replace(/url\(#arc\)|url\(#ball\)/g, '#ffffff')
  .replace('stroke-width="22"', 'stroke-width="26"')

const browser = await chromium.launch()
const page = await browser.newPage()
async function render(file, size, svg = logo) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body>`)
  await page.screenshot({ path: dir + file, omitBackground: true })
}
await render('logo.png', 256)
await render('icon-192.png', 192)
await render('icon-512.png', 512)
await render('maskable-512.png', 512, square) // the arc and ball sit inside the maskable safe zone
await render('apple-touch-icon.png', 180, square)
await render('favicon-64.png', 64)
await render('badge-96.png', 96, badge)
await browser.close()
console.log('icons written to', dir)
