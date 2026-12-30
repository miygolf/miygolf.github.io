// The receipt of an NGShot Pro payment: its words, and the PDF that is written by hand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './bundle.mjs'
const { pictureToPdf, receiptNo, receiptText, receiptWords } = await load('src/lib/receipt.ts')
const x = { no: 7, amount: 49, payer: 'Aminah', email: 'a@example.com', made: '2026-12-30T04:00:00Z', stopped: null, days: 365 }

test('words on the paper', () => {
  assert.equal(receiptNo(12345), 'NG-12345')
  const w = receiptWords(x)
  assert.deepEqual([w.title, w.no, w.item, w.amount, w.from], ['Receipt', 'NG-0007', 'NGShot Pro, one year', 'RM 49.00', ['Aminah', 'a@example.com']])
  assert.match(receiptText(x), /Full refund within 7 days of paying\. Made by computer/)
  assert.match(receiptText(x), /MIY GOLF TRADING, SSM NS0327967-T/)
})
test('cancelled, and without a name', () => {
  const w = receiptWords({ ...x, payer: null, email: null, stopped: '2027-01-02T04:00:00Z' })
  assert.equal(w.title, 'Cancelled receipt')
  assert.match(w.foot, /2 January 2027.*no longer valid/)
  assert.deepEqual(w.from, [])
  assert.equal(w.refund, null)
})
test('PDF: every object is where the table says, the picture is unchanged', () => {
  const jpeg = Uint8Array.from({ length: 999 }, (_, i) => (i * 7) % 256)
  const b = Buffer.from(pictureToPdf(jpeg, 10, 20, 'NGShot receipt (NG-0007)'))
  const s = b.toString('latin1')
  const xref = Number(/startxref\n(\d+)/.exec(s)[1])
  assert.equal(s.slice(xref, xref + 4), 'xref')
  const rows = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]))
  assert.equal(rows.length, 6)
  rows.forEach((at, i) => assert.ok(s.startsWith(`${i + 1} 0 obj\n`, at)))
  const from = s.indexOf('stream\n', rows[3]) + 7
  assert.deepEqual(Uint8Array.from(b.subarray(from, from + 999)), jpeg)
  assert.ok(s.includes('/Title (NGShot receipt NG-0007)'))
})
