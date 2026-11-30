import { useEffect, useRef, type ReactNode } from 'react'
import type { FindingStatus } from '@/lib/legal/scenarios/scenarios'
import { placeOn, type ReleaseRow } from './packageIndex'

/** The pill colour a finding's status takes: amber raised, blue waiting, green settled, grey not assessed. */
export const STATUS_TONE: Record<FindingStatus, string> = {
  review_required: 'gap',
  missing_evidence: 'screen',
  condition_not_triggered: 'rule',
  outside_scope: 'rule',
  outside_source_window: '',
}

export function Pill({ tone = '', children, title }: { tone?: string; children: ReactNode; title?: string }) {
  return (
    <span className={`lw-pill ${tone}`} title={title}>
      {children}
    </span>
  )
}

/** A long date, as the page prints dates. */
export const longDate = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z')
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
}

/** Releases as segments along `span`, the current release darker, with an optional marker for a date. */
export function Timeline({
  span,
  releases,
  marker,
  label,
}: {
  span: { from: string; through: string }
  releases: readonly ReleaseRow[]
  marker?: string
  label: string
}) {
  return (
    <div className="lw-timeline" role="img" aria-label={label}>
      {releases.map((r) => {
        const left = placeOn(span, r.from)
        const right = placeOn(span, r.through)
        return (
          <i
            key={r.key}
            className={r.current ? 'current' : r.listed ? 'dated' : 'old'}
            style={{ left: `${left}%`, width: `${Math.max(0.4, right - left)}%` }}
            title={`${r.key}: ${r.from} to ${r.through}`}
          />
        )
      })}
      {marker && <i className="marker" style={{ left: `${placeOn(span, marker)}%` }} title={`Case date ${marker}`} />}
    </div>
  )
}

export function TimelineAxis({ span }: { span: { from: string; through: string } }) {
  const a = Number(span.from.slice(0, 4))
  const b = Number(span.through.slice(0, 4))
  const step = b - a > 14 ? 5 : 2
  const years: number[] = []
  for (let y = a; y <= b; y += step) years.push(y)
  return (
    <div className="lw-axis" aria-hidden="true">
      {years.map((y) => (
        <span key={y} style={{ left: `${placeOn(span, `${y}-01-01`)}%` }}>
          {y}
        </span>
      ))}
    </div>
  )
}

/**
 * The page's dialog: a native `<dialog>` kept inside the page, so it reads the page's colours.
 * Escape and a click on the backdrop close it.
 */
export function LwDialog({
  open,
  onClose,
  eyebrow,
  title,
  pill,
  subtitle,
  children,
  footer,
  testId,
}: {
  open: boolean
  onClose: () => void
  eyebrow?: string
  title: string
  pill?: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  testId?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="lw-dialog"
      aria-label={title}
      data-testid={testId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open && (
        <div>
          <header>
            {eyebrow && <span className="lw-eyebrow">{eyebrow}</span>}
            <div className="t">
              <h3>{title}</h3>
              {pill}
            </div>
            {subtitle && <div className="lw-muted lw-small">{subtitle}</div>}
          </header>
          <div className="body">{children}</div>
          <footer>
            <div className="lw-btns">{footer}</div>
            <button type="button" className="lw-btn" onClick={onClose}>
              Close
            </button>
          </footer>
        </div>
      )}
    </dialog>
  )
}

/** IBM Plex, loaded once for the page; the system faces stand in until it arrives or when offline. */
export function usePlexFonts() {
  useEffect(() => {
    const id = 'lw-plex-fonts'
    if (document.getElementById(id)) return
    const link = document.createElement('link')
    link.id = id
    link.rel = 'stylesheet'
    link.href =
      'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:ital,wght@0,400;0,600;1,400&display=swap'
    document.head.appendChild(link)
  }, [])
}
