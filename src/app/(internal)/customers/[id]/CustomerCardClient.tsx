'use client'

import { useState, useRef, useEffect, useCallback, Fragment } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowLeft, Phone, Mail, MapPin, User,
  Shield, CheckCircle, ShieldOff, FileQuestion, Send,
  AlertTriangle, ChevronRight, Search, X, Trash2,
  FolderKanban, Wrench, Link2, History, Compass, ChevronDown,
  Pencil, Check, MessageSquare, Clipboard, Plus, ClipboardCheck, Users,
  FileText, File, Image, FileSpreadsheet, Presentation, ExternalLink, RefreshCw,
  Merge, TrendingUp,
} from 'lucide-react'
import type {
  CustomerDetail, LinkedCase, LinkedPolicy, InsuredOnPolicy, LinkedServiceRequest,
  LinkedReview, ProducerOption,
  CaseStatusHistoryEntry, CustomerNote, TouchHistoryEntry, HouseholdMember, HouseholdContact,
  CustomerOnboarding,
} from './page'
import { fmtDate } from '@/lib/fmt'
import { formatPhone } from '@/lib/format-phone'
import { CustomerSearch } from '@/components/CustomerSearch'
import { FactFinderSection } from './FactFinderSection'
import { OTHER_SPECIALIST_LABELS, requiresSpecialist, type OtherSpecialistStatus } from '@/lib/customers/other-specialist'

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000)     return `$${(n / 1_000).toFixed(0)}K`
  return `$${Math.round(n)}`
}

/** Auto-format digits as MM/DD/YYYY while the user types */
function formatDobInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

/** Convert stored YYYY-MM-DD to MM/DD/YYYY for text input display */
function dobToDisplay(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [y, m, d] = iso.split('-')
  return `${m}/${d}/${y}`
}

/** Convert MM/DD/YYYY back to YYYY-MM-DD for storage; pass through if already ISO */
function dobToIso(val: string): string {
  if (!val) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val
  const [m, d, y] = val.split('/')
  if (m && d && y?.length === 4) return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  return val
}

/** Calculate age from YYYY-MM-DD. Returns { years, months } or null. */
function ageFromIso(iso: string | null): { years: number; months: number } | null {
  if (!iso) return null
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return null
  const birth = new Date(y, m - 1, d)
  if (isNaN(birth.getTime())) return null
  const today = new Date()
  let years = today.getFullYear() - birth.getFullYear()
  let months = today.getMonth() - birth.getMonth()
  if (today.getDate() < birth.getDate()) months--
  if (months < 0) { years--; months += 12 }
  return { years, months }
}

/** Display DOB as MM/xx/YYYY — never expose the day */
function maskDob(iso: string | null): string {
  if (!iso) return '—'
  const d = iso.includes('T') ? new Date(iso) : new Date(iso + 'T12:00:00')
  const mm   = String(d.getUTCMonth() + 1).padStart(2, '0')
  const yyyy = d.getUTCFullYear()
  return `${mm}/xx/${yyyy}`
}

function normalizeProductType(raw: string): { label: string; color: string } {
  const t = raw.toUpperCase().replace(/[\s_-]/g, '')
  if (t.startsWith('TERM'))                                    return { label: 'Term', color: 'bg-blue-900/40 text-blue-300' }
  if (t === 'VUL' || t.includes('VARIABLE'))                  return { label: 'VUL',  color: 'bg-purple-900/40 text-purple-300' }
  if (t === 'IUL' || t.includes('INDEXED'))                   return { label: 'IUL',  color: 'bg-purple-900/40 text-purple-300' }
  if (t === 'GUL' || t.includes('GUARANTEED'))                return { label: 'GUL',  color: 'bg-purple-900/40 text-purple-300' }
  if (['UL','SUL','SVUL','CAUL'].includes(t) || t.includes('UNIVERSAL')) return { label: 'UL', color: 'bg-purple-900/40 text-purple-300' }
  if (['WL','PERM','WLI','PAR','NONPAR'].includes(t) || t.includes('WHOLE') || t.includes('PERMANENT')) return { label: 'WL', color: 'bg-teal-900/40 text-teal-300' }
  return { label: raw, color: 'bg-slate-700 text-slate-300' }
}

function TypeBadge({ type }: { type: string | null }) {
  if (!type) return <span className="text-slate-500 text-xs">—</span>
  const { label, color } = normalizeProductType(type)
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${color}`}>
      {label}
    </span>
  )
}

function SaBadge({ saStatus, formSentAt }: { saStatus: string; formSentAt: string | null }) {
  if (saStatus === 'confirmed') {
    return (
      <span className="inline-flex items-center gap-1 text-xs bg-green-900/50 text-green-300 px-1.5 py-0.5 rounded-full">
        <CheckCircle className="w-3 h-3" /> SA
      </span>
    )
  }
  if (saStatus === 'not_on_file') {
    if (formSentAt) {
      return (
        <span className="inline-flex items-center gap-1 text-xs bg-sky-900/50 text-sky-300 px-1.5 py-0.5 rounded-full">
          <Send className="w-3 h-3" /> Form Sent
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs bg-amber-900/50 text-amber-300 px-1.5 py-0.5 rounded-full">
        <ShieldOff className="w-3 h-3" /> Not SA
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs bg-slate-700 text-slate-400 px-1.5 py-0.5 rounded-full">
      <FileQuestion className="w-3 h-3" /> ?
    </span>
  )
}

function CaseStatusBadge({ st }: { st: LinkedCase['stage_translations'] }) {
  if (!st) return <span className="text-slate-500 text-xs">—</span>
  const color = st.is_won   ? 'bg-green-900/40 text-green-300'
               : st.is_lost ? 'bg-red-900/40 text-red-300'
               : 'bg-blue-900/40 text-blue-300'
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${color}`}>
      {st.agency_label}
    </span>
  )
}

const STATUS_LABELS: Record<string, string> = {
  triage:          'Triage',
  active_referral: 'Active Referral',
  quote_provided:  'Quote Provided',
  app_submitted:   'App Submitted',
  in_underwriting: 'In Underwriting',
  placed:          'Placed',
  not_interested:  'Not Interested',
  lost:            'Lost',
}

function fmtStatus(s: string | null): string {
  if (!s) return '—'
  return STATUS_LABELS[s] ?? s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

const COVERAGE_STATUS_LABELS: Record<string, string> = {
  nfs:       'NFS',
  lapsed:    'Lapsed',
  cancelled: 'Cancelled',
  expired:   'Expired',
}

function fmtCoverageStatus(s: string): string {
  const key = s.toLowerCase()
  return COVERAGE_STATUS_LABELS[key] ?? (s.charAt(0).toUpperCase() + s.slice(1).toLowerCase())
}

function statusDotColor(s: string): string {
  if (s === 'placed')                        return 'bg-green-500 border-green-700'
  if (s === 'not_interested' || s === 'lost') return 'bg-red-500 border-red-700'
  if (s === 'triage')                        return 'bg-slate-600 border-slate-500'
  return 'bg-blue-500 border-blue-700'
}

function abbrevProduct(name: string | null | undefined): string | null {
  if (!name) return null
  if (name.startsWith('Term'))     return 'Term'
  if (name.includes('Variable'))   return 'VUL'
  if (name.includes('Indexed'))    return 'IUL'
  if (name.includes('Guaranteed')) return 'GUL'
  if (name.includes('Universal'))  return 'UL'
  if (name.includes('Whole'))      return 'WL'
  return null
}

const TOUCH_TYPE_LABELS: Record<string, string> = {
  call:               'Call',
  voicemail:          'Voicemail',
  text:               'Text',
  email:              'Email',
  missed_appointment: 'Missed Appt.',
  postal:             'Postal',
  // Internal contact research (an eAgent look-up), NOT a customer communication.
  // Labeled distinctly and colored neutrally so it never reads as outbound
  // contact in the history.
  research:           'Contact research',
}

const TOUCH_COLORS: Record<string, string> = {
  call:               'bg-blue-900/50 border-blue-700 text-blue-300',
  voicemail:          'bg-amber-900/50 border-amber-700 text-amber-300',
  text:               'bg-emerald-900/50 border-emerald-700 text-emerald-300',
  email:              'bg-violet-900/50 border-violet-700 text-violet-300',
  missed_appointment: 'bg-red-900/50 border-red-700 text-red-300',
  postal:             'bg-sky-900/50 border-sky-700 text-sky-300',
  research:           'bg-slate-800 border-slate-600 text-slate-300',
}

/**
 * Strip the internal machine markers the onboarding/research writes append to a
 * touch note (per-channel outcome and research-outcome markers) so the customer
 * history reads as clean prose. The markers drive the recommendation logic;
 * they are never meant for human display.
 */
function cleanTouchNote(note: string | null): string | null {
  if (!note) return note
  const cleaned = note
    .replace(/\[research-(?:email|phone)-not-found\]/gi, '')
    .replace(/\[channel-unusable\]/gi, '')
    .replace(/\[no-contact\]/gi, '')
    .replace(/\[reached\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return cleaned.length > 0 ? cleaned : null
}

function SrStatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    open:        'bg-amber-900/40 text-amber-300',
    in_progress: 'bg-blue-900/40 text-blue-300',
    resolved:    'bg-green-900/40 text-green-300',
    closed:      'bg-slate-700 text-slate-400',
  }
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${map[status] ?? 'bg-slate-700 text-slate-300'}`}>
      {status.replace(/_/g, ' ')}
    </span>
  )
}

// ── Customer status ───────────────────────────────────────────────────────────

type CustomerStatus = 'active' | 'prospect' | 'former_client' | 'deceased'

function deriveStatus(c: { is_deceased: boolean; is_former_client: boolean; is_prospect: boolean }): CustomerStatus {
  if (c.is_deceased)     return 'deceased'
  if (c.is_former_client) return 'former_client'
  if (c.is_prospect)     return 'prospect'
  return 'active'
}

const STATUS_OPTIONS: { value: CustomerStatus; label: string; badge: string; btn: string }[] = [
  {
    value: 'active',
    label: 'Active',
    badge: 'bg-emerald-900/40 text-emerald-300 border-emerald-800',
    btn:   'border-emerald-800 hover:border-emerald-500 text-emerald-300',
  },
  {
    value: 'prospect',
    label: 'Prospect',
    badge: 'bg-violet-900/40 text-violet-300 border-violet-800',
    btn:   'border-violet-800 hover:border-violet-500 text-violet-300',
  },
  {
    value: 'former_client',
    label: 'Former Client',
    badge: 'bg-slate-700/80 text-slate-400 border-slate-600',
    btn:   'border-slate-600 hover:border-slate-400 text-slate-300',
  },
  {
    value: 'deceased',
    label: 'Quiet Filed',
    badge: 'bg-red-900/30 text-red-400 border-red-900',
    btn:   'border-red-900 hover:border-red-700 text-red-400',
  },
]

function StatusBadge({ status }: { status: CustomerStatus }) {
  const s = STATUS_OPTIONS.find(x => x.value === status)!
  return (
    <span className={`inline-flex items-center text-xs border rounded-full px-2.5 py-0.5 font-medium ${s.badge}`}>
      {s.label}
    </span>
  )
}

// ── Segmentation ─────────────────────────────────────────────────────────────

const SEGMENTS = [
  {
    value:   'wanderer',
    label:   'Wanderer',
    desc:    'Legacy policy — service only',
    badge:   'bg-slate-700/80 text-slate-300 border-slate-600',
    btn:     'border-slate-600 hover:border-slate-400 text-slate-300',
  },
  {
    value:   'explorer',
    label:   'Explorer',
    desc:    'Life insurance client',
    badge:   'bg-blue-900/50 text-blue-300 border-blue-800',
    btn:     'border-blue-800 hover:border-blue-500 text-blue-300',
  },
  {
    value:   'pathfinder',
    label:   'Pathfinder',
    desc:    'Financial client — under $100K',
    badge:   'bg-emerald-900/50 text-emerald-300 border-emerald-800',
    btn:     'border-emerald-800 hover:border-emerald-500 text-emerald-300',
  },
  {
    value:   'voyageur',
    label:   'Voyageur',
    desc:    'Financial client — $100K – $500K',
    badge:   'bg-amber-900/50 text-amber-300 border-amber-800',
    btn:     'border-amber-800 hover:border-amber-500 text-amber-300',
  },
  {
    value:   'trailblazer',
    label:   'Trailblazer',
    desc:    'Financial client — $500K+',
    badge:   'bg-orange-900/50 text-orange-300 border-orange-800',
    btn:     'border-orange-800 hover:border-orange-500 text-orange-300',
  },
] as const

function SegmentBadge({ segment }: { segment: string | null }) {
  const s = SEGMENTS.find(x => x.value === segment)
  if (!s) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500 border border-dashed border-slate-700 rounded-full px-2.5 py-0.5">
        <Compass className="w-3 h-3" /> Unassigned
      </span>
    )
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs border rounded-full px-2.5 py-0.5 font-medium ${s.badge}`}>
      <Compass className="w-3 h-3" /> {s.label}
    </span>
  )
}

/**
 * Small "customer verified" tick shown beside a contact value when the customer
 * confirmed it during onboarding (customers.*_verified_at). It stays visible on
 * the record after onboarding, and a DB trigger clears the flag when the value
 * changes — so a tick always means "this exact value was confirmed".
 */
function VerifiedTick({ at }: { at: string | null }) {
  if (!at) return null
  return (
    <span
      title={`Customer-verified ${fmtDate(at)}`}
      className="inline-flex items-center gap-1 rounded-full border border-emerald-800 bg-emerald-900/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
    >
      <Check className="w-2.5 h-2.5" /> Verified
    </span>
  )
}

// ── Servicing-Agent Onboarding ─────────────────────────────────────────────────

/**
 * Shows the customer's servicing-agent onboarding (the Stewardship workflow):
 * the ACTIVE workflow with its live status, and a one-line COMPLETED summary of
 * servicing access. The detailed step-by-step history is NOT repeated here — it
 * lives in Touch History and Notes below. When there is nothing to show (no
 * active work and no confirmed access), the section is omitted entirely.
 */
function OnboardingSection({
  onboarding, customerId,
}: {
  onboarding: CustomerOnboarding
  customerId: string
}) {
  const { active, completed } = onboarding
  if (!active && !completed) return null

  const count = active ? 1 : 0

  return (
    <Section title="Servicing-Agent Onboarding" icon={ClipboardCheck} count={count}>
      <div className="divide-y divide-slate-800">
        {/* ACTIVE workflow (includes a declined item, which is stopped until reopened) */}
        {active && (
          <div className="px-5 py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {active.refused_at ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium bg-amber-900/50 text-amber-300 border border-amber-800 rounded-full px-2.5 py-0.5">
                    <ShieldOff className="w-3 h-3" /> Declined
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium bg-teal-900/50 text-teal-300 border border-teal-800 rounded-full px-2.5 py-0.5">
                    <Send className="w-3 h-3" /> Active
                  </span>
                )}
                <span className="text-sm font-medium text-slate-200">{active.status_label}</span>
              </div>
              {active.outreach_id ? (
                <Link
                  href={`/stewardship?item_id=${active.outreach_id}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-400 hover:text-teal-300"
                >
                  {active.refused_at ? 'Reopen' : 'Open task'} <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              ) : null}
            </div>
            <p className="mt-2 text-xs text-slate-400">
              {active.refused_at
                ? `Customer declined on ${fmtDate(active.refused_at)}. Outreach is stopped until reopened.`
                : `Establishing servicing access · ${active.policies_confirmed} of ${active.policies_total} ${active.policies_total === 1 ? 'policy' : 'policies'} confirmed · started ${fmtDate(active.started_at)}`}
            </p>
          </div>
        )}

        {/* COMPLETED summary — driven by the durable completion marker */}
        {completed && (
          <div className="px-5 py-4">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium rounded-full px-2.5 py-0.5 border bg-green-900/50 text-green-300 border-green-800">
                <CheckCircle className="w-3 h-3" /> Onboarding complete
              </span>
              <span className="text-sm text-slate-300">
                {completed.policies_confirmed} of {completed.policies_total} {completed.policies_total === 1 ? 'policy' : 'policies'} confirmed
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              {`Completed ${fmtDate(completed.completed_at)} · handed to Initial Analysis preparation. Full step-by-step history is in Touch History and Notes below.`}
            </p>
          </div>
        )}
      </div>
    </Section>
  )
}

// ── Section wrapper ───────────────────────────────────────────────────────────

function Section({ title, icon: Icon, count, children, action }: {
  title:    string
  icon:     React.ElementType
  count?:   number
  children: React.ReactNode
  action?:  React.ReactNode
}) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-slate-500" />
          <span className="text-sm font-medium text-slate-300">{title}</span>
          {count != null && (
            <span className="text-xs bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded-full">
              {count}
            </span>
          )}
        </div>
        {action}
      </div>
      {children}
    </div>
  )
}

const TERMINAL_COVERAGE = new Set([
  'surrendered', 'terminated', 'lapsed', 'cancelled', 'matured', 'death claim',
])

const CARRIERS = [
  'Allstate Life', 'American Funds', 'American General', 'Banner Life', 'Corebridge Financial',
  'Equitable', 'Everlake Assurance', 'Everlake Life', 'Foresters Financial',
  'Franklin Templeton', 'Gerber Life', 'Invesco', 'John Hancock',
  'Lincoln Benefit Life', 'Lincoln Financial', 'Nationwide', 'NFS',
  'Pacific Life', 'PIMCO', 'Protective Life', 'Prudential', 'Sammons Financial',
  'Venerable', 'Voya Financial', 'Other',
]

const POLICY_PRODUCT_TYPES  = ['Term', 'UL', 'VUL', 'Whole Life', 'IUL', 'GUL', 'LTC', 'Other']
const ACCOUNT_PRODUCT_TYPES = ['Annuity', 'FA', 'MVA', 'Mutual Fund', 'UIT', 'Money Market', 'Brokerage', 'Other']

const REGISTRATIONS = [
  'Individual', 'Joint', 'TOD', 'JTWROS',
  'IRA', 'Roth IRA', 'Inherited IRA', 'Inherited Roth IRA',
  'SEP IRA', '401(k)', '403(b)',
  'Trust', 'Corporate',
]

const PREMIUM_MODES = ['Annual', 'Semi-Annual', 'Quarterly', 'Monthly EFT', 'Single']
const PAY_PERIODS   = ['Full Pay', '10-Pay', '20-Pay', 'Single Premium']

const MODE_SHORT: Record<string, string> = {
  annual: 'ann', 'semi-annual': 'semi', quarterly: 'qtr',
  'monthly eft': '/mo', 'eft monthly': '/mo', monthly: '/mo', single: 'single',
}

function calcAP(amount: number | null, mode: string | null): number | null {
  if (!amount) return null
  const m = (mode ?? 'annual').toLowerCase().trim()
  if (m === 'single') return null
  if (m === 'semi-annual') return amount * 2
  if (m === 'quarterly')   return amount * 4
  if (m === 'monthly eft' || m === 'eft monthly' || m === 'monthly') return amount * 12
  return amount // annual or unknown → treat as annual
}

function fmtPremiumCell(amount: number | null, mode: string | null): React.ReactNode {
  if (!amount) return <span className="text-slate-600 text-xs">—</span>
  const mLow = (mode ?? 'annual').toLowerCase().trim()
  const short = MODE_SHORT[mLow] ?? 'ann'
  const ap    = calcAP(amount, mode)
  return (
    <div>
      <span className="text-slate-200 text-sm font-medium tabular-nums">
        {fmt(amount)}<span className="text-slate-500 text-xs ml-0.5">{short}</span>
      </span>
      {ap !== null && mLow !== 'annual' && (
        <p className="text-xs text-slate-500 tabular-nums">AP {fmt(ap)}</p>
      )}
    </div>
  )
}

const REQUEST_TYPES = [
  'Billing Issue', 'Change Payment Info', 'Beneficiary Change',
  'Statement of Insurance', 'Address Update', 'Lapse / Reinstatement',
  'Claims Assistance', 'General Coverage Question',
  'Policy Review', 'Policy Surrender', 'Other',
]

type PolicySearchResult = {
  id:           string
  policy_number: string
  client_name:   string
  carrier:       string
  product_type:  string | null
  face_amount:   number | null
  customer_id:   string | null
}

const RELATIONSHIP_OPTIONS = [
  'Spouse', 'Domestic Partner', 'Child', 'Grandchild',
  'Parent', 'Grandparent', 'Sibling',
  'Beneficiary', 'Trusted Contact', 'Other',
] as const

// ── Main component ────────────────────────────────────────────────────────────

export function CustomerCardClient({
  customer,
  cases: initialCases,
  policies: initialPolicies,
  insuredOnPolicies,
  pendingCasePolicies,
  serviceRequests,
  policyReviews,
  producers,
  caseHistory,
  initialNotes,
  touchHistory,
  householdMembers = [],
  householdContacts: initialHouseholdContacts = [],
  onboarding = { active: null, completed: null },
  researchAgainProjectId = null,
  rateClasses = [],
  openMerge = false,
}: {
  customer:             CustomerDetail
  cases:                LinkedCase[]
  policies:             LinkedPolicy[]
  insuredOnPolicies:    InsuredOnPolicy[]
  pendingCasePolicies:  LinkedCase[]
  serviceRequests:      LinkedServiceRequest[]
  policyReviews:        LinkedReview[]
  producers:            ProducerOption[]
  caseHistory:          CaseStatusHistoryEntry[]
  initialNotes:         CustomerNote[]
  touchHistory:         TouchHistoryEntry[]
  householdMembers?:    HouseholdMember[]
  householdContacts?:   HouseholdContact[]
  onboarding?:          CustomerOnboarding
  rateClasses?:         { id: string; name: string }[]
  researchAgainProjectId?: string | null
  openMerge?:           boolean
}) {
  const router = useRouter()
  const [cases,       setCases]       = useState<LinkedCase[]>(initialCases)
  const [policies,    setPolicies]    = useState<LinkedPolicy[]>(initialPolicies)
  const [policySearch, setPolicySearch] = useState('')
  const [policyResults, setPolicyResults] = useState<PolicySearchResult[]>([])
  const [searchingPolicies, setSearchingPolicies] = useState(false)
  const [showPolicyDrop, setShowPolicyDrop] = useState(false)
  const [linking, setLinking]   = useState(false)
  const [linkErr, setLinkErr]   = useState<string | null>(null)
  const [confirmDeleteCase, setConfirmDeleteCase] = useState<string | null>(null)
  const [deletingCase,      setDeletingCase]      = useState(false)
  const [caseDeleteErr,     setCaseDeleteErr]     = useState<string | null>(null)

  // ── New Service Request form ─────────────────────────────────────────────────
  const todayStr = new Date().toISOString().slice(0, 10)
  const [showNewSR,          setShowNewSR]          = useState(false)
  const [newSRPolicyId,      setNewSRPolicyId]      = useState('')
  const [newSRType,          setNewSRType]          = useState('')
  const [newSRDate,          setNewSRDate]          = useState(todayStr)
  const [newSRNotes,         setNewSRNotes]         = useState('')
  const [newSRSaving,        setNewSRSaving]        = useState(false)
  const [newSRError,         setNewSRError]         = useState<string | null>(null)

  // ── New Policy Review form ───────────────────────────────────────────────────
  const [showNewReview,       setShowNewReview]       = useState(false)
  const [newReviewPolicyId,   setNewReviewPolicyId]   = useState('')
  const [newReviewAssignedTo, setNewReviewAssignedTo] = useState('')
  const [newReviewSaving,     setNewReviewSaving]     = useState(false)
  const [newReviewError,      setNewReviewError]      = useState<string | null>(null)

  const [addingPolicy,      setAddingPolicy]      = useState(false)
  const [newCarrier,        setNewCarrier]        = useState('')
  const [newRateClass,      setNewRateClass]      = useState('')
  const [newTermLength,     setNewTermLength]     = useState('')
  const [newPolicyNum,      setNewPolicyNum]      = useState('')
  const [newProductType,    setNewProductType]    = useState('')
  const [newFaceAmount,     setNewFaceAmount]     = useState('')
  const [newPremium,        setNewPremium]        = useState('')
  const [newPremiumMode,    setNewPremiumMode]    = useState('Annual')
  const [newRegistration,   setNewRegistration]   = useState('')
  const [newPayPeriod,      setNewPayPeriod]      = useState('')
  const [newIssueDate,      setNewIssueDate]      = useState('')
  const [addPolicySaving,   setAddPolicySaving]   = useState(false)
  const [addPolicyErr,      setAddPolicyErr]      = useState<string | null>(null)

  const [editingPolicyId,   setEditingPolicyId]   = useState<string | null>(null)
  const [editPolCarrier,    setEditPolCarrier]    = useState('')
  const [editPolNumber,     setEditPolNumber]     = useState('')
  const [editPolType,       setEditPolType]       = useState('')
  const [editPolFace,       setEditPolFace]       = useState('')
  const [editPolPremium,    setEditPolPremium]    = useState('')
  const [editPolPremiumMode,setEditPolPremiumMode]= useState('Annual')
  const [editPolPayPeriod,  setEditPolPayPeriod]  = useState('')
  const [editPolRateClass,  setEditPolRateClass]  = useState('')
  const [editPolTermLength, setEditPolTermLength] = useState('')
  const [editPolStatus,     setEditPolStatus]     = useState('')
  const [editPolBene,         setEditPolBene]         = useState('')
  const [editPolRegistration, setEditPolRegistration] = useState('')
  const [editPolRecordType,   setEditPolRecordType]   = useState<'policy' | 'account'>('policy')
  const [editPolAccValue,     setEditPolAccValue]     = useState('')
  const [editPolAccValueDate, setEditPolAccValueDate] = useState('')
  const [addingAccount,       setAddingAccount]       = useState(false)
  const [newAccValue,         setNewAccValue]         = useState('')
  const [newAccValueDate,     setNewAccValueDate]     = useState('')
  const [addAccountErr,       setAddAccountErr]       = useState<string | null>(null)
  const [editPolSaving,     setEditPolSaving]     = useState(false)
  const [editPolErr,        setEditPolErr]        = useState<string | null>(null)

  const [segment,        setSegment]        = useState<string | null>(customer.segment)
  const [editingSegment, setEditingSegment] = useState(false)
  const [segmentSaving,  setSegmentSaving]  = useState(false)

  const [statusValue,    setStatusValue]    = useState<CustomerStatus>(deriveStatus(customer))
  const [editingStatus,  setEditingStatus]  = useState(false)
  const [statusSaving,   setStatusSaving]   = useState(false)

  const [isEmoney,       setIsEmoney]       = useState(customer.is_emoney_client)
  const [emoneySaving,   setEmoneySaving]   = useState(false)

  // Household link (existing customers)
  const [showHouseholdLink,   setShowHouseholdLink]   = useState(false)
  const [householdConfirm,    setHouseholdConfirm]    = useState<{ id: string; first_name: string; last_name: string } | null>(null)
  const [householdLinking,    setHouseholdLinking]    = useState(false)
  const [householdErr,        setHouseholdErr]        = useState<string | null>(null)

  // Household contacts (non-customer people)
  type ContactForm = { first_name: string; last_name: string; relationship: string; date_of_birth: string; phone: string; email: string; notes: string }
  const emptyContactForm: ContactForm = { first_name: '', last_name: '', relationship: '', date_of_birth: '', phone: '', email: '', notes: '' }
  const [contacts,           setContacts]           = useState<HouseholdContact[]>(initialHouseholdContacts)
  const [showAddContact,     setShowAddContact]     = useState(false)
  const [addContactForm,     setAddContactForm]     = useState<ContactForm>(emptyContactForm)
  const [addContactSaving,   setAddContactSaving]   = useState(false)
  const [addContactErr,      setAddContactErr]      = useState<string | null>(null)
  const [editingContactId,   setEditingContactId]   = useState<string | null>(null)
  const [editContactForm,    setEditContactForm]    = useState<ContactForm>(emptyContactForm)
  const [editContactSaving,  setEditContactSaving]  = useState(false)
  const [editContactErr,     setEditContactErr]     = useState<string | null>(null)
  const [deleteConfirmId,    setDeleteConfirmId]    = useState<string | null>(null)
  const [deletingContactId,  setDeletingContactId]  = useState<string | null>(null)
  const [promotingContactId, setPromotingContactId] = useState<string | null>(null)
  const [promoteErr,         setPromoteErr]         = useState<string | null>(null)

  // Documents (Google Drive)
  type DriveFile = { id: string; name: string; mimeType: string; modifiedTime: string | null; size: string | null }
  const [docsExpanded,  setDocsExpanded]  = useState(false)
  const [driveFiles,    setDriveFiles]    = useState<DriveFile[] | null>(null)
  const [driveLoading,  setDriveLoading]  = useState(false)
  const [driveErr,      setDriveErr]      = useState<string | null>(null)
  const [uploading,     setUploading]     = useState(false)
  const [uploadErr,     setUploadErr]     = useState<string | null>(null)
  const uploadInputRef  = useRef<HTMLInputElement>(null)

  async function loadDriveFiles() {
    setDriveLoading(true)
    setDriveErr(null)
    try {
      const res = await fetch(`/api/customers/${customer.id}/drive-files`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Failed to load files')
      setDriveFiles(json.files ?? [])
    } catch (e) {
      setDriveErr(e instanceof Error ? e.message : 'Failed to load files')
    } finally {
      setDriveLoading(false)
    }
  }

  function toggleDocs() {
    if (!docsExpanded && driveFiles === null) loadDriveFiles()
    setDocsExpanded(v => !v)
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setUploading(true)
    setUploadErr(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res  = await fetch(`/api/customers/${customer.id}/drive-files`, { method: 'POST', body: fd })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Upload failed')
      // Prepend to the file list so it appears immediately
      setDriveFiles(prev => prev ? [json.file, ...prev] : [json.file])
      if (!docsExpanded) setDocsExpanded(true)
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  // Notes
  const [notes,        setNotes]        = useState<CustomerNote[]>(initialNotes)
  const [noteSection,  setNoteSection]  = useState<'triage' | 'producer' | 'underwriting'>('triage')
  const [noteBody,     setNoteBody]     = useState('')
  const [notePosting,  setNotePosting]  = useState(false)
  const [noteErr,      setNoteErr]      = useState<string | null>(null)
  const [noteCopied,   setNoteCopied]   = useState(false)

  const [displayFirst, setDisplayFirst] = useState(customer.first_name)
  const [displayLast,  setDisplayLast]  = useState(customer.last_name)

  const [editingContact,  setEditingContact]  = useState(false)

  const [mergeModalOpen,  setMergeModalOpen]  = useState(openMerge)
  const [mergeTarget,     setMergeTarget]     = useState<{ id: string; first_name: string | null; last_name: string | null } | null>(null)
  const [merging,         setMerging]         = useState(false)
  const [mergeErr,        setMergeErr]        = useState<string | null>(null)

  const [editFirst,       setEditFirst]       = useState(customer.first_name)
  const [editLast,        setEditLast]        = useState(customer.last_name)
  const [editPhone,       setEditPhone]       = useState(formatPhone(customer.phone ?? ''))
  const [editPhoneSecondary, setEditPhoneSecondary] = useState(formatPhone(customer.phone_secondary ?? ''))
  const [editPhoneSecondaryLabel, setEditPhoneSecondaryLabel] = useState(customer.phone_secondary_label ?? '')
  const [editEmail,       setEditEmail]       = useState(customer.email ?? '')
  const [editStreet,      setEditStreet]      = useState(customer.street ?? '')
  const [editCity,        setEditCity]        = useState(customer.city ?? '')
  const [editState,       setEditState]       = useState(customer.state ?? '')
  const [editZip,         setEditZip]         = useState(customer.zip ?? '')
  const [editHasMailing,       setEditHasMailing]       = useState(
    !!(customer.mailing_street || customer.mailing_city || customer.mailing_state || customer.mailing_zip)
  )
  const [editMailingStreet, setEditMailingStreet] = useState(customer.mailing_street ?? '')
  const [editMailingCity,   setEditMailingCity]   = useState(customer.mailing_city   ?? '')
  const [editMailingState,  setEditMailingState]  = useState(customer.mailing_state  ?? '')
  const [editMailingZip,    setEditMailingZip]    = useState(customer.mailing_zip    ?? '')
  const [editDob,         setEditDob]         = useState(dobToDisplay(customer.date_of_birth ?? ''))
  const [editGender,      setEditGender]      = useState(customer.gender ?? '')
  const [editMarital,     setEditMarital]     = useState(customer.marital_status ?? '')
  const [editTobacco,     setEditTobacco]     = useState(customer.tobacco_use ?? 'none')
  const [editLanguage,    setEditLanguage]    = useState(customer.preferred_language ?? 'en')
  const [editHealthNotes, setEditHealthNotes] = useState(customer.health_notes ?? '')
  const [editDriveUrl,    setEditDriveUrl]    = useState(customer.drive_folder_url ?? '')
  const [contactSaving,   setContactSaving]   = useState(false)
  const [contactMsg,      setContactMsg]      = useState<{ ok: boolean; text: string } | null>(null)
  type HouseholdSyncField = { key: string; label: string; value: string | null }
  const [householdSync,    setHouseholdSync]    = useState<{ fields: HouseholdSyncField[]; selectedIds: Set<string> } | null>(null)
  const [householdSyncing, setHouseholdSyncing] = useState(false)
  const [householdSyncErr, setHouseholdSyncErr] = useState<string | null>(null)

  const insurancePolicies  = policies.filter(p => p.record_type !== 'account')
  const investmentAccounts = policies.filter(p => p.record_type === 'account')

  const caseAgencyMap = new Map(cases.map(c => [c.id, c.agencies?.display_name ?? c.agencies?.name ?? null]))

  const hasFinraProduct = policies.some(p =>
    p.product_type ? normalizeProductType(p.product_type).label === 'VUL' : false
  )
  const isFinancialTier = ['pathfinder', 'voyageur', 'trailblazer'].includes(segment ?? '')
  const showFinraPrompt = hasFinraProduct && !isFinancialTier

  const segmentRef = useRef<HTMLDivElement>(null)
  const statusRef  = useRef<HTMLDivElement>(null)
  const searchRef  = useRef<HTMLInputElement>(null)
  const dropRef   = useRef<HTMLDivElement>(null)

  // Close dropdowns on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (
        dropRef.current && !dropRef.current.contains(e.target as Node) &&
        searchRef.current && !searchRef.current.contains(e.target as Node)
      ) setShowPolicyDrop(false)
      if (segmentRef.current && !segmentRef.current.contains(e.target as Node)) {
        setEditingSegment(false)
      }
      if (statusRef.current && !statusRef.current.contains(e.target as Node)) {
        setEditingStatus(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const searchPolicies = useCallback(async (q: string) => {
    if (q.length < 2) { setPolicyResults([]); return }
    setSearchingPolicies(true)
    try {
      const res  = await fetch(`/api/service-policies/search?q=${encodeURIComponent(q)}&unlinked_only=false`)
      const json = await res.json()
      // Filter out already-linked policies
      const linked = new Set(policies.map(p => p.id))
      setPolicyResults((json.data ?? []).filter((r: PolicySearchResult) => !linked.has(r.id)))
      setShowPolicyDrop(true)
    } catch {
      // silent
    } finally {
      setSearchingPolicies(false)
    }
  }, [policies])

  useEffect(() => {
    const t = setTimeout(() => searchPolicies(policySearch), 300)
    return () => clearTimeout(t)
  }, [policySearch, searchPolicies])

  async function handleLinkPolicy(p: PolicySearchResult) {
    setLinking(true)
    setLinkErr(null)
    setShowPolicyDrop(false)
    try {
      const res  = await fetch(`/api/service-policies/${p.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ customer_id: customer.id }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Link failed')

      // Optimistically add to local list
      const newPolicy: LinkedPolicy = {
        id:                  p.id,
        policy_number:       p.policy_number,
        client_name:         p.client_name,
        carrier:             p.carrier,
        product_type:        p.product_type,
        registration:        null,
        record_type:         p.product_type && ACCOUNT_PRODUCT_TYPES.includes(p.product_type) ? 'account' : 'policy',
        account_value:       null,
        account_value_as_of: null,
        face_amount:         p.face_amount,
        annual_premium:      null,
        premium_mode:        null,
        pay_period:          null,
        rate_class:          null,
        term_length:         null,
        coverage_status:     'active',
        sa_status:           'unknown',
        sa_form_sent_at:     null,
        primary_beneficiary: null,
        flag_count:          0,
        agencies:            null,
      }
      setPolicies(prev => [newPolicy, ...prev])
      setPolicySearch('')
      router.refresh()
    } catch (e) {
      setLinkErr(e instanceof Error ? e.message : 'Link failed')
    } finally {
      setLinking(false)
    }
  }

  async function handleDeleteCase(caseId: string) {
    setDeletingCase(true); setCaseDeleteErr(null)
    try {
      const res = await fetch(`/api/cases/${caseId}`, { method: 'DELETE' })
      if (!res.ok) {
        const j = await res.json()
        setCaseDeleteErr(j.error ?? 'Delete failed')
        setConfirmDeleteCase(null)
        return
      }
      setCases(prev => prev.filter(c => c.id !== caseId))
      setConfirmDeleteCase(null)
      router.refresh()
    } finally {
      setDeletingCase(false)
    }
  }

  async function handleAddPolicy() {
    if (!newCarrier || !newPolicyNum.trim()) {
      setAddPolicyErr('Carrier and policy number are required')
      return
    }
    setAddPolicySaving(true); setAddPolicyErr(null)
    try {
      const res = await fetch('/api/service-policies', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          customer_id:    customer.id,
          client_name:    `${displayFirst} ${displayLast}`,
          policy_number:  newPolicyNum.trim(),
          carrier:        newCarrier,
          product_type:   newProductType  || null,
          record_type:    'policy',
          face_amount:    newFaceAmount   ? parseFloat(newFaceAmount)   : null,
          annual_premium: newPremium      ? parseFloat(newPremium)      : null,
          premium_mode:   newPremiumMode  || null,
          pay_period:     newPayPeriod    || null,
          rate_class:     newRateClass    || null,
          term_length:    newTermLength   || null,
          issue_date:     newIssueDate    || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) { setAddPolicyErr(json.error ?? 'Failed to add policy'); return }

      const p = json.data
      setPolicies(prev => [{
        id:                  p.id,
        policy_number:       p.policy_number,
        client_name:         p.client_name,
        carrier:             p.carrier,
        product_type:        p.product_type,
        registration:        p.registration ?? null,
        record_type:         'policy',
        account_value:       null,
        account_value_as_of: null,
        face_amount:         p.face_amount,
        annual_premium:      p.annual_premium,
        premium_mode:        p.premium_mode ?? null,
        pay_period:          p.pay_period ?? null,
        rate_class:          p.rate_class ?? null,
        term_length:         p.term_length ?? null,
        coverage_status:     p.coverage_status,
        sa_status:           p.sa_status,
        sa_form_sent_at:     null,
        primary_beneficiary: p.primary_beneficiary ?? null,
        flag_count:          0,
        agencies:            null,
      }, ...prev])

      // Reset form
      setNewCarrier(''); setNewPolicyNum(''); setNewProductType(''); setNewRegistration('')
      setNewFaceAmount(''); setNewPremium(''); setNewPremiumMode('Annual')
      setNewPayPeriod(''); setNewRateClass(''); setNewTermLength(''); setNewIssueDate('')
      setAddingPolicy(false)
    } catch { setAddPolicyErr('Network error') }
    finally   { setAddPolicySaving(false) }
  }

  async function handleAddAccount() {
    if (!newCarrier || !newPolicyNum.trim()) {
      setAddAccountErr('Custodian and account number are required')
      return
    }
    setAddPolicySaving(true); setAddAccountErr(null)
    try {
      const res = await fetch('/api/service-policies', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          customer_id:         customer.id,
          client_name:         `${displayFirst} ${displayLast}`,
          policy_number:       newPolicyNum.trim(),
          carrier:             newCarrier,
          product_type:        newProductType   || null,
          registration:        newRegistration  || null,
          record_type:         'account',
          account_value:       newAccValue      ? parseFloat(newAccValue)      : null,
          account_value_as_of: newAccValueDate  || null,
          issue_date:          newIssueDate     || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) { setAddAccountErr(json.error ?? 'Failed to add account'); return }

      const p = json.data
      setPolicies(prev => [{
        id:                  p.id,
        policy_number:       p.policy_number,
        client_name:         p.client_name,
        carrier:             p.carrier,
        product_type:        p.product_type,
        registration:        p.registration        ?? null,
        record_type:         'account',
        account_value:       p.account_value       ?? null,
        account_value_as_of: p.account_value_as_of ?? null,
        face_amount:         null,
        annual_premium:      null,
        premium_mode:        null,
        pay_period:          null,
        rate_class:          null,
        term_length:         null,
        coverage_status:     p.coverage_status,
        sa_status:           p.sa_status,
        sa_form_sent_at:     null,
        primary_beneficiary: null,
        flag_count:          0,
        agencies:            null,
      }, ...prev])

      setNewCarrier(''); setNewPolicyNum(''); setNewProductType(''); setNewRegistration('')
      setNewAccValue(''); setNewAccValueDate(''); setNewIssueDate('')
      setAddingAccount(false)
    } catch { setAddAccountErr('Network error') }
    finally   { setAddPolicySaving(false) }
  }

  function startEditPolicy(p: LinkedPolicy) {
    setEditingPolicyId(p.id)
    setEditPolCarrier(p.carrier ?? '')
    setEditPolNumber(p.policy_number ?? '')
    setEditPolType(p.product_type ?? '')
    setEditPolFace(p.face_amount  != null ? String(p.face_amount)  : '')
    setEditPolPremium(p.annual_premium != null ? String(p.annual_premium) : '')
    setEditPolPremiumMode(p.premium_mode ?? 'Annual')
    setEditPolPayPeriod(p.pay_period ?? '')
    setEditPolRateClass(p.rate_class ?? '')
    setEditPolTermLength(p.term_length ?? '')
    setEditPolStatus(p.coverage_status ?? 'active')
    setEditPolBene(p.primary_beneficiary ?? '')
    setEditPolRegistration(p.registration ?? '')
    setEditPolRecordType((p.record_type ?? 'policy') as 'policy' | 'account')
    setEditPolAccValue(p.account_value != null ? String(p.account_value) : '')
    setEditPolAccValueDate(p.account_value_as_of ?? '')
    setEditPolErr(null)
  }

  async function handleSaveEditPolicy(policyId: string, recordTypeOverride?: 'policy' | 'account') {
    if (!editPolCarrier.trim() || !editPolNumber.trim()) {
      setEditPolErr('Carrier and policy number are required')
      return
    }
    const finalRecordType = recordTypeOverride ?? editPolRecordType
    setEditPolSaving(true); setEditPolErr(null)
    try {
      const res = await fetch(`/api/service-policies/${policyId}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          carrier:             editPolCarrier.trim(),
          policy_number:       editPolNumber.trim(),
          product_type:        editPolType             || null,
          registration:        editPolRegistration     || null,
          record_type:         finalRecordType,
          account_value:       editPolAccValue         ? parseFloat(editPolAccValue) : null,
          account_value_as_of: editPolAccValueDate     || null,
          face_amount:         editPolFace         ? parseFloat(editPolFace)    : null,
          annual_premium:      editPolPremium      ? parseFloat(editPolPremium) : null,
          premium_mode:        editPolPremiumMode  || null,
          pay_period:          editPolPayPeriod    || null,
          rate_class:          editPolRateClass    || null,
          term_length:         editPolTermLength   || null,
          coverage_status:     editPolStatus       || 'active',
          primary_beneficiary: editPolBene.trim()  || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) { setEditPolErr(json.error ?? 'Save failed'); return }
      setPolicies(prev => prev.map(p => p.id === policyId ? {
        ...p,
        carrier:             json.data.carrier,
        policy_number:       json.data.policy_number,
        product_type:        json.data.product_type,
        registration:        json.data.registration        ?? null,
        record_type:         json.data.record_type         ?? finalRecordType,
        account_value:       json.data.account_value       ?? null,
        account_value_as_of: json.data.account_value_as_of ?? null,
        face_amount:         json.data.face_amount,
        annual_premium:      json.data.annual_premium,
        premium_mode:        json.data.premium_mode ?? null,
        pay_period:          json.data.pay_period ?? null,
        coverage_status:     json.data.coverage_status,
        primary_beneficiary: json.data.primary_beneficiary ?? null,
      } : p))
      setEditingPolicyId(null)
      router.refresh()
    } catch { setEditPolErr('Network error') }
    finally { setEditPolSaving(false) }
  }

  async function handleSegmentChange(newSegment: string | null) {
    setSegmentSaving(true)
    try {
      const res = await fetch(`/api/customers/${customer.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ segment: newSegment }),
      })
      if (res.ok) { setSegment(newSegment); setEditingSegment(false) }
    } finally {
      setSegmentSaving(false)
    }
  }

  async function handleStatusChange(newStatus: CustomerStatus) {
    setStatusSaving(true)
    try {
      const res = await fetch(`/api/customers/${customer.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          is_deceased:     newStatus === 'deceased',
          is_former_client: newStatus === 'former_client',
          is_prospect:     newStatus === 'prospect',
        }),
      })
      if (res.ok) { setStatusValue(newStatus); setEditingStatus(false) }
    } finally {
      setStatusSaving(false)
    }
  }

  async function handleEmoneyToggle() {
    setEmoneySaving(true)
    try {
      const res = await fetch(`/api/customers/${customer.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ is_emoney_client: !isEmoney }),
      })
      if (res.ok) setIsEmoney(v => !v)
    } finally {
      setEmoneySaving(false)
    }
  }

  async function handleLinkHousehold() {
    if (!householdConfirm) return
    setHouseholdLinking(true)
    setHouseholdErr(null)
    try {
      const res = await fetch('/api/customer-groups/link', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ customer_id_a: customer.id, customer_id_b: householdConfirm.id }),
      })
      const json = await res.json()
      if (!res.ok) { setHouseholdErr(json.error ?? 'Link failed'); return }
      setShowHouseholdLink(false)
      setHouseholdConfirm(null)
      router.refresh()
    } catch { setHouseholdErr('Network error') }
    finally  { setHouseholdLinking(false) }
  }

  async function handleAddContact() {
    if (!addContactForm.first_name.trim()) { setAddContactErr('First name is required'); return }
    setAddContactSaving(true); setAddContactErr(null)
    try {
      const res = await fetch('/api/household-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customer.id, ...addContactForm }),
      })
      const json = await res.json()
      if (!res.ok) { setAddContactErr(json.error ?? 'Failed to save'); return }
      setContacts(prev => [...prev, json.data])
      setShowAddContact(false)
      setAddContactForm(emptyContactForm)
    } catch { setAddContactErr('Network error') }
    finally  { setAddContactSaving(false) }
  }

  async function handleSaveHouseholdContact() {
    if (!editingContactId) return
    setEditContactSaving(true); setEditContactErr(null)
    try {
      const res = await fetch(`/api/household-contacts/${editingContactId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editContactForm),
      })
      const json = await res.json()
      if (!res.ok) { setEditContactErr(json.error ?? 'Failed to save'); return }
      setContacts(prev => prev.map(c => c.id === editingContactId ? json.data : c))
      setEditingContactId(null)
    } catch { setEditContactErr('Network error') }
    finally  { setEditContactSaving(false) }
  }

  async function handleDeleteContact(contactId: string) {
    setDeletingContactId(contactId)
    try {
      await fetch(`/api/household-contacts/${contactId}`, { method: 'DELETE' })
      setContacts(prev => prev.filter(c => c.id !== contactId))
      setDeleteConfirmId(null)
    } catch { }
    finally  { setDeletingContactId(null) }
  }

  async function handlePromoteContact(contactId: string, openCase: boolean) {
    setPromotingContactId(contactId); setPromoteErr(null)
    try {
      const res = await fetch(`/api/household-contacts/${contactId}/promote`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ open_case: openCase }),
      })
      const json = await res.json()
      if (!res.ok) { setPromoteErr(json.error ?? 'Failed to promote'); return }
      router.push(`/customers/${json.customer_id}`)
    } catch { setPromoteErr('Network error') }
    finally  { setPromotingContactId(null) }
  }

  async function handlePostNote() {
    if (!noteBody.trim()) { setNoteErr('Note cannot be empty'); return }
    setNotePosting(true); setNoteErr(null)
    try {
      const res = await fetch(`/api/customers/${customer.id}/notes`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ section: noteSection, body: noteBody.trim() }),
      })
      const json = await res.json()
      if (!res.ok) { setNoteErr(json.error ?? 'Failed to post note'); return }
      setNotes(prev => [json.data as CustomerNote, ...prev])
      setNoteBody('')
    } catch { setNoteErr('Network error') }
    finally { setNotePosting(false) }
  }

  function handleCopyToEAgent() {
    const customerName = `${customer.first_name} ${customer.last_name}`
    const today = new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })
    const sorted = [...notes].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
    const lines = sorted.map(n => {
      const dt = new Date(n.created_at)
      const dateStr = dt.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })
      const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      return `[${dateStr} ${timeStr}] ${n.section.toUpperCase()} — ${n.author_name}\n${n.body}`
    })
    const text = `NOTES — ${customerName}\nGenerated: ${today}\n\n${lines.join('\n\n')}`
    navigator.clipboard.writeText(text).then(() => {
      setNoteCopied(true)
      setTimeout(() => setNoteCopied(false), 2000)
    })
  }

  async function handleMerge() {
    if (!mergeTarget) return
    setMerging(true); setMergeErr(null)
    try {
      const res = await fetch(`/api/customers/${customer.id}/merge`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ merge_into_id: mergeTarget.id }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Merge failed')
      router.push(`/customers/${mergeTarget.id}`)
    } catch (e) {
      setMergeErr(e instanceof Error ? e.message : 'Merge failed')
      setMerging(false)
    }
  }

  async function handleSaveContact() {
    setContactSaving(true); setContactMsg(null)
    try {
      const res = await fetch(`/api/customers/${customer.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          first_name:      editFirst.trim(),
          last_name:       editLast.trim(),
          phone:                 editPhone.trim()              || null,
          phone_secondary:       editPhoneSecondary.trim()     || null,
          phone_secondary_label: editPhoneSecondaryLabel.trim() || null,
          email:                 editEmail.trim()              || null,
          street:          editStreet.trim() || null,
          city:            editCity.trim()   || null,
          state:           editState.trim()  || null,
          zip:             editZip.trim()    || null,
          mailing_street:  editHasMailing ? (editMailingStreet.trim() || null) : null,
          mailing_city:    editHasMailing ? (editMailingCity.trim()   || null) : null,
          mailing_state:   editHasMailing ? (editMailingState.trim()  || null) : null,
          mailing_zip:     editHasMailing ? (editMailingZip.trim()    || null) : null,
          date_of_birth:   dobToIso(editDob)  || null,
          gender:          editGender        || null,
          marital_status:  editMarital       || null,
          tobacco_use:       editTobacco || 'none',
          preferred_language: editLanguage || 'en',
          health_notes:      editHealthNotes.trim() || null,
          drive_folder_url:  editDriveUrl.trim()    || null,
        }),
      })
      if (!res.ok) {
        const j = await res.json()
        setContactMsg({ ok: false, text: j.error ?? 'Save failed' })
      } else {
        setDisplayFirst(editFirst.trim() || customer.first_name)
        setDisplayLast(editLast.trim()   || customer.last_name)
        setContactMsg({ ok: true, text: 'Saved' })

        // Offer to propagate shared contact fields to household members
        if (householdMembers.length > 0) {
          const phoneVal          = editPhone.trim()              || null
          const phoneSecondaryVal = editPhoneSecondary.trim()     || null
          const streetVal         = editStreet.trim()             || null
          const cityVal           = editCity.trim()               || null
          const stateVal          = editState.trim()              || null
          const zipVal            = editZip.trim()                || null

          // Any field actually changed this save (triggers the prompt)
          const anyChanged =
            phoneVal          !== (customer.phone          ?? null) ||
            phoneSecondaryVal !== (customer.phone_secondary ?? null) ||
            streetVal !== (customer.street ?? null) ||
            cityVal   !== (customer.city   ?? null) ||
            stateVal  !== (customer.state  ?? null) ||
            zipVal    !== (customer.zip    ?? null)

          if (anyChanged) {
            // Phone: only include if it changed (it's personal).
            // Address: always include every non-null part — a household shares one
            // address and members may not have it set yet even if it didn't change here.
            const fields: HouseholdSyncField[] = []
            if (phoneVal !== (customer.phone ?? null) && phoneVal !== null)
              fields.push({ key: 'phone',  label: 'Phone',  value: phoneVal  })
            if (phoneSecondaryVal !== (customer.phone_secondary ?? null) && phoneSecondaryVal !== null)
              fields.push({ key: 'phone_secondary', label: 'Alt Phone', value: phoneSecondaryVal })
            if (streetVal !== null) fields.push({ key: 'street', label: 'Street', value: streetVal })
            if (cityVal   !== null) fields.push({ key: 'city',   label: 'City',   value: cityVal   })
            if (stateVal  !== null) fields.push({ key: 'state',  label: 'State',  value: stateVal  })
            if (zipVal    !== null) fields.push({ key: 'zip',    label: 'ZIP',    value: zipVal    })

            if (fields.length > 0) {
              setHouseholdSync({
                fields,
                selectedIds: new Set(householdMembers.map(m => m.id)),
              })
              return // keep edit form open until user dismisses the sync panel
            }
          }
        }

        setEditingContact(false)
        router.refresh()
        setTimeout(() => setContactMsg(null), 2000)
      }
    } catch { setContactMsg({ ok: false, text: 'Network error' }) }
    finally   { setContactSaving(false) }
  }

  async function handleHouseholdSync() {
    if (!householdSync) return
    setHouseholdSyncing(true); setHouseholdSyncErr(null)
    const patch: Record<string, unknown> = {}
    for (const f of householdSync.fields) patch[f.key] = f.value
    try {
      for (const memberId of householdSync.selectedIds) {
        const res = await fetch(`/api/customers/${memberId}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        })
        if (!res.ok) { const j = await res.json(); throw new Error(j.error ?? 'Save failed') }
      }
      setHouseholdSync(null)
      setEditingContact(false)
      setContactMsg(null)
      router.refresh()
    } catch (e) { setHouseholdSyncErr(e instanceof Error ? e.message : 'Error') }
    finally     { setHouseholdSyncing(false) }
  }

  function handleHouseholdSyncSkip() {
    setHouseholdSync(null)
    setEditingContact(false)
    setContactMsg(null)
    router.refresh()
  }

  async function handleNewSR() {
    if (!newSRPolicyId || !newSRType) return
    setNewSRSaving(true); setNewSRError(null)
    try {
      const res = await fetch('/api/service-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          policy_id:     newSRPolicyId,
          request_type:  newSRType,
          date_received: newSRDate || todayStr,
          notes:         newSRNotes.trim() || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Failed to create service request')
      router.push(`/service/${json.data.id}`)
    } catch (e) {
      setNewSRError((e as Error).message)
      setNewSRSaving(false)
    }
  }

  async function handleNewReview() {
    if (!newReviewPolicyId) return
    setNewReviewSaving(true); setNewReviewError(null)
    try {
      const res = await fetch('/api/policy-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          policy_id:   newReviewPolicyId,
          assigned_to: newReviewAssignedTo || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Failed to schedule review')
      router.push(`/reviews/${json.data.id}`)
    } catch (e) {
      setNewReviewError((e as Error).message)
      setNewReviewSaving(false)
    }
  }

  const inputCls = 'w-full bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 placeholder-slate-600'

  return (
    <>
    <div className="p-8">
      <div className="max-w-5xl mx-auto space-y-5">

        {/* Back */}
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        {/* Customer header — CRM contact card */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl">
          <div className="p-5">
            <div className="flex items-start gap-4">

              {/* Avatar */}
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center text-white font-bold text-xl shrink-0"
                style={{ backgroundColor: '#1F3864' }}
              >
                {displayFirst[0]}{displayLast[0]}
              </div>

              {/* Main info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-baseline gap-2">
                      <h1 className="text-white text-xl font-semibold leading-tight">
                        {displayFirst} {displayLast}
                      </h1>
                      {customer.customer_number && (
                        <span className="text-xs text-slate-500 font-mono">{customer.customer_number}</span>
                      )}
                    </div>

                    {/* Segment + Status controls */}
                    <div className="flex items-center gap-3 mt-1.5">

                    {/* Segment badge + editor */}
                    <div ref={segmentRef} className="relative">
                      <button
                        onClick={() => setEditingSegment(o => !o)}
                        disabled={segmentSaving}
                        className="inline-flex items-center gap-1.5 focus:outline-none disabled:opacity-50"
                      >
                        <SegmentBadge segment={segment} />
                        <ChevronDown className={`w-3 h-3 text-slate-500 transition-transform ${editingSegment ? 'rotate-180' : ''}`} />
                      </button>
                      {editingSegment && (
                        <div className="absolute left-0 top-full mt-1.5 z-20 bg-slate-800 border border-slate-700 rounded-xl shadow-xl p-2 min-w-64">
                          <p className="text-xs text-slate-500 px-2 pb-2 font-medium uppercase tracking-wide">Assign tier</p>
                          <div className="space-y-1">
                            {SEGMENTS.map(s => (
                              <button
                                key={s.value}
                                onClick={() => handleSegmentChange(s.value)}
                                disabled={segmentSaving}
                                className={`w-full text-left flex items-center justify-between px-3 py-2 rounded-lg border transition-colors disabled:opacity-50 ${
                                  segment === s.value
                                    ? s.btn + ' bg-slate-700/60'
                                    : 'border-transparent hover:bg-slate-700/50 text-slate-300'
                                }`}
                              >
                                <span className="text-sm font-medium">{s.label}</span>
                                <span className="text-xs text-slate-500">{s.desc}</span>
                              </button>
                            ))}
                            {segment && (
                              <button
                                onClick={() => handleSegmentChange(null)}
                                disabled={segmentSaving}
                                className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-600 hover:text-slate-400 hover:bg-slate-700/30 transition-colors disabled:opacity-50"
                              >
                                Clear assignment
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {showFinraPrompt && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-400 border border-amber-800/60 rounded-full px-2.5 py-0.5 whitespace-nowrap">
                        <Shield className="w-3 h-3 shrink-0" /> FINRA product — consider Pathfinder+
                      </span>
                    )}

                    {/* Status badge + editor */}
                    <div ref={statusRef} className="relative">
                      <button
                        onClick={() => setEditingStatus(o => !o)}
                        disabled={statusSaving}
                        className="inline-flex items-center gap-1.5 focus:outline-none disabled:opacity-50"
                      >
                        <StatusBadge status={statusValue} />
                        <ChevronDown className={`w-3 h-3 text-slate-500 transition-transform ${editingStatus ? 'rotate-180' : ''}`} />
                      </button>
                      {editingStatus && (
                        <div className="absolute left-0 top-full mt-1.5 z-20 bg-slate-800 border border-slate-700 rounded-xl shadow-xl p-2 min-w-52">
                          <p className="text-xs text-slate-500 px-2 pb-2 font-medium uppercase tracking-wide">Customer status</p>
                          <div className="space-y-1">
                            {STATUS_OPTIONS.map(s => (
                              <button
                                key={s.value}
                                onClick={() => handleStatusChange(s.value)}
                                disabled={statusSaving}
                                className={`w-full text-left flex items-center px-3 py-2 rounded-lg border transition-colors disabled:opacity-50 ${
                                  statusValue === s.value
                                    ? s.btn + ' bg-slate-700/60'
                                    : 'border-transparent hover:bg-slate-700/50 text-slate-300'
                                }`}
                              >
                                <span className="text-sm font-medium">{s.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* My Money toggle */}
                    <button
                      onClick={handleEmoneyToggle}
                      disabled={emoneySaving}
                      title="Toggle Allstate My Money (eMoney) account"
                      className={`inline-flex items-center text-xs border rounded-full px-2.5 py-0.5 font-medium transition-colors disabled:opacity-50 ${
                        isEmoney
                          ? 'bg-violet-900/50 text-violet-300 border-violet-800'
                          : 'bg-slate-800 text-slate-600 border-slate-700 hover:text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      My Money
                    </button>

                    {/* Other financial specialist (read-only). Shown only when another
                        EFS is named: Life Authorized (informational) or Hands Off. */}
                    {requiresSpecialist(customer.other_specialist_status) && (
                      <span
                        className={`inline-flex items-center text-xs border rounded-full px-2.5 py-0.5 font-medium ${
                          customer.other_specialist_status === 'hands_off'
                            ? 'bg-red-900/40 text-red-300 border-red-800'
                            : 'bg-amber-900/40 text-amber-300 border-amber-800'
                        }`}
                      >
                        {OTHER_SPECIALIST_LABELS[customer.other_specialist_status as OtherSpecialistStatus]}
                        {customer.financial_specialists?.name ? `: ${customer.financial_specialists.name}` : ''}
                      </span>
                    )}

                    </div>{/* end flex row */}
                  </div>

                  {/* Edit contact + Merge buttons */}
                  {!editingContact && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => { setMergeModalOpen(true); setMergeTarget(null); setMergeErr(null) }}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-amber-400 border border-slate-700 hover:border-amber-800 rounded-lg px-3 py-1.5 transition-colors"
                        title="Merge this duplicate into another customer record"
                      >
                        <Merge className="w-3 h-3" /> Merge
                      </button>
                      <button
                        onClick={() => setEditingContact(true)}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-lg px-3 py-1.5 transition-colors"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                    </div>
                  )}
                </div>

                {/* Contact info — read mode */}
                {!editingContact && (
                  <div className="mt-4 space-y-2">
                    <div className="flex flex-wrap gap-x-6 gap-y-1.5">
                      {customer.phone && (
                        <span className="flex items-center gap-1.5">
                          <a href={`tel:${customer.phone}`} className="flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition-colors">
                            <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" /> {formatPhone(customer.phone!)}
                          </a>
                          <VerifiedTick at={customer.phone_verified_at} />
                        </span>
                      )}
                      {customer.phone_secondary && (
                        <span className="flex items-center gap-1.5">
                          <a href={`tel:${customer.phone_secondary}`} className="flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition-colors">
                            <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            {formatPhone(customer.phone_secondary)}
                          </a>
                          <span className="text-xs text-slate-500">{customer.phone_secondary_label || 'Alt'}</span>
                        </span>
                      )}
                      {customer.email && (
                        <span className="flex items-center gap-1.5">
                          <a href={`mailto:${customer.email}`} className="flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition-colors">
                            <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" /> {customer.email}
                          </a>
                          <VerifiedTick at={customer.email_verified_at} />
                        </span>
                      )}
                    </div>
                    {(customer.street || customer.city || customer.state) && (
                      <div className="flex items-start gap-1.5 text-sm text-slate-400">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span>
                          {customer.street && <>{customer.street}<br /></>}
                          {[customer.city, customer.state, customer.zip].filter(Boolean).join(', ')}
                        </span>
                        <VerifiedTick at={customer.address_verified_at} />
                      </div>
                    )}
                    {(customer.mailing_street || customer.mailing_city || customer.mailing_state) && (
                      <div className="flex items-start gap-1.5 text-sm text-slate-400">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span>
                          <span className="text-xs text-slate-500 mr-1">Mailing:</span>
                          {customer.mailing_street && <>{customer.mailing_street}<br /></>}
                          {[customer.mailing_city, customer.mailing_state, customer.mailing_zip].filter(Boolean).join(', ')}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-slate-500">
                      {customer.date_of_birth && (
                        <span>DOB: <span className="text-slate-300 font-mono">{maskDob(customer.date_of_birth)}</span></span>
                      )}
                      {(() => {
                        const a = ageFromIso(customer.date_of_birth ?? null)
                        if (!a) return null
                        const label = a.months > 0 ? `${a.years}y ${a.months}m` : `${a.years}`
                        return <span>Age: <span className="text-slate-300">{label}</span></span>
                      })()}
                      {customer.gender && (
                        <span>Gender: <span className="text-slate-300">{customer.gender.charAt(0).toUpperCase() + customer.gender.slice(1)}</span></span>
                      )}
                      {customer.marital_status && (
                        <span>Marital: <span className="text-slate-300 capitalize">{customer.marital_status}</span></span>
                      )}
                      {customer.tobacco_use && customer.tobacco_use !== 'none' && (
                        <span className="text-amber-400">Tobacco: {customer.tobacco_use}</span>
                      )}
                      {customer.preferred_language && customer.preferred_language !== 'en' && (
                        <span className="text-violet-400">
                          {({es:'Spanish',zh:'Chinese',ru:'Russian',vi:'Vietnamese',other:'Other lang'} as Record<string,string>)[customer.preferred_language] ?? customer.preferred_language}
                        </span>
                      )}
                      {customer.health_notes && (
                        <span>Health: <span className="text-slate-300">{customer.health_notes}</span></span>
                      )}
                    </div>
                  </div>
                )}

                {/* Contact edit form */}
                {editingContact && (
                  <div className="mt-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">First name</label>
                        <input value={editFirst} onChange={e => setEditFirst(e.target.value)} className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Last name</label>
                        <input value={editLast} onChange={e => setEditLast(e.target.value)} className={inputCls} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Phone</label>
                        <input value={editPhone} onChange={e => setEditPhone(formatPhone(e.target.value))} type="tel" placeholder="(555) 555-5555" className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Email</label>
                        <input value={editEmail} onChange={e => setEditEmail(e.target.value)} type="email" className={inputCls} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Alt Phone</label>
                        <input value={editPhoneSecondary} onChange={e => setEditPhoneSecondary(formatPhone(e.target.value))} type="tel" placeholder="(555) 555-5555" className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Alt Phone Label</label>
                        <input value={editPhoneSecondaryLabel} onChange={e => setEditPhoneSecondaryLabel(e.target.value)} placeholder="Mobile, Home, Spouse…" className={inputCls} />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Street address</label>
                      <input value={editStreet} onChange={e => setEditStreet(e.target.value)} className={inputCls} />
                    </div>
                    <div className="grid grid-cols-6 gap-3">
                      <div className="col-span-3">
                        <label className="block text-xs text-slate-500 mb-1">City</label>
                        <input value={editCity} onChange={e => setEditCity(e.target.value)} className={inputCls} />
                      </div>
                      <div className="col-span-1">
                        <label className="block text-xs text-slate-500 mb-1">State</label>
                        <input value={editState} onChange={e => setEditState(e.target.value)} maxLength={2} className={inputCls} />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs text-slate-500 mb-1">ZIP</label>
                        <input value={editZip} onChange={e => setEditZip(e.target.value)} className={inputCls} />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editHasMailing}
                        onChange={e => setEditHasMailing(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-blue-500"
                      />
                      <span className="text-xs text-slate-400">Has a different mailing address (PO Box, etc.)</span>
                    </label>
                    {editHasMailing && (
                      <>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Mailing street</label>
                          <input value={editMailingStreet} onChange={e => setEditMailingStreet(e.target.value)} className={inputCls} placeholder="PO Box 123…" />
                        </div>
                        <div className="grid grid-cols-6 gap-3">
                          <div className="col-span-3">
                            <label className="block text-xs text-slate-500 mb-1">Mailing city</label>
                            <input value={editMailingCity} onChange={e => setEditMailingCity(e.target.value)} className={inputCls} />
                          </div>
                          <div className="col-span-1">
                            <label className="block text-xs text-slate-500 mb-1">State</label>
                            <input value={editMailingState} onChange={e => setEditMailingState(e.target.value)} maxLength={2} className={inputCls} />
                          </div>
                          <div className="col-span-2">
                            <label className="block text-xs text-slate-500 mb-1">ZIP</label>
                            <input value={editMailingZip} onChange={e => setEditMailingZip(e.target.value)} className={inputCls} />
                          </div>
                        </div>
                      </>
                    )}
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Date of birth</label>
                        <input value={editDob} onChange={e => setEditDob(formatDobInput(e.target.value))} type="text" placeholder="MM/DD/YYYY" className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Gender</label>
                        <select value={editGender} onChange={e => setEditGender(e.target.value)} className={inputCls}>
                          <option value="">—</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Non-binary">Non-binary</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Marital status</label>
                        <select value={editMarital} onChange={e => setEditMarital(e.target.value)} className={inputCls}>
                          <option value="">—</option>
                          <option value="single">Single</option>
                          <option value="married">Married</option>
                          <option value="divorced">Divorced</option>
                          <option value="widowed">Widowed</option>
                          <option value="separated">Separated</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Tobacco use</label>
                        <select value={editTobacco} onChange={e => setEditTobacco(e.target.value)} className={inputCls}>
                          <option value="none">None</option>
                          <option value="cigarettes">Cigarettes</option>
                          <option value="cigars">Cigars</option>
                          <option value="vaping">Vaping / E-Cig</option>
                          <option value="chewing">Chewing / Dip</option>
                          <option value="nicotine_replacement">Nicotine Replacement</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Health notes</label>
                        <input value={editHealthNotes} onChange={e => setEditHealthNotes(e.target.value)} className={inputCls} placeholder="Conditions, medications…" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Preferred language</label>
                      <select value={editLanguage} onChange={e => setEditLanguage(e.target.value)} className={inputCls}>
                        <option value="en">English</option>
                        <option value="es">Spanish</option>
                        <option value="zh">Chinese</option>
                        <option value="ru">Russian</option>
                        <option value="vi">Vietnamese</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Google Drive folder URL</label>
                      <input value={editDriveUrl} onChange={e => setEditDriveUrl(e.target.value)}
                        type="url" placeholder="https://drive.google.com/drive/folders/…"
                        className={inputCls} />
                    </div>

                    {contactMsg && (
                      <p className={`text-xs ${contactMsg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{contactMsg.text}</p>
                    )}

                    {householdSync ? (
                      <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3 space-y-3">
                        <div className="flex items-center gap-2">
                          <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="text-xs font-medium text-slate-200">Apply to household members?</span>
                        </div>
                        <p className="text-xs text-slate-400">
                          {householdSync.fields.map(f => f.label).join(', ')} changed.
                        </p>
                        <div className="space-y-1.5">
                          {householdMembers.map(m => (
                            <label key={m.id} className="flex items-center gap-2 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={householdSync.selectedIds.has(m.id)}
                                onChange={e => {
                                  const next = new Set(householdSync.selectedIds)
                                  e.target.checked ? next.add(m.id) : next.delete(m.id)
                                  setHouseholdSync({ ...householdSync, selectedIds: next })
                                }}
                                className="w-3.5 h-3.5 rounded bg-slate-700 border-slate-600 accent-sky-500"
                              />
                              <span className="text-xs text-slate-300">{m.first_name} {m.last_name}</span>
                            </label>
                          ))}
                        </div>
                        {householdSyncErr && <p className="text-xs text-red-400">{householdSyncErr}</p>}
                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleHouseholdSync}
                            disabled={householdSyncing || householdSync.selectedIds.size === 0}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-600 rounded-lg disabled:opacity-50 transition-colors"
                          >
                            {householdSyncing ? '…' : `Apply to ${householdSync.selectedIds.size} member${householdSync.selectedIds.size !== 1 ? 's' : ''}`}
                          </button>
                          <button
                            onClick={handleHouseholdSyncSkip}
                            disabled={householdSyncing}
                            className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                          >
                            Skip
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          onClick={handleSaveContact}
                          disabled={contactSaving}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50 transition-colors"
                        >
                          {contactSaving ? '…' : <><Check className="w-3.5 h-3.5" /> Save</>}
                        </button>
                        <button
                          onClick={() => { setEditingContact(false); setContactMsg(null) }}
                          className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Stats strip */}
          <div className="border-t border-slate-800 px-5 py-3 flex items-center gap-5 text-sm">
            <div className="flex items-center gap-1.5">
              <span className="text-white font-semibold">{cases.length}</span>
              <span className="text-slate-500 text-xs">{cases.length === 1 ? 'Case' : 'Cases'}</span>
            </div>
            <div className="w-px h-3 bg-slate-800" />
            <div className="flex items-center gap-1.5">
              <span className="text-white font-semibold">{insurancePolicies.length}</span>
              <span className="text-slate-500 text-xs">{insurancePolicies.length === 1 ? 'Policy' : 'Policies'}</span>
            </div>
            <div className="w-px h-3 bg-slate-800" />
            <div className="flex items-center gap-1.5">
              <span className="text-white font-semibold">{investmentAccounts.length}</span>
              <span className="text-slate-500 text-xs">{investmentAccounts.length === 1 ? 'Account' : 'Accounts'}</span>
            </div>
            <div className="w-px h-3 bg-slate-800" />
            <div className="flex items-center gap-1.5">
              <span className="text-white font-semibold">{serviceRequests.length}</span>
              <span className="text-slate-500 text-xs">{serviceRequests.length === 1 ? 'Service Request' : 'Service Requests'}</span>
            </div>
            {insurancePolicies.filter(p => p.sa_status === 'confirmed').length > 0 && (
              <>
                <div className="w-px h-3 bg-slate-800" />
                <span className="text-xs text-slate-500">
                  <span className="text-emerald-400 font-medium">{insurancePolicies.filter(p => p.sa_status === 'confirmed').length}</span> SA confirmed
                </span>
              </>
            )}
          </div>
        </div>

        {/* Policies */}
        <Section
          title="Policies"
          icon={Shield}
          count={insurancePolicies.length}
          action={
            <div className="flex items-center gap-3">
              {insurancePolicies.filter(p => p.sa_status === 'confirmed').length > 0 && (
                <span className="text-xs text-slate-500">
                  {insurancePolicies.filter(p => p.sa_status === 'confirmed').length} confirmed SA
                </span>
              )}
              <button
                onClick={() => { setAddingPolicy(o => !o); setAddPolicyErr(null) }}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md px-2 py-1 transition-colors"
              >
                {addingPolicy ? <X className="w-3 h-3" /> : '+'} {addingPolicy ? 'Cancel' : 'Add policy'}
              </button>
            </div>
          }
        >
          {/* Add policy form */}
          {addingPolicy && (
            <div className="px-5 py-4 border-b border-slate-800/60 space-y-3 bg-slate-800/20">
              <p className="text-xs font-medium text-slate-400">New policy</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Carrier <span className="text-red-500">*</span></label>
                  <select value={newCarrier} onChange={e => setNewCarrier(e.target.value)} className={inputCls}>
                    <option value="">Select…</option>
                    {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Policy number <span className="text-red-500">*</span></label>
                  <input value={newPolicyNum} onChange={e => setNewPolicyNum(e.target.value)} placeholder="e.g. LF-123456" className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Product type</label>
                  <select value={newProductType} onChange={e => { setNewProductType(e.target.value); if (e.target.value !== 'Term') setNewTermLength('') }} className={inputCls}>
                    <option value="">—</option>
                    {POLICY_PRODUCT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                {newProductType === 'Term' && (
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Term length</label>
                    <input value={newTermLength} onChange={e => setNewTermLength(e.target.value)} placeholder="e.g. 20 Year" className={inputCls} />
                  </div>
                )}
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Face amount</label>
                  <input value={newFaceAmount} onChange={e => setNewFaceAmount(e.target.value)} type="number" min="0" step="1000" placeholder="e.g. 500000" className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Premium (billed)</label>
                  <input value={newPremium} onChange={e => setNewPremium(e.target.value)} type="number" min="0" step="1" placeholder="e.g. 148" className={inputCls} />
                  {(() => { const ap = newPremium ? calcAP(parseFloat(newPremium), newPremiumMode) : null; return ap && newPremiumMode.toLowerCase() !== 'annual' ? <p className="text-xs text-slate-500 mt-0.5 tabular-nums">AP {fmt(ap)}/yr</p> : null })()}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Billing mode</label>
                  <select value={newPremiumMode} onChange={e => setNewPremiumMode(e.target.value)} className={inputCls}>
                    {PREMIUM_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Pay period</label>
                  <select value={newPayPeriod} onChange={e => setNewPayPeriod(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {PAY_PERIODS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Rate class</label>
                  <select value={newRateClass} onChange={e => setNewRateClass(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {rateClasses.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Issue date</label>
                  <input value={newIssueDate} onChange={e => setNewIssueDate(e.target.value)} type="date" className={inputCls} />
                </div>
              </div>
              {addPolicyErr && (
                <p className="text-xs text-red-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> {addPolicyErr}
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={handleAddPolicy}
                  disabled={addPolicySaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50 transition-colors"
                >
                  {addPolicySaving ? '…' : <><Check className="w-3.5 h-3.5" /> Add policy</>}
                </button>
                <button onClick={() => { setAddingPolicy(false); setAddPolicyErr(null) }} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Link policy search */}
          <div className="px-5 py-3 border-b border-slate-800/60">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
              <input
                ref={searchRef}
                value={policySearch}
                onChange={e => { setPolicySearch(e.target.value); setShowPolicyDrop(true) }}
                onFocus={() => policyResults.length && setShowPolicyDrop(true)}
                placeholder="Link a policy — search by policy # or client name…"
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
              />
              {searchingPolicies && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs animate-pulse">…</span>
              )}
              {/* Dropdown */}
              {showPolicyDrop && policyResults.length > 0 && (
                <div
                  ref={dropRef}
                  className="absolute z-20 top-full mt-1 left-0 right-0 bg-slate-800 border border-slate-700 rounded-lg shadow-xl overflow-hidden"
                >
                  {policyResults.map(p => (
                    <button
                      key={p.id}
                      onClick={() => handleLinkPolicy(p)}
                      disabled={linking}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-700 transition-colors border-b border-slate-700/50 last:border-0 disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-sm text-slate-200 font-medium">{p.client_name}</span>
                          <span className="text-xs text-slate-500 ml-2 font-mono">{p.policy_number}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {p.product_type && (
                            <span className="text-xs text-slate-400">{p.product_type}</span>
                          )}
                          {p.face_amount && (
                            <span className="text-xs text-slate-400">{fmt(p.face_amount)}</span>
                          )}
                          {p.customer_id && (
                            <span className="text-xs text-amber-400 flex items-center gap-0.5">
                              <Link2 className="w-3 h-3" /> linked
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-xs text-slate-500">{p.carrier}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {linkErr && (
              <p className="text-xs text-red-400 mt-1 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> {linkErr}
                <button onClick={() => setLinkErr(null)} className="ml-1"><X className="w-3 h-3" /></button>
              </p>
            )}
          </div>

          {/* Placed cases with no policy record yet */}
          {pendingCasePolicies.length > 0 && (
            <div className="border-b border-slate-800/60">
              <div className="px-5 py-2 flex items-center gap-2">
                <AlertTriangle className="w-3 h-3 text-amber-400" />
                <span className="text-xs text-amber-400 font-medium">Policy number needed</span>
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-800/40">
                  {pendingCasePolicies.map(c => {
                    const carrier = c.products?.carriers?.short_name ?? '—'
                    const ptype   = abbrevProduct(c.products?.name)
                    return (
                      <tr key={c.id} className="bg-amber-950/10 hover:bg-amber-950/20 transition-colors">
                        <td className="px-5 py-3">
                          <p className="text-slate-300 text-sm font-medium">{carrier}</p>
                          <p className="text-slate-500 text-xs">
                            {c.agencies?.display_name ?? c.agencies?.name ?? '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {c.policy_number
                            ? <span className="text-slate-300">{c.policy_number}</span>
                            : <span className="text-slate-600">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          {ptype
                            ? <TypeBadge type={ptype} />
                            : <span className="text-slate-600 text-xs">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-200 text-sm font-medium">
                          {fmt(c.face_amount)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 text-xs bg-amber-900/40 text-amber-300 px-1.5 py-0.5 rounded-full">
                            {c.policy_number ? 'Placed — add policy record above' : 'Placed — no policy #'}
                          </span>
                        </td>
                        <td className="px-4 py-3" />
                        <td className="px-4 py-3">
                          <Link
                            href={`/cases/${c.id}`}
                            className="flex items-center justify-end text-amber-600 hover:text-amber-400 transition-colors"
                            title={c.policy_number ? 'Open case' : 'Open case to add policy number'}
                          >
                            <ChevronRight className="w-4 h-4" />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Policy list */}
          {insurancePolicies.length === 0 && pendingCasePolicies.length === 0 ? (
            <div className="px-5 py-8 text-center text-slate-500 text-sm">
              No policies linked — use the search above
            </div>
          ) : insurancePolicies.length === 0 ? null : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-xs border-b border-slate-800/60">
                  <th className="text-left px-5 py-2.5 font-medium">Client</th>
                  <th className="text-left px-4 py-2.5 font-medium">Policy #</th>
                  <th className="text-left px-4 py-2.5 font-medium">Type</th>
                  <th className="text-right px-4 py-2.5 font-medium">Face Amt</th>
                  <th className="text-left px-4 py-2.5 font-medium">Premium</th>
                  <th className="text-left px-4 py-2.5 font-medium">SA</th>
                  <th className="text-left px-4 py-2.5 font-medium">Flags</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {insurancePolicies.map(p => (
                  <Fragment key={p.id}>
                    <tr className={`transition-colors ${editingPolicyId === p.id ? 'bg-slate-800/60' : 'hover:bg-slate-800/40'}`}>
                      <td className="px-5 py-3">
                        <p className="text-white font-medium text-sm truncate max-w-36">{p.client_name}</p>
                        <p className="text-slate-500 text-xs">{p.carrier}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300 text-xs">{p.policy_number}</td>
                      <td className="px-4 py-3"><TypeBadge type={p.product_type} /></td>
                      <td className="px-4 py-3 text-right text-slate-200 text-sm font-medium">{fmt(p.face_amount)}</td>
                      <td className="px-4 py-3">
                        {fmtPremiumCell(p.annual_premium, p.premium_mode)}
                        {p.pay_period && (
                          <span className="inline-block mt-0.5 text-xs text-slate-500 bg-slate-800 px-1.5 py-0.5 rounded">
                            {p.pay_period}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <SaBadge saStatus={p.sa_status} formSentAt={p.sa_form_sent_at} />
                      </td>
                      <td className="px-4 py-3">
                        {TERMINAL_COVERAGE.has((p.coverage_status ?? '').toLowerCase()) ? (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-red-900/30 text-red-400 border border-red-800/50 font-medium">
                            {fmtCoverageStatus(p.coverage_status ?? '')}
                          </span>
                        ) : p.flag_count > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-400">
                            <AlertTriangle className="w-3 h-3" /> {p.flag_count}
                          </span>
                        ) : (
                          <span className="text-slate-600 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => editingPolicyId === p.id ? setEditingPolicyId(null) : startEditPolicy(p)}
                            className={`p-0.5 transition-colors ${editingPolicyId === p.id ? 'text-blue-400' : 'text-slate-600 hover:text-slate-300'}`}
                            title="Edit policy"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <Link
                            href={`/policies/${p.id}`}
                            className="flex items-center text-slate-600 hover:text-slate-300 transition-colors"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                    {editingPolicyId === p.id && (
                      <tr>
                        <td colSpan={8} className="px-5 py-4 border-t border-slate-700/50 bg-slate-800/30">
                          <p className="text-xs font-medium text-slate-400 mb-3">Edit policy</p>
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Carrier <span className="text-red-500">*</span></label>
                                <select value={editPolCarrier} onChange={e => setEditPolCarrier(e.target.value)} className={inputCls}>
                                  <option value="">Select…</option>
                                  {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Policy number <span className="text-red-500">*</span></label>
                                <input value={editPolNumber} onChange={e => setEditPolNumber(e.target.value)} className={inputCls} />
                              </div>
                            </div>
                            <div className="grid grid-cols-4 gap-3">
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Product type</label>
                                <select value={editPolType} onChange={e => { setEditPolType(e.target.value); if (e.target.value !== 'Term') setEditPolTermLength('') }} className={inputCls}>
                                  <option value="">—</option>
                                  {POLICY_PRODUCT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                              </div>
                              {editPolType === 'Term' && (
                                <div>
                                  <label className="block text-xs text-slate-500 mb-1">Term length</label>
                                  <input value={editPolTermLength} onChange={e => setEditPolTermLength(e.target.value)} placeholder="e.g. 20 Year" className={inputCls} />
                                </div>
                              )}
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Face amount</label>
                                <input value={editPolFace} onChange={e => setEditPolFace(e.target.value)} type="number" min="0" step="1000" className={inputCls} />
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Premium (billed)</label>
                                <input value={editPolPremium} onChange={e => setEditPolPremium(e.target.value)} type="number" min="0" step="1" className={inputCls} />
                                {(() => { const ap = editPolPremium ? calcAP(parseFloat(editPolPremium), editPolPremiumMode) : null; return ap && editPolPremiumMode.toLowerCase() !== 'annual' ? <p className="text-xs text-slate-500 mt-0.5 tabular-nums">AP {fmt(ap)}/yr</p> : null })()}
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Coverage status</label>
                                <select value={editPolStatus} onChange={e => setEditPolStatus(e.target.value)} className={inputCls}>
                                  <option value="Active">Active</option>
                                  <option value="Lapsed">Lapsed</option>
                                  <option value="Surrendered">Surrendered</option>
                                  <option value="Terminated">Terminated</option>
                                  <option value="Matured">Matured</option>
                                </select>
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Billing mode</label>
                                <select value={editPolPremiumMode} onChange={e => setEditPolPremiumMode(e.target.value)} className={inputCls}>
                                  {PREMIUM_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Pay period</label>
                                <select value={editPolPayPeriod} onChange={e => setEditPolPayPeriod(e.target.value)} className={inputCls}>
                                  <option value="">—</option>
                                  {PAY_PERIODS.map(p => <option key={p} value={p}>{p}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Rate class</label>
                                <select value={editPolRateClass} onChange={e => setEditPolRateClass(e.target.value)} className={inputCls}>
                                  <option value="">—</option>
                                  {rateClasses.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
                                </select>
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs text-slate-500 mb-1">Primary beneficiary</label>
                              <input value={editPolBene} onChange={e => setEditPolBene(e.target.value)} className={inputCls} placeholder="Full name" />
                            </div>
                            {editPolErr && (
                              <p className="text-xs text-red-400 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> {editPolErr}
                              </p>
                            )}
                            <div className="flex items-center gap-2 pt-1 flex-wrap">
                              <button
                                onClick={() => handleSaveEditPolicy(p.id)}
                                disabled={editPolSaving}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50 transition-colors"
                              >
                                {editPolSaving ? '…' : <><Check className="w-3.5 h-3.5" /> Save</>}
                              </button>
                              <button
                                onClick={() => { setEditingPolicyId(null); setEditPolErr(null) }}
                                className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => handleSaveEditPolicy(p.id, 'account')}
                                disabled={editPolSaving}
                                className="ml-auto inline-flex items-center gap-1 text-xs text-slate-400 hover:text-teal-300 border border-slate-700 hover:border-teal-700 rounded-md px-2.5 py-1.5 disabled:opacity-50 transition-colors"
                                title="Reclassify as an investment account"
                              >
                                Move to Accounts →
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        {/* Investment Accounts */}
        <Section
          title="Accounts"
          icon={TrendingUp}
          count={investmentAccounts.length}
          action={
            <button
              onClick={() => { setAddingAccount(o => !o); setAddAccountErr(null) }}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md px-2 py-1 transition-colors"
            >
              {addingAccount ? <X className="w-3 h-3" /> : '+'} {addingAccount ? 'Cancel' : 'Add account'}
            </button>
          }
        >
          {/* Add account form */}
          {addingAccount && (
            <div className="px-5 py-4 border-b border-slate-800/60 space-y-3 bg-slate-800/20">
              <p className="text-xs font-medium text-slate-400">New account</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Custodian / Fund Co. <span className="text-red-500">*</span></label>
                  <select value={newCarrier} onChange={e => setNewCarrier(e.target.value)} className={inputCls}>
                    <option value="">Select…</option>
                    {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Account number <span className="text-red-500">*</span></label>
                  <input value={newPolicyNum} onChange={e => setNewPolicyNum(e.target.value)} placeholder="e.g. 123-456789" className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Product type</label>
                  <select value={newProductType} onChange={e => setNewProductType(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {ACCOUNT_PRODUCT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Registration</label>
                  <select value={newRegistration} onChange={e => setNewRegistration(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {REGISTRATIONS.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Account value ($)</label>
                  <input value={newAccValue} onChange={e => setNewAccValue(e.target.value)} type="number" min="0" step="1000" placeholder="e.g. 125000" className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">As of</label>
                  <input value={newAccValueDate} onChange={e => setNewAccValueDate(e.target.value)} type="date" className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Issue / open date</label>
                  <input value={newIssueDate} onChange={e => setNewIssueDate(e.target.value)} type="date" className={inputCls} />
                </div>
              </div>
              {addAccountErr && (
                <p className="text-xs text-red-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> {addAccountErr}
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={handleAddAccount}
                  disabled={addPolicySaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50 transition-colors"
                >
                  {addPolicySaving ? '…' : <><Check className="w-3.5 h-3.5" /> Add account</>}
                </button>
                <button onClick={() => { setAddingAccount(false); setAddAccountErr(null) }} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Account list */}
          {investmentAccounts.length === 0 ? (
            <div className="px-5 py-8 text-center text-slate-500 text-sm">
              No accounts linked — use Add account above
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-xs border-b border-slate-800/60">
                  <th className="text-left px-5 py-2.5 font-medium">Custodian</th>
                  <th className="text-left px-4 py-2.5 font-medium">Account #</th>
                  <th className="text-left px-4 py-2.5 font-medium">Type</th>
                  <th className="text-left px-4 py-2.5 font-medium">Registration</th>
                  <th className="text-right px-4 py-2.5 font-medium">Value</th>
                  <th className="text-left px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {investmentAccounts.map(p => (
                  <Fragment key={p.id}>
                    <tr className={`transition-colors ${editingPolicyId === p.id ? 'bg-slate-800/60' : 'hover:bg-slate-800/40'}`}>
                      <td className="px-5 py-3">
                        <p className="text-white font-medium text-sm">{p.carrier}</p>
                        <p className="text-slate-500 text-xs truncate max-w-36">{p.client_name}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300 text-xs">{p.policy_number}</td>
                      <td className="px-4 py-3"><TypeBadge type={p.product_type} /></td>
                      <td className="px-4 py-3 text-xs text-slate-400">{p.registration ?? '—'}</td>
                      <td className="px-4 py-3 text-right">
                        {p.account_value != null ? (
                          <div>
                            <span className="text-slate-200 text-sm font-medium tabular-nums">{fmt(p.account_value)}</span>
                            {p.account_value_as_of && (
                              <p className="text-xs text-slate-500">
                                as of {new Date(p.account_value_as_of + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                              </p>
                            )}
                          </div>
                        ) : <span className="text-slate-600 text-xs">—</span>}
                      </td>
                      <td className="px-4 py-3">
                        {TERMINAL_COVERAGE.has((p.coverage_status ?? '').toLowerCase()) ? (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-red-900/30 text-red-400 border border-red-800/50 font-medium">
                            {fmtCoverageStatus(p.coverage_status ?? '')}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">{p.coverage_status || 'Active'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => editingPolicyId === p.id ? setEditingPolicyId(null) : startEditPolicy(p)}
                            className={`p-0.5 transition-colors ${editingPolicyId === p.id ? 'text-blue-400' : 'text-slate-600 hover:text-slate-300'}`}
                            title="Edit account"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <Link
                            href={`/policies/${p.id}`}
                            className="flex items-center text-slate-600 hover:text-slate-300 transition-colors"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                    {editingPolicyId === p.id && (
                      <tr>
                        <td colSpan={7} className="px-5 py-4 border-t border-slate-700/50 bg-slate-800/30">
                          <p className="text-xs font-medium text-slate-400 mb-3">Edit account</p>
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Custodian <span className="text-red-500">*</span></label>
                                <select value={editPolCarrier} onChange={e => setEditPolCarrier(e.target.value)} className={inputCls}>
                                  <option value="">Select…</option>
                                  {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Account number <span className="text-red-500">*</span></label>
                                <input value={editPolNumber} onChange={e => setEditPolNumber(e.target.value)} className={inputCls} />
                              </div>
                            </div>
                            <div className="grid grid-cols-4 gap-3">
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Product type</label>
                                <select value={editPolType} onChange={e => setEditPolType(e.target.value)} className={inputCls}>
                                  <option value="">—</option>
                                  {ACCOUNT_PRODUCT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Registration</label>
                                <select value={editPolRegistration} onChange={e => setEditPolRegistration(e.target.value)} className={inputCls}>
                                  <option value="">—</option>
                                  {REGISTRATIONS.map(r => <option key={r} value={r}>{r}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Account value ($)</label>
                                <input value={editPolAccValue} onChange={e => setEditPolAccValue(e.target.value)} type="number" min="0" step="1000" className={inputCls} />
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">As of</label>
                                <input value={editPolAccValueDate} onChange={e => setEditPolAccValueDate(e.target.value)} type="date" className={inputCls} />
                              </div>
                              <div>
                                <label className="block text-xs text-slate-500 mb-1">Account status</label>
                                <select value={editPolStatus} onChange={e => setEditPolStatus(e.target.value)} className={inputCls}>
                                  <option value="Active">Active</option>
                                  <option value="Closed">Closed</option>
                                  <option value="Transferred Out">Transferred Out</option>
                                  <option value="Surrendered">Surrendered</option>
                                </select>
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs text-slate-500 mb-1">Primary beneficiary</label>
                              <input value={editPolBene} onChange={e => setEditPolBene(e.target.value)} className={inputCls} placeholder="Full name" />
                            </div>
                            {editPolErr && (
                              <p className="text-xs text-red-400 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> {editPolErr}
                              </p>
                            )}
                            <div className="flex items-center gap-2 pt-1 flex-wrap">
                              <button
                                onClick={() => handleSaveEditPolicy(p.id)}
                                disabled={editPolSaving}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50 transition-colors"
                              >
                                {editPolSaving ? '…' : <><Check className="w-3.5 h-3.5" /> Save</>}
                              </button>
                              <button
                                onClick={() => { setEditingPolicyId(null); setEditPolErr(null) }}
                                className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => handleSaveEditPolicy(p.id, 'policy')}
                                disabled={editPolSaving}
                                className="ml-auto inline-flex items-center gap-1 text-xs text-slate-400 hover:text-teal-300 border border-slate-700 hover:border-teal-700 rounded-md px-2.5 py-1.5 disabled:opacity-50 transition-colors"
                                title="Reclassify as an insurance policy"
                              >
                                ← Move to Policies
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        {/* Policies this customer is the insured on (owned by another household member) */}
        {insuredOnPolicies.length > 0 && (
          <Section title="Insured On" icon={Shield} count={insuredOnPolicies.length}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800/60">
                  <th className="px-5 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wide">Policy</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wide">Owner</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wide">Type</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-slate-500 uppercase tracking-wide">Face</th>
                  <th className="px-4 py-2 text-xs font-medium text-slate-500 uppercase tracking-wide"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {insuredOnPolicies.map(p => (
                  <tr key={p.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-3">
                      <p className="text-slate-200 text-sm font-mono">{p.policy_number}</p>
                      <p className="text-slate-500 text-xs mt-0.5">{p.carrier}</p>
                    </td>
                    <td className="px-4 py-3">
                      {p.owner ? (
                        <Link href={`/customers/${p.owner.id}`} className="text-sky-400 hover:underline flex items-center gap-1 text-sm">
                          <Link2 className="w-3 h-3 shrink-0" />
                          {p.owner.first_name} {p.owner.last_name}
                        </Link>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3"><TypeBadge type={p.product_type} /></td>
                    <td className="px-4 py-3 text-right text-slate-200 text-sm">{fmt(p.face_amount)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/policies/${p.id}`} className="text-xs text-slate-500 hover:text-slate-300 flex items-center justify-end gap-1">
                        <ExternalLink className="w-3 h-3" /> View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {/* Servicing-Agent Onboarding — active workflow + completed summary */}
        <OnboardingSection onboarding={onboarding} customerId={customer.id} />

        {/* Research contact info again — the deliberate reopen for a customer
            whose contact research came up empty and who is therefore no longer
            actively recommended on the Contact Research list. Reuses the existing
            Contact Research task via a per-customer deep link; it is not a new
            queue or screen. */}
        {researchAgainProjectId && (
          <Section title="Contact research" icon={Search}>
            <div className="px-5 py-4">
              <p className="text-sm text-slate-400">
                Earlier research found no usable email or phone, so this customer is no longer
                actively recommended on the Contact Research list. You can look again whenever you
                want.
              </p>
              <Link
                href={`/projects/${researchAgainProjectId}/contact-review?customer_id=${customer.id}`}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-teal-400 hover:text-teal-300"
              >
                Research contact info again <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </Section>
        )}

        {/* Cases */}
        <Section title="Cases" icon={FolderKanban} count={cases.length}>
          {caseDeleteErr && (
            <div className="px-5 py-2 border-b border-slate-800/60">
              <p className="text-xs text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> {caseDeleteErr}
                <button onClick={() => setCaseDeleteErr(null)} className="ml-1"><X className="w-3 h-3" /></button>
              </p>
            </div>
          )}
          {cases.length === 0 ? (
            <div className="px-5 py-6 text-center text-slate-500 text-sm">No cases</div>
          ) : (() => {
            const activeCases = cases.filter(c => c.stage_translations?.is_active_case)
            const closedCases = cases.filter(c => !c.stage_translations?.is_active_case)
            const renderRows  = (subset: typeof cases) => subset.map(c => {
              const tier       = c.stage_translations?.tier ?? 1
              const href       = tier === 1 ? `/referrals/${c.id}` : `/cases/${c.id}`
              const carrier    = c.products?.carriers?.short_name ?? c.products?.name ?? null
              const dateLabel  = c.placed_at
                ? `Placed ${fmtDate(c.placed_at)}`
                : `Created ${fmtDate(c.created_at)}`
              const touchCount = c.touches ?? 0
              return (
                <tr key={c.id} className="hover:bg-slate-800/40 transition-colors">
                  <td className="px-5 py-3">
                    <p className="text-slate-300 text-sm">{c.agencies?.display_name ?? c.agencies?.name ?? '—'}</p>
                    {carrier && <p className="text-slate-500 text-xs mt-0.5">{carrier}</p>}
                  </td>
                  <td className="px-4 py-3">
                    <CaseStatusBadge st={c.stage_translations} />
                  </td>
                  <td className="px-4 py-3 text-slate-400 text-xs font-mono">
                    {c.policy_number ?? <span className="text-slate-700">—</span>}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-200 text-sm">{fmt(c.face_amount)}</td>
                  <td className="px-4 py-3 text-slate-500 text-xs whitespace-nowrap">
                    <p>{dateLabel}</p>
                    {touchCount > 0 && (
                      <p className="text-slate-600 mt-0.5">
                        {c.last_contact_at
                          ? `Contact ${fmtDate(c.last_contact_at)} · ${touchCount}×`
                          : `${touchCount} touch${touchCount !== 1 ? 'es' : ''}`}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {confirmDeleteCase === c.id ? (
                      <div className="flex items-center justify-end gap-2">
                        <span className="text-xs text-red-400">Delete?</span>
                        <button
                          onClick={() => handleDeleteCase(c.id)}
                          disabled={deletingCase}
                          className="text-xs font-medium text-red-400 hover:text-red-300 disabled:opacity-50"
                        >
                          {deletingCase ? '…' : 'Yes'}
                        </button>
                        <button
                          onClick={() => setConfirmDeleteCase(null)}
                          className="text-xs text-slate-500 hover:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-0.5">
                        <Link href={href} className="p-0.5 text-slate-600 hover:text-slate-300 transition-colors">
                          <ChevronRight className="w-4 h-4" />
                        </Link>
                        {cases.length >= 2 && (
                          <button
                            onClick={() => setConfirmDeleteCase(c.id)}
                            className="p-0.5 text-slate-700 hover:text-red-400 transition-colors"
                            title="Delete duplicate case"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              )
            })
            const thead = (
              <tr className="text-slate-500 text-xs border-b border-slate-800/60">
                <th className="text-left px-5 py-2.5 font-medium">Agency · Carrier</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Policy #</th>
                <th className="text-right px-4 py-2.5 font-medium">Face Amt</th>
                <th className="text-left px-4 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5" />
              </tr>
            )
            return (
              <>
                {activeCases.length > 0 && (
                  <table className="w-full text-sm">
                    <thead>{thead}</thead>
                    <tbody className="divide-y divide-slate-800/60">{renderRows(activeCases)}</tbody>
                  </table>
                )}
                {activeCases.length > 0 && closedCases.length > 0 && (
                  <div className="px-5 py-2 border-t border-slate-800/60 bg-slate-900/40">
                    <p className="text-xs text-slate-600 font-medium uppercase tracking-wide">Closed / Placed</p>
                  </div>
                )}
                {closedCases.length > 0 && (
                  <table className="w-full text-sm opacity-60">
                    <thead>{activeCases.length === 0 ? thead : <tr />}</thead>
                    <tbody className="divide-y divide-slate-800/40">{renderRows(closedCases)}</tbody>
                  </table>
                )}
              </>
            )
          })()}
        </Section>

        {/* Touch History — shows case-linked and customer-level touches alike,
            so a customer with no case (e.g. 1035 servicing outreach) still sees
            their communication history. */}
        {(cases.length > 0 || touchHistory.length > 0) && (
          <Section title="Touch History" icon={Phone} count={touchHistory.length}>
            {touchHistory.length === 0 ? (
              <div className="px-5 py-6 text-center text-slate-500 text-sm">
                No touches logged yet
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {touchHistory.map(t => {
                  const agencyLabel = caseAgencyMap.get(t.case_id) ?? null
                  return (
                    <div key={t.id} className="px-5 py-3 flex items-start gap-3">
                      <span className={`inline-flex items-center shrink-0 rounded px-2 py-0.5 text-xs font-medium border ${TOUCH_COLORS[t.touch_type] ?? TOUCH_COLORS.call}`}>
                        {TOUCH_TYPE_LABELS[t.touch_type] ?? t.touch_type}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {t.touched_by && (
                            <span className="text-xs text-slate-300 font-medium">{t.touched_by}</span>
                          )}
                          <span suppressHydrationWarning className="text-xs text-slate-500">
                            {new Date(t.touched_at).toLocaleString('en-US', {
                              month: 'short', day: 'numeric',
                              hour: 'numeric', minute: '2-digit',
                            })}
                          </span>
                          {agencyLabel && cases.length > 1 && (
                            <span className="text-xs text-slate-700">{agencyLabel}</span>
                          )}
                        </div>
                        {cleanTouchNote(t.notes) && (
                          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{cleanTouchNote(t.notes)}</p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Section>
        )}

        {/* Case History */}
        {(caseHistory.length > 0 || cases.length > 0) && (
          <Section
            title="Case History"
            icon={History}
            count={caseHistory.length}
          >
            {caseHistory.length === 0 ? (
              <div className="px-5 py-6 text-center text-slate-500 text-sm">
                No status transitions recorded yet
              </div>
            ) : (
              <div className="px-5 py-4">
                <div className="relative">
                  <div className="absolute left-2 top-2.5 bottom-2.5 w-px bg-slate-800" />
                  <div className="space-y-4">
                    {caseHistory.map(entry => {
                      const linkedCase = cases.find(c => c.id === entry.case_id)
                      const agencyName = linkedCase?.agencies?.display_name ?? linkedCase?.agencies?.name
                      return (
                        <div key={entry.id} className="relative flex gap-3.5">
                          <div className={`relative z-10 mt-1 w-4 h-4 rounded-full border-2 shrink-0 ${statusDotColor(entry.to_status)}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs text-slate-500">{fmtDate(entry.changed_at)}</span>
                              {agencyName && (
                                <Link
                                  href={`/referrals/${entry.case_id}`}
                                  className="text-xs text-slate-500 hover:text-slate-300 underline underline-offset-2 transition-colors"
                                >
                                  {agencyName}
                                </Link>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              {entry.from_status && (
                                <>
                                  <span className="text-xs text-slate-500">{fmtStatus(entry.from_status)}</span>
                                  <span className="text-slate-600 text-xs">→</span>
                                </>
                              )}
                              <span className="text-sm font-medium text-slate-200">{fmtStatus(entry.to_status)}</span>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </Section>
        )}

        {/* Household */}
        <Section
          title="Household"
          icon={Users}
          count={householdMembers.length + contacts.length}
          action={
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => { setShowAddContact(v => !v); setShowHouseholdLink(false); setAddContactErr(null) }}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-lg px-2.5 py-1 transition-colors"
              >
                <Plus className="w-3 h-3" /> Contact
              </button>
              <button
                onClick={() => { setShowHouseholdLink(v => !v); setShowAddContact(false); setHouseholdConfirm(null); setHouseholdErr(null) }}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-lg px-2.5 py-1 transition-colors"
              >
                <Plus className="w-3 h-3" /> Link
              </button>
            </div>
          }
        >
          {/* Link search panel */}
          {showHouseholdLink && (
            <div className="px-5 py-4 border-b border-slate-800 space-y-3">
              {householdConfirm ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-300">
                    Link <span className="text-white font-medium">{customer.first_name} {customer.last_name}</span> and <span className="text-white font-medium">{householdConfirm.first_name} {householdConfirm.last_name}</span> as household members?
                  </p>
                  {householdErr && <p className="text-xs text-red-400">{householdErr}</p>}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleLinkHousehold}
                      disabled={householdLinking}
                      className="text-xs bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white rounded-lg px-3 py-1.5 transition-colors"
                    >
                      {householdLinking ? 'Linking…' : 'Confirm'}
                    </button>
                    <button
                      onClick={() => setHouseholdConfirm(null)}
                      className="text-xs text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      Back
                    </button>
                  </div>
                </div>
              ) : (
                <CustomerSearch<{ id: string; first_name: string; last_name: string; phone: string | null }>
                  theme="dark"
                  autoFocus
                  exclude={customer.id}
                  placeholder="Search by name or phone…"
                  onSelect={r => setHouseholdConfirm(r)}
                />
              )}
            </div>
          )}

          {/* Add contact panel */}
          {showAddContact && (
            <div className="px-5 py-4 border-b border-slate-800 space-y-3">
              <p className="text-xs font-medium text-slate-400 uppercase tracking-wide">New contact</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">First name *</label>
                  <input value={addContactForm.first_name} onChange={e => setAddContactForm(f => ({ ...f, first_name: e.target.value }))} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Last name</label>
                  <input value={addContactForm.last_name} onChange={e => setAddContactForm(f => ({ ...f, last_name: e.target.value }))} className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Relationship</label>
                  <select value={addContactForm.relationship} onChange={e => setAddContactForm(f => ({ ...f, relationship: e.target.value }))} className={inputCls}>
                    <option value="">—</option>
                    {RELATIONSHIP_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Date of birth</label>
                  <input type="date" value={addContactForm.date_of_birth} onChange={e => setAddContactForm(f => ({ ...f, date_of_birth: e.target.value }))} className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Phone</label>
                  <input value={addContactForm.phone} onChange={e => setAddContactForm(f => ({ ...f, phone: e.target.value }))} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Email</label>
                  <input value={addContactForm.email} onChange={e => setAddContactForm(f => ({ ...f, email: e.target.value }))} className={inputCls} />
                </div>
              </div>
              {addContactErr && <p className="text-xs text-red-400">{addContactErr}</p>}
              <div className="flex items-center gap-2">
                <button onClick={handleAddContact} disabled={addContactSaving} className="text-xs bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white rounded-lg px-3 py-1.5 transition-colors">
                  {addContactSaving ? 'Saving…' : 'Save contact'}
                </button>
                <button onClick={() => { setShowAddContact(false); setAddContactErr(null); setAddContactForm(emptyContactForm) }} className="text-xs text-slate-400 hover:text-slate-200 transition-colors">Cancel</button>
              </div>
            </div>
          )}

          {/* Existing members (linked customers) */}
          {householdMembers.length > 0 && (
            <div className="divide-y divide-slate-800">
              {householdMembers.map(m => (
                <Link
                  key={m.id}
                  href={`/customers/${m.id}`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-slate-800/50 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full bg-slate-800 flex items-center justify-center shrink-0">
                      <User className="w-3.5 h-3.5 text-slate-500" />
                    </div>
                    <div>
                      <p className="text-sm text-slate-200 group-hover:text-white transition-colors">
                        {m.first_name} {m.last_name}
                      </p>
                      <div className="flex items-center gap-3 mt-0.5">
                        {m.phone && <span className="text-xs text-slate-500">{formatPhone(m.phone)}</span>}
                        {m.email && <span className="text-xs text-slate-500">{m.email}</span>}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors" />
                </Link>
              ))}
            </div>
          )}

          {/* Household contacts (non-customer people) */}
          {contacts.length > 0 && (
            <div className={householdMembers.length > 0 ? 'border-t border-slate-800 divide-y divide-slate-800' : 'divide-y divide-slate-800'}>
              {contacts.map(c => (
                <div key={c.id} className="px-5 py-3">
                  {editingContactId === c.id ? (
                    /* Edit form */
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">First name *</label>
                          <input value={editContactForm.first_name} onChange={e => setEditContactForm(f => ({ ...f, first_name: e.target.value }))} className={inputCls} />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Last name</label>
                          <input value={editContactForm.last_name} onChange={e => setEditContactForm(f => ({ ...f, last_name: e.target.value }))} className={inputCls} />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Relationship</label>
                          <select value={editContactForm.relationship} onChange={e => setEditContactForm(f => ({ ...f, relationship: e.target.value }))} className={inputCls}>
                            <option value="">—</option>
                            {RELATIONSHIP_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Date of birth</label>
                          <input type="date" value={editContactForm.date_of_birth} onChange={e => setEditContactForm(f => ({ ...f, date_of_birth: e.target.value }))} className={inputCls} />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Phone</label>
                          <input value={editContactForm.phone} onChange={e => setEditContactForm(f => ({ ...f, phone: e.target.value }))} className={inputCls} />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Email</label>
                          <input value={editContactForm.email} onChange={e => setEditContactForm(f => ({ ...f, email: e.target.value }))} className={inputCls} />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">Notes</label>
                        <textarea value={editContactForm.notes} onChange={e => setEditContactForm(f => ({ ...f, notes: e.target.value }))} rows={2} className={inputCls} />
                      </div>
                      {editContactErr && <p className="text-xs text-red-400">{editContactErr}</p>}
                      <div className="flex items-center gap-2">
                        <button onClick={handleSaveHouseholdContact} disabled={editContactSaving} className="text-xs bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white rounded-lg px-3 py-1.5 transition-colors">
                          {editContactSaving ? 'Saving…' : 'Save'}
                        </button>
                        <button onClick={() => { setEditingContactId(null); setEditContactErr(null) }} className="text-xs text-slate-400 hover:text-slate-200 transition-colors">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    /* Display row */
                    <div className="flex items-start justify-between group">
                      <div className="flex items-start gap-3">
                        <div className="w-7 h-7 rounded-full bg-slate-800/60 border border-slate-700/50 flex items-center justify-center shrink-0 mt-0.5">
                          <User className="w-3.5 h-3.5 text-slate-600" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm text-slate-200">{c.first_name}{c.last_name ? ` ${c.last_name}` : ''}</span>
                            {c.relationship && (
                              <span className="text-xs text-slate-500 bg-slate-800 border border-slate-700 px-1.5 py-0.5 rounded">{c.relationship}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                            {c.date_of_birth && <span className="text-xs text-slate-500">b. {fmtDate(c.date_of_birth)}</span>}
                            {c.phone         && <span className="text-xs text-slate-500">{formatPhone(c.phone)}</span>}
                            {c.email         && <span className="text-xs text-slate-500">{c.email}</span>}
                          </div>
                          {c.notes && <p className="text-xs text-slate-600 mt-0.5 italic">{c.notes}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-2">
                        <button
                          onClick={() => { setEditingContactId(c.id); setEditContactForm({ first_name: c.first_name, last_name: c.last_name ?? '', relationship: c.relationship ?? '', date_of_birth: c.date_of_birth ?? '', phone: c.phone ? formatPhone(c.phone) : '', email: c.email ?? '', notes: c.notes ?? '' }); setEditContactErr(null) }}
                          className="text-xs text-slate-400 hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
                        >Edit</button>
                        <span className="text-slate-700">·</span>
                        <button
                          onClick={() => handlePromoteContact(c.id, false)}
                          disabled={promotingContactId === c.id}
                          className="text-xs text-sky-500 hover:text-sky-300 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors disabled:opacity-50"
                        >{promotingContactId === c.id ? '…' : 'Make customer'}</button>
                        <button
                          onClick={() => handlePromoteContact(c.id, true)}
                          disabled={promotingContactId === c.id}
                          className="text-xs text-sky-500 hover:text-sky-300 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors disabled:opacity-50"
                        >{promotingContactId === c.id ? '…' : 'Open case'}</button>
                        <span className="text-slate-700">·</span>
                        {deleteConfirmId === c.id ? (
                          <>
                            <button onClick={() => handleDeleteContact(c.id)} disabled={deletingContactId === c.id} className="text-xs text-red-400 hover:text-red-300 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors disabled:opacity-50">
                              {deletingContactId === c.id ? '…' : 'Confirm'}
                            </button>
                            <button onClick={() => setDeleteConfirmId(null)} className="text-xs text-slate-400 hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors">Cancel</button>
                          </>
                        ) : (
                          <button onClick={() => setDeleteConfirmId(c.id)} className="text-xs text-slate-400 hover:text-red-400 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors">Delete</button>
                        )}
                      </div>
                      {promoteErr && promotingContactId === null && (
                        <p className="text-xs text-red-400 mt-1">{promoteErr}</p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Empty state */}
          {householdMembers.length === 0 && contacts.length === 0 && !showHouseholdLink && !showAddContact && (
            <p className="px-5 py-4 text-sm text-slate-600">No household members linked.</p>
          )}
        </Section>

        {/* Fact Finder */}
        <FactFinderSection
          customerId={customer.id}
          initialData={customer.fact_finder ?? null}
          initialVerifiedAt={customer.fact_finder_verified_at ?? null}
          existingAccounts={investmentAccounts.map(p => ({ carrier: p.carrier, product_type: p.product_type }))}
        />

        {/* Documents (Google Drive) */}
        {customer.drive_folder_url && (
          <Section
            title="Documents"
            icon={FileText}
            action={
              <div className="flex items-center gap-2">
                {docsExpanded && (
                  <button
                    onClick={() => loadDriveFiles()}
                    disabled={driveLoading}
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${driveLoading ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                )}
                <input
                  ref={uploadInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleUpload}
                />
                <button
                  onClick={() => uploadInputRef.current?.click()}
                  disabled={uploading}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors disabled:opacity-50"
                >
                  {uploading
                    ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    : <Plus className="w-3.5 h-3.5" />}
                  {uploading ? 'Uploading…' : 'Upload'}
                </button>
                <button
                  onClick={toggleDocs}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${docsExpanded ? 'rotate-180' : ''}`} />
                  {docsExpanded ? 'Hide' : 'Show files'}
                </button>
              </div>
            }
          >
            {docsExpanded && (
              <div className="px-5 pb-4">
                {driveLoading && (
                  <p className="text-sm text-slate-500 py-2">Loading files…</p>
                )}
                {driveErr && (
                  <p className="text-sm text-red-400 py-2">{driveErr}</p>
                )}
                {uploadErr && (
                  <p className="text-sm text-red-400 py-2">Upload failed: {uploadErr}</p>
                )}
                {!driveLoading && !driveErr && driveFiles !== null && driveFiles.length === 0 && (
                  <p className="text-sm text-slate-500 py-2">No files in this folder.</p>
                )}
                {!driveLoading && driveFiles && driveFiles.length > 0 && (
                  <div className="divide-y divide-slate-800">
                    {driveFiles.map(f => {
                      const icon = f.mimeType.includes('spreadsheet') ? FileSpreadsheet
                        : f.mimeType.includes('presentation') ? Presentation
                        : f.mimeType.includes('image') ? Image
                        : f.mimeType === 'application/pdf' ? FileText
                        : File
                      const IconCmp = icon
                      const modified = f.modifiedTime
                        ? new Date(f.modifiedTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                        : null
                      const size = f.size ? (parseInt(f.size) > 1_000_000
                        ? `${(parseInt(f.size) / 1_000_000).toFixed(1)} MB`
                        : `${Math.round(parseInt(f.size) / 1024)} KB`)
                        : null
                      const proxyUrl = `/api/customers/${customer.id}/drive-files/${f.id}`
                      return (
                        <div key={f.id} className="flex items-center gap-3 py-2.5">
                          <IconCmp className="w-4 h-4 text-slate-500 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <a
                              href={proxyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm text-blue-400 hover:text-blue-300 truncate block"
                            >
                              {f.name}
                            </a>
                            <span className="text-xs text-slate-500">
                              {[modified, size].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </Section>
        )}

        {/* Service Requests */}
        <Section
          title="Service Requests"
          icon={Wrench}
          count={serviceRequests.length}
          action={
            policies.length > 0 ? (
              <button
                onClick={() => { setShowNewSR(v => !v); setNewSRError(null) }}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> New SR
              </button>
            ) : null
          }
        >
          {showNewSR && (
            <div className="px-5 py-4 border-b border-slate-800 space-y-3 bg-slate-800/30">
              <p className="text-xs font-medium text-slate-300">New Service Request</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Policy</label>
                  <select value={newSRPolicyId} onChange={e => setNewSRPolicyId(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500">
                    <option value="">— select —</option>
                    {policies.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.policy_number} · {p.carrier}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Request Type</label>
                  <select value={newSRType} onChange={e => setNewSRType(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500">
                    <option value="">— select —</option>
                    {REQUEST_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Date Received</label>
                <input type="date" value={newSRDate} onChange={e => setNewSRDate(e.target.value)}
                  className="bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Notes (optional)</label>
                <textarea value={newSRNotes} onChange={e => setNewSRNotes(e.target.value)}
                  rows={2} placeholder="Brief description of the request…"
                  className="w-full bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500 resize-none placeholder-slate-600" />
              </div>
              {newSRError && <p className="text-xs text-red-400">{newSRError}</p>}
              <div className="flex items-center gap-2">
                <button onClick={handleNewSR} disabled={!newSRPolicyId || !newSRType || newSRSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-600 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                  {newSRSaving ? 'Creating…' : 'Create Service Request'}
                </button>
                <button onClick={() => setShowNewSR(false)}
                  className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
                  Cancel
                </button>
              </div>
            </div>
          )}
          {serviceRequests.length === 0 && !showNewSR ? (
            <div className="px-5 py-6 text-center text-slate-500 text-sm">No service requests</div>
          ) : serviceRequests.length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-xs border-b border-slate-800/60">
                  <th className="text-left px-5 py-2.5 font-medium">SR #</th>
                  <th className="text-left px-4 py-2.5 font-medium">Type</th>
                  <th className="text-left px-4 py-2.5 font-medium">Policy</th>
                  <th className="text-left px-4 py-2.5 font-medium">Status</th>
                  <th className="text-left px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {serviceRequests.map(sr => (
                  <tr key={sr.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-3 font-mono text-slate-300 text-xs">{sr.sr_number ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-300 text-sm capitalize">{sr.request_type.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3 text-slate-500 text-xs font-mono">{sr.policy_number ?? '—'}</td>
                    <td className="px-4 py-3"><SrStatusBadge status={sr.workflow_status} /></td>
                    <td className="px-4 py-3 text-slate-500 text-xs">{fmtDate(sr.date_received)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/service/${sr.id}`}
                        className="flex items-center justify-end text-slate-600 hover:text-slate-300 transition-colors">
                        <ChevronRight className="w-4 h-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </Section>

        {/* Policy Reviews */}
        <Section
          title="Policy Reviews"
          icon={ClipboardCheck}
          count={policyReviews.length}
          action={
            <div className="flex items-center gap-3">
              <Link
                href={`/servicing-agent-change?customer_id=${customer.id}`}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
              >
                <Send className="w-3.5 h-3.5" /> Servicing Agent Change
              </Link>
              <Link
                href={`/financial-review/new?customer_id=${customer.id}`}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> New Financial Review
              </Link>
              {policies.length > 0 && (
                <button
                  onClick={() => { setShowNewReview(v => !v); setNewReviewError(null) }}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Schedule Review
                </button>
              )}
            </div>
          }
        >
          {showNewReview && (
            <div className="px-5 py-4 border-b border-slate-800 space-y-3 bg-slate-800/30">
              <p className="text-xs font-medium text-slate-300">Schedule Policy Review</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Policy</label>
                  <select value={newReviewPolicyId} onChange={e => setNewReviewPolicyId(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500">
                    <option value="">— select —</option>
                    {policies.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.policy_number} · {p.carrier}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Assign to</label>
                  <select value={newReviewAssignedTo} onChange={e => setNewReviewAssignedTo(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500">
                    <option value="">— unassigned —</option>
                    {producers.map(p => (
                      <option key={p.id} value={`${p.first_name} ${p.last_name}`}>
                        {p.first_name} {p.last_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {newReviewError && <p className="text-xs text-red-400">{newReviewError}</p>}
              <div className="flex items-center gap-2">
                <button onClick={handleNewReview} disabled={!newReviewPolicyId || newReviewSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-600 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                  {newReviewSaving ? 'Scheduling…' : 'Schedule Review'}
                </button>
                <button onClick={() => setShowNewReview(false)}
                  className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
                  Cancel
                </button>
              </div>
            </div>
          )}
          {policyReviews.length === 0 && !showNewReview ? (
            <div className="px-5 py-6 text-center text-slate-500 text-sm">No policy reviews</div>
          ) : policyReviews.length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-xs border-b border-slate-800/60">
                  <th className="text-left px-5 py-2.5 font-medium">Review #</th>
                  <th className="text-left px-4 py-2.5 font-medium">Policy</th>
                  <th className="text-left px-4 py-2.5 font-medium">Status</th>
                  <th className="text-left px-4 py-2.5 font-medium">Assigned To</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {policyReviews.map(r => (
                  <tr key={r.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-3 font-mono text-slate-300 text-xs">{r.review_number ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-500 text-xs font-mono">
                      {r.service_policies?.policy_number ?? '—'}
                      {r.service_policies?.carrier && <span className="text-slate-600"> · {r.service_policies.carrier}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${
                        r.status === 'completed' ? 'bg-emerald-900/40 text-emerald-400' :
                        r.status === 'prep'      ? 'bg-blue-900/40 text-blue-400' :
                                                   'bg-slate-800 text-slate-400'
                      }`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400 text-xs">{r.assigned_to ?? <span className="text-slate-600">—</span>}</td>
                    <td className="px-4 py-3">
                      <Link href={`/reviews/${r.id}`}
                        className="flex items-center justify-end text-slate-600 hover:text-slate-300 transition-colors">
                        <ChevronRight className="w-4 h-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </Section>

        {/* No linked data fallback */}
        {policies.length === 0 && cases.length === 0 && serviceRequests.length === 0 && policyReviews.length === 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl px-5 py-10 text-center">
            <User className="w-8 h-8 text-slate-700 mx-auto mb-2" />
            <p className="text-slate-500 text-sm">No linked data yet — use the search above to link policies</p>
          </div>
        )}

        {/* Notes */}
        <Section
          title="Notes"
          icon={MessageSquare}
          count={notes.length}
          action={
            <button
              onClick={handleCopyToEAgent}
              disabled={notes.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {noteCopied ? <ClipboardCheck className="w-3.5 h-3.5" /> : <Clipboard className="w-3.5 h-3.5" />}
              {noteCopied ? 'Copied!' : 'Copy to eAgent'}
            </button>
          }
        >
          {/* Compose */}
          <div className="px-5 py-4 border-b border-slate-800/60 space-y-3">
            <div className="flex gap-2">
              {(['triage', 'producer', 'underwriting'] as const).map(s => (
                <button
                  key={s}
                  onClick={() => setNoteSection(s)}
                  className={`px-3 py-1 text-xs font-medium rounded-full border transition-colors capitalize ${
                    noteSection === s
                      ? s === 'triage'       ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                      : s === 'producer'     ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                      :                        'bg-amber-500/20 border-amber-500 text-amber-300'
                      : 'bg-transparent border-slate-700 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <textarea
              value={noteBody}
              onChange={e => setNoteBody(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handlePostNote() }}
              rows={3}
              placeholder="Add a note… (Cmd+Enter to post)"
              className="w-full bg-slate-800 border border-slate-700 text-slate-100 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 placeholder-slate-600 resize-none"
            />
            {noteErr && (
              <p className="text-xs text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> {noteErr}
              </p>
            )}
            <button
              onClick={handlePostNote}
              disabled={notePosting || !noteBody.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-40 transition-colors"
            >
              {notePosting ? '…' : <><Send className="w-3.5 h-3.5" /> Post note</>}
            </button>
          </div>

          {/* Feed */}
          {notes.length === 0 ? (
            <div className="px-5 py-6 text-center text-slate-600 text-sm">No notes yet</div>
          ) : (
            <div className="divide-y divide-slate-800/60">
              {notes.map(n => {
                const dt = new Date(n.created_at)
                const dateStr = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
                const sectionStyle =
                  n.section === 'triage'       ? { border: 'border-l-blue-500',    badge: 'bg-blue-500/10 text-blue-400 border-blue-500/30' }
                  : n.section === 'producer'   ? { border: 'border-l-emerald-500', badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' }
                  :                              { border: 'border-l-amber-500',   badge: 'bg-amber-500/10 text-amber-400 border-amber-500/30' }
                return (
                  <div key={n.id} className={`px-5 py-4 border-l-4 ${sectionStyle.border}`}>
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border capitalize ${sectionStyle.badge}`}>
                        {n.section}
                      </span>
                      <span className="text-xs font-medium text-slate-300">{n.author_name}</span>
                      <span suppressHydrationWarning className="text-xs text-slate-600">{dateStr} · {timeStr}</span>
                      {n.case_id && (
                        <a href={`/cases/${n.case_id}`} className="inline-flex items-center px-1.5 py-0.5 text-xs rounded bg-slate-800 text-slate-500 hover:text-slate-300 border border-slate-700 transition-colors">
                          via Case
                        </a>
                      )}
                      {n.service_request_id && (
                        <a href={`/service/${n.service_request_id}`} className="inline-flex items-center px-1.5 py-0.5 text-xs rounded bg-slate-800 text-slate-500 hover:text-slate-300 border border-slate-700 transition-colors">
                          via Service Request
                        </a>
                      )}
                      {n.policy_review_id && (
                        <a href={`/reviews/${n.policy_review_id}`} className="inline-flex items-center px-1.5 py-0.5 text-xs rounded bg-slate-800 text-slate-500 hover:text-slate-300 border border-slate-700 transition-colors">
                          via Review
                        </a>
                      )}
                    </div>
                    <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{n.body}</p>
                  </div>
                )
              })}
            </div>
          )}
        </Section>

      </div>
    </div>

    {/* ── Merge duplicate modal ─────────────────────────────────────────── */}
    {mergeModalOpen && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
        onClick={() => { if (!merging) { setMergeModalOpen(false); setMergeTarget(null); setMergeErr(null) } }}
      >
        <div
          className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg mx-4 p-6"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-white font-semibold text-base">Merge duplicate customer</h2>
              <p className="text-slate-400 text-xs mt-0.5">
                This record will be deleted. All cases, policies, and service requests move to the target.
              </p>
            </div>
            <button
              onClick={() => { setMergeModalOpen(false); setMergeTarget(null); setMergeErr(null) }}
              disabled={merging}
              className="text-slate-500 hover:text-slate-300 transition-colors disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Duplicate (this record) */}
          <div className="mb-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide font-medium mb-1.5">Duplicate (will be deleted)</p>
            <div className="bg-red-950/30 border border-red-900/40 rounded-xl px-4 py-3 text-sm text-red-300 font-medium">
              {customer.first_name} {customer.last_name}
              {customer.customer_number && (
                <span className="text-red-500 font-mono ml-2 text-xs">{customer.customer_number}</span>
              )}
            </div>
          </div>

          {/* Target (keep) */}
          <div className="mb-5">
            <p className="text-xs text-slate-500 uppercase tracking-wide font-medium mb-1.5">Merge into (will be kept)</p>
            {mergeTarget ? (
              <div className="flex items-center justify-between bg-teal-950/30 border border-teal-900/40 rounded-xl px-4 py-3">
                <span className="text-sm text-teal-300 font-medium">
                  {mergeTarget.first_name} {mergeTarget.last_name}
                </span>
                <button
                  onClick={() => setMergeTarget(null)}
                  disabled={merging}
                  className="text-slate-500 hover:text-slate-300 transition-colors disabled:opacity-50 ml-3"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <CustomerSearch
                placeholder="Search for the customer to keep…"
                exclude={customer.id}
                theme="dark"
                autoFocus
                onSelect={c => setMergeTarget({ id: c.id, first_name: c.first_name, last_name: c.last_name })}
              />
            )}
          </div>

          {mergeErr && (
            <p className="text-xs text-red-400 mb-4">{mergeErr}</p>
          )}

          <div className="flex justify-end gap-3">
            <button
              onClick={() => { setMergeModalOpen(false); setMergeTarget(null); setMergeErr(null) }}
              disabled={merging}
              className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={handleMerge}
              disabled={!mergeTarget || merging}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-amber-600 hover:bg-amber-500 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Merge className="w-3.5 h-3.5" />
              {merging ? 'Merging…' : 'Merge & delete duplicate'}
            </button>
          </div>
        </div>
      </div>
    )}

    </>
  )
}
