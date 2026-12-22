/**
 * Discovery: the closed answer sets and their plain-English labels.
 *
 * These mirror the CHECK constraints in
 * supabase/migrations/20261221203352_discovery_schema.sql. The database is the
 * enforcer; this file is what the screen shows and what the server validates
 * against before it ever reaches the database. Reasons are NOT here: they are
 * rows in discovery_reason_types, loaded at run time, so the business can edit
 * the list without a code change.
 */

export interface Option<T extends string> {
  value: T
  label: string
}

export const DISCOVERY_KINDS = ['general_life', 'policy_review_1035'] as const
export type DiscoveryKind = (typeof DISCOVERY_KINDS)[number]
export const KIND_OPTIONS: readonly Option<DiscoveryKind>[] = [
  { value: 'general_life', label: 'Life insurance' },
  { value: 'policy_review_1035', label: 'Review of an existing policy' },
]

export const PRODUCT_INTERESTS = ['term', 'permanent', 'either', 'unsure'] as const
export type ProductInterest = (typeof PRODUCT_INTERESTS)[number]
export const PRODUCT_INTEREST_OPTIONS: readonly Option<ProductInterest>[] = [
  { value: 'term', label: 'Term' },
  { value: 'permanent', label: 'Permanent' },
  { value: 'either', label: 'Either' },
  { value: 'unsure', label: 'Not sure' },
]

export const YES_NO_UNSURE = ['yes', 'no', 'unsure'] as const
export type YesNoUnsure = (typeof YES_NO_UNSURE)[number]
export const YES_NO_UNSURE_OPTIONS: readonly Option<YesNoUnsure>[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
]

export const TOBACCO_STATUSES = ['never', 'former', 'current', 'unsure'] as const
export type TobaccoStatus = (typeof TOBACCO_STATUSES)[number]
export const TOBACCO_OPTIONS: readonly Option<TobaccoStatus>[] = [
  { value: 'never', label: 'Non-smoker' },
  { value: 'former', label: 'Quit' },
  { value: 'current', label: 'Smoker' },
  { value: 'unsure', label: 'Not sure' },
]

export const HEALTH_RATINGS = ['excellent', 'good', 'fair', 'poor', 'unsure'] as const
export type HealthRating = (typeof HEALTH_RATINGS)[number]
export const HEALTH_OPTIONS: readonly Option<HealthRating>[] = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Not good' },
  { value: 'unsure', label: 'Not sure' },
]

export const HEALTH_SINCE_ISSUE = ['better', 'same', 'worse', 'unsure'] as const
export type HealthSinceIssue = (typeof HEALTH_SINCE_ISSUE)[number]
export const HEALTH_SINCE_ISSUE_OPTIONS: readonly Option<HealthSinceIssue>[] = [
  { value: 'better', label: 'Better' },
  { value: 'same', label: 'Same' },
  { value: 'worse', label: 'Worse' },
  { value: 'unsure', label: 'Not sure' },
]

/** How another person on the referral relates to the person who was referred.
 * (The database also allows 'self' and 'business'; those are never chosen here.) */
export const OTHER_PERSON_RELATIONSHIPS = ['spouse', 'child', 'other'] as const
export type OtherPersonRelationship = (typeof OTHER_PERSON_RELATIONSHIPS)[number]
export const OTHER_PERSON_OPTIONS: readonly Option<OtherPersonRelationship>[] = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'child', label: 'Child' },
  { value: 'other', label: 'Other' },
]
export const DISCOVERY_SOURCES = ['triage_call', 'producer_call', 'intake', 'other'] as const
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number]

export const OBSERVATION_SOURCES = [
  'triage_call',
  'producer_call',
  'intake',
  'application',
  'other',
] as const
export type ObservationSource = (typeof OBSERVATION_SOURCES)[number]

/** The reason code that carries the mortgage detail questions. */
export const MORTGAGE_REASON = 'mortgage_protection'

/** The reason code that carries the youngest-child question. */
export const CHILDREN_REASON = 'underage_children'

/** How reasons are grouped on screen, left to right. The group of each reason is
 * data (discovery_reason_types.display_group); these are only the headings. */
export const REASON_GROUPS = ['family', 'value', 'business'] as const
export type ReasonGroup = (typeof REASON_GROUPS)[number]
export const REASON_GROUP_LABELS: Record<ReasonGroup, string> = {
  family: 'Family',
  value: 'Legacy and value',
  business: 'Business and other',
}

export function labelOf<T extends string>(
  options: readonly Option<T>[],
  value: T | null | undefined,
): string | null {
  if (value == null) return null
  return options.find((o) => o.value === value)?.label ?? null
}
