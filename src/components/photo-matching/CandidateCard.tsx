/**
 * One candidate camera in a list: a small picture of the scene from it, what agrees, its cautions, and *Use*. Nothing
 * on it says the camera is right. Terrain searches and building searches give different evidence, so the words come in
 * as facts; the row is the same.
 */
import type { ReactNode } from 'react'
import { Check, CircleHelp } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { cn } from '@/lib/utils'

/** "Not settled": other views fit about as well as the first. */
export function NotSettled({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 rounded-md border border-warning-border p-2 text-xs leading-5" role="status">
      <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
      <span>
        <span className="font-medium">Not settled.</span> {children}
      </span>
    </p>
  )
}

export function CandidateCard({
  label,
  inUse,
  size,
  picture,
  caption,
  camera,
  facts,
  details = [],
  cautions = [],
  onUse,
  useLabel = 'Use',
  useName,
  children,
}: {
  label: string
  inUse: boolean
  /** The photo's size: the picture's place has its shape whether or not it is drawn, so a picture arriving never
   * changes the height of its row. */
  size: { width: number; height: number }
  picture: ReactNode
  caption?: ReactNode
  camera: { bearing: number; pitch: number; roll: number; hfov: number }
  facts: readonly string[]
  /** The full evidence, behind an icon. */
  details?: readonly string[]
  /** Behind a warning icon. */
  cautions?: readonly string[]
  onUse: () => void
  useLabel?: string
  /** The Use button's full name; "Use <label>" without one. */
  useName?: string
  /** More buttons after *Use*. */
  children?: ReactNode
}) {
  return (
    <li
      className={cn('rounded-md border p-2 text-xs', inUse ? 'border-primary' : 'border-border')}
      aria-label={`${label}${inUse ? ', in use' : ''}`}
    >
      <div className="flex gap-3">
        <figure className="w-24 shrink-0">
          <div
            className="flex items-center justify-center overflow-hidden rounded-sm bg-muted"
            style={{ aspectRatio: `${size.width} / ${size.height}` }}
          >
            {picture}
          </div>
          {caption !== undefined && (
            <figcaption className="min-h-4 text-3xs leading-4 text-muted-foreground tabular-nums">{caption}</figcaption>
          )}
        </figure>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-start gap-1">
            {inUse && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />}
            <p className="min-w-0 font-medium">{label}</p>
            {cautions.length > 0 && (
              <InfoTip
                tone="warning"
                label={`${cautions.length === 1 ? 'A caution' : `${cautions.length} cautions`} on ${label}`}
                className="shrink-0"
              >
                <Lines lines={cautions} />
              </InfoTip>
            )}
            {details.length > 0 && (
              <InfoTip label={`What ${label} rests on`} className="shrink-0">
                <Lines lines={details} />
              </InfoTip>
            )}
          </div>
          <p className="text-muted-foreground tabular-nums">
            {camera.bearing.toFixed(1)}° · pitch {signed(camera.pitch)} · roll {signed(camera.roll)} ·{' '}
            {camera.hfov.toFixed(0)}° lens
          </p>
          {facts.length > 0 && <p className="text-muted-foreground tabular-nums">{facts.join(' · ')}</p>}
          <div className="flex flex-wrap gap-1.5 pt-1">
            <Button
              type="button"
              size="xs"
              variant={inUse ? 'outline' : 'default'}
              touchSize="default"
              disabled={inUse}
              aria-label={useName ?? `Use ${label.toLowerCase()}`}
              onClick={onUse}
            >
              {inUse ? 'In use' : useLabel}
            </Button>
            {children}
          </div>
        </div>
      </div>
    </li>
  )
}

const Lines = ({ lines }: { lines: readonly string[] }) => (
  <ul className="space-y-1">
    {lines.map((line) => (
      <li key={line}>{line}</li>
    ))}
  </ul>
)
const signed = (value: number) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}°`
