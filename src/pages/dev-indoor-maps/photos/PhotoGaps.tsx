/** Where to photograph next: for one floor, the places in its halls from which a photo would show the most new wall. */
import { Camera, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import type { Storey } from '../mapFloors'
import { spotAddress } from '../walk/address'
import type { Shot } from './gaps'
import { storeys } from '../campusMarks'
import { levelName } from './library'
import type { GapsSoFar } from './PhotoModel'

const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
const wayOf = (bearing: number) => WAYS[Math.round(bearing / 45) % 8]

/** A photo to take, where the map has it. */
export interface MapShot extends Shot {
  lng: number
  lat: number
}

export function PhotoGaps({
  floor,
  gaps,
  shots,
  chosen,
  onFloor,
  onChoose,
}: {
  floor?: Storey
  gaps?: GapsSoFar
  shots: readonly MapShot[]
  chosen?: number
  onFloor: (floor?: Storey) => void
  onChoose: (index: number) => void
}) {
  const done = gaps && 'shots' in gaps ? gaps : undefined
  return (
    <SidebarSection
      title="Where to photograph next"
      icon={Camera}
      className="space-y-2"
      actions={
        floor && (
          <Button
            size="icon-xs"
            touchSize="default"
            variant="ghost"
            aria-label="Close this list"
            onClick={() => onFloor()}
          >
            <X />
          </Button>
        )
      }
    >
      <SelectField
        label="Floor"
        value={floor ?? ''}
        onChange={(event) => onFloor((event.target.value || undefined) as Storey | undefined)}
      >
        <option value="">Choose a floor</option>
        {storeys.map((storey) => (
          <option key={storey} value={storey}>
            {levelName(storey)}
          </option>
        ))}
      </SelectField>
      {floor && !done && (
        <p role="status" className="text-xs">
          {gaps && 'trouble' in gaps
            ? gaps.trouble
            : gaps && 'share' in gaps && gaps.share
              ? `Looking for walls no photo shows… ${Math.round(gaps.share * 100)}%`
              : 'Opening the model…'}
        </p>
      )}
      {done && (
        <>
          <p className="text-xs text-muted-foreground">
            {done.wall
              ? `${Math.round((100 * done.shown) / done.wall)}% of the walls seen from the halls are in a matched photo, near enough to tell their shape.`
              : 'The map has no halls on this floor to look from.'}
          </p>
          <ol>
            {shots.map((shot, i) => (
              <li key={i} className="flex items-center gap-1">
                <ResultRow
                  className="min-w-0 flex-1"
                  selected={i === chosen}
                  title={`${i + 1}. Look ${wayOf(shot.bearing)}`}
                  subtitle={`Adds ${Math.round(shot.adds)} m² of wall`}
                  onClick={() => onChoose(i)}
                />
                <Button size="xs" variant="outline" asChild>
                  <Link to={`?view=walk&at=${spotAddress({ ...shot, floor })}`}>Stand here</Link>
                </Button>
              </li>
            ))}
          </ol>
          {!!done.wall && !shots.length && <p className="text-xs">Nothing large is missing on this floor.</p>}
        </>
      )}
    </SidebarSection>
  )
}
