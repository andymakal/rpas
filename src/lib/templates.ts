/**
 * Client communication templates — Makal Financial Services
 *
 * All templates use {variable} placeholders. Call interpolate() to fill them
 * in, then buildMailto() to generate the mailto: link for Outlook.
 *
 * Delivery model: every template opens in the team member's own Outlook.
 * Nothing is sent automatically — a human always clicks Send.
 *
 * See SCRIPTS below for voicemail scripts, text messages, and live transfer
 * verbal scripts (displayed as copy cards in the UI — not sent via email).
 */

// ── Email templates ───────────────────────────────────────────────────────────

export const TEMPLATES = {

  /**
   * #1 — Welcome / First Outreach
   * Trigger: case moves to active_referral
   * Sender: team member working the case (Dulce / Gabe / etc.)
   * Variables: first_name, lsp_first_name, lsp_name, topic, sender_name
   */
  welcome: {
    subject: '{lsp_first_name} asked me to reach out: {topic}',
    body: [
      'Hi {first_name},',
      '',
      '{lsp_name} asked me to give you a call. I\'m {sender_name} with Allstate Financial Services. We work with {lsp_name}\'s clients on {topic}.',
      '',
      'When\'s a good time to reach you this week?',
      '',
      'Regards,',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #2 — Appointment Confirmed
   * Trigger: appointment is set (status = appointment_set)
   * Sender: team member
   * Variables: first_name, appointment_type, appointment_duration,
   *            appointment_date, appointment_time, sender_name
   */
  appointment_confirmed: {
    subject: '{appointment_type} confirmed: {appointment_date} at {appointment_time}',
    body: [
      'Hi {first_name},',
      '',
      'You\'re confirmed for a {appointment_type} ({appointment_duration}) on {appointment_date} at {appointment_time}.',
      '',
      'Here\'s what to expect: we\'ll spend the time understanding your situation and whether life insurance makes sense for where you are right now. No paperwork, no pressure.',
      '',
      'If anything comes up, reply here or give us a call.',
      '',
      'Regards,',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #3 — Appointment Reminder (day before)
   * Trigger: daily cron fires an in-app notification; team member sends manually
   * Sender: team member
   * Variables: first_name, appointment_type, appointment_date,
   *            appointment_time, sender_name
   */
  appointment_reminder: {
    subject: 'Tomorrow: {appointment_type} at {appointment_time}',
    body: [
      'Hi {first_name},',
      '',
      'Quick reminder: {appointment_type} tomorrow, {appointment_date} at {appointment_time}.',
      '',
      'If anything comes up, reply here or give us a call.',
      '',
      'Regards,',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #4 — Quote Follow-Up
   * Trigger: case moves to quoted
   * Sender: team member / producer
   */
  quote_followup: {
    subject: 'Following Up on Your Life Insurance Options',
    body: [
      'Hi {first_name},',
      '',
      'It was great connecting with you! We wanted to follow up and see if you had any questions about what we put together. We\'re happy to walk through the options again or explore anything else that might be a better fit.',
      '',
      'Just reply here or give us a call anytime.',
      '',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #6 — Underwriting Update
   * Trigger: case moves to in_underwriting
   * Sender: team member / producer
   * Note: {underwriting_note} is filled in from the scenario picker
   */
  underwriting_update: {
    subject: 'Application Update | Makal Financial Services',
    body: [
      'Hi {first_name},',
      '',
      'Just a quick update on your application with {carrier}. {underwriting_note}',
      '',
      'The process can take anywhere from a few days to a couple of months depending on how quickly requirements come in, but we\'ll keep you posted every step of the way. As always, feel free to reach out with any questions.',
      '',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #7 — Application Approved
   * Trigger: case moves to approved
   * Sender: team member / producer
   */
  approved: {
    subject: 'Great News: Your Application Has Been Approved!',
    body: [
      'Hi {first_name},',
      '',
      'We have great news: your application with {carrier} has been approved! We\'ll be in touch shortly with the final steps to get your policy officially placed.',
      '',
      'You\'re almost there!',
      '',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #8 — Policy in Force
   * Trigger: case moves to placed
   * Sender: always Andy
   */
  policy_in_force: {
    subject: 'Your Policy Is Now in Force!',
    body: [
      'Hi {first_name},',
      '',
      'We\'re excited to let you know that your life insurance policy with {carrier} is now in force. Thank you for trusting us to help protect your family.',
      '',
      'A digital copy of your policy will be placed in the Vault of your Allstate My Money account. Allstate My Money is your personal, secure financial planning website which has many tools to help you organize and create financial goals and plans. There is no cost or fee for this tool, and you will receive a separate email with instructions as to how to set up the account and create the password for it.',
      '',
      'As a client you\'re also entitled to a comprehensive financial review. In addition to the life insurance you\'ve just purchased, we offer disability, long-term care, and Medicare Supplement insurance as well as financial services such as financial planning, retirement planning, and estate planning. Give us a call anytime to set that up.',
      '',
      'We\'re grateful for the opportunity to help protect what matters most to you. As Ferris Bueller once said, "Life moves pretty fast." So we\'ll reach out at least once a year to check in and see if anything has changed.',
      '',
      'All the best!',
      'Andy',
    ].join('\n'),
  },

  /**
   * #5a — e-PHI Needed
   * Trigger: app_submitted or in_underwriting — carrier needs health info electronically
   * Sender: Nikki
   */
  ephi_needed: {
    subject: 'Action Needed: Health Info Request from {carrier}',
    body: [
      'Hi {first_name},',
      '',
      'As part of your application with {carrier}, they will be reaching out electronically to collect some health information. Please watch for an email or text from them and complete it as soon as possible. A quick response helps keep your application on track.',
      '',
      'If you have any questions in the meantime, don\'t hesitate to reach out.',
      '',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #5b — E-Interview
   * Trigger: app_submitted — carrier will email a health questionnaire
   * Sender: Nikki
   */
  einterview: {
    subject: 'Your {carrier} Application: Electronic Interview',
    body: [
      'Hi {first_name},',
      '',
      '{carrier} will be sending you an email with a brief health questionnaire to complete electronically as part of your application. Please watch for it and respond as soon as possible.',
      '',
      'Let us know if you have any questions!',
      '',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #5c — Tele-Interview
   * Trigger: app_submitted — carrier will call for a phone interview
   * Sender: Nikki
   */
  tele_interview: {
    subject: 'Your {carrier} Application: Telephone Interview',
    body: [
      'Hi {first_name},',
      '',
      '{carrier} will be calling you for a brief telephone interview as part of your application. The call typically takes about 15-20 minutes and covers basic health history. Please be on the lookout for their call and pick up when they reach out. It\'s an important step in getting your application completed.',
      '',
      'Let us know if you have any questions!',
      '',
      '{sender_name}',
      'Allstate Financial Services',
    ].join('\n'),
  },

  /**
   * #9 — Annual Review
   * Trigger: daily cron finds cases where placed_at ≈ 1 year ago
   * Sender: always Andy
   */
  annual_review: {
    subject: 'Time for Your Annual Check-In',
    body: [
      'Hi {first_name},',
      '',
      'It\'s been a year or so since we got your life insurance in place and I wanted to check in. Life has a way of evolving - new family members, a job change, a home purchase - and it\'s worth making sure your coverage keeps up.',
      '',
      'We\'d love to schedule a quick review. Give us a call or reply here and we\'ll get something on the calendar.',
      '',
      'As always, it\'s our privilege to serve you!',
      '',
      'All the best!',
      'Andy',
    ].join('\n'),
  },

  /**
   * Q4 Agency Outreach
   * Trigger: manual — admin sends from Scorecard page
   * Recipient: agency owner / primary contact
   * Variables: agency_name, portal_url, policy_count, status_note
   */
  q4_agency: {
    subject: 'Your Q4 Scorecard Is Live — 3 Months to Finish Strong',
    body: [
      'Hi [FIRST NAME],',
      '',
      'October is here and Q4 is underway. I wanted to make sure you can see exactly where things stand and what we\'re working toward over the next three months. We\'ve added a Scorecard to your agency portal showing policies placed, GDC credit, referral activity, and progress toward your goals:',
      '',
      '{portal_url}',
      '',
      'ANNUAL GOAL — 12 Policies',
      '',
      'The benchmark for Participating status this year is 12 placed policies. {status_note} The number that really moves the needle is 19 — that\'s where you get on the Allstate bonus grid with points toward your year-end bonus. Your Scorecard will track your progress in real time.',
      '',
      'Q4 BONUS POOL — 12 Policies This Quarter',
      '',
      'We\'re also working to qualify your agency for the Allstate Quarterly Life Bonus Pool. Any agency that places 12 or more policies in Q4 qualifies. Your Q4 count starts fresh, and the portal will track it separately. Policies need to be placed by December 18 to have a realistic chance of counting toward 2026, so we want to get referrals moving early.',
      '',
      'RING CENTRAL LIVE TRANSFERS',
      '',
      'The fastest way to connect a customer with us is a Ring Central live transfer. When a customer calls in, opens a new policy, or brings up life insurance or financial planning, your team can warm-transfer them directly to us while they\'re still on the phone. Live transfers convert much better than referrals we have to chase down later. If your team isn\'t using Ring Central yet, let us know. Setup takes about five minutes.',
      '',
      'Please still put the referral into Right Path even when you do a live transfer. It keeps everything tracked and visible to you and your team for accountability. The live transfer works 75% of the time, every time. Right Path makes sure nothing falls through the cracks on the other 25%.',
      '',
      'TRAINING',
      '',
      'We\'re available anytime for training with your LSPs, and our monthly group trainings restart in October. We\'ll cover referrals, live transfers, and how to start life insurance conversations.',
      '',
      'FINISHING 2026 STRONG',
      '',
      'The goal is simple: build momentum through Q4, hit the annual policy goal, qualify for the quarterly bonus where possible, and enter 2027 with a strong pipeline. If you have any questions about your numbers, portal, referrals, or training, reach out anytime. Let\'s finish strong.',
      '',
      'All the best,',
      'Andy',
    ].join('\n'),
  },

} as const

// ── Scripts (voicemail, text, live transfer) ──────────────────────────────────
//
// These are NOT email templates. They are displayed as copy cards in the UI.
// Variables: first_name, lsp_first_name, sender_name, phone

export const SCRIPTS = {

  /**
   * Voicemail — leave when no answer on any attempt
   * Strategy: name the LSP, name the topic, be vague enough to leave a hook.
   */
  voicemail: {
    label: 'Voicemail Script',
    body: [
      'Hi {first_name}, this is {sender_name} calling from Allstate Financial Services.',
      '{lsp_first_name} asked me to give you a call — it\'s about your life insurance.',
      'Give me a call back when you have a minute: {phone}.',
      'Again, {sender_name} at {phone}.',
    ].join(' '),
  },

  /**
   * Post-voicemail text — send immediately after leaving a voicemail
   * Strategy: confirm contact was made, give them a quick path back.
   * Pollard: text after contact, not before.
   */
  post_voicemail_text: {
    label: 'Text (after voicemail)',
    body: 'Hi {first_name}, this is {sender_name} with Allstate — just left you a voicemail. Call me back when you get a chance: {phone}',
  },

  /**
   * First-attempt text — send when no answer and no voicemail was left
   * Strategy: name the LSP connection, short ask.
   */
  first_attempt_text: {
    label: 'Text (no voicemail left)',
    body: 'Hi {first_name}, this is {sender_name} with Allstate Financial Services. {lsp_first_name} asked me to reach out about your life insurance. Good time for a call this week?',
  },

  /**
   * Live transfer — verbal script for handing off to the producer
   * Two parts: what to say to the client, then the briefing for Andy.
   */
  live_transfer_client: {
    label: 'Live Transfer — To Client',
    body: 'Before I let you go — I want to put you in touch with Andy directly. He handles our life insurance conversations and I think it\'s worth two minutes. He\'s available right now. Can I connect you?',
  },

  live_transfer_briefing: {
    label: 'Live Transfer — Producer Briefing',
    body: '{first_name} {last_name}, referred by {lsp_first_name} at {agency_name}. Interested in {topic}. All yours.',
  },

} as const

// ── Servicing-agent calling scripts ────────────────────────────────────────────
//
// The approved scripts for the servicing-agent outreach CALL activities (both
// "Make the Calls That Are Due" and "Call Other Reachable Customers"). They are
// the servicing-agent talk tracks — distinct from the LSP-referral SCRIPTS above
// and used only by the guided calling workbench.
//
// Variables (filled by interpolate at render time, never shown as placeholders):
//   first_name  — the customer's first name
//   sender_name — the signed-in employee's first name (the caller)
//   phone       — the office CALLBACK number, never the customer's number and
//                 never the employee's personal producers.phone
//
// The opening script is a verbal talk track read live; voicemail and the Hearsay
// text are copy cards; the follow-up email opens pre-composed in Outlook. The
// employee always does the actual sending.

export const SERVICING_CALL_SCRIPTS = {

  /** Opening — the live talk track at the top of the call workbench. */
  opening: {
    label: 'Opening script',
    body: [
      'Hi, this is {sender_name} with Allstate Financial Services. Is this {first_name}?',
      '',
      'We\u2019re calling about your life insurance policy. When Allstate\u2019s life insurance business moved to Everlake, our office was no longer listed as the servicing agent on your policy.',
      '',
      'We\u2019d like to restore that access so we can continue helping you with your policy. Do you have a couple of minutes?',
    ].join('\n'),
  },

  /** Voicemail — read when there is no answer. */
  voicemail: {
    label: 'Voicemail script',
    body: [
      'Hi {first_name}, this is {sender_name} calling from Allstate Financial Services.',
      '',
      'We need to speak with you briefly about your life insurance policy. There\u2019s nothing wrong with your policy, but it is important that we speak with you soon.',
      '',
      'Please give me a call back at {phone}. Again, that\u2019s {phone}.',
    ].join('\n'),
  },

  /** Hearsay text — copied and sent manually through Hearsay. */
  hearsay_text: {
    label: 'Hearsay text',
    body: [
      'Hi {first_name}, this is {sender_name} with Allstate Financial Services.',
      'We need to speak with you briefly about your life insurance policy.',
      'Is there a good time for a call this week?',
    ].join(' '),
  },

  /**
   * Follow-up email — opens pre-composed in Outlook via mailto.
   *
   * No sign-off, sender name, or signature block: the employee sends this from
   * Outlook, which appends their own signature, so Right Path must not duplicate
   * it. The body keeps the personalized greeting and message and uses the office
   * callback number ({phone} resolves to the office line).
   */
  follow_up_email: {
    subject: 'Regarding Your Life Insurance Policy',
    body: [
      'Hi {first_name},',
      '',
      'This is {sender_name} with Allstate Financial Services.',
      '',
      'We need to speak with you briefly about your life insurance policy. Is there a convenient time for a call this week?',
      '',
      'You can also reach us at {phone}.',
      '',
      '',
    ].join('\n'),
  },

} as const

// ── Review scheduling scripts ─────────────────────────────────────────────────
// The didn't-reach touches for the call that sets a review appointment (today, a
// 1035 review candidate). Same variables and same rules as the servicing-agent
// scripts above: the employee does the sending, the callback number is the
// office line, and the customer never hears internal terms such as "1035".
export const REVIEW_SCHEDULING_SCRIPTS = {
  voicemail: {
    label: 'Voicemail script',
    body: [
      'Hi {first_name}, this is {sender_name} with Allstate Financial Services. I\u2019m calling regarding your existing life insurance policy.',
      '',
      'One of the things we\u2019re finding with older life insurance policies is that even when customers have made all their scheduled payments, their coverage may not last as long as they originally expected.',
      '',
      'We\u2019d like to review your policy with you, make sure it\u2019s performing as intended and discuss what options you have going forward.',
      '',
      'While this isn\u2019t an emergency, it is time-sensitive. It\u2019s always better to have this conversation while you still have the greatest flexibility.',
      '',
      'Please give me a call back this week at {phone}. Again, this is {sender_name} with Allstate Financial Services at {phone}. Thank you.',
    ].join('\n'),
  },
  hearsay_text: {
    label: 'Hearsay text',
    body: [
      'Hi {first_name}, this is {sender_name} with Allstate Financial Services.',
      'I left you a voicemail regarding your existing life insurance policy.',
      'We\u2019d like to review how it\u2019s performing, how long your coverage is projected to last and what options are available to you.',
      'It\u2019s important to complete this review while you still have the greatest flexibility.',
      'When would be a good time to talk this week?',
    ].join(' '),
  },
  // No sign-off: the employee sends from Outlook, which adds their signature.
  follow_up_email: {
    subject: 'Important Review of Your Existing Life Insurance Policy',
    body: [
      'Hi {first_name},',
      '',
      'I\u2019m reaching out regarding your existing life insurance policy.',
      '',
      'Over the years, changes in interest rates, insurance costs and life insurance products have made it increasingly important to periodically review older policies.',
      '',
      'We\u2019re finding that even when customers have consistently made all their scheduled premium payments, their policies may not be performing as originally anticipated, and their coverage may not last as long as they expected.',
      '',
      'We\u2019d like to take a few minutes to review your policy with you and answer some important questions.',
      '',
      '- Is your policy performing as originally expected?',
      '- How long is your current coverage projected to last?',
      '- Will your current premium be sufficient to maintain your coverage?',
      '- Are there opportunities to improve your coverage, guarantees or benefits using the value you\u2019ve already accumulated?',
      '',
      'We may find that your existing policy continues to be your best option. Either way, we want you to understand where you stand and what choices are available to you.',
      '',
      'While this isn\u2019t an emergency, it is time-sensitive. Your age, health and accumulated policy value can all affect the options available to you in the future.',
      '',
      'The best time to discover that your life insurance policy needs attention is while you still have the ability to do something about it.',
      '',
      'Please give me a call this week at {phone}, or reply to this email with a convenient time to reach you.',
      '',
      '',
    ].join('\n'),
  },
} as const

// ── Appointment type config ───────────────────────────────────────────────────
//
// Used in the confirmation / reminder email UI to fill {appointment_type}
// and {appointment_duration} template variables.

export const APPT_TYPES = [
  { value: 'call',      label: 'Follow-up Call',  duration: '30 min' },
  { value: 'life',      label: 'Life Appointment', duration: '60 min' },
  { value: 'financial', label: 'Financial Appt',   duration: '90 min' },
] as const

export type ApptTypeValue = typeof APPT_TYPES[number]['value']

// ── Underwriting scenarios ─────────────────────────────────────────────────────

export const UNDERWRITING_SCENARIOS = [
  'The carrier has ordered labs. You should expect a call to schedule a brief appointment at your convenience.',
  'The carrier has requested additional medical records from your doctor\'s office.',
  'The carrier needs a signed authorization form - we\'ll be in touch shortly with the details.',
  'Everything is moving along and no additional requirements are needed at this time.',
] as const

// ── Topic mapping from lead_source ─────────────────────────────────────────────

export const TOPIC_MAP: Record<string, string> = {
  life_quote:           'life insurance',
  mortgage_protection:  'mortgage protection',
  financial_planning:   'financial planning',
  policy_review:        'a review of your life insurance',
  existing_service:     'your existing policy',
  general:              'life insurance',
  // legacy values kept for existing cases in the pipeline
  term_life:            'life insurance',
  life_review:          'a life insurance review',
  retirement_planning:  'retirement planning',
  medicare_planning:    'Medicare planning',
  business_owner:       'business planning and insurance',
  '1035_exchange':      'your existing life insurance policy',
  existing_sales:       'life insurance',
  agency_referral:      'life insurance',
  allstate_web:         'life insurance',
  self_generated:       'life insurance',
}

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Replace {variable} placeholders with values. Unknown keys are left as-is. */
export function interpolate(
  template: string,
  vars: Record<string, string | null | undefined>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => vars[key] ?? match)
}

/**
 * Build a mailto: URI that opens pre-composed in Outlook.
 * Uses RFC 3986 percent-encoding (not URLSearchParams) to avoid + signs.
 */
export function buildMailto(
  to:      string | null | undefined,
  subject: string,
  body:    string,
  /** Optional addresses to copy (CC). Blank entries are ignored. */
  cc?:     readonly (string | null | undefined)[],
): string {
  const ccList = (cc ?? []).map((a) => (a ?? '').trim()).filter(Boolean)
  const parts = [
    ...(ccList.length ? [`cc=${ccList.map(encodeURIComponent).join(',')}`] : []),
    `subject=${encodeURIComponent(subject)}`,
    `body=${encodeURIComponent(body)}`,
  ]
  return `mailto:${to ?? ''}?${parts.join('&')}`
}

/**
 * Format a date string (YYYY-MM-DD) for use in email copy.
 * e.g. "2026-06-05" → "Thursday, June 5th"
 */
export function fmtEmailDate(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return ''
  const date = new Date(y, m - 1, d)
  const day  = date.toLocaleDateString('en-US', { weekday: 'long' })
  const mon  = date.toLocaleDateString('en-US', { month: 'long' })
  const ord  = d % 10 === 1 && d !== 11 ? 'st'
             : d % 10 === 2 && d !== 12 ? 'nd'
             : d % 10 === 3 && d !== 13 ? 'rd' : 'th'
  return `${day}, ${mon} ${d}${ord}`
}

/**
 * Format a 24-hour time string (HH:MM) to 12-hour AM/PM.
 * e.g. "14:30" → "2:30 PM"
 */
export function fmtTime12(timeStr: string | null | undefined): string {
  if (!timeStr) return ''
  const [hStr, mStr] = timeStr.split(':')
  const h = parseInt(hStr, 10)
  const m = mStr ?? '00'
  if (isNaN(h)) return timeStr
  const period = h >= 12 ? 'PM' : 'AM'
  const h12    = h % 12 || 12
  return `${h12}:${m} ${period}`
}