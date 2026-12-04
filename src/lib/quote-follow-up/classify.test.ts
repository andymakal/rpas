import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyQuoteContact,
  compareQuotesForWork,
  ownershipOf,
  QUOTE_NOTE_PREFIX,
} from './classify'

test('a call note that says we spoke reads as spoke', () => {
  const r = classifyQuoteContact([{ touch_type: 'call', notes: 'Spoke with William and provided quotes' }])
  assert.equal(r.kind, 'spoke')
})

test('a voicemail logged as a call is an attempt, not a conversation', () => {
  const r = classifyQuoteContact([
    { touch_type: 'call', notes: 'lvm to see if still needing help' },
    { touch_type: 'call', notes: 'follow up vm' },
  ])
  assert.equal(r.kind, 'attempted')
})

test('"left vm" wins over spoke wording in the same note', () => {
  const r = classifyQuoteContact([{ touch_type: 'call', notes: 'Called, left vm. Spoke to wife last week.' }])
  assert.equal(r.kind, 'attempted')
})

test('only emails and texts reads as email_text', () => {
  const r = classifyQuoteContact([
    { touch_type: 'email', notes: 'Emailed term quotes' },
    { touch_type: 'text', notes: null },
  ])
  assert.equal(r.kind, 'email_text')
})

test('no touches reads as none', () => {
  assert.equal(classifyQuoteContact([]).kind, 'none')
})

test('a quote that followed a set appointment reads as spoke even with no call note', () => {
  const r = classifyQuoteContact([{ touch_type: 'email', notes: 'sent quote' }], 'appointment_set')
  assert.equal(r.kind, 'spoke')
})

test('a workflow-recorded reached call is certain', () => {
  const r = classifyQuoteContact([
    { touch_type: 'call', notes: `${QUOTE_NOTE_PREFIX.reached}: still deciding` },
  ])
  assert.equal(r.kind, 'spoke')
  assert.match(r.basis, /Recorded/)
})

test('a workflow-recorded not-reached call is an attempt', () => {
  const r = classifyQuoteContact([
    { touch_type: 'call', notes: `${QUOTE_NOTE_PREFIX.notReached}: no answer` },
  ])
  assert.equal(r.kind, 'attempted')
})

test('ownershipOf distinguishes mine, unowned, and someone else', () => {
  assert.equal(ownershipOf(null, 'p1'), 'unowned')
  assert.equal(ownershipOf('p1', 'p1'), 'mine')
  assert.equal(ownershipOf('p2', 'p1'), 'other')
})

test('compareQuotesForWork: earliest follow-up first, undated last, then oldest quote', () => {
  const rows = [
    { id: 'undated-new', follow_up_date: null, quoted_at: '2026-10-01' },
    { id: 'late', follow_up_date: '2026-09-10', quoted_at: '2026-08-01' },
    { id: 'early', follow_up_date: '2026-08-10', quoted_at: '2026-08-05' },
    { id: 'undated-old', follow_up_date: null, quoted_at: '2026-06-01' },
  ]
  rows.sort(compareQuotesForWork)
  assert.deepEqual(rows.map((r) => r.id), ['early', 'late', 'undated-old', 'undated-new'])
})
