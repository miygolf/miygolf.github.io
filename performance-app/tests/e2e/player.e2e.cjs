// The player's side of the app in a real browser: course, GPS map, scoring with a flight, handicap, share, backup,
// data saved by older versions, dark look, offline. No account and no internet needed: map services are answered here.
// Run: npm run test:player:e2e   (builds the app first)
const { chromium } = require('playwright')
const { spawn } = require('node:child_process')
const { readFileSync, mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')

const PORT = 4177
const B = `http://localhost:${PORT}`
const fx = JSON.parse(readFileSync(path.join(__dirname, '../fixtures/kgpa.json'), 'utf8'))
const TEE = { latitude: 3.13105, longitude: 101.6429, accuracy: 4 }
const errors = []

async function open(browser, o = {}) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, geolocation: TEE, permissions: ['geolocation'], timezoneId: 'Asia/Kuala_Lumpur', locale: 'en-GB', serviceWorkers: 'block', acceptDownloads: true, ...o })
  await c.route(/overpass|maps\.mail\.ru/, r => {
    const q = decodeURIComponent((r.request().postData() || '').replace(/\+/g, ' '))
    const elements = /out tags bb/.test(q) ? [fx.course] : /around/.test(q) ? [{ ...fx.course, center: { lat: 3.135, lon: 101.642 } }] : fx.features
    return r.fulfill({ json: { elements } })
  })
  await c.route(/arcgisonline/, r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#355e3b"/></svg>' }))
  const p = await c.newPage()
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()))
  p.on('dialog', d => d.accept())
  return p
}
const idb = (p, fn, arg) => p.evaluate(`(async () => {
  const d = await new Promise((s, f) => { const r = indexedDB.open('miy-golf-performance'); r.onsuccess = () => s(r.result); r.onerror = f })
  const req = r => new Promise((s, f) => { r.onsuccess = () => s(r.result); r.onerror = f })
  try { return await (${fn})(d, req, ${JSON.stringify(arg ?? null)}) } finally { d.close() }
})()`)
const rounds = p => idb(p, "(d, q) => q(d.transaction('rounds').objectStore('rounds').getAll())")

const steps = []
const step = (name, fn) => steps.push([name, fn])
let p, course, rid

step('download a course and add a tee', async () => {
  await p.goto(B + '/courses')
  await p.getByRole('button', { name: 'Courses near me' }).click()
  await p.getByText('Kelab Golf Perkhidmatan Awam').click()
  await p.waitForURL(/courses\/[0-9a-f-]{36}/)
  course = p.url().split('/').pop()
  await p.getByRole('button', { name: 'Add a tee' }).click()
  await p.getByPlaceholder('White').fill('White')
  await p.getByPlaceholder('71.3').fill('70.8')
  await p.getByPlaceholder('128').fill('200')
  await p.getByRole('button', { name: 'Save tee' }).click()
  await p.getByText('Slope is a whole number from 55 to 155.').waitFor()
  await p.getByPlaceholder('128').fill('126')
  await p.getByRole('button', { name: 'Save tee' }).click()
  await p.getByText('Rating 70.8 · slope 126').waitFor()
})
step('stroke index can be changed', async () => {
  await p.getByRole('button', { name: 'Edit stroke index' }).first().click()
  const box = p.getByLabel('Stroke index, hole 1').first()
  await box.fill('9')
  await box.blur()
  await p.getByText('9 is used twice.').waitFor()
  await p.getByLabel('Stroke index, hole 1').first().fill('3')
  await p.getByLabel('Stroke index, hole 1').first().blur()
  await p.getByText('Every hole has its own number.').first().waitFor()
})
step('start a match with a partner', async () => {
  await p.goto(`${B}/round/new?course=${course}`)
  await p.getByRole('button', { name: /White/ }).click()
  await p.getByLabel('Your course handicap').fill('18')
  await p.getByRole('radio', { name: 'Match' }).click()
  await p.getByRole('button', { name: 'Start round' }).click()
  await p.getByText('add exactly one other player').waitFor()
  await p.getByRole('button', { name: 'Add a player' }).click()
  await p.getByLabel('Player 2 name').fill('Azlan')
  await p.getByLabel('Player 2 course handicap').fill('abc')
  await p.getByRole('button', { name: 'Start round' }).click()
  await p.getByText("Azlan's handicap must be a whole number").waitFor()
  await p.getByLabel('Player 2 course handicap').fill('24')
  await p.getByRole('button', { name: 'Start round' }).click()
  await p.waitForURL(/rounds\/.+\/play/)
  rid = p.url().match(/rounds\/([^/]+)/)[1]
  const [r] = await rounds(p)
  assert.equal(r.playing, 18)
  assert.equal(r.tee.slope, 126)
  assert.equal(r.partners[0].hcp, 24)
  assert.equal(r.holes[0].si, 3)
})
step('hole map: distances, tap to measure, wind, mark a shot', async () => {
  await p.goto(`${B}/gps?round=${rid}&hole=1`)
  await p.getByRole('button', { name: 'Turn on GPS' }).click()
  await p.getByText('from you').waitFor()
  const mid = Number(await p.getByTestId('mid').textContent())
  assert.ok(mid > 355 && mid < 385, `middle ${mid}`)
  await p.evaluate(() => scrollTo(0, 0))
  await p.touchscreen.tap(200, 430)
  await p.getByText(/to target/).waitFor()
  const t = await p.getByText(/to target/).textContent()
  const [, a, b] = t.match(/(\d+) yd to target · leaves (\d+)/)
  assert.ok(+a + +b >= mid - 2 && +a + +b < mid + 40, t)
  await p.getByRole('button', { name: 'Clear the target' }).click()
  await p.getByRole('button', { name: 'Set the wind' }).click()
  await p.getByRole('radio', { name: 'Straight into you' }).click()
  await p.getByRole('button', { name: 'Set wind' }).click()
  await p.getByText(/Plays like/).waitFor()
  assert.ok(Number((await p.getByText(/Plays like/).textContent()).match(/\d+/)[0]) > mid)
  await p.getByRole('button', { name: 'Full screen' }).click()
  await p.getByRole('button', { name: 'Mark shot here' }).click()
  await p.getByRole('radio', { name: 'Driver' }).click()
  await p.getByRole('button', { name: 'Close full screen' }).click()
  const [r] = await rounds(p)
  assert.equal(r.holes[0].shots.length, 1)
  assert.ok(r.holes[0].shots[0].club)
})
step('walking to another hole offers to switch, and never switches by itself', async () => {
  await p.context().setGeolocation({ latitude: 3.13914, longitude: 101.63431, accuracy: 4 })
  await p.getByText('You look to be on hole 5.').waitFor()
  await p.getByText('Hole 1', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Go there' }).click()
  await p.getByText('Hole 5', { exact: true }).waitFor()
  await p.context().setGeolocation(TEE)
})
step('score a hole for both players: fast taps all count', async () => {
  await p.goto(`${B}/rounds/${rid}/play?hole=1`)
  const plus = p.getByRole('button', { name: 'Azlan plus one' })
  await plus.click() // the first tap is a bogey
  await plus.click()
  await p.getByRole('button', { name: 'Score 4, Par' }).click()
  await p.getByRole('button', { name: 'Score plus one' }).click()
  await p.getByRole('button', { name: 'Score minus one' }).click()
  await p.waitForTimeout(300)
  const [r] = await rounds(p)
  assert.equal(r.holes[0].strokes, 4)
  assert.equal(r.partners[0].strokes[0], 6)
  await p.getByText(/thru 1/).waitFor()
})
step('finished round: insights, match, notes, share picture and text', async () => {
  await idb(p, `async (d, q, id) => {
    const st = d.transaction('rounds', 'readwrite').objectStore('rounds'); const v = await q(st.get(id))
    const add = [1,0,2,1,0,-1,1,1,3,0,1,1,0,2,1,0,1,1], pt = [2,2,3,2,2,1,2,2,3,2,2,3,1,2,2,2,1,2]
    v.holes.forEach((h, i) => { h.strokes = h.par + add[i]; h.putts = pt[i]; if (h.par > 3) h.fairway = i % 2 ? 'left' : 'hit'; if (i === 8) h.pen = 1 })
    v.partners[0].strokes = v.holes.map((h, i) => h.par + [1,2,1,2,1,0,2,1,1][i % 9]); v.status = 'complete'; await q(st.put(v)) }`, rid)
  await p.goto(`${B}/rounds/${rid}`)
  await p.getByText('What stood out').waitFor()
  await p.getByText('3 three-putts').waitFor()
  await p.getByText(/won|halved/).first().waitFor()
  await p.getByLabel('Notes about this round').fill('Windy on the back nine')
  await p.getByText('Saved.').waitFor()
  assert.equal((await rounds(p))[0].notes, 'Windy on the back nine')
  await p.getByRole('button', { name: 'Share' }).click()
  await p.getByRole('radio', { name: 'Video overlay' }).click()
  await p.waitForTimeout(400)
  const px = await p.evaluate(() => { const c = document.querySelector('canvas'); const g = c.getContext('2d'); return { w: c.width, h: c.height, top: g.getImageData(540, 200, 1, 1).data[3], card: g.getImageData(540, 1300, 1, 1).data[3] } })
  assert.deepEqual([px.w, px.h, px.top], [1080, 1920, 0], 'the video overlay is see-through at the top')
  assert.ok(px.card > 150, 'and has the card at the bottom')
  const href = decodeURIComponent(await p.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'))
  assert.match(href, /Me: 87 \(net 69\)/)
  assert.match(href, /Azlan: \d+/)
  await p.getByRole('button', { name: 'Close' }).click()
})
step('edit round details keeps the scores', async () => {
  await p.getByRole('button', { name: 'Details' }).click()
  await p.getByRole('radio', { name: 'Stableford' }).click()
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await p.getByRole('heading', { name: 'Stableford' }).waitFor()
  const [r] = await rounds(p)
  assert.equal(r.game, 'stableford')
  assert.equal(r.holes.reduce((s, h) => s + h.strokes, 0), 87)
  assert.equal(r.partners[0].strokes.length, 18)
})
step('rounds saved by an older version still work everywhere; index appears after three', async () => {
  // Exactly what version 0.9 stored: no tee, game, players or stroke index.
  await idb(p, `async (d, q) => { const st = d.transaction('rounds', 'readwrite').objectStore('rounds')
    for (let k = 0; k < 3; k++) await q(st.put({ id: 'aaaaaaaa-0000-4000-8000-00000000000' + k, courseName: 'Old Course', courseId: null, holesCount: 18, playedAt: '2026-0' + (k + 1) + '-10T00:00:00.000Z', status: 'complete', updatedAt: '2026-01-10T00:00:00.000Z',
      holes: [4,4,3,5,4,4,3,4,5,4,4,3,5,4,4,3,4,5].map((par, i) => ({ number: i + 1, par, strokes: par + (i % (2 + k) ? 1 : 0), putts: 2, fairway: null, gir: null })) })) }`)
  for (const u of ['/', '/scorecard', '/performance', '/handicap', '/report', '/shots', '/bag', '/more', '/coaching', '/profile', '/rounds/aaaaaaaa-0000-4000-8000-000000000000', '/rounds/aaaaaaaa-0000-4000-8000-000000000000/play']) {
    await p.goto(B + u)
    await p.locator('main h1, main h2').first().waitFor({ timeout: 4000 }).catch(() => assert.fail(`${u} shows nothing`))
    assert.equal(await p.getByText('This screen had a problem').count(), 0, u)
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(wide <= 0, `${u} is ${wide}px too wide`)
  }
  await p.goto(B + '/handicap')
  assert.match(await p.getByTestId('index').textContent(), /^\d+\.\d$/)
  await p.getByText(/have no course rating|has no course rating/).waitFor()
})
step('search, records and next goal', async () => {
  await p.goto(B + '/scorecard')
  assert.equal(await p.getByRole('searchbox').count(), 0, 'no search box for a short list')
  await p.goto(B + '/performance')
  await p.getByText('Personal bests').waitFor()
  await p.getByText(/^Break \d+$/).waitFor()
})
step('backup, erase, restore', async () => {
  await p.goto(B + '/profile')
  const dl = p.waitForEvent('download', { timeout: 8000 })
  await p.evaluate(() => { navigator.canShare = () => false })
  await p.getByRole('button', { name: 'Save a backup' }).click()
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'ngshot-')), 'b.json')
  await (await dl).saveAs(file)
  const csv = p.waitForEvent('download')
  await p.getByRole('button', { name: /Excel/ }).click()
  assert.match(readFileSync(await (await csv).path(), 'utf8'), /Kelab Golf/)
  const before = (await rounds(p)).length
  await Promise.all([p.waitForNavigation(), p.getByRole('button', { name: 'Erase all data' }).click()])
  await p.getByRole('button', { name: 'Restore a backup' }).waitFor()
  await p.waitForTimeout(400)
  const bad = file.replace('b.json', 'bad.json')
  writeFileSync(bad, '{"hello":1}')
  await p.getByLabel('Backup file').setInputFiles(bad)
  await p.getByText('That file is not an NGShot backup.').waitFor()
  await p.getByLabel('Backup file').setInputFiles(file)
  await p.getByText(`Added ${before} rounds and 1 courses.`).waitFor()
  assert.equal((await rounds(p)).length, before)
})
step('dark look is kept after a reload', async () => {
  await p.getByRole('radio', { name: 'Dark' }).click()
  await p.reload()
  await p.getByRole('radio', { name: 'Dark' }).waitFor()
  assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(10, 10, 11)')
  await p.getByRole('radio', { name: 'Light' }).click()
  assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(246, 247, 248)')
})
step('offline: screens never opened before still load, and a round can be scored', async browser => {
  const q = await open(browser, { serviceWorkers: 'allow' })
  await q.goto(B + '/')
  await q.evaluate(() => navigator.serviceWorker.ready)
  await q.waitForFunction(async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).length > 25) return true; return false }, null, { timeout: 20000 })
  await q.reload()
  await q.context().setOffline(true)
  for (const u of ['/handicap', '/performance', '/bag', '/gps', '/profile']) {
    await q.goto(B + u)
    await q.locator('main h1').first().waitFor()
  }
  await q.goto(B + '/round/new?quick=1')
  await q.getByRole('button', { name: 'Start round' }).click()
  await q.waitForURL(/play/)
  await q.getByText('Par 4').waitFor()
  await q.context().close()
})

;(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--outDir', process.env.OUT_DIR || 'dist'], { cwd: path.join(__dirname, '../..'), stdio: 'ignore', detached: true })
  let failed = 0
  const browser = await chromium.launch()
  try {
    for (let i = 0; i < 40; i++) if (await fetch(B).then(r => r.ok, () => false)) break; else await new Promise(r => setTimeout(r, 250))
    p = await open(browser)
    p.setDefaultTimeout(8000)
    for (const [name, fn] of steps) {
      try {
        await fn(browser)
        console.log('ok   ', name)
      } catch (e) {
        failed++
        console.log('FAIL ', name, '\n      ', String(e.message).split('\n').slice(0, 4).join('\n       '))
        if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `fail-${failed}.png`) }).catch(() => {})
      }
    }
    if (errors.length) {
      failed++
      console.log('FAIL  errors in the browser:\n', [...new Set(errors)].join('\n '))
    }
  } finally {
    await browser.close()
    try { process.kill(-srv.pid) } catch {}
  }
  console.log(failed ? `${failed} failed` : `all ${steps.length} passed`)
  process.exit(failed ? 1 : 0)
})()
