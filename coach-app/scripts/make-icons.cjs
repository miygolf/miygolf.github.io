/* Draws the app icons and the link preview from the same golfer figure. Run: npm run icons */
const { chromium } = require('playwright'), { buildSync } = require('esbuild'), path = require('path'), root = path.join(__dirname, '..')
const js = buildSync({ stdin: { resolveDir: path.join(root, 'src/figure'), loader: 'ts', contents: `
import { drawFigure } from './draw.ts'; import { at, joints, swing, TIMES } from './rig.ts'
const J = joints(at(swing(), TIMES.top))
window.mark = (c, x, y, s, k) => { c.save(); c.translate(x, y); c.strokeStyle = '#c6f135'; c.lineWidth = s * .05; c.lineCap = 'round'; c.beginPath(); c.arc(s * .5, s * .5, s * k * .52, Math.PI * .72, Math.PI * 1.98); c.stroke()
  const h = s * k * 1.06; c.translate(s * .5 - h / 2 + s * .035 * k, s * .5 - h * .585); drawFigure(c, J, h, h, { view: 'face', tall: 2.05, ground: false, club: false }); c.restore() }` }, bundle: true, write: false }).outputFiles[0].text
;(async () => {
  const b = await chromium.launch(), p = await b.newPage(); await p.setContent('<canvas></canvas>'); await p.addScriptTag({ content: js })
  const { writeFileSync, readFileSync } = require('fs'), out = f => path.join(root, 'public/icons', f)
  for (const [f, s, r, k] of [['icon-192.png', 192, .22, .78], ['icon-512.png', 512, .22, .78], ['maskable-512.png', 512, 0, .6], ['apple-180.png', 180, 0, .72]]) writeFileSync(out(f), Buffer.from(await p.evaluate(([s, r, k]) => { const v = document.querySelector('canvas'); v.width = v.height = s; const c = v.getContext('2d'); c.fillStyle = '#0a0b0c'; c.beginPath(); c.roundRect(0, 0, s, s, s * r); c.fill(); mark(c, 0, 0, s, k); return v.toDataURL().split(',')[1] }, [s, r, k]), 'base64'))
  const font = readFileSync(path.join(root, 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2')).toString('base64')
  writeFileSync(out('share.png'), Buffer.from(await p.evaluate(async font => {
    const f = new FontFace('A', `url(data:font/woff2;base64,${font})`, { weight: '100 900', stretch: '62% 125%' }); await f.load(); document.fonts.add(f)
    const v = document.querySelector('canvas'); v.width = 1200; v.height = 630; const c = v.getContext('2d'); c.fillStyle = '#0a0b0c'; c.fillRect(0, 0, 1200, 630); mark(c, 700, 60, 510, .92)
    c.fontStretch = 'expanded'; c.font = '700 66px A'; c.fillStyle = '#f4f6f7'; c.fillText('Film your swing.', 64, 210); c.fillText('Get your score.', 64, 292); c.fillStyle = '#c6f135'; c.fillText('Know what to fix.', 64, 374)
    c.fillStyle = '#b4bbc1'; c.font = '600 32px A'; c.fillText('Iqbal Yusoff, personal golf coach', 64, 540); return v.toDataURL().split(',')[1] }, font), 'base64'))
  await b.close()
})()
