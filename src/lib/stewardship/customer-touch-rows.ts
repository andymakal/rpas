/**
 * The DISPLAY contact log for one customer (server-only).
 *
 * `case_touches` holds two kinds of rows: customer-level touches (customer_id set,
 * case_id null: the stewardship / servicing workflows) and case touches (case_id
 * set, customer_id null: the referral pipeline, including quote follow-up). The
 * Customer History card is about the customer, so it shows BOTH: every touch on
 * the customer plus every touch on any of the customer's cases, newest first, once
 * each.
 *
 * Display only. Cadence and attempt counting (getAttemptHistory) deliberately
 * keep reading customer-level touches alone, so referral calls never count as
 * servicing-outreach attempts.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { HistoryTouchRow } from './customer-history'

export async function loadCustomerTouchRows(
  supabase: SupabaseClient,
  customerId: string,
): Promise<HistoryTouchRow[]> {
  const { data: caseRows, error: caseErr } = await supabase
    .from('cases')
    .select('id')
    .eq('customer_id', customerId)
  if (caseErr) throw new Error(`Customer cases read failed: ${caseErr.message}`)
  const caseIds = ((caseRows ?? []) as { id: string }[]).map((c) => c.id)

  const select = 'id, touch_type, notes, touched_at, touched_by'
  const [own, onCases] = await Promise.all([
    supabase.from('case_touches').select(select).eq('customer_id', customerId),
    caseIds.length > 0
      ? supabase.from('case_touches').select(select).in('case_id', caseIds)
      : Promise.resolve({ data: [] as HistoryTouchRow[], error: null }),
  ])
  if (own.error) throw new Error(`Customer touches read failed: ${own.error.message}`)
  if (onCases.error) throw new Error(`Case touches read failed: ${onCases.error.message}`)

  const byId = new Map<string, HistoryTouchRow>()
  for (const r of [...((own.data ?? []) as HistoryTouchRow[]), ...((onCases.data ?? []) as HistoryTouchRow[])]) {
    byId.set(r.id, r)
  }
  return Array.from(byId.values()).sort((a, b) => (a.touched_at < b.touched_at ? 1 : a.touched_at > b.touched_at ? -1 : 0))
}
