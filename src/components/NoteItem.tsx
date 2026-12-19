'use client'

import { useState, type ReactNode } from 'react'
import { Pencil, Trash2 } from 'lucide-react'

export type NoteEntry = {
  id: string
  section: 'triage' | 'producer' | 'underwriting'
  author_name: string
  body: string
  created_at: string
  edited_at?: string | null
  edited_by_name?: string | null
}

export const SECTION_STYLES = {
  triage: {
    border: 'border-l-blue-500',
    badge:  'bg-blue-500/10 text-blue-400 border-blue-500/30',
    pill:   'bg-blue-500/20 border-blue-500 text-blue-300',
  },
  producer: {
    border: 'border-l-emerald-500',
    badge:  'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    pill:   'bg-emerald-500/20 border-emerald-500 text-emerald-300',
  },
  underwriting: {
    border: 'border-l-amber-500',
    badge:  'bg-amber-500/10 text-amber-400 border-amber-500/30',
    pill:   'bg-amber-500/20 border-amber-500 text-amber-300',
  },
} as const

function formatStamp(iso: string): string {
  const dt = new Date(iso)
  const date = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const time = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  return `${date} · ${time}`
}

export function NoteItem({
  note,
  onSaved,
  onDeleted,
  children,
}: {
  note: NoteEntry
  onSaved: (updated: NoteEntry) => void
  onDeleted: (id: string) => void
  children?: ReactNode
}) {
  const [mode,  setMode]  = useState<'view' | 'edit' | 'confirm-delete'>('view')
  const [draft, setDraft] = useState(note.body)
  const [busy,  setBusy]  = useState(false)
  const [err,   setErr]   = useState<string | null>(null)
  const ss = SECTION_STYLES[note.section]

  async function send(method: 'PATCH' | 'DELETE') {
    setBusy(true); setErr(null)
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body:    method === 'PATCH' ? JSON.stringify({ body: draft.trim() }) : undefined,
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setErr(json.error ?? 'Something went wrong')
        return
      }
      if (method === 'DELETE') { onDeleted(note.id); return }
      const json = await res.json()
      onSaved({ ...note, ...json.data })
      setMode('view')
    } catch { setErr('Network error') }
    finally { setBusy(false) }
  }

  return (
    <div className={`px-5 py-4 border-l-4 ${ss.border}`}>
      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
        <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border capitalize ${ss.badge}`}>
          {note.section}
        </span>
        <span className="text-xs font-medium text-slate-300">{note.author_name}</span>
        <span suppressHydrationWarning className="text-xs text-slate-600">{formatStamp(note.created_at)}</span>
        {note.edited_at && (
          <span suppressHydrationWarning className="text-xs text-slate-500 italic">
            Edited {formatStamp(note.edited_at)}{note.edited_by_name ? ` by ${note.edited_by_name}` : ''}
          </span>
        )}
        {children}
        {mode === 'view' && (
          <span className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => { setDraft(note.body); setErr(null); setMode('edit') }}
              className="p-1 rounded text-slate-500 hover:text-slate-200 transition-colors"
              aria-label="Edit note"
              title="Edit note"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => { setErr(null); setMode('confirm-delete') }}
              className="p-1 rounded text-slate-500 hover:text-red-400 transition-colors"
              aria-label="Delete note"
              title="Delete note"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </span>
        )}
      </div>

      {mode === 'edit' ? (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={e => setDraft(e.target.value)}
            rows={4}
            autoFocus
            className="w-full bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-slate-500 resize-y"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => send('PATCH')}
              disabled={busy || !draft.trim()}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-40 transition-colors"
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setMode('view')} disabled={busy} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{note.body}</p>
      )}

      {mode === 'confirm-delete' && (
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <span className="text-xs text-red-300">Delete this note? It will no longer appear anywhere in the app.</span>
          <button
            type="button"
            onClick={() => send('DELETE')}
            disabled={busy}
            className="px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-600 rounded-lg disabled:opacity-40 transition-colors"
          >
            {busy ? 'Deleting…' : 'Delete'}
          </button>
          <button type="button" onClick={() => setMode('view')} disabled={busy} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200">
            Cancel
          </button>
        </div>
      )}

      {err && <p className="mt-1 text-xs text-red-400">{err}</p>}
    </div>
  )
}
