/**
 * Appointment eligibility: locks in who can take a 1035 / life review, through
 * the real GoRules ZEN rule. Runs on node:test via jiti (npm run test:dd).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { isEligibleForAppointment, type AppointmentEligibilityFacts } from './eligibility'

const base: AppointmentEligibilityFacts = {
  appointmentKind: 'life_review',
  isActive: true,
  companyRole: 'producer',
  lifeLicensed: true,
  investmentLicensed: false,
  moneyManagerLicensed: false,
}

test('a life-licensed producer can take a life review', async () => {
  assert.equal(await isEligibleForAppointment(base), true)
})

test('life-licensed support staff cannot take a life review', async () => {
  assert.equal(await isEligibleForAppointment({ ...base, companyRole: 'support' }), false)
})

test('an inactive producer cannot take a life review', async () => {
  assert.equal(await isEligibleForAppointment({ ...base, isActive: false }), false)
})

test('a producer with no recorded life license cannot take a life review', async () => {
  assert.equal(await isEligibleForAppointment({ ...base, lifeLicensed: null }), false)
})

test('someone with no recorded role cannot take a life review', async () => {
  assert.equal(await isEligibleForAppointment({ ...base, companyRole: null }), false)
})

test('an investment review needs an investment license', async () => {
  const inv = { ...base, appointmentKind: 'investment_review' as const }
  assert.equal(await isEligibleForAppointment(inv), false)
  assert.equal(await isEligibleForAppointment({ ...inv, investmentLicensed: true }), true)
})
