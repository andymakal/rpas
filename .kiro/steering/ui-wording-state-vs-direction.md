# UI wording: state labels vs. directions

Words on a light-theme operator screen do one of two jobs. Keep them separate.

## 1. State labels (what is there): Priorities & Commitments, Available Work, queue and card headings, counts

A label names the THING, noun first, and the count sits beside it. It reads like
a line on a checklist: "here are the obligations that could be handled."

- Noun first: "Quotes to follow up on  28", "Appointments to schedule  1",
  "Promised callbacks due  0".
- Never a command in a state label. Not "Follow up on quotes", not "Schedule
  appointments".
- Zero is shown, not hidden or turned into a sentence. A finished item stays on
  the checklist with a 0 count: "Promised callbacks due  0", never "No promised
  callbacks due". The count chip is always present; a zero chip is muted.
- The label does not change with the count (no pluralizing "1 appointment" /
  "2 appointments" into the heading). Label stays fixed; the number changes.

## 2. Directions (what to do): the Assistant, "Recommended next", "Next up", action buttons

A direction is a verb phrase telling the operator what to do, as if answering
"What should I do?": "Follow up on quotes", "Schedule review appointments",
"Send introductory emails".

- Verb first.
- The same work may appear in both places: state label "Quotes to follow up on"
  in Priorities & Commitments, direction "Follow up on quotes" in the Assistant.

## Where this does not apply

- Whole-screen titles that name a workbench the operator opens ("Make the Calls
  That Are Due") are destinations, not counts. Leave them unless the screen is
  reached from a state label and the two read inconsistently.
## No filler sentences

A sentence on screen must add information the operator cannot already see. If it
only restates the heading or the zero ("Nothing is waiting in this view right
now" under "Nobody due"), or points at another column ("The Assistant's
recommendation is in the next column"), delete it. A summary card shows a 0
count, not a sentence. A finished-work panel keeps a body line only when it
carries a fact ("You followed up on 3 quotes").
- Dark-theme screens are out of scope (see workflow-visual-rules.md).
