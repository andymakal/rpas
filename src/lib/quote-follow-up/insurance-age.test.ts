import test from 'node:test'
import assert from 'node:assert/strict'
import { ageSinceQuote, insuranceAge, nextAgeChange } from './insurance-age'

test('insuranceAge: rounds up at the half-birthday, not the birthday', () => {
  // Born 1980-03-15: 46 on 2026-03-15, half-birthday 2026-09-15.
  assert.equal(insuranceAge('1980-03-15', '2026-03-14'), 46) // 45y 11.9m, nearest 46
  assert.equal(insuranceAge('1980-03-15', '2026-09-14'), 46)
  assert.equal(insuranceAge('1980-03-15', '2026-09-15'), 47)
  assert.equal(insuranceAge('1980-03-15', '2025-09-14'), 45)
  assert.equal(insuranceAge('1980-03-15', '2025-09-15'), 46)
})

test('insuranceAge: needs an exact DOB', () => {
  assert.equal(insuranceAge(null, '2026-01-01'), null)
  assert.equal(insuranceAge('03/xx/1980', '2026-01-01'), null)
})

test('insuranceAge: month-end birthdays clamp the half-birthday', () => {
  // Born Aug 31: half-birthday lands Feb 28 (or 29), never March.
  assert.equal(insuranceAge('1990-08-31', '2027-02-27'), 36)
  assert.equal(insuranceAge('1990-08-31', '2027-02-28'), 37)
})

test('nextAgeChange: the next half-birthday after today', () => {
  assert.equal(nextAgeChange('1980-03-15', '2026-05-01'), '2026-09-15')
  assert.equal(nextAgeChange('1980-03-15', '2026-09-15'), '2027-09-15')
  assert.equal(nextAgeChange('1980-03-15', '2026-12-01'), '2027-09-15')
})

test('ageSinceQuote: flags a rated-age change since the quote', () => {
  const r = ageSinceQuote('1980-03-15', '2026-08-01T14:00:00Z', '2026-10-01')
  assert.deepEqual(r, { ageAtQuote: 46, ageNow: 47, changed: true, nextChange: '2027-09-15' })
  const same = ageSinceQuote('1980-03-15', '2026-04-01T14:00:00Z', '2026-06-01')
  assert.equal(same?.changed, false)
  assert.equal(ageSinceQuote(null, '2026-04-01', '2026-06-01'), null)
  assert.equal(ageSinceQuote('1980-03-15', null, '2026-06-01'), null)
})
