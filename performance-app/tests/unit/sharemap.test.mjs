// A map shared by a coach: what comes in, and what stays the student's. Run: npm run test:player
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './bundle.mjs'

const [S, D, Osm, Geo, M] = await Promise.all(['sharemap', 'coursemap', 'osm', 'geo', 'merge'].map(n => load(`src/lib/${n}.ts`)))
const at = (n, e) => ({ lat: 2.96 + n / 111195, lng: 101.71 + e / (111195 * Math.cos((2.96 * Math.PI) / 180)) })
const box = (n, e, s = 20) => [at(n - s / 2, e - s / 2), at(n + s / 2, e - s / 2), at(n + s / 2, e + s / 2), at(n - s / 2, e + s / 2)]
const bare = (loops = [['Main', 18]]) => ({ id: 'c', name: 'Bare', source: 'osm', osm: { type: 'way', id: 1 }, loops: loops.map(([name, n]) => ({ name, holes: Array.from({ length: n }, (_, i) => ({ ref: i + 1, par: 0 })) })), detail: 2, updatedAt: '' })
const draw = (c, loop, ref, e = 60 * ref) => D.setGreen(c, loop, ref, at(350, e), at(0, e))
const from = (n = 1) => ({ id: 'share-1', at: `2026-12-31T00:00:0${n}Z`, by: 'Coach' })
const hole = (c, ref, loop = 'Main') => D.holeIn(c, loop, ref)
const near = (a, b, m = 0.5) => assert.ok(Geo.distance(a, b) < m, `${Geo.distance(a, b)} m apart`)
/** Through the cloud: the fields come back in another order. */
const cloud = x => JSON.parse(JSON.stringify(x), (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v))

test('a course the student does not have comes in whole, without anything that is private to the coach', () => {
  let c = draw(bare(), 'Main', 1)
  c = D.addShape({ ...c, tees: [{ id: 't', name: 'Blue', rating: 71, slope: 130 }], rev: { a: 1 } }, 'Main', 1, 'bunker', box(200, 60))
  const sent = S.mapOf(c)
  assert.deepEqual(Object.keys(sent).sort(), ['loops', 'name', 'osm'])
  const mine = S.newFromCoach(cloud(sent), from(), 'new-id')
  assert.equal(mine.id, 'new-id')
  assert.equal(Osm.drawnHoles(mine), 1)
  assert.equal(hole(mine, 1).features.length, 1)
  assert.equal(S.coachOf(mine), 'Coach')
  assert.equal(S.mark(S.mapOf(mine)), S.mark(sent), 'the same map')
})
test('the mark does not depend on the order of the fields, and does on what is in them', () => {
  const c = S.mapOf(draw(bare(), 'Main', 1))
  assert.equal(S.mark(c), S.mark(cloud(c)))
  assert.notEqual(S.mark(c), S.mark(S.mapOf(draw(bare(), 'Main', 1, 61))))
  assert.equal(S.mark({ a: 1, b: undefined }), S.mark({ a: 1, c: null }))
})
test('pars and holes that are missing come in; what the student set or drew stays', () => {
  let coach = draw(draw(bare(), 'Main', 1), 'Main', 2)
  coach = { ...coach, loops: [{ name: 'Main', holes: coach.loops[0].holes.map(h => ({ ...h, par: 4, handicap: h.ref })) }] }
  let mine = draw(bare(), 'Main', 1, 500)
  mine.loops[0].holes[0].par = 5
  mine = S.takeMap(mine, S.mapOf(coach), from())
  assert.deepEqual([hole(mine, 1).par, hole(mine, 1).handicap, hole(mine, 2).par], [5, 1, 4])
  near(hole(mine, 1).line[0], at(0, 500))
  near(Geo.greenCenter(hole(mine, 1).green), at(350, 500))
  near(hole(mine, 2).line[0], at(0, 120))
})
test('a later change of the coach follows, but not over what the student changed since', () => {
  let coach = draw(draw(bare(), 'Main', 1), 'Main', 2)
  let mine = S.newFromCoach(S.mapOf(coach), from(1), 'x')
  mine = D.setTee(mine, 'Main', 2, at(30, 120))
  coach = D.setTee(D.setTee(coach, 'Main', 1, at(-20, 60)), 'Main', 2, at(-20, 120))
  coach = draw(coach, 'Main', 3)
  mine = S.takeMap(mine, cloud(S.mapOf(coach)), from(2))
  near(hole(mine, 1).line[0], at(-20, 60))
  near(hole(mine, 2).line[0], at(30, 120))
  assert.equal(Osm.drawnHoles(mine), 3)
  const again = S.takeMap(mine, S.mapOf(coach), from(2))
  assert.deepEqual(again.loops, mine.loops, 'the same map again changes nothing')
})
test('a hole the student cleared stays cleared until the coach changes it', () => {
  let coach = draw(bare(), 'Main', 1)
  let mine = D.clearHole(S.newFromCoach(S.mapOf(coach), from(1), 'x'), 'Main', 1)
  coach = draw(coach, 'Main', 2)
  mine = S.takeMap(mine, S.mapOf(coach), from(2))
  assert.deepEqual([!!hole(mine, 1).line, !!hole(mine, 2).line], [false, true])
  mine = S.takeMap(mine, S.mapOf(D.setTee(coach, 'Main', 1, at(5, 60))), from(3))
  assert.ok(hole(mine, 1).line)
})
test('bunkers come and go with the coach; the student keeps their own, and one taken off stays off', () => {
  let coach = draw(bare(), 'Main', 1)
  for (const n of [100, 200]) coach = D.addShape(coach, 'Main', 1, 'bunker', box(n, 60))
  let mine = S.newFromCoach(S.mapOf(coach), from(1), 'x')
  const [a, b] = hole(mine, 1).features
  mine = D.addShape(D.removeShape(mine, a), 'Main', 1, 'water', box(300, 60))
  coach = D.addShape(D.removeShape(coach, b), 'Main', 1, 'water', box(150, 60))
  mine = S.takeMap(mine, S.mapOf(coach), from(2))
  assert.deepEqual(hole(mine, 1).features.map(f => [f.kind, Math.round((Geo.centroid(f.poly).lat - 2.96) * 111195)]), [['water', 300], ['water', 150]])
})
test('a green the coach drew replaces the one of the map, not one the student measured', () => {
  const osm = () => ({ ...bare(), loops: [{ name: 'Main', holes: [1, 2].map(r => ({ ref: r, par: 4, line: [at(0, 60 * r), at(350, 60 * r)], green: { polygon: box(350, 60 * r) }, features: [{ kind: 'bunker', poly: box(200, 60 * r) }] })) }] })
  const coach = [1, 2].reduce((c, r) => D.movePoint(c, 'Main', r, 1, at(380, 60 * r)), osm())
  const mine = osm()
  mine.loops[0].holes[1].green = { ...mine.loops[0].holes[1].green, middle: at(352, 120) }
  const m = S.takeMap(mine, S.mapOf(coach), from())
  near(Geo.greenCenter(hole(m, 1).green), at(380, 60))
  near(Geo.greenCenter(hole(m, 2).green), at(352, 120))
  assert.equal(hole(m, 1).features.length, 1, 'the bunker of the map is there once')
  near(Geo.greenCenter(hole(Osm.mergeCourse(m, osm()), 1).green), at(380, 60))
})
test('KLGCC: the student gets East beside the West they have, also when they had named it themselves', () => {
  const kl = JSON.parse(readFileSync(new URL('../fixtures/klgcc.json', import.meta.url)))
  const { nextDoor: _, ...west } = Osm.buildCourse(kl.course, kl.features)
  const coach = draw({ ...west, loops: [...west.loops, ...bare([['East', 18]]).loops] }, 'East', 1)
  const sets = c => c.loops.map(l => [l.name, l.holes.length])
  assert.deepEqual(sets(S.takeMap(west, S.mapOf(coach), from())), [['West', 18], ['East', 18]])
  const own = S.takeMap({ ...west, loops: [...west.loops, ...bare([['east', 18]]).loops] }, S.mapOf(coach), from())
  assert.deepEqual(sets(own), [['West', 18], ['east', 18]])
  assert.ok(hole(own, 1, 'east').line)
})
test('which course a shared map goes to', () => {
  const o = { ...from(), osm: { id: 1, type: 'way' }, as: 'as' }
  const c = bare()
  assert.equal(S.placeFor(o, []), null)
  assert.equal(S.placeFor(o, [c]), c)
  assert.equal(S.placeFor({ ...o, osm: null }, [c]), null)
  assert.equal(S.placeFor(o, [{ ...c, id: 'as', deleted: true }]), 'removed', 'taken off the list: it does not come back')
  assert.equal(S.placeFor(o, [{ ...c, deleted: true }]), null, 'removed long before the coach shared it: it comes')
})
test('two devices of a student that both took the map end up the same', () => {
  const coach = draw(bare(), 'Main', 1)
  const mine = bare()
  const a = S.takeMap(mine, S.mapOf(coach), from(1))
  const b = D.setTee(mine, 'Main', 4, at(0, 0))
  const m = M.mergeCourse(mine, { ...a, updatedAt: '2026-12-31T00:00:01Z' }, { ...draw(b, 'Main', 4), updatedAt: '2026-12-31T00:00:02Z' })
  assert.deepEqual([1, 4].map(r => !!hole(m, r).line), [true, true])
  assert.equal(S.coachOf(m), 'Coach')
})
