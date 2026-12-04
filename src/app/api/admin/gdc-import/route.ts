import { NextRequest, NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { createAdminClient } from '@/lib/supabase/admin'

export async function DELETE(req: NextRequest) {
  const year = req.nextUrl.searchParams.get('year') ?? String(new Date().getFullYear())
  if (!/^\d{4}$/.test(year)) {
    return NextResponse.json({ error: 'Invalid year' }, { status: 400 })
  }

  const supabase = createAdminClient()
  const { count, error } = await supabase
    .from('gdc_records')
    .delete({ count: 'exact' })
    .gte('process_date', `${year}-01-01`)
    .lte('process_date', `${year}-12-31`)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ deleted: count ?? 0, year })
}

export async function POST(req: NextRequest) {
  const formData = await req.formData()
  const file = formData.get('file') as File | null
  if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })

  const sheetName =
    workbook.SheetNames.find(n => n.toLowerCase().includes('nb policy')) ??
    workbook.SheetNames[0]
  const sheet = workbook.Sheets[sheetName]
  // Rows 1-6 are report metadata; row 7 is the header row (0-based index 6)
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { range: 6 })

  if (rows.length === 0) {
    return NextResponse.json({ error: `Sheet "${sheetName}" is empty or could not be parsed` }, { status: 400 })
  }

  // Extract the report's declared Start Date / End Date from header rows 0-5.
  // These are the authoritative bounds for deduplication — more reliable than
  // deriving min/max from the records themselves, which can shift between
  // partial exports of the same period and leave orphaned rows.
  let reportStartDate: string | null = null
  let reportEndDate:   string | null = null
  for (let r = 0; r < 6; r++) {
    const cell = sheet[XLSX.utils.encode_cell({ r, c: 0 })]
    const text = cell ? String(cell.v ?? '').trim() : ''
    const sm = text.match(/start\s*date[:\s]+(\d{1,2})\/(\d{1,2})\/(\d{4})/i)
    const em = text.match(/end\s*date[:\s]+(\d{1,2})\/(\d{1,2})\/(\d{4})/i)
    if (sm) reportStartDate = `${sm[3]}-${sm[1].padStart(2,'0')}-${sm[2].padStart(2,'0')}`
    if (em) reportEndDate   = `${em[3]}-${em[1].padStart(2,'0')}-${em[2].padStart(2,'0')}`
  }

  const supabase = createAdminClient()

  const { data: agencies } = await supabase
    .from('agencies')
    .select('id, slug, allstate_partner_number')
    .not('allstate_partner_number', 'is', null)

  // Map full partner number (A0C4775) → agency_id
  const partnerMap = new Map<string, string>()
  for (const a of agencies ?? []) {
    if (a.allstate_partner_number) partnerMap.set(a.allstate_partner_number, a.id)
  }

  // House Account rows have no real partner number — route them to the
  // Andy Makal solo agency (same as partner 0096A4)
  const houseAccountAgencyId =
    agencies?.find(a => a.slug === 'makal-andy-solo')?.id ?? null

  const { data: batch, error: batchError } = await supabase
    .from('import_batches')
    .insert({
      import_type: 'compensation',
      filename: file.name,
      row_count: rows.length,
    })
    .select('id')
    .single()

  if (batchError || !batch) {
    return NextResponse.json({ error: 'Failed to create import batch' }, { status: 500 })
  }

  const records = []
  const unrecognized = new Set<string>()
  // policy_number → premium_deposit for updating cases after matching
  const premiumByPolicy = new Map<string, number>()

  for (const row of rows) {
    const rawPartner = String(row['Primary Partner Number'] ?? '').trim()
    if (!rawPartner) continue

    // "House Account" rows have no real writing agent — Allstate represents them
    // as the literal text "House Account" or the code 0096CC in the partner field.
    // Both route to the Andy Makal solo agency.
    const isHouseAccount =
      rawPartner.toLowerCase() === 'house account' ||
      rawPartner === '0096CC'

    // Partner numbers stored without leading "A" (agencies.allstate_partner_number = "058161" etc.)
    const fullPartner = isHouseAccount ? 'A0C4775' : rawPartner
    const agencyId = isHouseAccount
      ? (houseAccountAgencyId ?? partnerMap.get('A0C4775') ?? null)
      : (partnerMap.get(fullPartner) ?? null)
    if (!agencyId) unrecognized.add(rawPartner)

    function parseDate(raw: unknown): string | null {
      if (raw instanceof Date) return raw.toISOString().split('T')[0]
      if (typeof raw === 'string' && raw.trim()) return raw.trim()
      return null
    }

    const credit = Number(row['Production Credit'] ?? 0)
    if (isNaN(credit)) continue

    const product = String(row['Product'] ?? '').trim() || null
    const productLower = (product ?? '').toLowerCase()
    const productCategory =
      productLower === 'mutual fund'   ? 'securities' :
      productLower.includes('annuity') ? 'annuity'    : 'life'

    const premiumRaw = Number(row['Premium Deposit($)'] ?? 0)
    const premiumDeposit = isNaN(premiumRaw) || premiumRaw <= 0 ? null : premiumRaw

    const policyNum = String(row['Policy Number'] ?? '').trim() || null
    if (policyNum && premiumDeposit) {
      premiumByPolicy.set(policyNum, premiumDeposit)
    }

    records.push({
      import_batch_id: batch.id,
      agency_id:               agencyId,
      policy_number:           policyNum,
      insured_name:            String(row['Insured Name']   ?? '').trim() || null,
      product,
      product_category:        productCategory,
      production_credit:       credit,
      policy_count:            Number(row['Policy Count']   ?? 0),
      app_date:                parseDate(row['App Date']),
      process_date:            parseDate(row['Issued Credit Release Date']),
      allstate_partner_number: fullPartner,
      raw_row:                 row,
    })
  }

  const matchedCount   = records.filter(r => r.agency_id !== null).length
  const unmatchedCount = records.filter(r => r.agency_id === null).length

  // Deduplicate: delete existing gdc_records for each affected agency within
  // the date range covered by this import so re-importing is idempotent.
  const agencyDateRanges = new Map<string, { min: string; max: string }>()
  for (const r of records) {
    if (!r.agency_id || !r.process_date) continue
    const cur = agencyDateRanges.get(r.agency_id)
    if (!cur) {
      agencyDateRanges.set(r.agency_id, { min: r.process_date, max: r.process_date })
    } else {
      if (r.process_date < cur.min) cur.min = r.process_date
      if (r.process_date > cur.max) cur.max = r.process_date
    }
  }
  for (const [agencyId, { min, max }] of agencyDateRanges) {
    // Use the report's declared range when available; fall back to record-derived min/max.
    // The declared range prevents orphaned rows when an earlier partial-year import
    // had a different min date than the current full-year re-import.
    const deleteMin = reportStartDate ?? min
    const deleteMax = reportEndDate   ?? max
    await supabase
      .from('gdc_records')
      .delete()
      .eq('agency_id', agencyId)
      .gte('process_date', deleteMin)
      .lte('process_date', deleteMax)
    // Also clear any null-date records for this agency (not caught by range delete)
    await supabase
      .from('gdc_records')
      .delete()
      .eq('agency_id', agencyId)
      .is('process_date', null)
  }

  // Deduplicate records within this batch before inserting — prevents concurrent
  // clicks from each racing past the delete step and inserting duplicate rows.
  const seenKeys = new Set<string>()
  const dedupedRecords = records.filter(r => {
    const key = `${r.agency_id}|${r.policy_number ?? ''}|${r.process_date ?? ''}|${r.policy_count}`
    if (seenKeys.has(key)) return false
    seenKeys.add(key)
    return true
  })

  const CHUNK = 200
  for (let i = 0; i < dedupedRecords.length; i += CHUNK) {
    const { error } = await supabase.from('gdc_records').insert(dedupedRecords.slice(i, i + CHUNK))
    if (error) {
      console.error('gdc_records insert error:', error)
      return NextResponse.json({ error: 'Failed to insert GDC records' }, { status: 500 })
    }
  }

  await supabase
    .from('import_batches')
    .update({ matched_count: matchedCount, unmatched_count: unmatchedCount })
    .eq('id', batch.id)

  // Auto-match life rows → placed cases by policy_number
  // Auto-match annuity rows → service_policies by policy_number → customer
  const { data: insertedRecords } = await supabase
    .from('gdc_records')
    .select('id, policy_number, product_category')
    .eq('import_batch_id', batch.id)
    .not('policy_number', 'is', null)

  let lifeMatched = 0
  let annuityMatched = 0

  if (insertedRecords && insertedRecords.length > 0) {
    const allPolicyNumbers = insertedRecords
      .filter(r => r.policy_number)
      .map(r => r.policy_number as string)

    // Match ALL categories to placed cases first by policy number
    const caseMatchedIds = new Set<string>()
    if (allPolicyNumbers.length > 0) {
      const { data: placedCases } = await supabase
        .from('cases')
        .select('id, policy_number')
        .in('policy_number', allPolicyNumbers)
        .not('placed_at', 'is', null)
        .eq('is_test', false)

      if (placedCases) {
        const caseByPolicy = new Map(placedCases.map(c => [c.policy_number, c.id]))
        for (const rec of insertedRecords) {
          const caseId = rec.policy_number ? caseByPolicy.get(rec.policy_number) : null
          if (caseId) {
            await supabase
              .from('gdc_records')
              .update({ linked_case_id: caseId })
              .eq('id', rec.id)

            // Backfill annual_premium from Premium Deposit column where not already set
            const premium = rec.policy_number ? premiumByPolicy.get(rec.policy_number) : null
            if (premium) {
              await supabase
                .from('cases')
                .update({ annual_premium: premium })
                .eq('id', caseId)
                .is('annual_premium', null)
            }

            caseMatchedIds.add(rec.id)
            if (rec.product_category === 'life') lifeMatched++
            else annuityMatched++
          }
        }
      }
    }

    // Annuity rows not case-matched → fall back to service_policies → customer
    const annuityUnmatched = insertedRecords.filter(
      r => r.product_category === 'annuity' && r.policy_number && !caseMatchedIds.has(r.id)
    )
    if (annuityUnmatched.length > 0) {
      const annuityPolicyNumbers = annuityUnmatched.map(r => r.policy_number as string)
      const { data: svcPolicies } = await supabase
        .from('service_policies')
        .select('policy_number, customer_id')
        .in('policy_number', annuityPolicyNumbers)

      if (svcPolicies) {
        const customerByPolicy = new Map(svcPolicies.map(p => [p.policy_number, p.customer_id]))
        for (const rec of annuityUnmatched) {
          const customerId = rec.policy_number ? customerByPolicy.get(rec.policy_number) : null
          if (customerId) {
            await supabase
              .from('gdc_records')
              .update({ linked_customer_id: customerId })
              .eq('id', rec.id)
            annuityMatched++
          }
        }
      }
    }
  }

  return NextResponse.json({
    batch_id:              batch.id,
    sheet_used:            sheetName,
    row_count:             rows.length,
    matched_count:         matchedCount,
    unmatched_count:       unmatchedCount,
    life_case_matched:     lifeMatched,
    annuity_matched:       annuityMatched,
    report_start_date:     reportStartDate,
    report_end_date:       reportEndDate,
    unrecognized_partners: Array.from(unrecognized).sort(),
    debug_map_keys:        Array.from(partnerMap.keys()).sort(),
  })
}
