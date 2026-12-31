/** What the first page is about: which city, and our plan or all there is. */
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { TripOptions } from '@/lib/tripOptions/model'
import { areasByHeading } from '@/lib/tripOptions/places'
import { plural } from './shared'

export type Mode = 'plan' | 'explore'
export const ModeSwitch = ({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) => (
  <SegmentedControl
    size="sm"
    label="Show"
    value={mode}
    onChange={onMode}
    options={[
      { value: 'plan', label: 'Our plan' },
      { value: 'explore', label: 'Explore' },
    ]}
  />
)

export function AreaSelect({
  trip,
  items,
  area,
  onArea,
  what,
}: {
  trip: TripOptions
  items: { area?: string }[]
  area: string | undefined
  onArea: (area: string) => void
  what: string
}) {
  const counts = new Map<string, number>()
  for (const { area: name } of items) if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
  // In the order the trip gets there. An area with nothing of its own can still be looked round.
  const names = [...new Set([...areasByHeading(trip).flatMap(({ areas }) => areas), ...counts.keys()])]
  if (names.length < 2) return null
  return (
    <StyledSelect aria-label="Area" value={area ?? ''} onChange={(event) => onArea(event.target.value)}>
      <option value="">All areas</option>
      {names.map((name) => (
        <option key={name} value={name}>
          {name}
          {counts.has(name) && ` · ${plural(counts.get(name)!, what)}`}
        </option>
      ))}
    </StyledSelect>
  )
}
