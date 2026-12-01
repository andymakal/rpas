'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { logCase, type LeadSource } from '@/app/actions/log-case'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Link from 'next/link'
import { ArrowLeft, Loader2, Flame, AlertTriangle, CheckCircle, X, UserCheck } from 'lucide-react'
import { US_STATES, REFERRAL_TYPES } from '@/lib/constants/referral-options'

type Agency = { id: string; name: string; display_name: string | null }
type Agent  = { id: string; agency_id: string; first_name: string; last_name: string }

type CustomerMatch = {
  id:            string
  first_name:    string
  last_name:     string
  phone:         string | null
  date_of_birth: string | null
  city:          string | null
  state:         string | null
  case_count:    number
}

function maskDob(iso: string | null): string {
  if (!iso) return '—'
  const d = iso.includes('T') ? new Date(iso) : new Date(iso + 'T12:00:00')
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/xx/${d.getUTCFullYear()}`
}

function formatDobInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

function dobToIso(val: string): string {
  if (!val) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val
  const [m, d, y] = val.split('/')
  if (m && d && y?.length === 4) return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  return val
}

const supabase = createClient()

const LEAD_SOURCES: { value: LeadSource; label: string; description: string }[] = [
  { value: 'agency_referral', label: 'Agency Referral',   description: 'Submitted by an LSP at a partner P&C agency' },
  { value: 'allstate_web',    label: 'Allstate.com Lead', description: 'Assigned from Allstate.com inquiry' },
  { value: 'self_generated',  label: 'Self Generated',    description: 'Makal-sourced, no partner agency' },
]

function formatPhone(v: string): string {
  const digits = v.replace(/\D/g, '').slice(0, 10)
  if (digits.length < 4) return digits
  if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

const PREFERRED_CONTACT_OPTIONS = [
  { value: 'phone',  label: 'Phone call' },
  { value: 'text',   label: 'Text message' },
  { value: 'email',  label: 'Email' },
  { value: 'any',    label: 'Any' },
]

const BEST_TIME_OPTIONS = [
  { value: 'mornings',    label: 'Mornings' },
  { value: 'afternoons',  label: 'Afternoons' },
  { value: 'evenings',    label: 'Evenings' },
  { value: 'anytime',     label: 'Anytime' },
]

export default function NewReferralPage() {
  const router = useRouter()

  // Source
  const [leadSource,   setLeadSource]   = useState<LeadSource>('agency_referral')
  const [agencies,     setAgencies]     = useState<Agency[]>([])
  const [agents,       setAgents]       = useState<Agent[]>([])
  const [loadingAgencies, setLoadingAgencies] = useState(true)
  const [loadingAgents,   setLoadingAgents]   = useState(false)
  const [agencyId, setAgencyId] = useState('')
  const [agentId,  setAgentId]  = useState('')

  // LSP — select existing or enter manually
  const [lspMode,  setLspMode]  = useState<'dropdown' | 'manual'>('dropdown')
  const [lspFirst, setLspFirst] = useState('')
  const [lspLast,  setLspLast]  = useState('')
  const [lspEmail, setLspEmail] = useState('')

  // Contact
  const [firstName,     setFirstName]     = useState('')
  const [lastName,      setLastName]      = useState('')
  const [phone,         setPhone]         = useState('')
  const [email,         setEmail]         = useState('')
  const [dob,           setDob]           = useState('')
  const [street,        setStreet]        = useState('')
  const [city,          setCity]          = useState('')
  const [state,         setState]         = useState('')
  const [zip,           setZip]           = useState('')

  // Referral details
  const [referralType,     setReferralType]     = useState('')
  const [isHotLead,        setIsHotLead]        = useState(false)
  const [preferredContact, setPreferredContact] = useState('')
  const [bestContactTime,  setBestContactTime]  = useState('')

  // Qualifying flags
  const [lifeInsuranceOutsideWork, setLifeInsuranceOutsideWork] = useState(false)
  const [jobChange,                setJobChange]                = useState(false)
  const [review401k,               setReview401k]               = useState(false)
  const [retirementPrep,           setRetirementPrep]           = useState(false)

  // Other flags
  const [preferredLanguage, setPreferredLanguage] = useState('en')

  // Notes
  const [notes, setNotes] = useState('')

  // Customer dedup search
  const [customerMatches,   setCustomerMatches]   = useState<CustomerMatch[]>([])
  const [searchingCustomer, setSearchingCustomer] = useState(false)
  const [showMatchPanel,    setShowMatchPanel]    = useState(false)
  const [linkedCustomer,    setLinkedCustomer]    = useState<CustomerMatch | null>(null)

  const [submitting,            setSubmitting]            = useState(false)
  const [error,                 setError]                 = useState<string | null>(null)
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false)

  const needsAgency = leadSource === 'agency_referral'

  useEffect(() => {
    async function loadAgencies() {
      const { data } = await supabase
        .from('agencies')
        .select('id, name, display_name')
        .eq('is_active', true)
        .order('name')
      if (data) setAgencies(
        data.slice().sort((a, b) =>
          (a.display_name ?? a.name).localeCompare(b.display_name ?? b.name)
        )
      )
      setLoadingAgencies(false)
    }
    loadAgencies()
  }, [])

  useEffect(() => {
    if (!agencyId) {
      setAgents([]); setAgentId('')
      setLspMode('dropdown'); setLspFirst(''); setLspLast(''); setLspEmail('')
      return
    }
    setLoadingAgents(true)
    setAgentId('')
    async function loadAgents() {
      const { data } = await supabase
        .from('agents')
        .select('id, agency_id, first_name, last_name')
        .eq('agency_id', agencyId)
        .eq('is_active', true)
        .order('last_name')
      if (data) {
        setAgents(data)
        // Auto-switch to manual entry when agency has no LSPs on file
        if (data.length === 0) setLspMode('manual')
        else setLspMode('dropdown')
      }
      setLoadingAgents(false)
    }
    loadAgents()
  }, [agencyId])

  // Search for existing customers when first+last name are both filled
  useEffect(() => {
    if (linkedCustomer) return
    const name = `${firstName.trim()} ${lastName.trim()}`.trim()
    if (firstName.trim().length < 2 || lastName.trim().length < 2) {
      setCustomerMatches([]); setShowMatchPanel(false); return
    }
    const t = setTimeout(async () => {
      setSearchingCustomer(true)
      try {
        const res  = await fetch(`/api/customers/search?dedup=true&q=${encodeURIComponent(name)}`)
        const json = await res.json()
        const matches: CustomerMatch[] = json.data ?? []
        setCustomerMatches(matches)
        setShowMatchPanel(matches.length > 0)
      } catch { /* silent */ } finally {
        setSearchingCustomer(false)
      }
    }, 400)
    return () => clearTimeout(t)
  }, [firstName, lastName, linkedCustomer])

  function handleLinkCustomer(match: CustomerMatch) {
    setLinkedCustomer(match)
    setDuplicateAcknowledged(false)
    setShowMatchPanel(false)
    setCustomerMatches([])
    // Pre-fill phone so the form displays it (field is hidden when linked, no validation needed)
    if (match.phone) setPhone(formatPhone(match.phone))
  }

  function handleUnlinkCustomer() {
    setLinkedCustomer(null)
    setPhone('')
    setEmail('')
    setDob('')
    setStreet('')
    setCity('')
    setState('')
    setZip('')
  }

  function handleLeadSourceChange(source: LeadSource) {
    setLeadSource(source)
    if (source !== 'agency_referral') {
      setAgencyId('')
      setAgentId('')
      setAgents([])
      setLspMode('dropdown')
      setLspFirst(''); setLspLast(''); setLspEmail('')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    // Guard: existing customer with open cases requires explicit acknowledgment
    if (linkedCustomer && linkedCustomer.case_count > 0 && !duplicateAcknowledged) {
      setError('Please confirm you want to open a new case for this customer who already has an active case.')
      return
    }

    setSubmitting(true)
    setError(null)

    // Resolve agent — either a selected existing agent or a newly-created one
    let resolvedAgentId = agentId || undefined
    if (needsAgency && lspMode === 'manual' && lspFirst.trim() && lspLast.trim()) {
      const res = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          first_name: lspFirst.trim(),
          last_name:  lspLast.trim(),
          email:      lspEmail.trim() || null,
          agency_id:  agencyId,
        }),
      })
      if (!res.ok) {
        const j = await res.json()
        setError(j.error ?? 'Failed to save LSP — please try again')
        setSubmitting(false)
        return
      }
      const { data: newAgent } = await res.json()
      resolvedAgentId = newAgent.id
    }

    const result = await logCase({
      agency_id:     needsAgency ? agencyId : undefined,
      agent_id:      resolvedAgentId,
      lead_source:   leadSource,
      customer_id:   linkedCustomer?.id,
      first_name:    firstName.trim(),
      last_name:     lastName.trim(),
      phone:         phone.trim(),
      email:         email.trim() || undefined,
      dob:           dobToIso(dob) || undefined,
      street:        street.trim() || undefined,
      city:          city.trim() || undefined,
      state:         state || undefined,
      zip:           zip.trim() || undefined,
      preferred_language: preferredLanguage,
      referral_type: referralType,
      is_hot_lead:   isHotLead,
      preferred_contact:         preferredContact || undefined,
      best_contact_time:         bestContactTime  || undefined,
      life_insurance_outside_work: lifeInsuranceOutsideWork,
      job_change_last_5_years:     jobChange,
      review_401k:                 review401k,
      retirement_prep:             retirementPrep,
      notes:         notes.trim() || undefined,
    })

    if (!result.success) { setError(result.error); setSubmitting(false); return }

    if (referralType === 'existing_service') {
      // Route straight to Service Request creation with client info prefilled
      const p = new URLSearchParams()
      p.set('from_case_id', result.case_id)
      p.set('client_name', `${firstName.trim()} ${lastName.trim()}`)
      if (needsAgency && agencyId)  p.set('agency_id',  agencyId)
      if (resolvedAgentId)          p.set('agent_id',   resolvedAgentId)
      router.push(`/service/new?${p.toString()}`)
    } else {
      router.push(`/referrals/${result.case_id}`)
    }
  }

  const inputCls  = 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-500 h-9'
  const selectCls = 'w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-slate-500 disabled:opacity-40 disabled:cursor-not-allowed'

  return (
    <div className="p-8">
      <div className="max-w-2xl mx-auto">
        <div className="mb-6">
          <button onClick={() => router.back()} className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 mb-4">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-white text-2xl font-semibold">Log a Referral</h1>
          <p className="text-slate-400 text-sm mt-1">Record a new referral or self-generated lead</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">

          {/* Lead Source */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-white text-sm font-medium">Lead Source</h2>
            <div className="grid grid-cols-3 gap-2">
              {LEAD_SOURCES.map(s => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => handleLeadSourceChange(s.value)}
                  className={`flex flex-col gap-1 p-3 rounded-lg border-2 text-left transition-all ${
                    leadSource === s.value
                      ? 'border-blue-500 bg-blue-950/40'
                      : 'border-slate-700 hover:border-slate-600'
                  }`}
                >
                  <span className={`text-xs font-semibold ${leadSource === s.value ? 'text-blue-300' : 'text-slate-300'}`}>
                    {s.label}
                  </span>
                  <span className="text-xs text-slate-500 leading-snug">{s.description}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Referral Source — agency referrals only */}
          {needsAgency && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="text-white text-sm font-medium">Referral Source</h2>

              <div className="space-y-1.5">
                <Label className="text-slate-300 text-sm">Agency *</Label>
                {loadingAgencies ? (
                  <p className="text-slate-500 text-sm py-2">Loading agencies...</p>
                ) : (
                  <select required={needsAgency} value={agencyId} onChange={e => setAgencyId(e.target.value)} className={selectCls}>
                    <option value="">Select agency...</option>
                    {agencies.map(a => (
                      <option key={a.id} value={a.id}>{a.display_name ?? a.name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-slate-300 text-sm">LSP Name</Label>
                  {agencyId && !loadingAgents && (
                    lspMode === 'dropdown' ? (
                      <button type="button" onClick={() => { setLspMode('manual'); setAgentId('') }}
                        className="text-xs text-blue-400 hover:text-blue-300">
                        + Enter manually
                      </button>
                    ) : agents.length > 0 ? (
                      <button type="button" onClick={() => { setLspMode('dropdown'); setLspFirst(''); setLspLast(''); setLspEmail('') }}
                        className="text-xs text-blue-400 hover:text-blue-300">
                        Pick from list
                      </button>
                    ) : null
                  )}
                </div>

                {lspMode === 'dropdown' ? (
                  <select
                    value={agentId}
                    onChange={e => setAgentId(e.target.value)}
                    disabled={!agencyId || loadingAgents}
                    className={selectCls}
                  >
                    <option value="">
                      {!agencyId ? 'Select an agency first'
                        : loadingAgents ? 'Loading...'
                        : 'Select LSP... (optional)'}
                    </option>
                    {agents.map(a => (
                      <option key={a.id} value={a.id}>{a.first_name} {a.last_name}</option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        value={lspFirst}
                        onChange={e => setLspFirst(e.target.value)}
                        placeholder="First name"
                        className={inputCls}
                      />
                      <Input
                        value={lspLast}
                        onChange={e => setLspLast(e.target.value)}
                        placeholder="Last name"
                        className={inputCls}
                      />
                    </div>
                    <Input
                      type="email"
                      value={lspEmail}
                      onChange={e => setLspEmail(e.target.value)}
                      placeholder="LSP email (optional)"
                      className={inputCls}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Referral Type */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-white text-sm font-medium">Referral Type</h2>
            <select required value={referralType} onChange={e => setReferralType(e.target.value)} className={selectCls}>
              <option value="">Select type...</option>
              {REFERRAL_TYPES.map(t => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>

          {/* Contact Information */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-white text-sm font-medium">Contact Information</h2>

            {/* Name — always shown; triggers duplicate search */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-slate-300 text-sm">First Name *</Label>
                <Input
                  required
                  value={firstName}
                  onChange={e => { setFirstName(e.target.value); setLinkedCustomer(null) }}
                  placeholder="Jane"
                  className={inputCls}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-slate-300 text-sm">Last Name *</Label>
                <div className="relative">
                  <Input
                    required
                    value={lastName}
                    onChange={e => { setLastName(e.target.value); setLinkedCustomer(null) }}
                    placeholder="Smith"
                    className={inputCls}
                  />
                  {searchingCustomer && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs animate-pulse">searching…</span>
                  )}
                </div>
              </div>
            </div>

            {/* Possible match panel */}
            {showMatchPanel && !linkedCustomer && (
              <div className="bg-amber-950/30 border border-amber-800/60 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <p className="text-sm font-medium text-amber-300">Possible existing record{customerMatches.length > 1 ? 's' : ''} found</p>
                </div>
                <div className="space-y-2">
                  {customerMatches.map(m => (
                    <div key={m.id} className="flex items-center justify-between gap-3 bg-amber-950/40 rounded-lg px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{m.first_name} {m.last_name}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          DOB {maskDob(m.date_of_birth)}
                          {m.phone && <> · {formatPhone(m.phone)}</>}
                          {(m.city || m.state) && <> · {[m.city, m.state].filter(Boolean).join(', ')}</>}
                          {m.case_count > 0 && <> · {m.case_count} previous case{m.case_count !== 1 ? 's' : ''}</>}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLinkCustomer(m)}
                        className="shrink-0 text-xs bg-amber-700 hover:bg-amber-600 text-white px-3 py-1.5 rounded-md font-medium transition-colors"
                      >
                        Use this record
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowMatchPanel(false)}
                  className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
                >
                  None of these — this is a new person
                </button>
              </div>
            )}

            {/* Linked customer confirmation */}
            {linkedCustomer && (
              <div className="space-y-2">
                <div className="bg-green-950/30 border border-green-800/60 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <UserCheck className="w-4 h-4 text-green-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm text-green-300 font-medium">
                        Linking to {linkedCustomer.first_name} {linkedCustomer.last_name}&apos;s existing record
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        New case will be added to their history · to update contact info, edit their Customer Card after saving
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleUnlinkCustomer}
                    className="shrink-0 text-slate-400 hover:text-slate-200 transition-colors"
                    title="Unlink — create a new customer record instead"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Duplicate-case warning */}
                {linkedCustomer.case_count > 0 && (
                  <div className={`rounded-xl border px-4 py-3 space-y-2 ${
                    duplicateAcknowledged
                      ? 'bg-slate-800/40 border-slate-700'
                      : 'bg-amber-950/30 border-amber-800/60'
                  }`}>
                    <div className="flex items-start gap-2">
                      <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${duplicateAcknowledged ? 'text-slate-500' : 'text-amber-400'}`} />
                      <div className="space-y-1 flex-1">
                        <p className={`text-sm font-medium ${duplicateAcknowledged ? 'text-slate-400' : 'text-amber-300'}`}>
                          {linkedCustomer.first_name} already has {linkedCustomer.case_count} active case{linkedCustomer.case_count !== 1 ? 's' : ''} in RPAS
                        </p>
                        <p className="text-xs text-slate-400">
                          Check their Customer Card before logging a new case — this may be a duplicate.
                        </p>
                      </div>
                    </div>
                    {!duplicateAcknowledged ? (
                      <button
                        type="button"
                        onClick={() => setDuplicateAcknowledged(true)}
                        className="text-xs font-medium text-amber-400 hover:text-amber-300 border border-amber-800/60 hover:border-amber-700 rounded-lg px-3 py-1.5 transition-colors"
                      >
                        I checked — this is a new, separate case
                      </button>
                    ) : (
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <CheckCircle className="w-3 h-3" /> Confirmed as a new separate case
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Rest of contact info — hidden when linking to existing customer */}
            {!linkedCustomer && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-slate-300 text-sm">Date of Birth *</Label>
                    <Input required type="text" placeholder="MM/DD/YYYY" value={dob} onChange={e => setDob(formatDobInput(e.target.value))} className={inputCls} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-slate-300 text-sm">Phone *</Label>
                    <Input required type="tel" value={phone} onChange={e => setPhone(formatPhone(e.target.value))} placeholder="(570) 555-0100" className={inputCls} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-slate-300 text-sm">
                    Email <span className="text-slate-500 font-normal">— optional</span>
                  </Label>
                  <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="jane@email.com" className={inputCls} />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-slate-300 text-sm">Street Address *</Label>
                  <Input required value={street} onChange={e => setStreet(e.target.value)} placeholder="123 Main St" className={inputCls} />
                </div>

                <div className="grid grid-cols-6 gap-3">
                  <div className="col-span-3 space-y-1.5">
                    <Label className="text-slate-300 text-sm">City *</Label>
                    <Input required value={city} onChange={e => setCity(e.target.value)} placeholder="Scranton" className={inputCls} />
                  </div>
                  <div className="col-span-2 space-y-1.5">
                    <Label className="text-slate-300 text-sm">State *</Label>
                    <select required value={state} onChange={e => setState(e.target.value)} className={selectCls}>
                      <option value="">—</option>
                      {US_STATES.map(s => (
                        <option key={s.value} value={s.value}>{s.value}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-1 space-y-1.5">
                    <Label className="text-slate-300 text-sm">ZIP *</Label>
                    <Input required value={zip} onChange={e => setZip(e.target.value)} placeholder="18503" className={inputCls} />
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Contact Preference */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-white text-sm font-medium">Contact Preference</h2>

            <div className="space-y-2">
              <Label className="text-slate-300 text-sm">Preferred contact method</Label>
              <div className="flex gap-2 flex-wrap">
                {PREFERRED_CONTACT_OPTIONS.map(o => (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => setPreferredContact(preferredContact === o.value ? '' : o.value)}
                    className={`rounded-lg px-3 py-2 text-sm font-medium border transition-all ${
                      preferredContact === o.value
                        ? 'border-blue-500 bg-blue-950/40 text-blue-300'
                        : 'border-slate-700 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-slate-300 text-sm">Best time to reach them</Label>
              <div className="flex gap-2 flex-wrap">
                {BEST_TIME_OPTIONS.map(o => (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => setBestContactTime(bestContactTime === o.value ? '' : o.value)}
                    className={`rounded-lg px-3 py-2 text-sm font-medium border transition-all ${
                      bestContactTime === o.value
                        ? 'border-blue-500 bg-blue-950/40 text-blue-300'
                        : 'border-slate-700 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Qualifying Flags */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-white text-sm font-medium">Qualifying Flags</h2>
            <p className="text-xs text-slate-500">Check anything that applies — helps prioritize and route the conversation</p>
            <div className="space-y-2.5">
              {([
                { key: 'lifeInsuranceOutsideWork', label: 'Life insurance outside of work', checked: lifeInsuranceOutsideWork, set: setLifeInsuranceOutsideWork },
                { key: 'jobChange',                label: 'Job change in the last 5 years',  checked: jobChange,                set: setJobChange },
                { key: 'review401k',               label: '401(k) or retirement account review', checked: review401k,           set: setReview401k },
                { key: 'retirementPrep',           label: 'Retirement planning / prep',      checked: retirementPrep,           set: setRetirementPrep },
              ] as const).map(f => (
                <label key={f.key} className="flex items-center gap-3 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={f.checked}
                    onChange={e => f.set(e.target.checked)}
                    className="h-4 w-4 rounded accent-blue-500 cursor-pointer"
                  />
                  <span className="text-sm text-slate-300 group-hover:text-white transition-colors">{f.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Other Flags */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-white text-sm font-medium">Additional Flags</h2>
            <div className="space-y-2.5">

              {/* Hot lead */}
              <label className={`flex items-start gap-3 rounded-lg border-2 p-3 cursor-pointer transition-all ${
                isHotLead ? 'border-orange-700 bg-orange-950/30' : 'border-slate-700 hover:border-slate-600'
              }`}>
                <input
                  type="checkbox"
                  checked={isHotLead}
                  onChange={e => setIsHotLead(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-orange-500 cursor-pointer"
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Flame className={`w-3.5 h-3.5 ${isHotLead ? 'text-orange-400' : 'text-slate-500'}`} />
                    <p className={`text-sm font-medium ${isHotLead ? 'text-orange-300' : 'text-slate-200'}`}>Hot Lead</p>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">Client expressed strong interest — high urgency, prioritize first contact</p>
                </div>
              </label>

              {/* Preferred language */}
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-1">Preferred Language</label>
                <select
                  value={preferredLanguage}
                  onChange={e => setPreferredLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="en">English</option>
                  <option value="es">Spanish</option>
                  <option value="zh">Chinese</option>
                  <option value="ru">Russian</option>
                  <option value="vi">Vietnamese</option>
                  <option value="other">Other</option>
                </select>
              </div>

            </div>
          </div>

          {/* Notes */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-white text-sm font-medium">
              Notes <span className="text-slate-500 font-normal">— optional</span>
            </h2>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Context, urgency, anything useful for the first call..."
              rows={3}
              className="w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 resize-none"
            />
          </div>

          {error && (
            <div className="bg-red-950 border border-red-800 text-red-300 text-sm p-3 rounded-md">{error}</div>
          )}

          <div className="flex items-center justify-between pt-1">
            <button onClick={() => router.back()} className="text-sm text-slate-400 hover:text-slate-200 transition-colors">
              Cancel
            </button>
            <Button type="submit" disabled={submitting} className="text-white px-6 font-medium" style={{ backgroundColor: '#1F3864' }}>
              {submitting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving...</> : 'Log Referral'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
