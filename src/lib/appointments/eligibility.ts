/**
 * Who can take an appointment (server-only).
 *
 * GoRules ZEN owns the decision (src/rules/appointment-eligibility.json): given a
 * kind of appointment and one person's facts (active, role at the agency,
 * licenses), is this person eligible to take it? This module only loads the
 * people, turns each into those facts, and returns the eligible ones for the
 * scheduler's "With" list. It decides nothing itself, so changing who can take a
 * kind of appointment is a change to the rule, not to this code.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { ZenEngine } from '@gorules/zen-engine'
import eligibilityModel from '@/rules/appointment-eligibility.json'

export type AppointmentKind = 'life_review' | 'investment_review'

export interface EligiblePerson {
  id: string
  name: string
  /** For the prepared email that tells them about a booked appointment. */
  email?: string | null
}

/** The facts the rule decides over, for one person. */
export interface AppointmentEligibilityFacts {
  appointmentKind: AppointmentKind
  isActive: boolean
  companyRole: string | null
  lifeLicensed: boolean | null
  investmentLicensed: boolean | null
  moneyManagerLicensed: boolean | null
}

let engine: ZenEngine | null = null
function getEngine(): ZenEngine {
  if (!engine) {
    engine = new ZenEngine({
      loader: { type: 'static', content: { 'appointment-eligibility.json': eligibilityModel } },
    })
  }
  return engine
}

/** Evaluate one person against the rule. Exposed for tests. */
export async function isEligibleForAppointment(facts: AppointmentEligibilityFacts): Promise<boolean> {
  const response = await getEngine().evaluate('appointment-eligibility.json', facts)
  return response.result?.eligible === true
}

type PersonRow = {
  id: string
  first_name: string | null
  email: string | null
  last_name: string | null
  is_active: boolean | null
  company_role: string | null
  is_life_licensed: boolean | null
  is_securities_licensed: boolean | null
  is_money_manager_licensed: boolean | null
}

/** Everyone who can take this kind of appointment, by name. */
export async function loadEligiblePeople(
  supabase: SupabaseClient,
  kind: AppointmentKind,
): Promise<EligiblePerson[]> {
  const { data, error } = await supabase
    .from('producers')
    .select('id, first_name, last_name, email, is_active, company_role, is_life_licensed, is_securities_licensed, is_money_manager_licensed')
  if (error) throw new Error(`Appointment team read failed: ${error.message}`)
  const out: EligiblePerson[] = []
  for (const p of (data ?? []) as PersonRow[]) {
    const ok = await isEligibleForAppointment({
      appointmentKind: kind,
      isActive: p.is_active !== false,
      companyRole: p.company_role,
      lifeLicensed: p.is_life_licensed,
      investmentLicensed: p.is_securities_licensed,
      moneyManagerLicensed: p.is_money_manager_licensed,
    })
    if (ok) {
      out.push({
        id: p.id,
        name: [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Unnamed',
        email: p.email?.trim() || null,
      })
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}
