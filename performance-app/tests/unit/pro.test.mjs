// What a kept Pro answer opens: own year, free student, coach's tools, offline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './bundle.mjs'
const { readPro } = await load('src/lib/pro.ts')
const now = Date.parse('2027-01-10T00:00:00Z'), day = 86400_000
const kept = (status, days = 0) => ({ uid: 'me', at: new Date(now - days * day).toISOString(), status })
const at = d => new Date(now + d * day).toISOString()
const is = (k, open, canCoach, uid = 'me') => { const r = readPro(k, uid, now); assert.deepEqual([r.open, r.canCoach], [open, canCoach]) }

test('nobody signed in, or an answer about someone else', () => { is(null, false, false); is(kept({ owner: true }), false, false, null); is(kept({ owner: true }), false, false, 'other') })
test('not switched on: everything is open', () => is(kept({ off: true }), true, true))
test('owner and a running year open everything', () => { is(kept({ owner: true }), true, true); is(kept({ until: at(1), kind: 'paid' }), true, true); is(kept({ until: at(1), kind: 'gift' }, 300), true, true) })
test('a year that is over closes, also without signal', () => is(kept({ until: at(-1), kind: 'paid' }, 90), false, false))
test('a student is free but has no coach tools', () => is(kept({ student: true }), true, false))
test('a student not heard of for over 30 days is closed', () => { is(kept({ student: true }, 29), true, false); is(kept({ student: true }, 31), false, false) })
