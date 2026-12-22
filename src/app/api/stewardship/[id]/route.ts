import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { handoffToInitialAnalysis } from '@/lib/stewardship/analysis-handoff'
import { cleanEmployeeNote } from '@/lib/stewardship/employee-note'
import { getActorTimeZone } from '@/lib/time/actor-timezone-server'
import { getAttemptHistory, readUnusableChannelsByCustomer } from '@/lib/stewardship/attempt-history'
import { buildCustomerHistory, type HistoryTouchRow } from '@/lib/stewardship/customer-history'
import { loadCustomerTouchRows } from '@/lib/stewardship/customer-touch-rows'
import { resolveNextCallDate } from '@/lib/stewardship/call-cadence'
import { resolveContactOptions } from '@/lib/stewardship/contact-options'
import { loadEmailCopies } from '@/lib/email/email-copies'
import { type EmailAvailability } from '@/lib/email-availability'
import { OUTCOME_MARKERS, REACHED_MARKER, buildUnusableMarker, type OutreachChannel } from '@/lib/stewardship/outreach-attempts'
import { retireUndeliverableEmail } from '@/lib/stewardship/email-undeliverable'
import {
  buildResearchTouchRows,
  contactMethodsStillMissing,
  readResearchedUnsuccessfully,
  methodsSettledByResearch,
  stillNeedsResearchRecommendation,
} from '@/lib/stewardship/research-record'
import {
  evaluateCadenceStatus,
  cadenceRecommendationText,
  NONRESPONSIVE_LABEL,
} from '@/lib/stewardship/cadence-status'
import { normalizeEmailInput, normalizePhoneInput } from '@/lib/contact-input'
import { OFFICE_CALLBACK_PHONE } from '@/lib/constants/office-callback'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { SERVICING_AUTHORIZATION_TYPE } from '@/lib/stewardship/authorization-document'
import { activeContactResearchProjectForCustomer } from '@/lib/projects/contact-review'
import { loadGatewayPolicyNumbersForCustomer } from '@/lib/stewardship/gateway-policy-numbers'
import { getCustomerEnrollmentEvents } from '@/lib/projects/customer-enrollments'
import { resolveStewardshipCallContext } from '@/lib/projects/stewardship-call-context'
import { loadEligiblePeople, type EligiblePerson } from '@/lib/appointments/eligibility'
import {
  applyAction,
  deriveEmailRouting,
  derivePhoneRouting,
  normalizeRecipientEmail,
  engagedAtOf,
  ENGAGED_AT_KEY,
  type OutreachAction,
  type OutreachState,
  type OutreachQueue,
  type CallReason,
  type ResearchReason,
  type CallOutcome,
} from '@/lib/stewardship/queues'

type OutreachRow = {
  id: string
  prereview_id: string
  queue: OutreachQueue
  call_reason: CallReason | null
  research_reason: ResearchReason | null
  last_call_outcome: CallOutcome | null
  callback_date: string | null
  email_sent_at: string | null
  intro_email_recipient: string | null
  follow_up_due: string | null
  form_received_at: string | null
  submitted_at: string | null
  carrier_correction: string | null
  form_delivery_method: 'email' | 'postal' | null
  refused_at: string | null
  action_context: unknown
}

const OUTREACH_COLUMNS =
  'id, prereview_id, queue, call_reason, research_reason, last_call_outcome, ' +
  'callback_date, email_sent_at, intro_email_recipient, follow_up_due, form_received_at, submitted_at, carrier_correction, ' +
  'form_delivery_method, refused_at, action_context'

/**
 * Resolve the signed-in employee's display name for a touch log, mirroring the
 * cases touch route: prefer staff_profiles.display_name, fall back to the email
 * local-part. Attribution is best-effort and never blocks the workflow.
 */
/** Append the employee's optional history note (cleaned) to a system history sentence. */
function withEmployeeNote(base: string, raw: unknown): string {
  const n = cleanEmployeeNote(raw)
  return n ? `${base} ${n}` : base
}

async function resolveEmployeeName(
  admin: ReturnType<typeof createAdminClient>,
): Promise<string | null> {
  try {
    const sessionClient = await createClient()
    const { data: { user } } = await sessionClient.auth.getUser()
    if (!user) return null
    const { data: profile } = await admin
      .from('staff_profiles')
      .select('display_name')
      .eq('id', user.id)
      .maybeSingle()
    return profile?.display_name ?? user.email?.split('@')[0] ?? null
  } catch {
    return null
  }
}

/**
 * Resolve the signed-in employee as the CALLER for the guided calling scripts:
 * their first name (populates "[Employee]") and the CALLBACK number customers
 * are asked to call back on (populates "[Callback Number]").
 *
 * The callback number is the agency's office line (OFFICE_CALLBACK_PHONE) by
 * default, for every employee. It is NEVER the customer's number, and it is NOT
 * the employee's personal `producers.phone` — that field holds personal numbers
 * that were not explicitly chosen for customer callbacks, so it must not be
 * surfaced to customers as a callback number. An employee may override with an
 * explicit direct callback number deliberately chosen for callbacks; no such
 * field exists today, so this resolves to the office default. The number is run
 * through the shared contact-input validator so only a clean `(XXX) XXX-XXXX`
 * value is ever printed. Best-effort and never blocks the workflow.
 */
async function resolveCallActor(): Promise<{ first_name: string | null; callback_phone: string | null }> {
  const officeResult = normalizePhoneInput(OFFICE_CALLBACK_PHONE)
  const officeCallback = officeResult.status === 'valid' ? officeResult.value : null
  try {
    const sessionClient = await createClient()
    const { data: { user } } = await sessionClient.auth.getUser()
    if (!user) return { first_name: null, callback_phone: officeCallback }
    const producer = await resolveProducerForUser(user.id)
    if (!producer) return { first_name: null, callback_phone: officeCallback }
    // The callback number is the office default. `producers.phone` is a personal
    // number and is intentionally NOT read here as an override.
    return {
      first_name: (producer.first_name ?? '').trim() || null,
      callback_phone: officeCallback,
    }
  } catch {
    return { first_name: null, callback_phone: officeCallback }
  }
}

/**
 * GET /api/stewardship/[id]
 *
 * One outreach work item with everything the task screen needs: the outreach
 * state, the customer, the request policies, and all other known holdings shown
 * as context. Policy facts come from service_policies (not duplicated).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  const { id } = await params
  const supabase = createAdminClient()

  const { data: outreach, error } = await supabase
    .from('stewardship_outreach')
    .select(`
      ${OUTREACH_COLUMNS},
      customer_prereviews!inner (
        id, customer_id, source_agency_id, decision, created_at,
        customers!inner ( id, first_name, last_name, email, phone, date_of_birth, street, address_line1, city, state, zip, phone_verified_at, email_verified_at, address_verified_at, email_availability, contact_alert, sms_opt_out )
      )
    `)
    .eq('id', id)
    .single()

  if (error || !outreach) {
    return Response.json({ error: 'Outreach item not found' }, { status: 404 })
  }

  const pre = (outreach as unknown as {
    customer_prereviews: {
      id: string
      customer_id: string
      source_agency_id: string | null
      created_at: string
      customers: Record<string, unknown>
    }
  }).customer_prereviews
  const customerId = pre.customer_id

  // All known holdings for this customer (context), and which are in the request.
  const [{ data: allPolicies }, { data: requestLinks }] = await Promise.all([
    supabase
      .from('service_policies')
      .select('id, policy_number, carrier, product_type, face_amount, cash_value_amount, issue_date, coverage_status, annual_premium, rate_class, insured_first_name, insured_last_name, sa_status, sa_form_sent_at')
      .eq('customer_id', customerId)
      .eq('is_test', false),
    supabase
      .from('stewardship_outreach_policies')
      .select('policy_id')
      .eq('outreach_id', id),
  ])

  const requestIds = new Set((requestLinks ?? []).map((r: { policy_id: string }) => r.policy_id))

  const holdings = ((allPolicies ?? []) as Record<string, unknown>[]).map(p => ({
    id: p.id as string,
    policy_number: p.policy_number as string,
    carrier: p.carrier as string,
    product_type: p.product_type as string | null,
    face_amount: p.face_amount as number | null,
    cash_value_amount: p.cash_value_amount as number | null,
    issue_date: p.issue_date as string | null,
    coverage_status: p.coverage_status as string,
    annual_premium: p.annual_premium as number | null,
    rate_class: p.rate_class as string | null,
    insured_name: [p.insured_first_name, p.insured_last_name].filter(Boolean).join(' ') || null,
    sa_status: p.sa_status as string,
    sa_form_sent_at: p.sa_form_sent_at as string | null,
    in_request: requestIds.has(p.id as string),
  }))

  const o = outreach as unknown as OutreachRow
  const cust = pre.customers as {
    id: string; first_name: string; last_name: string
    email: string | null; phone: string | null; date_of_birth: string | null
    street: string | null; address_line1: string | null; city: string | null; state: string | null; zip: string | null
    phone_verified_at: string | null; email_verified_at: string | null; address_verified_at: string | null
    email_availability: EmailAvailability | null
    contact_alert: string | null
    sms_opt_out: boolean | null
  }

  // Required-signer identity is NOT durable today: there is no owner/signer
  // record, and the customer is not necessarily the policy owner or a required
  // signer. We therefore do not assert any signer. The customer and the request
  // policies' insured names are returned as context the worker uses to verify
  // the actual signature(s) from the returned form before submitting; the UI
  // The CADENCE / NONRESPONSIVE status and the contact-method usability, both
  // from the grouped communication history. TypeScript groups the individual
  // communications into explicit attempts (IPF grouping model over case_touches,
  // preserving every communication) and counts the unsuccessful attempts; ZEN
  // decides whether the run has reached the "Nonresponsive — Review Contact
  // Strategy" recommendation. Recommendation only: it never stops outreach or
  // changes the queue.
  const actorTimeZone = await getActorTimeZone()
  const history = await getAttemptHistory(supabase, customerId, actorTimeZone, {
    since: pre.created_at,
    // Value-scope unusable channels to the CURRENT values, so a replaced bad
    // number / bounced email restores that channel's options immediately while
    // the old failure stays in history.
    current: { email: cust.email, phone: cust.phone },
  })

  // The CUSTOMER-WIDE channel-usability authority for AVAILABILITY. The
  // run-scoped `history.unusableChannels` above is the correct basis for cadence
  // and attempt COUNTS (onboarding touches at/after this run's start), but it is
  // the WRONG source for whether a channel can be used right now: a Text
  // Undeliverable or a bad-number failure is a property of the CUSTOMER and the
  // VALUE, not of one onboarding run, and the shared Customer Contact Card reads
  // it customer-wide. Using the same customer-wide, value-scoped read here
  // (which also honors a Text Undeliverable recorded through the card as a plain
  // [sms-undeliverable] text row, and legacy value-less marks) makes the
  // workflow's available actions agree with what the card displays — the single
  // authoritative interpretation of contact availability — regardless of where
  // or when the failure was recorded. A replacement value self-heals because the
  // mark is matched against the current digits/address. Attempt counts and
  // cadence are unaffected: they still come from `history` above.
  const customerWideUnusable = Array.from(
    (await readUnusableChannelsByCustomer(
      supabase,
      [customerId],
      new Map([[customerId, { email: cust.email, phone: cust.phone }]]),
    )).get(customerId) ?? new Set<OutreachChannel>(),
  )

  // The DISPLAY customer history for the working-screen Customer History card.
  // It reads the one durable history (case_touches) and groups the several
  // communications of a single interaction into one readable event, newest
  // first, preserving every underlying communication. This is display only; it
  // does not influence cadence, eligibility, or any workflow decision (those
  // come from getAttemptHistory above). Unlike the cadence read it is NOT scoped
  // to the current run, so the worker sees the customer's whole contact history.
  // Customer-level touches plus touches on the customer's cases (referrals,
  // quotes), so the card shows the whole relationship.
  const historyRows = await loadCustomerTouchRows(supabase, customerId)
  // Project enrollments ("Added to Project") come from the deduped membership
  // records and interleave chronologically with the contact history. One
  // history, not a separate store.
  const enrollmentRows = await getCustomerEnrollmentEvents(supabase, customerId)
  const customerHistory = buildCustomerHistory(
    (historyRows ?? []) as HistoryTouchRow[],
    actorTimeZone,
    undefined,
    enrollmentRows,
  )

  // The AVAILABLE CONTACT OPTIONS for this customer, decided by the ZEN
  // contact-options decision over the real contact facts, with any channel
  // recorded UNUSABLE in the attempt history subtracted. Calling, emailing, and
  // texting are reported independently and simultaneously; a mailing address
  // supports postal form delivery. One customer, one workflow: these are the
  // actions available on THIS single onboarding item, not separate workflows.
  const contactOptions = await resolveContactOptions(
    {
      phone: cust.phone,
      email: cust.email,
      street: cust.street,
      address_line1: cust.address_line1,
      city: cust.city,
      state: cust.state,
      zip: cust.zip,
    },
    // Customer-wide, value-scoped unusable channels (not the run-scoped count
    // basis), so the offered actions match the card and honor failures recorded
    // in any run or through the card.
    customerWideUnusable,
    // Do Not Text (durable customers.sms_opt_out) disables TEXTING only, never
    // calling. Passing it here makes the authoritative canText subtract the
    // opt-out alongside the value-scoped text-unusable fact already carried in
    // the customer-wide unusable list, so the workflow's text action matches the
    // card without a second client-side availability calculation.
    cust.sms_opt_out === true,
  )

  // Whether a still-missing method has already been researched unsuccessfully
  // (recorded, durable, per method). The task panel uses this to show that
  // research was completed and to stop implying the same look-up is still owed,
  // while leaving the research action available for a deliberate retry. A method
  // with a value on file is never "settled by research" (presence makes it
  // moot), so a newly-found value re-opens it on its own.
  const researchedUnsuccessfully = await readResearchedUnsuccessfully(supabase, customerId)
  // The board's Research Needed exception is about a reachable email/phone path
  // for outreach only. Mailing address is an independent contact method owned by
  // the Contact Research surface, so it is held present here (hasAddress: true)
  // and never factors into the board's settled/recommended judgment.
  const presence = {
    hasEmail: !!cust.email?.trim(),
    hasPhone: !!cust.phone?.trim(),
    hasAddress: true,
  }
  const researchSettled = methodsSettledByResearch(presence, researchedUnsuccessfully)
  const researchStillRecommended = stillNeedsResearchRecommendation(presence, researchedUnsuccessfully)

  // The active 1035 project whose consolidated Contact Research task owns this
  // customer. When the item is Research Needed, the board task links here rather
  // than hosting its own former correction screen, so contact research is ONE
  // surface. Null when the customer is not in an active 1035 project.
  const contactResearchProjectId = await activeContactResearchProjectForCustomer(supabase, customerId)

  // The Nonresponsive advisory counts only genuinely UNSUCCESSFUL attempts (a
  // reached attempt is a success and never counts toward the seven-attempt
  // warning).
  const cadence = await evaluateCadenceStatus(history.unsuccessfulAttempts)
  const nonresponsive = cadence.isNonresponsive
    ? {
        label: NONRESPONSIVE_LABEL,
        attempts: history.unsuccessfulAttempts,
        recommendation: cadenceRecommendationText(cadence.recommendation, history.unsuccessfulAttempts),
      }
    : null

  // The EFFECTIVE queue, re-derived live from the customer's CURRENT email the
  // same way the board list does (deriveEmailRouting): an untouched opening item
  // whose email became usable after intake is an introductory email now, not a
  // "no-email" call. Without this the task view would switch on the stale stored
  // queue and show "Call … — No email" for a customer the board correctly lists
  // under Introductory Emails. The upgrade only applies to untouched openers, so
  // an advanced item is never rerouted. Only one of the two routings can apply,
  // so this is a safe overlay on the stored queue, and the returned call_reason/
  // research_reason are nulled to match the derived ready-to-email state.
  const emailPatch = deriveEmailRouting({
    queue: o.queue,
    call_reason: o.call_reason,
    research_reason: o.research_reason,
    last_call_outcome: o.last_call_outcome,
    email_sent_at: o.email_sent_at,
    callback_date: o.callback_date,
    refused_at: o.refused_at,
    has_usable_email: !!cust.email?.trim(),
    current_email: cust.email,
    intro_email_recipient: o.intro_email_recipient,
  })
  // A replacement phone on a research-needed (bad-number / bounce-no-phone /
  // no-contact) item returns the now-callable customer to Available to Call, the
  // phone analogue of the email re-derivation above, so opening the customer
  // shows the call action rather than research. Applied only when email routing
  // did not already upgrade the item, so the authorization-carrying
  // introductory email wins when both apply.
  const phonePatch = emailPatch
    ? null
    : derivePhoneRouting({
        queue: o.queue,
        call_reason: o.call_reason,
        research_reason: o.research_reason,
        last_call_outcome: o.last_call_outcome,
        email_sent_at: o.email_sent_at,
        callback_date: o.callback_date,
        refused_at: o.refused_at,
        has_usable_phone: !!cust.phone?.trim(),
        has_usable_email: !!cust.email?.trim(),
        current_email: cust.email,
        intro_email_recipient: o.intro_email_recipient,
      })
  const effectivePatch = emailPatch ?? phonePatch
  const effectiveQueue: OutreachQueue = effectivePatch?.queue ?? o.queue
  const effectiveCallReason: CallReason | null = effectivePatch ? (effectivePatch.call_reason ?? null) : o.call_reason
  const effectiveResearchReason: ResearchReason | null = effectivePatch ? (effectivePatch.research_reason ?? null) : o.research_reason

  // Whether a signed servicing-agent authorization is already on file for this
  // servicing request, so the working screen can reflect it (uploaded vs not).
  // Reuses the one document repository (policy_documents); the authorization is
  // anchored to the request's representative policy with the project scope (or
  // null for the standalone intake path).
  // The signed-in employee as the CALLER for the guided calling scripts: their
  // first name (from the producer source) and the office callback number.
  // Used to fill the opening/voicemail/text/email scripts dynamically.
  const callActor = await resolveCallActor()

  const requestPolicyIds = holdings.filter(h => h.in_request).map(h => h.id)
  let authorizationOnFile = false
  if (requestPolicyIds.length > 0) {
    const anchorPolicyId = [...requestPolicyIds].sort()[0]
    const { data: member } = await supabase
      .from('project_customers')
      .select('project_id')
      .eq('customer_id', customerId)
      .limit(1)
      .maybeSingle()
    const projectId = (member?.project_id as string | undefined) ?? null
    let authQ = supabase
      .from('policy_documents')
      .select('id')
      .eq('customer_id', customerId)
      .eq('policy_id', anchorPolicyId)
      .eq('document_type', SERVICING_AUTHORIZATION_TYPE)
    authQ = projectId ? authQ.eq('project_id', projectId) : authQ.is('project_id', null)
    const { data: authRow } = await authQ.maybeSingle()
    authorizationOnFile = !!authRow
  }

  // Best-available-precision age for the shared Customer Contact Card identity
  // header, reusing the project age logic (exact DOB, else the agreed masked
  // policy DOB, UNKNOWN on conflict). Age only; no DOB is exposed to the client.
  let customerAge: number | null = null
  let customerAgeApproximate = false
  {
    const { data: ageRows } = await supabase.rpc('project_customer_ages', { p_customer_ids: [customerId] })
    const ageRow = (ageRows ?? [])[0] as { age: number | null; is_approximate: boolean } | undefined
    if (ageRow) {
      customerAge = ageRow.age ?? null
      customerAgeApproximate = ageRow.is_approximate === true
    }
  }

  // The texting facts the shared card needs on INITIAL display: the durable Do
  // Not Text opt-out (customers.sms_opt_out) and whether the number on file has
  // a recorded text-delivery failure (the value-scoped text unusable fact,
  // already resolved against the current phone in history.unusableChannels).
  // Attached to the customer so the card shows the correct texting status
  // immediately, not only after an edit.
  const customerForCard = {
    ...cust,
    sms_opt_out: cust.sms_opt_out === true,
    // Seed Text Undeliverable from the SAME customer-wide, value-scoped read the
    // card's own endpoint uses, so the initial render matches what the
    // self-contained card shows after it re-fetches (no flicker, no contradiction
    // with the offered text action).
    text_undeliverable: customerWideUnusable.includes('text'),
    customer_age: customerAge,
    customer_age_approximate: customerAgeApproximate,
  }

  // Every distinct policy number reliably on file for the customer (their
  // service policies plus associated cases, de-duplicated), for the shared
  // Search Gateway look-up. Gathered customer-wide rather than from only this
  // request's holdings, so the research surface shows the same complete set the
  // consolidated Contact Research task does.
  const gatewayPolicyNumbers = await loadGatewayPolicyNumbersForCustomer(supabase, customerId)

  // The situation-specific CALL CONTENT (reason / talk path / mentoring) for the
  // outbound call panel, resolved from the (project type, servicing-onboarding
  // phase) catalog with the caller/customer identity filled. Falls back to the
  // built-in servicing-agent default when the customer is not in a typed project
  // or the catalog has no row, so the panel always has content.
  const callContext = await resolveStewardshipCallContext(supabase, {
    customerId,
    identity: {
      firstName: cust.first_name ?? null,
      senderName: callActor?.first_name ?? null,
      callbackPhone: callActor?.callback_phone ?? null,
    },
  })

  // requires that confirmation.
  return Response.json({
    data: {
      id: o.id,
      // Every distinct policy number on file for the customer (service policies
      // + associated cases, de-duplicated) for the shared Search Gateway block.
      gateway_policy_numbers: gatewayPolicyNumbers,
      // Whether the signed servicing-agent authorization is uploaded/saved for
      // this servicing request (servicing-access working screen).
      authorization_on_file: authorizationOnFile,
      prereview_id: o.prereview_id,
      queue: effectiveQueue,
      call_reason: effectiveCallReason,
      research_reason: effectiveResearchReason,
      last_call_outcome: o.last_call_outcome,
      callback_date: o.callback_date,
      email_sent_at: o.email_sent_at,
      follow_up_due: o.follow_up_due,
      form_received_at: o.form_received_at,
      submitted_at: o.submitted_at,
      carrier_correction: o.carrier_correction,
      form_delivery_method: o.form_delivery_method,
      refused_at: o.refused_at,
      // Customer-verified contact flags now live PERMANENTLY on the customer
      // record (they must survive outreach completion), so they are returned
      // from the joined customer, not the temporary outreach row.
      phone_verified_at: cust.phone_verified_at,
      email_verified_at: cust.email_verified_at,
      address_verified_at: cust.address_verified_at,
      customer: customerForCard,
      source_agency_id: pre.source_agency_id,
      holdings,
      // The available contact actions (call / text / email / postal) and whether
      // Contact Research is needed, decided by ZEN from the real contact facts.
      contact_options: contactOptions,
      // Durable per-method research outcome: which still-missing methods have
      // been researched unsuccessfully, and whether research is still worth
      // recommending at all for this customer. Recorded fact, not inferred.
      research: {
        email_settled: researchSettled.email,
        phone_settled: researchSettled.phone,
        still_recommended: researchStillRecommended,
      },
      // The active 1035 project whose consolidated Contact Research task owns
      // this customer, so the Research Needed task opens that single screen
      // instead of a separate board correction screen. Null when not applicable.
      contact_research_project_id: contactResearchProjectId,
      // Grouped outreach-attempt count and the Nonresponsive recommendation when
      // ZEN has flagged the run (null otherwise). Recommendation only.
      outreach_attempts: history.outreachAttempts,
      call_attempts: history.callAttempts,
      nonresponsive,
      // The display customer history (grouped interactions, newest first) for
      // the working-screen Customer History card. Display only.
      customer_history: customerHistory,
      // Signer identity cannot be determined from durable data.
      signer_identity_known: false,
      // The signed-in employee as the CALLER for the guided calling scripts:
      // first name ("[Employee]") and validated callback number
      // ("[Callback Number]"). Either may be null when not resolvable or the
      // employee has no usable callback number; the workbench then renders the
      // callback-dependent channels as unavailable rather than a placeholder.
      call_actor: callActor,
      // Who is copied on an email to this customer (their LSP and agency, when on
      // file): the one copy rule every prepared customer email applies.
      email_copies: (await loadEmailCopies(supabase, [customerId])).get(customerId) ?? [],
      // The situation-specific call content (why you're calling, the talk path,
      // and the mentoring) for THIS customer's (project type, phase) coordinate.
      // Resolved from the call-context catalog with identity filled; the panel
      // feeds it to the CallMentorCap / TalkPathCard Legos. Built-in default
      // when the coordinate has no catalog row.
      call_context: callContext,
      // Who a reached customer can be booked with when they want to discuss
      // something else (the life review rule: active, life-licensed producers).
      // A failed read is reported, never shown as an empty list.
      ...(await loadAppointmentTeam(supabase)),
    },
  })
}

async function loadAppointmentTeam(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<{ appointment_team: EligiblePerson[] | null; appointment_team_error: string | null }> {
  try {
    return { appointment_team: await loadEligiblePeople(supabase, 'life_review'), appointment_team_error: null }
  } catch (err) {
    console.error('stewardship appointment team read failed:', err)
    return { appointment_team: null, appointment_team_error: 'Could not load who can take the appointment. Reload the page.' }
  }
}

/**
 * PATCH /api/stewardship/[id]
 *
 * Apply a workflow transition. Body: { action: OutreachAction }. The transition
 * rules live in src/lib/stewardship/queues.ts; this route validates the action
 * against the current state, persists the resulting patch, and performs the
 * durable side effects:
 *   - research-found email/phone persists the actual contact value on the
 *     customer (field-level, never overwriting the other fact);
 *   - form-sent stamps sa_form_sent_at on the request policies;
 *   - carrier-confirmed sets sa_status = 'confirmed' on the ONE named request
 *     policy (never the others), then ends outreach by deleting the
 *     stewardship_outreach row ONLY when every request policy is confirmed. While
 *     any request policy still needs access, the item stays in waiting-for-carrier
 *     and remains actionable. The open customer_prereview is left for the later
 *     documentation layer.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  const { id } = await params

  let body: { action?: OutreachAction & { email?: string; phone?: string; note?: string | null; follow_up_label?: string | null } }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const action = body.action
  if (!action?.type) {
    return Response.json({ error: 'action is required' }, { status: 400 })
  }

  const supabase = createAdminClient()

  const { data: current, error: readErr } = await supabase
    .from('stewardship_outreach')
    .select(`${OUTREACH_COLUMNS}, customer_prereviews!inner ( customer_id, created_at, customers!inner ( phone, email ) )`)
    .eq('id', id)
    .single()
  if (readErr || !current) {
    return Response.json({ error: 'Outreach item not found' }, { status: 404 })
  }

  const row = current as unknown as OutreachRow & {
    customer_prereviews: {
      customer_id: string
      created_at: string
      customers: { phone: string | null; email: string | null }
    }
  }
  const customerId = row.customer_prereviews.customer_id
  const runSince = row.customer_prereviews.created_at

  // ── research-found: persist the actual contact value BEFORE routing ─────────
  // Field-level: write only the found fact, never overwrite the other. Refuse
  // to advance on a blank value.
  if (action.type === 'research-found' && (action.found === 'email' || action.found === 'phone')) {
    const raw = action.found === 'email' ? body.action?.email : body.action?.phone
    // Run the found value through the shared contact-input normalization, the
    // same rules the forms and the CustomerContactCard route apply, so a value
    // that reaches the customer record here is canonical and validated. An
    // unusable value is refused and nothing is written or routed.
    const r = action.found === 'email'
      ? normalizeEmailInput(typeof raw === 'string' ? raw : null)
      : normalizePhoneInput(typeof raw === 'string' ? raw : null)
    if (r.status !== 'valid' || !r.value) {
      return Response.json(
        { error: r.reason ?? `A usable ${action.found} value is required to route this customer forward` },
        { status: 400 },
      )
    }

    // Write only the found method, never overwriting the other, and clear that
    // field's prior customer-verification on a real change — the same contract
    // the shared CustomerContactCard route applies. A confirmed value that is
    // then changed is no longer the value the customer confirmed.
    const existing = action.found === 'email'
      ? row.customer_prereviews.customers?.email ?? null
      : row.customer_prereviews.customers?.phone ?? null
    const changed = (r.value ?? null) !== (existing ?? null)
    const field: Record<string, string | null> = action.found === 'email'
      ? { email: r.value }
      : { phone: r.value }
    if (changed) {
      field[action.found === 'email' ? 'email_verified_at' : 'phone_verified_at'] = null
    }
    const { error: custErr } = await supabase
      .from('customers')
      .update(field)
      .eq('id', customerId)
    if (custErr) {
      console.error('stewardship research contact persist error:', custErr)
      return Response.json({ error: custErr.message }, { status: 500 })
    }
  }

  // ── research-found 'nothing': RECORD the unsuccessful research durably ──────
  // Previously a no-op that left no trace, so the same research was recommended
  // again on every pass. Now it records, PER MISSING METHOD, that research was
  // completed with nothing usable found (who + when), as an ordinary
  // case_touches row with a stable marker. Only the method(s) STILL MISSING are
  // recorded — a method already on file is not "researched unsuccessfully". The
  // recommendation surfaces read this fact to stop re-recommending a settled
  // method, while a found value or a deliberate re-research re-opens it. The
  // workflow transition stays a no-op (the customer remains in Research Needed;
  // nothing is auto-closed).
  if (action.type === 'research-found' && action.found === 'nothing') {
    // The board records only the email/phone outreach path it researches; the
    // mailing address is researched on the Contact Research surface, so it is
    // excluded from the board's "nothing found" record.
    const missing = contactMethodsStillMissing({
      email: row.customer_prereviews.customers?.email ?? null,
      phone: row.customer_prereviews.customers?.phone ?? null,
    }).filter((m) => m !== 'address')
    if (missing.length > 0) {
      const touchedBy = await resolveEmployeeName(supabase)
      const rows = buildResearchTouchRows(customerId, missing, touchedBy)
      const { error: researchErr } = await supabase.from('case_touches').insert(rows)
      if (researchErr) {
        console.error('stewardship research-nothing record error:', researchErr)
        return Response.json(
          { error: 'Could not record the research outcome; please try again.' },
          { status: 500 },
        )
      }
    }
  }

  // ── verify-contact: persist the customer's confirmation ON THE CUSTOMER ─────
  // The verification timestamp is durable customer-record truth and must survive
  // the end of outreach, so it is written to customers (not the temporary
  // outreach row). The pure transition only validated the field; here we stamp
  // or clear the matching customers column.
  if (action.type === 'verify-contact') {
    const ts = action.verified ? new Date().toISOString() : null
    const col =
      action.field === 'phone'   ? 'phone_verified_at' :
      action.field === 'email'   ? 'email_verified_at' :
      'address_verified_at'
    const { error: vErr } = await supabase
      .from('customers')
      .update({ [col]: ts })
      .eq('id', customerId)
    if (vErr) {
      console.error('stewardship verify-contact persist error:', vErr)
      return Response.json({ error: vErr.message }, { status: 500 })
    }
  }

  const state: OutreachState = {
    queue: row.queue,
    call_reason: row.call_reason,
    research_reason: row.research_reason,
    last_call_outcome: row.last_call_outcome,
    callback_date: row.callback_date,
    email_sent_at: row.email_sent_at,
    intro_email_recipient: row.intro_email_recipient,
    follow_up_due: row.follow_up_due,
    form_received_at: row.form_received_at,
    submitted_at: row.submitted_at,
    carrier_correction: row.carrier_correction,
    form_delivery_method: row.form_delivery_method,
    refused_at: row.refused_at,
    has_usable_phone: !!row.customer_prereviews.customers?.phone?.trim(),
  }

  // ── Cadence: resolve the next automatic CALL date from the attempt history ──
  // The escalating call cadence (24h, 24h, 2d, 3d, then every 6 business days
  // rotating weekdays) is deterministic time-math, so it is computed HERE (the
  // TypeScript/normalization half of the GoRules division of labor) and passed
  // into the pure transition as next_call_date. ZEN is not involved in the
  // day-math. The resolved date honors a customer-promised callback and an
  // employee override over the computed cadence.
  //
  //   - email-sent: the first call is due 24h after the intro email -> cadence
  //     with zero prior unsuccessful call attempts.
  //   - call-outcome / voicemail: the NEXT call is scheduled from the prior
  //     unsuccessful call attempts PLUS this voicemail (the current attempt is
  //     logged as a touch after the transition, so it is not yet in history).
  // Does this action schedule the NEXT automatic call? email-sent (first call
  // 24h later), a voicemail call-outcome, and a record-attempt that is an
  // unsuccessful non-reaching attempt (voicemail call, or a no-call attempt on a
  // call-flow item) all do. For those we resolve the cadence date up front.
  // An intro authorization email sent via a record-attempt (email channel from
  // Ready to Email) schedules the first call 24h later, exactly like email-sent.
  const attemptIsIntroEmail =
    action.type === 'record-attempt' &&
    !action.call &&
    row.queue === 'ready-to-email' &&
    action.email === 'touch'
  const attemptSchedulesCall =
    action.type === 'record-attempt' &&
    // A reached/callback/bad-number/not-interested attempt does NOT roll the
    // call cadence (reached advances; callback sets its own date; bad-number and
    // not-interested leave the call flow). Only a voicemail call, a no-call
    // record-only attempt still in the call flow, or the intro-email attempt
    // schedules the next call.
    (action.call === 'voicemail' ||
      attemptIsIntroEmail ||
      (!action.call && (row.queue === 'ready-to-call' || row.queue === 'waiting-for-response')))

  let actionForTransition: typeof action = action
  if (
    action.type === 'email-sent' ||
    (action.type === 'call-outcome' && action.outcome === 'voicemail') ||
    attemptSchedulesCall
  ) {
    const actorTimeZone = await getActorTimeZone()
    const history = await getAttemptHistory(supabase, customerId, actorTimeZone, { since: runSince })
    // The cadence index is how many unsuccessful CALL attempts precede the next
    // call:
    //   - email-sent: pre-call baseline, 0 prior calls -> next call in 24h.
    //   - a voicemail call (call-outcome or record-attempt call='voicemail'):
    //     this attempt added a call, so the next call is scheduled from
    //     callAttempts + 1.
    //   - a no-call record-only attempt (email/text only) on a call-flow item:
    //     no new call was placed, so the next call still uses callAttempts.
    const madeCallThisAttempt =
      (action.type === 'call-outcome' && action.outcome === 'voicemail') ||
      (action.type === 'record-attempt' && action.call === 'voicemail')
    const priorUnsuccessfulAttempts =
      action.type === 'email-sent' || attemptIsIntroEmail
        ? 0 // first call is due 24h after the introductory email
        : history.callAttempts + (madeCallThisAttempt ? 1 : 0)
    const resolved = resolveNextCallDate({
      priorUnsuccessfulAttempts,
      actorTimeZone,
      // A customer-promised callback and an employee override take precedence;
      // this scheduling path is only reached for non-callback attempts, so none
      // applies here (a callback outcome sets callback_date in the transition).
      promisedCallbackDate: null,
      employeeOverrideDate: null,
    })
    actionForTransition = { ...action, next_call_date: resolved.date }
  }

  // Callability gate (replaces the old stored-queue restriction on calling):
  // a call outcome or a call within a coordinated attempt requires a usable
  // phone on file, NOT a particular stored queue. This is what lets an employee
  // call a callable customer who happens to sit in Ready to Email, while still
  // refusing a call when there is genuinely no number to dial.
  const placesCall =
    action.type === 'call-outcome' ||
    (action.type === 'record-attempt' && !!action.call)
  if (placesCall && !row.customer_prereviews.customers?.phone?.trim()) {
    return Response.json(
      { error: 'This customer has no usable phone on file. Use Contact Research to find one.' },
      { status: 409 },
    )
  }

  const result = applyAction(state, actionForTransition)
  if (result.error) {
    return Response.json({ error: result.error }, { status: 409 })
  }

  // form-sent stamps sa_form_sent_at on the request policies (servicing-agent
  // status lives on service_policies). Do this before the outreach patch.
  if (action.type === 'form-sent') {
    const { data: links } = await supabase
      .from('stewardship_outreach_policies')
      .select('policy_id')
      .eq('outreach_id', id)
    const policyIds = (links ?? []).map((l: { policy_id: string }) => l.policy_id)
    if (policyIds.length > 0) {
      await supabase
        .from('service_policies')
        .update({ sa_form_sent_at: new Date().toISOString() })
        .in('id', policyIds)
    }
  }

  // Record call outcomes in customer history. Every recorded call outcome
  // becomes a durable touch (call or voicemail) so the customer's history shows
  // the contact attempts the onboarding workflow made. Attribution is
  // best-effort; a failed touch log must never block the workflow transition.
  if (action.type === 'call-outcome') {
    const outcome = action.outcome
    // The PLACED CALL is always a 'call' touch. A 'voicemail' outcome here is the
    // no-answer outcome that drives cadence; this older board path records only
    // the call channel and never a separate voicemail-left fact, so it must read
    // as a no-answer call, not a voicemail. The guided workbench (record-attempt)
    // is where an actual voicemail-left is recorded as its own voicemail touch.
    const touchType = 'call'
    const outcomeLabel: Record<CallOutcome, string> = {
      reached: 'Spoke with customer.',
      voicemail: 'Call attempt.',
      'bad-number': 'Called customer. Number is not working. Customer referred to Contact Research.',
      'not-interested': 'Spoke with customer. Customer declined servicing-agent authorization. Further outreach stopped unless deliberately reopened.',
      callback: `Spoke with customer. Customer requested a callback${action.callback_date ? ` on ${action.callback_date}` : ''}.`,
    }
    const outcomeNote = typeof action.note === 'string' ? action.note.trim() : ''
    const touchedBy = await resolveEmployeeName(supabase)
    // Carry the per-channel outcome marker so the attempt history reads this
    // touch correctly: a bad number marks the phone channel UNUSABLE (it cannot
    // deliver), a voicemail is an ordinary non-response (not a reached touch),
    // and other recorded outcomes read as a completed call touch. This never
    // influences cadence/timing (IPF Decision Engine Boundary); it feeds
    // attempt counting and contact-method usability only.
    // reached / callback / not-interested all mean the customer was REACHED, so
    // the attempt is successful and excluded from the unsuccessful total. A bad
    // number is an unusable channel; a voicemail is an ordinary non-response.
    const outcomeMarker =
      // A bad number marks the SPECIFIC phone unusable (value-scoped), so a later
      // replacement number restores callability instead of inheriting the old
      // failure. The failed value is the phone on file at the moment of the call.
      outcome === 'bad-number' ? buildUnusableMarker('call', row.customer_prereviews.customers?.phone ?? null) :
      outcome === 'voicemail'  ? OUTCOME_MARKERS.no_contact :
      (outcome === 'reached' || outcome === 'callback' || outcome === 'not-interested') ? REACHED_MARKER :
      ''
    const callNoteBase = `Servicing-agent onboarding call: ${outcomeLabel[outcome]}`
    const callNote = outcomeNote ? `${callNoteBase} ${outcomeNote}` : callNoteBase
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  touchType,
        notes:       outcomeMarker ? `${callNote} ${outcomeMarker}` : callNote,
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      // Non-fatal: the workflow transition still proceeds. Log for visibility.
      console.error('stewardship call-outcome touch log error:', touchErr)
    }
  }

  // record-attempt: ONE coordinated multi-channel attempt (IPF grouping). Write
  // the individual channel outcomes as separate case_touches rows at a SHARED
  // timestamp so they group into exactly one attempt, each preserving its own
  // outcome. The workflow transition was already applied above from the call
  // outcome; this records the attempt's history without the employee recording
  // anything twice. Outcome markers carry per-channel usability/no-contact so
  // attempt counting and contact-method usability read correctly; markers never
  // influence cadence/timing.
  if (action.type === 'record-attempt') {
    const touchedBy = await resolveEmployeeName(supabase)
    const attemptAt = new Date().toISOString()
    // The optional employee Call Notes, saved WITH this interaction (appended to
    // the recorded CALL touch), never as a separate history entry. Empty = none.
    const attemptNote = typeof action.note === 'string' ? action.note.trim() : ''

    // A 'voicemail' call outcome is the no-answer outcome that schedules the
    // next call. Whether a voicemail was ACTUALLY left is a separate fact,
    // signalled by the voicemail CHANNEL touch in this same attempt; the call
    // sentence must never claim a voicemail that was not left.
    const voicemailLeft = action.voicemail === 'touch'
    // Reached, wants to discuss something else, booked with a producer.
    const divertLabel =
      typeof action.divert_label === 'string'
        ? action.divert_label.replace(/[.\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
        : ''
    const callbackLabel =
      typeof action.callback_label === 'string'
        ? action.callback_label.replace(/[.\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
        : ''
    const callLabel: Record<CallOutcome, string> = {
      reached: 'Spoke with customer.',
      // A didn't-reach call leads with "Call attempt" — an attempted outbound
      // call — never "No answer". Whether a voicemail was left is carried by the
      // separate voicemail CHANNEL touch, not asserted in the call sentence.
      voicemail: voicemailLeft
        ? 'Call attempt. Voicemail left.'
        : 'Call attempt.',
      'bad-number': 'Call attempt. Number is not working. Customer referred to Contact Research.',
      'not-interested': 'Spoke with customer. Customer declined servicing-agent authorization. Further outreach stopped unless deliberately reopened.',
      // The time as the customer gave it ("12/22/2026 · any time", "Any day ·
      // 12–3") when the screen sent one; otherwise the due date. Periods are
      // removed so the history reader can tell where the sentence ends.
      callback: divertLabel
        ? `Spoke with customer. Wants to discuss something else. Appointment set ${divertLabel}.`
        : callbackLabel
        ? `Spoke with customer. Customer requested a callback: ${callbackLabel}.`
        : `Spoke with customer. Customer requested a callback${action.callback_date ? ` on ${action.callback_date}` : ''}.`,
    }
    // Map a non-call channel outcome to its stored note marker. An 'unusable'
    // outcome is VALUE-SCOPED: it records the specific failed value (the email
    // on file for email; the phone on file for voicemail/text) so replacing that
    // value later restores eligibility. Postal carries the bare marker (postal
    // is not an email/phone contact channel for usability).
    const curEmail = row.customer_prereviews.customers?.email ?? null
    const curPhone = row.customer_prereviews.customers?.phone ?? null
    const markerFor = (
      channel: 'voicemail' | 'text' | 'email' | 'postal',
      o: 'touch' | 'no_contact' | 'unusable' | null | undefined,
    ): string => {
      if (o === 'no_contact') return OUTCOME_MARKERS.no_contact
      if (o !== 'unusable') return '' // 'touch' (or absent): completed touch, no marker
      if (channel === 'email') return buildUnusableMarker('email', curEmail)
      if (channel === 'voicemail' || channel === 'text') return buildUnusableMarker(channel, curPhone)
      return OUTCOME_MARKERS.unusable // postal: bare marker
    }

    const rows: Array<{
      customer_id: string; case_id: null; touch_type: string; notes: string; touched_at: string; touched_by: string | null
    }> = []

    // The call channel, when a call was placed in this attempt. The PLACED CALL
    // is always recorded as a 'call' touch — including the no-answer outcome the
    // workbench sends as call:'voicemail'. That CallOutcome drives the call
    // cadence (the queue reducer schedules the next attempt), but it does NOT
    // mean a voicemail was left: a voicemail is a SEPARATE 'voicemail' channel
    // touch recorded below only when one actually was. Storing the unanswered
    // call as 'call' keeps the history honest (a call, not a voicemail) while
    // the cadence is unchanged, and it no longer fabricates a voicemail touch.
    if (action.call) {
      const callMarker =
        action.call === 'bad-number' ? buildUnusableMarker('call', curPhone) :
        action.call === 'voicemail'  ? OUTCOME_MARKERS.no_contact :
        (action.call === 'reached' || action.call === 'callback' || action.call === 'not-interested') ? REACHED_MARKER :
        ''
      // Structure: [system sentence] [employee note] [marker]. The employee note
      // sits between so cleanHistoryNote recovers it as the operator's own words
      // and the attempt carries the note without a separate history entry.
      const base = `Servicing-agent onboarding call: ${callLabel[action.call]}`
      const withNote = attemptNote ? `${base} ${attemptNote}` : base
      rows.push({
        customer_id: customerId, case_id: null, touch_type: 'call',
        notes: callMarker ? `${withNote} ${callMarker}` : withNote,
        touched_at: attemptAt, touched_by: touchedBy,
      })
    }

    // The non-call channels actually used in this attempt (absent = not offered).
    const channelSpecs: Array<{ key: 'voicemail' | 'text' | 'email' | 'postal'; touchType: string; verb: string }> = [
      { key: 'voicemail', touchType: 'voicemail', verb: 'voicemail' },
      { key: 'text',      touchType: 'text',      verb: 'text' },
      { key: 'email',     touchType: 'email',     verb: 'email' },
      { key: 'postal',    touchType: 'postal',    verb: 'postal' },
    ]
    for (const spec of channelSpecs) {
      const outcome = action[spec.key]
      if (outcome == null) continue // channel not offered on this attempt
      const marker = markerFor(spec.key, outcome)
      const base = `Servicing-agent onboarding ${spec.verb}.`
      rows.push({
        customer_id: customerId, case_id: null, touch_type: spec.touchType,
        notes: marker ? `${base} ${marker}` : base,
        touched_at: attemptAt, touched_by: touchedBy,
      })
    }

    if (rows.length > 0) {
      const { error: touchErr } = await supabase.from('case_touches').insert(rows)
      if (touchErr) {
        // The grouping IS the required attempt history for this coordinated
        // attempt, and the attempt also advances workflow progress / cadence.
        // If the history fails to save we must NOT silently advance the
        // workflow: abort before the patch persists so the attempt can be
        // retried as a whole. This is the one place a touch-log failure is
        // fatal, precisely because the attempt and its history are one unit.
        console.error('stewardship record-attempt touch log error:', touchErr)
        return Response.json(
          { error: 'Could not save the attempt history. Nothing was changed; please try recording the attempt again.' },
          { status: 500 },
        )
      }
    }
  }

  // Bad Number clears the failed phone from the active contact record. The
  // call-outcome and record-attempt branches above have already preserved the
  // failed number and the outcome in customer history via the value-scoped
  // unusable marker ([channel-unusable:<digits>]), so clearing here loses
  // nothing — the history still holds exactly what was dialed and why it failed.
  //
  // This is the write the design assumed but the route omitted. Without it the
  // bad number stays on customers.phone, which (a) keeps the value-scoped
  // unusable comparison pinned to the still-present failed digits so a
  // replacement never self-restores eligibility, and (b) keeps research-record's
  // raw present(phone) check seeing a phone, so "no replacement found" can never
  // settle the method and stop recommending it. Nulling the field makes both
  // subsystems agree the phone is genuinely missing: Contact Research recommends
  // it, a found number restores calling eligibility with no stale state, and an
  // unsuccessful research outcome correctly suppresses the recommendation.
  //
  // Guarded three ways: (1) a bad number was actually recorded; (2) the
  // transition actually routed the customer to Research Needed — in a
  // waiting-for-form / waiting-for-carrier stage a bad-number is a CHASE that
  // preserves the stage (callOutcomeInStage returns no queue change), and we
  // must NOT strip the phone there; and (3) the number on file still matches the
  // one recorded as bad, so a replacement a concurrent edit already saved is
  // never overwritten. The verification stamp is cleared with it, mirroring the
  // research-found write's change contract.
  const recordedBadNumber =
    (action.type === 'call-outcome' && action.outcome === 'bad-number') ||
    (action.type === 'record-attempt' && action.call === 'bad-number')
  const routedToResearch = result.patch.queue === 'research-needed'
  if (recordedBadNumber && routedToResearch) {
    const badPhone = row.customer_prereviews.customers?.phone ?? null
    if (badPhone && badPhone.trim().length > 0) {
      const { error: clearErr } = await supabase
        .from('customers')
        .update({ phone: null, phone_verified_at: null })
        .eq('id', customerId)
        .eq('phone', badPhone)
      if (clearErr) {
        // Non-fatal: the history and the research-needed routing already stand.
        // Log for visibility; the customer still surfaces in Contact Research via
        // the value-scoped unusable fold even if the clear did not land.
        console.error('stewardship bad-number phone clear error:', clearErr)
      }
    }
  }

  // Email Undeliverable retires the failed address from active contact info, the
  // same way the Contact Card does. The record-attempt branch above already
  // PRESERVED the failed address and the outcome in Customer History via the
  // value-scoped unusable marker ([channel-unusable:<email>]), so nothing is
  // lost by clearing — and because that marker is the history record, we do NOT
  // write a second entry here (that would duplicate the record).
  //
  // This was the write the outreach route omitted: without it the bounced
  // address stays on customers.email as if usable and email_availability never
  // becomes 'undeliverable', so the Contact Card keeps showing the dead address.
  // retireUndeliverableEmail nulls the address + verification and sets
  // email_availability = 'undeliverable', which the card's display resolver
  // reflects immediately.
  //
  // Unlike the bad-number clear this is NOT gated on a queue transition: an
  // undeliverable address is a customer-record fact that is correct to retire
  // from any stage (it routes no queue, closes no case, and never regresses
  // Waiting for Form / Waiting for Carrier progress). It is still guarded on the
  // still-matching failed value inside the helper (.eq('email', failedEmail)),
  // so a replacement email entered after the failure is never overwritten. A
  // usable replacement restores normal availability via the shared contact
  // route's email-save path.
  if (action.type === 'record-attempt' && action.email === 'unusable') {
    await retireUndeliverableEmail(
      supabase,
      customerId,
      row.customer_prereviews.customers?.email ?? null,
    )
  }

  // Record the servicing-agent form being sent to the customer (from a reached
  // call or from the waiting-for-response engagement path). The ready-to-email
  // path records its own email touch separately below.
  if (action.type === 'form-sent') {
    const touchedBy = await resolveEmployeeName(supabase)
    const touchedAt = new Date().toISOString()
    const isPostal = row.form_delivery_method === 'postal'
    const method = isPostal ? 'by postal mail' : 'by email'
    const alreadyHeld = action.alreadyHeld === true
    const formNote = typeof action.note === 'string' ? action.note.trim() : ''

    // The guided "Agreed to authorize" completion records the reached call as
    // part of THIS single action (not earlier, on decision selection). Write the
    // reached call touch here, identical to the record-attempt reached touch, so
    // customer history is unchanged — and only when the customer is not already
    // recorded reached, so re-sending the form never duplicates it. The reducer
    // set last_call_outcome='reached' in the same patch; the engagement marker
    // below keys off action.reached so engagement is stamped here too.
    const recordReached = action.reached === true && row.last_call_outcome !== 'reached'
    const touchRows: Array<{
      customer_id: string; case_id: null; touch_type: string; notes: string; touched_at: string; touched_by: string | null
    }> = []
    if (recordReached) {
      touchRows.push({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'call',
        notes:       `Servicing-agent onboarding call: Spoke with customer. ${REACHED_MARKER}`,
        touched_at:  touchedAt,
        touched_by:  touchedBy,
      })
    }
    // The agreed-to-authorize completion: the form touch carries the full
    // required sentence for this interaction (it is the touch that knows the
    // delivery method). When recorded together with the reached call at the same
    // instant they group into one interaction, and this sentence is the one the
    // history displays. The email/postal phrasing is matched centrally in
    // customer-history.ts so the displayed description reads exactly this.
    // When the customer ALREADY has the form (it rode the introductory email),
    // nothing is sent — the interaction is the agreement to sign and return what
    // they have. The recorded sentence says exactly that rather than a
    // fictitious "emailed/mailed", so customer history is accurate.
    const formSentence = alreadyHeld
      ? 'Spoke with customer. Customer agreed to authorize our office as servicing agent. Customer already has the authorization form and agreed to sign and return it. Awaiting signed authorization.'
      : isPostal
        ? 'Spoke with customer. Customer agreed to authorize our office as servicing agent. Authorization form sent by postal mail. Awaiting signed authorization.'
        : 'Spoke with customer. Customer agreed to authorize our office as servicing agent. Authorization form emailed. Awaiting signed authorization.'
    const formBase = alreadyHeld
      ? 'Customer already has the servicing-agent authorization form and agreed to sign and return it.'
      : `Servicing-agent authorization form sent to the customer ${method}.`
    // When the form send carries the reached completion, the required sentence
    // describes the whole interaction; otherwise (a re-send with no reached
    // completion) keep the plain form-sent sentence. The employee note, if any,
    // is appended so it is preserved as the operator's own words.
    const formSystem = recordReached ? formSentence : formBase
    touchRows.push({
      customer_id: customerId,
      case_id:     null,
      touch_type:  isPostal ? 'postal' : 'email',
      notes:       formNote ? `${formSystem} ${formNote}` : formSystem,
      touched_at:  touchedAt,
      touched_by:  touchedBy,
    })
    const { error: touchErr } = await supabase.from('case_touches').insert(touchRows)
    if (touchErr) {
      // When this action carries the reached completion, its history (reached +
      // form sent) is required and must not silently vanish, so surface a retry
      // rather than claim success. The queue patch has not persisted yet (it is
      // written after this block), so a retry re-runs the whole completion.
      console.error('stewardship form-sent touch log error:', touchErr)
      if (recordReached) {
        return Response.json(
          { error: 'Could not save the call history. Nothing was changed; please try again.' },
          { status: 500 },
        )
      }
    }
  }

  // form-received: the signed authorization came back and receipt is being
  // recorded (the servicing-access working screen's first step, or the board's
  // Waiting-for-Form receipt). Record the RECEIPT in Customer History so it is
  // logged automatically. Best-effort attribution; never blocks the transition.
  if (action.type === 'form-received') {
    const touchedBy = await resolveEmployeeName(supabase)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'email', // inbound return (a scan/email is the usual channel)
        notes:       withEmployeeNote('Signed servicing-agent authorization received.', action.note),
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship form-received touch log error:', touchErr)
    }
  }

  // submit-to-carrier: the signed authorization was submitted to the carrier
  // (the servicing-access working screen's Email Sent step, or the board's
  // Submit action). Record the SUBMISSION in Customer History automatically so
  // the carrier hand-off is logged. Best-effort; never blocks the transition.
  if (action.type === 'submit-to-carrier') {
    const touchedBy = await resolveEmployeeName(supabase)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'email', // the authorization is emailed to the carrier
        notes:       withEmployeeNote('Signed servicing-agent authorization submitted to the carrier for processing.', action.note),
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship submit-to-carrier touch log error:', touchErr)
    }
  }

  // form-returned: the signed form came back on its own after the intro email.
  // Record the RECEIPT only — never a fictitious second mailing/send.
  if (action.type === 'form-returned') {
    const touchedBy = await resolveEmployeeName(supabase)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'email', // inbound return (scan/email is the usual channel)
        notes:       withEmployeeNote('Signed servicing-agent form returned by the customer (no re-send; the form went with the introductory email).', action.note),
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship form-returned touch log error:', touchErr)
    }
  }

  // record-follow-up: a chase on a waiting item (signature or carrier). Log it
  // and let the state machine roll the next follow-up date forward.
  if (action.type === 'record-follow-up') {
    const touchedBy = await resolveEmployeeName(supabase)
    const what = state.queue === 'waiting-for-carrier'
      ? 'Followed up with the carrier on servicing-agent confirmation (still outstanding).'
      : 'Followed up with the customer on the outstanding signed form (not yet returned).'
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'call',
        notes:       withEmployeeNote(`Servicing-agent onboarding follow-up: ${what}`, action.note),
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship record-follow-up touch log error:', touchErr)
    }
  }

  // set-follow-up: a follow-up commitment recorded directly from an active
  // Customer Interaction conversation (no call placed). Log the commitment to
  // Customer History so the promised follow-up is visible in the record. The
  // stage (awaiting signature vs pre-authorization) is reflected in the note so
  // the history reads correctly either way. Best-effort; never blocks.
  if (action.type === 'set-follow-up') {
    const touchedBy = await resolveEmployeeName(supabase)
    const awaitingSignature = state.queue === 'waiting-for-form' && state.form_received_at == null
    // The follow-up as the worker gave it (an exact time, days and bands, or any
    // time) when supplied, so history says WHEN; otherwise the bare date.
    const givenWhen = typeof action.follow_up_label === 'string'
      ? action.follow_up_label.replace(/[.\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
      : ''
    const whenText = givenWhen || action.follow_up_date
    const what = awaitingSignature
      ? `Follow-up scheduled on the outstanding signed authorization for ${whenText}.`
      : `Follow-up with the customer scheduled for ${whenText}.`
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        // A scheduled follow-up is a WORKFLOW MILESTONE, not a telephone call.
        // Recorded under the 'workflow' type so Customer History shows it as a
        // milestone rather than fabricating a phone call that did not happen.
        touch_type:  'workflow',
        notes:       withEmployeeNote(`Customer interaction follow-up: ${what}`, action.note),
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship set-follow-up touch log error:', touchErr)
    }
  }

  // complete-follow-up: the promised follow-up was carried out and no further
  // one is scheduled yet, so it stops appearing overdue. Log the completion to
  // Customer History. Best-effort; never blocks.
  if (action.type === 'complete-follow-up') {
    const touchedBy = await resolveEmployeeName(supabase)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        // A completed follow-up is a WORKFLOW MILESTONE, not a telephone call.
        touch_type:  'workflow',
        notes:       'Customer interaction follow-up completed; no further follow-up scheduled yet.',
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship complete-follow-up touch log error:', touchErr)
    }
  }

  // carrier-correction: the carrier asked for something before it will confirm.
  // Log what they asked for so the request is in the customer's history, not
  // only on the working row (which a confirmation clears). Best-effort.
  if (action.type === 'carrier-correction') {
    const touchedBy = await resolveEmployeeName(supabase)
    const asked = cleanEmployeeNote(action.note)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'workflow',
        notes:       asked ? `Carrier requested a correction: ${asked}` : 'Carrier requested a correction.',
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship carrier-correction touch log error:', touchErr)
    }
  }

  // refuse: an explicit, channel-agnostic customer refusal. Log it to Customer
  // History so the record shows outreach was stopped at the customer's request.
  // Best-effort; never blocks.
  if (action.type === 'refuse') {
    const touchedBy = await resolveEmployeeName(supabase)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        // A recorded refusal is a WORKFLOW MILESTONE, not a telephone call: the
        // refusal may have come by email or text. Recorded under 'workflow' so
        // Customer History does not misrepresent it as a phone call.
        touch_type:  'workflow',
        notes:       withEmployeeNote('Customer declined. Outreach stopped until deliberately reopened.', action.note),
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship refuse touch log error:', touchErr)
    }
  }

  // reopen: a refused item was deliberately reopened for further outreach.
  if (action.type === 'reopen') {
    const touchedBy = await resolveEmployeeName(supabase)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  'call',
        notes:       'Servicing-agent onboarding reopened after a prior refusal.',
        touched_at:  new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      console.error('stewardship reopen touch log error:', touchErr)
    }
  }

  // carrier-confirmed: confirm servicing access on the ONE named request policy,
  // then end outreach only once EVERY request policy is confirmed. The open
  // customer_prereview remains (decision still null) for the documentation
  // layer. "Out of outreach" stays derivable: no stewardship_outreach row.
  if (result.confirmPolicyId) {
    // The policy must belong to THIS outreach's request set (a confirmation can
    // only apply to a policy actually in the servicing request). This also
    // guards against confirming a policy from a different customer/outreach.
    const { data: links } = await supabase
      .from('stewardship_outreach_policies')
      .select('policy_id')
      .eq('outreach_id', id)
    const requestPolicyIds = (links ?? []).map((l: { policy_id: string }) => l.policy_id)
    if (!requestPolicyIds.includes(result.confirmPolicyId)) {
      return Response.json(
        { error: 'That policy is not part of this servicing request.' },
        { status: 409 },
      )
    }

    // Confirm exactly this one policy. Scoped by id AND customer_id so a stray
    // id can never confirm another customer's policy. The other request
    // policies are left untouched — their statuses are independent.
    const { error: saErr } = await supabase
      .from('service_policies')
      .update({ sa_status: 'confirmed' })
      .eq('id', result.confirmPolicyId)
      .eq('customer_id', customerId)
    if (saErr) {
      console.error('stewardship carrier-confirm sa_status update error:', saErr)
      return Response.json(
        { error: 'Could not update servicing status; the item was left in Waiting for Carrier.' },
        { status: 500 },
      )
    }

    // Record the carrier's per-policy confirmation in Customer History so each
    // servicing-access confirmation is logged automatically. Best-effort; never
    // blocks the confirmation. The policy number makes the entry readable.
    {
      const { data: confirmedPolicy } = await supabase
        .from('service_policies')
        .select('policy_number')
        .eq('id', result.confirmPolicyId)
        .maybeSingle()
      const policyNumber = (confirmedPolicy as { policy_number: string } | null)?.policy_number ?? null
      const touchedBy = await resolveEmployeeName(supabase)
      const { error: touchErr } = await supabase
        .from('case_touches')
        .insert({
          customer_id: customerId,
          case_id:     null,
          touch_type:  'call', // carrier confirmation is an inbound/attributed event
          notes:       withEmployeeNote(
            policyNumber
              ? `Carrier confirmed servicing access on policy ${policyNumber}.`
              : 'Carrier confirmed servicing access on a request policy.',
            action.note,
          ),
          touched_at:  new Date().toISOString(),
          touched_by:  touchedBy,
        })
      if (touchErr) {
        console.error('stewardship carrier-confirm touch log error:', touchErr)
      }
    }

    // NOTE: promotion and the Initial Analysis handoff happen ONLY when the
    // WHOLE onboarding completes (every request policy confirmed), not on this
    // single per-policy confirmation. See the allConfirmed branch below.

    // Persist the outreach patch (clears any standing correction note). Keep the
    // item in waiting-for-carrier; it stays actionable for the remaining
    // policies. Done before deciding completion so a correction note never
    // lingers on a still-open item.
    if (Object.keys(result.patch).length > 0) {
      const { error: updErr } = await supabase
        .from('stewardship_outreach')
        .update(result.patch)
        .eq('id', id)
      if (updErr) {
        console.error('stewardship carrier-confirm patch error:', updErr)
        return Response.json({ error: updErr.message }, { status: 500 })
      }
    }

    // Re-read the request policies' live statuses to decide completion. Outreach
    // is finished only when every request policy — term and permanent alike — is
    // confirmed. (The 1035 review goes to determination independently once
    // the permanent policies are confirmed; it does not wait on term policies.)
    const { data: statusRows, error: statusErr } = await supabase
      .from('service_policies')
      .select('id, sa_status')
      .in('id', requestPolicyIds)
    if (statusErr) {
      console.error('stewardship carrier-confirm status re-read error:', statusErr)
      return Response.json({ error: statusErr.message }, { status: 500 })
    }
    const allConfirmed =
      requestPolicyIds.length > 0 &&
      (statusRows ?? []).length === requestPolicyIds.length &&
      (statusRows ?? []).every((p: { sa_status: string | null }) => p.sa_status === 'confirmed')

    if (allConfirmed) {
      // Every request policy is confirmed — the servicing-agent onboarding run
      // is COMPLETE. This single point is where completion-triggered effects
      // fire (never on an earlier per-policy confirmation):
      //
      //   1. Record the durable completion marker on the pre-review. This is the
      //      honest, non-derivable signal of "this onboarding completed"; it is
      //      NOT inferred from sa_status later, and it survives deleting the
      //      outreach row and its request-policy links.
      //   2. Promote Wanderer -> Explorer, now that onboarding is complete for
      //      ALL applicable policies. Scoped to segment = 'wanderer' so it only
      //      ever lifts a wanderer and never downgrades or touches a higher tier.
      //   3. Hand the customer into the existing Initial Analysis preparation
      //      process (policy_reviews in 'prep', linked to the pre-review, visible
      //      on /reviews) — the general path that works for project AND
      //      non-project customers alike.
      //
      // The request-policy ids are captured BEFORE deletion so the handoff knows
      // exactly which policies were onboarded.
      const prereviewId = (current as unknown as OutreachRow).prereview_id

      // 1. Durable completion marker (always recorded, independent of decision).
      const { error: compErr } = await supabase
        .from('customer_prereviews')
        .update({ servicing_completed_at: new Date().toISOString() })
        .eq('id', prereviewId)
      if (compErr) {
        console.error('stewardship completion marker error:', compErr)
      }

      // 2. Wanderer -> Explorer on COMPLETION (not first confirmation).
      const { error: promoteErr } = await supabase
        .from('customers')
        .update({ segment: 'explorer' })
        .eq('id', customerId)
        .eq('segment', 'wanderer')
      if (promoteErr) {
        console.error('stewardship Wanderer->Explorer promotion error:', promoteErr)
      }

      // 3. Initial Analysis handoff. For a 1035-project customer this defers to
      // that project's document-preparation workflow (no duplicate review); for
      // everyone else it creates the prep review. The OUTCOME is persisted to
      // the pre-review so a failed handoff is never silently lost — it stays
      // visible and retryable (handoff_status = 'failed' + handoff_error).
      let handoff
      try {
        handoff = await handoffToInitialAnalysis(supabase, {
          prereviewId,
          customerId,
          policyIds: requestPolicyIds,
        })
      } catch (e) {
        handoff = { status: 'failed' as const, error: e instanceof Error ? e.message : String(e) }
      }
      const { error: hsErr } = await supabase
        .from('customer_prereviews')
        .update({
          handoff_status: handoff.status,
          handoff_error:  handoff.status === 'failed' ? (handoff.error ?? 'Unknown handoff error') : null,
        })
        .eq('id', prereviewId)
      if (hsErr) {
        console.error('stewardship handoff status persist error:', hsErr)
      }

      // Finally, delete the outreach row (cascades stewardship_outreach_policies).
      // The pre-review now carries servicing_completed_at and decision=review_now.
      const { error: delErr } = await supabase
        .from('stewardship_outreach')
        .delete()
        .eq('id', id)
      if (delErr) {
        console.error('stewardship carrier-confirm delete error:', delErr)
        return Response.json({ error: delErr.message }, { status: 500 })
      }
      // Carry the customer and the review project (when the
      // customer belongs to an active review-preparation project) so the
      // servicing-access screen can OPEN the customer's determination
      // immediately after the final servicing confirmation. Determination is a
      // DERIVED stage (service_policies.sa_status now all confirmed), so the
      // customer is already in that stage on the project's review surface; the
      // response just tells the UI where to go. Null project means no project
      // owns prep (non-project onboarding), and the UI falls back to advancing.
      return Response.json({
        data: null,
        completed_outreach: true,
        customer_id: customerId,
        review_project_id: handoff.reviewProjectId ?? null,
      })
    }

    // Still have policies awaiting confirmation — return the (still-open) row so
    // the task screen refreshes with the updated per-policy statuses.
    const { data: stillOpen } = await supabase
      .from('stewardship_outreach')
      .select(OUTREACH_COLUMNS)
      .eq('id', id)
      .single()
    return Response.json({ data: stillOpen, completed_outreach: false })
  }

  // ── "Servicing-agent authorization email sent": advance AND record the touch ─
  // This confirmation is the one place the sent authorization email becomes
  // durable history (opening Outlook is a separate mailto that records nothing).
  // Emailing is an INDEPENDENT channel, so an email may be sent from any
  // pre-authorization state (Ready to Email, Ready to Call, Research Needed,
  // Waiting for Response) OR as a chase while awaiting the form/carrier. Two
  // requirements shape this path:
  //
  //   1. A successful send must never silently leave the customer without a
  //      history entry. The touch is recorded as part of the operation; if it
  //      fails we surface an error instead of swallowing it.
  //   2. Repeated or concurrent submits of the SAME send must not create
  //      duplicate touches, while a legitimate later email still does.
  //
  // When the send ADVANCES the funnel (applyAction returned a queue change out
  // of the pre-authorization funnel into waiting-for-response), both are met by
  // a conditional update scoped to the item's CURRENT stored queue: only the
  // first request to flip the row matches, so a duplicate/concurrent submit
  // matches zero rows and records nothing. When the send is a CHASE in an
  // authorization/carrier stage (no queue change), there is no funnel flip to
  // gate on, so we persist email_sent_at and log the touch directly — a chase
  // email is a legitimate new history entry each time it is recorded.
  if (action.type === 'email-sent') {
    const advancesFunnel = result.patch.queue === 'waiting-for-response'
    // The address this introduction/authorization email actually reaches. For
    // an EMAIL send it is the customer's current email; a POSTAL send reaches no
    // email address, so it never stamps an email recipient. Stamped durably so a
    // later email replacement, while still pre-authorization, can tell the
    // introduction went to an address the customer no longer has and re-offer
    // it. This complements the history note below, which also records the
    // recipient, so communication history stays explicit about who was reached.
    const isPostalSend = row.form_delivery_method === 'postal'
    const introRecipient = isPostalSend
      ? null
      : normalizeRecipientEmail(row.customer_prereviews.customers?.email ?? null)

    // Duplicate-recipient guard. An introductory/authorization EMAIL send that
    // would advance the funnel but whose recipient is ALREADY the recorded
    // introduction recipient is a duplicate confirmation for the same address
    // (not a replacement to a new one). Do nothing: no second history entry, no
    // re-stamp. A send to a DIFFERENT address is a legitimate replacement and
    // proceeds. A postal send is never gated here. This is belt-and-suspenders
    // alongside the re-offer rule (which already does not surface the intro when
    // the recipient is unchanged) and the atomic queue-flip (which dedupes
    // concurrent identical submits).
    if (
      advancesFunnel &&
      !isPostalSend &&
      introRecipient != null &&
      normalizeRecipientEmail(row.intro_email_recipient) === introRecipient
    ) {
      const { data: currentRow } = await supabase
        .from('stewardship_outreach')
        .select(OUTREACH_COLUMNS)
        .eq('id', id)
        .single()
      // The introduction to this same address is already recorded history; this
      // is a duplicate confirmation, not a lost send. `recorded: true` tells the
      // caller the required history exists, so a successful completion is
      // honestly reported (and the fast flow may advance) without writing a
      // second touch.
      return Response.json({ data: currentRow, completed_outreach: false, duplicate: true, recorded: true })
    }
    // The advancing send IS the introduction, so stamp the recipient alongside
    // the funnel advance. A chase email (non-advancing) does not move the
    // introduction marker.
    const advancePatch = advancesFunnel && introRecipient
      ? { ...result.patch, intro_email_recipient: introRecipient }
      : result.patch
    let advanced: OutreachRow | null = null
    if (advancesFunnel) {
      const { data: advancedRows, error: advErr } = await supabase
        .from('stewardship_outreach')
        .update(advancePatch)
        .eq('id', id)
        .eq('queue', state.queue) // atomic flip from the item's current queue
        .select(OUTREACH_COLUMNS)
      if (advErr) {
        console.error('stewardship email-sent advance error:', advErr)
        return Response.json({ error: advErr.message }, { status: 500 })
      }
      // Zero rows: the item's stored queue was not what this request acted on,
      // so the atomic flip matched nothing and NO touch was written for this
      // confirmation. This is the case that must never be reported as a
      // successful send: another request already advanced the item (a genuine
      // duplicate, whose history is checked below), OR the row changed under a
      // stale view and this attempt recorded nothing at all. Re-read the row to
      // decide which. If the item did advance to waiting-for-response AND an
      // introduction touch exists, the required history is present and this is a
      // harmless duplicate (recorded: true). Otherwise nothing is recorded, so
      // return a non-OK status: the caller must surface a retry and must NOT
      // advance or claim success on missing history.
      if (!advancedRows || advancedRows.length === 0) {
        const { data: currentRow } = await supabase
          .from('stewardship_outreach')
          .select(OUTREACH_COLUMNS)
          .eq('id', id)
          .single()
        const { count: introTouches } = await supabase
          .from('case_touches')
          .select('id', { count: 'exact', head: true })
          .eq('customer_id', customerId)
          .in('touch_type', ['email', 'postal'])
        const alreadyRecorded =
          (currentRow as OutreachRow | null)?.email_sent_at != null &&
          (introTouches ?? 0) > 0
        if (alreadyRecorded) {
          return Response.json({ data: currentRow, completed_outreach: false, duplicate: true, recorded: true })
        }
        console.error('stewardship email-sent recorded nothing (stale queue, no touch):', { id, storedQueue: state.queue })
        return Response.json(
          {
            error: 'The send could not be recorded because this item has changed. Reopen the customer and try again.',
            recorded: false,
          },
          { status: 409 },
        )
      }
      advanced = advancedRows[0] as unknown as OutreachRow
    } else {
      // Chase email in a non-funnel stage: persist email_sent_at without moving
      // the queue, then log the touch below.
      if (Object.keys(result.patch).length > 0) {
        const { error: updErr } = await supabase
          .from('stewardship_outreach')
          .update(result.patch)
          .eq('id', id)
        if (updErr) {
          console.error('stewardship email-sent (chase) patch error:', updErr)
          return Response.json({ error: updErr.message }, { status: 500 })
        }
      }
      const { data: cur } = await supabase
        .from('stewardship_outreach')
        .select(OUTREACH_COLUMNS)
        .eq('id', id)
        .single()
      advanced = cur as unknown as OutreachRow
    }

    const touchedBy = await resolveEmployeeName(supabase)
    // Record the actual delivery channel. The introductory servicing-agent form
    // can go out by email OR by postal mail (the worker's chosen
    // form_delivery_method). A postal send must be recorded as a postal touch,
    // not as an email, so history reflects what really happened.
    const isPostal = row.form_delivery_method === 'postal'
    // Record the actual recipient in the history note so communication history
    // is explicit about who each send reached. For an email send that is the
    // email address; for a postal send it is the mailing address on file. This
    // is durable history and is never overwritten by a later send.
    const emailRecipient = normalizeRecipientEmail(row.customer_prereviews.customers?.email ?? null)
    const emailNote = emailRecipient
      ? `1035 servicing-agent authorization email sent to the customer at ${emailRecipient}.`
      : '1035 servicing-agent authorization email sent to the customer.'
    // The employee's optional history note rides on the SAME entry, after the
    // system sentence, so history shows it as the operator's own words and no
    // separate entry is created.
    const sendNote = cleanEmployeeNote((action as { note?: unknown }).note)
    const { error: touchErr } = await supabase
      .from('case_touches')
      .insert({
        customer_id: customerId,
        case_id:     null,
        touch_type:  isPostal ? 'postal' : 'email',
        notes:       (isPostal
          ? '1035 servicing-agent authorization letter mailed to the customer by postal mail.'
          : emailNote) + (sendNote ? ` ${sendNote}` : ''),
        touched_at:  advanced?.email_sent_at ?? new Date().toISOString(),
        touched_by:  touchedBy,
      })
    if (touchErr) {
      // The send must not silently lose its history entry. Surface the failure
      // so the worker knows to retry rather than believing it logged.
      console.error('stewardship send touch log error:', touchErr)
      return Response.json(
        { error: 'The send was recorded but its history entry could not be saved. Please try again.', recorded: false },
        { status: 500 },
      )
    }

    // The touch is written and the transition applied: the required history
    // exists. `recorded: true` is the explicit signal the caller gates success
    // and advancement on, so the interface never reports a completed send when
    // the history is missing.
    return Response.json({ data: advanced, completed_outreach: false, recorded: true })
  }

  // Normal case: persist the outreach patch.
  if (Object.keys(result.patch).length > 0) {
    const { error: updErr } = await supabase
      .from('stewardship_outreach')
      .update(result.patch)
      .eq('id', id)
    if (updErr) {
      console.error('stewardship patch error:', updErr)
      return Response.json({ error: updErr.message }, { status: 500 })
    }
  }

  // Durable ENGAGEMENT: when this action is a GENUINE engagement — the customer
  // was reached on a call or promised a callback — stamp engagedAt on
  // action_context (idempotent; the first-engagement instant is never
  // overwritten). This is what preserves the customer in Customer Interaction
  // through a LATER unsuccessful attempt: a subsequent voicemail changes
  // last_call_outcome to 'voicemail', but the durable engagedAt marker keeps
  // isEngaged true, so the customer never falls back into routine calling or
  // disappears from the conversation. A bad-number, voicemail, or no-response
  // is NOT engagement and never stamps it; a refusal stops outreach separately.
  const engagingCall =
    (action.type === 'call-outcome' && (action.outcome === 'reached' || action.outcome === 'callback')) ||
    (action.type === 'record-attempt' && (action.call === 'reached' || action.call === 'callback')) ||
    // The guided "Agreed to authorize" completion sends the form AND carries the
    // reached call as one action, so it is a genuine engagement exactly like a
    // reached record-attempt — the reached outcome just arrives folded into the
    // form-sent completion instead of a separate prior record.
    (action.type === 'form-sent' && action.reached === true) ||
    // A follow-up commitment recorded directly from a conversation is a genuine
    // engagement (the employee is in an active dialogue with the customer).
    action.type === 'set-follow-up'
  // A promised callback given as availability WINDOWS (days × time bands, no
  // exact time) carries that availability on the raw action; persist it onto
  // action_context as a soft fact (parallel to engagedAt) so a window-aware
  // surface can honor it later. It is informational only here: Layer A reads no
  // window; the exact-time case is an appointment, not a window, so it never
  // sets this. Nullable/absent leaves action_context untouched.
  const rawWindows =
    (action.type === 'record-attempt' && action.call === 'callback') || action.type === 'set-follow-up'
      ? (body.action as { callback_windows?: unknown } | undefined)?.callback_windows
      : undefined
  const callbackWindows =
    rawWindows && typeof rawWindows === 'object' && !Array.isArray(rawWindows) ? rawWindows : null

  if ((engagingCall && engagedAtOf(row.action_context) == null) || callbackWindows) {
    const base =
      row.action_context && typeof row.action_context === 'object' && !Array.isArray(row.action_context)
        ? (row.action_context as Record<string, unknown>)
        : {}
    const next: Record<string, unknown> = { ...base }
    if (engagingCall && engagedAtOf(row.action_context) == null) {
      next[ENGAGED_AT_KEY] = new Date().toISOString()
    }
    if (callbackWindows) next.callbackWindows = callbackWindows
    const { error: engErr } = await supabase
      .from('stewardship_outreach')
      .update({ action_context: next })
      .eq('id', id)
    if (engErr) {
      // Non-fatal: the workflow transition already persisted. These are soft
      // markers; log and continue.
      console.error('stewardship action_context (engagement / callback windows) update error:', engErr)
    }
  }

  const { data: updated } = await supabase
    .from('stewardship_outreach')
    .select(OUTREACH_COLUMNS)
    .eq('id', id)
    .single()

  return Response.json({ data: updated, completed_outreach: false })
}
