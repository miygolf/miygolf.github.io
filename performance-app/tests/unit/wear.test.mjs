// The Wear OS app without the watch: the bundled brain in an empty world. Run: npm run test:wear
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBrain } from '../../scripts/build-wear.mjs'
import { Watch } from '../wear-host.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FILE = join(root, '.gen/wear/brain.js')
await buildBrain(FILE, 'https://cloud.test', 'key')
const fx = JSON.parse(readFileSync(join(root, 'fixtures/kgpa.json'), 'utf8'))
const TEE = [3.13105, 101.6429]
const map = async d => {
  const q = decodeURIComponent((d.body ?? '').replace(/\+/g, ' '))
  const elements = /out tags bb/.test(q) ? [fx.course] : /around/.test(q) ? [{ ...fx.course, center: { lat: 3.135, lon: 101.642 } }] : fx.features
  return { status: 200, body: JSON.stringify({ elements }) }
}
const open = o => new Watch(FILE, { net: map, ...o })
const playing = async o => {
  const w = open(o)
  w.stand(...TEE)
  await w.tap('Courses near me')
  await w.tap(/Kelab/)
  await w.tap('Hills + Lakes')
  return w
}
const saved = (w, t) => [...w.store.values()].filter(r => r[0] === t).map(r => JSON.parse(r[2]))
const line = w => saved(w, 'courses')[0].loops.find(l => l.name === 'Hills').holes[0].line
const along = (w, k) => { const [a, b] = [line(w)[0], line(w).at(-1)]; return [a.lat + (b.lat - a.lat) * k, a.lng + (b.lng - a.lng) * k] }

test('from nothing to the first distance: courses nearby, a round, the number', async () => {
  const w = open()
  assert.equal(w.s.is, 'list')
  assert.ok(w.says('NGShot'))
  assert.equal(w.view.track, false)
  w.at = { lat: TEE[0], lng: TEE[1] }
  await w.tap('Courses near me')
  await w.tap(/Kelab/)
  await w.tap('Hills + Lakes')
  assert.equal(w.s.is, 'face')
  assert.deepEqual([w.s.hole, w.s.par, w.s.main, w.s.say], ['Hole 1', 'Par 4', '–', 'Finding you…'])
  assert.equal(w.view.track, true)
  w.stand(...along(w, 0.6))
  assert.equal(w.s.say, 'Middle · yd')
  assert.ok(+w.s.front < +w.s.main && +w.s.main < +w.s.back && +w.s.main > 100 && +w.s.main < 200, JSON.stringify(w.s))
  assert.deepEqual([w.s.faint, w.s.calm], [false, true])
})

test('no number is made up: rough, old, away and refused positions', async () => {
  const w = await playing()
  const [lat, lng] = along(w, 0.6)
  w.stand(lat, lng, 400)
  assert.deepEqual([w.s.main, w.s.say], ['–', 'GPS too rough'])
  w.stand(lat, lng, 5, 50_000)
  assert.deepEqual([w.s.faint, w.s.say], [true, '50 s ago'])
  w.stand(3.2, 101.7)
  assert.ok(w.s.faint && /^You are .* km away$/.test(w.s.say), w.s.say)
  const x = await playing()
  x.event('nofix', { why: 'denied' })
  // The last position is only seconds old and stays; without one the screen says why.
  const y = open({ store: x.store })
  y.event('nofix', { why: 'denied' })
  assert.deepEqual([y.s.main, y.s.say, y.s.lost], ['–', 'Location is off', true])
})

test('scores: par first, two putts first, next hole, pick up, clear, and all of it survives closing the app', async () => {
  let w = await playing()
  await w.act('score')
  assert.deepEqual([w.s.is, w.s.score, w.s.faint], ['score', '–', true])
  await w.act('step 1')
  await w.act('putt 1')
  assert.deepEqual([w.s.score, w.s.name, w.s.putts, w.s.edge.t], ['4', 'Par', '2 putts', 'Hole 2'])
  await w.act('step 1')
  assert.equal(w.s.name, 'Bogey')
  // Many taps at once: none is lost.
  for (let i = 0; i < 3; i++) w.event('act', { what: 'step 1' })
  await w.settle()
  assert.equal(w.s.score, '8')
  await w.act(w.s.edge.act)
  assert.deepEqual([w.s.is, w.s.hole], ['face', 'Hole 2'])
  await w.act('menu')
  await w.tap('Pick up')
  assert.equal(w.s.edge.t, 'Picked up')
  w = w.reopen(FILE)
  assert.deepEqual([w.s.is, w.s.hole], ['face', 'Hole 2'])
  await w.act('menu')
  assert.ok(w.says('Thru 2 · 8 (+4)'), JSON.stringify(w.items.slice(0, 3)))
  await w.tap('Clear the score')
  assert.equal(w.s.edge.t, 'Score')
})

test('the back swipe goes one step at a time and leaves the app only from the first screen', async () => {
  const w = await playing()
  await w.act('score')
  await w.act('back')
  assert.equal(w.s.is, 'face')
  await w.act('back')
  assert.ok(w.pill(/^Kelab/).main, 'the round in play is offered')
  assert.ok(!w.told.includes('exit'))
  await w.act('back')
  assert.ok(w.told.includes('exit'))
})

test('distances only, another nine, metres', async () => {
  const w = open()
  w.at = { lat: TEE[0], lng: TEE[1] }
  await w.tap('Courses near me')
  await w.tap(/Kelab/)
  await w.tap('Distances only')
  w.stand(...along(w, 0.6))
  const yd = +w.s.main
  assert.equal(w.s.edge.t, 'Hole 2')
  await w.act('menu')
  await w.tap('Lakes')
  assert.equal(w.s.hole, 'Hole 1')
  await w.act('menu')
  await w.tap('Hills')
  await w.act('back')
  await w.tap('Distances in yards')
  await w.tap(/^Kelab/)
  await w.tap('Distances only')
  w.stand(...along(w, 0.6))
  assert.ok(Math.abs(+w.s.main - yd * 0.9144) <= 1)
})

test('finish: a hole without a score is said, and a finished round stops the GPS', async () => {
  const w = await playing()
  for (let i = 0; i < 9; i++) { await w.act('score'); await w.act('step 1'); await w.act(w.s.edge.act) }
  await w.act('finish')
  await w.tap('Finish as 9 holes')
  assert.ok(w.says('Round saved.'))
  assert.equal(w.view.track, false)
  const r = saved(w, 'rounds')[0]
  assert.deepEqual([r.status, r.holesCount, r.holes.length], ['complete', 9, 9])
  const x = await playing()
  await x.act('score')
  await x.act('step 1')
  await x.act('finish')
  assert.ok(x.says(/17 holes have no score/))
  await x.tap('Finish anyway')
  assert.equal(saved(x, 'rounds')[0].status, 'complete')
})

test('without internet the watch says so and keeps working', async () => {
  const w = await playing()
  w.online = false
  await w.act('score')
  await w.act('step 1')
  assert.equal(w.s.score, '4')
  await w.act('menu')
  await w.tap('Other course')
  await w.tap('Courses near me')
  assert.ok(await w.until(() => w.says(/offline|internet/i), 4000), JSON.stringify(w.items))
  assert.ok(w.pill(/^Kelab Golf/), 'the saved course is still there')
})

test('a row that cannot be read does not stop the app', async () => {
  const store = new Map([['rounds\0"x"', ['rounds', '"x"', '{broken']]])
  const w = open({ store })
  assert.ok(w.says('NGShot'))
})
