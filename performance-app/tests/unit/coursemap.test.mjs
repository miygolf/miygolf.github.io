// Drawing a course by hand, and what a map update may and may not change. Run: npm run test:player
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './bundle.mjs'

const [D, Osm, Geo, B] = await Promise.all(['coursemap', 'osm', 'geo', 'backup'].map(n => load(`src/lib/${n}.ts`)))

/** Metres north and east of a point in Putrajaya. */
const at = (n, e) => ({ lat: 2.96 + n / 111195, lng: 101.71 + e / (111195 * Math.cos((2.96 * Math.PI) / 180)) })
const box = (n, e, s = 20) => [at(n - s / 2, e - s / 2), at(n + s / 2, e - s / 2), at(n + s / 2, e + s / 2), at(n - s / 2, e + s / 2)]
const bare = (n = 18, extra = {}) => ({ id: 'c', name: 'Bare', source: 'osm', osm: { type: 'way', id: 1 }, loops: [{ name: 'Main', holes: Array.from({ length: n }, (_, i) => ({ ref: i + 1, par: 0 })) }], detail: 2, updatedAt: '', ...extra })
const near = (a, b, m = 0.5) => assert.ok(Geo.distance(a, b) < m, `${Geo.distance(a, b)} m apart`)
const osmHole = (ref, line, green, extra = {}) => ({ ref, par: 4, line, green: { polygon: green }, ...extra })

test('tee, then green: the hole has a line, a green and its length', () => {
  const c = D.setGreen(bare(), 'Main', 1, at(350, 0), at(0, 0))
  const h = D.holeIn(c, 'Main', 1)
  assert.equal(h.line.length, 2)
  near(h.line[0], at(0, 0))
  near(Geo.greenCenter(h.green), at(350, 0))
  assert.ok(Math.abs(Geo.lineLength(h.line) - 350) < 1)
  assert.deepEqual(h.own, { line: true, green: true })
  assert.equal(Osm.drawnHoles(c), 1)
})
test('a green alone is kept, and the tee completes the hole', () => {
  const c = D.setGreen(bare(), 'Main', 1, at(350, 0))
  assert.equal(D.holeIn(c, 'Main', 1).line, undefined)
  assert.equal(Osm.drawnHoles(c), 0)
  assert.equal(Osm.drawnHoles(D.setTee(c, 'Main', 1, at(0, 0))), 1)
  assert.equal(D.setTee(bare(), 'Main', 1, at(0, 0)).loops[0].holes[0].line, undefined, 'a tee alone is no hole')
})
test('greens and water that are on the map without holes join the hole that is drawn', () => {
  const c = bare(18, { spare: { greens: [box(350, 3), box(900, 0)], features: [{ kind: 'water', poly: box(150, 30) }, { kind: 'bunker', poly: box(700, 0) }] } })
  const h = D.holeIn(D.setGreen(c, 'Main', 1, at(345, 0), at(0, 0)), 'Main', 1)
  assert.equal(h.green.polygon.length, 4)
  near(h.line[1], at(350, 3))
  assert.deepEqual(h.features.map(f => f.kind), ['water'])
})
test('a bend goes into the right part of the line, and can be moved and removed', () => {
  let c = D.setGreen(bare(), 'Main', 1, at(400, 100), at(0, 0))
  c = D.addBend(c, 'Main', 1, at(300, 0))
  c = D.addBend(c, 'Main', 1, at(150, -20))
  let l = D.holeIn(c, 'Main', 1).line
  near(l[1], at(150, -20))
  near(l[2], at(300, 0))
  l = D.holeIn(D.movePoint(c, 'Main', 1, 2, at(310, 10)), 'Main', 1).line
  near(l[2], at(310, 10))
  assert.equal(D.holeIn(D.removeBend(c, 'Main', 1, 1), 'Main', 1).line.length, 3)
  for (const i of [0, 3]) assert.equal(D.holeIn(D.removeBend(c, 'Main', 1, i), 'Main', 1).line.length, 4, 'tee and green stay')
})
test('moving the green takes its outline and the end of the line along', () => {
  const c = { ...bare(), loops: [{ name: 'Main', holes: [osmHole(1, [at(0, 0), at(350, 0)], box(350, 0))] }] }
  const h = D.holeIn(D.movePoint(c, 'Main', 1, 1, at(380, 10)), 'Main', 1)
  assert.equal(h.green.polygon.length, 4)
  near(Geo.greenCenter(h.green), at(380, 10))
  near(h.line[1], at(380, 10))
})
test('the edge of the green gives a front and a back', () => {
  const c = D.outlineGreen(D.setGreen(bare(), 'Main', 1, at(350, 0), at(0, 0)), 'Main', 1, box(352, 0, 30))
  const d = Geo.greenDistances(at(0, 0), D.holeIn(c, 'Main', 1).green)
  assert.ok(Math.abs(d.front - 337) < 1 && Math.abs(d.middle - 352) < 1 && Math.abs(d.back - 367) < 1, JSON.stringify(d))
  assert.equal(D.outlineGreen(c, 'Main', 1, box(1, 1).slice(0, 2)), c, 'two points are no green')
})
test('a bunker between two holes is on both, stays through later changes, and comes off both', () => {
  let c = D.setGreen(bare(), 'Main', 1, at(350, 0), at(0, 0))
  c = D.setGreen(c, 'Main', 2, at(0, 50), at(350, 50))
  c = D.setGreen(c, 'Main', 3, at(0, 400), at(350, 400))
  c = D.addShape(c, 'Main', 1, 'bunker', box(200, 25, 10))
  const has = x => x.loops[0].holes.slice(0, 3).map(h => h.features?.length ?? 0)
  assert.deepEqual(has(c), [1, 1, 0])
  assert.deepEqual(has(D.addBend(c, 'Main', 1, at(150, -5))), [1, 1, 0], 'never twice')
  const f = D.shapeAt(D.holeIn(c, 'Main', 2), at(200, 25))
  assert.equal(f.kind, 'bunker')
  assert.deepEqual(has(D.removeShape(c, f)), [0, 0, 0])
  assert.deepEqual(Geo.hazardsAhead(at(0, 0), at(350, 0), D.holeIn(c, 'Main', 1).features).map(h => [h.kind, h.side]), [['bunker', 'right']])
})
test('undo takes back one change and nothing else', () => {
  const a = D.setGreen(bare(), 'Main', 1, at(350, 0), at(0, 0))
  const b = D.setGreen(a, 'Main', 2, at(0, 50), at(350, 50))
  const later = { ...b, loops: b.loops.map(l => ({ ...l, holes: l.holes.map(h => (h.ref === 5 ? { ...h, par: 3 } : h)) })) }
  const u = D.takeBack(later, a, b)
  assert.equal(D.holeIn(u, 'Main', 2).line, undefined)
  assert.ok(D.holeIn(u, 'Main', 1).line)
  assert.equal(D.holeIn(u, 'Main', 5).par, 3)
})
test('the next hole to draw goes round once, over all courses of the club', () => {
  let c = { ...bare(3), loops: [bare(3).loops[0], { name: 'Lakes', holes: [{ ref: 1, par: 4 }] }] }
  assert.deepEqual(D.nextToDraw(c, 'Main', 3), { loop: 'Lakes', ref: 1 })
  for (const [l, r] of [['Main', 2], ['Main', 3], ['Lakes', 1]]) c = D.setGreen(c, l, r, at(350, r * 60), at(0, r * 60))
  assert.deepEqual(D.nextToDraw(c, 'Main', 2), { loop: 'Main', ref: 1 })
  assert.equal(D.nextToDraw(D.setGreen(c, 'Main', 1, at(350, 0), at(0, 0)), 'Main', 1), null)
})
test('a slip is noticed: too short and too long', () => {
  assert.deepEqual([[at(0, 0), at(10, 0)], [at(0, 0), at(350, 0)], [at(0, 0), at(900, 0)], undefined].map(D.oddLength), ['short', null, 'long', null])
})
test('drawing a hole again keeps its par and stroke index', () => {
  const c = D.setGreen({ ...bare(), loops: [{ name: 'Main', holes: [{ ref: 1, par: 5, handicap: 7 }] }] }, 'Main', 1, at(350, 0), at(0, 0))
  assert.deepEqual(D.holeIn(D.clearHole(c, 'Main', 1), 'Main', 1), { ref: 1, par: 5, handicap: 7 })
})

test('an update never changes what was drawn, and still brings the bunkers', () => {
  let c = D.setGreen(bare(), 'Main', 1, at(350, 0), at(0, 0))
  c = D.addShape(c, 'Main', 1, 'water', box(100, 10, 10))
  const fresh = { ...bare(), loops: [{ name: 'Main', holes: [1, 2].map(r => osmHole(r, [at(5, 60 * r), at(360, 60 * r)], box(360, 60 * r), { features: [{ kind: 'bunker', poly: box(200, 60 * r, 8) }] })) }] }
  const m = Osm.mergeCourse(c, fresh)
  const [one, two] = m.loops[0].holes
  near(one.line[0], at(0, 0))
  near(Geo.greenCenter(one.green), at(350, 0))
  assert.deepEqual(one.features.map(f => f.kind).sort(), ['bunker', 'water'])
  near(two.line[0], at(5, 120))
  assert.equal(m.loops[0].holes.length, 18)
  assert.equal(Osm.mapNews(c, m), '1 hole, 1 green and 2 bunkers')
  assert.equal(Osm.mapNews(m, Osm.mergeCourse(m, fresh)), null, 'the same map again is no news')
})
test('holes that were only numbered take the map when it comes under another name, without a second course', () => {
  const mine = bare()
  mine.loops[0].holes[0].par = 5
  const fresh = { ...bare(), loops: [{ name: 'Seri', holes: Array.from({ length: 18 }, (_, i) => osmHole(i + 1, [at(0, 60 * i), at(350, 60 * i)], box(350, 60 * i))) }] }
  const m = Osm.mergeCourse(mine, fresh)
  assert.deepEqual(m.loops.map(l => [l.name, l.holes.length]), [['Main', 18]], 'rounds find their holes under the old name')
  assert.equal(Osm.drawnHoles(m), 18)
  assert.equal(m.loops[0].holes[0].par, 5)
})
test('a club that got its course names since is not saved twice', () => {
  const holes = e => Array.from({ length: 18 }, (_, i) => osmHole(i + 1, [at(0, e + 60 * i), at(350, e + 60 * i)], box(350, e + 60 * i)))
  const mine = { ...bare(), loops: [{ name: 'Main', holes: holes(0) }] }
  const m = Osm.mergeCourse(mine, { ...bare(), loops: [{ name: 'Bunga', holes: holes(3000) }, { name: 'Palm', holes: holes(2) }] })
  assert.deepEqual(m.loops.map(l => l.name), ['Main', 'Bunga'])
  near(m.loops[0].holes[0].line[0], at(0, 2))
})
test('a map without holes keeps its greens and water for later, and says so', () => {
  const el = (golf, poly, id) => ({ type: 'way', id, tags: { golf }, geometry: poly.map(p => ({ lat: p.lat, lon: p.lng })) })
  const course = { type: 'way', id: 1, tags: { name: 'Outline' }, bounds: { minlat: 2.95, minlon: 101.7, maxlat: 2.97, maxlon: 101.72 } }
  const c = Osm.buildCourse(course, [el('green', box(350, 0), 2), el('water_hazard', box(100, 0), 3)])
  assert.deepEqual([c.loops.length, c.spare.greens.length, c.spare.features.length], [0, 1, 1])
  assert.equal(Osm.mapNews({ ...bare(), spare: undefined }, Osm.mergeCourse(bare(), c)), '1 green and 1 water hazard')
  const fx = JSON.parse(readFileSync(new URL('../fixtures/kgpa.json', import.meta.url)))
  assert.equal(Osm.buildCourse(fx.course, fx.features).spare, undefined, 'not for a course with holes')
})
const kl = JSON.parse(readFileSync(new URL('../fixtures/klgcc.json', import.meta.url)))
const kgpa = { ...kl, course: kl.features.find(e => e.id === 9519925) }
const sets = c => Object.fromEntries(c.loops.map(l => [l.name, l.holes.length]))
/** What the app saved before it knew the outlines. */
const old = x => ({ ...Osm.buildCourse(x.course, x.features.filter(e => !e.tags.leisure)), id: 'k' })
test('KLGCC and KGPA share a fence, and each keeps only its own holes', () => {
  assert.deepEqual(sets(old(kl)), { Forest: 1, Hills: 6, Lakes: 2, West: 18 })
  assert.deepEqual(sets(Osm.buildCourse(kl.course, kl.features)), { West: 18 })
  assert.deepEqual(sets(Osm.buildCourse(kgpa.course, kgpa.features)), { Forest: 9, Hills: 9, Lakes: 9 })
})
test('an update takes the holes of the club next door out of a saved course, once, and says so', () => {
  const fresh = Osm.buildCourse(kl.course, kl.features)
  const mine = old(kl)
  assert.deepEqual(Osm.mapChange(mine, fresh), { brings: null, out: 9 })
  const m = Osm.mergeCourse(mine, fresh)
  assert.deepEqual(sets(m), { West: 18 })
  assert.equal(m.nextDoor, undefined, 'not saved')
  assert.equal(Osm.mapChange(m, fresh), null)
  const k = Osm.mergeCourse(old(kgpa), Osm.buildCourse(kgpa.course, kgpa.features))
  assert.deepEqual(sets(k), { Forest: 9, Hills: 9, Lakes: 9 })
})
test('a hole next door that the player drew or measured stays, and so does an added course', () => {
  const fresh = Osm.buildCourse(kl.course, kl.features)
  let c = old(kl)
  const hills = c.loops.find(l => l.name === 'Hills').holes
  hills[0] = { ...hills[0], own: { line: true } }
  hills[1] = { ...hills[1], green: { ...hills[1].green, middle: at(0, 0) } }
  c = { ...c, loops: [...c.loops, { name: 'East', holes: Array.from({ length: 18 }, (_, i) => ({ ref: i + 1, par: 0 })) }] }
  assert.deepEqual(sets(Osm.mergeCourse(c, fresh)), { Hills: 2, West: 18, East: 18 })
})
test('without outlines on the map nothing is taken out', () => {
  const fresh = Osm.buildCourse(kl.course, kl.features.filter(e => e.id !== 9519926))
  assert.equal(fresh.nextDoor, undefined)
  assert.deepEqual(sets(Osm.mergeCourse(old(kl), fresh)), { Forest: 1, Hills: 6, Lakes: 2, West: 18 })
})
test('a course is searched by its name first, then without the words every club has', () => {
  assert.deepEqual(Osm.courseSearches(' KLGCC '), ['[golf_course] KLGCC', 'KLGCC golf'])
  assert.deepEqual(Osm.courseSearches('Kuala Lumpur Golf and Country Club'), ['[golf_course] Kuala Lumpur Golf and Country Club', '[golf_course] Kuala Lumpur', 'Kuala Lumpur Golf and Country Club golf'])
  assert.deepEqual(Osm.courseSearches('Golf Club'), ['[golf_course] Golf Club', 'Golf Club golf'])
})
test('a drawn course goes through a backup', () => {
  const c = { ...D.setGreen(bare(), 'Main', 1, at(350, 0), at(0, 0)), id: 'dddddddd-0000-4000-8000-000000000009' }
  const back = B.readBackup(JSON.stringify({ app: 'ngshot', version: 1, exportedAt: '2026-12-31T00:00:00.000Z', profile: null, rounds: [], courses: [c] }))
  assert.deepEqual(back.courses[0].loops[0].holes[0].own, { line: true, green: true })
})
