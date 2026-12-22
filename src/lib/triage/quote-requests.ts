/**
 * Quote requests (server-only): customers who asked for a quote in Triage and
 * were handed to a producer. A request is a case at the `quote_requested` stage;
 * the case's producer_id is who prepares it and follow_up_date is the date they
 * reach out by. Counts only (no reads of touches or history), for My Work.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { agencyToday } from '@/lib/appointments/requests'

export const QUOTE_REQUEST_STAGE = 'quote_requested'

export interface QuoteRequestCounts {
  /** Requests handed to this producer. */
  mine: number
  /** Of those, how many are at or past their reach-out-by date. */
  overdue: number
  /** Requests handed to a teammate. */
  others: number
  /** The case the card opens: this producer's most overdue request, else a teammate's, else null. */
  firstCaseId: string | null
}

export async function countQuoteRequests(supabase: SupabaseClient, producerId: string): Promise<QuoteRequestCounts> {
  const { data, error } = await supabase
    .from('cases')
    .select('id, producer_id, follow_up_date, created_at')
    .eq('is_test', false)
    .eq('internal_status', QUOTE_REQUEST_STAGE)
  if (error) throw new Error(`Quote request count read failed: ${error.message}`)
  const rows = (data ?? []) as { id: string; producer_id: string | null; follow_up_date: string | null; created_at: string }[]
  const today = agencyToday()
  const mostOverdueFirst = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    (a.follow_up_date ?? '9999').localeCompare(b.follow_up_date ?? '9999') || a.created_at.localeCompare(b.created_at)
  const mine = rows.filter((r) => r.producer_id === producerId).sort(mostOverdueFirst)
  // The card opens this producer's most overdue request; with none of their own, the most
  // overdue one a teammate holds, so the link always lands on a request, never the full list.
  const first = mine[0] ?? [...rows].sort(mostOverdueFirst)[0] ?? null
  return {
    mine: mine.length,
    overdue: mine.filter((r) => r.follow_up_date != null && r.follow_up_date <= today).length,
    others: rows.length - mine.length,
    firstCaseId: first?.id ?? null,
  }
}