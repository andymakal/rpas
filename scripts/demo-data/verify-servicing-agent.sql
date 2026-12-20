-- Demo data for comparing the two versions of the Verify Servicing Agent screen.
-- DEVELOPMENT DATABASE ONLY (buoztddompdsuccfcixk). Never run against production.
--
-- Everything is findable by the project name 'DEMO: Verify Servicing Agent' and the
-- customer last name 'Demo-Sample'. (The verify screen only lists policies with
-- is_test = false, so the usual test flag cannot hide these.)
--
-- SEED   : creates the project, five customers, five unverified Everlake policies.
-- RESET  : puts the five policies back to unverified so both versions can be run again.
-- REMOVE : deletes everything SEED created.

-- ===== SEED =====
with proj as (
  insert into projects (name, status, project_type_id)
  select 'DEMO: Verify Servicing Agent', 'active', 'a1035000-0000-4000-8000-000000000001'
  where not exists (select 1 from projects where name = 'DEMO: Verify Servicing Agent')
  returning id
), people(first_name, policy_number, carrier) as (
  values
    ('Maria',   'DEMO-1000101', 'Allstate Life'),
    ('James',   'DEMO-1000102', 'Lincoln Benefit Life'),
    ('Priya',   'DEMO-1000103', 'Allstate Fixed Annuity'),
    ('Thomas',  'DEMO-1000104', 'Everlake Life'),
    ('Dolores', 'DEMO-1000105', 'Allstate Life')
), cust as (
  insert into customers (first_name, last_name)
  select first_name, 'Demo-Sample' from people
  where not exists (select 1 from customers where last_name = 'Demo-Sample')
  returning id, first_name
), pol as (
  insert into service_policies (client_name, policy_number, carrier, sa_status, customer_id, is_test)
  select c.first_name || ' Demo-Sample', p.policy_number, p.carrier, 'unknown', c.id, false
  from cust c join people p on p.first_name = c.first_name
  returning customer_id
)
insert into project_customers (project_id, customer_id)
select (select id from proj), customer_id from pol
where exists (select 1 from proj);

-- ===== RESET =====
-- update service_policies set sa_status = 'unknown' where policy_number like 'DEMO-%';

-- ===== CONTACT RESEARCH VARIETY (for the Find Missing Contact Information comparison) =====
-- update customers set phone='2155550101', city='Philadelphia', state='PA' where last_name='Demo-Sample' and first_name='Maria';
-- update customers set email='james.demo@example.com', city='Pittsburgh', state='PA' where last_name='Demo-Sample' and first_name='James';
-- update customers set city='Erie', state='PA' where last_name='Demo-Sample' and first_name='Priya';

-- ===== SEND INTRODUCTORY EMAILS SETUP (applied 2026-12-20) =====
-- The demo project runs the onboarding workflow, the demo policies are permanent (UL /
-- Fixed Annuity), every demo customer has an example.com email, and the Dulce (TEST)
-- login has the demo project's outreach work functions. The customers verified "not the
-- servicing agent" (Maria, Thomas, Dolores) then appear on Send Introductory Emails.
-- update customers set email = lower(first_name) || '.demo@example.com' where last_name='Demo-Sample';
-- update service_policies set product_type = case when carrier ilike '%annuity%' then 'Fixed Annuity' else 'UL' end where policy_number like 'DEMO-%';
-- insert into project_workflows (project_id, workflow_id, position) select p.id, w.id, 0 from projects p, workflows w where p.name='DEMO: Verify Servicing Agent' and w.key='servicing_agent_onboarding';
-- To reset an introductory email test: delete the demo customers' case_touches written by
-- the test, then their stewardship_outreach and customer_prereviews rows.
-- ===== REMOVE =====
-- delete from project_customers where project_id in (select id from projects where name = 'DEMO: Verify Servicing Agent');
-- delete from service_policies where policy_number like 'DEMO-%';
-- delete from customers where last_name = 'Demo-Sample';
-- delete from projects where name = 'DEMO: Verify Servicing Agent';
