/**
 * Who is copied on an email to a customer (server-only read).
 *
 * The rule (see src/lib/email/prepared-email.ts): copy the customer's LSP and
 * the customer's agency, so the agency stays up to date with what we are doing
 * for their customer. Only addresses actually on file are used; nothing is
 * guessed, and a customer whose agency or LSP has no email simply gets no copy.
 *
 *   LSP     the agent recorded against the customer's policies
 *           (service_policies.agent_id) or their referral cases
 *           (cases.agent_id, or the LSP email captured at intake).
 *   Agency  the customer's agency (customers.agency_id): its contact email and,
 *           when recorded, its manager's email.
 *
 * Test records are left out. Returns customer id -> cleaned list of addresses.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanCopies } from './prepared-email'

const CHUNK = 200

async function chunked<T>(items: T[], fn: (chunk: T[]) => Promise<void>) {
  for (let i = 0; i < items.length; i += CHUNK) await fn(items.slice(i, i + CHUNK))
}

export async function loadEmailCopies(
  supabase: SupabaseClient,
  customerIds: readonly string[],
): Promise<Map<string, string[]>> {
  const ids = Array.from(new Set(customerIds))
  const out = new Map<string, string[]>()
  if (ids.length === 0) return out

  const customerEmail = new Map<string, string | null>()
  const agencyByCustomer = new Map<string, string>()
  const agentsByCustomer = new Map<string, Set<string>>()
  const lspEmailsByCustomer = new Map<string, string[]>()
  const addAgent = (cid: string, aid: string | null) => {
    if (!aid) return
    const s = agentsByCustomer.get(cid) ?? new Set<string>()
    s.add(aid)
    agentsByCustomer.set(cid, s)
  }

  await chunked(ids, async (chunk) => {
    const [cust, pol, cases] = await Promise.all([
      supabase.from('customers').select('id, email, agency_id').in('id', chunk),
      supabase.from('service_policies').select('customer_id, agent_id').in('customer_id', chunk).eq('is_test', false),
      supabase.from('cases').select('customer_id, agent_id, lsp_email').in('customer_id', chunk).eq('is_test', false),
    ])
    if (cust.error) throw new Error(`Email copies read failed: ${cust.error.message}`)
    if (pol.error) throw new Error(`Email copies read failed: ${pol.error.message}`)
    if (cases.error) throw new Error(`Email copies read failed: ${cases.error.message}`)
    for (const c of (cust.data ?? []) as { id: string; email: string | null; agency_id: string | null }[]) {
      customerEmail.set(c.id, c.email)
      if (c.agency_id) agencyByCustomer.set(c.id, c.agency_id)
    }
    for (const p of (pol.data ?? []) as { customer_id: string | null; agent_id: string | null }[]) {
      if (p.customer_id) addAgent(p.customer_id, p.agent_id)
    }
    for (const k of (cases.data ?? []) as { customer_id: string | null; agent_id: string | null; lsp_email: string | null }[]) {
      if (!k.customer_id) continue
      addAgent(k.customer_id, k.agent_id)
      if (k.lsp_email) lspEmailsByCustomer.set(k.customer_id, [...(lspEmailsByCustomer.get(k.customer_id) ?? []), k.lsp_email])
    }
  })

  const agentIds = Array.from(new Set(Array.from(agentsByCustomer.values()).flatMap((s) => Array.from(s))))
  const agentEmail = new Map<string, string | null>()
  await chunked(agentIds, async (chunk) => {
    const { data, error } = await supabase.from('agents').select('id, email').in('id', chunk)
    if (error) throw new Error(`Email copies read failed: ${error.message}`)
    for (const a of (data ?? []) as { id: string; email: string | null }[]) agentEmail.set(a.id, a.email)
  })

  const agencyIds = Array.from(new Set(agencyByCustomer.values()))
  const agencyEmails = new Map<string, (string | null)[]>()
  await chunked(agencyIds, async (chunk) => {
    const { data, error } = await supabase.from('agencies').select('id, contact_email, manager_email').in('id', chunk)
    if (error) throw new Error(`Email copies read failed: ${error.message}`)
    for (const a of (data ?? []) as { id: string; contact_email: string | null; manager_email: string | null }[]) {
      agencyEmails.set(a.id, [a.contact_email, a.manager_email])
    }
  })

  for (const id of ids) {
    const lsp = [
      ...Array.from(agentsByCustomer.get(id) ?? []).map((aid) => agentEmail.get(aid) ?? null),
      ...(lspEmailsByCustomer.get(id) ?? []),
    ]
    const agencyId = agencyByCustomer.get(id)
    const agency = agencyId ? agencyEmails.get(agencyId) ?? [] : []
    out.set(id, cleanCopies(customerEmail.get(id) ?? null, [...lsp, ...agency]))
  }
  return out
}
