// Handicap, games, insights, hole map and backup rules. Run: npm run test:player
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './bundle.mjs'

const [H, G, I, Geo, V, W, Osm, B] = await Promise.all(['handicap', 'games', 'insights', 'geo', 'view', 'wind', 'osm', 'backup'].map(n => load(`src/lib/${n}.ts`)))

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5]
const SI = [7, 13, 3, 17, 5, 11, 1, 15, 9, 8, 14, 4, 18, 6, 12, 2, 16, 10]
let id = 0
const round = (over, o = {}) => {
  const n = o.n ?? 18
  const holes = PARS.slice(0, n).map((par, i) => ({ number: i + 1, par, strokes: par + (typeof over === 'function' ? over(i) : i < over ? 1 : 0), putts: 2, fairway: null, gir: null, si: SI[i] }))
  return { id: `r${++id}`, courseName: 'Test', courseId: null, holesCount: n, playedAt: new Date(Date.UTC(2026, 0, id)).toISOString(), status: 'complete', holes, updatedAt: '', ...o.extra }
}

test('strokes received follow the stroke index', () => {
  const hs = round(0).holes
  const five = H.strokesReceived(hs, 5)
  assert.deepEqual(hs.filter((_, i) => five[i]).map(h => h.si).sort((a, b) => a - b), [1, 2, 3, 4, 5])
  const s20 = H.strokesReceived(hs, 20)
  assert.equal(s20.reduce((a, b) => a + b), 20)
  assert.deepEqual(hs.filter((_, i) => s20[i] === 2).map(h => h.si).sort(), [1, 2])
  const plus = H.strokesReceived(hs, -2)
  assert.deepEqual(hs.filter((_, i) => plus[i] === -1).map(h => h.si).sort(), [17, 18], 'a plus handicap gives back on the easiest holes')
  assert.deepEqual(H.strokesReceived(hs, null), hs.map(() => 0))
})
test('two nines that both use odd stroke indexes still share strokes fairly', () => {
  const hs = round(0).holes.map((h, i) => ({ ...h, si: (i % 9) * 2 + 1 }))
  const got = H.strokesReceived(hs, 10)
  assert.equal(got.reduce((a, b) => a + b), 10)
  assert.ok(got.every(x => x <= 1))
})
test('course handicap uses slope, rating and par; nine holes use half', () => {
  assert.equal(H.courseHandicap(18, { rating: 71.2, slope: 130 }, 72, 18), Math.round(18 * (130 / 113) - 0.8))
  assert.equal(H.courseHandicap(18, null, 72, 18), 18)
  assert.equal(H.courseHandicap(18, { rating: 72, slope: 113 }, 36, 9), 9)
})
test('WHS table: how many scores count', () => {
  const want = { 3: [1, -2], 4: [1, -1], 5: [1, 0], 6: [2, -1], 8: [2, 0], 9: [3, 0], 12: [4, 0], 15: [5, 0], 17: [6, 0], 19: [7, 0], 20: [8, 0] }
  for (const [n, [use, adjust]] of Object.entries(want)) assert.deepEqual(H.countsFor(+n), { use, adjust }, `n=${n}`)
  assert.equal(H.countsFor(2), null)
  assert.equal(H.indexFrom([10, 12, 14]), 8)
  assert.equal(H.indexFrom(Array.from({ length: 25 }, (_, i) => (i < 5 ? 0 : i))), 8.5, 'only the last 20 count')
})
test('index from rounds: rating, slope and the double bogey cap', () => {
  const tee = { name: 'White', rating: 70, slope: 125 }
  const r = H.handicapFrom([round(18, { extra: { tee } }), round(18, { extra: { tee } }), round(18, { extra: { tee } })])
  const diff = Math.round((113 / 125) * (90 - 70) * 10) / 10
  assert.equal(r.list[0].value, diff)
  assert.equal(r.index, Math.round((diff - 2) * 10) / 10)
  assert.equal(r.list.filter(d => d.counting).length, 1)
  assert.equal(r.estimated, 0)
  // One 12 on a par 4 counts as par + 5 before there is an index.
  const blow = H.handicapFrom([round(i => (i === 0 ? 8 : 0))])
  assert.equal(blow.list[0].gross, 80)
  assert.equal(blow.list[0].adjusted, 77)
  assert.equal(blow.index, null)
  assert.equal(blow.need, 2)
  assert.equal(blow.list[0].estimated, true)
})
test('nine-hole rounds are joined in pairs; demo rounds never mix with real ones', () => {
  const r = H.handicapFrom([round(5, { n: 9 }), round(4, { n: 9 }), round(3, { n: 9 })])
  assert.equal(r.list.length, 1)
  assert.equal(r.list[0].gross, 36 + 36 + 9)
  assert.ok(r.waitingNine)
  const mix = H.handicapFrom([round(0, { extra: { sample: true } }), round(10)])
  assert.equal(mix.list.length, 1)
  assert.equal(mix.sample, false)
  assert.equal(H.handicapFrom([{ ...round(3), status: 'in_progress' }]).list.length, 0)
})

const flight = (me, others, extra = {}) => ({ ...round(0), holes: round(0).holes.map((h, i) => ({ ...h, strokes: me[i] ?? null })), partners: others.map((o, k) => ({ id: 'p' + k, name: 'P' + k, hcp: o.hcp ?? 0, strokes: PARS.map((_, i) => o.s[i] ?? null) })), ...extra })

test('stableford points with handicap strokes', () => {
  assert.equal(G.stableford(4, 4, 0), 2)
  assert.equal(G.stableford(5, 4, 1), 2)
  assert.equal(G.stableford(3, 4, 0), 3)
  assert.equal(G.stableford(9, 4, 0), 0)
  const r = { ...round(18), playing: 18 }
  assert.equal(G.lines(r)[0].points, 36)
  assert.equal(G.lines(r)[0].netToPar, 0)
})
test('skins carry over ties and stop at the first unfinished hole', () => {
  const r = flight([4, 4, 3, 4], [{ s: [4, 5, 3, 5, 4] }], { game: 'skins' })
  const s = G.skins(r)
  assert.deepEqual(s.won, [4, 0]) // hole 1 tied; 2 won worth 2; 3 tied; 4 won worth 2
  assert.equal(s.carry, 0)
  assert.equal(s.holes.length, 4)
})
test('match play: strokes from the difference, and 10 & 8 ends the match', () => {
  const lose = PARS.map(p => p + 1)
  const m = G.match(flight(PARS, [{ s: lose }]))
  assert.equal(m.over, true)
  assert.equal(m.text, '10 & 8')
  const level = G.match(flight(PARS, [{ s: lose, hcp: 18 }]))
  assert.equal(level.text, 'All square')
  const part = G.match(flight([4, 4], [{ s: [5, 5] }]))
  assert.deepEqual([part.up, part.thru, part.over], [2, 2, false])
})
test('System 36', () => {
  const s = G.system36(round(i => (i < 6 ? 0 : i < 12 ? 1 : 2)).holes)
  assert.deepEqual(s, { points: 18, handicap: 18, net: 72 })
  assert.equal(G.system36(round(0, { n: 9 }).holes), null)
})
test('standing names the leader', () => {
  assert.match(G.standing(flight([4, 4], [{ s: [5, 5] }])), /^You lead · net E/)
  assert.equal(G.standing(flight([], [{ s: [] }])), null)
  assert.match(G.standing(flight([5, 5], [{ s: [4, 4] }], { game: 'match' })), /^P0 2 up thru 2/)
})

test('round insights are counted from the card', () => {
  const r = round(i => (i === 3 ? 4 : i === 7 ? 3 : 0))
  r.holes[0].putts = 3
  r.holes[1].putts = 4
  r.holes[3].pen = 2
  const ins = I.roundInsights(r)
  const by = Object.fromEntries(ins.map(x => [x.id, x]))
  assert.match(by.blowup.title, /2 holes at double/)
  assert.match(by.blowup.body, /Holes 4 and 8 cost 5 strokes/)
  assert.match(by.threeputt.body, /^3 strokes/)
  assert.match(by.pen.title, /2 penalty strokes/)
  assert.equal(I.roundInsights({ ...r, holes: r.holes.slice(0, 3) }).length, 0)
})
test('next goal is a score under the average', () => {
  const g = I.nextGoal([round(11), round(12), round(13)])
  assert.equal(g.average, 84)
  assert.equal(g.target, 80)
  assert.equal(g.gap, 5)
  assert.equal(I.nextGoal([round(1), round(2)]), null)
})
test('records point at the right round', () => {
  const a = round(9), b = round(3), c = round(2, { n: 9 })
  const rec = Object.fromEntries(I.records([a, b, c]).map(x => [x.label, x]))
  assert.equal(rec['Lowest 18 holes'].roundId, b.id)
  assert.equal(rec['Lowest 9 holes'].value, '38')
  assert.equal(rec['Longest run of pars or better'].value, '15 holes')
})

const fx = JSON.parse(readFileSync(new URL('../fixtures/kgpa.json', import.meta.url), 'utf8'))
const course = Osm.buildCourse(fx.course, fx.features)
const hills = course.loops.find(l => l.name === 'Hills').holes

test('course download keeps bunkers, water, tees and stroke indexes (real KGPA data)', () => {
  assert.equal(hills.length, 9)
  assert.deepEqual(hills.map(h => h.handicap), [3, 9, 13, 17, 5, 1, 11, 7, 15])
  const kinds = new Set(hills.flatMap(h => (h.features ?? []).map(f => f.kind)))
  for (const k of ['bunker', 'water', 'tee']) assert.ok(kinds.has(k), k)
  assert.ok(JSON.stringify(course).length < 400_000)
})
test('merging a fresh map keeps what the player set', () => {
  const mine = structuredClone(course)
  const l = mine.loops.find(x => x.name === 'Hills')
  l.holes[0] = { ref: 1, par: 5, handicap: 2, green: { middle: { lat: 3.1, lng: 101.6 } } }
  mine.tees = [{ id: 't', name: 'Blue', rating: 71, slope: 125 }]
  const m = Osm.mergeCourse(mine, course)
  const h = m.loops.find(x => x.name === 'Hills').holes[0]
  assert.equal(h.par, 5)
  assert.equal(h.handicap, 2)
  assert.deepEqual(h.green.middle, { lat: 3.1, lng: 101.6 })
  assert.ok(h.green.polygon && h.features.length)
  assert.equal(m.tees.length, 1)
  assert.equal(m.id, mine.id)
})
test('hazards: nearest first, reach is never beyond carry, none behind', () => {
  let seen = 0
  for (const h of hills) {
    const green = Geo.greenCenter(h.green)
    const hz = Geo.hazardsAhead(h.line[0], green, h.features, h.line)
    seen += hz.length
    hz.forEach((x, i) => {
      assert.ok(x.reach <= x.carry)
      if (i) assert.ok(hz[i - 1].reach <= x.reach)
    })
    if (green) assert.equal(Geo.hazardsAhead(green, green, h.features, h.line).length, 0)
  }
  assert.ok(seen > 5)
  const at = (n, e) => ({ lat: 3 + n / 111195, lng: 101 + e / (111195 * Math.cos((3 * Math.PI) / 180)) })
  const box = (n, e) => ({ kind: 'bunker', poly: [at(n, e), at(n + 10, e), at(n + 10, e + 10), at(n, e + 10)] })
  const [a, b] = Geo.hazardsAhead(at(0, 0), at(300, 0), [box(200, 20), box(100, -40), box(-50, 0)])
  assert.deepEqual([a.side, b.side], ['left', 'right'])
  assert.ok(Math.abs(b.reach - Math.hypot(200, 20)) < 0.5)
  assert.ok(Math.abs(b.carry - Math.hypot(210, 30)) < 0.5)
})
test('nearest hole: clear on the hole, silent when unsure', () => {
  let right = 0
  hills.forEach((h, i) => {
    const a = h.line[0], b = h.line[1]
    const got = Geo.nearestHole({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }, hills)
    assert.ok(got === i || got === null)
    if (got === i) right++
  })
  assert.ok(right >= 6, `${right} of 9`)
  assert.equal(Geo.nearestHole({ lat: 4, lng: 101 }, hills), null)
})
test('bearing', () => {
  const o = { lat: 3, lng: 101 }
  assert.ok(Math.abs(Geo.bearing(o, { lat: 3.01, lng: 101 })) < 0.01)
  assert.ok(Math.abs(Geo.bearing(o, { lat: 3, lng: 101.01 }) - 90) < 0.1)
})

test('map view: screen ↔ ground round trip, green above tee, everything inside', () => {
  for (const h of hills) {
    const up = Geo.bearing(h.line[0], h.line[h.line.length - 1])
    const v = V.fit(h.line, up, 390, 600, { top: 60, right: 20, bottom: 80, left: 90 })
    const f = V.toScreen(v, 390, 600)
    const tee = f(h.line[0]), end = f(h.line[h.line.length - 1])
    assert.ok(end.y < tee.y)
    for (const p of h.line.map(f)) assert.ok(p.x >= 89 && p.x <= 371 && p.y >= 59 && p.y <= 521, JSON.stringify(p))
    const back = V.fromScreen(v, 390, 600, tee)
    assert.ok(Geo.distance(back, h.line[0]) < 0.05)
    // Ground distance = pixels × metres per pixel.
    const px = Math.hypot(end.x - tee.x, end.y - tee.y) * V.metresPerPixel(v)
    assert.ok(Math.abs(px - Geo.distance(h.line[0], h.line[h.line.length - 1])) < 2)
    const t = V.tilesFor(v, 390, 600)
    assert.ok(t.tiles.length > 0 && t.tiles.length < 60, String(t.tiles.length))
  }
})

test('wind: into, behind and across', () => {
  const w = { mph: 10, from: 0, at: 0 } // blowing from the north
  assert.ok(Math.abs(W.playsLike(150, w, 0) - 165) < 1e-9)
  assert.ok(Math.abs(W.playsLike(150, w, 180) - 142.5) < 1e-9)
  assert.ok(Math.abs(W.playsLike(150, w, 90) - 150) < 1e-9)
  assert.equal(W.playsLike(150, null, 0), 150)
})

test('backup files are checked before anything is saved', () => {
  const r = { ...round(3), id: '11111111-1111-4111-8111-111111111111' }
  const ok = B.readBackup(JSON.stringify({ app: 'NGShot', rounds: [r, { id: 'x' }], courses: [] }))
  assert.equal(ok.rounds.length, 1)
  assert.equal(ok.skipped, 1)
  assert.throws(() => B.readBackup('hello'))
  assert.throws(() => B.readBackup('{"a":1}'))
  assert.match(B.roundsCsv([{ ...r, courseName: '=HYPERLINK("x")' }]), /"'=HYPERLINK\(""x""\)"/)
})
