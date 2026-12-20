'use client'
/**
 * CopyField — a value with a Copy button and a transient "Copied" confirmation.
 * The ONE copy control in the light workflow screens: any surface that needs a
 * copyable value (a policy number, a last name, a full name, an address, a
 * Gateway search term) drops this in rather than re-implementing the clipboard
 * write and the confirmation. A copy button is just a copy button, so there is
 * one look everywhere: a teal-outlined Copy button, and a soft green "Copied"
 * chip after it copies (see "Color vocabulary" in the workflow visual rules).
 *
 * Two layouts, same behavior and same look:
 *   - 'field' (default): a labeled, prominent value with the Copy button beside
 *     it. The "Copied" chip hangs just under the field, over the gap before the
 *     next block, so it adds no height and nothing beneath it moves.
 *   - 'inline': the value and a small Copy button on one line, for compact lists
 *     such as search terms. The chip sits beside the button.
 *
 * Behavior only: it owns the clipboard write and the copied flag; the host
 * supplies the value (and the label for the 'field' layout). An empty/absent
 * value disables Copy and shows `emptyText`, so a missing value never looks
 * copyable.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { WorkflowButton } from './primitives'

/** The soft green "Copied" chip. */
function CopiedChip() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-status-confirmed-border bg-status-confirmed-fill px-3 text-sm font-semibold leading-5 text-status-confirmed-strong">
      <Check className="size-4" aria-hidden />
      Copied
    </span>
  )
}

export function CopyField({
  label,
  value,
  mono = false,
  size = 'lg',
  layout = 'field',
  emptyText = '—',
  className,
}: {
  /** The small uppercase label above the value (e.g. "Policy number"). Used by
   * the 'field' layout; omit it for a bare value. */
  label?: string
  /** The value shown and copied. Empty/null disables Copy and shows `emptyText`. */
  value: string | null | undefined
  /** Render the value in a monospace face (good for policy numbers / ids). */
  mono?: boolean
  /** Value text size in the 'field' layout: 'lg' (default, prominent) or 'md'. */
  size?: 'lg' | 'md'
  /** 'field' (default) or 'inline'. See the file comment. */
  layout?: 'field' | 'inline'
  /** What to show when there is no value. */
  emptyText?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const text = (value ?? '').trim()
  const hasValue = text.length > 0
  const copy = useCallback(() => {
    if (!hasValue) return
    void navigator.clipboard.writeText(text)
    setCopied(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 2000)
  }, [hasValue, text])

  if (layout === 'inline') {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className ?? ''}`}>
        <span className={[mono ? 'font-mono' : '', 'text-lg font-semibold text-ink'].join(' ')}>
          {hasValue ? text : emptyText}
        </span>
        <WorkflowButton
          size="sm"
          icon={Copy}
          onClick={copy}
          disabled={!hasValue}
          className="border-brand-ring text-brand-subtle-foreground"
        >
          Copy
        </WorkflowButton>
        <span aria-live="polite">{copied && <CopiedChip />}</span>
      </div>
    )
  }

  return (
    <div className="relative pb-3">
      <div className={`flex flex-wrap items-center gap-3 ${className ?? ''}`}>
        <div>
          {label && (
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">{label}</p>
          )}
          <span
            className={[
              mono ? 'font-mono' : '',
              size === 'lg' ? 'text-2xl' : 'text-lg',
              'font-semibold text-ink',
            ].join(' ')}
          >
            {hasValue ? text : emptyText}
          </span>
        </div>
        <WorkflowButton
          icon={Copy}
          onClick={copy}
          disabled={!hasValue}
          className="border-brand-ring text-brand-subtle-foreground"
        >
          Copy
        </WorkflowButton>
      </div>
      {/* The chip hangs just below the field's border, over the gap before the
          next block, so it takes no height of its own. */}
      <div className="absolute left-0 top-full -mt-1" aria-live="polite">
        {copied && <CopiedChip />}
      </div>
    </div>
  )
}
