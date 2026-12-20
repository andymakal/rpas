import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveCapabilityProfile, loadWorkFunctions } from '@/lib/capabilities/resolve'
import { canActOnItem, claimedByOther } from '@/lib/capabilities/work-functions'
import { QUEUE_META, deriveFollowUpRouting, deriveEmailRouting, derivePhoneRouting, isWaitingFollowUpDue, callPopulationOf, compareCallListOrder, isIntroductoryEmail, isCustomerInteraction, isEngaged, isServicingAccess, engagedAtOf, type OutreachQueue, type CallReason, type ResearchReason, type CallOutcome } from '@/lib/stewardship/queues'
import { readResearchedUnsuccessfullyBatch, stillNeedsResearchRecommendation } from '@/lib/stewardship/research-record'
import { getProjectWorkflows, projectContainsWorkflow, onboardingCompleteForPolicies, verifyBlockedForPolicies } from '@/lib/projects/workflows'
import { deriveOnboardingPopulation } from '@/lib/stewardship/derived-onboarding'
import { getActorTimeZone } from '@/lib/time/actor-timezone-server'
import { isCallbackDue } from '@/lib/daily-direction/business-calendar'
import { buildCustomerHistory, type HistoryTouchRow } from '@/lib/stewardship/customer-history'
import { loadHandsOffCustomerIds } from '@/lib/customers/other-specialist'

/**
 * A derived population a My Work count can open on the board: the two
 * callability-based call populations, plus the first-touch introductory-email
 * subset of Ready to Email. Each opens EXACTLY the customers My Work counted,
 * gated by the same capability + claim rules.
 */
type PopulationFilter = 'calls-due' | 'introductory-emails' | 'servicing-access' | 'customer-interaction' | 'declined' | 'unable-to-call'

/**
 * GET /api/stewardship
 *
 * Returns the outreach board: every open capture work item with its current
 * queue and the customer identity needed to render the queue list. Backed by
 * stewardship_outreach joined to customer_prereviews -> customers.
 *
 * Before building the board, overdue waiting-for-response items are moved to
 * Ready to Call (reason: no-response) by deterministic derived routing, so
 * overdue work surfaces in the right queue without manual housekeeping.
 *
 * Optional ?queue=<OutreachQueue> filters to one queue.
 *
 * Optional ?project_id=<uuid> scopes the board to a single project: only
 * outreach for customers in that project's project_customers is returned, and
 * the counts reflect only that scoped set. Without the param the board is the
 * normal unscoped view across all open outreach.
 */
export async function GET(request: NextRequest) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  const supabase = createAdminClient()
  const url = new URL(request.url)
  const queueFilter = url.searchParams.get('queue')
  const projectId = url.searchParams.get('project_id')?.trim() || null
  // A derived ACTION POPULATION to open (callability-based or first-touch, not a
  // stored queue), so a My Work population link opens exactly the customers it
  // counted. The two call populations are callability-based; 'introductory-emails'
  // is the first-touch subset of Ready to Email (shared isIntroductoryEmail
  // predicate). All three resolve the caller's capability profile below so the
  // opened set is gated identically to the My Work count.
  const populationParam = url.searchParams.get('population')?.trim() || null
  const populationFilter: PopulationFilter | null =
    populationParam === 'calls-due' ||
    populationParam === 'introductory-emails' ||
    populationParam === 'servicing-access' ||
    populationParam === 'customer-interaction' ||
    populationParam === 'declined' ||
    populationParam === 'unable-to-call'
      ? populationParam
      : null

  // Project scope: resolve the project's customer set up front. The board is
  // then filtered to these customers so counts and lists show only this
  // project's work. An empty project yields an empty board.
  let projectCustomerIds: Set<string> | null = null
  const projectEntryByCustomer = new Map<string, string>()
  if (projectId) {
    // Servicing Agent Onboarding is objective-driven and evaluated from facts.
    // The board NEVER creates records on read: a member who needs access is
    // surfaced from membership + policy facts (see the derived population
    // below), and a durable stewardship_outreach row is created only when an
    // operator actually acts on the customer — not by opening this page.
    const { data: members, error: memberErr } = await supabase
      .from('project_customers')
      .select('customer_id, added_at')
      .eq('project_id', projectId)
    if (memberErr) {
      console.error('stewardship board: project membership query error', memberErr)
      return Response.json({ error: memberErr.message }, { status: 500 })
    }
    projectCustomerIds = new Set((members ?? []).map((m: { customer_id: string }) => m.customer_id))
    // Project-entry date per member, the due-since for a never-contacted
    // (virtual) item that has no scheduled call date yet.
    for (const m of (members ?? []) as { customer_id: string; added_at: string | null }[]) {
      if (m.added_at) projectEntryByCustomer.set(m.customer_id, m.added_at)
    }
    if (projectCustomerIds.size === 0) {
      const emptyCounts = Object.fromEntries(
        (Object.keys(QUEUE_META) as OutreachQueue[]).map(q => [q, 0]),
      ) as Record<OutreachQueue, number>
      return Response.json({ data: { items: [], counts: emptyCounts } })
    }
  }

  // DECLINED BASIN — a dedicated, read-only view of customers who explicitly
  // declined outreach (refused_at set). This is the OPPOSITE of every other
  // read: instead of SUPPRESSING refused items, it returns ONLY them, so "we
  // offered, they said no" is a trackable roster rather than work that silently
  // vanished. It never runs the follow-up / phone-return housekeeping below
  // (that is for active outreach), and it creates nothing. Project scope, when
  // set, limits the roster to that project's members. Reopening (the Reopen
  // action on each row) clears refused_at and returns the customer to active
  // outreach, so this basin is the one place to find and deliberately reverse a
  // decline.
  if (populationFilter === 'declined') {
    const declinedQuery = supabase
      .from('stewardship_outreach')
      .select(`
        id, prereview_id, queue, last_call_outcome, refused_at,
        customer_prereviews!inner (
          id, customer_id, decision,
          customers!inner ( id, first_name, last_name, email, phone )
        )
      `)
      .not('refused_at', 'is', null)
      .order('refused_at', { ascending: false })

    const { data: declinedData, error: declinedErr } = await declinedQuery
    if (declinedErr) {
      console.error('stewardship declined basin query error:', declinedErr)
      return Response.json({ error: declinedErr.message }, { status: 500 })
    }

    type DeclinedRow = {
      id: string
      prereview_id: string
      queue: OutreachQueue
      last_call_outcome: string | null
      refused_at: string | null
      customer_prereviews: {
        id: string
        customer_id: string
        decision: string | null
        customers: { id: string; first_name: string; last_name: string; email: string | null; phone: string | null }
      }
    }

    const declinedItems = ((declinedData ?? []) as unknown as DeclinedRow[])
      // Only OPEN work items (decision still null) belong in the basin: a decided
      // pre-review has already left stewardship. A project scope limits the
      // roster to that project's members.
      .filter(r => r.customer_prereviews?.decision == null)
      .filter(r => !projectCustomerIds || projectCustomerIds.has(r.customer_prereviews.customer_id))
      .map(r => ({
        id: r.id,
        queue: r.queue,
        call_reason: null,
        research_reason: null,
        last_call_outcome: r.last_call_outcome,
        callback_date: null,
        email_sent_at: null,
        follow_up_due: null,
        form_received_at: null,
        submitted_at: null,
        carrier_correction: null,
        refused_at: r.refused_at,
        prereview_id: r.prereview_id,
        customer: r.customer_prereviews.customers,
        customer_id: r.customer_prereviews.customers.id,
      }))

    return Response.json({
      data: {
        items: declinedItems,
        counts: Object.fromEntries(
          (Object.keys(QUEUE_META) as OutreachQueue[]).map(q => [q, 0]),
        ) as Record<OutreachQueue, number>,
        population_counts: { declined: declinedItems.length },
      },
    })
  }

  // Deterministic follow-up routing: promote overdue waiting-for-response items
  // to Ready to Call (no-response) up front, and persist the move so it is
  // durable rather than a per-render illusion.
  const now = new Date()
  const { data: waiting } = await supabase
    .from('stewardship_outreach')
    .select('id, follow_up_due, customer_prereviews!inner ( customers!inner ( phone ) )')
    .eq('queue', 'waiting-for-response')
    .not('follow_up_due', 'is', null)
    .lte('follow_up_due', now.toISOString())
  // Promote overdue waiting-for-response items when the follow-up window lapses.
  // The follow-up after an email is a CALL, so promotion is GATED on a usable
  // phone: with a phone the item becomes Ready to Call (durably stamping
  // call_reason = 'no-response', the Calls Due signal); WITHOUT a phone it must
  // never become an actionable call, so it moves to Research Needed
  // (bounce-no-phone) for the missing number, preserving outreach progress and
  // research eligibility. deriveFollowUpRouting owns this decision; here we feed
  // it the callability fact and persist its patch.
  type WaitingRow = { id: string; follow_up_due: string | null; customer_prereviews: { customers: { phone: string | null } | { phone: string | null }[] } | null }
  for (const w of (waiting ?? []) as unknown as WaitingRow[]) {
    const custRaw = w.customer_prereviews?.customers
    const cust = Array.isArray(custRaw) ? custRaw[0] : custRaw
    const patch = deriveFollowUpRouting(
      { queue: 'waiting-for-response', follow_up_due: w.follow_up_due, has_usable_phone: !!cust?.phone?.trim() },
      now,
    )
    if (patch) {
      await supabase.from('stewardship_outreach').update(patch).eq('id', w.id)
    }
  }

  // Return a now-callable research-needed item to Available to Call. A customer
  // sent to Research Needed because of a missing/bad phone (research_reason
  // 'bad-number' / 'bounce-no-phone' / 'no-contact') who now has a usable phone
  // is callable again; the stored queue must follow so they actually re-enter
  // calling work rather than lingering in research. This mirrors the follow-up
  // promotion above: derivePhoneRouting owns the decision, and we persist its
  // patch (queue -> ready-to-call, clearing the stale research_reason) WITHOUT
  // touching any progress — no email_sent_at, no history, no stage past
  // authorization (only research-needed items are selected). An unresolved item
  // (still no phone) is skipped, and 'bounce-no-phone' keeps its 'email-bounced'
  // reason. refused items are excluded.
  const { data: phoneReturn } = await supabase
    .from('stewardship_outreach')
    .select('id, call_reason, research_reason, last_call_outcome, email_sent_at, callback_date, intro_email_recipient, refused_at, customer_prereviews!inner ( customers!inner ( phone, email ) )')
    .eq('queue', 'research-needed')
    .in('research_reason', ['bad-number', 'bounce-no-phone', 'no-contact'])
    .is('refused_at', null)
  type ResearchRow = {
    id: string
    call_reason: string | null
    research_reason: string | null
    last_call_outcome: string | null
    email_sent_at: string | null
    callback_date: string | null
    intro_email_recipient: string | null
    refused_at: string | null
    customer_prereviews: { customers: { phone: string | null; email: string | null } | { phone: string | null; email: string | null }[] } | null
  }
  for (const rr of (phoneReturn ?? []) as unknown as ResearchRow[]) {
    const custRaw = rr.customer_prereviews?.customers
    const cust = Array.isArray(custRaw) ? custRaw[0] : custRaw
    // derivePhoneRouting enforces introductory-email precedence itself: an
    // untouched no-contact opener that now also has a usable email yields to the
    // email routing (which the board applies in-memory below), so it is NOT
    // persisted to ready-to-call here. bad-number / bounce-no-phone are
    // unaffected and still return to calling work.
    const patch = derivePhoneRouting({
      queue: 'research-needed',
      call_reason: rr.call_reason as CallReason | null,
      research_reason: rr.research_reason as ResearchReason | null,
      last_call_outcome: rr.last_call_outcome as CallOutcome | null,
      email_sent_at: rr.email_sent_at,
      callback_date: rr.callback_date,
      refused_at: rr.refused_at,
      has_usable_phone: !!cust?.phone?.trim(),
      has_usable_email: !!cust?.email?.trim(),
      current_email: cust?.email ?? null,
      intro_email_recipient: rr.intro_email_recipient,
    })
    if (patch) {
      await supabase.from('stewardship_outreach').update(patch).eq('id', rr.id)
    }
  }

  // Resolve the caller's producer so the board can mark which shared items are
  // theirs (is_mine) and surface who holds each optional claim. The UNSCOPED
  // board is never FILTERED by the claim — that is presentation only. A
  // POPULATION view (opened from a My Work count), however, must list exactly
  // the set My Work counted, so it also resolves the caller's capability profile
  // to apply the SAME eligibility + claim gate below.
  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  const [myProfile, workFunctions] = await Promise.all([
    user ? resolveCapabilityProfile(user.id) : Promise.resolve(null),
    populationFilter ? loadWorkFunctions() : Promise.resolve([]),
  ])
  const myProducerId = myProfile?.producerId ?? null
  const outreachRequiredQual =
    workFunctions.find(w => w.canonicalKey === 'outreach')?.requiredQualification ?? null

  let query = supabase
    .from('stewardship_outreach')
    .select(`
      id, prereview_id, queue, call_reason, research_reason, last_call_outcome,
      callback_date, email_sent_at, intro_email_recipient, follow_up_due, form_received_at, submitted_at, carrier_correction,
      refused_at, action_context, updated_at, claimed_by_producer_id,
      customer_prereviews!inner (
        id, customer_id, source_agency_id, decision, created_at,
        customers!inner ( id, first_name, last_name, email, phone )
      )
    `)
    .order('updated_at', { ascending: true })

  // A stored-queue filter narrows to one queue. A population filter spans
  // several stored queues (callable items in ready-to-call AND ready-to-email),
  // so it is applied AFTER the derivation below, not as a queue eq here.
  //
  // ready-to-email is special: an item's EFFECTIVE queue can be ready-to-email
  // even when it is STORED as the opening ready-to-call/research-needed, because
  // an email added after intake upgrades an untouched opening item live
  // (deriveEmailRouting), the same way follow-up routing promotes an overdue
  // waiting item. So a ready-to-email filter must be applied in-memory against
  // the effective queue below, never as a DB eq on the stored column (which
  // would miss exactly the upgraded items). Every other stored-queue filter is
  // unaffected by email routing and stays a DB eq for efficiency.
  const deriveEmailFilter = queueFilter === 'ready-to-email'
  if (!populationFilter && !deriveEmailFilter && queueFilter && queueFilter in QUEUE_META) {
    query = query.eq('queue', queueFilter)
  }

  const { data, error } = await query
  if (error) {
    console.error('stewardship board query error:', error)
    return Response.json({ error: error.message }, { status: 500 })
  }

  type Row = {
    id: string
    queue: OutreachQueue
    call_reason: string | null
    research_reason: string | null
    last_call_outcome: string | null
    callback_date: string | null
    email_sent_at: string | null
    intro_email_recipient: string | null
    follow_up_due: string | null
    form_received_at: string | null
    submitted_at: string | null
    carrier_correction: string | null
    refused_at: string | null
    action_context: unknown
    claimed_by_producer_id: string | null
    customer_prereviews: {
      id: string
      decision: string | null
      created_at: string | null
      customers: { id: string; first_name: string; last_name: string; email: string | null; phone: string | null }
    }
  }

  // Whether the chosen project runs the Servicing Agent Onboarding workflow (it
  // decides whether record-less members are derived as onboarding work below).
  const projectHasOnboarding = projectId
    ? projectContainsWorkflow(await getProjectWorkflows(supabase, projectId), 'servicing_agent_onboarding')
    : false
  // The SAME two gates My Work applies (src/lib/my-work/composition.ts), for
  // EVERY board customer and every project member, whether or not a project is
  // chosen, so the opened list always equals what My Work counted:
  //   - onboarding COMPLETE: every permanent policy is already sa_status
  //     'confirmed' (we are the servicing agent), so there is nothing to ask for.
  //   - VERIFY GATE: an Everlake-eligible policy is still sa_status 'unknown',
  //     so the customer must be verified (Verify Servicing Agent) before outreach.
  // Previously these ran only for a project-scoped view, so the unscoped screens
  // (Send Introductory Emails opened from My Work) listed customers we already
  // serve. Both use the one shared predicate each, never re-derived here.
  const onboardingCompleteMemberIds = new Set<string>()
  const verifyBlockedIds = new Set<string>()
  {
    const gateIds = Array.from(new Set([
      ...((data ?? []) as unknown as { customer_prereviews: { customers: { id: string } } }[])
        .map(r => r.customer_prereviews?.customers?.id)
        .filter((v): v is string => !!v),
      ...(projectCustomerIds ?? []),
    ]))
    for (let i = 0; i < gateIds.length; i += 300) {
      const chunk = gateIds.slice(i, i + 300)
      const { data: pols, error: polErr } = await supabase
        .from('service_policies')
        .select('customer_id, product_type, carrier, sa_status, is_test')
        .in('customer_id', chunk)
        .eq('is_test', false)
      if (polErr) {
        console.error('stewardship board policy gate read error:', polErr)
        return Response.json({ error: polErr.message }, { status: 500 })
      }
      const byCust = new Map<string, { product_type: string | null; carrier: string | null; sa_status: string | null }[]>()
      for (const p of (pols ?? []) as { customer_id: string; product_type: string | null; carrier: string | null; sa_status: string | null }[]) {
        const list = byCust.get(p.customer_id) ?? []
        list.push({ product_type: p.product_type, carrier: p.carrier, sa_status: p.sa_status })
        byCust.set(p.customer_id, list)
      }
      for (const [cid, policies] of byCust) {
        // A customer with no known policy has nothing to onboard and is not
        // surfaced as work anyway; only customers WITH policies that are all
        // confirmed count as advanced.
        if (policies.length > 0 && onboardingCompleteForPolicies(policies)) {
          onboardingCompleteMemberIds.add(cid)
        }
        if (verifyBlockedForPolicies(policies)) verifyBlockedIds.add(cid)
      }
    }
  }  // Only open items (decision still null) belong on the outreach board. A
  // decided pre-review is no longer stewardship/outreach work. A REFUSED item is
  // suppressed from the board until it is deliberately reopened (an explicit
  // refusal stops outreach). When a project scope is set, also drop any item
  // whose customer is not in the project, so both the list and the counts below
  // reflect only this project's work. Finally, drop any item whose customer's
  // onboarding is DERIVED-COMPLETE (they have advanced to review preparation),
  // so a lingering record never contradicts the authoritative servicing-access
  // fact.
  // Hands-off customers (working with another active specialist) are never
  // outreach work on the board, its queues, or the call workbench. (Derived
  // onboarding items are excluded inside deriveOnboardingPopulation.)
  const handsOffCustomerIds = await loadHandsOffCustomerIds(supabase)
  const rows = ((data ?? []) as unknown as Row[]).filter(r => {
    if (r.customer_prereviews?.decision != null) return false
    if (r.refused_at != null) return false
    const cid = r.customer_prereviews.customers.id
    if (handsOffCustomerIds.has(cid)) return false
    if (projectCustomerIds && !projectCustomerIds.has(cid)) return false
    if (onboardingCompleteMemberIds.has(cid)) return false
    if (verifyBlockedIds.has(cid)) return false
    return true
  })

  // Resolve display names for any producers that hold a claim on these rows, so
  // the queue list can show "Claimed by <name>" without a per-row query.
  const claimantIds = Array.from(
    new Set(rows.map(r => r.claimed_by_producer_id).filter((v): v is string => !!v)),
  )
  const nameByProducerId = new Map<string, string>()
  if (claimantIds.length > 0) {
    const { data: claimants } = await supabase
      .from('producers')
      .select('id, first_name, last_name')
      .in('id', claimantIds)
    for (const p of (claimants ?? []) as { id: string; first_name: string | null; last_name: string | null }[]) {
      nameByProducerId.set(p.id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim())
    }
  }

  // Actor calendar for the date-only callback-due test used by the call
  // population derivation (each employee's own "today").
  const actorTimeZone = await getActorTimeZone()

  const items = rows.map(r => {
    // The EFFECTIVE queue, re-derived live the same way My Work does: an
    // untouched opening item whose email became usable after intake is
    // ready-to-email now (deriveEmailRouting), so the board, its counts, and a
    // Ready-to-Email filter all reflect the newly-added email without a stored
    // backfill. (Follow-up promotion of overdue waiting-for-response items AND
    // the return of a now-callable research-needed item to Ready to Call are
    // both already persisted up front, so neither is re-derived here.) Only the
    // email upgrade remains as a live overlay on the stored queue.
    const emailRouted = deriveEmailRouting({
      queue: r.queue,
      call_reason: r.call_reason as CallReason | null,
      research_reason: r.research_reason as ResearchReason | null,
      last_call_outcome: r.last_call_outcome as CallOutcome | null,
      email_sent_at: r.email_sent_at,
      callback_date: r.callback_date,
      refused_at: r.refused_at,
      has_usable_email: !!r.customer_prereviews.customers?.email?.trim(),
      // Replaced-address re-offer: the current email vs the address the
      // introduction was actually sent to. A mismatch, while pre-authorization,
      // re-routes to ready-to-email so the introduction is offered again.
      current_email: r.customer_prereviews.customers?.email ?? null,
      intro_email_recipient: r.intro_email_recipient,
    })?.queue as OutreachQueue | undefined
    const effectiveQueue: OutreachQueue = emailRouted ?? r.queue
    // The derived call population this item belongs to (callability-based, not
    // its stored queue), using the SAME shared definition My Work counts with.
    // Due status reads from DURABLE row state (call_reason + a due callback),
    // so it survives refreshes and the waiting-to-response -> Ready to Call
    // promotion (which persisted call_reason = 'no-response').
    // An engaged customer has left routine calling for Customer Interaction, so
    // they are excluded from the call and introductory-email populations (the
    // SAME engagement test My Work uses, keeping counted and opened sets equal).
    const engaged = isEngaged({
      lastCallOutcome: r.last_call_outcome as CallOutcome | null,
      callbackDate: r.callback_date,
      engagedAt: engagedAtOf(r.action_context),
    })
    const population = callPopulationOf({
      effectiveQueue,
      callReason: r.call_reason as CallReason | null,
      hasUsablePhone: !!r.customer_prereviews.customers?.phone?.trim(),
      callbackDue: isCallbackDue(r.callback_date, actorTimeZone),
      engaged,
    })
    // First-touch introductory-email membership, via the SAME shared predicate
    // My Work counts with, so the opened introductory-email population equals the
    // counted one.
    const introEmail = isIntroductoryEmail({
      effectiveQueue,
      emailSentAt: r.email_sent_at,
      lastCallOutcome: r.last_call_outcome as CallOutcome | null,
      callbackDate: r.callback_date,
      currentEmail: r.customer_prereviews.customers?.email ?? null,
      introEmailRecipient: r.intro_email_recipient,
      engaged,
    })
    return {
      id: r.id,
      queue: effectiveQueue,
      call_reason: r.call_reason,
      research_reason: r.research_reason,
      last_call_outcome: r.last_call_outcome,
      callback_date: r.callback_date,
      email_sent_at: r.email_sent_at,
      follow_up_due: r.follow_up_due,
      form_received_at: r.form_received_at,
      submitted_at: r.submitted_at,
      carrier_correction: r.carrier_correction,
      // Waiting-for-form / waiting-for-carrier items whose chase window has lapsed
      // are flagged follow-up-due so the list can surface them for a nudge without
      // changing their (legitimately waiting) queue.
      follow_up_due_now: isWaitingFollowUpDue({ queue: r.queue, follow_up_due: r.follow_up_due, refused_at: r.refused_at }, now),
      // The call action population (null when the item is not a call opportunity).
      // Carried so the board can open a population link exactly as counted.
      call_population: population,
      // The date this customer has been OWED a call since — the key the single
      // call list sorts by, oldest first. A due promised callback uses its
      // callback date; otherwise the scheduled next-call date (follow_up_due);
      // otherwise (a never-contacted item with no schedule) the project-entry
      // date, which is always earlier than any email-plus-one-day date, so
      // customers with no email naturally sort ahead of everyone emailed first.
      due_since:
        (isCallbackDue(r.callback_date, actorTimeZone) ? r.callback_date : null) ??
        r.follow_up_due ??
        r.customer_prereviews.created_at ??
        r.callback_date ??
        null,
      // True when this item is a promised callback that has come due: these are
      // customer commitments and sort ahead of all routine calling.
      is_due_callback: isCallbackDue(r.callback_date, actorTimeZone),
      // Whether this item is in the first-touch introductory-email population,
      // carried so the board can open that population exactly as counted.
      is_intro_email: introEmail,
      // Whether this item is in the SERVICING-ACCESS population: the signed
      // authorization is IN HAND. The sole boundary is RECEIPT
      // (form_received_at), which also covers waiting-for-carrier (reachable only
      // after receipt). SENDING the form (waiting-for-form without a receipt) is
      // NOT servicing access — that customer stays in Customer Interaction.
      // Carried so the servicing-access direct screen opens exactly the
      // customers My Work counted.
      servicing_access: isServicingAccess({
        formReceivedAt: r.form_received_at,
        refusedAt: r.refused_at,
      }),
      // Whether this item is in the CUSTOMER INTERACTION population: the customer
      // has genuinely engaged (reached, a promised callback, or a recorded
      // inbound response via action_context.engagedAt) but the signed
      // authorization has not come back yet. Uses the SAME shared predicate My
      // Work counts with, so the opened interaction population equals the counted
      // one. A refused or servicing-access item is excluded by the predicate.
      customer_interaction: isCustomerInteraction({
        effectiveQueue,
        lastCallOutcome: r.last_call_outcome as CallOutcome | null,
        callbackDate: r.callback_date,
        formReceivedAt: r.form_received_at,
        refusedAt: r.refused_at,
        engagedAt: engagedAtOf(r.action_context),
      }),
      // Research outcome: set below for research-needed items whose every
      // still-missing method has been researched unsuccessfully. Default false.
      research_unsuccessful: false as boolean,
      prereview_id: r.customer_prereviews.id,
      customer: r.customer_prereviews.customers,
      // Optional soft-lease claim (shared by default). is_mine lets the list mark
      // the caller's own commitments; the board is never filtered by this.
      claimed_by_producer_id: r.claimed_by_producer_id,
      claimed_by_name: r.claimed_by_producer_id ? (nameByProducerId.get(r.claimed_by_producer_id) ?? null) : null,
      is_mine: !!r.claimed_by_producer_id && r.claimed_by_producer_id === myProducerId,
      // Not a derived item: this is a real, recorded outreach row.
      virtual: false as boolean,
      customer_id: r.customer_prereviews.customers.id,
    }
  })

  // DERIVED (virtual) onboarding items — project-scoped only.
  //
  // Servicing Agent Onboarding is evaluated from facts: when the project
  // contains the onboarding workflow, EVERY member whose applicable servicing
  // access is not yet confirmed is actionable — even if no outreach record
  // exists yet. We surface those members here as DERIVED items (id: null,
  // virtual: true) computed purely from membership + policy facts. No record is
  // created by this read; the client materializes the durable row on first
  // action via /api/stewardship/ensure-one.
  //
  // This is what makes a member needing access actionable WITHOUT a manual
  // start, while still never writing on a page read. Members whose onboarding is
  // already COMPLETE (access confirmed) are not surfaced — they have advanced to
  // review preparation. Members who already have a recorded outreach row are
  // represented by that row above and are not duplicated here.
  const virtualItems: typeof items = []
  if (projectId && projectCustomerIds && projectCustomerIds.size > 0 && projectHasOnboarding) {
    // Members needing access = project members minus those already represented
    // by a recorded (open, non-refused) outreach row, minus those whose
    // onboarding is derived-COMPLETE (already advanced). No duplication, and
    // completed members are never resurfaced. The derivation (contact facts ->
    // opening queue / call population / intro-email) is the shared helper, so
    // this board list and the My Work counts are built from one computation.
    const recordedCustomerIds = new Set(items.map(it => it.customer_id))
    const derived = await deriveOnboardingPopulation(supabase, projectId, {
      memberCustomerIds: projectCustomerIds,
      excludeCustomerIds: [...recordedCustomerIds, ...onboardingCompleteMemberIds, ...verifyBlockedIds],
    })
    for (const d of derived) {
      virtualItems.push({
        id: null as unknown as string,
        queue: d.queue,
        call_reason: d.callReason,
        research_reason: d.researchReason,
        last_call_outcome: null,
        callback_date: null,
        email_sent_at: null,
        follow_up_due: null,
        form_received_at: null,
        submitted_at: null,
        carrier_correction: null,
        follow_up_due_now: false,
        call_population: d.callPopulation,
        // Never-contacted: no scheduled date, so the project-entry date is the
        // due-since. It is earlier than any email-plus-one-day date, so a no-email
        // first call sorts ahead of everyone who was emailed first.
        due_since: projectEntryByCustomer.get(d.customerId) ?? null,
        is_due_callback: false,
        // A derived onboarding item is untouched by construction (no email sent,
        // no call outcome, no callback), so it is an introductory email exactly
        // when its opening queue is ready-to-email (the helper computes this).
        is_intro_email: d.isIntroEmail,
        // A derived onboarding item has no recorded outreach yet, so no
        // authorization has returned — never in the servicing-access set.
        servicing_access: false,
        // A derived onboarding item has no recorded engagement either (no
        // reached call, callback, or inbound response), so it is never in the
        // customer-interaction set until a real outreach row records contact.
        customer_interaction: false,
        research_unsuccessful: false as boolean,
        prereview_id: null as unknown as string,
        customer: { id: d.customerId, first_name: d.firstName ?? '', last_name: d.lastName ?? '', email: d.email, phone: d.phone },
        claimed_by_producer_id: null,
        claimed_by_name: null,
        is_mine: false,
        virtual: true as boolean,
        customer_id: d.customerId,
      })
    }
  }
  // Merge derived items into the working set so counts and the list include the
  // members who are actionable from facts alone.
  items.push(...virtualItems)

  // Research outcome marking. A Research Needed item (recorded or derived) whose
  // every still-missing contact method has already been researched
  // unsuccessfully is no longer OUTSTANDING research — the look-up was done and
  // nothing was found. It is NOT dropped from the queue: it stays visible in
  // Research Needed, flagged research_unsuccessful so the UI can show
  // "Research unsuccessful — Try again", sort it below the outstanding ones, and
  // reopen the SAME research task on click. The customer is never closed and
  // keeps every other surface; a deliberate re-check or a newly-found value
  // clears the flag on its own (a present value makes the method no longer
  // missing). Only Research Needed items are evaluated; outreach/waiting are
  // untouched. My Work's recommended outstanding-research count excludes these
  // (its own composition applies the same rule), so the recommendation stays
  // clean while the queue keeps the customer reachable.
  let researchOutstanding = 0
  let researchUnsuccessful = 0
  {
    const researchCustomerIds = items
      .filter((it) => it.queue === 'research-needed' && !!it.customer?.id)
      .map((it) => it.customer!.id)
    const researchedByCustomer = researchCustomerIds.length > 0
      ? await readResearchedUnsuccessfullyBatch(supabase, researchCustomerIds)
      : new Map<string, { email: boolean; phone: boolean; address: boolean }>()
    for (const it of items) {
      if (it.queue !== 'research-needed') continue
      const c = it.customer
      if (!c?.id) { researchOutstanding += 1; continue }
      const researched = researchedByCustomer.get(c.id) ?? { email: false, phone: false, address: false }
      // Board research-needed is the email/phone outreach exception only; the
      // mailing address is handled by the Contact Research surface and held
      // present here so it never affects the board count.
      const stillRecommend = stillNeedsResearchRecommendation(
        { hasEmail: !!c.email?.trim(), hasPhone: !!c.phone?.trim(), hasAddress: true },
        researched,
      )
      it.research_unsuccessful = !stillRecommend
      if (stillRecommend) researchOutstanding += 1
      else researchUnsuccessful += 1
    }
  }

  // A population view opened from a My Work count must list EXACTLY what My Work
  // counted: the callable items in that population that this employee can pick
  // up (eligible by capability for the item's projects) and that are not claimed
  // by someone else. My Work applies this same canActOnItem / claimedByOther
  // gate, so with the gate applied here the opened list and the count agree.
  // Resolve each board customer's project set once (only needed for a population
  // view's eligibility test).
  const projectsByCustomer = new Map<string, Set<string>>()
  if (populationFilter) {
    const boardCustomerIds = Array.from(new Set(items.map(it => it.customer?.id).filter((v): v is string => !!v)))
    if (boardCustomerIds.length > 0) {
      const { data: memberships } = await supabase
        .from('project_customers')
        .select('customer_id, project_id')
        .in('customer_id', boardCustomerIds)
      for (const m of (memberships ?? []) as { customer_id: string; project_id: string }[]) {
        const set = projectsByCustomer.get(m.customer_id) ?? new Set<string>()
        set.add(m.project_id)
        projectsByCustomer.set(m.customer_id, set)
      }
    }
  }

  // Whether an item belongs to the given derived population: the two call
  // populations read call_population; the introductory-email population reads the
  // first-touch flag. One place, so membership is defined identically for the
  // filter and the count.
  const inPopulation = (it: (typeof items)[number], pop: PopulationFilter): boolean =>
    pop === 'introductory-emails' ? it.is_intro_email === true
      : pop === 'servicing-access' ? it.servicing_access === true
      : pop === 'customer-interaction' ? it.customer_interaction === true
      // Unable to call: an active outreach customer with NO usable phone, who is
      // not already in an engaged conversation (that is Customer Interaction) and
      // is not a servicing-access item. These are the dead-end-for-calling
      // customers the "People We Can't Call" surface works: find a phone to drop
      // them back into calling, otherwise reach them by email/postal mail.
      // Refused/decided are already excluded from `items` upstream.
      : pop === 'unable-to-call'
        ? !it.customer?.phone?.trim() && it.customer_interaction !== true && it.servicing_access !== true
      : it.call_population === pop

  // The caller's actionable items for a requested population: in that population,
  // pickable by capability, and not claimed by another employee. Mirrors My Work
  // exactly, so the opened set equals the counted set.
  const isActionableToMe = (it: (typeof items)[number], pop: PopulationFilter): boolean => {
    if (!inPopulation(it, pop)) return false
    const itemProjects = projectsByCustomer.get(it.customer?.id ?? '') ?? new Set<string>()
    if (!canActOnItem(myProfile, 'outreach', outreachRequiredQual, itemProjects)) return false
    if (claimedByOther(it.claimed_by_producer_id, myProducerId)) return false
    return true
  }

  // When a population is requested, return exactly that population's customers
  // this employee can act on — the SAME set My Work counted — regardless of each
  // item's stored queue. Without a population filter the board is the unscoped,
  // unfiltered view (presentation only; never filtered by claim/eligibility).
  const visibleItems = populationFilter
    ? items.filter(it => isActionableToMe(it, populationFilter))
    : deriveEmailFilter
      ? // A Ready-to-Email filter lists items whose EFFECTIVE queue is
        // ready-to-email (stored ready-to-email plus the opening items upgraded
        // live by a newly-added email), which the DB eq could not express.
        items.filter(it => it.queue === 'ready-to-email')
      : items

  // The ONE call list is worked in a deliberate order (not the raw updated_at
  // the board query used): promised callbacks that have come due first (customer
  // commitments), earliest first; then everyone else owed a call by how long
  // they have been owed it (due_since), oldest first — so a never-contacted
  // no-email customer (project-entry date) leads, overdue retries follow by how
  // overdue they are, and freshly-due calls come last. Skipping is a client-side
  // session reorder only; it never changes this standing order.
  if (populationFilter === 'calls-due') {
    visibleItems.sort((a, b) =>
      compareCallListOrder(
        { isDueCallback: a.is_due_callback, dueSince: a.due_since },
        { isDueCallback: b.is_due_callback, dueSince: b.due_since },
      ),
    )
  }

  const counts = Object.fromEntries(
    (Object.keys(QUEUE_META) as OutreachQueue[]).map(q => [q, 0]),
  ) as Record<OutreachQueue, number>
  for (const it of items) counts[it.queue] += 1
  // The Research Needed board TILE shows the OUTSTANDING count — research still
  // to do — so the headline recommendation is never inflated by customers whose
  // research already came up empty. The unsuccessful ones remain in the opened
  // list (sorted below, flagged "Try again"); the split is reported separately
  // in research_counts so the two are distinguished rather than confused.
  counts['research-needed'] = researchOutstanding
  // Population counts for the board header. In a population view they reflect the
  // caller-actionable sets (eligible + unclaimed), matching My Work's counts and
  // the list length above. In the unscoped board they are the raw population
  // sizes (presentation only).
  const populationCounts = populationFilter
    ? {
        'calls-due': items.filter(it => isActionableToMe(it, 'calls-due')).length,
        'introductory-emails': items.filter(it => isActionableToMe(it, 'introductory-emails')).length,
        'servicing-access': items.filter(it => isActionableToMe(it, 'servicing-access')).length,
        'customer-interaction': items.filter(it => isActionableToMe(it, 'customer-interaction')).length,
        'unable-to-call': items.filter(it => isActionableToMe(it, 'unable-to-call')).length,
      }
    : {
        'calls-due': items.filter(it => it.call_population === 'calls-due').length,
        'introductory-emails': items.filter(it => it.is_intro_email === true).length,
        'servicing-access': items.filter(it => it.servicing_access === true).length,
        'customer-interaction': items.filter(it => it.customer_interaction === true).length,
        'unable-to-call': items.filter(it => inPopulation(it, 'unable-to-call')).length,
      }

  // Last recorded interaction, for the Customer Interaction relationship list.
  // The redesigned opening screen lists each engaged customer with their last
  // recorded interaction and next follow-up; follow_up_due/callback_date are
  // already on each item, but "last interaction" is derived from the one history
  // system (case_touches). Compute it ONLY for the customer-interaction
  // population view (never on the unscoped board) with a single batched query —
  // the newest touched_at per listed customer — so the enrichment adds no
  // per-row cost and no new store. Items without a recorded touch carry null.
  if (populationFilter === 'customer-interaction' && visibleItems.length > 0) {
    const listedCustomerIds = Array.from(
      new Set(visibleItems.map(it => it.customer?.id).filter((v): v is string => !!v)),
    )
    if (listedCustomerIds.length > 0) {
      // Read the one durable history (case_touches) for the listed customers and
      // run it through the SAME shared history model the workbench uses
      // (buildCustomerHistory), so the list's "last interaction" is derived from
      // recorded history, not re-invented. The newest event gives both WHEN the
      // last interaction happened and WHAT it was — its event-specific heading
      // (timelineHeading, e.g. "Email Received", "Customer Reached"), falling
      // back to the grouped summary. One batched read for the whole list.
      // Collect every listed customer's touches, newest first. PostgREST caps a
      // single result at ~1000 rows, so a one-shot query would silently truncate
      // the oldest customers' rows once the combined history crosses that cap —
      // and then those customers would show a wrong or missing "last
      // interaction". Page through with .range() until a short page proves the
      // end is reached, so every customer's full history is represented
      // regardless of total volume and the grouped latest interaction is never
      // split across a page boundary. For the realistic conversation list this
      // is a single page; a very large history simply pages to completion.
      const PAGE = 1000
      const rowsByCustomer = new Map<string, HistoryTouchRow[]>()
      for (let from = 0; ; from += PAGE) {
        const { data: page } = await supabase
          .from('case_touches')
          .select('id, touch_type, notes, touched_at, touched_by, customer_id')
          .in('customer_id', listedCustomerIds)
          .order('touched_at', { ascending: false })
          .range(from, from + PAGE - 1)
        const rows = (page ?? []) as (HistoryTouchRow & { customer_id: string | null })[]
        for (const t of rows) {
          if (!t.customer_id) continue
          const list = rowsByCustomer.get(t.customer_id) ?? []
          list.push({ id: t.id, touch_type: t.touch_type, notes: t.notes, touched_at: t.touched_at, touched_by: t.touched_by })
          rowsByCustomer.set(t.customer_id, list)
        }
        if (rows.length < PAGE) break
      }
      // The newest recorded interaction per customer: its timestamp and its
      // event-specific type heading, from the shared history model.
      const lastByCustomer = new Map<string, { at: string; type: string }>()
      for (const [cid, rows] of rowsByCustomer) {
        // buildCustomerHistory returns events newest-first; the first is the
        // last recorded interaction.
        const events = buildCustomerHistory(rows, actorTimeZone)
        const latest = events[0]
        if (latest) {
          lastByCustomer.set(cid, { at: latest.at, type: latest.timelineHeading ?? latest.summary })
        }
      }
      for (const it of visibleItems) {
        const cid = it.customer?.id
        const lastEvent = cid ? lastByCustomer.get(cid) ?? null : null
        const last = lastEvent?.at ?? null
        const lastType = lastEvent?.type ?? null
        // The single next-follow-up date shown on the list: the promised
        // callback (pre-authorization) or the signature chase date
        // (waiting-for-form, form not yet received). callback_date is date-only;
        // follow_up_due is an instant, shown as its date.
        const awaitingSignature = it.queue === 'waiting-for-form' && it.form_received_at == null
        const nextFollowUp =
          it.callback_date ??
          (awaitingSignature && it.follow_up_due ? it.follow_up_due.slice(0, 10) : null)
        // Whether that follow-up is DUE on the actor's calendar, so the list can
        // surface overdue/due first. Pre-authorization uses the date-only
        // callback test; awaiting-signature reuses the waiting follow-up test
        // (follow_up_due_now already computes it for waiting queues).
        const followUpDue =
          isCallbackDue(it.callback_date, actorTimeZone) ||
          (awaitingSignature && it.follow_up_due_now === true)
        Object.assign(it as typeof it & {
          last_touch_at: string | null
          last_interaction_type: string | null
          next_follow_up: string | null
          interaction_follow_up_due: boolean
        }, {
          last_touch_at: last,
          last_interaction_type: lastType,
          next_follow_up: nextFollowUp,
          interaction_follow_up_due: followUpDue,
        })
      }
    }
  }

  return Response.json({
    data: {
      items: visibleItems,
      counts,
      population_counts: populationCounts,
      // Research Needed split: outstanding (still to do, = counts.research-needed)
      // and unsuccessful (researched, nothing found — kept visible for a
      // deliberate retry). Reported distinctly so the queue never conflates the
      // actionable recommendation with the already-researched holdovers.
      research_counts: { outstanding: researchOutstanding, unsuccessful: researchUnsuccessful },
      my_producer_id: myProducerId,
    },
  })
}
