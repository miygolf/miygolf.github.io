// Two devices, one record: what each one changed is kept. Run: npm run test:player
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './bundle.mjs'

const [M, S, R, C] = await Promise.all(['merge', 'same', 'rounds', 'clubs'].map(n => load(`src/lib/${n}.ts`)))

const T0 = '2026-12-01T08:00:00.000Z', T1 = '2026-12-01T09:00:00.000Z', T2 = '2026-12-01T10:00:00.000Z'
const hole = (n, o = {}) => ({ number: n, par: 4, strokes: null, putts: null, fairway: null, gir: null, ...o })
const round = (n = 18, o = {}) => ({ id: 'r', courseName: 'Test', courseId: null, holesCount: n, playedAt: T0, status: 'in_progress', holes: Array.from({ length: n }, (_, i) => hole(i + 1)), updatedAt: T0, ...o })
const play = (r, at, o) => ({ ...r, updatedAt: at, holes: r.holes.map((h, i) => (o[i + 1] ? { ...h, at, ...(typeof o[i + 1] === 'number' ? { strokes: o[i + 1] } : o[i + 1]) } : h)) })
const card = r => r.holes.map(h => h.strokes ?? (h.picked ? 'P' : '.')).join('')
/** The answer must not depend on which device does the work. */
const both = (b, x, y) => {
  const [p, q] = [M.mergeRound(b, x, y), M.mergeRound(b, y, x)]
  assert.ok(S.sameRecord(p, q), 'the same from either side')
  return p
}
const shot = (lie, dist, o = {}) => ({ lie, dist, ...o })

test('the same content, whatever the order of the fields', () => {
  assert.ok(S.same({ a: 1, b: [1, { c: null }] }, { b: [1, {}], a: 1 }))
  assert.ok(!S.same([1, 2], [2, 1]))
  assert.ok(!S.same({ a: 0 }, {}))
  assert.ok(!S.same([], {}))
  assert.ok(S.sameRecord({ a: 1, updatedAt: T0 }, { a: 1, updatedAt: T1, deleted: false, rev: { x: 1 } }))
  assert.ok(!S.sameRecord({ a: 1 }, { a: 1, deleted: true }))
  assert.ok(!S.sameRecord(undefined, undefined))
})

test('different holes on two devices: all of them count, however late one is sent', () => {
  const b = play(round(), T0, { 1: 4 })
  const m = both(b, play(b, T1, { 3: 5, 7: 3 }), play(b, T2, { 5: 6 }))
  assert.equal(card(m), '4.5.6.3...........')
  assert.equal(m.clash, undefined)
})

test('one side changed or cleared a score, the other did not touch it', () => {
  const b = play(round(9), T0, { 1: 4, 2: 5 })
  assert.equal(card(both(b, play(b, T1, { 1: 6 }), play(b, T2, { 9: 3 }))), '65......3')
  assert.equal(card(both(b, play(b, T1, { 1: { strokes: null } }), play(b, T2, { 9: 3 }))), '.5......3', 'a cleared score stays cleared')
  assert.equal(card(both(b, play(b, T2, { 1: { strokes: null } }), play(b, T1, { 1: 6 }))), '65.......', 'cleared here, corrected there: the score stays')
})

test('different details of the same hole go together without a question', () => {
  const b = round(9)
  const m = both(b, play(b, T1, { 4: 5 }), play(b, T2, { 4: { putts: 2, fairway: 'left' } }))
  assert.deepEqual([m.holes[3].strokes, m.holes[3].putts, m.holes[3].fairway, m.clash], [5, 2, 'left', undefined])
  const track = [shot('T', 350), shot('F', 120), shot('G', 4), shot('G', 1)]
  const s = both(b, play(b, T1, { 4: 4 }), play(b, T2, { 4: { strokes: 4, putts: 2, holed: true, track } }))
  assert.deepEqual([s.holes[3].strokes, s.holes[3].track.length, s.holes[3].holed, s.clash], [4, 4, true, undefined])
  const up = both(b, play(b, T1, { 4: { picked: true } }), play(b, T2, { 4: { putts: 3 } }))
  assert.deepEqual([up.holes[3].picked, up.holes[3].putts], [true, null], 'picked up: no putts')
  const low = both(b, play(b, T1, { 4: 1 }), play(b, T2, { 4: { putts: 3 } }))
  assert.equal(low.holes[3].putts, 1, 'never more putts than strokes')
})

test('two different scores on one hole: the later one shows, the other is kept until the player chooses', () => {
  const b = round(9)
  const track = [shot('T', 350), shot('F', 120), shot('G', 4), shot('G', 1)]
  const a = play(play(b, T1, { 7: { strokes: 4, putts: 2, holed: true, track } }), T2, { 9: 5 })
  const c = play(b, '2026-12-01T09:30:00.000Z', { 7: { strokes: 5, putts: 2 } })
  const m = both(b, a, c)
  assert.equal(card(m), '......5.5', 'the hole itself was changed later on the second device, not the round')
  assert.deepEqual(m.clash.map(x => [x.hole, x.who, x.card.strokes, x.card.track.length]), [[6, undefined, 4, 4]])
  assert.equal(M.openClashes(m).length, 1)
  assert.equal(m.holes[6].holed, undefined, 'a typed 5 does not follow four shots')

  const keep = M.settle(m, m.clash[0], false)
  assert.deepEqual([card(keep), keep.clash, 'clash' in keep], ['......5.5', undefined, false])
  const other = M.settle(m, m.clash[0], true)
  assert.deepEqual([card(other), other.holes[6].holed, other.holes[6].track.length, other.holes[6].putts, 'clash' in other], ['......4.5', true, 4, 2, false])
  // The answer travels: the other device still has the question open and changed something else.
  const later = both(m, { ...other, updatedAt: T2 }, play(m, T1, { 1: 3 }))
  assert.deepEqual([card(later), later.clash], ['3.....4.5', undefined])
  // Changed by hand to what the other device had: nothing left to ask.
  assert.equal(M.openClashes({ ...m, holes: m.holes.map((h, i) => (i === 6 ? other.holes[6] : h)) }).length, 0)
})

test('partners: each score by itself, and players added or removed', () => {
  const p = (id, s = {}, o = {}) => ({ id, name: id, hcp: 10, strokes: Array.from({ length: 9 }, (_, i) => s[i + 1] ?? null), ...o })
  const b = round(9, { partners: [p('ali', { 1: 4 }), p('ben')] })
  const m = both(b, { ...b, updatedAt: T1, partners: [p('ali', { 1: 4, 2: 5 }), p('ben', {}, { picked: [3] })] }, { ...b, updatedAt: T2, partners: [p('ali', { 1: 4, 3: 6 }, { hcp: 12 }), p('ben'), p('cat', { 1: 7 })] })
  assert.deepEqual(m.partners.map(x => [x.id, x.hcp, x.strokes.map(s => s ?? '.').join(''), x.picked]), [['ali', 12, '456......', undefined], ['ben', 10, '.........', [3]], ['cat', 10, '7........', undefined]].sort())
  const gone = both(b, { ...b, updatedAt: T1, partners: [p('ali', { 1: 4 })] }, { ...b, updatedAt: T2, partners: [p('ali', { 1: 5 }), p('ben')] })
  assert.deepEqual(gone.partners.map(x => [x.id, x.strokes[0]]), [['ali', 5]], 'removed on one, untouched on the other')
  const kept = both(b, { ...b, updatedAt: T1, partners: [p('ali', { 1: 4 })] }, { ...b, updatedAt: T2, partners: [p('ali', { 1: 4 }), p('ben', { 1: 9 })] })
  assert.equal(kept.partners.length, 2, 'a score was entered for him meanwhile')
  const split = both(b, { ...b, updatedAt: T1, partners: [p('ali', { 1: 4, 5: 5 }), p('ben')] }, { ...b, updatedAt: T2, partners: [p('ali', { 1: 4, 5: 6 }), p('ben')] })
  assert.deepEqual([split.partners[0].strokes[4], split.clash], [6, [{ hole: 4, who: 'ali', card: { strokes: 5 } }]])
  assert.equal(M.settle(split, split.clash[0], true).partners[0].strokes[4], 5)
})

test('round details and notes', () => {
  const b = round(9, { notes: 'Windy' })
  const m = both(b, { ...b, updatedAt: T1, courseName: 'KGPA', status: 'complete', notes: 'Windy. Good putting' }, { ...b, updatedAt: T2, playing: 14, notes: 'Windy, work on chips' })
  assert.deepEqual([m.courseName, m.status, m.playing], ['KGPA', 'complete', 14])
  assert.ok(m.notes.includes('Good putting') && m.notes.includes('work on chips'), 'both notes are kept')
  assert.equal(both(b, { ...b, updatedAt: T1, notes: 'Windy, cold' }, { ...b, updatedAt: T2, notes: 'Windy, cold, wet' }).notes, 'Windy, cold, wet')
  const { notes: _, ...bare } = b
  assert.equal(both(b, { ...bare, updatedAt: T1 }, { ...b, updatedAt: T2, playing: 3 }).notes, undefined, 'deleted notes stay deleted')
})

test('a round deleted on one device stays when it was played on with the other', () => {
  const b = play(round(9), T0, { 1: 4 })
  assert.equal(!!both(b, { ...b, deleted: true, updatedAt: T2 }, play(b, T1, { 2: 5 })).deleted, false)
  assert.equal(both(b, { ...b, deleted: true, updatedAt: T1 }, { ...b, updatedAt: T2, holes: b.holes.map(h => ({ ...h, si: h.number })) }).deleted, true, 'nothing was entered there')
  assert.equal(both(b, { ...b, deleted: true, updatedAt: T1 }, b).deleted, true)
})

test('finished as nine holes on one device', () => {
  const b = play(round(18, { playing: 18, partners: [{ id: 'ali', name: 'Ali', hcp: 20, strokes: Array(18).fill(null) }] }), T0, { 1: 4, 2: 5 })
  const done = { ...R.toNine(play(b, T1, { 3: 3 }), 0), status: 'complete' }
  const m = both(b, done, play(b, T2, { 4: 6 }))
  assert.deepEqual([m.holesCount, m.holes.length, card(m), m.status, m.playing, m.partners[0].hcp, m.partners[0].strokes.length], [9, 9, '4536.....', 'complete', 9, 10, 9])
  const on = both(b, done, play(b, T2, { 10: 7 }))
  assert.deepEqual([on.holesCount, card(on), on.status, on.playing, on.partners[0].hcp, on.holes.map(h => h.number).join()], [18, '453......7........', 'in_progress', 18, 20, Array.from({ length: 18 }, (_, i) => i + 1).join()], 'a score on the back nine: it is an 18-hole round after all')
  const c = play(round(18), T0, { 10: 4, 11: 5 })
  const back = both(c, { ...R.toNine(play(c, T1, { 12: 3 }), 9), status: 'complete' }, play(c, T2, { 13: 6 }))
  assert.deepEqual([back.holesCount, card(back)], [9, '4536.....'], 'the back nine')
  const q = both(c, { ...R.toNine(play(c, T1, { 12: 3 }), 9), status: 'complete' }, play(c, T2, { 1: 8 }))
  assert.equal(card(q), '8........453......')
})

test('without a version in common (data from before 1.4) nothing entered is dropped and nothing is asked', () => {
  const m = both(undefined, play(round(9), T1, { 3: 5, 4: 4 }), play(round(9), T2, { 5: 4, 4: 6 }))
  assert.deepEqual([card(m), m.clash], ['..564....', undefined])
  const g = both(undefined, { ...round(9), holes: round(9).holes.map(h => ({ ...h, guess: true })) }, { ...round(9), updatedAt: T0, holes: round(9).holes.map(h => ({ ...h, par: 5 })) })
  assert.deepEqual([g.holes[0].par, g.holes[0].guess], [5, undefined], 'a checked par beats a stock one')
})

test('a hole changed by an older version of the app, which does not note when', () => {
  const b = play(round(9), T0, { 3: 4 })
  const old = { ...b, updatedAt: T2, holes: b.holes.map((h, i) => (i === 2 ? { ...h, strokes: 5 } : h)) }
  assert.equal(card(both(undefined, play(b, T1, { 5: 4 }), old)), '..5.4....')
})

test('courses: greens, pars and tees from both devices', () => {
  const g = n => ({ lat: n, lng: n })
  const b = { id: 'c', name: 'Club', source: 'osm', loops: [{ name: 'Main', holes: [{ ref: 1, par: 0 }, { ref: 2, par: 4, green: { polygon: [g(1)] } }] }], updatedAt: T0 }
  const set = (c, at, ref, o) => ({ ...c, updatedAt: at, loops: c.loops.map(l => ({ ...l, holes: l.holes.map(h => (h.ref === ref ? { ...h, ...o } : h)) })) })
  const x = { ...set(b, T1, 1, { par: 5, green: { middle: g(5) } }), tees: [{ id: 'w', name: 'White', rating: 70, slope: 120 }] }
  const y = { ...set(set(b, T2, 2, { green: { polygon: [g(1)], front: g(2) } }), T2, 1, { handicap: 7 }), tees: [{ id: 'b', name: 'Blue', rating: 72, slope: 130 }] }
  for (const m of [M.mergeCourse(b, x, y), M.mergeCourse(b, y, x)]) {
    assert.deepEqual(m.loops[0].holes, [{ ref: 1, par: 5, green: { middle: g(5) }, handicap: 7 }, { ref: 2, par: 4, green: { polygon: [g(1)], front: g(2) } }].map(h => Object.fromEntries(Object.entries(m.loops[0].holes.find(z => z.ref === h.ref)).map(([k]) => [k, h[k]]))))
    assert.deepEqual(m.tees.map(t => t.id).sort(), ['b', 'w'])
  }
  const more = { ...b, updatedAt: T1, loops: [{ name: 'Main', holes: [...b.loops[0].holes, { ref: 3, par: 3 }] }] }
  assert.deepEqual(M.mergeCourse(b, more, y).loops[0].holes.map(h => h.ref), [1, 2, 3])
  assert.equal(M.mergeCourse(b, { ...b, deleted: true, updatedAt: T2 }, { ...b, detail: 2, updatedAt: T1 }).deleted, true)
  assert.equal(!!M.mergeCourse(b, { ...b, deleted: true, updatedAt: T2 }, x).deleted, false)
})

test('profile: a new phone with only the units changed keeps the name, handicap and bag of the account', () => {
  const blank = { id: 'me', fullName: '', handicap: null, homeClub: '', units: 'yards', role: 'player', updatedAt: new Date(0).toISOString() }
  const cloud = { ...blank, fullName: 'Alice', handicap: 12.4, homeClub: 'KGPA', role: 'coach', bag: [{ id: 'D', name: 'Driver', type: 'driver', inBag: true, distance: 200 }], updatedAt: T1 }
  const m = M.mergeProfile(blank, { ...blank, units: 'metres', updatedAt: T2 }, cloud)
  assert.deepEqual([m.fullName, m.handicap, m.homeClub, m.units, m.role, m.bag.length], ['Alice', 12.4, 'KGPA', 'metres', 'coach', 1])
  const set = (p, id, distance) => ({ ...p, bag: C.bagOf(p.bag).map(c => (c.id === id ? { ...c, distance } : c)) })
  const two = M.mergeProfile(cloud, { ...set(cloud, 'D', 210), updatedAt: T1 }, { ...set(cloud, '7i', 140), updatedAt: T2 })
  assert.deepEqual(['D', '7i'].map(id => two.bag.find(c => c.id === id).distance), [210, 140], 'club by club')
})
