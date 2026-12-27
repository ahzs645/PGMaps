import { useId } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { SKI_LOOKS, type LookId, type ReliefId, type SkiLook } from './looks'
import { LIFT_COLOR, RATINGS } from './skiHill'

const RELIEFS = [
  { value: 'soft', label: 'Soft' },
  { value: 'normal', label: 'Normal' },
  { value: 'strong', label: 'Strong' },
] as const satisfies ReadonlyArray<{ value: ReliefId; label: string }>

/** A slope in a look's colours: sky, snow, woods either side of a cut run, a lift and water. */
function LookPicture({ look: { palette, sky } }: { look: SkiLook }) {
  return (
    <svg viewBox="0 0 60 34" className="block w-full" aria-hidden="true">
      <rect width="60" height="34" fill={sky['sky-color'] as string} />
      <path d="M0 14 14 6 26 11 40 3 60 12V34H0Z" fill={palette.snow} />
      <path d="M40 3 60 12V34H48L38 14Z" fill={palette.shadow} opacity="0.35" />
      <path d="M0 18 16 13 24 34H0ZM34 34 32 15 60 19V34Z" fill={palette.forest} />
      <path d="M0 30Q14 26 24 34H0Z" fill={palette.water} />
      <path d="M27 11Q22 20 29 34" fill="none" stroke={palette.groomed} strokeWidth="6" />
      <path d="M27 11Q22 20 29 34" fill="none" stroke={RATINGS[1].color} strokeWidth="1.8" />
      <path d="M50 34 40 4" stroke={LIFT_COLOR} strokeWidth="1.2" />
    </svg>
  )
}

/** The winter map's colours and shading, inside the Layers panel: in its flow, as nothing there may open over it. */
export function SkiLookOptions({
  look,
  onLook,
  relief,
  onRelief,
}: {
  look: LookId
  onLook: (look: LookId) => void
  relief: ReliefId
  onRelief: (relief: ReliefId) => void
}) {
  const name = useId()
  return (
    // Focusable, so a press on a picture keeps the focus in the Layers panel, which closes when it goes elsewhere.
    <div className="space-y-3 text-xs outline-none" tabIndex={-1}>
      <fieldset className="min-w-0">
        <legend className="mb-1.5 font-semibold uppercase tracking-wide text-foreground">Map look</legend>
        <div className="grid grid-cols-3 gap-1.5">
          {SKI_LOOKS.map((option) => (
            <label
              key={option.id}
              className={cn(
                'relative min-w-0 cursor-pointer overflow-hidden rounded-md border border-border text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                option.id === look && 'border-primary ring-1 ring-primary',
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={name}
                value={option.id}
                checked={option.id === look}
                onChange={() => onLook(option.id)}
              />
              <LookPicture look={option} />
              <span className="block truncate px-1 py-1">{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <SegmentedControl label="Slope shading" options={RELIEFS} value={relief} onChange={onRelief} />
    </div>
  )
}
