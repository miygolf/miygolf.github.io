/* The player's journey on a phone-sized screen, from video to report, drills and history. Needs a build in $WWW served at $BASE. */
const { chromium } = require('playwright'), clip = require('./make-clip.cjs'), tracker = require('./tracker.cjs'), assert = require('assert'), os = require('os'), path = require('path')
const BASE = process.env.BASE || 'http://localhost:4180/coach/', tmp = f => path.join(os.tmpdir(), 'iac-' + f)
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }
exports.PHONE = PHONE; exports.tmp = tmp
exports.film = async (p, file, view, mods, { angle = view === 'face' ? 'Face-on' : 'Down the line', club = 'Iron' } = {}) => {
  await p.unroute('**/vendor/vision_bundle.mjs').catch(() => {}); await p.route('**/vendor/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: tracker(view, mods) }))
  await p.evaluate(() => { location.hash = '#/new' }); await p.reload(); await p.waitForSelector('input[data-kind=pick]', { state: 'attached' }); await p.setInputFiles('input[data-kind=pick]', file)
  await p.getByRole('button', { name: angle }).click(); await p.getByRole('button', { name: club, exact: true }).click(); const l = p.getByRole('button', { name: 'Intermediate' }); if (await l.getAttribute('aria-pressed') !== 'true') await l.click()
  await p.getByRole('button', { name: 'Check my swing' }).click()
  await p.waitForFunction(() => location.hash.startsWith('#/swing/') || document.querySelector('[role=alert]') || /Check the camera angle/.test(document.body.innerText), null, { timeout: 60000 })
}
async function main() {
  const A = { hang: 1.05 }, B = { hang: 0.3 }, C = { extend: 1.1 }
  await Promise.all([clip(tmp('a.webm'), 'face', A), clip(tmp('b.webm'), 'face', B), clip(tmp('c.webm'), 'line', C)])
  const b = await chromium.launch(), log = []
  const fresh = async () => { const p = await (await b.newContext(PHONE)).newPage(); p.on('pageerror', e => log.push(e.message)); p.on('console', m => { if (m.type() === 'error') log.push(m.text()) }); p.on('request', r => { if (!r.url().startsWith(new URL(BASE).origin) && !/^(blob|data):/.test(r.url())) log.push('outside request ' + r.url()) }); await p.goto(BASE); await p.waitForSelector('h1'); return p }
  const T = p => p.evaluate(() => document.body.innerText), score = async p => +(await p.getByLabel(/^Score \d+ out of 100/).first().textContent())
  await Promise.all([
    (async () => {
      const p = await fresh(); await exports.film(p, tmp('a.webm'), 'face', A); await p.waitForSelector('text=Fix this first')
      const s1 = await score(p); assert.match(await T(p), /Fix first: Hanging back/); assert.doesNotMatch(await T(p), /No clear ball strike/); console.log('ok   video → score', s1, '→ hanging back, strike heard')
      await p.getByRole('button', { name: /^Impact/ }).last().click(); assert.match(await T(p), /Hip shift at impact/); console.log('ok   a score opens up to show its readings')
      await p.getByRole('button', { name: 'One picture on' }).click(); await p.getByRole('button', { name: 'Draw', exact: true }).click(); await p.evaluate(() => scrollTo(0, 0)); const q = await p.locator('canvas').first().boundingBox()
      await p.mouse.move(q.x + 60, q.y + 100); await p.mouse.down(); await p.mouse.move(q.x + 160, q.y + 200, { steps: 4 }); await p.mouse.up(); assert.ok(await p.getByLabel('Undo').isEnabled()); console.log('ok   drawing on the video')
      await p.getByRole('button', { name: 'Fix positions' }).click(); await p.getByRole('button', { name: /^Set impact/ }).click(); await p.getByRole('button', { name: 'Score it again' }).click(); await p.waitForSelector('text=Scored again'); console.log('ok   a corrected position is scored again')
      await exports.film(p, tmp('b.webm'), 'face', B); await p.waitForSelector('text=since last time'); const s2 = await score(p); assert.ok(s2 > s1, `${s2} > ${s1}`); console.log('ok   the better swing scores', s2)
      await p.reload(); await p.evaluate(() => { location.hash = '#/' }); await p.waitForSelector('text=Your swings'); assert.equal(await p.locator('a[href^="#/swing/"] img').count() >= 2, true); assert.match(await T(p), /Last face-on/); console.log('ok   history survives a restart')
      await p.getByRole('link', { name: 'Compare two' }).click(); await p.waitForSelector('text=Biggest changes'); console.log('ok   compare')
      await p.evaluate(() => { location.hash = '#/drill/step' }); await p.getByRole('button', { name: '4', exact: true }).click(); await p.getByRole('button', { name: /Log today/ }).click(); await p.waitForSelector('text=Logged today'); await p.evaluate(() => { location.hash = '#/train' }); await p.waitForSelector('text=Practice log'); console.log('ok   practice is logged')
    })(),
    (async () => {
      const p = await fresh(); await exports.film(p, tmp('c.webm'), 'line', C, { angle: 'Face-on' }); assert.match(await T(p), /Check the camera angle/); await p.getByRole('button', { name: 'It is down the line' }).click(); await p.waitForSelector('text=Fix first: Early extension'); console.log('ok   a wrong camera angle is caught, then early extension is found')
      await p.setInputFiles('input[type=file]', []).catch(() => {}); await p.getByRole('button', { name: 'Delete' }).click(); await p.getByRole('button', { name: 'Delete swing' }).click(); await p.waitForSelector('text=Film your swing'); console.log('ok   delete')
      await p.evaluate(() => { location.hash = '#/new' }); await p.setInputFiles('input[data-kind=pick]', { name: 'x.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') }); await p.getByRole('button', { name: 'Face-on' }).click(); await p.getByRole('button', { name: 'Driver' }).click(); await p.getByRole('button', { name: 'Check my swing' }).click(); await p.waitForSelector("text=can't open that video"); console.log('ok   a broken file gets a clear message')
    })(),
    (async () => {
      const p = await fresh(), M = { hang: 1.05, times: 2 }, U = { putt: 1.6 }; await Promise.all([clip(tmp('d.webm'), 'face', M), clip(tmp('e.webm'), 'face', U)])
      await exports.film(p, tmp('d.webm'), 'face', M); await p.waitForSelector('text=2 swings in this video'); assert.match(await T(p), /I checked number 2/); const was = p.url(); await p.getByRole('button', { name: /^1, at/ }).click(); await p.waitForFunction(u => location.href !== u, was, { timeout: 60000 }); await p.waitForSelector('text=I checked number 1'); await p.evaluate(() => { location.hash = '#/' }); await p.waitForSelector('text=Your swings'); assert.equal(await p.locator('section a[href^="#/swing/"]').evaluateAll(l => new Set(l.map(x => x.hash)).size), 1); console.log('ok   two swings in one video: the other one can be chosen')
      await exports.film(p, tmp('e.webm'), 'face', U, { club: 'Putter' }); assert.match(p.url(), /swing/, await T(p)); assert.match(await T(p), /[Hh]ead/); console.log('ok   putting', (await T(p)).match(/Fix first: .*/)?.[0] ?? 'no fault', await score(p))
    })(),
    (async () => {   // tiny shoulders: the tracker lost the body
      const p = await fresh(); await p.route('**/vendor/vision_bundle.mjs', r => r.fulfill({ contentType: 'text/javascript', body: tracker('face', A).replace(/x:\s*x \/ ar/, 'x: (k === "shL" || k === "shR" ? .5 : x / ar)') }))
      await p.evaluate(() => { location.hash = '#/new' }); await p.setInputFiles('input[data-kind=pick]', tmp('a.webm')); await p.getByRole('button', { name: 'Face-on' }).click(); await p.getByRole('button', { name: 'Iron', exact: true }).click(); await p.getByRole('button', { name: 'Beginner' }).click(); await p.getByRole('button', { name: 'Check my swing' }).click()
      await p.waitForSelector('text=/Check the camera angle|could not follow/', { timeout: 60000 }); if (/Check the camera/.test(await T(p))) await p.getByRole('button', { name: 'No, it is face-on' }).click(); await p.waitForSelector('text=could not follow your body'); console.log('ok   no score when the body makes no sense')
    })(),
  ])
  await b.close(); const bad = log.filter(x => !/Media|ERR_|Failed to load/.test(x)); assert.deepEqual(bad, []); console.log('PASSED player')
}
if (require.main === module) main().catch(e => { console.error('FAILED', e.message.slice(0, 600)); process.exit(1) })
