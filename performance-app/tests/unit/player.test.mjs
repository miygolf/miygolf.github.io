// Handicap, games, insights, hole map and backup rules. Run: npm run test:player
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './bundle.mjs'

const [H, G, I, Geo, V, W, Osm, B, S, R, C, Sh] = await Promise.all(['handicap', 'games', 'insights', 'geo', 'view', 'wind', 'osm', 'backup', 'stats', 'rounds', 'clubs', 'sharecard'].map(n => load(`src/lib/${n}.ts`)))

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

// A round in play, with a handicap of 0 unless given.
const flight = (me, others, extra = {}) => ({ ...round(0), status: 'in_progress', playing: 0, holes: round(0).holes.map((h, i) => ({ ...h, strokes: me[i] ?? null })), partners: others.map((o, k) => ({ id: 'p' + k, name: 'P' + k, hcp: o.hcp ?? 0, strokes: PARS.map((_, i) => o.s[i] ?? null) })), ...extra })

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
      assert.ok(x.carry == null || x.reach <= x.carry)
      assert.ok(x.carry == null || x.side === 'across' || x.carry < Geo.lineLength(h.line) + 30)
      if (i) assert.ok(hz[i - 1].reach <= x.reach)
    })
    if (green) assert.equal(Geo.hazardsAhead(green, green, h.features, h.line).length, 0)
  }
  assert.ok(seen > 5)
  const at = (n, e) => ({ lat: 3 + n / 111195, lng: 101 + e / (111195 * Math.cos((3 * Math.PI) / 180)) })
  const box = (n, e) => ({ kind: 'bunker', poly: [at(n, e), at(n + 10, e), at(n + 10, e + 10), at(n, e + 10)] })
  const [a, b] = Geo.hazardsAhead(at(0, 0), at(300, 0), [box(200, 20), box(100, -40), box(-50, 0)])
  assert.deepEqual([a.side, b.side], ['left', 'right'])
  assert.ok(Math.abs(b.reach - 200) < 0.5 && Math.abs(b.carry - 210) < 0.5, 'measured along the hole')
  // Water across the line: where the line itself enters and leaves it, not the ends of a slanted pond.
  const pond = { kind: 'water', poly: [at(20, -60), at(150, 60), at(190, 60), at(60, -60)] }
  const [w] = Geo.hazardsAhead(at(0, 0), at(300, 0), [pond])
  assert.equal(w.side, 'across')
  assert.ok(Math.abs(w.reach - 85) < 1 && Math.abs(w.carry - 125) < 1, `${w.reach} to ${w.carry}`)
  // A side pond that runs on past the green has no "carry".
  const long = { kind: 'water', poly: [at(150, 20), at(400, 20), at(400, 60), at(150, 60)] }
  assert.equal(Geo.hazardsAhead(at(0, 0), at(300, 0), [long])[0].carry, null)
  // Dogleg: a bunker at the corner is measured along the bend, and one inside the short cut is not "on the line".
  const bend = [at(0, 0), at(200, 0), at(200, 150)]
  const [c] = Geo.hazardsAhead(at(0, 0), at(200, 150), [box(195, 50)], bend)
  assert.equal(c.side, 'across')
  assert.ok(Math.abs(c.reach - 250) < 1 && Math.abs(c.carry - 260) < 1)
  assert.equal(Geo.hazardsAhead(at(0, 0), at(200, 150), [box(100, 70)], bend)[0].side, 'right')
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


// --- What the version 1.0 review found: a hole without a number must never win, hide or stop anything silently.
const some = (over, skip) => PARS.map((p, i) => (skip.includes(i) ? null : p + over))
const done = r => ({ ...r, status: 'complete' })
test('stableford: a picked-up or empty hole gives no points and costs the lead', () => {
  const full = PARS.map(p => p + 1)
  const r = flight(full, [{ s: some(1, [4, 9, 13]), hcp: 18 }], { game: 'stableford', playing: 18 })
  r.partners[0].picked = [4, 9, 13]
  for (const x of [r, done(r)]) {
    assert.deepEqual(G.ranking(x).map(k => k.l.name), ['You', 'P0'])
    assert.equal(G.lines(x)[1].points, 30)
    assert.equal(G.lines(x)[1].thru, 18)
  }
  assert.equal(G.standing(done(r)), 'Winner: You · 36 pts')
  delete r.partners[0].picked
  assert.equal(G.standing(done(r)), 'Winner: You · 36 pts')
})
test('stroke play: no full card, no win', () => {
  const r = flight(PARS.map(p => p + 1), [{ s: some(0, [3]) }])
  assert.equal(G.ranking(done(r))[0].l.name, 'You')
  assert.equal(G.ranking(done(r))[1].nr, true)
  assert.equal(G.standing(done(r)), 'Winner: You · net +18')
  // All stopped after 12: nobody is short.
  const twelve = flight(PARS.map((p, i) => (i < 12 ? p : null)), [{ s: PARS.map((p, i) => (i < 12 ? p + 1 : null)) }])
  assert.equal(G.ranking(done(twelve)).some(x => x.nr), false)
})
test('skins and match: a pick-up loses the hole; a missing score is named; an empty hole of a finished round is lost', () => {
  const mk = game => flight([4, 4, 3, 5], [{ s: [4, 4, null, 5] }], { game })
  const s = G.skins(mk('skins'))
  assert.deepEqual(s.waiting, { hole: 3, names: ['P0'] })
  const up = mk('skins')
  up.partners[0].picked = [2]
  assert.deepEqual(G.skins(up).won, [3, 0])
  assert.equal(G.skins(up).waiting, undefined)
  assert.deepEqual(G.skins(done(mk('skins'))).won, [3, 0])
  const m = mk('match')
  assert.deepEqual(G.match(m).waiting, { hole: 3, names: ['P0'] })
  m.partners[0].picked = [2]
  assert.equal(G.match(m).up, 1)
  assert.equal(G.match(done(m)).over, true)
  // The hole being scored right now is not "missing".
  assert.equal(G.skins(flight([4, 4], [{ s: [4] }], { game: 'skins' })).waiting, undefined)
  // Both picked up: halved.
  const both = flight([4, null], [{ s: [4, null] }], { game: 'match' })
  both.holes[1].picked = true
  both.partners[0].picked = [1]
  assert.deepEqual([G.match(both).up, G.match(both).thru], [0, 2])
})
test('match and skins are level when a handicap is missing', () => {
  const b = PARS.map(p => p + 1)
  const r = flight(b, [{ s: b, hcp: 18 }], { game: 'match', playing: null })
  assert.equal(G.match(r).text, 'All square')
})
test('a picked-up hole counts for the handicap as net double bogey; an empty one leaves the round out, by name', () => {
  const tee = { name: 'White', rating: 72, slope: 113 }
  const base = Array.from({ length: 3 }, () => round(18, { extra: { tee } }))
  const idx = H.handicapFrom(base).index // 16
  assert.equal(idx, 16)
  const up = round(18, { extra: { tee } })
  up.holes[0] = { ...up.holes[0], strokes: null, putts: null, picked: true } // par 4, SI 7: gets 1
  const h = H.handicapFrom([...base, up])
  assert.equal(h.list.length, 4)
  assert.equal(h.list[3].adjusted, 17 * 0 + (90 - 5) + 7)
  assert.equal(h.list[3].picked, 1)
  const empty = structuredClone(up)
  delete empty.holes[0].picked
  const e = H.handicapFrom([...base, empty])
  assert.equal(e.list.length, 3)
  assert.deepEqual(e.skipped.map(x => x.holes), [[1]])
  assert.equal(S.playerStats([...base, up]).scoringAvg, 90, 'no total, so not in the average score')
  assert.equal(S.playerStats([...base, up]).rounds, 4)
})
test('putts are averaged over the holes that have them', () => {
  const part = round(18)
  part.holes.forEach((h, i) => i >= 5 && (h.putts = null))
  assert.equal(S.playerStats([round(18), round(18), part]).puttsPerRound, 36)
})
test('club advice: nearest club that gets there, no driver off the grass, none for a chip', () => {
  const bag = [['dr', 'driver', 215], ['w3', 'wood', 195], ['i6', 'iron', 149], ['i7', 'iron', 137.2], ['lw', 'wedge', 58]].map(([id, type, distance]) => ({ id, name: id, type, distance, inBag: true }))
  const pick = (m, tee) => C.suggestClub(bag, new Map(), m, tee)?.club.id
  assert.equal(pick(137.5, false), 'i7')
  assert.equal(pick(142, false), 'i6')
  assert.equal(pick(280, true), 'dr')
  assert.equal(pick(280, false), 'w3')
  assert.equal(pick(20, false), undefined)
})
test('a course with only its outline on the map can be played, and learns its holes', () => {
  const bare = { ...course, loops: [] }
  assert.deepEqual(R.planOptions(bare, 18).map(p => p.label), ['18 holes'])
  assert.deepEqual(R.planOptions(bare, 9).map(p => p.label), ['Front 9', 'Back 9'])
  const front = R.fillHoles(bare, R.planOptions(bare, 9)[0].parts)
  assert.deepEqual(front.loops.map(l => [l.name, l.holes.length, l.holes[0].par]), [['Main', 9, 0]])
  const all = R.fillHoles(front, R.planOptions(front, 18).find(p => p.label === 'Holes 1 to 18').parts)
  assert.deepEqual(all.loops[0].holes.map(h => h.ref), Array.from({ length: 18 }, (_, i) => i + 1))
  assert.equal(R.fillHoles(all, [{ loop: 'Main', from: 1, to: 18 }]), all, 'nothing to add')
  // Later somebody maps the holes: the map's pars come in, the player's own stay.
  all.loops[0].holes[0].par = 5
  const fresh = { ...course, loops: [{ name: 'Main', holes: hills }] }
  const m = Osm.mergeCourse(all, fresh).loops[0].holes
  assert.deepEqual([m.length, m[0].par, m[1].par, !!m[1].line], [18, 5, hills[1].par, true])
  assert.deepEqual(R.planOptions({ ...course, loops: [{ name: 'Main', holes: hills.slice(0, 4) }] }, 18)[0].label, 'Holes 1 to 18')
})
test('a nine can be played twice, or an 18 cut down to the nine that was played', () => {
  const nine = { ...course, loops: [{ name: 'Main', holes: hills }] }
  assert.deepEqual(R.planOptions(nine, 18).map(p => p.label), ['9 holes, played twice', 'Holes 1 to 18'])
  assert.ok(R.planOptions(course, 18).some(p => p.label === 'Hills + Lakes'))
  const r = flight(PARS.map((p, i) => (i < 9 ? null : p)), [{ s: PARS.map((p, i) => (i < 9 ? null : p + 1)), hcp: 21 }], { playing: 11 })
  r.partners[0].picked = [10]
  assert.equal(R.onlyNine(r), 9)
  const n = R.toNine(r, 9)
  assert.deepEqual([n.holes.length, n.holes[0].number, n.holesCount, n.playing, n.partners[0].hcp], [9, 1, 9, 6, 11])
  assert.deepEqual(n.partners[0].picked, [1])
  assert.equal(n.partners[0].strokes.length, 9)
  r.holes[2].strokes = 4
  assert.equal(R.onlyNine(r), null)
})
test('two courses mapped without names are told apart; a hole drawn twice is kept once', () => {
  const way = (ref, n, e) => ({ type: 'way', id: ref, tags: { golf: 'hole', ref: String(ref), par: e < 0.01 ? '4' : '5' }, geometry: [{ lat: 3 + n, lon: 101 + e }, { lat: 3 + n + 0.003, lon: 101 + e }] })
  const el = { type: 'way', id: 1, tags: { name: 'Two' }, bounds: { minlat: 2.9, minlon: 100.9, maxlat: 3.2, maxlon: 101.2 } }
  const a = Array.from({ length: 18 }, (_, i) => way(i + 1, i * 0.0035, 0))
  const b = Array.from({ length: 18 }, (_, i) => way(i + 1, i * 0.0035, 0.02))
  const two = Osm.buildCourse(el, a.flatMap((h, i) => (i % 2 ? [h, b[i]] : [b[i], h])))
  assert.deepEqual(two.loops.map(l => [l.name, l.holes.length, new Set(l.holes.map(h => h.par)).size]), [['Course A', 18, 1], ['Course B', 18, 1]])
  const again = Osm.buildCourse(el, [...a, ...a.map(h => ({ ...h, id: 99 }))])
  assert.deepEqual(again.loops.map(l => [l.name, l.holes.length]), [['Main', 18]])
})
test('the shared text says who won, and never hides a short card', () => {
  const r = done(flight([4, 4, 3, 5, 3], [{ s: [4, 5, 4, 5, 4] }], { game: 'match' }))
  assert.match(Sh.shareText(r, 'Ali'), /Match · Ali won 3 up/)
  const st = done(flight(PARS.map(p => p + 1), [{ s: some(0, [3]) }]))
  assert.match(Sh.shareText(st, 'Ali'), /Stroke · Winner: Ali/)
  assert.match(Sh.shareText(st, 'Ali'), /P0: 67 thru 17/)
})
