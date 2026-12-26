// Shot by shot: one list per hole, scores that follow it, distances, and what the numbers say. Run: npm run test:player
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './bundle.mjs'

const [X, L, Sg, W, C, Osm, Geo] = await Promise.all(['shots', 'shotlab', 'sg', 'shotwords', 'clubs', 'osm', 'geo'].map(n => load(`src/lib/${n}.ts`)))

// A straight hole, 350 m due north, with a round green, a bunker and a fairway.
const O = { lat: 3.1, lng: 101.6 }
const M = 111195.08
const at = (north, east = 0) => ({ lat: O.lat + north / M, lng: O.lng + east / (M * Math.cos((O.lat * Math.PI) / 180)) })
const ring = (n, e, r, k = 16) => Array.from({ length: k }, (_, i) => at(n + r * Math.cos((i / k) * 2 * Math.PI), e + r * Math.sin((i / k) * 2 * Math.PI)))
const pos = (n, e = 0, o = {}) => ({ ...at(n, e), acc: 5, by: 'gps', ...o })
const CH = { ref: 1, par: 4, line: [at(0), at(350)], green: { polygon: ring(350, 0, 12) }, features: [{ kind: 'bunker', poly: ring(330, 25, 6) }, { kind: 'fairway', poly: [at(120, -15), at(120, 15), at(320, 15), at(320, -15)] }] }
const BARE = { ...CH, features: [] }
const hole = (o = {}) => ({ number: 1, par: 4, strokes: null, putts: null, fairway: null, gir: null, loop: 'Main', ref: 1, ...o })
const near = (a, b, d = 1, m) => assert.ok(Math.abs(a - b) <= d, `${m ?? ''} ${a} is not about ${b}`)

test('a spot on the map gives lie and distance; what the map cannot tell is flagged, a putt is never measured to the middle', () => {
  const tee = X.shotAt(pos(1), 0, hole(), CH)
  assert.equal(tee.lie, 'T')
  near(tee.dist, 349)
  assert.equal(tee.auto, true)
  assert.deepEqual([X.shotAt(pos(200), 1, hole(), CH).lie, X.shotAt(pos(200), 1, hole(), CH).guess], ['F', undefined])
  assert.equal(X.shotAt(pos(330, 25), 2, hole(), CH).lie, 'S')
  const wild = X.shotAt(pos(200, 40), 1, hole(), CH)
  assert.deepEqual([wild.lie, wild.guess], ['R', true], 'off a mapped fairway it is probably rough, but ask')
  assert.equal(X.shotAt(pos(200), 1, hole(), BARE).guess, true, 'no fairway on the map: ask')
  const putt = X.shotAt(pos(345), 2, hole(), CH)
  assert.deepEqual([putt.lie, putt.dist, putt.club], ['G', null, 'PT'])
  const known = X.shotAt(pos(345, 0, { by: 'map' }), 2, hole({ pin: at(352) }), CH)
  near(known.dist, 7, 0.2)
  assert.equal(X.shotAt(pos(200), 1, hole(), undefined).dist, null, 'no course map: no made-up distance')
})

test('GPS marks from an older version are read as shots, and moved over on the first change', () => {
  const old = hole({ shots: [{ id: 'a', lat: at(0).lat, lng: at(0).lng, accuracy: 6, club: 'D', at: '' }, { id: 'b', lat: at(210).lat, lng: at(210).lng, accuracy: 8, at: '' }] })
  const t = X.shotsOf(old, CH)
  assert.deepEqual(t.map(s => [s.lie, s.club, s.pos.acc]), [['T', 'D', 6], ['F', undefined, 8]])
  const both = X.shotsOf({ ...old, track: [{ lie: 'T', dist: 340 }, { lie: 'R', dist: 141, club: '7i' }] }, CH)
  assert.deepEqual(both.map(s => [s.lie, s.dist, s.club, !!s.pos]), [['T', 340, 'D', true], ['R', 141, '7i', true]], 'typed shots keep what was typed')
  const next = X.withShots(old, t, CH)
  assert.deepEqual([next.track.length, next.shots.length], [2, 0])
  assert.deepEqual(X.shotsOf(hole({ track: undefined, shots: undefined })), [])
  assert.equal(C.measuredShots([{ id: 'r', holes: [old], playedAt: '' }]).length, 1, 'club distances still count them')
})

test('the score follows the shots once the ball is in, and only then', () => {
  let h = hole({ track: [{ lie: 'T', dist: 350 }, { lie: 'F', dist: 140 }, { lie: 'G', dist: 6 }, { lie: 'G', dist: 1 }] })
  h = { ...h, ...X.holeOut(h, CH) }
  assert.deepEqual([h.strokes, h.putts, h.pen, h.fairway], [4, 2, 0, 'hit'])
  h = { ...h, ...X.withShots(h, [...h.track.slice(0, 3), { lie: 'G', dist: 2 }, { lie: 'G', dist: 0.5 }], CH) }
  assert.deepEqual([h.strokes, h.putts], [5, 3])
  h = { ...h, strokes: 6 } // the player says otherwise
  h = { ...h, ...X.withShots(h, h.track.slice(0, 4), CH) }
  assert.deepEqual([h.strokes, h.holed], [6, undefined], 'a score typed by hand is left alone')
  const typed = hole({ strokes: 4, putts: 2 })
  assert.equal(X.withShots(typed, [{ lie: 'T', dist: 350 }], CH).strokes, undefined)
  let gone = { ...hole(), ...X.holeOut(hole({ par: 3, track: [{ lie: 'T', dist: 150 }] }), CH) }
  gone = { ...gone, ...X.withShots(gone, [], CH) }
  assert.deepEqual([gone.strokes, gone.putts], [null, null], 'no shots left: no score left')
})

test('out of bounds: one penalty and the same spot again; a missed fairway knows its side', () => {
  const t = X.replayFrom([{ lie: 'T', dist: 350, club: 'D', pos: pos(0) }])
  assert.deepEqual(t.map(s => [s.lie, s.dist, s.pen, s.club]), [['T', 350, 1, 'D'], ['T', 350, undefined, 'D']])
  assert.equal(Sg.trackStrokes(t), 3)
  assert.equal(X.legOf(t, 0, hole(), CH), null, 'a lost ball has no length')
  const left = hole({ track: [{ lie: 'T', dist: 350, pos: pos(0) }, { lie: 'R', dist: 150, pos: pos(200, -30) }] })
  assert.equal(X.cardFrom(left, left.track, CH).fairway, 'left')
  assert.equal(X.cardFrom(hole({ fairway: 'right' }), [{ lie: 'T', dist: 350 }, { lie: 'R', dist: 150 }], CH).fairway, 'right', 'no places: the card keeps its word')
  assert.equal(X.cardFrom(hole({ par: 3, fairway: 'na' }), [{ lie: 'T', dist: 150 }, { lie: 'G', dist: 5 }], CH).fairway, 'na')
})

test('shots laid out from a score: right number, putts last, nothing invented', () => {
  const t = X.fromCard(hole({ strokes: 6, putts: 2, pen: 1, fairway: 'left' }), 350, CH)
  assert.deepEqual(t.map(s => s.lie), ['T', 'R', 'F', 'G', 'G'])
  assert.deepEqual(t.map(s => s.dist), [350, null, null, null, null])
  assert.equal(t[2].guess, true)
  assert.equal(Sg.trackStrokes(t) + 1, 6, 'the penalty is left for the player to place')
  assert.equal(X.fromCard(hole(), 350, CH), null)
  assert.equal(X.fromCard(hole({ strokes: 2, track: [{ lie: 'T', dist: 150 }, { lie: 'G', dist: 3 }] }), 150, CH), null)
  assert.equal(X.fromCard(hole({ strokes: 3, putts: 5 }), null, CH).length, 3, 'more putts than strokes cannot add shots')
  assert.equal(X.firstGap(t), 1)
})

test('moving the flag or a ball: measured distances follow, typed ones stay', () => {
  const h = hole({ track: [X.shotAt(pos(0), 0, hole(), CH), { lie: 'F', dist: 111, pos: pos(230) }, X.shotAt(pos(341, 0, { by: 'map' }), 2, hole(), CH), X.shotAt(pos(344), 3, hole(), CH)] })
  const p = X.movePin(h, at(345), CH)
  near(p.track[0].dist, 345)
  assert.equal(p.track[1].dist, 111)
  near(p.track[2].dist, 4, 0.2)
  assert.equal(p.track[3].dist, null, 'a phone is metres out: a putt marked by GPS is asked')
  const back = X.movePin({ ...h, ...p }, null, CH)
  near(back.track[0].dist, 350)
  assert.equal(back.track[2].dist, null)
  const moved = X.moveShot(h.track, 1, pos(200, 0, { by: 'map' }), h, CH)
  near(moved[1].dist, 150)
  assert.equal(moved[1].auto, true)
  assert.equal(X.movePin(hole(), at(345), CH).track, undefined)
})

test('length and direction of a shot, also round a bend', () => {
  const t = [{ lie: 'T', dist: 350, pos: pos(0) }, { lie: 'F', dist: 150, pos: pos(200, 20) }, { lie: 'G', dist: 5, pos: pos(355, 0) }]
  const a = X.legOf(t, 0, hole(), CH)
  near(a.length, 201)
  near(a.side, 20, 0.5)
  assert.equal(a.deep, null)
  const b = X.legOf(t, 1, hole(), CH)
  near(b.deep, 5, 1)
  assert.ok(a.reliable)
  assert.equal(X.legOf([{ ...t[0], pos: pos(0, 0, { acc: 45 }) }, t[1]], 0, hole(), CH).reliable, false)
  assert.equal(X.legOf([{ ...t[0], pen: 1 }, t[1]], 0, hole(), CH).side, null, 'after a drop the ball did not finish there')
  assert.equal(X.legOf([t[0]], 0, hole(), CH), null)
  const dog = { ...CH, line: [at(0), at(200), at(200, 150)], green: { polygon: ring(200, 150, 12) } }
  near(X.legOf([{ lie: 'T', dist: 250, pos: pos(0) }, { lie: 'F', dist: 150, pos: pos(195, 0) }], 0, hole(), dog).side, 0, 6, 'down the first part of a dogleg is straight')
  for (const len of [0.5, 1, 90, 200, 349, 350, 900]) assert.ok(Number.isFinite(X.aimPoint(at(0), len, at(350), CH.line).lat))
})

test('strokes gained: adds up, explains itself, and waits for every distance', () => {
  const h = hole({ strokes: 4, track: [{ lie: 'T', dist: 350 }, { lie: 'F', dist: 140 }, { lie: 'G', dist: 6 }, { lie: 'G', dist: 1 }] })
  for (const bench of ['hcp', 'tour']) {
    const sg = Sg.holeSg(h, bench)
    near(sg.perShot.reduce((n, s) => n + s.sg, 0), sg.split.total, 1e-9)
    h.track.forEach((_, i) => {
      const w = Sg.sgWhy(h, i, bench)
      near(w.before - w.after - 1 - w.pen + w.allowance, sg.perShot[i].sg, 1e-9)
      assert.ok(!/NaN|undefined/.test(W.whyText(w)))
    })
  }
  assert.equal(Sg.holeSg({ ...h, track: h.track.map((s, i) => (i === 1 ? { ...s, dist: null } : s)) }), null)
  assert.equal(Sg.holeSg({ ...h, strokes: 5 }), null)
  const rows = X.readHole(h, CH)
  assert.deepEqual(rows.map(r => [r.left, r.holed]), [[140, false], [6, false], [1, false], [0, true]])
  assert.ok(X.readHole({ ...h, strokes: null }, CH).every(r => r.sg == null && !r.holed))
})

const lots = n => Array.from({ length: n }, (_, k) => ({ id: `r${k}`, courseName: 'T', courseId: 'c', playedAt: `2026-01-${String(k + 1).padStart(2, '0')}T00:00:00Z`, holes: [
  { ...hole({ strokes: 5, putts: 3 }), track: [{ lie: 'T', dist: 350, club: 'D', pos: pos(0) }, { lie: 'F', dist: 128, club: '7i', pos: pos(222, 10) }, { lie: 'G', dist: 9.1, pos: pos(341, 0) }, { lie: 'G', dist: 1.8 }, { lie: 'G', dist: 0.6 }] },
] }))

test('the lab counts each shot once, in the right band', () => {
  const lab = L.collect(lots(6), 'hcp', [{ id: 'c', loops: [{ name: 'Main', holes: [CH] }] }])
  assert.deepEqual([lab.shots.length, lab.holes, lab.rounds], [30, 6, 6])
  for (const u of ['yards', 'metres']) {
    assert.equal(L.approachBands(lab.shots, u).reduce((n, b) => n + b.count, 0), 6)
    assert.equal(L.puttBands(lab.shots, u).reduce((n, b) => n + b.count, 0), 18)
  }
  const p = L.puttBands(lab.shots, 'yards')
  assert.deepEqual(p.filter(b => b.count).map(b => [b.label, b.made, b.of]), [['Up to 3 ft', 6, 6], ['3–6 ft', 0, 6], ['20–30 ft', 0, 6]])
  const d = L.clubRows(lab.shots).find(c => c.club === 'D')
  assert.equal(d.spread.length, 6)
  near(d.bias, 10, 0.5)
  near(d.wide, 0, 0.01)
  assert.deepEqual([L.teeGame(lab.shots).fairways, L.teeGame(lab.shots).right], [6, 6])
  const f = L.focusList(lab, 'yards')
  assert.ok(f.every((x, i) => !i || x.per18 >= f[i - 1].per18), 'worst first')
  assert.ok(f.every(x => x.count >= L.FOCUS_MIN && !/NaN|undefined|null/.test(x.facts + x.idea + x.title)))
  const e = L.extremes(lab.shots, 3)
  assert.ok(e.worst.length <= 3 && e.worst.every(s => s.sg < 0) && e.best.every(s => s.sg > 0))
})

test('too few shots, unfinished holes and empty rounds never break or mislead the lab', () => {
  assert.deepEqual(L.collect([], 'hcp').shots, [])
  assert.deepEqual(L.focusList(L.collect(lots(1), 'hcp'), 'yards').map(f => f.count).filter(n => n < 5), [])
  const open = L.collect([{ id: 'x', courseName: '', courseId: null, playedAt: '', holes: [hole({ track: [{ lie: 'T', dist: 350, club: 'D' }, { lie: 'F', dist: 120, guess: true }, { lie: 'F', dist: null }] }), hole()] }], 'hcp')
  assert.deepEqual([open.holes, open.shots.length], [0, 1])
  assert.equal(open.shots[0].sg, null)
  assert.deepEqual(L.focusList(open, 'yards'), [])
  assert.equal(L.median([]), null)
  assert.equal(L.median([3, 1, 2, 10]), 2.5)
})

test('a real course: every shot placed on it reads without a wrong number', () => {
  const fx = JSON.parse(readFileSync(new URL('../fixtures/kgpa.json', import.meta.url)))
  const course = Osm.buildCourse(fx.course, fx.features)
  let seen = 0
  for (const loop of course.loops) for (const ch of loop.holes) {
    const h = hole({ loop: loop.name, ref: ch.ref, par: ch.par || 4 })
    const c = Geo.greenCenter(ch.green)
    ch.line?.forEach((p, i) => {
      const s = X.shotAt({ ...p, acc: 5, by: 'map' }, i, h, ch)
      assert.ok(s.dist == null || (Number.isFinite(s.dist) && s.dist < 700), `${loop.name} ${ch.ref}`)
      if (!c) assert.equal(s.dist, null)
      if (s.dist != null) seen++
    })
  }
  assert.ok(seen > 18, `only ${seen} distances were checked`)
})
test('hole asked for, or the first with shots', () => {
  const hs = [hole(), hole({ track: [{ lie: 'T', dist: 1 }] })]
  assert.deepEqual([X.loggedHole(hs, 0), X.loggedHole(hs, 1), X.loggedHole(hs, 9), X.loggedHole([hole()], 3)], [1, 1, 1, 0])
})
