/**
 * Discovery rules (pure): turn what the operator typed into a validated payload,
 * validate a payload (the SAME function runs in the browser and on the server),
 * and work out what to show at a glance. No React, no database, no network.
 *
 * A form draft holds strings (what is in the inputs). A payload holds typed
 * values (what the API and the database take). parseDraft converts one into the
 * other and reports every problem in plain words.
 */
import {
  DISCOVERY_KINDS,
  DISCOVERY_SOURCES,
  HEALTH_RATINGS,
  CHILDREN_REASON,
  HEALTH_SINCE_ISSUE,
  MORTGAGE_REASON,
  OBSERVATION_SOURCES,
  PRODUCT_INTERESTS,
  TOBACCO_STATUSES,
  YES_NO_UNSURE,
  type DiscoveryKind,
  type DiscoverySource,
  type HealthRating,
  type HealthSinceIssue,
  type ObservationSource,
  type ProductInterest,
  type TobaccoStatus,
  type YesNoUnsure,
} from './options'

// ─── Payload shapes (typed values) ───────────────────────────────────────────

export interface HealthFacts {
  /** When this was true. A date, never in the future. */
  observed_on: string
  tobacco_status: TobaccoStatus | null
  tobacco_last_used: string | null
  health_rating: HealthRating | null
  height_in: number | null
  weight_lb: number | null
  notes: string | null
}

export interface MortgageFacts {
  mortgage_balance: number | null
  years_remaining: number | null
  closing_date: string | null
  lender_required: boolean | null
}

export interface ChildrenFacts {
  /** Whole years, 0 through 17. */
  youngest_child_age: number | null
}

export interface Review1035Facts {
  policy_id: string | null
  why_reviewing: string | null
  has_policy_loans: YesNoUnsure | null
  health_since_issue: HealthSinceIssue | null
  tobacco_changed_since_issue: YesNoUnsure | null
}

/** What every create and every correction carries. */
export interface DiscoveryPayload {
  kind: DiscoveryKind
  product_interest: ProductInterest | null
  reasons: string[]
  in_own_words: string | null
  has_employer_coverage: YesNoUnsure | null
  has_individual_coverage: YesNoUnsure | null
  working_with_other_advisor: boolean | null
  deadline_date: string | null
  deadline_note: string | null
  coverage_amount_requested: number | null
  monthly_budget: number | null
  term_years_requested: number | null
  notes: string | null
  health: HealthFacts | null
  mortgage: MortgageFacts | null
  children: ChildrenFacts | null
  review_1035: Review1035Facts | null
}

export interface DiscoveryCreate extends DiscoveryPayload {
  /** One per open screen: a double-click or retry cannot save twice. */
  client_request_id: string
  /** Same idea for the health observation saved with it. */
  health_request_id: string
  case_id: string
  source: DiscoverySource
  /** Who the discovery is about when it is not the referred person: a member of
   * the same household. The server checks it; omitted means the referred person. */
  covered_customer_id?: string | null
  /** How that person relates to the referred person (spouse, child, other). */
  relationship_to_referred?: string | null
}

export interface ObservationCreate {
  client_request_id: string
  customer_id: string
  discovery_id: string | null
  source: ObservationSource
  health: HealthFacts
}

export interface FieldError {
  field: string
  message: string
}

// ─── Small parsers ───────────────────────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function clean(value: string | null | undefined): string | null {
  const t = (value ?? '').trim()
  return t === '' ? null : t
}

/** '' -> null; "$1,200.50" -> 1200.5; anything else unreadable -> NaN. */
function parseNumber(value: string): number | null {
  const t = value.replace(/[$,\s]/g, '')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : Number.NaN
}

// ─── Draft (strings) ─────────────────────────────────────────────────────────

export interface HealthDraft {
  observed_on: string
  tobacco_status: TobaccoStatus | null
  tobacco_last_used: string
  health_rating: HealthRating | null
  height_ft: string
  height_in: string
  weight_lb: string
  notes: string
}

export interface DiscoveryDraft {
  kind: DiscoveryKind
  product_interest: ProductInterest | null
  reasons: string[]
  in_own_words: string
  has_employer_coverage: YesNoUnsure | null
  has_individual_coverage: YesNoUnsure | null
  working_with_other_advisor: boolean | null
  deadline_date: string
  deadline_note: string
  coverage_amount_requested: string
  monthly_budget: string
  term_years_requested: string
  notes: string
  health: HealthDraft
  mortgage: {
    mortgage_balance: string
    years_remaining: string
    closing_date: string
    lender_required: boolean | null
  }
  children: { youngest_child_age: string }
  review_1035: {
    policy_id: string | null
    why_reviewing: string
    has_policy_loans: YesNoUnsure | null
    health_since_issue: HealthSinceIssue | null
    tobacco_changed_since_issue: YesNoUnsure | null
  }
}

export function blankHealthDraft(today: string): HealthDraft {
  return {
    observed_on: today,
    tobacco_status: null,
    tobacco_last_used: '',
    health_rating: null,
    height_ft: '',
    height_in: '',
    weight_lb: '',
    notes: '',
  }
}

export function blankDraft(kind: DiscoveryKind, today: string): DiscoveryDraft {
  return {
    kind,
    product_interest: null,
    reasons: [],
    in_own_words: '',
    has_employer_coverage: null,
    has_individual_coverage: null,
    working_with_other_advisor: null,
    deadline_date: '',
    deadline_note: '',
    coverage_amount_requested: '',
    monthly_budget: '',
    term_years_requested: '',
    notes: '',
    health: blankHealthDraft(today),
    mortgage: { mortgage_balance: '', years_remaining: '', closing_date: '', lender_required: null },
    children: { youngest_child_age: '' },
    review_1035: {
      policy_id: null,
      why_reviewing: '',
      has_policy_loans: null,
      health_since_issue: null,
      tobacco_changed_since_issue: null,
    },
  }
}

/** True when the operator has entered no health answer at all. */
export function healthDraftIsEmpty(h: HealthDraft): boolean {
  return (
    h.tobacco_status == null &&
    h.tobacco_last_used.trim() === '' &&
    h.health_rating == null &&
    h.height_ft.trim() === '' &&
    h.height_in.trim() === '' &&
    h.weight_lb.trim() === '' &&
    h.notes.trim() === ''
  )
}

/** Split total inches back into feet and inches for the form. */
export function splitHeight(totalInches: number | null): { ft: string; in: string } {
  if (totalInches == null) return { ft: '', in: '' }
  return { ft: String(Math.floor(totalInches / 12)), in: String(totalInches % 12) }
}

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] }

export function parseHealthDraft(h: HealthDraft): Parsed<HealthFacts | null> {
  if (healthDraftIsEmpty(h)) return { ok: true, value: null }
  const errors: FieldError[] = []

  let height: number | null = null
  const ft = parseNumber(h.height_ft)
  const inch = parseNumber(h.height_in)
  if (Number.isNaN(ft)) errors.push({ field: 'height_ft', message: 'Height (feet) must be a number.' })
  if (Number.isNaN(inch)) errors.push({ field: 'height_in', message: 'Height (inches) must be a number.' })
  if (!Number.isNaN(ft) && !Number.isNaN(inch) && (ft != null || inch != null)) {
    if (ft != null && (!Number.isInteger(ft) || ft < 1 || ft > 8)) {
      errors.push({ field: 'height_ft', message: 'Height (feet) must be a whole number from 1 to 8.' })
    }
    if (inch != null && (!Number.isInteger(inch) || inch < 0 || inch > 11)) {
      errors.push({ field: 'height_in', message: 'Height (inches) must be a whole number from 0 to 11.' })
    }
    height = (ft ?? 0) * 12 + (inch ?? 0)
  }

  const weight = parseNumber(h.weight_lb)
  if (Number.isNaN(weight)) {
    errors.push({ field: 'weight_lb', message: 'Weight must be a number.' })
  } else if (weight != null && (!Number.isInteger(weight) || weight < 3 || weight > 800)) {
    // Reported here too so every problem shows at once, not one per attempt.
    errors.push({ field: 'weight_lb', message: 'Weight must be a whole number from 3 to 800 pounds.' })
  }

  if (errors.length > 0) return { ok: false, errors }

  const facts: HealthFacts = {
    observed_on: h.observed_on,
    tobacco_status: h.tobacco_status,
    tobacco_last_used: clean(h.tobacco_last_used),
    health_rating: h.health_rating,
    height_in: height,
    weight_lb: weight,
    notes: clean(h.notes),
  }
  return { ok: true, value: facts }
}

export function parseDraft(
  d: DiscoveryDraft,
  today: string,
): { ok: true; payload: DiscoveryPayload } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = []
  const num = (field: string, label: string, raw: string): number | null => {
    const n = parseNumber(raw)
    if (Number.isNaN(n)) {
      errors.push({ field, message: `${label} must be a number.` })
      return null
    }
    return n
  }

  const coverage = num('coverage_amount_requested', 'Coverage amount', d.coverage_amount_requested)
  const budget = num('monthly_budget', 'Monthly amount', d.monthly_budget)
  const term = num('term_years_requested', 'Number of years', d.term_years_requested)

  const health = parseHealthDraft(d.health)
  if (!health.ok) errors.push(...health.errors)

  const wantsMortgage = d.reasons.includes(MORTGAGE_REASON)
  let mortgage: MortgageFacts | null = null
  if (wantsMortgage) {
    const balance = num('mortgage_balance', 'Mortgage balance', d.mortgage.mortgage_balance)
    const years = num('years_remaining', 'Years left on the mortgage', d.mortgage.years_remaining)
    const closing = clean(d.mortgage.closing_date)
    if (balance != null || years != null || closing != null || d.mortgage.lender_required != null) {
      mortgage = {
        mortgage_balance: balance,
        years_remaining: years,
        closing_date: closing,
        lender_required: d.mortgage.lender_required,
      }
    }
  }

  let children: ChildrenFacts | null = null
  if (d.reasons.includes(CHILDREN_REASON)) {
    const age = num('youngest_child_age', 'Youngest child\'s age', d.children.youngest_child_age)
    if (age != null) children = { youngest_child_age: age }
  }

  let review: Review1035Facts | null = null
  if (d.kind === 'policy_review_1035') {
    const r = d.review_1035
    review = {
      policy_id: r.policy_id,
      why_reviewing: clean(r.why_reviewing),
      has_policy_loans: r.has_policy_loans,
      health_since_issue: r.health_since_issue,
      tobacco_changed_since_issue: r.tobacco_changed_since_issue,
    }
  }

  if (errors.length > 0) return { ok: false, errors }

  const payload: DiscoveryPayload = {
    kind: d.kind,
    product_interest: d.product_interest,
    reasons: [...new Set(d.reasons)],
    in_own_words: clean(d.in_own_words),
    has_employer_coverage: d.has_employer_coverage,
    has_individual_coverage: d.has_individual_coverage,
    working_with_other_advisor: d.working_with_other_advisor,
    deadline_date: clean(d.deadline_date),
    deadline_note: clean(d.deadline_note),
    coverage_amount_requested: coverage,
    monthly_budget: budget,
    term_years_requested: term,
    notes: clean(d.notes),
    health: health.ok ? health.value : null,
    mortgage,
    children,
    review_1035: review,
  }
  const problems = validatePayload(payload, today)
  return problems.length > 0 ? { ok: false, errors: problems } : { ok: true, payload }
}

// ─── Validation (browser and server run the same function) ───────────────────

function inSet<T extends string>(set: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (set as readonly string[]).includes(v)
}

export function validateHealthFacts(h: HealthFacts, today: string, prefix = 'health'): FieldError[] {
  const e: FieldError[] = []
  const f = (name: string) => `${prefix}.${name}`
  if (!isIsoDate(h.observed_on)) {
    e.push({ field: f('observed_on'), message: 'Pick the date this was true.' })
  } else if (h.observed_on > today) {
    e.push({ field: f('observed_on'), message: 'That date is in the future.' })
  }
  if (h.tobacco_status != null && !inSet(TOBACCO_STATUSES, h.tobacco_status)) {
    e.push({ field: f('tobacco_status'), message: 'Choose smoker, non-smoker, quit or not sure.' })
  }
  if (h.health_rating != null && !inSet(HEALTH_RATINGS, h.health_rating)) {
    e.push({ field: f('health_rating'), message: 'Choose excellent, good, fair, not good or not sure.' })
  }
  if (h.tobacco_last_used != null) {
    if (h.tobacco_status == null) {
      e.push({ field: f('tobacco_last_used'), message: 'Choose smoker status before entering the last time used.' })
    } else if (h.tobacco_status === 'never') {
      e.push({ field: f('tobacco_last_used'), message: 'A non-smoker has no last time used. Clear the date.' })
    }
    if (!isIsoDate(h.tobacco_last_used)) {
      e.push({ field: f('tobacco_last_used'), message: 'Enter the last time used as a date.' })
    } else if (isIsoDate(h.observed_on) && h.tobacco_last_used > h.observed_on) {
      e.push({ field: f('tobacco_last_used'), message: 'The last time used cannot be after the date this was true.' })
    }
  }
  if (h.height_in != null && (!Number.isInteger(h.height_in) || h.height_in < 12 || h.height_in > 96)) {
    e.push({ field: f('height_in'), message: 'Height must be between 1 ft and 8 ft.' })
  }
  if (h.weight_lb != null && (!Number.isInteger(h.weight_lb) || h.weight_lb < 3 || h.weight_lb > 800)) {
    e.push({ field: f('weight_lb'), message: 'Weight must be a whole number from 3 to 800 pounds.' })
  }
  const hasFact =
    h.tobacco_status != null ||
    h.health_rating != null ||
    h.height_in != null ||
    h.weight_lb != null ||
    h.notes != null
  if (!hasFact) {
    e.push({ field: prefix, message: 'Enter at least one health answer.' })
  }
  return e
}

const isStrOrNull = (v: unknown) => v === null || typeof v === 'string'
const isNumOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
const isBoolOrNull = (v: unknown) => v === null || typeof v === 'boolean'

/** The request body comes from a browser, so check its SHAPE before trusting it. */
function shapeErrors(p: DiscoveryPayload): FieldError[] {
  const bad = (field: string): FieldError[] => [{ field, message: 'The request was not in the expected form. Reload and try again.' }]
  if (!Array.isArray(p.reasons) || p.reasons.some((r) => typeof r !== 'string')) return bad('reasons')
  for (const k of ['in_own_words', 'deadline_date', 'deadline_note', 'notes', 'product_interest', 'has_employer_coverage', 'has_individual_coverage'] as const) {
    if (p[k] === undefined || !isStrOrNull(p[k])) return bad(k)
  }
  for (const k of ['coverage_amount_requested', 'monthly_budget', 'term_years_requested'] as const) {
    if (p[k] === undefined || !isNumOrNull(p[k])) return bad(k)
  }
  if (p.working_with_other_advisor === undefined || !isBoolOrNull(p.working_with_other_advisor)) return bad('working_with_other_advisor')
  for (const k of ['health', 'mortgage', 'children', 'review_1035'] as const) {
    const v = p[k]
    if (v !== null && (typeof v !== 'object' || Array.isArray(v))) return bad(k)
  }
  if (p.health) {
    const h = p.health
    if (typeof h.observed_on !== 'string' || !isStrOrNull(h.tobacco_status) || !isStrOrNull(h.tobacco_last_used) || !isStrOrNull(h.health_rating) || !isNumOrNull(h.height_in) || !isNumOrNull(h.weight_lb) || !isStrOrNull(h.notes)) return bad('health')
  }
  if (p.mortgage) {
    const m = p.mortgage
    if (!isNumOrNull(m.mortgage_balance) || !isNumOrNull(m.years_remaining) || !isStrOrNull(m.closing_date) || !isBoolOrNull(m.lender_required)) return bad('mortgage')
  }
  if (p.children && !isNumOrNull(p.children.youngest_child_age)) return bad('children')
  if (p.review_1035) {
    const r = p.review_1035
    if (!isStrOrNull(r.policy_id) || !isStrOrNull(r.why_reviewing) || !isStrOrNull(r.has_policy_loans) || !isStrOrNull(r.health_since_issue) || !isStrOrNull(r.tobacco_changed_since_issue)) return bad('review_1035')
  }
  return []
}

export function validatePayload(p: DiscoveryPayload, today: string): FieldError[] {
  const shape = shapeErrors(p)
  if (shape.length > 0) return shape
  const e: FieldError[] = []
  if (!inSet(DISCOVERY_KINDS, p.kind)) e.push({ field: 'kind', message: 'Choose what kind of discovery this is.' })
  if (p.product_interest != null && !inSet(PRODUCT_INTERESTS, p.product_interest)) {
    e.push({ field: 'product_interest', message: 'Choose term, permanent, either or not sure.' })
  }
  if (p.reasons.length === 0 && p.in_own_words == null) {
    e.push({ field: 'reasons', message: 'Pick at least one reason, or write what they said.' })
  }
  for (const [field, v] of [
    ['has_employer_coverage', p.has_employer_coverage],
    ['has_individual_coverage', p.has_individual_coverage],
  ] as const) {
    if (v != null && !inSet(YES_NO_UNSURE, v)) e.push({ field, message: 'Choose yes, no or not sure.' })
  }
  if (p.deadline_date != null && !isIsoDate(p.deadline_date)) {
    e.push({ field: 'deadline_date', message: 'Enter the deadline as a date.' })
  }
  if (p.coverage_amount_requested != null && !(p.coverage_amount_requested > 0 && p.coverage_amount_requested < 1e10)) {
    e.push({ field: 'coverage_amount_requested', message: 'Coverage amount must be more than zero.' })
  }
  if (p.monthly_budget != null && !(p.monthly_budget >= 0 && p.monthly_budget < 1e10)) {
    e.push({ field: 'monthly_budget', message: 'Monthly amount cannot be negative.' })
  }
  if (
    p.term_years_requested != null &&
    !(Number.isInteger(p.term_years_requested) && p.term_years_requested >= 1 && p.term_years_requested <= 60)
  ) {
    e.push({ field: 'term_years_requested', message: 'Number of years must be a whole number from 1 to 60.' })
  }
  if (p.health) e.push(...validateHealthFacts(p.health, today))

  if (p.mortgage) {
    if (!p.reasons.includes(MORTGAGE_REASON)) {
      e.push({ field: 'mortgage', message: 'Mortgage details need the mortgage protection reason.' })
    }
    const m = p.mortgage
    if (m.mortgage_balance != null && !(m.mortgage_balance >= 0 && m.mortgage_balance < 1e10)) {
      e.push({ field: 'mortgage_balance', message: 'Mortgage balance cannot be negative.' })
    }
    if (m.years_remaining != null && !(Number.isInteger(m.years_remaining) && m.years_remaining >= 0)) {
      e.push({ field: 'years_remaining', message: 'Years left must be a whole number, zero or more.' })
    }
    if (m.closing_date != null && !isIsoDate(m.closing_date)) {
      e.push({ field: 'closing_date', message: 'Enter the closing date as a date.' })
    }
  }
  if (p.children) {
    if (!p.reasons.includes(CHILDREN_REASON)) {
      e.push({ field: 'children', message: 'The child\'s age needs the underage children reason.' })
    }
    const a = p.children.youngest_child_age
    if (a != null && !(Number.isInteger(a) && a >= 0 && a <= 17)) {
      e.push({ field: 'youngest_child_age', message: 'Age must be a whole number from 0 to 17.' })
    }
  }
  if (p.review_1035) {
    if (p.kind !== 'policy_review_1035') {
      e.push({ field: 'review_1035', message: 'Policy review details only belong to a policy review.' })
    }
    const r = p.review_1035
    if (r.has_policy_loans != null && !inSet(YES_NO_UNSURE, r.has_policy_loans)) {
      e.push({ field: 'has_policy_loans', message: 'Choose yes, no or not sure.' })
    }
    if (r.health_since_issue != null && !inSet(HEALTH_SINCE_ISSUE, r.health_since_issue)) {
      e.push({ field: 'health_since_issue', message: 'Choose better, the same, worse or not sure.' })
    }
    if (r.tobacco_changed_since_issue != null && !inSet(YES_NO_UNSURE, r.tobacco_changed_since_issue)) {
      e.push({ field: 'tobacco_changed_since_issue', message: 'Choose yes, no or not sure.' })
    }
  }
  return e
}

export function validateCreate(c: DiscoveryCreate, today: string): FieldError[] {
  const e = validatePayload(c, today)
  if (!inSet(DISCOVERY_SOURCES, c.source)) e.push({ field: 'source', message: 'Unknown source.' })
  return e
}

function healthShapeOk(h: HealthFacts): boolean {
  return (
    !!h &&
    typeof h === 'object' &&
    typeof h.observed_on === 'string' &&
    isStrOrNull(h.tobacco_status) &&
    isStrOrNull(h.tobacco_last_used) &&
    isStrOrNull(h.health_rating) &&
    isNumOrNull(h.height_in) &&
    isNumOrNull(h.weight_lb) &&
    isStrOrNull(h.notes)
  )
}

export function validateHealthPayload(h: HealthFacts, today: string): FieldError[] {
  if (!healthShapeOk(h)) {
    return [{ field: 'health', message: 'The request was not in the expected form. Reload and try again.' }]
  }
  return validateHealthFacts(h, today)
}

export function validateObservationCreate(o: ObservationCreate, today: string): FieldError[] {
  const e = validateHealthPayload(o.health, today)
  if (!inSet(OBSERVATION_SOURCES, o.source)) e.push({ field: 'source', message: 'Unknown source.' })
  return e
}

// ─── At a glance ─────────────────────────────────────────────────────────────

/** One row of public.person_current_health. */
export interface CurrentHealth {
  tobacco_status: TobaccoStatus | null
  tobacco_last_used: string | null
  tobacco_reported_on: string | null
  health_rating: HealthRating | null
  health_rating_reported_on: string | null
  height_in: number | null
  height_reported_on: string | null
  weight_lb: number | null
  weight_reported_on: string | null
}

export interface TobaccoPoint {
  tobacco_status: TobaccoStatus | null
  observed_on: string
  recorded_at: string
}

export type TobaccoChange =
  | { state: 'unknown' }
  | { state: 'same'; status: TobaccoStatus }
  | { state: 'changed'; from: TobaccoStatus; to: TobaccoStatus }

/** "Has that changed?": compare the two newest tobacco answers. */
export function tobaccoChange(history: TobaccoPoint[]): TobaccoChange {
  const answered = history
    .filter((h): h is TobaccoPoint & { tobacco_status: TobaccoStatus } => h.tobacco_status != null)
    .sort((a, b) =>
      a.observed_on === b.observed_on
        ? b.recorded_at.localeCompare(a.recorded_at)
        : b.observed_on.localeCompare(a.observed_on),
    )
  if (answered.length < 2) return { state: 'unknown' }
  const [now, before] = answered
  if (now.tobacco_status === before.tobacco_status) return { state: 'same', status: now.tobacco_status }
  return { state: 'changed', from: before.tobacco_status, to: now.tobacco_status }
}

export function formatHeight(totalInches: number | null): string | null {
  if (totalInches == null) return null
  return `${Math.floor(totalInches / 12)}'${totalInches % 12}"`
}

/** Whole years between a date of birth and a date. */
export function ageOn(dobIso: string, onIso: string): number | null {
  if (!isIsoDate(dobIso) || !isIsoDate(onIso)) return null
  const [by, bm, bd] = dobIso.split('-').map(Number)
  const [oy, om, od] = onIso.split('-').map(Number)
  let age = oy - by
  if (om < bm || (om === bm && od < bd)) age -= 1
  return age >= 0 ? age : null
}

/** Which question set a referral most likely needs, from how it came in. Only a referral about an
 * existing LIFE policy gets the policy-review questions. 'policy_review' is NOT one: it is the agency's
 * review of a home or auto policy, during which the customer asked about life insurance. */
export function suggestKind(leadSource: string | null): DiscoveryKind {
  return leadSource === '1035_exchange' || leadSource === 'life_review'
    ? 'policy_review_1035'
    : 'general_life'
}

/** Reasons the referral type already tells us (the operator can untick them). */
export function suggestReasons(leadSource: string | null): string[] {
  return leadSource === 'mortgage_protection' ? [MORTGAGE_REASON] : []
}

export function tobaccoText(status: TobaccoStatus | null, lastUsed: string | null): string {
  switch (status) {
    case 'never':
      return 'Non-smoker'
    case 'former':
      return lastUsed ? `Quit (last used ${lastUsed})` : 'Quit'
    case 'current':
      return 'Smoker'
    case 'unsure':
      return 'Not sure'
    default:
      return 'Not asked yet'
  }
}

export function healthText(rating: HealthRating | null): string {
  switch (rating) {
    case 'excellent':
      return 'Excellent'
    case 'good':
      return 'Good'
    case 'fair':
      return 'Fair'
    case 'poor':
      return 'Not good'
    case 'unsure':
      return 'Not sure'
    default:
      return 'Not asked yet'
  }
}

export function changeText(c: TobaccoChange): string {
  if (c.state === 'unknown') return 'No earlier answer'
  if (c.state === 'same') return 'Has not changed'
  return `Changed from ${tobaccoText(c.from, null).toLowerCase()} to ${tobaccoText(c.to, null).toLowerCase()}`
}
