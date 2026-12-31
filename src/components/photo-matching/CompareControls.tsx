/**
 * The controls of `PhotoStage`: how to compare, and what the chosen way needs. Two parts, so a screen can put the
 * choice over the picture and the rest under it, where a control that comes and goes does not move the picture.
 */
import type { ReactNode } from 'react'
import { SunMedium } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import { FIT_VIEW } from '@/components/ui/zoomPanView'
import { cn } from '@/lib/utils'

import { AS_TAKEN, type PhotoComparisonState } from './PhotoComparison'

export type SharedCompareMode = 'swipe' | 'side' | 'blend' | 'blink'
const WAYS: readonly SegmentedOption<SharedCompareMode>[] = [
  { value: 'swipe', label: 'Swipe' },
  { value: 'side', label: 'Side by side' },
  { value: 'blend', label: 'Blend' },
  { value: 'blink', label: 'Blink' },
]

/** Swipe, side by side, blend and blink, then whatever else the place can show. */
export function CompareModes<More extends string = never>({
  mode,
  onMode,
  comparison,
  more = [],
}: {
  mode: SharedCompareMode | More
  onMode: (mode: SharedCompareMode | More) => void
  comparison: Pick<PhotoComparisonState, 'setZoomView'>
  more?: readonly SegmentedOption<More>[]
}) {
  const change = (next: SharedCompareMode | More) => {
    // Side by side the pictures are another size: a zoom kept from one arrangement is nowhere in the other.
    if ((next === 'side') !== (mode === 'side')) comparison.setZoomView(FIT_VIEW)
    onMode(next)
  }
  return (
    <div className="max-w-full overflow-x-auto">
      <SegmentedControl<SharedCompareMode | More>
        label="How to compare"
        size="sm"
        fullWidth={false}
        value={mode}
        onChange={change}
        options={[...WAYS, ...more]}
      />
    </div>
  )
}

/** A button that works while it is held, by pointer, Space or Enter. */
export function HoldButton({
  children,
  onHold,
  className,
}: {
  children: ReactNode
  onHold: (held: boolean) => void
  className?: string
}) {
  const key = (held: boolean) => (event: React.KeyboardEvent) => {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    if (!event.repeat) onHold(held)
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      touchSize="default"
      className={cn('touch-none select-none', className)}
      onPointerDown={() => onHold(true)}
      onPointerUp={() => onHold(false)}
      onPointerLeave={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onKeyDown={key(true)}
      onKeyUp={key(false)}
      onBlur={() => onHold(false)}
    >
      {children}
    </Button>
  )
}

/** A switch for one thing drawn over the picture. */
export function DrawnToggle({
  on,
  onChange,
  children,
}: {
  on: boolean
  onChange: (on: boolean) => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      size="xs"
      touchSize="default"
      variant={on ? 'default' : 'outline'}
      aria-pressed={on}
      onClick={() => onChange(!on)}
    >
      {children}
    </Button>
  )
}

/** The hold button while blinking, the opacity while blending. */
export function CompareSettings({
  comparison,
  blink,
  blend,
}: {
  comparison: PhotoComparisonState
  blink: boolean
  blend: boolean
}) {
  return (
    <>
      {blink && <HoldButton onHold={comparison.setBlink}>Hold for model (B)</HoldButton>}
      {blend && (
        <NumericRangeField
          className="w-44"
          label="Model opacity"
          unit="%"
          value={comparison.opacity}
          onChange={comparison.setOpacity}
        />
      )}
    </>
  )
}

/** Opens the photo's light and contrast; pressed while they are changed or shown. */
export function PhotoLightButton({
  comparison,
  open,
  onOpen,
}: {
  comparison: PhotoComparisonState
  open: boolean
  onOpen: (open: boolean) => void
}) {
  return (
    <Button
      type="button"
      size="xs"
      touchSize="default"
      variant={open || comparison.changed ? 'secondary' : 'outline'}
      aria-expanded={open}
      onClick={() => onOpen(!open)}
    >
      <SunMedium className="size-3.5" />
      Light
    </Button>
  )
}

/** Light and contrast for looking into a dark room or through haze. Matching keeps the photo's own pixels. */
export function PhotoLightFields({ comparison }: { comparison: PhotoComparisonState }) {
  const { look, setLook, changed, showOriginal } = comparison
  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2" role="group" aria-label="Light and contrast">
      <NumericRangeField
        className="w-40"
        label="Light"
        unit="%"
        min={40}
        max={300}
        step={5}
        value={look.light}
        onChange={(light) => setLook({ ...look, light })}
      />
      <NumericRangeField
        className="w-40"
        label="Contrast"
        unit="%"
        min={40}
        max={300}
        step={5}
        value={look.contrast}
        onChange={(contrast) => setLook({ ...look, contrast })}
      />
      {changed && (
        <>
          <HoldButton onHold={showOriginal}>Hold for the original</HoldButton>
          <Button type="button" size="xs" touchSize="default" variant="ghost" onClick={() => setLook(AS_TAKEN)}>
            Reset
          </Button>
        </>
      )}
    </div>
  )
}
