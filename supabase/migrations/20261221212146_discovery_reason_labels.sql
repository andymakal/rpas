-- Shorter labels for three discovery reasons so each fits on one line in the
-- checklist. Labels are display text only; the codes (the data) do not change.
-- Idempotent and forward-only.

update public.discovery_reason_types set label = 'Inheritance'        where code = 'inheritance'        and label <> 'Inheritance';
update public.discovery_reason_types set label = 'Retirement income'  where code = 'retirement_income'  and label <> 'Retirement income';
update public.discovery_reason_types set label = 'Price check'        where code = 'wants_to_know_cost' and label <> 'Price check';
