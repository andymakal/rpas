/**
 * Stewardship / capture outreach — shared queue model and transition rules.
 *
 * This mirrors the servicing-recovery prototype's state machine
 * (src/components/servicing-recovery/data.ts) but is the DURABLE version: these
 * types match the stewardship_outreach table and drive the real API routes.
 *
 * Settled rules enforced here:
 *   - No automatic lost/closed state. Every terminal-looking outcome is an
 *     explicit human-recorded value; the system never closes an item on its own.
 *   - Calls are to customers, not carriers.
 *   - Carrier confirmation does NOT create a review; it confirms servicing
 *     access (service_policies.sa_status = 'confirmed') PER POLICY. Each policy
 *     keeps its own status; confirming one never changes another. Outreach stays
 *     actionable while any request policy still needs access, and ends only once
 *     every request policy is confirmed. (Separately, the 1035 review advances to
 *     operations prep as soon as the permanent policies are confirmed — term
 *     policies are still pursued in outreach but never block that advancement.)
 */

export type OutreachQueue =
  | 'ready-to-email'
  | 'ready-to-call'
  | 'research-needed'
  | 'waiting-for-response'
  | 'waiting-for-form'
  | 'waiting-for-carrier'

export const OUTREACH_QUEUES: OutreachQueue[] = [
  'ready-to-email',
  'ready-to-call',
  'research-needed',
  'waiting-for-response',
  'waiting-for-form',
  'waiting-for-carrier',
]

export type CallReason = 'no-email' | 'email-bounced' | 'no-response' | 'callback-due'
export type ResearchReason = 'no-contact' | 'bad-number' | 'bounce-no-phone'
export type CallOutcome = 'reached' | 'voicemail' | 'bad-number' | 'not-interested' | 'callback'

/**
 * A non-call channel's recorded outcome within a coordinated attempt, using the
 * IPF grouping vocabulary mapped to Right Path:
 *   - 'touch'      a real completed send (voicemail left, text sent, email sent,
 *                  postal sent).
 *   - 'no_contact' the channel was attempted but not completed (an ordinary
 *                  non-send; recorded so the attempt is honest).
 *   - 'unusable'   the channel cannot deliver (full mailbox, bouncing text or
 *                  email). A recorded usability fact; never a touch.
 * These never influence cadence/timing (IPF Decision Engine Boundary); they feed
 * the touch grouping and contact-method usability only.
 */
export type AttemptChannelOutcome = 'touch' | 'no_contact' | 'unusable'

/** The three contact facts the customer can confirm during onboarding. */
export type ContactField = 'phone' | 'email' | 'address'

/** How the authorization form is delivered to the customer. */
export type FormDeliveryMethod = 'email' | 'postal'

/**
 * Days to wait for a reply to the INITIAL servicing-agent email before the item
 * resurfaces for a phone call. Two days per the onboarding spec. Applied as
 * follow_up_due when the email is recorded sent; deriveFollowUpRouting promotes
 * the item to Ready to Call (no-response) once it lapses.
 */
export const INITIAL_EMAIL_FOLLOW_UP_DAYS = 2

/**
 * Default spacing (in days) between automatic follow-up attempts after an
 * unsuccessful CALL (a voicemail with no promised callback). There is
 * deliberately NO attempt limit and NO attempt counter: each voicemail simply
 * rolls the next follow-up forward by this many days. A human decides to stop;
 * the system never caps attempts or auto-closes.
 */
export const FOLLOW_UP_INTERVAL_DAYS = 2

/**
 * How many days to wait before nudging a follow-up on work that is waiting on
 * the CUSTOMER to return the signed form (waiting-for-form) or on the CARRIER to
 * confirm (waiting-for-carrier). These are legitimately waiting states, so the
 * nudge does NOT change the queue; it just marks the item follow-up-due so it
 * resurfaces for a chase. Rolled forward on each nudge; no attempt limit.
 */
export const AWAITING_SIGNATURE_FOLLOW_UP_DAYS = 5
export const AWAITING_CARRIER_FOLLOW_UP_DAYS = 7

export interface QueueMeta {
  id: OutreachQueue
  label: string
  blurb: string
  kind: 'action' | 'waiting'
}

export const QUEUE_META: Record<OutreachQueue, QueueMeta> = {
  'ready-to-email': {
    id: 'ready-to-email',
    label: 'Ready to Email',
    blurb: 'A usable email exists. Send the initial servicing-agent outreach.',
    kind: 'action',
  },
  'ready-to-call': {
    id: 'ready-to-call',
    label: 'Ready to Call',
    blurb: 'Customers ready for a call.',
    kind: 'action',
  },
  'research-needed': {
    id: 'research-needed',
    label: 'Research Needed',
    blurb: 'Usable contact information is missing or has failed. Exception path only.',
    kind: 'action',
  },
  'waiting-for-response': {
    id: 'waiting-for-response',
    label: 'Waiting for Response',
    blurb: 'Initial email sent and still inside the follow-up window.',
    kind: 'waiting',
  },
  'waiting-for-form': {
    id: 'waiting-for-form',
    label: 'Waiting for Form',
    blurb: 'Customer engaged and the servicing-agent form has been sent.',
    kind: 'waiting',
  },
  'waiting-for-carrier': {
    id: 'waiting-for-carrier',
    label: 'Waiting for Carrier',
    blurb: 'Signed form submitted. Awaiting carrier confirmation of servicing agent.',
    kind: 'waiting',
  },
}

/**
 * Intake routing — TRUST BUT VERIFY: use existing contact info without
 * pre-verifying it.
 *   email exists              -> Ready to Email
 *   no email but phone exists  -> Ready to Call (reason: no-email)
 *   no usable email or phone   -> Research Needed (reason: no-contact)
 */
export function initialQueue(contact: { email: string | null; phone: string | null }): {
  queue: OutreachQueue
  call_reason: CallReason | null
  research_reason: ResearchReason | null
} {
  const hasEmail = !!contact.email?.trim()
  const hasPhone = !!contact.phone?.trim()
  if (hasEmail) return { queue: 'ready-to-email', call_reason: null, research_reason: null }
  if (hasPhone) return { queue: 'ready-to-call', call_reason: 'no-email', research_reason: null }
  return { queue: 'research-needed', call_reason: null, research_reason: 'no-contact' }
}

/**
 * The actions a worker can take on an outreach item. Each returns the fields to
 * patch on the stewardship_outreach row (and, for carrier-confirm, a signal to
 * update service_policies). Transitions are explicit; nothing auto-advances.
 */
export type OutreachAction =
  // next_call_date is the cadence-resolved first-call date (YYYY-MM-DD), computed
  // by the route from the attempt history + actor calendar. Supplied so the pure
  // transition stays free of time-math and timezone concerns: after the intro
  // email the first call is due per the cadence (24h for the first attempt).
  // follow_up_days remains as a legacy fallback when no date is supplied.
  | { type: 'email-sent'; follow_up_days?: number; next_call_date?: string | null }
  | { type: 'email-bounced' }        // emailed outreach bounced
  // next_call_date is the cadence-resolved next automatic call date (YYYY-MM-DD)
  // for an unsuccessful (voicemail) call, computed by the route from the grouped
  // attempt history. Supplied so applyAction stays pure (no time-math/timezone).
  // When absent, the legacy flat FOLLOW_UP_INTERVAL_DAYS spacing is used.
  // `note` is the optional employee Call Notes text, saved WITH this interaction
  // (appended to the recorded touch), never as a separate history entry.
  | { type: 'call-outcome'; outcome: CallOutcome; callback_date?: string | null; next_call_date?: string | null; note?: string | null }
  // ONE coordinated multi-channel outreach attempt (adapted from IPF
  // record_outreach_grouping). It records the outcome of each channel used in a
  // single reach-out AND advances the workflow, so the employee records the
  // activity ONCE. The call outcome (when a call channel was used) drives the
  // workflow transition exactly like call-outcome; the voicemail/text/email/
  // postal outcomes are recorded as individual touches by the route (one
  // grouping at a shared timestamp) and never influence cadence/timing. An
  // attempt with no call channel (e.g. an email-only reach-out from Ready to
  // Email) records its touches and, when it is a plain non-reaching attempt on a
  // callable customer, schedules the next call via next_call_date without
  // forcing a call transition. Channel outcomes use the IPF vocabulary
  // (touch / no_contact / unusable); only the CALL channel carries a workflow
  // CallOutcome.
  | {
      type: 'record-attempt'
      /** The call channel's workflow outcome, when a call was placed in this
       * attempt. Omitted when the attempt used no call channel. */
      call?: CallOutcome | null
      /** Promised callback date (YYYY-MM-DD) when call === 'callback'. */
      callback_date?: string | null
      /** The callback time as the customer gave it, for the history sentence
       * (e.g. "12/22/2026 · any time", "Any day · 12–3"). */
      callback_label?: string | null
      /** Reached, wants to discuss something else, booked with a producer: who
       * and when, for the history sentence (e.g. "with Ashley Smith on 01/06/2027
       * at 2:00 PM"). Recorded as a callback the day after the appointment. */
      divert_label?: string | null
      /** Per-channel recorded outcomes (for the touch grouping + usability).
       * Absent channel = not offered on this attempt. */
      voicemail?: AttemptChannelOutcome | null
      text?: AttemptChannelOutcome | null
      email?: AttemptChannelOutcome | null
      postal?: AttemptChannelOutcome | null
      /** The cadence-resolved next automatic call date (YYYY-MM-DD), supplied by
       * the route, used when the attempt schedules another call. */
      next_call_date?: string | null
      /** The optional employee Call Notes text, saved WITH this interaction
       * (appended to the recorded call touch), never a separate history entry. */
      note?: string | null
    }
  // The servicing-agent form is (re)sent. `reached` marks the SINGLE completion
  // of a live "Agreed to authorize" call: the customer was reached AND the form
  // was sent, recorded together at this one explicit action rather than a
  // premature reached record on decision selection. When set (and the customer
  // is not already recorded reached), the reducer also stamps the reached call
  // outcome so the one completion carries the reached fact; the route writes the
  // reached call touch and the engagement marker alongside the form-sent touch.
  // `alreadyHeld` true means the customer already had the form (it rode the
  // introductory email), so nothing was sent — the recorded history says they
  // already have it and agreed to return it, rather than a fictitious send.
  | { type: 'form-sent'; reached?: boolean; alreadyHeld?: boolean; note?: string | null }
  // Signed form came back on its own after the intro email (which already
  // carried the form) — advance to waiting-for-form WITHOUT recording a second
  // send. Distinct from form-sent so no fictitious mailing is logged.
  | { type: 'form-returned' }
  | { type: 'research-found'; found: 'email' | 'phone' | 'nothing' }
  | { type: 'form-received' }        // signed form came back (before submit)
  | { type: 'submit-to-carrier' }
  | { type: 'carrier-correction'; note: string }
  // Carrier confirmation is PER POLICY: the carrier confirms the servicing agent
  // on one policy at a time, so each confirmation names the policy it applies
  // to. Confirming one policy never changes another. Outreach ends only once
  // every request policy is confirmed — that completion is decided by the route
  // after it re-reads the request policies' statuses, not here.
  | { type: 'carrier-confirmed'; policy_id: string }
  // Record that the customer confirmed a specific contact value is correct.
  // Pure workflow state only; persisting the confirmation timestamp is a
  // side-effect the route performs. Verification never changes the queue.
  | { type: 'verify-contact'; field: ContactField; verified: boolean }
  // Record which channel the authorization form is delivered through. An
  // operator decision that does not, by itself, change the queue.
  | { type: 'set-delivery-method'; method: FormDeliveryMethod }
  // Reopen a refused item: clear refused_at and return it to active outreach.
  // The deliberate, human-initiated reversal of an explicit refusal.
  | { type: 'reopen' }
  // Record a follow-up chase on a waiting item (awaiting the signed form or
  // carrier confirmation) and schedule the next one. Stays in the same waiting
  // queue; rolls follow_up_due forward by that queue's interval. No attempt cap.
  | { type: 'record-follow-up' }
  // Record a FOLLOW-UP COMMITMENT in an active conversation (Customer
  // Interaction) WITHOUT a phone call: the employee promised to follow up with
  // the customer on a date. Sets the promised date (callback_date) and marks the
  // item callback-due so the follow-up surfaces when due, exactly like a
  // promised callback — but it is recorded directly from the conversation, not
  // as the outcome of a placed call. Valid across every Customer Interaction
  // stage: the pre-authorization funnel sets a promised callback date;
  // waiting-for-form (signed authorization sent, not yet returned) sets the
  // signature-chase date, keeping the stage. Never valid in the carrier stage or
  // once the form is in hand. The route also stamps engagement and logs the
  // commitment to Customer History, so the conversation persists through later
  // unsuccessful attempts.
  | { type: 'set-follow-up'; follow_up_date: string }
  // Mark the CURRENT follow-up commitment DONE without scheduling another, so it
  // stops appearing overdue. The next due follow-up only reappears when one is
  // deliberately scheduled. The route logs the completion to Customer History.
  | { type: 'complete-follow-up' }
  // Record an EXPLICIT customer refusal to stop outreach, channel-agnostic (the
  // customer declined by email, phone, or text). Sets refused_at, exactly like a
  // 'not-interested' call outcome, but WITHOUT requiring a placed call, so a
  // refusal received by email/text can be recorded directly from Customer
  // Interaction. Reversible via reopen; never an automatic terminal state.
  | { type: 'refuse' }

export interface OutreachState {
  queue: OutreachQueue
  call_reason: CallReason | null
  research_reason: ResearchReason | null
  last_call_outcome: CallOutcome | null
  callback_date: string | null
  email_sent_at: string | null
  /**
   * The email address the introductory/authorization email was actually sent
   * to, stamped by the route at send time. Null when no introduction has gone
   * out. A mismatch with the customer's CURRENT usable email, while still in the
   * pre-authorization funnel, means the introduction reached an address the
   * customer no longer has, so it is re-offered for the new address (see
   * introNeededForReplacedEmail / deriveEmailRouting). Past authorization it is
   * never re-offered.
   */
  intro_email_recipient: string | null
  follow_up_due: string | null
  form_received_at: string | null
  submitted_at: string | null
  carrier_correction: string | null
  // Chosen authorization-form delivery channel; null until the worker picks one.
  form_delivery_method: FormDeliveryMethod | null
  // When set, the customer explicitly declined further outreach. The item is
  // suppressed from actionable/resurfacing reads until an explicit reopen clears
  // it. Human-recorded, reversible; never an automatic lost/closed state.
  refused_at: string | null
  /**
   * Whether the customer currently has a usable phone. Not stored on the
   * outreach row (contact facts live on customers); supplied by the caller so
   * email-bounce routing is deterministic: bounce + phone -> Ready to Call,
   * bounce + no phone -> Research Needed.
   */
  has_usable_phone: boolean
}

export type OutreachPatch = Partial<OutreachState>

/** The result of applying an action: the outreach patch plus optional side effects. */
export interface TransitionResult {
  patch: OutreachPatch
  /**
   * When set, this ONE request policy should move to sa_status = 'confirmed'.
   * Carrier confirmation is per policy; the route confirms exactly this policy
   * and never touches the others. Whether the outreach then ends is decided by
   * the route after re-reading every request policy's status — not here, because
   * the pure transition cannot see the other policies' current statuses.
   */
  confirmPolicyId?: string
  error?: string
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso)
  d.setDate(d.getDate() + days)
  return d.toISOString()
}

/**
 * The derived call ACTION POPULATION an open item belongs to, if any. This is
 * the single shared definition both My Work (counting the population) and the
 * board route (opening it) use, so the counted set and the opened set are always
 * identical (Rule 1). Callability is independent of the stored queue: a customer
 * is owed a call exactly when they are in Ready to Call (see below).
 *
 *   - 'calls-due'          callable AND a scheduled call has arrived: a promised
 *                          callback due today, or an automatic cadence retry
 *                          that came due (the item was promoted from
 *                          waiting-for-response to Ready to Call, which durably
 *                          stamps call_reason = 'no-response'). Due status is
 *                          read from DURABLE row state (call_reason + a due
 *                          callback_date), so it survives repeated reads,
 *                          refreshes, and the queue transition until the
 *                          scheduled call is actually handled.
 *   - null                 not a call opportunity (no usable phone, or a
 *                          non-actionable / research / waiting-not-due state).
 */
export type CallPopulation = 'calls-due'

/**
 * Whether an open item is an INTRODUCTORY EMAIL: the first-touch subset of Ready
 * to Email. The introductory servicing-agent email (which carries the
 * authorization form) is the OPENING action for a customer whose workflow has
 * not started — effective queue ready-to-email AND no recorded activity yet (no
 * email sent, no call outcome, no promised callback). A Ready-to-Email item that
 * has already been emailed or called is NOT an introduction, so this never
 * assumes every Ready to Email needs one.
 *
 * This is the ONE shared definition both My Work (counting the introductory-email
 * population) and the board route (opening it) use, so the counted set and the
 * opened set are always identical — the same contract callPopulationOf gives the
 * call populations.
 */
export function isIntroductoryEmail(input: {
  /** Effective queue after email re-derivation (deriveEmailRouting applied). */
  effectiveQueue: OutreachQueue
  emailSentAt: string | null
  lastCallOutcome: CallOutcome | null
  callbackDate: string | null
  /** The customer's CURRENT usable email (canonicalized), for the replaced-
   * address re-offer. Optional for back-compat; omitting it preserves the
   * original "untouched opener" behavior. */
  currentEmail?: string | null
  /** The address the prior introduction was sent to (stewardship_outreach
   * .intro_email_recipient). */
  introEmailRecipient?: string | null
  /** Whether the customer has genuinely engaged (isEngaged). An engaged customer
   * has left routine calling for Customer Interaction, so they are never offered
   * an introductory email. Optional for back-compat; omitting it (or false)
   * preserves the original behavior. */
  engaged?: boolean
}): boolean {
  if (input.effectiveQueue !== 'ready-to-email') return false
  // An engaged customer belongs to Customer Interaction, not the introductory-
  // email population — recording an inbound response moves them out of routine
  // first-touch outreach even though no email has been SENT yet.
  if (input.engaged) return false
  // The classic case: a first-touch opener with no workflow activity yet.
  const untouchedOpener =
    input.emailSentAt == null &&
    input.lastCallOutcome == null &&
    input.callbackDate == null
  if (untouchedOpener) return true
  // The replaced-address case: an introduction already went out, but to an
  // address the customer no longer has. deriveEmailRouting only routes such an
  // item back to ready-to-email while it is still in the pre-authorization
  // funnel, so reaching ready-to-email here already means re-offering is
  // allowed. The introduction is available again for the new address.
  return introNeededForReplacedEmail({
    emailSentAt: input.emailSentAt,
    currentEmail: input.currentEmail ?? null,
    introEmailRecipient: input.introEmailRecipient ?? null,
  })
}

/** Canonicalize an email for recipient comparison: trimmed + lowercased, or
 * null when blank. A plain comparison then tells a replaced address from the
 * same one re-typed with different case/whitespace. */
export function normalizeRecipientEmail(v: string | null | undefined): string | null {
  const t = (v ?? '').trim().toLowerCase()
  return t.length > 0 ? t : null
}

/**
 * Whether an introduction that was already sent should be OFFERED AGAIN because
 * it went to an address the customer no longer has. True only when: an
 * introduction was recorded (emailSentAt set), the customer now HAS a usable
 * email, and that current email differs from the address the introduction was
 * sent to. The funnel-stage guard (never past authorization) is applied by
 * deriveEmailRouting, which is the only thing that can route such an item back
 * to ready-to-email; this predicate is purely the recipient-mismatch fact.
 *
 * A legacy introduction with NO recorded recipient (intro_email_recipient null
 * but email_sent_at set) is treated conservatively as already delivered to the
 * address on file — not re-offered — so pre-existing sends are never resurfaced
 * spuriously.
 */
export function introNeededForReplacedEmail(input: {
  emailSentAt: string | null
  currentEmail: string | null
  introEmailRecipient: string | null
}): boolean {
  if (input.emailSentAt == null) return false
  const current = normalizeRecipientEmail(input.currentEmail)
  const sentTo = normalizeRecipientEmail(input.introEmailRecipient)
  if (current == null) return false // no usable email now: nothing to re-offer
  if (sentTo == null) return false // legacy send with no recorded recipient
  return current !== sentTo
}

/**
 * One row's place in the single call list's working order. `isDueCallback` is a
 * customer commitment (a promised callback that has come due) and sorts ahead of
 * all routine calling. `dueSince` is the date the customer has been owed a call
 * since — a due callback's date, else the scheduled next-call date, else the
 * project-entry date for a never-contacted customer. A missing date sorts last.
 */
export interface CallListSortKey {
  isDueCallback: boolean
  dueSince: string | null
}

/**
 * Compare two call-list rows for the standing working order: due callbacks
 * first, then everyone else by how long they have been owed a call (oldest
 * first). Pure and deterministic; the board route applies it, skipping is a
 * separate client-side session reorder that never changes this order.
 */
export function compareCallListOrder(a: CallListSortKey, b: CallListSortKey): number {
  if (a.isDueCallback !== b.isDueCallback) return a.isDueCallback ? -1 : 1
  const ms = (v: string | null): number => {
    if (!v) return Number.POSITIVE_INFINITY
    const t = Date.parse(v)
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
  }
  return ms(a.dueSince) - ms(b.dueSince)
}

export function callPopulationOf(input: {
  /** Effective queue after follow-up promotion (deriveFollowUpRouting applied). */
  effectiveQueue: OutreachQueue
  /**
   * The item's durable call_reason. A cadence retry that came due is persisted
   * as 'no-response' by the follow-up promotion (deriveFollowUpRouting only
   * stamps it once follow_up_due has lapsed), so 'no-response' is a durable
   * fact that the retry IS due now. A promised callback is persisted as
   * 'callback-due' the MOMENT it is scheduled, with its due date in the future,
   * so 'callback-due' records only that a callback is promised — NOT that it is
   * due now. Whether that callback has actually come due is carried separately
   * by `callbackDue` (date on/before today on the actor's calendar).
   */
  callReason: CallReason | null
  /** Whether the customer has a usable phone (callable at all). */
  hasUsablePhone: boolean
  /** Whether a promised callback is due today (actor calendar; caller decides). */
  callbackDue: boolean
  /** Whether the customer has genuinely engaged (isEngaged). An engaged customer
   * has left routine calling for Customer Interaction, where their conversation
   * (including any promised callback) is worked, so they are not surfaced in the
   * generic call populations. Optional for back-compat; omitting it (or false)
   * preserves the original behavior. */
  engaged?: boolean
}): CallPopulation | null {
  if (!input.hasUsablePhone) return null
  // An engaged customer belongs to Customer Interaction, not routine calling.
  // Their active conversation — including a promised callback — is worked there,
  // so they are never surfaced in the call list.
  if (input.engaged) return null
  // ONE call list: a customer is owed a call exactly when they are in Ready to
  // Call. Waiting for Response is the cadence hold (not callable until its
  // business-day date arrives and it is promoted here). Ready to Email is email
  // first, so not a call yet.
  if (input.effectiveQueue !== 'ready-to-call') return null
  // A promised callback whose date has not arrived is a commitment, not owed
  // work: it comes onto the list on its date.
  if (input.callReason === 'callback-due' && !input.callbackDue) return null
  return 'calls-due'
}

/**
 * Normalize a date-only (YYYY-MM-DD) cadence date to a storable ISO instant for
 * follow_up_due. The board/My Work/Daily Direction reads compare follow_up_due
 * as a date, so a start-of-day UTC instant preserves the intended due DATE. A
 * value that is already a full ISO instant is passed through unchanged. The
 * cadence computes the date on the actor's calendar; this only widens it to the
 * timestamptz column's type without inventing a clock time.
 */
function dateOnlyToIso(dateOnly: string): string {
  const trimmed = dateOnly.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T00:00:00.000Z`
  return trimmed
}

/**
 * The outreach patch for one CALL outcome, independent of the stored queue. This
 * is the single place the call-outcome -> workflow transition lives, so both the
 * queue-gated `call-outcome` action and the queue-independent `record-attempt`
 * action produce identical workflow progress for the same outcome. The caller
 * decides whether a queue gate applies; this only maps outcome -> patch.
 */
function callOutcomePatch(
  outcome: CallOutcome,
  opts: { callback_date?: string | null; next_call_date?: string | null },
): OutreachPatch {
  switch (outcome) {
    case 'reached':
      // Reached: stay in the call flow until the form is sent (next action).
      return { last_call_outcome: 'reached' }
    case 'bad-number':
      return {
        last_call_outcome: 'bad-number',
        queue: 'research-needed',
        research_reason: 'bad-number',
        call_reason: null,
      }
    case 'callback':
      return {
        last_call_outcome: 'callback',
        callback_date: opts.callback_date ?? null,
        queue: 'ready-to-call',
        call_reason: 'callback-due',
      }
    case 'voicemail':
      // Left a voicemail: schedule the NEXT attempt per the escalating cadence
      // and WAIT until it is due. Resurfaces to Ready to Call (no-response) via
      // deriveFollowUpRouting once the scheduled date arrives. No attempt limit;
      // nothing auto-closes.
      return {
        last_call_outcome: 'voicemail',
        queue: 'waiting-for-response',
        call_reason: null,
        research_reason: null,
        follow_up_due: opts.next_call_date
          ? dateOnlyToIso(opts.next_call_date)
          : addDays(new Date().toISOString(), FOLLOW_UP_INTERVAL_DAYS),
      }
    case 'not-interested':
      // Explicit refusal: STOP further outreach (reversible via reopen). Not an
      // automatic lost/closed state.
      return {
        last_call_outcome: 'not-interested',
        refused_at: new Date().toISOString(),
        follow_up_due: null,
        call_reason: null,
      }
  }
}

/**
 * The queues from which a call outcome drives the pre-authorization call-flow
 * transition. In every OTHER queue a call is a CHASE on the current stage (e.g.
 * calling to chase the signed form while awaiting it, or the carrier), so it
 * must preserve the stage and never move the customer backward.
 */
const CALL_FLOW_QUEUES: readonly OutreachQueue[] = ['ready-to-call', 'waiting-for-response', 'ready-to-email']

/**
 * The PRE-AUTHORIZATION funnel: the states before the signed form is in hand.
 * In these states calling, emailing, texting, and research are INDEPENDENT
 * channels — any of them may be used at any time, and recording one may update
 * the recommended-next-step queue. Once past this funnel (waiting-for-form /
 * waiting-for-carrier), a contact attempt is a CHASE that records history but
 * never moves the customer backward through authorization or carrier servicing.
 * Research Needed is part of the funnel (it is just "we still need usable
 * contact"), so finding contact there, or emailing/calling a researched
 * customer, is ordinary pre-authorization work.
 */
const PRE_AUTH_QUEUES: readonly OutreachQueue[] = [
  'ready-to-email',
  'ready-to-call',
  'research-needed',
  'waiting-for-response',
]

/** Whether the item is still in the pre-authorization funnel (channels are
 * independent and may reroute the recommended next step). */
function inPreAuthFunnel(queue: OutreachQueue): boolean {
  return PRE_AUTH_QUEUES.includes(queue)
}

/**
 * Apply a call outcome WITHOUT ever moving the customer backward through
 * authorization or carrier servicing. In the pre-authorization call flow
 * (ready-to-call / waiting-for-response / ready-to-email) the outcome drives the
 * normal call-flow transition. In an authorization/carrier waiting stage
 * (waiting-for-form / waiting-for-carrier) a call is a chase: it records
 * last_call_outcome for history but leaves the stage and its scheduled chase
 * untouched. 'not-interested' is the single exception that always applies, since
 * an explicit refusal stops outreach from any stage (reversible via reopen).
 */
function callOutcomeInStage(
  state: OutreachState,
  outcome: CallOutcome,
  opts: { callback_date?: string | null; next_call_date?: string | null },
): OutreachPatch {
  if (CALL_FLOW_QUEUES.includes(state.queue) || outcome === 'not-interested') {
    return callOutcomePatch(outcome, opts)
  }
  // Authorization / carrier stage (or any non-call-flow waiting state): record
  // the call outcome only; never change the queue or the stage's schedule.
  return { last_call_outcome: outcome }
}

/**
 * Deterministic derived routing for overdue waiting-for-response items.
 *
 * When the follow-up window has lapsed with no response, the item should move
 * to the next real action — but the follow-up after an email is a CALL, and a
 * call is only a real action when a usable phone exists. So the lapse is gated
 * on callability, mirroring the email-bounce rule:
 *   - usable phone  -> Ready to Call (reason: no-response); the cadence call is due.
 *   - no usable phone -> Research Needed (reason: bounce-no-phone). The email
 *     follow-up window lapsed with no phone to call, so the item is NOT turned
 *     into an actionable call (which would have no number to dial); instead it
 *     surfaces as contact research for the missing phone. Outreach progress is
 *     preserved (the item is not reset and not refused), and the customer stays
 *     eligible for missing-phone research.
 *
 * Derived from follow_up_due vs now plus the callability fact, so overdue work
 * surfaces in the right queue without manual housekeeping. Returns a patch to
 * apply, or null when nothing is overdue.
 *
 * `has_usable_phone` is optional for back-compat; when omitted it defaults to
 * true (the prior behavior), but all live reads pass the real fact so a
 * phoneless follow-up never becomes an actionable call. A REFUSED item is never
 * resurfaced: an explicit refusal stops outreach until a deliberate reopen.
 */
export function deriveFollowUpRouting(
  state: Pick<OutreachState, 'queue' | 'follow_up_due'> & {
    refused_at?: string | null
    has_usable_phone?: boolean
  },
  now: Date = new Date(),
): OutreachPatch | null {
  if (state.refused_at) return null
  if (state.queue !== 'waiting-for-response') return null
  if (!state.follow_up_due) return null
  if (new Date(state.follow_up_due).getTime() > now.getTime()) return null
  // Default to callable for back-compat when the fact is not supplied.
  const hasUsablePhone = state.has_usable_phone ?? true
  if (hasUsablePhone) {
    return { queue: 'ready-to-call', call_reason: 'no-response' }
  }
  // No usable phone: the lapsed email follow-up must not become an actionable
  // call. Route to Research Needed for the missing phone, preserving progress.
  return { queue: 'research-needed', research_reason: 'bounce-no-phone', call_reason: null }
}

/**
 * Deterministic derived routing for an item whose email became usable AFTER
 * intake.
 *
 * The stored `queue` records the recommended FIRST action chosen at intake from
 * the contact facts known then (initialQueue): email when an email was on file,
 * else a call, else research. But contact facts change — Contact Review and
 * later imports fill in a customer's email after the item was already created.
 * When that happens, the recommended opening action for an item that has NOT
 * yet started its workflow should become the introductory email (it carries the
 * authorization form), exactly as it would have at intake had the email been
 * present. Reads re-derive this live from the current email, the same way the
 * call population derives callability live from the current phone, so a
 * newly-added email surfaces in Ready to Email without a stored-queue backfill.
 *
 * This ONLY upgrades an UNTOUCHED opening item:
 *   - stored queue is the opening `ready-to-call` (reason no-email) or
 *     `research-needed` (reason no-contact) — the two states intake assigns when
 *     no email was on file;
 *   - no workflow activity has occurred (no email_sent_at, no last_call_outcome,
 *     no promised callback_date);
 *   - not refused.
 * An item that has advanced (a call was placed, a voicemail left and now
 * waiting, the form sent, a callback promised, a bad number sent to research)
 * is NEVER rerouted — its stage reflects real work and the new email simply
 * becomes an additional usable channel on the live board, not a reset to the
 * top of the funnel. Returns the effective-queue patch, or null when nothing
 * changes.
 */
export function deriveEmailRouting(
  state: Pick<
    OutreachState,
    'queue' | 'call_reason' | 'research_reason' | 'last_call_outcome' | 'email_sent_at' | 'callback_date'
  > & {
    refused_at?: string | null
    has_usable_email: boolean
    /** The customer's current usable email (canonical), for the replaced-
     * address re-offer. Optional; omitting it preserves the original behavior. */
    current_email?: string | null
    /** The address the prior introduction was sent to. Optional. */
    intro_email_recipient?: string | null
  },
): OutreachPatch | null {
  if (!state.has_usable_email) return null
  if (state.refused_at) return null
  // Already emailable: nothing to upgrade.
  if (state.queue === 'ready-to-email') return null

  // Replaced-address re-offer: an introduction already went out, but to an
  // address the customer no longer has, and the item is STILL in the
  // pre-authorization funnel (ready-to-call / research-needed /
  // waiting-for-response). The introduction becomes available again for the new
  // address — the one case where a progressed-but-pre-auth item is routed back
  // to ready-to-email. Past authorization (waiting-for-form / waiting-for-
  // carrier) this never fires, so onboarding is never restarted. The prior send
  // and all history are preserved; only the recommended next action changes.
  if (
    inPreAuthFunnel(state.queue) &&
    introNeededForReplacedEmail({
      emailSentAt: state.email_sent_at,
      currentEmail: state.current_email ?? null,
      introEmailRecipient: state.intro_email_recipient ?? null,
    })
  ) {
    return { queue: 'ready-to-email', call_reason: null, research_reason: null }
  }

  // Only the two OPENING states intake assigns when no email was on file.
  const isOpeningCall = state.queue === 'ready-to-call' && state.call_reason === 'no-email'
  const isOpeningResearch = state.queue === 'research-needed' && state.research_reason === 'no-contact'
  if (!isOpeningCall && !isOpeningResearch) return null
  // Untouched: no workflow activity has happened yet.
  if (state.last_call_outcome != null) return null
  if (state.email_sent_at != null) return null
  if (state.callback_date != null) return null
  return { queue: 'ready-to-email', call_reason: null, research_reason: null }
}

/**
 * Deterministic derived routing for an item whose PHONE became usable again
 * AFTER it was sent to Research Needed for a missing/bad number.
 *
 * This is the phone analogue of deriveEmailRouting, and it closes the second
 * half of the Bad Number correction. Recording a bad number clears the failed
 * phone and routes the customer to Research Needed (research_reason
 * 'bad-number'); a lapsed email follow-up with no phone routes there too
 * (research_reason 'bounce-no-phone'). In both, the ONLY reason the item sits in
 * research is the absence of a usable number. When a replacement number is
 * entered — through the guided research-found action OR through a plain contact
 * edit that writes customers.phone directly — the number becomes usable, but the
 * stored queue stays research-needed. The guided research-found action already
 * routes forward; a direct contact edit does not, so without this the customer
 * stays in research-needed and never returns to calling work even though they
 * are now callable. Reads re-derive this live from the current phone, exactly
 * the way deriveEmailRouting re-derives from the current email, so a replacement
 * number surfaces the customer in Available to Call without a stored backfill.
 *
 * It fires ONLY for the two research states a missing/bad phone produces, and
 * ONLY while a usable phone is now on file and the item is not refused. It never
 * touches an authorization/carrier stage (those are not research-needed), so
 * onboarding is never restarted. It changes only the recommended next action
 * (queue + the now-stale research_reason); it never resets email_sent_at,
 * last_call_outcome, callback_date, or any history — previously completed
 * outreach, including a sent introductory email, is preserved. The resulting
 * ready-to-call carries no due signal (no 'no-response', no due callback), so
 * the customer lands in Available to Call, not Calls Due.
 *
 * Introductory-email PRECEDENCE. A 'no-contact' research item (no email AND no
 * phone at intake) is ALSO the email side's untouched opener: when it gains a
 * usable email it should open with the introductory email (which carries the
 * authorization form), exactly as it would have at intake. If BOTH an email and
 * a phone become available for such an untouched opener, the introductory email
 * must win over the call. This precedence is built into the function (not just
 * the call sites) so it holds everywhere derivePhoneRouting is used — including
 * the board route's persistence loop, which calls derivePhoneRouting WITHOUT
 * first consulting deriveEmailRouting. We defer by asking deriveEmailRouting
 * whether it would route this exact item; if it would, phone routing yields and
 * returns null so the email path takes it. 'bad-number' and 'bounce-no-phone'
 * are not untouched no-contact openers (a bad number means a call was placed; a
 * bounce means an email flow already ran), so deriveEmailRouting never claims
 * them and phone routing proceeds as before — the Bad Number recovery behavior
 * is unchanged.
 *
 * Returns the effective-queue patch, or null when nothing changes.
 */
export function derivePhoneRouting(
  state: Pick<
    OutreachState,
    'queue' | 'call_reason' | 'research_reason' | 'last_call_outcome' | 'email_sent_at' | 'callback_date'
  > & {
    refused_at?: string | null
    has_usable_phone: boolean
    /** Whether a usable email is now on file, so the introductory-email opener
     * takes precedence for an untouched no-contact item. Optional; omitting it
     * (or false) means no email, so there is no precedence to defer to. */
    has_usable_email?: boolean
    /** The customer's current usable email and the prior intro recipient, so the
     * replaced-address re-offer in deriveEmailRouting is recognized too. */
    current_email?: string | null
    intro_email_recipient?: string | null
  },
): OutreachPatch | null {
  if (!state.has_usable_phone) return null
  if (state.refused_at) return null
  // Only the research states a missing/bad PHONE produces.
  if (state.queue !== 'research-needed') return null
  const phoneGapReason =
    state.research_reason === 'bad-number' ||
    state.research_reason === 'bounce-no-phone' ||
    state.research_reason === 'no-contact'
  if (!phoneGapReason) return null
  // Introductory-email precedence: if the introductory-email routing would take
  // this item (an untouched no-contact opener that now has a usable email, or a
  // replaced-address re-offer), yield to it. Single source of truth for that
  // condition — we ask deriveEmailRouting directly rather than duplicate it.
  const emailWouldRoute = deriveEmailRouting({
    queue: state.queue,
    call_reason: state.call_reason,
    research_reason: state.research_reason,
    last_call_outcome: state.last_call_outcome,
    email_sent_at: state.email_sent_at,
    callback_date: state.callback_date,
    refused_at: state.refused_at ?? null,
    has_usable_email: state.has_usable_email ?? false,
    current_email: state.current_email ?? null,
    intro_email_recipient: state.intro_email_recipient ?? null,
  })
  if (emailWouldRoute) return null
  // The item is now callable. Clear the stale research reason and surface it as
  // a plain available call. A bounced email that now has a phone keeps the
  // 'email-bounced' reason (the reducer's own bounce+phone outcome); the other
  // origins carry no call reason, which Available to Call does not require.
  const call_reason: CallReason | null =
    state.research_reason === 'bounce-no-phone' ? 'email-bounced' : null
  return { queue: 'ready-to-call', call_reason, research_reason: null }
}

/**
 * Whether a WAITING item (awaiting the signed form or awaiting carrier
 * confirmation) is due for a follow-up chase. Unlike deriveFollowUpRouting this
 * does NOT change the queue — those items are legitimately waiting on the
 * customer or carrier — it only reports that the follow-up window has lapsed so
 * the item resurfaces for a nudge. A refused item is never due.
 */
export function isWaitingFollowUpDue(
  state: Pick<OutreachState, 'queue' | 'follow_up_due'> & { refused_at?: string | null },
  now: Date = new Date(),
): boolean {
  if (state.refused_at) return false
  if (state.queue !== 'waiting-for-form' && state.queue !== 'waiting-for-carrier') return false
  if (!state.follow_up_due) return false
  return new Date(state.follow_up_due).getTime() <= now.getTime()
}

/** The follow-up interval (days) for a given waiting queue. */
export function waitingFollowUpDays(queue: OutreachQueue): number {
  return queue === 'waiting-for-carrier' ? AWAITING_CARRIER_FOLLOW_UP_DAYS : AWAITING_SIGNATURE_FOLLOW_UP_DAYS
}

/**
 * The key, inside the stewardship_outreach.action_context jsonb, that records the
 * moment a customer genuinely ENGAGED — responded by email, phone, or text, or
 * was reached on a call — while still in the pre-authorization funnel. It is the
 * lightweight engagement signal the Customer Interaction step reads; it is NOT a
 * claim and NOT a queue change, so it never routes work to one person or creates
 * a task. It is re-homed on action_context exactly as the IPF blueprint intends
 * (a soft fact on the item, not an assignment). An automated reply and an
 * explicit refusal never set it, so neither establishes engagement.
 */
export const ENGAGED_AT_KEY = 'engagedAt' as const

/** Read the engagement timestamp from an action_context value, or null. The
 * value is an ISO instant stamped when the customer first genuinely engaged. */
export function engagedAtOf(actionContext: unknown): string | null {
  if (actionContext && typeof actionContext === 'object' && !Array.isArray(actionContext)) {
    const v = (actionContext as Record<string, unknown>)[ENGAGED_AT_KEY]
    if (typeof v === 'string' && v.trim().length > 0) return v
  }
  return null
}

/**
 * Whether an open outreach item is in the CUSTOMER INTERACTION population: a
 * customer who is genuinely in an active conversation but has NOT yet returned
 * the signed authorization. This is the step between routine calling/outreach
 * and Servicing Access.
 *
 * Genuinely engaged means the customer responded or was reached — a recorded
 * reached call, a promised callback (an active, scheduled conversation), or an
 * `engagedAt` marker recorded on action_context when an inbound response came in.
 * An automated reply and an explicit refusal never set engagedAt, so neither
 * moves a customer into interaction.
 *
 * Pre-authorization means the signed form is NOT yet in hand. The boundary into
 * Servicing Access is RECEIPT of the signed authorization (form_received_at),
 * NOT merely having SENT the form. So a customer who was sent the form and sits
 * in waiting-for-form WITHOUT a recorded receipt is still in an active
 * conversation (Customer Interaction); only once the signed form comes back does
 * the customer leave for the existing Servicing Access workflow. A refusal
 * removes them from outreach entirely (reversible via reopen).
 *
 * This is the ONE shared definition both My Work (counting the population) and
 * the board route (opening it) use, so the counted set and the opened set are
 * always identical — the same contract callPopulationOf and isIntroductoryEmail
 * give their populations.
 */

/**
 * Whether the customer has GENUINELY ENGAGED — responded or been reached — while
 * still working toward the signed authorization. Engagement is a recorded
 * reached call, a promised callback (an active, scheduled conversation), or an
 * `engagedAt` marker stamped on action_context when a genuine inbound response
 * came in. A voicemail, bad number, or no-response is NOT engagement, and an
 * automated reply never stamps engagedAt, so neither establishes it.
 *
 * This is the single engagement test shared by Customer Interaction (to INCLUDE
 * engaged customers) and the intro-email / call populations (to EXCLUDE them, so
 * an engaged customer leaves routine calling for the conversation step).
 */
export function isEngaged(input: {
  lastCallOutcome: CallOutcome | null
  callbackDate: string | null
  engagedAt?: string | null
}): boolean {
  return (
    input.lastCallOutcome === 'reached' ||
    input.lastCallOutcome === 'callback' ||
    input.callbackDate != null ||
    (input.engagedAt != null && input.engagedAt.trim().length > 0)
  )
}

/**
 * Whether an open item is in the SERVICING ACCESS population: the signed
 * authorization is IN HAND. The sole boundary is RECEIPT — form_received_at is
 * recorded (set by form-received / form-returned) — which also covers
 * waiting-for-carrier (it can only be reached after receipt). Being in
 * waiting-for-form WITHOUT a recorded receipt means the form was only SENT and
 * is still awaiting the customer's signature, which is NOT servicing access.
 *
 * The one shared definition both My Work and the board route use for servicing
 * access, so sending a form never moves a customer into servicing access — only
 * receiving the signed one does.
 */
export function isServicingAccess(input: {
  formReceivedAt: string | null
  refusedAt: string | null
}): boolean {
  if (input.refusedAt != null) return false
  return input.formReceivedAt != null
}

export function isCustomerInteraction(input: {
  /** Effective queue after follow-up/email re-derivation. */
  effectiveQueue: OutreachQueue
  lastCallOutcome: CallOutcome | null
  callbackDate: string | null
  /** stewardship_outreach.form_received_at — non-null once a signed form is in hand. */
  formReceivedAt: string | null
  /** stewardship_outreach.refused_at — non-null once the customer declined. */
  refusedAt: string | null
  /** The engagement marker from action_context (engagedAtOf), when present. */
  engagedAt?: string | null
}): boolean {
  // Refused: not an active conversation.
  if (input.refusedAt != null) return false
  // Past the receipt boundary into Servicing Access: the signed form is in hand.
  // (Sending the form — waiting-for-form WITHOUT a receipt — does NOT count, so
  // such a customer stays in Customer Interaction.)
  if (isServicingAccess({ formReceivedAt: input.formReceivedAt, refusedAt: input.refusedAt })) return false
  // Otherwise an active conversation when the customer has genuinely engaged.
  return isEngaged({
    lastCallOutcome: input.lastCallOutcome,
    callbackDate: input.callbackDate,
    engagedAt: input.engagedAt,
  })
}

/**
 * Pure transition function. Given the current state and an action, return the
 * patch to persist. Invalid actions for the current queue return an error so
 * the API can reject them rather than silently corrupting state.
 */
export function applyAction(state: OutreachState, action: OutreachAction): TransitionResult {
  switch (action.type) {
    case 'email-sent': {
      // Emailing is an INDEPENDENT channel: it may be used from anywhere in the
      // pre-authorization funnel (Ready to Email, Ready to Call, Research
      // Needed, or Waiting for Response), not only when the stored queue says
      // "email". The route records email_sent_at regardless; the pure transition
      // only decides the queue effect.
      const now = new Date().toISOString()
      if (!inPreAuthFunnel(state.queue)) {
        // Authorization / carrier stage: an email is a chase on the current
        // stage. Record the send (email_sent_at via the route) but never move
        // the customer backward to a waiting-for-response funnel state.
        return { patch: { email_sent_at: now } }
      }
      return {
        patch: {
          queue: 'waiting-for-response',
          email_sent_at: now,
          // After the introductory email the first CALL is due per the cadence
          // (24h for the first attempt). The route supplies that cadence date as
          // next_call_date; when it lapses with no response the reads promote the
          // item to Ready to Call (no-response) via deriveFollowUpRouting. A
          // legacy caller with no date falls back to the fixed initial-email
          // follow-up window.
          follow_up_due: action.next_call_date
            ? dateOnlyToIso(action.next_call_date)
            : addDays(now, action.follow_up_days ?? INITIAL_EMAIL_FOLLOW_UP_DAYS),
          call_reason: null,
          research_reason: null,
        },
      }
    }

    case 'email-bounced': {
      // Recording an email bounce is a usability FACT that can be noted whenever
      // it happens. In the pre-authorization funnel it reroutes to the next
      // usable channel; in an authorization/carrier stage it is recorded without
      // moving the customer backward (the signed form / carrier work stands).
      if (!inPreAuthFunnel(state.queue)) {
        return { patch: {} }
      }
      // Settled routing: bounce + usable phone -> Ready to Call (email bounced);
      // bounce + no usable phone -> Research Needed.
      if (state.has_usable_phone) {
        return {
          patch: {
            queue: 'ready-to-call',
            call_reason: 'email-bounced',
            research_reason: null,
          },
        }
      }
      return {
        patch: {
          queue: 'research-needed',
          research_reason: 'bounce-no-phone',
          call_reason: null,
        },
      }
    }

    case 'call-outcome': {
      // A call is an available action whenever the item is in the call flow OR
      // is a callable customer sitting in another queue (e.g. Ready to Email):
      // the stored queue is the RECOMMENDED next step, not a lock on which
      // channel the employee may use. The route gates on actual callability
      // (a usable phone), not on the stored queue.
      //
      // CRITICAL: a contact attempt must NEVER move a customer BACKWARD through
      // authorization or carrier servicing. While the item is awaiting the
      // signed form or carrier confirmation, a call is a CHASE on that same
      // stage: it records history but does not change the queue (handled below
      // via callOutcomeInStage). Only in the pre-authorization call flow does a
      // call outcome drive the call-flow transition.
      return { patch: callOutcomeInStage(state, action.outcome, {
        callback_date: action.callback_date,
        next_call_date: action.next_call_date,
      }) }
    }

    case 'record-attempt': {
      // ONE coordinated multi-channel attempt (IPF record_outreach_grouping
      // adapted). The CALL channel's outcome (when present) drives the workflow
      // transition exactly like call-outcome; the other channels are recorded as
      // touches by the route and never change the workflow here. The employee
      // records the activity ONCE.
      //
      // Backward-movement guard: in the authorization/carrier waiting stages a
      // recorded attempt is a chase that NEVER changes the stage (see
      // callOutcomeInStage and the no-call branch below).
      if (action.call) {
        return { patch: callOutcomeInStage(state, action.call, {
          callback_date: action.callback_date,
          next_call_date: action.next_call_date,
        }) }
      }
      // No call channel. An EMAIL sent from Ready to Email is the introductory
      // authorization email: it advances the workflow out of the intro-email
      // population (so the introduction is never recommended again) and starts
      // the call cadence, exactly like the dedicated email-sent action. The
      // route stamps email_sent_at; here we move to the waiting state and set
      // the first scheduled call.
      const sentEmailFromIntro =
        state.queue === 'ready-to-email' && action.email === 'touch'
      if (sentEmailFromIntro) {
        return {
          patch: {
            queue: 'waiting-for-response',
            email_sent_at: new Date().toISOString(),
            follow_up_due: action.next_call_date
              ? dateOnlyToIso(action.next_call_date)
              : addDays(new Date().toISOString(), INITIAL_EMAIL_FOLLOW_UP_DAYS),
            call_reason: null,
            research_reason: null,
          },
        }
      }
      // Otherwise a record-only attempt. A scheduled next call keeps the cadence
      // moving ONLY while the item is in the pre-authorization call flow
      // (ready-to-call / waiting-for-response). In every other state, including
      // the authorization/carrier waiting stages, the touches are the progress
      // and the stage is preserved.
      if (action.next_call_date && (state.queue === 'ready-to-call' || state.queue === 'waiting-for-response')) {
        return {
          patch: {
            queue: 'waiting-for-response',
            follow_up_due: dateOnlyToIso(action.next_call_date),
            call_reason: null,
            research_reason: null,
          },
        }
      }
      return { patch: {} }
    }

    case 'form-sent': {
      // Sending the servicing-agent form moves the customer out of the
      // pre-authorization funnel into Waiting for Form (which schedules a
      // signature-chase nudge). It is allowed from ANYWHERE in the funnel —
      // Ready to Email, Ready to Call, Research Needed, or Waiting for Response —
      // because reaching the customer and sending the form is independent of
      // which channel got us there. From an authorization/carrier stage the form
      // is already in hand, so re-sending is a no-op (never a backward move).
      if (!inPreAuthFunnel(state.queue)) {
        return { patch: {} }
      }
      // The guided "Agreed to authorize" completion records the reached call AND
      // the form send as one action. Stamp the reached outcome here so it is not
      // recorded earlier (on decision selection), and only when not already
      // reached, so re-sending the form for an already-reached customer never
      // writes a second reached fact. The route pairs this with the reached
      // touch + engagement marker.
      const recordReached = action.reached === true && state.last_call_outcome !== 'reached'
      return {
        patch: {
          queue: 'waiting-for-form',
          follow_up_due: addDays(new Date().toISOString(), AWAITING_SIGNATURE_FOLLOW_UP_DAYS),
          call_reason: null,
          ...(recordReached ? { last_call_outcome: 'reached' as CallOutcome } : {}),
        },
      }
    }

    case 'form-returned': {
      // The signed form came back on its own (the introductory email, or a
      // mailed form, carried it). This can happen at ANY point in the
      // pre-authorization funnel — while awaiting a reply, while we were still
      // calling, or straight from Ready to Email — so it is not locked to the
      // waiting-for-response state. It advances to waiting-for-form and records
      // RECEIPT directly, WITHOUT recording a second mailing/send. If the item
      // is already past the funnel (the form is already in hand or submitted),
      // this is a no-op rather than a backward move.
      if (!inPreAuthFunnel(state.queue)) {
        return { patch: {} }
      }
      return {
        patch: {
          queue: 'waiting-for-form',
          form_received_at: new Date().toISOString(),
          follow_up_due: addDays(new Date().toISOString(), AWAITING_SIGNATURE_FOLLOW_UP_DAYS),
          call_reason: null,
        },
      }
    }

    case 'research-found': {
      // Research is an INDEPENDENT activity: usable contact can be found at any
      // point in the pre-authorization funnel, not only while sitting in
      // Research Needed (e.g. finding a better number for a callable customer,
      // or an email for someone we were calling). It is NEVER a backward move
      // out of an authorization/carrier stage.
      if (!inPreAuthFunnel(state.queue)) {
        return { patch: {} }
      }
      // If the item has NOT yet started its workflow, finding contact updates
      // the recommended OPENING channel (the classic Research Needed -> Ready to
      // Email/Call promotion). If it HAS progressed (an email was sent or a call
      // placed), the new contact is simply recorded usable — clear any research
      // reason so it is no longer "needs contact" — without rewinding the stage.
      const untouched = state.last_call_outcome == null && state.email_sent_at == null
      if (action.found === 'email') {
        return untouched
          ? { patch: { queue: 'ready-to-email', research_reason: null, call_reason: null } }
          : { patch: { research_reason: null } }
      }
      if (action.found === 'phone') {
        return untouched
          ? { patch: { queue: 'ready-to-call', research_reason: null, call_reason: 'no-email' } }
          : { patch: { research_reason: null } }
      }
      // nothing usable: stay put. No auto-close.
      return { patch: {} }
    }

    case 'form-received': {
      if (state.queue !== 'waiting-for-form') {
        return { patch: {}, error: `Cannot record form receipt from ${state.queue}` }
      }
      // Step 1 of the two-step form flow: record that the signed form came back.
      // Stays in waiting-for-form; the worker then confirms policies + signer(s)
      // before Submit to carrier becomes available.
      return { patch: { form_received_at: new Date().toISOString() } }
    }

    case 'submit-to-carrier': {
      if (state.queue !== 'waiting-for-form') {
        return { patch: {}, error: `Cannot submit to carrier from ${state.queue}` }
      }
      // Step 2: submission only after the signed form has been recorded received.
      if (!state.form_received_at) {
        return { patch: {}, error: 'Record the signed form as received before submitting to the carrier' }
      }
      return {
        patch: {
          queue: 'waiting-for-carrier',
          submitted_at: new Date().toISOString(),
          carrier_correction: null,
          // Schedule a chase on the carrier if confirmation does not come back.
          follow_up_due: addDays(new Date().toISOString(), AWAITING_CARRIER_FOLLOW_UP_DAYS),
        },
      }
    }

    case 'carrier-correction': {
      if (state.queue !== 'waiting-for-carrier') {
        return { patch: {}, error: `Cannot record a carrier correction from ${state.queue}` }
      }
      // Correction is actionable work WITHIN the stage, not a new queue.
      return { patch: { carrier_correction: action.note } }
    }

    case 'carrier-confirmed': {
      if (state.queue !== 'waiting-for-carrier') {
        return { patch: {}, error: `Cannot confirm the carrier from ${state.queue}` }
      }
      if (!action.policy_id) {
        return { patch: {}, error: 'A policy_id is required: carrier confirmation is recorded per policy' }
      }
      // Confirm servicing access for THIS one policy. Clear any standing
      // correction note (a confirmation resolves it). The item stays in
      // waiting-for-carrier and remains actionable; the route ends outreach only
      // once every request policy is confirmed. Confirmation does NOT create a
      // review. No automatic close.
      return {
        patch: { carrier_correction: null },
        confirmPolicyId: action.policy_id,
      }
    }

    case 'verify-contact': {
      // Record (or clear) the customer's confirmation that one contact value is
      // correct. Allowed from any queue — verification is customer-record
      // hygiene that can happen whenever the worker is in contact — and it never
      // changes the queue. The verification timestamp is DURABLE customer-record
      // truth, so it is persisted on the CUSTOMER by the route (a side effect,
      // like research-found), NOT on the temporary outreach row. The pure
      // transition therefore validates the field and returns no outreach patch.
      if (action.field !== 'phone' && action.field !== 'email' && action.field !== 'address') {
        return { patch: {}, error: `Unknown contact field: ${String((action as { field?: unknown }).field)}` }
      }
      return { patch: {} }
    }

    case 'set-delivery-method': {
      if (action.method !== 'email' && action.method !== 'postal') {
        return { patch: {}, error: `Unknown delivery method: ${String((action as { method?: unknown }).method)}` }
      }
      // Operator records the chosen delivery channel. Does not change the queue.
      return { patch: { form_delivery_method: action.method } }
    }

    case 'refuse': {
      // An explicit, channel-agnostic customer refusal: stop outreach now. Same
      // effect as a 'not-interested' call outcome (sets refused_at, clears the
      // pending follow-up and call reason) but without a placed call, so a
      // refusal received by email or text is recorded directly. Reversible via
      // reopen; never an automatic terminal state. Idempotent if already refused.
      return {
        patch: {
          last_call_outcome: 'not-interested',
          refused_at: state.refused_at ?? new Date().toISOString(),
          follow_up_due: null,
          callback_date: null,
          call_reason: null,
        },
      }
    }

    case 'reopen': {
      // Deliberate reversal of an explicit refusal. Clear refused_at so the item
      // becomes actionable again. Only meaningful when currently refused.
      if (!state.refused_at) {
        return { patch: {}, error: 'This item is not refused.' }
      }
      // Return it to active outreach: clear the refusal and the stale outcome,
      // and give it a fresh next-attempt date so it resurfaces as actionable.
      return {
        patch: {
          refused_at: null,
          last_call_outcome: null,
          follow_up_due: null,
        },
      }
    }

    case 'record-follow-up': {
      // A chase on a waiting item: the worker followed up on the outstanding
      // signature (waiting-for-form) or carrier confirmation (waiting-for-carrier)
      // and it is still unresolved, so schedule the NEXT follow-up. Stays in the
      // same waiting queue (nothing is resolved yet); only the next-chase date
      // moves forward, by that queue's interval. No attempt limit; nothing
      // auto-closes. The route logs the chase as a touch.
      if (state.queue !== 'waiting-for-form' && state.queue !== 'waiting-for-carrier') {
        return { patch: {}, error: `Cannot record a follow-up from ${state.queue}` }
      }
      return {
        patch: {
          follow_up_due: addDays(new Date().toISOString(), waitingFollowUpDays(state.queue)),
        },
      }
    }

    case 'set-follow-up': {
      // A follow-up commitment recorded directly from an active conversation,
      // without placing a call. Valid across EVERY Customer Interaction stage —
      // the pre-authorization funnel AND waiting-for-form while the signed
      // authorization has been sent but not yet returned (form_received_at
      // null). Only the carrier stage (waiting-for-carrier) uses its own
      // record-follow-up chase, and a form already IN HAND has moved on to
      // Servicing Access, so a follow-up there is rejected rather than moving
      // the customer backward.
      if (!action.follow_up_date) {
        return { patch: {}, error: 'A follow-up date is required.' }
      }
      if (state.queue === 'waiting-for-form' && state.form_received_at == null) {
        // Awaiting the signed authorization: this is a signature chase on the
        // employee's chosen date. Keep the customer in waiting-for-form (no
        // backward move) and set the next follow-up to the chosen date.
        return {
          patch: {
            follow_up_due: dateOnlyToIso(action.follow_up_date),
          },
        }
      }
      if (!inPreAuthFunnel(state.queue)) {
        // waiting-for-carrier, or a form already received (now in Servicing
        // Access): a conversation follow-up does not apply here.
        return { patch: {}, error: `Cannot set a conversation follow-up from ${state.queue}` }
      }
      // Pre-authorization conversation: record the promised date and mark it
      // callback-due, exactly like a promised callback, so it surfaces as a due
      // follow-up when the date arrives. Keep the item callable (ready-to-call)
      // so the due follow-up is actionable; engagement (stamped by the route)
      // keeps it in Customer Interaction rather than routine calling.
      return {
        patch: {
          queue: 'ready-to-call',
          call_reason: 'callback-due',
          callback_date: action.follow_up_date,
          research_reason: null,
        },
      }
    }

    case 'complete-follow-up': {
      // Mark the CURRENT follow-up commitment DONE without scheduling another,
      // so it no longer appears overdue. The next follow-up only reappears when
      // one is deliberately scheduled (set-follow-up). Valid across every
      // Customer Interaction stage; a refusal/decision is handled elsewhere.
      //
      // Pre-authorization: clear the promised callback (callback_date +
      // callback-due reason) so the due marker clears; the customer stays in the
      // conversation (engagement is durable) but is no longer flagged due.
      // Awaiting-signature (waiting-for-form, no receipt): clear follow_up_due so
      // the signature chase is no longer overdue, keeping the stage unchanged.
      if (state.queue === 'waiting-for-form' && state.form_received_at == null) {
        return { patch: { follow_up_due: null } }
      }
      if (!inPreAuthFunnel(state.queue)) {
        return { patch: {}, error: `Cannot complete a conversation follow-up from ${state.queue}` }
      }
      const patch: OutreachPatch = { callback_date: null, follow_up_due: null }
      // Clear the callback-due reason only (leave other call reasons intact).
      if (state.call_reason === 'callback-due') patch.call_reason = null
      return { patch }
    }
  }
}

/**
 * Whether an outreach item may be CLAIMED by an employee.
 *
 * Claiming records that an employee has SPOKEN WITH the customer and accepted
 * responsibility for personal follow-up — it is not a lease on open shared
 * work. Claiming is VOLUNTARY and carries NO contact prerequisite: an
 * authorized employee may claim any OPEN item to take personal responsibility
 * for it, whether or not any prior contact (reach, callback, email, voicemail)
 * has happened. The only bar is that the work is still open — a DECIDED item is
 * no longer claimable because it is no longer outreach work. (Authorization to
 * claim — capability + project scope — and the already-claimed guard are
 * enforced separately in the route; this predicate is only the open/decided
 * gate.)
 *
 * This is the pure predicate behind POST /api/stewardship/claim.
 */
export function canClaimOutreach(input: {
  decision: string | null
}): boolean {
  return input.decision == null
}
