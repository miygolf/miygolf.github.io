import test from 'node:test'
import assert from 'node:assert/strict'
import { believable, locate, detectView, findSwings } from '../src/analysis/engine.ts'
import { buildReport } from '../src/analysis/index.ts'
import { framesOf, swing, TIMES } from '../src/figure/rig.ts'

const player = { level: 'intermediate', mobility: 'normal', miss: null }
export const run = (mods, view, club = 'iron', p = player, wander = 0.001) => {
  const f = framesOf(swing(mods), view, 0.5625, wander), a = locate(f, TIMES.impact)
  assert.ok(a, 'swing located')
  return { f, a, ...buildReport(f, a, view, club, p, true) }
}
const show = r => `${r.report.score} ${r.report.faults.map(f => f.id + ':' + f.sev).join(' ')}`

test('finds the key moments', () => {
  const { f, a } = run({}, 'face')
  assert.ok(Math.abs(f[a.top].t - TIMES.top) < 0.09, 'top ' + f[a.top].t)
  assert.ok(Math.abs(f[a.impact].t - TIMES.impact) < 0.03, 'impact ' + f[a.impact].t)
  assert.equal(findSwings(f.filter((_, i) => i % 3 === 0)).length, 1)
})
test('knows the camera angle', () => { for (const v of ['face', 'line']) assert.equal(detectView(framesOf(swing(), v, 0.5625)[3].p), v) })
test('a sound swing is not given faults', () => { for (const v of ['face', 'line']) { const r = run({}, v); console.log(v, show(r)); assert.deepEqual(r.report.faults, []); assert.ok(r.report.score >= 82) } })
for (const [mods, view, id] of [[{ sway: 1 }, 'face', 'sway'], [{ reverse: 1 }, 'face', 'reverse_pivot'], [{ hang: 1 }, 'face', 'hanging_back'], [{ slide: 1 }, 'face', 'lateral'], [{ wing: 1 }, 'face', 'chicken_wing'],
  [{ extend: 1 }, 'line', 'early_extension'], [{ stand: 1 }, 'line', 'posture'], [{ over: 1 }, 'line', 'over_top'], [{ headUp: 1 }, 'line', 'head'], [{ wobble: 1 }, 'line', 'balance'], [{ upright: 1 }, 'line', 'setup'], [{ quick: 1.35 }, 'face', 'sequence']])
  test(`sees ${id} from ${view}`, () => { const r = run(mods, view); console.log(id, show(r)); assert.ok(r.report.faults.slice(0, 2).some(f => f.id === id)); assert.ok(r.report.score < run({}, view).report.score) })
test('same swing, same score', () => assert.deepEqual(run({ sway: 1 }, 'face').report, run({ sway: 1 }, 'face').report))
test('beginners get more room than tournament players', () => {
  const n = l => run({ sway: 0.6 }, 'face', 'iron', { ...player, level: l }).report.measures.find(m => m.key === 'sway').score
  assert.ok(n('beginner') >= n('pro'))
})
test('no score without enough evidence', () => {
  const f = framesOf(swing(), 'face', 0.5625).map(q => ({ ...q, p: q.p.map((k, i) => i >= 23 ? [k[0], k[1], 0.1] : k) })), a = locate(f, TIMES.impact)
  if (a) { const r = buildReport(f, a, 'face', 'iron', player, true); assert.equal(r.report.score, null) }
})
test('hands that stall halfway down in a blurred picture do not move the top', () => {
  for (const v of ['face', 'line']) {
    const { f } = run({}, v), t0 = 1.68, hold = f.findIndex(q => q.t >= t0), bad = f.map((q, i) => i > hold && q.t < t0 + 0.045 ? { ...q, p: q.p.map((k, n) => n >= 13 && n <= 22 ? f[hold].p[n] : k) } : q), a = locate(bad, 1.84)
    assert.ok(Math.abs(f[a.top].t - 1.55) < 0.07, `${v}: top at ${f[a.top].t}`)
  }
})
test('a body that makes no sense is refused, and wild readings are never scored', () => {
  for (const v of ['face', 'line']) { const { f, a } = run({ hang: 1 }, v); assert.ok(believable(f, a, v)) }
  const { f, a } = run({}, 'face'), bad = f.map(q => ({ ...q, p: q.p.map((k, i) => i === 11 || i === 12 ? [q.p[0][0], k[1], k[2]] : k) }))
  assert.equal(believable(bad, a, 'face'), false)
  const wild = f.map((q, i) => i > a.address + 5 && i < a.impact ? { ...q, p: q.p.map((k, n) => n < 11 ? [k[0] - 0.6, k[1], k[2]] : k) } : q)
  assert.ok(buildReport(wild, a, 'face', 'iron', player, true).report.unread.includes('headBack'))
})
test('never claims launch monitor numbers', () => { const s = JSON.stringify(run({ over: 1 }, 'line').report); for (const w of ['clubPath', 'faceAngle', 'ballSpeed', 'attackAngle']) assert.ok(!s.includes(w)) })
