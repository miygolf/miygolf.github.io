/* Player and coach on two phones, against real Supabase services (coach-portal/tests/e2e/stack.sh) and the real Edge Function code. */
const { chromium } = require('playwright'), clip = require('./make-clip.cjs'), { film, PHONE, tmp } = require('./player.cjs'), assert = require('assert'), { execFileSync } = require('child_process')
const BASE = process.env.CLOUD_BASE || 'http://localhost:4181/', FN = 'http://127.0.0.1:4390', API = 'http://127.0.0.1:54321', n = Date.now(), PW = 'e2e-password-1'
const sql = q => execFileSync('psql', ['-h', '127.0.0.1', '-p', '55440', '-U', 'postgres', '-d', 'postgres', '-tAc', q]).toString().trim()
const A = { hang: 1.05 }, ok = t => console.log('ok   ' + t)
async function main() {
  const b = await chromium.launch(), log = []
  const phone = async (q = '') => { const c = await b.newContext(PHONE), p = await c.newPage(); p.on('pageerror', e => log.push(e.message)); p.on('console', m => { if (m.type() === 'error') log.push(m.text()) })
    await p.route(API + '/functions/v1/swing-insight', async r => { const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); const a = await fetch(FN, { method: 'POST', headers: { authorization: q.headers().authorization, 'content-type': 'application/json' }, body: q.postData() }); await r.fulfill({ status: a.status, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: await a.text() }) })
    await p.goto(BASE + q); return p }
  const T = p => p.evaluate(() => document.body.innerText), go = (p, h) => p.evaluate(x => { location.hash = x }, h)
  const join = async (p, name, mail) => { await go(p, '#/me'); await p.getByRole('button', { name: 'Create an account' }).click(); await p.getByLabel('Your name').fill(name); await p.getByLabel('Email').fill(mail); await p.getByLabel(/^Password/).fill(PW); await p.getByRole('button', { name: 'Create account' }).click(); await p.waitForSelector('text=Save online and share') }
  const signIn = async (p, mail) => { await p.getByLabel('Email').fill(mail); await p.getByLabel(/^Password/).fill(PW); await p.getByRole('button', { name: 'Sign in', exact: true }).click() }
  const cm = `coach${n}@example.com`, pm = `player${n}@example.com`
  const [P, C, X] = await Promise.all([phone(), phone('?coach'), phone(), clip(tmp('cloud.webm'), 'face', A)])

  /* the coach's account comes from NGShot: same table, role coach */
  const r = await fetch(API + '/auth/v1/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: cm, password: PW, data: { full_name: 'Coach Test' } }) }); assert.equal(r.status, 200)
  sql(`set role postgres; update public.profiles set role = 'coach' where id = (select id from auth.users where email = '${cm}')`)
  await signIn(C, cm); await C.getByRole('button', { name: 'Golfers', exact: true }).click(); if (await C.getByRole('button', { name: /code/i }).count()) await C.getByRole('button', { name: /code/i }).first().click()
  await C.waitForTimeout(500); const code = sql(`select code from public.coach_codes where coach_id = (select id from auth.users where email = '${cm}')`); assert.match(code, /^\w{6}$/); assert.ok((await T(C)).includes(code)); ok('coach signs in and has a code')

  await join(P, 'Player One', pm); await film(P, tmp('cloud.webm'), 'face', A); await P.waitForSelector('text=Fix this first'); await P.waitForTimeout(600)
  assert.equal(sql(`select count(*) from public.swing_analyses a join auth.users u on u.id = a.user_id where u.email = '${pm}'`), '0'); ok('signed in, sharing off: nothing is uploaded')
  await go(P, '#/me'); await P.getByLabel(/Coach code/).fill(code.toLowerCase()); await P.getByRole('button', { name: 'Connect to my coach' }).click(); await P.waitForSelector('text=Waiting for approval')
  await P.getByText('Save online and share').click(); for (let i = 0; i < 40 && sql(`select count(*) from public.swing_analyses a join auth.users u on u.id = a.user_id where u.email = '${pm}'`) !== '1'; i++) await P.waitForTimeout(250)
  const id = sql(`select a.id from public.swing_analyses a join auth.users u on u.id = a.user_id where u.email = '${pm}'`); assert.ok(id, 'uploaded'); assert.equal(sql(`select count(*) from storage.objects where name like '%${id}.swing'`), '1'); ok('sharing on: the swing goes up')

  await C.reload(); await C.waitForSelector('text=wants to join'); assert.equal(await C.locator('a[href*="' + id + '"]').count(), 0); await C.getByRole('button', { name: 'Approve' }).click(); await C.waitForTimeout(500); await C.reload(); await C.locator('a[href*="' + id + '"]').click(); await C.waitForSelector('canvas'); ok('coach sees it only after approving')
  await C.locator('summary').filter({ hasText: 'Hanging back' }).click(); await C.getByLabel('Your own advice').first().fill('Bump, then turn.'); await C.getByLabel(/Comment for the golfer/).fill('Good start.')
  await C.getByRole('button', { name: 'Draw', exact: true }).click(); await C.evaluate(() => scrollTo(0, 0)); const q = await C.locator('canvas').first().boundingBox(); await C.mouse.move(q.x + 60, q.y + 90); await C.mouse.down(); await C.mouse.move(q.x + 150, q.y + 200, { steps: 4 }); await C.mouse.up()
  await C.getByRole('button', { name: 'Save draft' }).click(); await C.waitForSelector('text=Draft saved'); await P.reload(); await P.waitForTimeout(900); await go(P, '#/swing/' + id); await P.waitForSelector('text=Fix this first'); assert.doesNotMatch(await T(P), /Good start/); ok('a draft review stays hidden')
  await C.getByRole('button', { name: 'Send review' }).click(); await C.waitForSelector('text=Sent to the golfer'); await C.getByRole('button', { name: 'Give a drill', exact: true }).last().click(); await C.getByRole('dialog').getByRole('button', { name: /^Give/ }).click(); await C.waitForTimeout(500)
  await P.reload(); await P.waitForSelector('text=Good start.'); assert.match(await T(P), /Bump, then turn/); assert.ok(await P.getByRole('button', { name: 'See the drawing' }).count()); await go(P, '#/train'); await P.waitForTimeout(400); assert.match(await T(P), /coach/i); assert.equal(sql(`select count(*) from public.swing_assignments s join auth.users u on u.id = s.student_id where u.email = '${pm}'`), '1'); ok('the review, drawing and drill reach the player')

  await fetch(FN.replace('4390', '4391') + '/_mode/401'); await go(P, '#/swing/' + id); await P.getByRole('button', { name: 'Send five pictures' }).click(); await P.waitForSelector('text=not set up correctly')
  await fetch(FN.replace('4390', '4391') + '/_mode/refusal'); await P.getByRole('button', { name: 'Send five pictures' }).click(); await P.waitForSelector('text=could not give a clear answer')
  await fetch(FN.replace('4390', '4391') + '/_mode/ok'); await P.getByRole('button', { name: 'Send five pictures' }).click(); await P.waitForSelector('text=Your hips are over the back foot'); const seen = await (await fetch(FN.replace('4390', '4391') + '/_seen')).json(), l = seen.at(-1)
  assert.equal(l.images, 5); assert.equal(l.schema, 'json_schema'); assert.doesNotMatch(JSON.stringify(seen), new RegExp(`Player One|${pm}|${id}`)); ok('second look: errors are plain, the answer shows, no name or email is sent')

  await join(X, 'Stranger', `x${n}@example.com`); const peek = await X.evaluate(async ([api, id]) => { const t = JSON.parse(Object.entries(localStorage).find(([k]) => /auth-token/.test(k))[1]).access_token, g = u => fetch(api + u, { headers: { authorization: 'Bearer ' + t, apikey: t } }); return { rows: await (await g('/rest/v1/swing_analyses?select=id')).json(), rev: await (await g('/rest/v1/swing_reviews?select=analysis_id')).json() } }, [API, id]); assert.deepEqual(peek, { rows: [], rev: [] })
  const owner = sql(`select user_id from public.swing_analyses where id = '${id}'`), f = await X.evaluate(async ([api, p]) => { const t = JSON.parse(Object.entries(localStorage).find(([k]) => /auth-token/.test(k))[1]).access_token; return (await fetch(api + '/storage/v1/object/authenticated/swing-media/' + p, { headers: { authorization: 'Bearer ' + t } })).status }, [API, `${owner}/${id}.swing`]); assert.ok(f >= 400); ok('a stranger gets no rows and no pictures')
  const P2 = await phone('#/me'); await signIn(P2, pm); await P2.waitForSelector('text=Save online and share'); await go(P2, '#/'); await P2.locator(`a[href="#/swing/${id}"]`).first().click(); await P2.waitForSelector('canvas'); assert.match(await T(P2), /Good start/); ok('history opens on another phone')

  await P.getByText('My coach can see this swing').click(); await P.waitForTimeout(900); await C.goto(BASE + '?coach#/'); await C.reload(); await C.getByRole('button', { name: 'Golfers', exact: true }).waitFor(); await C.waitForTimeout(500); assert.equal(await C.locator('a[href*="' + id + '"]').count(), 0); ok('the player can take a swing back')
  await go(P, '#/me'); await P.getByRole('button', { name: 'Delete all my swings' }).click(); await P.getByRole('button', { name: 'Delete everything' }).click(); await P.waitForSelector('text=Everything is deleted'); assert.equal(sql(`select (select count(*) from public.swing_analyses where user_id = '${owner}') || ' ' || (select count(*) from storage.objects where name like '${owner}/%')`), '0 0'); ok('delete removes rows and pictures')
  await b.close(); const bad = log.filter(x => !/Failed to load resource/.test(x)); assert.deepEqual(bad, []); console.log('PASSED cloud')
}
main().catch(e => { console.error('FAILED', (e.stack || '').slice(0, 900)); process.exit(1) })
