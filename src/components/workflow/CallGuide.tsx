'use client'

/**
 * CallGuide: the reusable "you reached them, now what do I say?" Lego for any
 * call where the customer picks up. Three tabs sit in a row:
 *
 *   Talking points    short headed bullet lists, plus the call's one objective
 *   Full script       the conversation in sections, with "let them answer"
 *                     pauses so the caller does not read a monologue
 *   Common responses  the things customers say, each opening on its own to show
 *                     a suggested answer
 *
 * Clicking a tab opens its text below; clicking it again closes it. Only one is
 * open at a time.
 *
 * The Lego owns only presentation and the open/close behavior. The WORDS come
 * from the host as a CallGuideContent (one per kind of call, for example the
 * review-scheduling guide in src/lib/call-guides/), already filled in with the
 * customer's and caller's names, so the same Lego serves every call screen with
 * that screen's own content. A host may leave out any part; a tab with no
 * content is not shown.
 */

import { useState } from 'react'
import { ChevronDown, FileText, MessageCircle, MessageCircleQuestion, Target } from 'lucide-react'
import { cn } from '@/lib/utils'

/** A headed group of talking points. */
export interface CallGuidePointGroup {
  heading: string
  points: string[]
}

/** One line of the script: something to say, or a pause for the customer. */
export type CallGuideLine = { say: string } | { pause: string }

/** A conversational section of the full script. */
export interface CallGuideScriptSection {
  heading: string
  lines: CallGuideLine[]
}

/** Something a customer commonly says, and a suggested answer. */
export interface CallGuideResponse {
  question: string
  answer: string
}

export interface CallGuideContent {
  talkingPoints?: CallGuidePointGroup[]
  /** The one thing this call is for, shown under the talking points. */
  objective?: string
  script?: CallGuideScriptSection[]
  responses?: CallGuideResponse[]
}

type Tab = 'points' | 'script' | 'responses'

/** Each tab has its own color, carried into its panel, so the three read apart at
 * a glance: teal talking points, blue script, amber common responses. Design
 * tokens only. */
const TONE: Record<Tab, { chip: string; icon: string; underline: string; heading: string }> = {
  points: { chip: 'bg-brand-subtle', icon: 'text-brand-icon', underline: 'border-brand', heading: 'text-brand-subtle-foreground' },
  script: { chip: 'bg-tag-info-fill', icon: 'text-tag-info-icon', underline: 'border-tag-info-icon', heading: 'text-tag-info-text' },
  responses: { chip: 'bg-status-known-fill', icon: 'text-status-known-foreground', underline: 'border-status-known', heading: 'text-status-known-strong' },
}

export function CallGuide({ content, className }: { content: CallGuideContent; className?: string }) {
  const [open, setOpen] = useState<Tab | null>(null)
  const tabs: { key: Tab; label: string; icon: typeof FileText; show: boolean }[] = [
    { key: 'points', label: 'Talking points', icon: MessageCircle, show: !!content.talkingPoints?.length },
    { key: 'script', label: 'Full script', icon: FileText, show: !!content.script?.length },
    { key: 'responses', label: 'Common responses', icon: MessageCircleQuestion, show: !!content.responses?.length },
  ]
  const shown = tabs.filter((t) => t.show)
  if (shown.length === 0) return null

  return (
    <div className={cn('font-workflow', className)}>
      <div
        role="tablist"
        aria-label="Call guide"
        className="grid border-b border-surface-border-strong"
        style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
      >
        {shown.map((t) => {
          const selected = open === t.key
          const Icon = t.icon
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setOpen(selected ? null : t.key)}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-2 py-2.5 text-left text-base font-semibold transition-colors',
                selected
                  ? cn(TONE[t.key].underline, 'text-ink')
                  : 'border-transparent text-ink-secondary hover:border-surface-border-strong hover:text-ink',
              )}
            >
              <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', TONE[t.key].chip)}>
                <Icon className={cn('size-[18px]', TONE[t.key].icon)} aria-hidden />
              </span>
              {t.label}
            </button>
          )
        })}
      </div>

      {open === 'points' && content.talkingPoints && (
        <div role="tabpanel" className="space-y-4 pt-4">
          {content.talkingPoints.map((g) => (
            <section key={g.heading}>
              <h4 className={cn('text-base font-semibold', TONE.points.heading)}>{g.heading}</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-base text-ink-secondary">
                {g.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </section>
          ))}
          {content.objective && (
            <p className="flex items-center gap-2 rounded-xl border border-brand-subtle bg-brand-subtle/40 px-3 py-2 text-base font-semibold text-ink">
              <Target className="size-5 shrink-0 text-brand" aria-hidden />
              Call objective: {content.objective}
            </p>
          )}
        </div>
      )}

      {open === 'script' && content.script && (
        <div role="tabpanel" className="space-y-5 pt-4">
          {content.script.map((s) => (
            <section key={s.heading} className="space-y-2">
              <h4 className={cn('text-sm font-semibold uppercase tracking-[0.06em]', TONE.script.heading)}>{s.heading}</h4>
              {s.lines.map((line, i) =>
                'say' in line ? (
                  <p key={i} className="text-lg leading-relaxed text-ink">{line.say}</p>
                ) : (
                  <p key={i} className="border-l-2 border-tag-info-icon pl-3 text-sm italic text-ink-supporting">
                    {line.pause}
                  </p>
                ),
              )}
            </section>
          ))}
        </div>
      )}

      {open === 'responses' && content.responses && (
        <div role="tabpanel" className="space-y-2 pt-4">
          {content.responses.map((r) => (
            <ResponseItem key={r.question} response={r} />
          ))}
        </div>
      )}
    </div>
  )
}

/** One common response: the question is the toggle; the answer opens below. */
function ResponseItem({ response }: { response: CallGuideResponse }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cn('rounded-xl border bg-surface-card', open ? 'border-status-known-border' : 'border-surface-border')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-base font-semibold text-ink hover:bg-surface-muted"
      >
        <span className="flex items-center gap-2">
          <MessageCircleQuestion className="size-4 shrink-0 text-status-known-foreground" aria-hidden />
          &ldquo;{response.question}&rdquo;
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-ink-supporting transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <p className="mx-3 mb-3 rounded-lg bg-status-known-soft px-3 py-2 text-base leading-relaxed text-ink">{response.answer}</p>
      )}
    </div>
  )
}
