---
inclusion: auto
name: Right Path workflow visual rules
description: Visual-prominence and reusable-component rules for Right Path's LIGHT-theme operator-facing workflow UI (queues, task views, assistant, and other light-theme workflow screens). Scopes the light design system; does not govern Andy's existing dark screens.
---

# Right Path workflow visual rules

These rules govern the LIGHT-theme operator-facing workflow UI: the queue
boards, queue lists, task screens, and the Assistant. They are a design standard
about clarity, prominence, and reuse, not about workflow logic. Tailwind and
shadcn are the implementation tools underneath this standard, not a replacement
for it. They describe the light theme only (see "Two themes, one application"
below); they do not govern Andy's existing dark screens.

## Two themes, one application: this standard is the LIGHT theme

Right Path currently has two intentionally separate visual themes inside one
shared application:

- The LIGHT theme — the design system defined by the design
  tokens in `src/app/globals.css` (`--brand`, the `--text-*`/ink tiers, the
  `--surface-*`, `--status-*`, and `--tag-*` families, `--font-workflow`) and
  the shared components in `src/components/workflow/`.
- The DARK theme — Andy's existing dark screens and chrome (dashboard, login,
  the navy sidebar, and other dark surfaces), built with their own styling.

Keeping them separate is deliberate and temporary while the two designs are
evaluated. Right Path may eventually offer user-selectable Light, Dark, and
System themes, but theme switching is NOT implemented yet, so do not build it.

This file's rules — and the design tokens and shared components — are the
standard for LIGHT-theme screens only. They are not an application-wide theme.
Do not apply them to Andy's dark screens, and do not treat the dark screens as
drifting from this standard; they are a separate theme, not a violation of it.

### Working within the light theme

For new or changed LIGHT-theme screens:

- Build on the shared components (`WorkflowSurface`, `WorkflowPage`, `TaskShell`,
  `QueueSection`, `OperationalTag`, and the rest below) and the standard layouts
  they provide. A new light-theme page should inherit the look by using them,
  not by re-deriving it.
- Use the design tokens for color, typography, surface, and spacing rather than
  hardcoding raw Tailwind palette values. The tokens carry the meaning
  (`bg-brand`, `text-ink`/`text-ink-secondary`/`text-ink-supporting`/
  `text-ink-muted`, `bg-workflow-surface`, `bg-surface-card`,
  `border-surface-border`, the `status-*` and `tag-*` tones, `font-workflow`).
  Reach for a literal shade like `bg-teal-600` or `text-slate-700` only when no
  token expresses what you mean.
- Dividers that separate STEPS or SECTIONS must be visible, and there is ONE
  divider used by DROPPING IN A COMPONENT, never by hand-writing border classes:
  the `Divider` / `DividerStack` Lego from `@/components/workflow`. `<Divider />`
  is a single rule between two blocks; `<DividerStack>` wraps a set of siblings
  to place the same rule between each. The standard it encodes (2px weight + the
  deliberately visible `surface-border-section` token, currently slate-500) lives
  in that one component, so changing the look once there — or the token —
  propagates everywhere and no screen can drift. Use it for any boundary between
  one unit of work and the next (contact-card field sections, the Outreach Call
  Panel's step boundaries, and the like), and use it IDENTICALLY in display and
  edit states of the same component so a card never looks different collapsed vs
  expanded. The bold 2px line is the deliberate "these are stacked Legos" signal.
  Do NOT hand-write `border-t-2 border-surface-border-section` /
  `divide-y-2 divide-surface-border-section` on a page — that copy-paste recipe
  is exactly what drifts; render the Lego instead. Never use the pale
  `surface-divider` (slate-100) or the thinner `surface-border-strong` for a
  section boundary. The pale `surface-border` (slate-200) hairline is for fine
  internal rules inside dense content (e.g. table row lines) only.
  Existing hand-written dividers on the light pages are migrated to the Lego as
  each screen is touched (and in a dedicated consistency sweep), not left as a
  mix.
- Make changes to shared LIGHT-theme visual elements at the token or
  shared-component level so they propagate across light-theme screens. Do not
  fork the look with page-specific styling or local overrides that drift from
  the shared layer.
- Page-specific styling is allowed only for a genuinely unique requirement that
  no shared token or component covers. Keep it local to that one screen and
  prefer the tokens even there; a recurring need is a signal to lift it into the
  shared layer, not to copy it.
- Extend an existing shared component (a new `OperationalTag` tone, a new prop)
  rather than creating a near-duplicate. Do not duplicate the application or its
  business components to achieve a visual change.

### Do not let the themes bleed into each other

The light tokens carry fixed light values and intentionally have NO `.dark`
overrides. A change to light-theme typography, colors, spacing, or component
appearance must not alter the dark screens, and vice versa. Concretely: do not
give the light tokens `.dark` variants, do not point Andy's dark screens at the
light tokens or shared light components, and keep the two themes' styling
separate until (and unless) real theme switching is designed.

The living reference for the LIGHT design system is the shared component layer
itself (`src/components/workflow/`) and the design tokens in
`src/app/globals.css`. There is no separate catalog to keep in step: the tokens
define the color, type, surface, and spacing vocabulary, and the shared
components demonstrate how it is applied. When you add or change a shared
component or token, that code IS the reference, so keep it consistent with this
standard rather than maintaining a duplicate showcase.

## Clarity: every task screen answers three questions

Every task screen must make three things immediately obvious, without the worker
having to inspect the whole screen:

1. What am I doing? (a clear action heading)
2. Why am I doing it? (the reason, shown prominently)
3. What happens next? (the resulting next state)

Lead with the action. One task screen, one obvious primary action.

Task layout is action-first from the LEFT: a full-width customer header on top,
then the current action in the left column and the supporting customer context
(identity, routine contact, required signers, holdings) in the right column.
The worker should never scan across the page to find the next action. This is
the shape of the shared `TaskShell` (`action` left, `context` right).

## Primary emphasis is Right Path teal, never black

Primary actions and queue emphasis use the Right Path muted teal, not the
near-black shadcn default. The shared `PrimaryAction` already applies the teal
treatment, and queue counts use a substantial teal count treatment. Do not
restyle these per screen, and do not reach for the near-black `bg-primary`
default for workflow emphasis.

## Operational information must look important

Operational information must be visually prominent when it changes what the
worker should do. This includes:

- work reasons (why an item is in a queue right now)
- required actions
- exceptions and corrections
- contact failures and follow-up reasons
- contact status that changes the worker's action
- anything the worker needs to understand or perform the task

Render these with strong contrast: dark high-contrast text or a solid tinted
fill, bold weight, and enough size that the value reads at a glance. Never bury
this behind pale gray or a thin low-contrast outline.

## Reserve muted gray for incidental content

Use muted/low-contrast gray ONLY for:

- truly incidental information
- disabled states
- unavailable controls
- technical detail the worker does not need to act on

Never mute work reasons, required actions, exceptions, contact failures,
follow-up reasons, or any other information that changes what the worker should
do. When in doubt, make it readable.

## Operational information defaults to high contrast

Right Path defaults to dark, readable text. A worker should never have to squint
to understand the task.

Operational information defaults to high contrast. Low-contrast gray is reserved
for disabled, unavailable, or genuinely incidental information.

If removing or overlooking a piece of information could cause the worker to
perform the task incorrectly, that information must not be muted.

Apply this contrast hierarchy (Tailwind slate underneath, but the hierarchy is
the standard, not the token):

- Primary task text: very dark, slate-900 equivalent. Task headings, directives,
  and the values the worker acts on (policy numbers, product names, amounts).
- Secondary operational text: clearly readable dark slate, roughly slate-700.
  Supporting operational detail such as relationships, prepared-message preview
  copy, and routine-contact lines.
- Supporting operational text: still clearly readable, roughly slate-600. Field
  labels, section labels, supporting phrases, and "what happens next" notes.
- Pale gray (slate-400 and lighter): only for disabled controls, unavailable or
  empty information ("Not on file"), or truly incidental metadata.

Use dark shades to create hierarchy, not low contrast. Keep hierarchy by varying
weight and darkness among readable tiers; do not fade task-relevant information
toward the background to make it feel secondary. Do not render every item at
identical weight either.

The approved dark-text hierarchy is carried by the shared workflow components
themselves. Treat the shared component layer as the visual reference for future
workflow components, and apply the correction
through the shared workflow component layer (`src/components/workflow/`, and the
1035 shared parts) rather than restyling individual screens.

## Do not add redundant labels

When the meaning is already obvious, do not add an explanatory prefix or label.
Show the value itself ("No email", "Email bounced", "Callback due"), not
"WHY CALL: No email". The value is the signal.

## Status cues carry a compact key

Green / amber / red field-status cues are not self-explanatory on their own, so
the customer/task header carries a compact inline key: green = customer
verified, amber = Allstate record / known but not customer-confirmed, red =
missing or unusable. Keep it concise and inline (the shared `VerificationKey`),
never a large legend panel.

## Routine contact and required signer are distinct

Routine contact (who we communicate with) and required signer (who must sign)
are separate concepts. Use explicit language: "Routine contact: Jo Sample
(spouse)" and "Required signer: Sam Sample". Never use vague wording like
"Handled by Jo Sample", and never borrow one person's email or phone and
present it as another person's. When a required signer has no usable contact
method, show that gap plainly rather than hiding or inventing a resolution; the
worker needs to see what is missing and what must happen next.

## Scale and density

- Favor generous typography, spacing, and click targets over information density.
- Scrolling is acceptable. Do not shrink the UI merely to fit more above the fold.
- Workflow screens are task surfaces, not comprehensive customer records. Show
  only what the current task needs, with a small escape hatch to the full record.

## Visual language

- Light neutral background, dark slate text by default. Operational text defaults
  to high contrast (see "Operational information defaults to high contrast").
- Muted teal primary accent.
- Accessible status colors, and never color alone: pair tone with an icon or text.
- Modern sans-serif typography (no serif in workflow UI).
- Desktop-first working width, roughly 1280-1400px. Task screens use an
  action-left / context-right two-column layout (the action in the left column,
  supporting context on the right) that stacks on narrow screens.

## Color vocabulary: typography for importance, color for purpose

Use size and weight to say how important information is. Use color to say what
it is FOR. A screen is calm by default: slate and teal only, with amber or red
only when something needs attention or correction. Employees should learn this
once and recognize it on every light-theme screen.

| Treatment | Token | Meaning |
|---|---|---|
| Deep teal | `text-ink-heading` | Right Path is directing my attention: the page title and the QUESTIONS the worker is asked |
| Bright teal | `bg-brand`, `border-brand-ring`, `text-brand-subtle-foreground` | I can act here: primary actions, selected answers, the first-step Copy button |
| Dark slate | `text-ink`, `text-ink-secondary` | Information I need: customer name, policy number, values the worker acts on |
| Lighter slate | `text-ink-supporting` | Supporting information |
| Pale teal region | `bg-brand-subtle` | An area requiring a decision: groups a question with its answers and commit action |
| Soft green | `status-confirmed-*` | A successful action or confirmation (for example the "Copied" strip) |
| Purple | mentoring tokens | Mentoring only |
| Amber / red | `status-*` | Something requires attention or correction. Never decoration |

Rules that follow:

- Deep teal is the app's voice and is never a button. Bright teal is only for
  what can be clicked or is selected. Do not make names, policy numbers, or
  other facts teal, and do not use bright teal for static text.
- A question the worker answers is deep teal, semibold, sentence case, larger
  than body text (`BinaryChoice` with `questionStyle="prompt"`). Information
  stays dark slate so a question reads as different from a fact.
- Group the question, its answers, and the commit action on one pale teal region
  (the `DecisionArea` Lego, `bg-brand-subtle`, rounded, padded) with NO added border.
  The question itself is the `QuestionPrompt` Lego. Do not nest heavy
  borders to show grouping; the tint is the grouping.
- Answers stay neutral until one is selected; the selected answer and the enabled
  commit button turn bright teal. A disabled commit button is the pale teal
  treatment, never gray.
- A copy button is just a copy button. Use the one `CopyField` Lego everywhere a
  value can be copied (layout `field` for a prominent value, `inline` for compact
  lists): teal-outlined Copy button, then a soft green "Copied" chip. Do not
  write another copy control or call `navigator.clipboard` in a light-theme
  screen.
- Confirmation is soft green and appears without moving the controls below it
  (the `CopyField` chip hangs over the gap under the field).
- Never use blue as a workflow accent (it belongs to the dark theme). Never use
  purple outside mentoring. Never add a second bright accent.
- Selection and state are never color alone: pair with an icon or text, and keep
  text and control contrast at accessible levels.

Reference implementation: `VerifyServicingAgentCard` (Verify Servicing Agent).

## Reuse the shared workflow component layer

Where a visual treatment recurs across screens, use the shared workflow
components rather than restyling per screen. The durable layer lives in
`src/components/workflow/` (exported from its `index.ts`):

- `WorkflowSurface` — the outer page surface (workflow background, font, and
  base text), so a page inherits the look without re-declaring it.
- `WorkflowPage` / `WorkflowHeader` — centered page body shell and prominent
  page heading. `WorkflowPage` renders on `WorkflowSurface`.
- `QueueSection` — grouped queue section with a label.
- `QueueRow` — a compact queue-board row (icon, label, count).
- `CustomerQueueCard` — one-line customer card in an opened queue list.
- `QueueListHeader` / `QueueEmptyState` — opened-queue heading and empty state.
- `OperationalTag` — prominent reason/status/exception tag (tones: reason,
  exception, blocked, info).
- `ContextHeader` — customer/task identity + field-status header, with a
  built-in compact `VerificationKey`.
- `FieldStatusDot` — field-level verification/status treatment (icon + text).
- `TaskShell` — desktop task layout with action left and context right (a third
  column, customer history, is added on the right when supplied, giving
  work · context · history).
- `ActionPanel` / `ContextLabel` — the action-first panel with a large action
  heading, and the small uppercase column label.
- `PrimaryAction` — the single unmistakable primary action button.
- `WorkflowButton` — a secondary workflow action / selectable control that still
  carries the brand treatment (not the near-black shadcn default).
- `NextNote` — the "what happens next" line.
- `ExternalActionConfirm` — launch an external action, then confirm completion
  (launching is never completion).
- `SlimTaskHeader` / `AssistantPanel` — the minimal task-screen top row and the
  Assistant briefing shell.

Extend an existing component (for example, add an `OperationalTag` tone) rather
than re-implementing its look on a new screen. Do not replace Tailwind or
shadcn; build these components on top of them. Keep this list in step with the
actual exports as the shared layer evolves.
