/** How the window of places is laid out: what a person sets once and finds again, kept in this browser. */
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { shownCurrency } from '@/lib/tripOptions/currency'
import type { TripOptions } from '@/lib/tripOptions/model'
import { RatesUsed, ShownIn } from './CurrencyControls'
import type { Edit } from './shared'

const LISTS = [
  { value: 'photos', label: 'With photos' },
  { value: 'compact', label: 'Compact' },
] as const
const PICTURES = [
  { value: 'large', label: 'Large' },
  { value: 'strip', label: 'Strip' },
  { value: 'none', label: 'None' },
] as const

export interface PlaceDisplay {
  list: (typeof LISTS)[number]['value']
  pictures: (typeof PICTURES)[number]['value']
}

const KEY = 'pgmaps-trip-options-places'
const FIRST: PlaceDisplay = { list: 'photos', pictures: 'large' }

function stored(): PlaceDisplay {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlaceDisplay> | null
    return {
      list: LISTS.find(({ value }) => value === saved?.list)?.value ?? FIRST.list,
      pictures: PICTURES.find(({ value }) => value === saved?.pictures)?.value ?? FIRST.pictures,
    }
  } catch {
    return FIRST
  }
}

export function usePlaceDisplay(): [PlaceDisplay, (change: Partial<PlaceDisplay>) => void] {
  const [display, setDisplay] = useState(stored)
  return [
    display,
    (change) => {
      const next = { ...display, ...change }
      setDisplay(next)
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // Storage refused: it holds until the window closes.
      }
    },
  ]
}

export function DisplayMenu({
  trip,
  display,
  onDisplay,
  onRates,
  edit,
}: {
  trip: TripOptions
  display: PlaceDisplay
  onDisplay: (change: Partial<PlaceDisplay>) => void
  onRates: () => void
  edit: Edit
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="xs" variant="outline">
          <SlidersHorizontal aria-hidden /> Display · {shownCurrency(trip)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 text-xs" aria-label="Display">
        <div className="space-y-1.5">
          <p className="font-medium">Places in the list</p>
          <SegmentedControl
            label="Places in the list"
            size="sm"
            value={display.list}
            options={LISTS}
            onChange={(list) => onDisplay({ list })}
          />
        </div>
        <div className="space-y-1.5">
          <p className="font-medium">Photos of the open place</p>
          <SegmentedControl
            label="Photos of the open place"
            size="sm"
            value={display.pictures}
            options={PICTURES}
            onChange={(pictures) => onDisplay({ pictures })}
          />
        </div>
        <div className="space-y-1.5 border-t pt-3">
          <ShownIn trip={trip} edit={edit} />
          <RatesUsed trip={trip} onRates={onRates} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
