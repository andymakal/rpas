'use client'
/**
 * SearchSelect: the searchable dropdown (combobox) Lego.
 *
 * One control that is both a dropdown and a search: click it to see the whole
 * list, or start typing to narrow it. Each option shows a main line and an
 * optional detail line, and can carry extra search keywords (a phone number,
 * an email, an agency) that match without being shown.
 *
 * Built on the shadcn Command (cmdk) + Popover primitives. It owns only the
 * presentation, the filtering, and the open/close behavior; the host supplies the
 * options and decides what picking one does. Selecting commits nothing on its
 * own beyond calling onSelect.
 */
import { useState } from 'react'
import { ChevronsUpDown, Check } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { cn } from '@/lib/utils'

export interface SearchSelectOption {
  value: string
  /** The main line (e.g. the customer's name). */
  label: string
  /** A smaller second line (e.g. owner, stage, due date). */
  detail?: string
  /** Extra terms that match a search but are not shown. */
  keywords?: string[]
}

export function SearchSelect({
  options,
  value,
  onSelect,
  label,
  placeholder = 'Search or pick…',
  searchPlaceholder = 'Type to search…',
  emptyText = 'Nothing matches.',
  disabled = false,
  id = 'search-select',
}: {
  options: SearchSelectOption[]
  /** The selected option's value, shown on the closed control; null for none. */
  value: string | null
  onSelect: (value: string) => void
  /** Small label above the control. */
  label?: string
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = options.find((o) => o.value === value) ?? null
  return (
    <div className="space-y-1 font-workflow">
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">
          {label}
        </label>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            disabled={disabled}
            className={cn(
              'flex w-full items-center justify-between gap-2 rounded-lg border border-surface-border-strong bg-surface-card px-3 py-2 text-left text-base',
              'focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-wash disabled:opacity-50',
            )}
          >
            <span className={cn('truncate', selected ? 'text-ink' : 'text-ink-muted')}>
              {selected ? selected.label : placeholder}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-ink-supporting" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          // The pop-up renders outside the page (a portal), so it does not inherit
          // the workflow font from the wrapper above; set it here.
          className="w-(--radix-popover-trigger-width) min-w-72 border border-surface-border bg-surface-card p-0 font-workflow text-ink"
        >
          <Command>
            <CommandInput placeholder={searchPlaceholder} />
            <CommandList id={`${id}-list`}>
              <CommandEmpty>{emptyText}</CommandEmpty>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  // cmdk filters on this string; include the label and keywords.
                  // The value id keeps it unique even when two names match.
                  value={[o.label, ...(o.keywords ?? []), o.value].join(' ')}
                  onSelect={() => {
                    onSelect(o.value)
                    setOpen(false)
                  }}
                  className="items-start py-2 data-[selected=true]:bg-brand-subtle data-[selected=true]:text-ink"
                >
                  <Check
                    className={cn('mt-0.5 size-4 shrink-0 text-brand', o.value === value ? 'opacity-100' : 'opacity-0')}
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{o.label}</span>
                    {o.detail && <span className="block truncate text-xs text-ink-secondary">{o.detail}</span>}
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
