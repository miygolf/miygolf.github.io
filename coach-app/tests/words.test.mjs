import test from 'node:test'
import assert from 'node:assert/strict'
import { seen } from '../src/lib/words.ts'
import { packFrames, unpackFrames } from '../src/lib/pack.ts'
import { run } from './engine.test.mjs'

test('what was seen reads as plain words, and the guide never contradicts the sign', () => {
  const lines = new Set()
  for (const v of ['face', 'line']) for (const m of [{ sway: 1 }, { reverse: 1.2 }, { hang: 1 }, { slide: 1 }, { extend: 1 }, { stand: 1 }, { over: 1 }, { headUp: 1 }, { wobble: 1 }, { upright: 1 }, { quick: 1.35 }]) for (const f of run(m, v).report.measures.filter(x => x.side)) lines.add(seen(f))
  for (const l of lines) { assert.ok(!/-\d|undefined|NaN|999/.test(l), l); console.log(l) }
})
test('a swing survives being packed for upload', async () => {
  const { f } = run({}, 'face'), src = f.slice(0, 5).map((q, i) => ({ ...q, b: new Blob([new Uint8Array(50 + i).fill(i)], { type: 'image/jpeg' }) }))
  const { frames, ar } = await unpackFrames(await packFrames(src, 0.5625))
  assert.equal(ar, 0.5625); assert.deepEqual(frames.map(q => q.p), src.map(q => q.p)); assert.deepEqual(await Promise.all(frames.map(q => q.b.size)), [50, 51, 52, 53, 54])
  await assert.rejects(unpackFrames(new Blob(['nonsense file'])))
})
