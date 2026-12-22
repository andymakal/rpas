import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ageOn,
  blankDraft,
  changeText,
  healthDraftIsEmpty,
  healthText,
  parseDraft,
  splitHeight,
  suggestKind,
  tobaccoChange,
  validatePayload,
  type DiscoveryDraft,
} from './rules'

const TODAY = '2026-12-21'

function draft(over: Partial<DiscoveryDraft> = {}): DiscoveryDraft {
  return { ...blankDraft('general_life', TODAY), reasons: ['income_replacement'], ...over }
}

test('a draft with a reason and nothing else is valid and carries no health answer', () => {
  const r = parseDraft(draft(), TODAY)
  assert.equal(r.ok, true)
  if (r.ok) {
    assert.equal(r.payload.health, null)
    assert.equal(r.payload.mortgage, null)
    assert.equal(r.payload.review_1035, null)
  }
})

test('no reason and no words is refused with a plain message', () => {
  const r = parseDraft(draft({ reasons: [] }), TODAY)
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.errors[0].message, /at least one reason/)
})

test('the customer\'s own words are enough when no reason box fits', () => {
  const r = parseDraft(draft({ reasons: [], in_own_words: 'My brother told me to look into it' }), TODAY)
  assert.equal(r.ok, true)
})

test('height feet and inches become total inches; weight parses', () => {
  const d = draft()
  d.health = { ...d.health, height_ft: '6', height_in: '1', weight_lb: '203', tobacco_status: 'never' }
  const r = parseDraft(d, TODAY)
  assert.equal(r.ok, true)
  if (r.ok) {
    assert.equal(r.payload.health?.height_in, 73)
    assert.equal(r.payload.health?.weight_lb, 203)
  }
})

test('a non-smoker cannot have a last-used date', () => {
  const d = draft()
  d.health = { ...d.health, tobacco_status: 'never', tobacco_last_used: '2020-01-01' }
  const r = parseDraft(d, TODAY)
  assert.equal(r.ok, false)
})

test('last used after the date it was true is refused', () => {
  const d = draft()
  d.health = { ...d.health, observed_on: '2026-01-01', tobacco_status: 'former', tobacco_last_used: '2026-06-01' }
  assert.equal(parseDraft(d, TODAY).ok, false)
})

test('a health date in the future is refused', () => {
  const d = draft()
  d.health = { ...d.health, observed_on: '2027-01-01', weight_lb: '190' }
  assert.equal(parseDraft(d, TODAY).ok, false)
})

test('absurd height and weight are refused', () => {
  const d = draft()
  d.health = { ...d.health, height_ft: '12', weight_lb: '5000' }
  const r = parseDraft(d, TODAY)
  assert.equal(r.ok, false)
  if (!r.ok) assert.ok(r.errors.length >= 2)
})

test('text that is not a number is named, not swallowed', () => {
  const r = parseDraft(draft({ coverage_amount_requested: 'a lot' }), TODAY)
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.errors[0].field, 'coverage_amount_requested')
})

test('dollar signs and commas are accepted in amounts', () => {
  const r = parseDraft(draft({ coverage_amount_requested: '$250,000' }), TODAY)
  assert.equal(r.ok, true)
  if (r.ok) assert.equal(r.payload.coverage_amount_requested, 250000)
})

test('mortgage details are only built when the mortgage reason is picked', () => {
  const d = draft({ reasons: ['income_replacement'] })
  d.mortgage.mortgage_balance = '200000'
  const r = parseDraft(d, TODAY)
  assert.equal(r.ok, true)
  if (r.ok) assert.equal(r.payload.mortgage, null)

  const d2 = draft({ reasons: ['mortgage_protection'] })
  d2.mortgage.mortgage_balance = '200000'
  d2.mortgage.years_remaining = '22'
  const r2 = parseDraft(d2, TODAY)
  assert.equal(r2.ok, true)
  if (r2.ok) assert.equal(r2.payload.mortgage?.years_remaining, 22)
})

test('the server-side check refuses mortgage details without the reason', () => {
  const p = parseDraft(draft({ reasons: ['mortgage_protection'] }), TODAY)
  assert.equal(p.ok, true)
  if (p.ok) {
    const bad = { ...p.payload, reasons: ['income_replacement'], mortgage: { mortgage_balance: 1, years_remaining: null, closing_date: null, lender_required: null } }
    assert.ok(validatePayload(bad, TODAY).some((e) => e.field === 'mortgage'))
  }
})

test('policy review details only belong to a policy review', () => {
  const p = parseDraft(draft(), TODAY)
  assert.equal(p.ok, true)
  if (p.ok) {
    const bad = { ...p.payload, review_1035: { policy_id: null, why_reviewing: null, has_policy_loans: null, health_since_issue: null, tobacco_changed_since_issue: null } }
    assert.ok(validatePayload(bad, TODAY).some((e) => e.field === 'review_1035'))
  }
})

test('an empty health section is treated as no answer', () => {
  assert.equal(healthDraftIsEmpty(blankDraft('general_life', TODAY).health), true)
})

test('splitHeight reverses total inches', () => {
  assert.deepEqual(splitHeight(73), { ft: '6', in: '1' })
  assert.deepEqual(splitHeight(null), { ft: '', in: '' })
})

test('tobacco change compares the two newest answers, ignoring rows without one', () => {
  const c = tobaccoChange([
    { tobacco_status: 'never', observed_on: '2026-12-01', recorded_at: '2026-12-01T10:00:00Z' },
    { tobacco_status: null, observed_on: '2026-12-20', recorded_at: '2026-12-20T10:00:00Z' },
    { tobacco_status: 'current', observed_on: '2026-12-10', recorded_at: '2026-12-10T10:00:00Z' },
  ])
  assert.deepEqual(c, { state: 'changed', from: 'never', to: 'current' })
  assert.match(changeText(c), /Changed from non-smoker to smoker/)
})

test('one answer is not enough to say it changed', () => {
  assert.equal(tobaccoChange([{ tobacco_status: 'never', observed_on: '2026-12-01', recorded_at: 'x' }]).state, 'unknown')
})

test('same answer twice reads as not changed', () => {
  const c = tobaccoChange([
    { tobacco_status: 'never', observed_on: '2026-01-01', recorded_at: 'a' },
    { tobacco_status: 'never', observed_on: '2026-12-01', recorded_at: 'b' },
  ])
  assert.equal(c.state, 'same')
})

test('age is whole years as of the given date', () => {
  assert.equal(ageOn('1980-12-22', '2026-12-21'), 45)
  assert.equal(ageOn('1980-12-21', '2026-12-21'), 46)
  assert.equal(ageOn('nonsense', '2026-12-21'), null)
})

test('excellent is an accepted health answer and reads as Excellent', () => {
  const d = draft()
  d.health = { ...d.health, health_rating: 'excellent' }
  const r = parseDraft(d, TODAY)
  assert.equal(r.ok, true)
  if (r.ok) assert.equal(r.payload.health?.health_rating, 'excellent')
  assert.equal(healthText('excellent'), 'Excellent')
})

test('the youngest child\'s age is only built when that reason is picked, and stays 0 to 17', () => {
  const d = draft({ reasons: ['underage_children'] })
  d.children.youngest_child_age = '7'
  const r = parseDraft(d, TODAY)
  assert.equal(r.ok, true)
  if (r.ok) assert.equal(r.payload.children?.youngest_child_age, 7)

  const other = draft({ reasons: ['income_replacement'] })
  other.children.youngest_child_age = '7'
  const r2 = parseDraft(other, TODAY)
  assert.equal(r2.ok, true)
  if (r2.ok) assert.equal(r2.payload.children, null)

  const old = draft({ reasons: ['underage_children'] })
  old.children.youngest_child_age = '25'
  assert.equal(parseDraft(old, TODAY).ok, false)
})

test('a home or auto policy review referral is a general life discovery, not a life policy review', () => {
  assert.equal(suggestKind('policy_review'), 'general_life')
  assert.equal(suggestKind('agency_referral'), 'general_life')
  assert.equal(suggestKind('life_review'), 'policy_review_1035')
  assert.equal(suggestKind('1035_exchange'), 'policy_review_1035')
})
