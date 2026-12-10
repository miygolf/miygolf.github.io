// Renders public/icons/logo.svg to the PNG sizes the PWA manifest needs.
// Uses the Playwright/Chromium already installed in the dev container.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')) }
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url))
const svg = readFileSync(dir + 'logo.svg', 'utf8')
const browser = await chromium.launch()
const page = await browser.newPage()
async function render(file, size, { pad = 0, bg = 'transparent', square = false } = {}) {
  const inner = size - pad * 2
  const art = square ? svg.replace(/rx="112"/, 'rx="0"') : svg
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<body style="margin:0;background:${bg}"><div style="width:${size}px;height:${size}px;display:grid;place-items:center">${art.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body>`)
  await page.screenshot({ path: dir + file, omitBackground: bg === 'transparent' })
}
await render('icon-192.png', 192)
await render('icon-512.png', 512)
await render('maskable-512.png', 512, { pad: 52, bg: '#0a0a0b', square: true })
await render('apple-touch-icon.png', 180, { bg: '#0a0a0b', square: true })
await render('favicon-64.png', 64)
await browser.close()
console.log('icons written to', dir)
