import { useState } from 'react'
import { ChevronDown, Info, TriangleAlert } from 'lucide-react'
import type { Finding } from '@/lib/drillholes/checks'
import { cn } from '@/lib/utils'

const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** What to know before trusting a hole's record: one line naming them, opening to the reasons. */
export function Findings({ findings, onMark }: { findings: readonly Finding[]; onMark: (depth: number) => void }) {
  const [open, setOpen] = useState(false)
  if (!findings.length) return null
  const warnings = findings.filter(({ level }) => level === 'warning').length
  const notes = findings.length - warnings
  const Icon = warnings ? TriangleAlert : Info
  return (
    <div className={cn('min-w-0 text-xs', open ? 'basis-full' : 'flex-1 basis-40')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          'flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left',
          warnings ? 'border-warning-border bg-warning-surface text-warning-foreground' : 'text-muted-foreground',
        )}
      >
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <span className="shrink-0 font-medium">
          {[warnings && plural(warnings, 'warning'), notes && plural(notes, 'note')].filter(Boolean).join(', ')}
        </span>
        <span className="min-w-0 truncate max-sm:hidden">{findings.map(({ title }) => title).join(', ')}</span>
        <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <ul className="mt-2 space-y-1">
          {findings.map(({ title, text, depth }) => (
            <li key={title}>
              {text}
              {depth !== undefined && (
                <button type="button" className="ml-1 underline" onClick={() => onMark(depth)}>
                  Show {metres.format(depth)} m
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
