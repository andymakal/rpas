-- Restrict which customers columns the browser-facing database roles can read.
--
-- Why: anon and authenticated held SELECT on EVERY column of public.customers,
-- including health fields and customers.fact_finder (which stores Social
-- Security numbers). The customers_agency_select policy lets a logged-in agency
-- user read their own agency's customer rows, so an agency login querying the
-- database API directly could read those columns. Our own screens never did:
-- the agency portal reads through the service-role client and selects names only.
--
-- What: take table-level SELECT away from anon and authenticated, and grant back
-- column-level SELECT on only the columns that session-client code (the browser
-- client and the logged-in server client) actually reads today:
--   id, agency_id, is_test           (RLS policy, link-customers insert returning id)
--   first_name, last_name, phone     (dashboard, referrals list)
-- The service role (all internal screens, the portal, every API route) is not
-- affected. New columns added later are NOT readable by these roles unless granted.
--
-- Idempotent: REVOKE and GRANT can be re-run safely. Forward-only.

revoke select on table public.customers from anon;
revoke select on table public.customers from authenticated;

grant select (id, agency_id, is_test, first_name, last_name, phone)
  on table public.customers to authenticated;
