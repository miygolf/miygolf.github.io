// Renders brand/logo-source.png (the round PinOrbit logo, transparent outside the circle)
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
const src = 'data:image/png;base64,' + readFileSync(root + 'brand/logo-source.png').toString('base64')
const browser = await chromium.launch()
const page = await browser.newPage()
async function render(file, size, { pad = 0, bg = 'transparent' } = {}) {
  const inner = size - pad * 2
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<body style="margin:0;background:${bg}"><div style="width:${size}px;height:${size}px;display:grid;place-items:center"><img src="${src}" width="${inner}" height="${inner}"></div></body>`)
  await page.waitForFunction(() => document.images[0].complete)
  await page.screenshot({ path: dir + file, omitBackground: bg === 'transparent' })
}
await render('logo.png', 256)
await render('icon-192.png', 192)
await render('icon-512.png', 512)
await render('maskable-512.png', 512, { pad: 56, bg: '#ffffff' }) // inside the maskable safe zone
await render('apple-touch-icon.png', 180, { pad: 8, bg: '#ffffff' }) // iOS fills transparency with black
await render('favicon-64.png', 64)
await browser.close()
console.log('icons written to', dir)
